import {useEffect} from "react";
import {useMutation} from "@tanstack/react-query";
import api from "@/lib/apiClient";

const invitationKey=(owner?:string)=>"pendingReferralCode:"+(owner||"guest");
export function pendingInvite(owner?:string) {
  try { return localStorage.getItem(invitationKey(owner)) || ""; } catch { return ""; }
}
export function saveInvite(owner:string|undefined,value:string) {
  const code=value.trim().toUpperCase();
  try {
    if(code) localStorage.setItem(invitationKey(owner),code);
    else localStorage.removeItem(invitationKey(owner));
    return true;
  } catch { return false; }
}
export function useInviteCapture(id?:string,loading=false) {
  useEffect(()=>{
    if(loading) return;
    const url=new URL(window.location.href);
    const code=url.searchParams.get("ref")?.trim().toUpperCase();
    if(id && pendingInvite()){
      if(!pendingInvite(id) && !saveInvite(id,pendingInvite())) return;
      saveInvite(undefined,"");
    }
    if(code && /^[A-Z0-9_-]{1,20}$/.test(code) && !pendingInvite(id)) saveInvite(id,code);
    if(url.searchParams.has("ref")){
      url.searchParams.delete("ref");
      history.replaceState(history.state,"",url.pathname+url.search+url.hash);
    }
  },[id,loading]);
}
export function useApplyReferral(owner?:string) {
  return useMutation({mutationFn:async(value:string)=>{
    if(!owner) throw Error("Please sign in first.");
    const referralCode=value.trim().toUpperCase();
    const {data}=await api.post("/api/referral/validate",{referralCode});
    if(!data.valid) throw Error(data.message);
    if(!saveInvite(owner,referralCode)) throw Error("Storage unavailable. Enter the code at checkout.");
    return data.message;
  }});
}
