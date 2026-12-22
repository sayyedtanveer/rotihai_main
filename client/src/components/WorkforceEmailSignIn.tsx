import { useId, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import api from "@/lib/apiClient";

type Request = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
export const workforceEmailRequest: Request = async (url, method = "GET", data) => {
  return (await api.request({ url, method, data })).data;
};

export function WorkforceEmailSignIn<T>({
  path, rider = false, request = workforceEmailRequest, signedIn,
}: {
  path: string;
  rider?: boolean;
  request?: Request;
  signedIn: (session: T) => void;
}) {
  const id = useId();
  const { data } = useQuery({
    queryKey: ["workforce-email-sign-in", path, rider],
    queryFn: () => request<{ available: boolean }>(path),
    retry: false,
  });
  const [show, setShow] = useState(false);
  const [setup, setSetup] = useState(false);
  const [email, setEmail] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!data?.available) return null;

  function resetCode() {
    setChallenge("");
    setCode("");
    setPassword("");
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (challenge) {
        signedIn(await request<T>(path + "/verify", "POST", { challenge, code }));
      } else {
        const result = await request<{ challenge: string }>(path, "POST", {
          email: email.trim(),
          ...(setup ? { setup: { identifier, password } } : {}),
        });
        setChallenge(result.challenge);
        setPassword("");
      }
    } catch (failure) {
      const apiError = failure as { response?: { data?: { message?: string } } };
      setError(apiError.response?.data?.message ?? (failure instanceof Error ? failure.message : "Could not sign in. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-5 space-y-3 border-t pt-4" aria-label="Email sign-in">
    <Button type="button" variant="outline" className="min-h-11 w-full"
      aria-expanded={show} aria-controls={id} disabled={busy}
      onClick={() => { setShow(!show); resetCode(); }}>
      {show ? "Close email sign-in" : "Sign in with email code"}
    </Button>
    {show && <form id={id} className="space-y-3" onSubmit={submit}>
      {challenge ? <>
        <p role="status" className="text-sm text-muted-foreground">
          {setup ? "Check your inbox for a six-digit code." : "If this email is set up for sign-in, you’ll receive a six-digit code."}
        </p>
        <label className="grid gap-1 text-sm font-medium">Email code
          <Input value={code} onChange={event => setCode(event.target.value)} disabled={busy}
            required maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" />
        </label>
      </> : <>
        <label className="grid gap-1 text-sm font-medium">Email address
          <Input type="email" value={email} onChange={event => setEmail(event.target.value)} required disabled={busy} autoComplete="email" />
        </label>
        {setup && <>
          <p className="text-sm text-muted-foreground">Confirm your account password once to link and verify your email.</p>
          <label className="grid gap-1 text-sm font-medium">{rider ? "Rider phone number" : "Partner username"}
            <Input type={rider ? "tel" : "text"} value={identifier} onChange={event => setIdentifier(event.target.value)}
              required disabled={busy} autoComplete={rider ? "tel" : "username"} />
          </label>
          <label className="grid gap-1 text-sm font-medium">Account password
            <Input type="password" value={password} onChange={event => setPassword(event.target.value)}
              required disabled={busy} autoComplete="current-password" />
          </label>
        </>}
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="min-h-11 w-full" disabled={busy}>
        {busy ? "Please wait…" : challenge ? "Verify code and sign in" : "Send email code"}
      </Button>
      {challenge ? <Button type="button" variant="ghost" disabled={busy} onClick={resetCode}>Change email or request a new code</Button>
        : <Button type="button" variant="ghost" disabled={busy}
          onClick={() => { setSetup(!setup); resetCode(); }}>{setup ? "Use a verified email" : "Set up email sign-in"}</Button>}
    </form>}
  </section>;
}
