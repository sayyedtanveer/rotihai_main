import { useState, type FormEvent } from "react";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card,CardContent,CardHeader,CardTitle } from "@/components/ui/card";

export default function AdminPasswordRecovery({mode,username,temporaryPassword,onBack}:{
  mode:"temporary"|"forgot";username:string;temporaryPassword:string;onBack:()=>void;
}) {
  const [name,setName]=useState(username);
  const [step,setStep]=useState<"request"|"change"|"done">(mode==="temporary"?"change":"request");
  const [code,setCode]=useState("");
  const [password,setPassword]=useState("");
  const [confirmation,setConfirmation]=useState("");
  const [pending,setPending]=useState(false);
  const [message,setMessage]=useState("");
  async function submit(event:FormEvent) {
    event.preventDefault();
    if(pending)return;
    setMessage("");
    if (step === "change" && (password.length < 14 || new TextEncoder().encode(password).length > 72)) {
      setMessage("Use a new password of at least 14 characters and at most 72 bytes.");
      return;
    }
    if (mode === "temporary" && password === temporaryPassword) {
      setMessage("Choose a password different from your temporary password.");
      return;
    }
    if(step==="change" && password!==confirmation){setMessage("The passwords do not match.");return;}
    setPending(true);
    try {
      if(step==="request"){
        const response=await api.post("/api/admin/auth/forgot-password",{username:name});
        setMessage(response.data.message);setStep("change");
      } else {
        await api.post("/api/admin/auth/finish-password",mode==="temporary"?
          {method:"temporary",username:name,currentPassword:temporaryPassword,newPassword:password}:
          {method:"email",code:code.trim(),newPassword:password});
        setPassword("");setConfirmation("");setCode("");setStep("done");
      }
    } catch(error:any){setMessage(error.response?.data?.message??"Could not complete this request. Please try again.");}
    finally{setPending(false);}
  }
  return <main className="flex min-h-screen items-center justify-center bg-muted p-4"><Card className="w-full max-w-md">
    <CardHeader><CardTitle>{step==="done"?"Password changed":mode==="temporary"?"Replace your temporary password":"Recover your Admin password"}</CardTitle></CardHeader>
    <CardContent className="space-y-4">{step==="done"?<p>Sign in with your new password.</p>:<form className="space-y-4" onSubmit={submit} noValidate={mode==="temporary"}>
      {step==="request"?<><label className="block">Admin username<Input required autoComplete="username" value={name} onChange={e=>setName(e.target.value)}/></label><p className="text-sm text-muted-foreground">We’ll send a code to your registered email. Super Admin accounts use operator recovery.</p></>:
        <>{mode==="forgot"&&<label className="block">Email recovery code<Input required autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/></label>}
          <label className="block">New password (at least 14 characters)<Input required minLength={14} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
          <label className="block">Confirm new password<Input required type="password" autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label></>}
      {message&&<p role={mode==="temporary"?"alert":"status"}>{message}</p>}<Button type="submit" disabled={pending}>{pending?"Please wait…":step==="request"?"Send recovery code":"Save password"}</Button>
    </form>}<Button variant="ghost" onClick={onBack}>Back to sign in</Button></CardContent></Card></main>;
}

