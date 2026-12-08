import { useEffect, useRef, useState } from "react";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Cashfree = (options: { mode: "sandbox" }) => {
  checkout(input: { paymentSessionId: string; redirectTarget: "_modal" }): Promise<{ error?: unknown }>;
};
type GatewayReply = { state: string; orderId?: string; paymentSessionId?: string; amountPaise?: number; success?: boolean; message?: string };
const cannotRetry = ["confirmed", "expired", "cancelled", "review_required", "suspicious", "authorization_pending",
  "refund_pending", "partially_refunded", "refunded"];
let sdk: Promise<Cashfree> | undefined;

function loadCashfree() {
  const host = window as Window & { Cashfree?: Cashfree };
  if (host.Cashfree) return Promise.resolve(host.Cashfree);
  if (!sdk) {
    sdk = new Promise<Cashfree>((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error("Cashfree Checkout could not load. Check your connection and try again."));
      };
      const timeout = window.setTimeout(fail, 10000);
      script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      script.async = true;
      script.onload = () => {
        if (!host.Cashfree) return fail();
        clearTimeout(timeout);
        resolve(host.Cashfree);
      };
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch(error => { sdk = undefined; throw error; });
  }
  return sdk;
}

export function rememberGatewayProof(orderId: string, token?: string) {
  if (token) localStorage.setItem("rotihai.gateway." + orderId, token);
}

export default function OrderGatewayCheckout({ isOpen, orderId, amount, mode, onClose, onVerified, onTrack, onCod }: {
  isOpen: boolean; orderId: string; amount: number; mode: "cashfree_sandbox" | "mock" | "unavailable" | "loading";
  onClose: () => void; onVerified: () => void; onTrack: () => void; onCod?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("created");
  const inFlight = useRef(false);
  const orderPath = "/api/payments/gateway/orders/" + encodeURIComponent(orderId);
  useEffect(() => { setMessage(""); setStatus("created"); }, [orderId, isOpen]);

  async function request(action: "session" | "reconcile"): Promise<GatewayReply> {
    const token = localStorage.getItem("rotihai.gateway." + orderId);
    return (await api.post<GatewayReply>(orderPath + "/" + action, {}, {
      headers: token ? { "X-RotiHai-Payment-Proof": token } : undefined,
    })).data;
  }

  function showResult(result: GatewayReply) {
    setStatus(result.state);
    if (result.state === "confirmed") { onVerified(); return; }
    setMessage(result.state === "expired" ? "This checkout has expired. View the saved order for its status."
      : result.state === "failed" || result.state === "abandoned" ? "Payment did not complete. You can retry this order."
      : result.message || "Payment has not been verified. If you paid, check the status before trying again.");
  }

  async function run(action: "pay" | "check") {
    if (inFlight.current || mode === "loading" || mode === "unavailable") return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const checked = await request("reconcile");
      if (action === "check" || checked.success || cannotRetry.includes(checked.state)) {
        showResult(checked);
        return;
      }
      const session = await request("session");
      if (session.state !== "active") { showResult(session); return; }
      if (!session.paymentSessionId || session.amountPaise !== Math.round(amount * 100)) {
        throw new Error("The checkout session did not match your saved order total.");
      }
      if (mode === "mock") {
        setStatus("pending");
        setMessage("Mock checkout is open. Check payment status after the test payment is recorded.");
        return;
      }
      const cashfree = await loadCashfree();
      await cashfree({ mode: "sandbox" }).checkout({ paymentSessionId: session.paymentSessionId, redirectTarget: "_modal" });
      showResult(await request("reconcile"));
    } catch (error: any) {
      setMessage(error?.response?.data?.message || error.message || "Payment is temporarily unavailable.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Dialog open={isOpen} onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Complete payment</DialogTitle>
        <DialogDescription>Payable amount ₹{amount.toFixed(2)}</DialogDescription>
      </DialogHeader>
      {mode === "loading" && <p role="status">Loading payment options…</p>}
      {mode === "unavailable" && <p role="alert">Online payment is currently unavailable.</p>}
      {message && <p role="status">{message}</p>}
      {(mode === "cashfree_sandbox" || mode === "mock") && <>
        <Button disabled={busy || cannotRetry.includes(status)} onClick={() => void run("pay")}>
          {busy ? "Checking payment…" : mode === "mock" ? "Open mock checkout" : "Pay with Cashfree"}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void run("check")}>Check payment status</Button>
      </>}
      {onCod && <Button variant="outline" disabled={busy} onClick={onCod}>Cash on delivery</Button>}
      <Button variant="ghost" disabled={busy} onClick={onTrack}>Track order</Button>
    </DialogContent>
  </Dialog>;
}
