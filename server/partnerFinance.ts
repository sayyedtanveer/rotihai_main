import { sql } from "@shared/db";
import { z } from "zod";
import { FinanceError,type FinanceTransaction } from "./businessFinanceAccess";
import { partnerTaxProfile, type ProfileSource } from "./partnerTaxProfile";

type Reader=Pick<FinanceTransaction,"execute">;
export async function profiles(tx:Reader,day:string,id?:string){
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
  return result.rows.map(row=>partnerTaxProfile(row as unknown as ProfileSource,day));
}

export const filters=z.object({
  partner:z.string().min(1).max(160).optional(),from:z.string().date().optional(),until:z.string().date().optional(),
  document:z.enum(["customer","credit","debit","commission"]).optional(),
  payment:z.enum(["paid","confirmed","pending","pending_verification"]).optional(),
  settlement:z.enum(["approved","frozen","held","paid","failed","superseded"]).optional()
}).strict();
export async function overview(tx:Reader,day:string,input:unknown){
  const filter=filters.safeParse(input);
  if(!filter.success)throw new FinanceError(400,"Check Finance filters.");
  const {partner,from,until,document,payment,settlement}=filter.data;
  if(from&&until&&from>until)throw new FinanceError(400,"Choose an end date on or after the start.");
  const rows=(await profiles(tx,day,partner)).map(({view})=>({
    chefId:view.chefId,name:view.name,active:view.active,partnerType:view.partnerType,status:view.status,version:view.version,
    registration:view.registration,stateCode:view.stateCode,constitution:view.constitution
  }));
  const coverage=(await tx.execute(sql`SELECT r.facts->'checkout'->>'chefId' AS id,
    array_agg(DISTINCT r.facts->'checkout'->>'charge') AS charges
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
    WHERE r.facts ? 'checkout' AND r.valid_from<=${day}::date AND (r.valid_until IS NULL OR r.valid_until>${day}::date)
    GROUP BY 1`)).rows;
  const charges=new Map(coverage.map(r=>[String(r.id),r.charges as string[]]));
  const time=(column:ReturnType<typeof sql>)=>sql`(${from??null}::date IS NULL OR ${column}>=${from??null}::date)
      AND (${until??null}::date IS NULL OR ${column}<${until??null}::date+1)`;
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
  return {day,exceptions,rows:rows.map(row=>({...row,charges:charges.get(row.chefId)??[]})),invoices,statements,transactions};
}
