import { fileHelp } from "@shared/evidenceLimits";
import { uploadGuide } from "@shared/uploadGuide";

export function UploadGuide({ section, rider, replace, gstProof }: { gstProof?: boolean; section: string; rider: boolean; replace: boolean }) {
  const { name, example, required } = uploadGuide(section, rider);
  return <>
    <span className="flex flex-wrap items-center gap-2 font-semibold">
      {replace ? "Replace " + name : name}
      <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">{required || gstProof ? "Required" : "Optional"}</span>
    </span>
    <span className="font-normal">{gstProof ? "Upload the GST registration certificate showing GSTIN and effective date." : "Example: " + example}</span>
    <span className="text-xs font-normal text-muted-foreground">{fileHelp(section)}</span>
  </>;
}
