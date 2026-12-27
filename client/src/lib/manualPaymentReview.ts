// A local customer declaration controls presentation only. Never use as payment evidence.
const declarations = new Set<string>();
const key = (id:string) => "rotihai.manual-review." + id;

export function rememberSubmission(id:string) {
  if (!id) return;
  declarations.add(id);
  try { localStorage.setItem(key(id), "1"); } catch { /* Private browser fallback. */ }
}
export function forgetSubmission(id:string) {
  declarations.delete(id);
  try { localStorage.removeItem(key(id)); } catch { /* Storage may be unavailable. */ }
}
export function awaitingReview(id:string | undefined, payment?:string | null, status?:string, outcome?:string) {
  if (!id || payment !== "pending" || !status ||
    ["cancelled","rejected","expired","failed","refunded","completed","delivered"].includes(status) ||
    (outcome && outcome !== "pending")) return false;
  try { return localStorage.getItem(key(id)) === "1" || declarations.has(id); }
  catch { return declarations.has(id); }
}
