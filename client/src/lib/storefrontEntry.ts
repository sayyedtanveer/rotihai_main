import {getApiUrl} from "./apiBase";

export const qaStorefront = window.location.origin === "https://rotihai-qa-frontend.onrender.com";
let proof = "";
const entryPath = window.location.pathname;
if(qaStorefront && entryPath.startsWith("/order/") && window.location.hash.startsWith("#wa=")){
  proof=window.location.hash.slice(4);
  history.replaceState(history.state,"",entryPath);
}

// One consumption only. Failures leave ordinary guest or signed-in ordering available.
export type MenuHint={suffix:string;destination:string};
export async function compareEntry(chef:string,access:string|null,onHint:(hint:MenuHint)=>void){
  if(!proof || location.pathname!==entryPath)return;
  const token=proof;
  proof="";
  if(!/^[A-Za-z0-9_-]{40,700}$/.test(token))return "unavailable";
  try{
    const response=await fetch(getApiUrl("/api/direct/web-entry"),{
      method:"POST",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",
      headers:{"Content-Type":"application/json",...(access?{Authorization:"Bearer "+access}:{})},
      body:JSON.stringify({chef,token}),signal:AbortSignal.timeout(8000)
    });
    if(!response.ok)return "unavailable";
    const data=await response.json();
    if(!access && data.account==="guest" && /^\d{4}$/.test(data.suffix) && typeof data.destination==="string")
      onHint({suffix:data.suffix,destination:data.destination});
    return data.account==="different"?"different":data.account==="matching"?"matching":"guest";
  }catch{return "unavailable";}
}
