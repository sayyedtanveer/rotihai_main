import { protectedProof } from "./onboardingFields";

export const metrics = {
  drafts: "Drafts", applicant: "Waiting for applicant", documents: "Documents pending",
  review: "Compliance review", agreement: "Agreement pending", independent: "Independent approval",
  activation: "Ready to activate", active: "Activated", corrections: "Returned for correction", rejected: "Rejected",
};
export type Metric = keyof typeof metrics;
type Group = [string, string, string[]];
const bank: Group = ["Bank & payouts", "Match the account holder to bank evidence. Enter the account twice to prevent a payout error.", ["bank_beneficiary"]];
const agreement: Group = ["Agreement", "Preview the terms. Share a private invitation so the applicant can verify their phone, accept and submit. Only they can sign.", ["agreement"]];
const partner: Group[] = [
  ["Partner type", "Check the business type chosen at intake. For a wrong category, ask a supervisor before collecting evidence.", []],
  ["Owner & contact", "Enter the legal name, business structure and authorized signatory from the proof. The applicant verifies their own mobile.", ["legal_identity","verified_mobile"]],
  ["Kitchen profile", "Use the public name customers should see, for example Sunshine Kitchen. Add cuisines and a contact email.", ["business_profile"]],
  ["Pickup location", "Confirm both addresses and the exact pickup pin with the kitchen. Keep a home address private.", ["confirmed_kitchen"]],
  ["Documents & compliance", "Enter the business state code. If GST registered, include the GSTIN, type, effective date and certificate. Check the food licence and permissions. Replace only the evidence returned for correction.", ["tax_profile","fssai_standing","permissions_review","food_safety"]],
  bank,
  ["Menu & delivery", "Check product prices, hours, capacity, allergens and settlement terms. Home chefs use RotiHai riders. Check hotel eligibility separately from delivery fees and payouts.", ["menu_readiness","delivery_configuration"]],
  agreement,
  ["Review & activation", "Resolve outstanding checks, then request an independent decision. Activation is a separate action.", []],
];
const rider: Group[] = [
  ["Personal details", "Match the rider’s legal name with their identity document.", ["legal_identity"]],
  ["Contact & emergency", "Ask for a reachable emergency contact. The rider verifies their own mobile.", ["verified_mobile","emergency_contact"]],
  ["Identity & eligibility", "Check date of birth against the submitted proof before recording eligibility.", ["age_eligibility"]],
  ["Delivery mode", "Confirm how the rider travels. Only the applicable vehicle checks appear here.", ["driving_licence","vehicle_registration","vehicle_insurance","pollution_certificate_review"]],
  bank,
  ["Safety & training", "Review food handling, road safety, equipment and required benefits with the rider.", ["rider_safety","equipment_readiness","tax_and_benefits_review"]],
  agreement,
  ["Zone & activation", "Confirm delivery PIN codes before submission. After independent approval, activate the rider. They start offline.", ["service_area"]],
];

type Check = { requirement: string; status: string; evidenceState?: unknown };
export function guide(riding: boolean, checks: Check[], state: string, approval: string) {
  const groups = riding ? rider : partner;
  const stages = groups.map(([title, help, keys], index) => {
    const last = index === groups.length - 1;
    const items = checks.filter(c => keys.includes(c.requirement) || (last && !groups.some(g => g[2].includes(c.requirement))));
    const status = items.some(c => ["rejected","correction_required","mismatch"].includes(c.status)) ? "Correct"
      : items.some(c => c.status === "missing") ? "Incomplete"
      : items.some(c => c.status !== "verified") ? "Awaiting verification"
      : last ? approval === "active" ? "Activated" : "Review"
      : items.length ? "Verified" : "Recorded";
    return {title,help,status,keys:items.map(c=>c.requirement)};
  });
  const pending = stages.findIndex(s=>s.status==="Correct");
  const next = stages.findIndex(s=>s.keys.some(k=>k!=="verified_mobile" && checks.some(c=>c.requirement===k && c.status==="missing")));
  const review = stages.findIndex(s=>s.status==="Awaiting verification");
  const current = state==="rejected" || approval!=="pending" || state==="submitted" ? stages.length-1 :
    pending>=0 ? pending : state==="under_review" && review>=0 ? review : next>=0 ? next : stages.length-1;
  return { stages, current };
}

export function classify(state:string, approval:string, checks:Check[], independent:boolean, ready:boolean, invited:boolean) {
  const tags: Metric[] = [];
  if (state==="rejected") return ["rejected"] as Metric[];
  if (approval==="active") return ["active"] as Metric[];
  if (approval==="suspended") return tags;
  if (state==="draft") tags.push("drafts");
  if (state==="needs_correction") tags.push("corrections");
  if ((invited && state==="draft") || state==="needs_correction") tags.push("applicant");
  if (checks.some(c=>c.requirement==="agreement" && c.status!=="verified")) tags.push("agreement");
  if (checks.some(c=>protectedProof.has(c.requirement) && c.requirement!=="verified_mobile" && c.status!=="verified")) tags.push("documents");
  if (independent) tags.push("independent");
  else if (approval==="pending" && ["submitted","under_review"].includes(state)) tags.push("review");
  if (approval==="approved" && ready) tags.push("activation");
  return tags;
}
