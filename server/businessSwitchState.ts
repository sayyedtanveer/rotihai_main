import type { Choice } from "../shared/businessChoices";

// Only the verified hosted QA installer supplies a snapshot. No mutation of process.env.
let settings:ReadonlyMap<Choice,boolean>|undefined;
let lastRead=0;
export function replaceChoices(next:ReadonlyMap<Choice,boolean>) {
  settings=next;
  lastRead=Date.now();
  for(const start of activation) {
    activation.delete(start);
    try {start();} catch {console.warn("QA feature setup unavailable");}
  }
}
export function managedChoices() {return settings!==undefined}
export function choicesFresh() {
  return settings!==undefined && Date.now()-lastRead < 15000;
}
export function businessOn(id:Choice,legacy=true) {
  if (!settings) return legacy;
  return choicesFresh() && settings.get(id)===true;
}
export function hybridForNewOrders(legacy:boolean) {
  // A preference alone must never select unreviewed pricing or dispatch.
  return businessOn("hybrid",legacy) && (legacy ||
    (process.env.ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED==="true" &&
     process.env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED==="true" &&
     process.env.ROTIHAI_QA_FEATURES_ENABLED==="true"));
}

const activation=new Set<()=>void>();
// Late manual SQL installation must not require a server restart.
export function onBusinessSetup(start:()=>void) {
  if (managedChoices()) start();
  else if(process.env.ROTIHAI_HOSTED_QA==="true") activation.add(start);
}
