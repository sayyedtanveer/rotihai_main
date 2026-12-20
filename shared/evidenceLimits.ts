export const MiB = 1024 * 1024;
export const formats = ["image/jpeg", "image/png", "application/pdf"];
export function kitchenPhoto(section: string, mime: string) {
  return section === "menu_readiness" && ["image/png","image/jpeg"].includes(mime);
}
export function fileError(section: string, mime: string, size: number, maxBytes?:number) {
  if (!formats.includes(mime)) return "Choose a PDF, JPG or PNG.";
  const limit = Math.min(maxBytes ?? Infinity, (kitchenPhoto(section,mime) ? 5 : 2)*MiB);
  if (!size || size > limit) return "Choose a non-empty file up to "+Number((limit/MiB).toFixed(2))+" MB. Crop empty margins or export a smaller copy. Keep all text, signatures and QR codes legible.";
}
export function fileHelp(section: string) {
  return section==="menu_readiness" ? "Kitchen photo · JPG or PNG up to 5 MB. PDF up to 2 MB." : "Upload PDF, JPG or PNG. Maximum size 2 MB.";
}
export function signature(bytes:Uint8Array) {
  const starts=(...seq:number[])=>seq.every((b,i)=>bytes[i]===b);
  if(starts(0xff,0xd8,0xff)) return "image/jpeg";
  if(starts(137,80,78,71,13,10,26,10)) return "image/png";
  if(starts(37,80,68,70,45)) return "application/pdf";
  return "";
}
export async function validateSelection(file:File, section:string) {
  const problem=fileError(section,file.type,file.size);
  if(problem) throw Error(problem);
  if(signature(new Uint8Array(await file.slice(0,8).arrayBuffer()))!==file.type)
    throw Error("File contents do not match the selected format. Export the original again.");
}
