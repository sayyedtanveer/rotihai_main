import { businessOn } from "./businessSwitchState";
import { pilotRuntime } from "./hostedQaPolicy";
import { currentNamedAccess } from "./adminAccessPolicy";
import type { Request, Response } from "express";
import { db, sql } from "@shared/db";

export type FinanceTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export class FinanceError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function financePilot() {
  return pilotRuntime() &&
    process.env.ROTIHAI_BUSINESS_FINANCE_ENABLED === "true";
}

export async function financePermission(tx: FinanceTransaction, actor: string, permission: string) {
  if (permission !== "invoice_read" && !(pilotRuntime() && businessOn("finance",financePilot()))) throw new FinanceError(409, "Finance writes require the authorized QA, development or test pilot.");
  const capabilities: Record<string, string> = {
    invoice_read:"finance.view", invoice_prepare:"finance.prepare", invoice_issue:"finance.execute",
    tax_apply:"finance.apply_policy", tax_prepare:"finance.prepare", tax_approve:"finance.approve", settlement_prepare:"finance.prepare",
    settlement_approve:"finance.approve", settlement_execute:"finance.execute", payout_run_approve:"finance.approve",
  };
  const access = await currentNamedAccess(tx, actor, capabilities[permission]);
  if (access === true) return;
  if (access === false || permission === "tax_apply") throw new FinanceError(403, "Your assigned roles do not grant this Finance action.");
  const grant = await tx.execute(sql`SELECT 1 FROM public.business_finance_permissions
    WHERE admin_id=${actor} AND permission=${permission === "settlement_execute" ? "settlement_approve" : permission} FOR SHARE`);
  if (!grant.rows.length) throw new FinanceError(403, "The current account lacks the required Finance permission.");
}

export function financeHandler(work: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request,res: Response) => {
    res.set("Cache-Control","private, no-store");
    try { return await work(req,res); }
    catch (error) {
      if (error instanceof FinanceError) return res.status(error.status).json({message:error.message});
      const code = (error as { cause?:{code?:string};code?:string })?.cause?.code ?? (error as {code?:string})?.code;
      if (code === "23505" || code === "23514") return res.status(409).json({message:"This action conflicts with an existing Finance record or approval."});
      return res.status(503).json({message:"Finance records are unavailable. Check the required schema and configuration."});
    }
  };
}
