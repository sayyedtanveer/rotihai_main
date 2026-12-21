import { randomUUID } from "node:crypto";
import type { Express } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { hybridDeliveryReconciliation, type HybridDeliveryState, type HybridExecutionSnapshot } from "@shared/hybridDeliveryExecution";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { FinanceError, financeHandler, financePermission, type FinanceTransaction } from "./businessFinanceAccess";

type Kind="partner"|"rider";
type SourceKind="legacy_payout"|"hybrid_vendor"|"hybrid_rider"|"subscription_rider";
type Source = {kind:SourceKind;id:string;reference?:string;foodPaise:number;deliveryPaise:number;
  adjustmentsPaise:number;paidPaise:number;amountPaise:number};
const identifier=z.string().trim().min(1).max(160);
const statement=z.object({kind:z.enum(["partner","rider"]),payeeId:identifier,from:z.string().date(),to:z.string().date(),
  sources:z.array(z.object({kind:z.enum(["legacy_payout","hybrid_vendor","hybrid_rider","subscription_rider"]),id:identifier}).strict()).min(1).max(100)
}).strict().refine(value=>value.from<value.to && new Set(value.sources.map(source=>source.kind+":"+source.id)).size===value.sources.length);
const asPaise=(amount:unknown)=>{
  const value=Number(amount);
  if(!Number.isSafeInteger(value)||value<0) throw new FinanceError(409,"A source amount needs reconciliation.");
  return value;
};

async function financialSource(tx:FinanceTransaction, payeeId:string, kind:Kind, source:{id:string;kind:SourceKind}, from:string,to:string):Promise<Source> {
  if(source.kind==="legacy_payout" && kind==="partner"){
    const row=(await tx.execute(sql`SELECT p.amount,p.status,p.transaction_id FROM public.payout_transactions p
      JOIN public.orders o ON o.id=p.order_id WHERE p.id=${source.id} AND p.chef_id=${payeeId} AND o.chef_id=${payeeId}
        AND o.status='delivered' AND (o.billing_snapshot->>'hybridDeliveryVersion') IS DISTINCT FROM '1'
        AND NOT EXISTS (SELECT 1 FROM public.hybrid_delivery_executions h WHERE h.order_id=o.id)
        AND NOT EXISTS (SELECT 1 FROM public.payout_transactions duplicate
          WHERE duplicate.order_id=o.id AND duplicate.id<>p.id AND duplicate.status IN ('pending','paid'))
        AND o.delivered_at::date>=${from}::date AND o.delivered_at::date<${to}::date FOR SHARE OF p,o`)).rows[0];
    if(!row || !["paid","pending"].includes(String(row.status))) throw new FinanceError(409,"The selected legacy liability is outside the statement scope.");
    const foodPaise=asPaise(Number(row.amount)*100),paidPaise=row.status==="paid"?foodPaise:0;
    return {...source,foodPaise,deliveryPaise:0,adjustmentsPaise:0,paidPaise,amountPaise:foodPaise-paidPaise,
      reference:row.transaction_id ? String(row.transaction_id) : undefined};
  }
  if(source.kind==="subscription_rider" && kind==="rider"){
    const row=(await tx.execute(sql`SELECT e.amount_paise,e.rider_id FROM public.subscription_rider_events e
      JOIN public.subscription_delivery_logs d ON d.id=e.drop_id WHERE e.drop_id=${source.id} AND e.kind='earned'
        AND d.date::date>=${from}::date AND d.date::date<${to}::date FOR SHARE OF d`)).rows[0];
    if(!row||row.rider_id!==payeeId) throw new FinanceError(409,"The subscription drop is outside the Rider statement scope.");
    const totals=(await tx.execute(sql`SELECT coalesce(sum(amount_paise) FILTER (WHERE kind='paid'),0) AS paid,
      coalesce(sum(amount_paise) FILTER (WHERE kind='reversed'),0) AS reversed
      FROM public.subscription_rider_events WHERE drop_id=${source.id}`)).rows[0];
    const deliveryPaise=asPaise(row.amount_paise),paidPaise=asPaise(totals.paid),rev=asPaise(totals.reversed);
    return {...source,foodPaise:0,deliveryPaise,adjustmentsPaise:-rev,paidPaise,amountPaise:Math.max(0,deliveryPaise-rev-paidPaise)};
  }
  if((source.kind==="hybrid_vendor" && kind==="partner") || (source.kind==="hybrid_rider" && kind==="rider")){
    const row=(await tx.execute(sql`SELECT e.snapshot,e.state FROM public.hybrid_delivery_executions e
      JOIN public.orders o ON o.id=e.order_id WHERE e.order_id=${source.id}
        AND coalesce(o.delivered_at,o.created_at)::date>=${from}::date AND coalesce(o.delivered_at,o.created_at)::date<${to}::date
        FOR SHARE OF o,e`)).rows[0];
    if(!row) throw new FinanceError(409,"The managed delivery is outside the statement period.");
    const saved=row.snapshot as HybridExecutionSnapshot,state=row.state as HybridDeliveryState;
    const balance=hybridDeliveryReconciliation(saved,state);
    if(kind==="partner" && saved.chefId===payeeId && balance.vendorOutstandingPaise!==null &&
      !["open","recovery_required","review_required"].includes(balance.settlementStatus)){
      return {...source,foodPaise:balance.hotelFood.earnedPaise ?? 0,deliveryPaise:balance.hotelDeliveryPaise,
        adjustmentsPaise:-balance.hotelFood.reversedPaise,paidPaise:balance.vendorPaidPaise,amountPaise:balance.vendorOutstandingPaise};
    }
    if(kind==="rider" && state.entitlement?.route==="platform" && state.entitlement.recipientId===payeeId &&
      !["open","recovery_required","review_required"].includes(balance.settlementStatus)){
      return {...source,foodPaise:0,deliveryPaise:balance.riderDeliveryPaise,adjustmentsPaise:0,
        paidPaise:balance.riderPaidPaise,amountPaise:balance.riderOutstandingPaise};
    }
  }
  throw new FinanceError(409,"The financial source is unresolved or belongs to a different payee.");
}

