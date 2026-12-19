import { z } from "zod";
import type { Express } from "express";
import { drizzle } from "drizzle-orm/node-postgres";
import { transaction, type Runtime } from "./store";
import { statement, month } from "./meter";
import { digest } from "./protocol";
import { calculateInvoiceLines } from "../businessInvoiceModel";
import type { AuthenticatedAdminRequest } from "../adminAuth";

const body = z
  .object({
    connection: z.string().uuid(),
    period: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
    supplyDay: z.string().date(),
    place: z.string().regex(/^\d{2}$/),
    jurisdiction: z.enum(["cgst_sgst", "cgst_utgst", "igst"]),
    rule: z.string().regex(/^[a-zA-Z0-9_-]{1,90}$/),
  })
  .strict();

// Non-posting preview. No statutory document number or payment action.
export async function registerPreview(app: Express, rt: Runtime) {
  const { requireAdminOrManager } = await import("../adminAuth");
  const { financeHandler, financePermission, FinanceError } = await import("../businessFinanceAccess");
  const { approvedGstRule } = await import("../businessGstRegistry");
  app.post(
    "/api/admin/business-finance/direct-preview",
    requireAdminOrManager(),
    financeHandler(async (req, res) => {
      if (!rt.allowed() || !rt.commerce) return res.sendStatus(403);
      const actor = (req as AuthenticatedAdminRequest).admin!.adminId;
      const input = body.parse(req.body);
      if (input.supplyDay.slice(0, 7) !== input.period || input.period > month()) return res.sendStatus(400);
      const request = z.string().uuid().parse(req.get("Idempotency-Key"));
      const fingerprint = digest(rt.key, JSON.stringify(input));
      const response = await transaction(rt.pool, async (client) => {
        const tx = drizzle({ client }) as unknown as import("../businessFinanceAccess").FinanceTransaction;
        await financePermission(tx, actor, "invoice_prepare");
        const binding = await client.query(
          `SELECT id FROM wa_connections WHERE id=$1 AND environment=$2 AND provider=$3
       AND ($4::uuid[] IS NULL OR id=ANY($4)) FOR UPDATE`,
          [
            input.connection,
            rt.env,
            rt.pilot ? "meta_qa" : "mock",
            rt.pilot?.connections ?? rt.verification?.fixtures.map((f) => f.connection) ?? null,
          ],
        );
        if (!binding.rowCount) throw new FinanceError(404, "Unknown connection");
        const existing = await client.query(
          "SELECT actor,request_hash,snapshot FROM wa_invoice_previews WHERE id=$1",
          [request],
        );
        if (existing.rowCount) {
          const row = existing.rows[0];
          if (row.actor !== actor || row.request_hash !== fingerprint)
            throw new FinanceError(409, "Request conflict");
          return row.snapshot;
        }
        const usage = await statement(client, input.connection, input.period);
        if (usage.messaging.pending || (usage.terms?.metaCost && input.period >= month()))
          throw new FinanceError(409, "Close the month and reconcile Meta costs first");
        if (!usage.terms || usage.terms.status !== "simulation" || !usage.fees.total)
          throw new FinanceError(409, "No billable preview");
        const rule = await approvedGstRule(tx, input.rule, input.supplyDay);
        if (
          rule.category !== "platform_service" ||
          !rule.inclusive ||
          (rule.issuer.gstin.slice(0, 2) === input.place) === (input.jurisdiction === "igst")
        )
          throw new FinanceError(409, "Check the approved platform service rule and jurisdiction");
        const sources = (
          [
            ["base", "Subscription"],
            ["orders", "Order usage"],
            ["messages", "Messaging usage"],
          ] as const
        )
          .filter(([id]) => usage.fees[id] > 0)
          .map(([id, description]) => ({
            id,
            description,
            quantity: 1,
            grossPaise: usage.fees[id],
            rule,
            couponEligible: false,
          }));
        const lines = calculateInvoiceLines(sources, 0, input.jurisdiction, input.supplyDay);
        const total = lines.reduce((sum, line) => sum + line.totalPaise, 0);
        if (total !== usage.fees.total) throw new FinanceError(409, "Preview does not reconcile");
        const snapshot = {
          id: request,
          mode: "simulation",
          period: input.period,
          terms: usage.terms,
          usage: usage.usage,
          adjustments: usage.adjust,
          fees: usage.fees,
          lines,
          total,
          supplyDay: input.supplyDay,
          place: input.place,
          jurisdiction: input.jurisdiction,
        };
        await client.query(
          "INSERT INTO wa_invoice_previews(id,connection_id,actor,request_hash,snapshot) VALUES($1,$2,$3,$4,$5)",
          [request, input.connection, actor, fingerprint, snapshot],
        );
        return snapshot;
      });
      return res.json(response);
    }),
  );
}
