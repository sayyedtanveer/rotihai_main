import {useEffect,useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {getApiUrl} from "@/lib/apiBase";
import {CustomerPhoneVerification,saveCustomerSession} from "./CustomerPhoneVerification";

export function useMenuLogin(destination:string){
  const [mode,setMode]=useState<"ready"|"sending"|"waiting"|"fallback"|"otp">("ready");
  const [match,setMatch]=useState(0);
  const run=useRef(0);
  useEffect(()=>{
    setMode("ready");
    return ()=>{run.current++};
  },[destination]);
  async function step(action:string){
    const response=await fetch(getApiUrl("/api/direct/menu-login"),{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({destination,action}),
      redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(8000)
    });
    if(!response.ok)throw Error();
    return response.json();
  }
  function stop(){
    run.current++;
    if(mode==="waiting"||mode==="sending")void step("cancel").catch(()=>{});
  }
  async function start(){
    const current=++run.current;
    setMode("sending");
    try{
      const request=await step("request");
      if(current!==run.current)return;
      if(!request.match)throw Error();
      setMatch(request.match);
      setMode("waiting");
      const until=Date.now()+120000;
      while(Date.now()<until){
        await new Promise(resolve=>setTimeout(resolve,2000));
        if(current!==run.current||localStorage.getItem("userToken"))return;
        if(document.hidden)continue;
        const data=await step("poll");
        if(current!==run.current||localStorage.getItem("userToken"))return;
        if(data.state==="approved" && data.accessToken && data.refreshToken && data.user){
          saveCustomerSession(data);
          return;
        }
        if(data.state!=="waiting")break;
      }
    }catch{/* Verification code remains available. */}
    if(current===run.current)setMode("fallback");
  }
  return {mode,setMode,match,start,stop,destination};
}

export function MenuLogin({login,other}:{login:ReturnType<typeof useMenuLogin>;other:()=>void}){
  const {mode,setMode,match,start,stop,destination}=login;
  return <>
    {mode==="ready" && <Button onClick={start}>Confirm on WhatsApp</Button>}
    {mode==="sending" && <p role="status">Requesting confirmation…</p>}
    {mode==="waiting" && <p role="status">Match <strong>{match}</strong> in WhatsApp. Tap “Yes, it’s me” only if it matches. Return to this tab within 2 minutes.</p>}
    {mode==="fallback" && <p role="status">Sign-in wasn’t completed. Use a verification code or reopen the menu.</p>}
    {mode==="otp"?<CustomerPhoneVerification phone="" menuDestination={destination} onVerified={saveCustomerSession}/>:
      mode!=="sending" &&
      <Button variant="outline" onClick={()=>{stop();setMode("otp")}}>Use verification code</Button>}
    <Button variant="ghost" onClick={()=>{stop();setMode("otp");other()}}>Use another number</Button>
  </>;
}
