import {useEffect, useId, useRef, useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import { customerOtpRequest } from "@/lib/customerOtpChannel";
import api from "@/lib/apiClient";

export interface VerifiedCustomerSession {
  user: { id: string; phone: string; name: string };
  accessToken: string;
  refreshToken: string;
}

export const customerSessionEvent = "rotihai-customer-session";

export function saveCustomerSession(session: VerifiedCustomerSession) {
  localStorage.setItem("userToken", session.accessToken);
  localStorage.setItem("refreshToken", session.refreshToken);
  localStorage.setItem("userData", JSON.stringify(session.user));
  window.dispatchEvent(new Event(customerSessionEvent));
}

function deviceHeaders() {
  let device = localStorage.getItem("rotihai-otp-device");
  if (!device) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    device = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("rotihai-otp-device", device);
  }
  return { "X-RotiHai-Device": device };
}

const localOtpProxy = import.meta.env.DEV && import.meta.env.VITE_LOCAL_CUSTOMER_OTP_PROXY === "1";

export function CustomerPhoneVerification({phone, name, onVerified, disabled,menuDestination}: {
  menuDestination?:string;
  phone: string;
  name?: string;
  onVerified: (session: VerifiedCustomerSession) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<{id: string; length: number; retryAt: number; whatsapp: boolean}>();
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const cooldown = challenge ? Math.max(0, Math.ceil((challenge.retryAt - now) / 1000)) : 0;

  useEffect(() => {
    if (!challenge) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (err: any) { setError(err.response?.data?.message || "Phone verification could not be completed. Try again."); }
    finally { pending.current = false; setBusy(false); }
  }

  const send = () => run(async () => {
    const request = await customerOtpRequest(phone, window.location.origin, () => api.post("/api/user/otp/options", {}));
    if (!active.current) return;
    const { data } = await api.post("/api/user/otp/send", menuDestination?{menuDestination,channel:request.channel}:request, { headers: deviceHeaders(), ...(localOtpProxy ? { baseURL: "" } : {}) });
    const sentAt = Date.now();
    setNow(sentAt);
    setCode("");
    setChallenge({whatsapp: request.channel === "whatsapp", id: data.challengeId, length: data.codeLength, retryAt: sentAt + data.retryAfterSeconds * 1000});
  });
  const verify = () => run(async () => {
    const { data } = await api.post<VerifiedCustomerSession>("/api/user/otp/verify", {
      ...(menuDestination?{menuDestination}:{phone}), code, name, challengeId: challenge?.id,
    }, { headers: deviceHeaders(), ...(localOtpProxy ? { baseURL: "" } : {}) });
    if (active.current) onVerified(data);
  });

  return <div className="space-y-2">
    {challenge && <>
      <Label htmlFor={id}>{challenge.whatsapp ? "Enter the code from WhatsApp" : "Verification code"}</Label>
      <Input id={id} inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={challenge.length}
        disabled={busy || disabled} onChange={event => setCode(event.target.value.replace(/\D/g, ""))}/>
      <Button type="button" onClick={verify} disabled={busy || disabled || code.length !== challenge.length}>Verify mobile number</Button>
    </>}
    <Button type="button" variant="outline" onClick={send} disabled={busy || disabled || cooldown > 0 || (!menuDestination && !/^[6-9]\d{9}$/.test(phone))}>
      {cooldown ? `Resend in ${cooldown}s` : challenge ? "Resend code" : "Send verification code"}
    </Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
