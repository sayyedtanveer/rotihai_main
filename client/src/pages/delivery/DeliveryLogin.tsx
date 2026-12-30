import { WorkforceEmailSignIn } from "@/components/WorkforceEmailSignIn";
import { PortalEntry } from "@/components/PortalEntry";

import { useEffect, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { LogIn } from "lucide-react";

function RiderPasswordRecovery({ done, cancel }: { done: () => void; cancel: () => void }) {
  const path = "/api/delivery/auth/password-recovery";
  const [available, setAvailable] = useState<boolean>();
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void api.get<{ available: boolean }>(path)
      .then(result => { if (active) setAvailable(result.data.available); })
      .catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !available) return;
    setError("");
    if (challenge && password !== confirmation) {
      setError("The passwords don’t match.");
      return;
    }
    if (challenge && new TextEncoder().encode(password).length > 72) {
      setError("Choose a shorter password. Passwords can contain up to 72 bytes.");
      return;
    }
    setBusy(true);
    try {
      if (challenge) {
        await api.post(path + "/reset", { challenge, code, password });
        done();
      } else {
        const result = await api.post<{ challenge: string }>(path, { email: email.trim() });
        setChallenge(result.data.challenge);
      }
    } catch (failure) {
      const response = (failure as { response?: { data?: { message?: string } } }).response;
      setError(response?.data?.message || "Couldn’t complete password recovery. Try again.");
    } finally { setBusy(false); }
  }

  return <form onSubmit={submit} className="space-y-3">
    <h2 className="font-semibold">Reset your Rider password</h2>
    {available === undefined && <p role="status">Checking recovery availability…</p>}
    {available === false && <p role="status">Email recovery is unavailable. Contact your RotiHai administrator for help with your account.</p>}
    {available === true && (challenge ? <>
      <p role="status">If your email is verified on your Rider account, you’ll receive a six-digit code.</p>
      <Label htmlFor="rider-recovery-code">Email code</Label>
      <Input id="rider-recovery-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
        value={code} onChange={event => setCode(event.target.value)} required disabled={busy} />
      <Label htmlFor="rider-recovery-password">New password</Label>
      <Input id="rider-recovery-password" type={show ? "text" : "password"} autoComplete="new-password"
        minLength={12} value={password} onChange={event => setPassword(event.target.value)} required disabled={busy} />
      <p className="text-xs text-muted-foreground">Use at least 12 characters.</p>
      <Label htmlFor="rider-recovery-confirmation">Confirm new password</Label>
      <Input id="rider-recovery-confirmation" type={show ? "text" : "password"} autoComplete="new-password"
        value={confirmation} onChange={event => setConfirmation(event.target.value)} required disabled={busy} />
      <Button type="button" variant="ghost" onClick={() => setShow(value => !value)}>{show ? "Hide password" : "Show password"}</Button>
      <Button type="button" variant="ghost" disabled={busy}
        onClick={() => { setChallenge(""); setCode(""); setPassword(""); setConfirmation(""); setShow(false); setError(""); }}>Use a different email or resend</Button>
    </> : <>
      <Label htmlFor="rider-recovery-email">Verified email address</Label>
      <Input id="rider-recovery-email" type="email" autoComplete="email" value={email}
        onChange={event => setEmail(event.target.value)} required disabled={busy} />
    </>)}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {available && <Button type="submit" disabled={busy}>{busy ? "Please wait…" : challenge ? "Reset password" : "Send code"}</Button>}
      <Button type="button" variant="outline" onClick={cancel} disabled={busy}>Back to sign in</Button>
    </div>
  </form>;
}

export default function DeliveryLogin() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [recover, setRecover] = useState(() => new URLSearchParams(window.location.search).get("recover") === "1");
  const [passwordReset, setPasswordReset] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  function finishLogin(data: { token: string; deliveryPerson: { id: string; name: string } }) {
    if (!data.token || !data.deliveryPerson?.id) throw new Error("Invalid response from server");
    localStorage.setItem("deliveryToken", data.token);
    localStorage.setItem("deliveryPersonId", data.deliveryPerson.id);
    localStorage.setItem("deliveryPersonName", data.deliveryPerson.name);
    toast({ title: "Login successful", description: `Welcome back, ${data.deliveryPerson.name}!` });
    setLocation("/delivery/dashboard");
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const response = await api.post("/api/delivery/login", { phone, password });
      finishLogin(response.data);
    } catch (error: any) {
      console.error("[DELIVERY-LOGIN] ❌ Login failed:", error);
      toast({
        title: "Login failed",
        description: error?.response?.data?.message || "Invalid phone number or password",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return <PortalEntry rider>
    {recover ? <RiderPasswordRecovery cancel={() => setRecover(false)} done={() => {
      setPasswordReset(true); setRecover(false);
    }} /> : <>
    {passwordReset && <p role="status">Password updated. Sign in with your new password here or in the Rider App.</p>}
    <form onSubmit={handleLogin} className="space-y-4">
              {/* Phone Field */}
              <div className="space-y-2">
                <Label htmlFor="phone" className="text-xs md:text-sm font-medium">
                  Phone Number
                </Label>
                <Input
                  id="phone"
                  type="tel"
                  placeholder="Enter your phone number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={isLoading}
                  className="text-xs md:text-sm h-9 md:h-10"
                  data-testid="input-phone"
                />
              </div>

              {/* Password Field */}
              <div className="space-y-2">
                <Label htmlFor="password" className="text-xs md:text-sm font-medium">
                  Password
                </Label>
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  className="text-xs md:text-sm h-9 md:h-10"
                  data-testid="input-password"
                />
                <Button type="button" variant="ghost" onClick={() => setShowPassword(value => !value)}>
                  {showPassword ? "Hide password" : "Show password"}
                </Button>
              </div>

              {/* Login Button */}
              <Button
                type="submit"
                className="w-full h-10 md:h-11 text-xs md:text-sm font-medium mt-6"
                disabled={isLoading}
                data-testid="button-login"
              >
                <LogIn className="h-4 w-4 mr-2" />
                {isLoading ? "Logging in..." : "Login to Dashboard"}
              </Button>
            </form>
    <Button type="button" variant="ghost" disabled={isLoading} onClick={() => {
      setPassword(""); setShowPassword(false); setPasswordReset(false); setRecover(true);
    }}>Forgot password?</Button>
    <WorkforceEmailSignIn path="/api/delivery/auth/email-code" rider signedIn={finishLogin} />
    </>}
  </PortalEntry>;
}
