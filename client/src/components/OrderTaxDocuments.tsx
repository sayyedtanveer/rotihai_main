import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { customerDocumentLabel, customerRefundTotal, orderDocumentFilename, type CustomerOrderDocument, type CustomerOrderDocuments } from "@shared/customerOrderDocuments";
import { savedMoney } from "@/lib/orderPresentation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/apiBase";

export function OrderTaxDocuments({ orderId, customerId, userToken, historicalRefundPaise }: {
  orderId: string; customerId?: string | null; userToken?: string | null; historicalRefundPaise?: number;
}) {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const proof = typeof window === "undefined" ? null : localStorage.getItem("rotihai.gateway." + orderId);
  const headers: Record<string, string> = {};
  if (userToken) headers.Authorization = "Bearer " + userToken;
  if (proof) headers["X-RotiHai-Payment-Proof"] = proof;
  const path = "/api/orders/" + encodeURIComponent(orderId) + "/business-invoices";
  const available = Boolean((customerId && userToken) || proof);

  const records = useQuery({
    queryKey: [path, customerId ?? null, Boolean(proof)],
    enabled: available, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const response = await fetch(getApiUrl(path + "?view=compact"), { headers, cache: "no-store" });
      if (!response.ok) throw new Error("Invoice access is unavailable.");
      return await response.json() as CustomerOrderDocuments;
    },
  });

  async function download(document: CustomerOrderDocument) {
    if (busy) return;
    setBusy(document.id);
    setError("");
    try {
      const response = await fetch(getApiUrl(path + "/" + encodeURIComponent(document.id) + "/pdf"), {
        headers, cache: "no-store", redirect: "error",
      });
      if (!response.ok || !response.headers.get("Content-Type")?.toLowerCase().startsWith("application/pdf")) throw new Error();
      const pdf = await response.blob();
      if (pdf.size > 10 * 1024 * 1024 || await pdf.slice(0, 5).text() !== "%PDF-") throw new Error();
      const url = URL.createObjectURL(pdf);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = orderDocumentFilename(response.headers.get("Content-Disposition"), document.kind);
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Could not download the document. Try again.");
    } finally {
      setBusy(undefined);
    }
  }

  const documents = records.data?.rows ?? [];
  const refund = customerRefundTotal(records.data, historicalRefundPaise);
  const hasInvoice = documents.some(document => document.kind === "customer");
  const status = !available ? "Sign in to view your invoice."
    : records.isPending ? "Checking invoice availability…"
    : records.isError ? "Invoice and adjustment documents are temporarily unavailable."
    : !hasInvoice ? "Invoice not yet available." : "";

  return <Card className="min-w-0 border-orange-100 bg-[#fffdfa]" data-testid="customer-bill-invoice">
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4 pb-2">
      <h2 className="text-base font-semibold leading-none tracking-tight">Bill &amp; Invoice</h2>
      {records.data?.testMode && <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950">TEST MODE</span>}
    </CardHeader>
    <CardContent className="space-y-2.5 p-4 pt-1">
      {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
      {refund > 0 && <p className="text-sm text-stone-700">Refunded <strong className="tabular-nums">{savedMoney(refund)}</strong></p>}
      {documents.length > 0 && <div className="flex flex-wrap gap-2">
        {documents.map(document => <Button key={document.id} type="button" size="sm" variant="outline" disabled={!!busy}
          onClick={() => void download(document)}>
          <Download aria-hidden="true" className="size-4"/>
          {busy === document.id ? "Downloading…" : customerDocumentLabel(document, documents)}
        </Button>)}
      </div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </CardContent>
  </Card>;
}
