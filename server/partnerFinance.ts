import { sql } from "@shared/db";
import { z } from "zod";
import { FinanceError,type FinanceTransaction } from "./businessFinanceAccess";
import { partnerTaxProfile, type ProfileSource } from "./partnerTaxProfile";

type Reader=Pick<FinanceTransaction,"execute">;
export async function profiles(tx:Reader,day:string,id?:string,previewActivation=false){
  const result=await tx.execute(sql`SELECT p.id AS "chefId",p.name,p.chef_type AS kind,p.is_active AS active,
    c.id AS "caseId",c.approval_state AS approval,c.state,
    coalesce(steps.facts,'{}'::jsonb) AS steps
    FROM public.chefs p LEFT JOIN public.business_onboarding_cases c ON c.chef_id=p.id AND c.state<>'rejected'
    LEFT JOIN LATERAL (
      SELECT jsonb_object_agg(t.requirement,jsonb_build_object('revision',t.revision,'proof',t.proof,'outcome',t.outcome,'data',t.sealed_data)) facts FROM (
        SELECT DISTINCT ON(s.requirement) s.requirement,s.revision,s.sealed_data,r.outcome,d.state AS proof
        FROM public.business_onboarding_submissions s
        LEFT JOIN public.business_onboarding_reviews r USING(case_id,requirement,revision)
        LEFT JOIN public.business_onboarding_evidence d ON d.case_id=s.case_id AND d.requirement=s.requirement
          AND d.revision=coalesce((s.sealed_data->>'evidenceRevision')::int,s.revision)
        WHERE s.case_id=c.id AND (s.sealed_data->>'profileChange' IS NULL OR r.outcome='verified') AND s.requirement IN ('legal_identity','business_profile','confirmed_kitchen','tax_profile','fssai_standing')
        ORDER BY s.requirement,s.revision DESC
      ) t
    ) steps ON true WHERE ${id?sql`p.id=${id}`:sql`p.is_active OR c.id IS NOT NULL`}
    ORDER BY p.name,p.id`);
  return result.rows.map(row=>partnerTaxProfile(row as unknown as ProfileSource,day,previewActivation));
}

