import type { Express } from "express";
import { db,sql } from "@shared/db";
import { requireAdminOrManager } from "./adminAuth";
import { financeHandler } from "./businessFinanceAccess";

export function registerBusinessDashboard(app:Express){
  const admin=requireAdminOrManager();
  app.get("/api/admin/business-operations/dashboard",admin,financeHandler(async(_req,res)=>{
    const status=(await db.execute(sql`SELECT to_regclass('public.business_onboarding_cases') IS NOT NULL AS queue,
      to_regclass('public.business_onboarding_evidence') IS NOT NULL AS evidence,
      to_regclass('public.business_finance_exceptions') IS NOT NULL AS exceptions,
      to_regclass('public.business_payout_run_approvals') IS NOT NULL AS run_approvals,
      to_regclass('public.subscription_rider_events') IS NOT NULL AS rider_liabilities,
      to_regclass('public.business_settlement_statements') IS NOT NULL AS settlements`)).rows[0];
    let onboarding=null,evidence=null,finance=null,settlements=null,approvedPayouts=null,riderLiabilities=null;
    if(status.queue) onboarding=(await db.execute(sql`SELECT
      count(*) FILTER (WHERE chef_id IS NOT NULL AND state IN ('submitted','under_review','needs_correction')
        AND coalesce(to_jsonb(c)->>'approval_state','pending')='pending')::int AS partnerPending,
      count(*) FILTER (WHERE rider_id IS NOT NULL AND state IN ('submitted','under_review','needs_correction')
        AND coalesce(to_jsonb(c)->>'approval_state','pending')='pending')::int AS riderPending,
      count(*) FILTER (WHERE state='needs_correction'
        AND coalesce(to_jsonb(c)->>'approval_state','pending')='pending')::int AS correctionRequired,
      count(*) FILTER (WHERE state IN ('submitted','under_review')
        AND coalesce(to_jsonb(c)->>'approval_state','pending')='pending')::int AS complianceReview,
      count(*) FILTER (WHERE to_jsonb(c)->>'approval_state'='approved')::int AS awaitingActivation,
      count(*) FILTER (WHERE chef_id IS NOT NULL AND to_jsonb(c)->>'approval_state'='suspended')::int AS partnerSuspended,
      count(*) FILTER (WHERE rider_id IS NOT NULL AND to_jsonb(c)->>'approval_state'='suspended')::int AS riderSuspended
      FROM public.business_onboarding_cases c`)).rows[0];
    if(status.queue&&status.evidence) evidence=(await db.execute(sql`SELECT count(*)::int AS missingDocuments
      FROM public.business_onboarding_cases c CROSS JOIN LATERAL jsonb_array_elements_text(c.requirements) r(requirement)
      WHERE c.state IN ('draft','submitted','under_review','needs_correction')
        AND coalesce(to_jsonb(c)->>'approval_state','pending')='pending'
        AND r.requirement IN ('legal_identity','verified_mobile','bank_beneficiary','fssai_standing','permissions_review',
          'age_eligibility','driving_licence','vehicle_registration','vehicle_insurance','pollution_certificate_review')
        AND NOT EXISTS (
          SELECT 1 FROM public.business_onboarding_evidence e
          WHERE e.case_id=c.id AND e.requirement=r.requirement AND e.state IN ('clean','quarantined')
            AND e.revision=(SELECT max(s.revision) FROM public.business_onboarding_submissions s
                WHERE s.case_id=c.id AND s.requirement=r.requirement)
        )`)).rows[0];
    if(status.exceptions) finance=(await db.execute(sql`SELECT
      count(DISTINCT source_key) FILTER (WHERE area='invoice')::int AS invoiceFailures,
      count(DISTINCT source_key) FILTER (WHERE area='settlement')::int AS reconciliationExceptions,
      count(DISTINCT source_key) FILTER (WHERE area='gst')::int AS gstExceptions FROM public.business_finance_exceptions`)).rows[0];
    if(status.settlements) settlements=(await db.execute(sql`SELECT
      count(*) FILTER (WHERE kind='partner' AND state NOT IN ('paid','superseded'))::int AS partnerStatements,
      count(*) FILTER (WHERE kind='rider' AND state NOT IN ('paid','superseded'))::int AS riderStatements,
      count(*) FILTER (WHERE state='frozen')::int AS pendingSettlementApprovals,
      count(*) FILTER (WHERE state='failed')::int AS failedReconciliations,
      coalesce(sum(s.total_paise) FILTER (WHERE state NOT IN ('paid','superseded')),0)::text AS openStatementPaise
      FROM public.business_settlement_statements s JOIN LATERAL (SELECT state FROM public.business_settlement_events
        WHERE statement_id=s.id ORDER BY revision DESC LIMIT 1) last ON true`)).rows[0];
    if(status.run_approvals) approvedPayouts=(await db.execute(sql`SELECT count(*)::int AS approvedPayoutRuns
      FROM public.business_payout_run_approvals`)).rows[0];
    if(status.rider_liabilities) riderLiabilities=(await db.execute(sql`SELECT count(*) FILTER (WHERE balance>0)::int AS pendingSubscriptionLiabilities
      FROM (SELECT drop_id,sum(CASE WHEN kind='earned' THEN amount_paise ELSE -amount_paise END) AS balance
        FROM public.subscription_rider_events WHERE kind IN ('earned','paid','reversed') GROUP BY drop_id) ledger`)).rows[0];
    return res.json({...onboarding,...evidence,...finance,...settlements,...approvedPayouts,...riderLiabilities});
  }));
  app.get("/api/admin/business-finance/exceptions",admin,financeHandler(async(req,res)=>{
    const area=typeof req.query.area==="string"?req.query.area:"";
    const result=await db.execute(sql`SELECT area,source_key,code,updated_at FROM public.business_finance_exceptions
      WHERE ${area}='' OR area=${area} ORDER BY updated_at DESC,source_key,code LIMIT 100`);
    return res.json({rows:result.rows});
  }));
}
