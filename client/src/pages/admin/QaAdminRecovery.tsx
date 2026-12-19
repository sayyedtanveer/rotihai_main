import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, Copy, ExternalLink, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isQaRecoverySite, qaEditor, qaRecoverySql, qaUsernameQuery, validQaUsername } from "./qaRecovery";

function OperatorQuery({ sql, label }: { sql: string; label: string }) {
  const preview = useRef<HTMLDetailsElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(sql);
      setState("copied");
    } catch {
      if (preview.current) preview.current.open = true;
      text.current?.select();
      setState("manual");
    }
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" onClick={copy} className="gap-2">
        {state === "copied" ? <Check size={16}/> : <Copy size={16}/>}
        {state === "copied" ? "Copied" : label}
      </Button>
      <a href={qaEditor} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold underline underline-offset-4">
        Open QA SQL Editor <ExternalLink size={14}/>
      </a>
    </div>
    <p role="status" className="text-sm">
      {state === "manual" ? "Copy the selected SQL with Ctrl+C or your device’s Copy action." :
        state === "copied" ? "Paste into a new private query and review it before running." : ""}
    </p>
    <details ref={preview}>
      <summary className="cursor-pointer text-sm font-medium">Review SQL</summary>
      <textarea ref={text} readOnly spellCheck={false} aria-label="SQL for QA operator" value={sql}
        className="mt-2 h-44 w-full rounded-md border bg-muted p-3 font-mono text-xs"/>
    </details>
  </div>;
}

export default function QaAdminRecovery({ username, onBack, onEmail }: {
  username: string; onBack: (name: string) => void; onEmail: () => void;
}) {
  const [name, setName] = useState(username);
  const [script, setScript] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const permitted = isQaRecoverySite(window.location.origin, import.meta.env.VITE_API_URL);
  useEffect(() => {
    if (!script) return;
    const expire = () => {setScript(""); setError("This request expired. Prepare a new reset if you still need it.");};
    const timeout = window.setTimeout(expire, 600_000);
    window.addEventListener("pagehide", expire);
    return () => {window.clearTimeout(timeout); window.removeEventListener("pagehide", expire);};
  }, [script]);
  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!permitted || pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const user = String(fields.get("username") || "").trim();
    const password = String(fields.get("newPassword") || "");
    if (!validQaUsername(user)) return setError("Check the exact QA username. Use letters, digits or . _ @ + - only.");
    if (!password.trim() || password.length < 16 || new TextEncoder().encode(password).length > 72)
      return setError("Use at least 16 characters and at most 72 UTF-8 bytes.");
    if (password !== fields.get("confirmation")) return setError("The passwords do not match.");
    setError("");
    setPending(true);
    try {
      const bcrypt = await import("bcryptjs");
      const hash = await bcrypt.hash(password, 12);
      if (!form.isConnected) return;
      setName(user);
      setScript(qaRecoverySql(user, hash, crypto.randomUUID(), Date.now()));
      form.reset();
    } catch {
      setError("Could not prepare your reset. Refresh the QA site and try again.");
    } finally {
      setPending(false);
    }
  }
  if (!permitted) return null;
  return <main className="flex min-h-screen items-center justify-center bg-muted/50 p-4">
    <Card className="w-full max-w-lg">
      <CardHeader className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><ShieldCheck size={18}/> QA · Super Admin</div>
        <CardTitle className="text-2xl">{script ? "Approve your reset in Supabase" : "Reset password without email"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {script ? <>
          <p className="text-sm">Your password for <strong className="break-all">{name}</strong> hasn’t changed yet. A signed-in QA database operator must approve this reset within 10 minutes.</p>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>Copy the reset SQL and open the QA SQL Editor.</li>
            <li>Confirm project <code className="break-all">sxbkqyuhmpvvnybvtttc</code> and the postgres role. Paste, review and run the full query once.</li>
            <li>After Supabase reports success, return here and sign in with your new password.</li>
          </ol>
          <OperatorQuery label="Copy reset SQL" sql={script}/>
          <p className="rounded-md bg-muted p-3 text-sm">Keep the SQL private. It contains a password hash and may stay in query history. Clear the clipboard after use. Approval signs out existing sessions.</p>
          <Button type="button" variant="outline" onClick={() => setScript("")}>Start over</Button>
        </> : <>
          <p className="text-sm text-muted-foreground">Choose a new password here. Approval requires access to the QA Supabase project. No email or phone is needed.</p>
          <form className="space-y-4" onSubmit={prepare}>
            <div className="space-y-2">
              <label className="block space-y-1 text-sm font-medium">QA username
                <Input name="username" autoComplete="username" maxLength={50} defaultValue={name} required readOnly={pending}/>
              </label>
              <details className="text-sm">
                <summary className="cursor-pointer font-medium underline underline-offset-4">Forgot your username?</summary>
                <p className="my-2">Run this read-only check as the QA operator. Use your own Super Admin username from the results.</p>
                <OperatorQuery label="Copy username check" sql={qaUsernameQuery}/>
              </details>
            </div>
            <label className="block space-y-1 text-sm font-medium">New password
              <Input type="password" name="newPassword" autoComplete="new-password" minLength={16} maxLength={72} required readOnly={pending}/>
              <span className="block text-xs font-normal text-muted-foreground">At least 16 characters, up to 72 UTF-8 bytes.</span>
            </label>
            <label className="block space-y-1 text-sm font-medium">Confirm new password
              <Input type="password" name="confirmation" autoComplete="new-password" required readOnly={pending}/>
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={pending}>{pending ? "Preparing securely…" : "Prepare password reset"}</Button>
          </form>
          <Button variant="ghost" className="w-full text-sm underline underline-offset-4" onClick={onEmail} disabled={pending}>Use email for other admin accounts</Button>
        </>}
        <div className="border-t pt-3">
          <Button variant={script ? "default" : "ghost"} type="button" disabled={pending} className="w-full gap-2" onClick={() => onBack(name)}>
            <ArrowLeft size={16}/> Back to sign in
          </Button>
        </div>
      </CardContent>
    </Card>
  </main>;
}