export const filters=z.object({
  partner:z.string().min(1).max(160).optional(),from:z.string().date().optional(),until:z.string().date().optional(),
  export:z.literal("transactions").optional(),afterOrder:z.string().min(1).max(160).optional(),afterLine:z.coerce.number().int().positive().safe().optional(),document:z.enum(["customer","credit","debit","commission"]).optional(),
  payment:z.enum(["paid","confirmed","pending","pending_verification"]).optional(),
  settlement:z.enum(["approved","frozen","held","paid","failed","superseded"]).optional()
}).strict();
export async function overview(tx:Reader,day:string,input:unknown){
  const filter=filters.safeParse(input);
  if(!filter.success)throw new FinanceError(400,"Check Finance filters.");
  const {partner,from,until,document,payment,settlement}=filter.data;
  if(from&&until&&from>until)throw new FinanceError(400,"Choose an end date on or after the start.");
  if(filter.data.export){
    const {afterOrder,afterLine}=filter.data;
    if(!!afterOrder!==!!afterLine)throw new FinanceError(400,"Invalid GST line cursor.");
    const result=await tx.execute(sql`SELECT o.id AS "orderId",o.chef_id AS "partnerId",o.payment_status AS payment,
     o.billing_snapshot->'tax'->>'supplyDay' AS day,l->>'charge' AS charge,l->>'code' AS classification,
     l->>'ruleId' AS rule,l->>'ruleVersion' AS version,l->>'liablePartyId' AS liable,
     l->>'taxablePaise' AS taxable,l->>'cgstPaise' AS cgst,l->>'sgstPaise' AS sgst,l->>'utgstPaise' AS utgst,l->>'igstPaise' AS igst,seq::int AS ordinal,l->>'id' AS "lineId"
     FROM public.orders o CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.billing_snapshot->'tax'->'lines')='array'
        THEN o.billing_snapshot->'tax'->'lines' ELSE '[]'::jsonb END) WITH ORDINALITY AS detail(l,seq)
     WHERE (${partner??null}::text IS NULL OR o.chef_id=${partner??null})
       AND (${payment??null}::text IS NULL OR o.payment_status::text=${payment??null})
       AND (${from??null}::date IS NULL OR o.created_at>=(${from??null}::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
       AND (${until??null}::date IS NULL OR o.created_at<((${until??null}::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
       ${afterOrder?sql`AND (o.created_at,o.id,seq)<((SELECT created_at FROM public.orders WHERE id=${afterOrder}),${afterOrder},${afterLine})`:sql``}
     ORDER BY o.created_at DESC,o.id DESC,seq DESC LIMIT 5001`);
    // Report original order amounts and issued customer adjustments separately.
    // Never pro-rate a confirmed refund without a linked issued credit note.
    const lines=result.rows.slice(0,5000);
    if(!lines.length)return {lines};
    const credits=await tx.execute(sql`SELECT c.order_id AS "orderId",l->>'id' AS "lineId",l->>'ruleId' AS rule,
      string_agg(c.invoice_number,', ' ORDER BY c.issued_at,c.id) AS "creditNotes",
      sum((l->>'taxablePaise')::bigint)::text AS "creditTaxable",sum((l->>'cgstPaise')::bigint)::text AS "creditCgst",
      sum((l->>'sgstPaise')::bigint)::text AS "creditSgst",sum((l->>'utgstPaise')::bigint)::text AS "creditUtgst",
      sum((l->>'igstPaise')::bigint)::text AS "creditIgst"
      FROM public.business_invoices c JOIN public.business_invoices original
        ON original.id=c.original_id AND original.order_id=c.order_id AND original.kind='customer' AND original.issued_at IS NOT NULL
      CROSS JOIN LATERAL jsonb_array_elements(c.snapshot->'lines') l
      WHERE c.kind='credit' AND c.issued_at IS NOT NULL
        AND c.order_id IN (SELECT jsonb_array_elements_text(${JSON.stringify([...new Set(lines.map(l=>l.orderId))])}::jsonb))
      GROUP BY c.order_id,l->>'id',l->>'ruleId'`);
    const key=(row:Record<string,unknown>)=>JSON.stringify([row.orderId,row.lineId,row.rule]);
    const issued=new Map(credits.rows.map(row=>[key(row),row]));
    const last=lines[4999];
    return {lines:lines.map(line=>({...line,creditNotes:"",creditTaxable:"0",creditCgst:"0",creditSgst:"0",creditUtgst:"0",creditIgst:"0",...issued.get(key(line))})),
      next:result.rows.length>5000?{afterOrder:last.orderId,afterLine:last.ordinal}:undefined};
  }
  const partners=await profiles(tx,day,partner);
  const {coverageReport}=await import("./gstReadiness");
  const coverageById=await coverageReport(tx,day,partners);
  const rows=partners.map(({view})=>({
    coverage:coverageById.get(view.chefId),
    chefId:view.chefId,name:view.name,active:view.active,partnerType:view.partnerType,status:view.status,version:view.version,
    registration:view.registration,stateCode:view.stateCode,constitution:view.constitution
  }));
  const coverage=(await tx.execute(sql`SELECT r.facts->'checkout'->>'chefId' AS id,
    array_agg(DISTINCT r.facts->'checkout'->>'charge') AS charges
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
    WHERE r.facts ? 'checkout' AND r.valid_from<=${day}::date AND (r.valid_until IS NULL OR r.valid_until>${day}::date)
    GROUP BY 1`)).rows;
  const charges=new Map(coverage.map(r=>[String(r.id),r.charges as string[]]));
  const time=(column:ReturnType<typeof sql>)=>sql`(${from??null}::date IS NULL OR ${column}>=(${from??null}::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
      AND (${until??null}::date IS NULL OR ${column}<((${until??null}::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))`;
  const invoices=(await tx.execute(sql`SELECT count(*) FILTER (WHERE i.issued_at IS NOT NULL)::int AS issued,
    count(*) FILTER (WHERE i.issued_at IS NULL)::int AS pending,count(*) FILTER (WHERE i.kind IN ('credit','debit'))::int AS adjustments
    FROM public.business_invoices i JOIN public.orders o ON o.id=i.order_id
    WHERE (${partner??null}::text IS NULL OR o.chef_id=${partner??null})
      AND (${document??null}::text IS NULL OR i.kind=${document??null}) AND ${time(sql`i.created_at`)}`)).rows[0];
  const statements=(await tx.execute(sql`SELECT s.kind,e.state,count(*)::int AS count,sum(s.total_paise)::text AS amount
    FROM public.business_settlement_statements s JOIN LATERAL
      (SELECT state FROM public.business_settlement_events WHERE statement_id=s.id ORDER BY revision DESC LIMIT 1) e ON true
    WHERE (${partner??null}::text IS NULL OR (s.kind='partner' AND s.payee_id=${partner??null}))
      AND (${settlement??null}::text IS NULL OR e.state=${settlement??null}) AND ${time(sql`s.created_at`)}
    GROUP BY s.kind,e.state ORDER BY 1,2`)).rows;
  const transactions=(await tx.execute(sql`SELECT l->>'liablePartyId' AS party,count(DISTINCT o.id)::int AS orders,
    sum((l->>'gstPaise')::bigint)::text AS gst,sum((l->>'taxablePaise')::bigint)::text AS taxable
    FROM public.orders o CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.billing_snapshot->'tax'->'lines')='array'
      THEN o.billing_snapshot->'tax'->'lines' ELSE '[]'::jsonb END) l
    WHERE (${partner??null}::text IS NULL OR o.chef_id=${partner??null})
      AND (${payment??null}::text IS NULL OR o.payment_status::text=${payment??null}) AND ${time(sql`o.created_at`)}
    GROUP BY 1 ORDER BY 1`)).rows;
  const exceptions=(await tx.execute(sql`SELECT area,count(DISTINCT source_key)::int AS count
    FROM public.business_finance_exceptions GROUP BY area ORDER BY area`)).rows;
  return {day,enforcing:process.env.ROTIHAI_TAX_RESOLUTION==="enforce",exceptions,rows:rows.map(row=>({...row,charges:charges.get(row.chefId)??[]})),invoices,statements,transactions};
}
