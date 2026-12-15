import {useQuery} from "@tanstack/react-query";
import {getApiUrl} from "./apiBase";

export function useRegistration(){
  const path="/api/registration-options";
  const qa=import.meta.env.VITE_API_URL?.replace(/\/$/,"")==="https://rotihai-main-uzjl.onrender.com" ||
    (typeof window!=="undefined" && window.location.hostname==="rotihai-qa-frontend.onrender.com");
  const {data}=useQuery({queryKey:[path],enabled:qa,staleTime:3000,refetchInterval:qa?15000:false,retry:false,
    queryFn:async({signal})=>{
      const res=await fetch(getApiUrl(path),{signal,cache:"no-store"});
      if(!res.ok) throw Error();
      return await res.json() as {managed:boolean;resume?:boolean;partner?:boolean;rider?:boolean};
    }});
  const managed=qa && data?.managed===true;
  return {
    managed,
    resume:managed && data.resume===true,
    business:managed || import.meta.env.VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED==="true",
    partner:managed ? data.partner===true : import.meta.env.VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED==="true",
    rider:managed ? data.rider===true : import.meta.env.VITE_ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED==="true"
  };
}