async function confirmFrozenBalance(tx:FinanceTransaction, entry:Record<string,unknown>) {
  for(const source of entry.snapshot as Source[]){
    const current=await financialSource(tx,String(entry.payee_id),entry.kind as Kind,source,String(entry.from_day),String(entry.to_day));
    if(current.amountPaise!==source.amountPaise || current.paidPaise!==source.paidPaise ||
        current.adjustmentsPaise!==source.adjustmentsPaise || current.foodPaise!==source.foodPaise || current.deliveryPaise!==source.deliveryPaise) {
      throw new FinanceError(409,"An underlying liability changed. Reconcile the exception before proceeding.");
    }
  }
}

function event(tx:FinanceTransaction,id:string,revision:number,state:string,actor:string,reference:string) {
  return tx.execute(sql`INSERT INTO public.business_settlement_events(statement_id,revision,state,actor_id,reference)
    VALUES(${id},${revision},${state},${actor},${reference})`);
}

export function registerBusinessSettlementRoutes(app:Express){
  const base="/api/admin/business-finance/settlements",operator=requireAdminOrManager();
  app.get(base,operator,financeHandler(async(req,res)=>{
    const kind=z.enum(["partner","rider"]).optional().safeParse(req.query.kind);
    const view=z.enum(["open","runs","history"]).optional().safeParse(req.query.view);
    if(!kind.success||!view.success) throw new FinanceError(400,"Choose a settlement view.");
    const result=await db.execute(sql`SELECT s.id,s.kind,s.payee_id,s.period_start,s.period_end,s.total_paise,
      s.created_by,s.created_at,last.revision,last.state,last.actor_id,last.reference FROM public.business_settlement_statements s
      JOIN LATERAL (SELECT revision,state,actor_id,reference FROM public.business_settlement_events
        WHERE statement_id=s.id ORDER BY revision DESC LIMIT 1) last ON true
      WHERE (${kind.data ?? ""}='' OR kind=${kind.data ?? ""}) AND
        ((${view.data ?? "open"}='open' AND last.state NOT IN ('paid','superseded')) OR
         (${view.data ?? "open"}='runs' AND last.state IN ('approved','held','failed')) OR
         (${view.data ?? "open"}='history' AND last.state='paid'))
      ORDER BY s.created_at DESC,s.id DESC LIMIT 100`);
    return res.json({rows:result.rows});
  }));
  const runPath="/api/admin/business-finance/payout-runs";
  app.get(runPath,operator,financeHandler(async(_req,res)=>{
    const rows=await db.execute(sql`SELECT r.id,r.run_reference,r.maker_id,r.created_at,
      count(*)::int AS statements,sum(s.total_paise)::text AS total_paise,
      a.checker_id,a.approved_at,
      CASE WHEN bool_and(e.state='paid') THEN 'paid' WHEN bool_or(e.state='failed') THEN 'failed'
        WHEN bool_or(e.state='held') THEN 'held' WHEN a.run_id IS NULL THEN 'awaiting_approval'
        ELSE 'payment_pending' END AS state
      FROM public.business_payout_runs r JOIN public.business_payout_run_members m ON r.id=m.run_id
      JOIN public.business_settlement_statements s ON s.id=m.statement_id
      LEFT JOIN public.business_payout_run_approvals a ON a.run_id=r.id
      JOIN LATERAL (SELECT state FROM public.business_settlement_events WHERE statement_id=s.id ORDER BY revision DESC LIMIT 1) e ON true
      GROUP BY r.id,a.run_id ORDER BY r.created_at DESC,r.id DESC LIMIT 100`);
    return res.json({rows:rows.rows});
  }));
  app.post(runPath,operator,financeHandler(async(req,res)=>{
    const input=z.object({reference:z.string().trim().regex(/^[A-Za-z0-9:_-]{6,100}$/),
      statementIds:z.array(z.string().uuid()).min(1).max(100)}).strict().safeParse(req.body);
    if(!input.success) throw new FinanceError(400,"Enter a run reference and approved statement IDs.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const ids=[...new Set(input.data.statementIds)].sort();
    if(ids.length!==input.data.statementIds.length) throw new FinanceError(400,"Each statement may appear once.");
    const result=await db.transaction(async tx=>{
      await financePermission(tx,actor,"settlement_prepare");
      await tx.execute(sql`SELECT pg_advisory_xact_lock(52712,hashtext(${input.data.reference}))`);
      const prior=(await tx.execute(sql`SELECT id,maker_id FROM public.business_payout_runs WHERE run_reference=${input.data.reference}`)).rows[0];
      if(prior){
        const members=await tx.execute(sql`SELECT statement_id FROM public.business_payout_run_members WHERE run_id=${prior.id} ORDER BY statement_id`);
        if(prior.maker_id!==actor || JSON.stringify(members.rows.map(row=>row.statement_id))!==JSON.stringify(ids)) {
          throw new FinanceError(409,"This run reference belongs to another set of statements.");
        }
        return {id:prior.id,replayed:true};
      }
      for(const statementId of ids){
        const parent=await tx.execute(sql`SELECT id FROM public.business_settlement_statements WHERE id=${statementId} FOR UPDATE`);
        if(!parent.rows.length) throw new FinanceError(409,"A selected statement no longer exists.");
        const latest=(await tx.execute(sql`SELECT state FROM public.business_settlement_events
          WHERE statement_id=${statementId} ORDER BY revision DESC LIMIT 1`)).rows[0];
        if(latest?.state!=="approved") throw new FinanceError(409,"Only independently approved statements can join a payout run.");
      }
      const id=randomUUID();
      await tx.execute(sql`INSERT INTO public.business_payout_runs(id,run_reference,maker_id) VALUES(${id},${input.data.reference},${actor})`);
      for(const statementId of ids) await tx.execute(sql`INSERT INTO public.business_payout_run_members(run_id,statement_id) VALUES(${id},${statementId})`);
      return {id,replayed:false};
    });
    return res.status(result.replayed?200:201).json(result);
  }));

  app.post(runPath+"/:id/approve",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    const input=z.object({reference:z.string().trim().min(6).max(150)}).strict().safeParse(req.body);
    if(!id.success||!input.success) throw new FinanceError(400,"Enter the payout run ID and approval reference.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const result=await db.transaction(async tx=>{
      await financePermission(tx,actor,"payout_run_approve");
      const run=(await tx.execute(sql`SELECT maker_id FROM public.business_payout_runs WHERE id=${id.data} FOR UPDATE`)).rows[0];
      if(!run) throw new FinanceError(404,"Payout run unavailable.");
      if(run.maker_id===actor) throw new FinanceError(403,"A different operator must approve this payout run.");
      const prior=(await tx.execute(sql`SELECT checker_id,reference FROM public.business_payout_run_approvals WHERE run_id=${id.data}`)).rows[0];
      if(prior){
        if(prior.checker_id===actor&&prior.reference===input.data.reference) return {state:"approved",replayed:true};
        throw new FinanceError(409,"A different approval is already recorded.");
      }
      const members=await tx.execute(sql`SELECT s.*,s.period_start::text AS from_day,s.period_end::text AS to_day
        FROM public.business_payout_run_members m JOIN public.business_settlement_statements s ON s.id=m.statement_id
        WHERE m.run_id=${id.data} ORDER BY s.id FOR UPDATE OF s`);
      if(!members.rows.length) throw new FinanceError(409,"The payout run has no statements.");
      for(const row of members.rows){
        const current=(await tx.execute(sql`SELECT state FROM public.business_settlement_events
          WHERE statement_id=${row.id} ORDER BY revision DESC LIMIT 1`)).rows[0];
        if(current?.state!=="approved") throw new FinanceError(409,"A member statement no longer has an approved balance.");
        await confirmFrozenBalance(tx,row);
      }
      await tx.execute(sql`INSERT INTO public.business_payout_run_approvals(run_id,checker_id,reference)
        VALUES(${id.data},${actor},${input.data.reference})`);
      return {state:"approved",replayed:false};
    });
    return res.json(result);
  }));

  app.get(base+"/:id",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    if(!id.success) throw new FinanceError(404,"Settlement statement unavailable.");
    const detail=await db.execute(sql`SELECT id,kind,payee_id,period_start,period_end,total_paise,snapshot,supersedes_id FROM public.business_settlement_statements WHERE id=${id.data}`);
    if(!detail.rows.length) throw new FinanceError(404,"Settlement statement unavailable.");
    const history=await db.execute(sql`SELECT revision,state,actor_id,reference,created_at FROM public.business_settlement_events
      WHERE statement_id=${id.data} ORDER BY revision`);
    return res.json({statement:detail.rows[0],history:history.rows});
  }));
  app.post(base,operator,financeHandler(async(req,res)=>{
    const input=statement.safeParse(req.body);
    if(!input.success) throw new FinanceError(400,"Choose a payee, date range and unique existing liability sources.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const {kind,payeeId,from,to,sources}=input.data,id=randomUUID();
    const result=await db.transaction(async tx=>{
      await financePermission(tx,actor,"settlement_prepare");
      const frozen:Source[]=[];
      for(const source of [...sources].sort((a,b)=>(a.kind+":"+a.id).localeCompare(b.kind+":"+b.id))){
        const row=await financialSource(tx,payeeId,kind,source,from,to);
        if(row.amountPaise<=0) throw new FinanceError(409,"Only open, positive liabilities can be frozen.");
        frozen.push(row);
      }
      const total=asPaise(frozen.reduce((sum,row)=>sum+row.amountPaise,0));
      await tx.execute(sql`INSERT INTO public.business_settlement_statements(id,kind,payee_id,period_start,period_end,snapshot,total_paise,created_by)
        VALUES(${id},${kind},${payeeId},${from}::date,${to}::date,${JSON.stringify(frozen)}::jsonb,${total},${actor})`);
      for(const row of frozen) await tx.execute(sql`INSERT INTO public.business_settlement_sources(statement_id,source_kind,source_id)
        VALUES(${id},${row.kind},${row.id})`);
      await event(tx,id,1,"frozen",actor,"Existing liability snapshots");
      return {id,totalPaise:total};
    });
    return res.status(201).json(result);
  }));
  app.post(base+"/:id/supersede",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    const input=z.object({expectedRevision:z.number().int().positive(),reference:z.string().trim().min(6).max(150)}).strict().safeParse(req.body);
    if(!id.success||!input.success) throw new FinanceError(400,"Enter the statement revision and change reference.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const result=await db.transaction(async tx=>{
      await financePermission(tx,actor,"settlement_prepare");
      const old=(await tx.execute(sql`SELECT *,period_start::text AS from_day,period_end::text AS to_day
        FROM public.business_settlement_statements WHERE id=${id.data} FOR UPDATE`)).rows[0];
      if(!old) throw new FinanceError(404,"Settlement statement unavailable.");
      const {expectedRevision,reference}=input.data;
      const prior=(await tx.execute(sql`SELECT revision,state,actor_id,reference FROM public.business_settlement_events
        WHERE statement_id=${id.data} ORDER BY revision DESC LIMIT 1`)).rows[0];
      if(prior?.state==="superseded"&&prior.revision===expectedRevision+1&&prior.actor_id===actor&&prior.reference===reference){
        const replacement=(await tx.execute(sql`SELECT id,total_paise FROM public.business_settlement_statements WHERE supersedes_id=${id.data}`)).rows[0];
        return {id:replacement.id,totalPaise:Number(replacement.total_paise),replayed:true};
      }
      const run=await tx.execute(sql`SELECT 1 FROM public.business_payout_run_members WHERE statement_id=${id.data}`);
      if(prior?.revision!==expectedRevision||!["frozen","held","failed"].includes(String(prior?.state))||run.rows.length){
        throw new FinanceError(409,"Only a current frozen, held or failed statement outside a payout run can be replaced.");
      }
      const sources=old.snapshot as Source[];
      const current:Source[]=[];
      for(const source of sources){
        const row=await financialSource(tx,String(old.payee_id),old.kind as Kind,source,String(old.from_day),String(old.to_day));
        if(row.paidPaise!==source.paidPaise) throw new FinanceError(409,"Posted payments require reconciliation before replacement.");
        current.push(row);
      }
      const total=asPaise(current.reduce((sum,row)=>sum+row.amountPaise,0));
      const revised=current.some((row,index)=>row.amountPaise!==sources[index].amountPaise ||
        row.foodPaise!==sources[index].foodPaise || row.deliveryPaise!==sources[index].deliveryPaise ||
        row.adjustmentsPaise!==sources[index].adjustmentsPaise);
      if(total===0||!revised) throw new FinanceError(409,"Only a changed positive balance can replace the statement.");
      const replacement=randomUUID();
      await tx.execute(sql`INSERT INTO public.business_settlement_statements(id,kind,payee_id,period_start,period_end,snapshot,
        total_paise,created_by,supersedes_id,source_owner_id) VALUES(${replacement},${old.kind},${old.payee_id},${old.from_day}::date,
        ${old.to_day}::date,${JSON.stringify(current)}::jsonb,${total},${actor},${id.data},${old.source_owner_id??old.id})`);
      await event(tx,id.data,expectedRevision+1,"superseded",actor,reference);
      await event(tx,replacement,1,"frozen",actor,reference);
      return {id:replacement,totalPaise:total,replayed:false};
    });
    return res.status(result.replayed?200:201).json(result);
  }));

  app.post(base+"/:id/actions",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    const input=z.object({action:z.enum(["approve","hold","fail","reconcile_paid"]),
      expectedRevision:z.number().int().positive(),reference:z.string().trim().min(6).max(150)}).strict().safeParse(req.body);
    if(!id.success||!input.success) throw new FinanceError(400,"Enter a current statement revision and verified decision reference.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const {action,expectedRevision,reference}=input.data;
    const state={approve:"approved",hold:"held",fail:"failed",reconcile_paid:"paid"}[action];
    let permitted=false;
    const output=await db.transaction(async tx=>{
      await financePermission(tx,actor,action === "reconcile_paid" ? "settlement_execute" : "settlement_approve");
      permitted=true;
      const entry=(await tx.execute(sql`SELECT *,period_start::text AS from_day,period_end::text AS to_day
        FROM public.business_settlement_statements WHERE id=${id.data} FOR UPDATE`)).rows[0];
      if(!entry) throw new FinanceError(404,"Settlement statement unavailable.");
      if(entry.created_by===actor) throw new FinanceError(403,"A different Finance operator must review the frozen statement.");
      const prior=(await tx.execute(sql`SELECT revision,state,actor_id,reference FROM public.business_settlement_events
        WHERE statement_id=${id.data} ORDER BY revision DESC LIMIT 1`)).rows[0];
      if(prior.revision===expectedRevision+1 && prior.state===state && prior.actor_id===actor && prior.reference===reference)return {state,replayed:true};
      if(prior.revision!==expectedRevision || ["paid","superseded"].includes(String(prior.state)) ||
        (action==="approve" && !["frozen","held","failed"].includes(String(prior.state))) ||
        (action==="reconcile_paid" && prior.state!=="approved")) throw new FinanceError(409,"The statement status changed or requires approval.");
      if(action==="approve") await confirmFrozenBalance(tx,entry);
      if(action==="reconcile_paid"){
        const unapproved=await tx.execute(sql`SELECT 1 FROM public.business_payout_run_members m
          LEFT JOIN public.business_payout_run_approvals a ON a.run_id=m.run_id
          WHERE m.statement_id=${id.data} AND a.run_id IS NULL`);
        if(unapproved.rows.length) throw new FinanceError(409,"The payout run requires independent approval before reconciliation.");
        for(const source of entry.snapshot as Source[]){
          const current=await financialSource(tx,String(entry.payee_id),entry.kind as Kind,source,String(entry.from_day),String(entry.to_day));
          if(current.amountPaise!==0 || current.paidPaise!==source.paidPaise+source.amountPaise) {
            throw new FinanceError(409,"Existing posted bank reconciliation does not match the frozen statement.");
          }
          if(source.amountPaise===0) continue;
          const proof=await tx.execute(sql`SELECT reference FROM public.business_payout_evidence
            WHERE scope=${source.kind} AND source_id=${source.id} AND amount_paise=${source.amountPaise}
              AND checker_id IS NOT NULL AND maker_id<>checker_id AND checked_at>=${entry.created_at} LIMIT 2`);
          if(proof.rows.length!==1 || (current.reference && current.reference!==proof.rows[0].reference)){
            throw new FinanceError(409,"An unambiguous matching bank reference is required for every source.");
          }
        }
      }
      await event(tx,id.data,expectedRevision+1,state,actor,reference);
      return {state,replayed:false};
    }).catch(async (failure:unknown)=>{
      if(permitted && failure instanceof FinanceError && failure.status===409 &&
        (action==="approve" || action==="reconcile_paid")){
        await db.execute(sql`INSERT INTO public.business_finance_exceptions(area,source_key,code)
          VALUES('settlement',${id.data},${failure.message}) ON CONFLICT(area,source_key,code) DO UPDATE SET updated_at=now()`);
      }
      throw failure;
    });
    if(action==="reconcile_paid") await db.execute(sql`DELETE FROM public.business_finance_exceptions
      WHERE area='settlement' AND source_key=${id.data}`);
    return res.json(output);
  }));
}
