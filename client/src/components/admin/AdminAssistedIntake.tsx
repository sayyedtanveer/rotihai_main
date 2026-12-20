import { previewBlob } from "@/lib/evidencePreview";
import { formats as evidenceTypes,fileHelp,validateSelection } from "@shared/evidenceLimits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { protectedProof, stepData } from "@shared/onboardingFields";
import { Button } from "@/components/ui/button";
import api from "@/lib/apiClient";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";
import { Fields, fileContents, formData, label, titles, type Values } from "@/pages/onboarding/ApplicationFields";
import { KitchenLocation } from "@/pages/onboarding/KitchenLocation";

type IntakeStep = { requirement: string; revision: number | null; evidenceState: string | null };
const fieldClass = "min-h-10 min-w-0 rounded-md border bg-background px-3 py-2";


type Controls = {onDirty:(dirty:boolean)=>void;onSaving:(busy:boolean)=>void;advance:(exit:boolean)=>void};
export function AdminAssistedIntake({ endpoint, route, steps, canRead, preferred, ...controls }: Controls & {
  endpoint: string; route: string; steps: IntakeStep[]; canRead: boolean; preferred?:string;
}) {

  const available = steps.filter(step => Object.hasOwn(stepData, step.requirement) && step.requirement !== "verified_mobile");
  const [active,setActive]=useState(()=>(available.find(s=>s.requirement===preferred)??available.find(s=>!s.revision)??available[0])?.requirement??"");
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  function change(key:string){
    if(saving || (dirty && !confirm("Discard your unsaved details?")))return;
    setDirty(false);controls.onDirty(false);setActive(key);
  }
  const selected = available.find(step => step.requirement === active);
  return <section id="intake-form" tabIndex={-1} className="min-w-0 scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-label="Assisted intake">
    <div>
      <h2 className="text-lg font-semibold">Enter details and upload documents</h2>
      <p className="mt-1 text-sm text-muted-foreground">Prepare this application with the applicant’s permission. After saving, send their invitation. They verify their mobile by OTP, review the details, accept the agreement and submit the application.</p>
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className="grid gap-1 text-sm font-medium">Application section
        <select value={active} disabled={saving} onChange={event => change(event.target.value)} className={fieldClass}>
          <option value="">Choose a section</option>
          {available.map(step => <option key={step.requirement} value={step.requirement}>
            {titles[step.requirement] ?? label(step.requirement)}{step.revision ? " · Saved" : ""}
          </option>)}
        </select>
      </label>
      {selected && <Button type="button" variant="outline" disabled={saving} onClick={() => change("")}>Close section</Button>}
    </div>
    {selected && <IntakeStepForm key={active} endpoint={endpoint} route={route} step={selected} canRead={canRead}
      onDirty={value=>{setDirty(value);controls.onDirty(value);}}
      onSaving={value=>{setSaving(value);controls.onSaving(value);}}
      advance={exit=>{
        const next=available.find(step=>!step.revision && step.requirement!==active);
        if(!exit && next){setActive(next.requirement);return;}
        controls.advance(exit);
      }} />}
  </section>;
}

function IntakeStepForm({ endpoint, route, step, canRead, onDirty,onSaving,advance }: Controls & {
  endpoint: string; route: string; step: IntakeStep; canRead: boolean;
}) {
  const queries = useQueryClient();
  const [values, setValues] = useState<Values>({});
  const [file, setFile] = useState<File>();
  const [percent,setPercent]=useState(0);
  const [image,setImage]=useState("");
  useEffect(()=>{
    setPercent(0);setImage("");
    if(!file || file.type==="application/pdf")return;
    let live=true,url="";
    validateSelection(file,step.requirement).then(()=>previewBlob(file)).then(blob=>{
      if(live){url=URL.createObjectURL(blob);setImage(url);}
    }).catch(e=>{if(live)setFailure(e.message);});
    return ()=>{live=false;if(url)URL.revokeObjectURL(url);};
  },[file,step.requirement]);
  const [fileVersion, setFileVersion] = useState(0);
  const [authorized, setAuthorized] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, markBusy] = useState(false);
  function setBusy(value:boolean){markBusy(value);onSaving(value);}
  const [confirmAccount,setConfirmAccount]=useState("");
  const [savedAt,setSavedAt]=useState("");
  const form=useRef<HTMLFormElement>(null);
  const bank=step.requirement==="bank_beneficiary";
  const [changed,setChanged]=useState(false);
  function mark(value:boolean){setChanged(value);onDirty(value);}
  useEffect(()=>{
    if(!changed || !authorized || busy || failure) return;
    const timer=setTimeout(()=>form.current?.requestSubmit(),1800);
    return ()=>clearTimeout(timer);
  },[changed,authorized,values,confirmAccount,file,busy,failure]);
  const [notice, setNotice] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [masked, setMasked] = useState<Record<string, string>>({});
  // Keep the revision from when this form opened, even if readiness refreshes while typing.
  const [revision, setRevision] = useState(step.revision ?? 0);
  const rules = stepData[step.requirement];
  const shape = rules instanceof z.ZodEffects ? rules.innerType() : rules;
  const riderArea = step.requirement === "service_area";
  const kitchen = step.requirement === "confirmed_kitchen";
  const areas = useQuery({ queryKey: [route, "assisted", "service-areas"], enabled: riderArea, retry: false,
    queryFn: async () => (await api.get<{ name: string; pincodes: string[] }[]>(route + "/assisted/service-areas")).data });
  const pins = Array.isArray(values.pincodes) ? values.pincodes as string[] : [];

  async function loadSaved() {
    setBusy(true); setFailure(""); setErrors({});
    try {
      const { data } = await api.get<{ data: Values; revision: number }>(route + "/steps/" + step.requirement);
      const next = { ...data.data };
      const placeholders: Record<string, string> = {};
      for (const [key, value] of Object.entries(next)) {
        if (typeof value === "string" && value.startsWith("••••")) {
          placeholders[key] = value;
          delete next[key];
        }
      }
      setMasked(placeholders);
      setValues(next);
      setRevision(data.revision);
      setNotice("Saved details loaded. Re-enter any masked fields before saving a revision.");
    } catch (error) { setFailure(hybridPolicyError(error, "Could not load the saved details.")); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!authorized || busy) return;
    setFailure(""); setNotice(""); setErrors({});
    if(bank && values.account!==confirmAccount){setFailure("Account numbers must match.");return;}
    const valid = rules.safeParse(formData(shape, values));
    if (!valid.success) {
      setErrors(Object.fromEntries(valid.error.issues.map(issue => [issue.path.join("."), issue.message])));
      setFailure("Check the highlighted fields and try again.");
      return;
    }
    if (protectedProof.has(step.requirement) && !file) {
      setFailure("Choose the supporting document to save this section.");
      return;
    }
    setBusy(true);setPercent(0);
    try {
      if(file)try{await validateSelection(file,step.requirement);}catch(e){setFailure((e as Error).message);return;}
      const evidence = file ? { mediaType: file.type, content: await fileContents(file) } : undefined;
      const saved = await api.put<{ revision: number }>(route + "/assisted/steps/" + step.requirement, {
        authorized: true, expectedRevision: revision, data: valid.data, ...(evidence ? { evidence } : {}),
      },{timeout:60000,onUploadProgress:event=>{if(event.total)setPercent(Math.round(event.loaded*100/event.total));}});
      mark(false);setConfirmAccount("");setSavedAt(new Date().toLocaleTimeString("en-IN"));
      setRevision(saved.data.revision); setValues({}); setMasked({}); setFile(undefined);
      setFileVersion(version => version + 1); setAuthorized(false);
      setNotice(evidence ? "Document saved." : "Saved to the application.");
      const action=((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value;
      void queries.invalidateQueries({ queryKey: [endpoint] });
      if(action==="next" || action==="exit") advance(action==="exit");
    } catch (error) { setFailure(hybridPolicyError(error, "Could not save this section.")); }
    finally { setBusy(false); }
  }

  if (!(shape instanceof z.ZodObject)) return null;
  return <form ref={form} onChange={()=>{mark(true);setFailure("");setNotice("");}} onSubmit={submit} autoComplete="off" className="min-w-0 space-y-4 rounded-lg border p-4">
    <fieldset disabled={busy} className="grid min-w-0 gap-4"><div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium">{titles[step.requirement] ?? label(step.requirement)}</h3>
      {canRead && step.revision && <Button type="button" variant="outline" size="sm" onClick={() => void loadSaved()} disabled={busy || changed}>Load saved details</Button>}
    </div>
    <p className="text-sm text-muted-foreground">All fields are required unless marked optional. Saving a change creates a new revision for review.</p>
    <Fields schema={shape} value={values} update={setValues} errors={errors} masked={masked} fieldClass={fieldClass}
      hidden={kitchen ? ["latitude", "longitude", "locationSource", "accuracyMeters", "confirmed", "country"] : riderArea ? ["pincodes"] : []} />
    {bank && <label className="grid gap-1 text-sm">Confirm account number (required)<input className={fieldClass} type="password" inputMode="numeric" autoComplete="new-password" value={confirmAccount} onChange={e=>setConfirmAccount(e.target.value)}/></label>}
    {kitchen && <div className="rh-setup"><KitchenLocation assisted values={values}
      patch={patch => setValues(existing => ({ ...existing, ...patch }))} /></div>}
    {errors.confirmed && <p className="text-sm text-destructive">Confirm the exact pickup pin.</p>}
    {riderArea && <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Delivery PIN codes</legend>
      {areas.isPending && <p role="status" className="text-sm">Loading active delivery areas…</p>}
      {areas.isError && <Button type="button" variant="outline" onClick={() => void areas.refetch()}>Retry loading delivery areas</Button>}
      {areas.data?.length === 0 && <p className="text-sm">No delivery PIN codes are currently configured.</p>}
      {[...new Set(areas.data?.flatMap(area => area.pincodes))].map(pin => <label key={pin}
        className="mr-2 inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm">
        <input type="checkbox" checked={pins.includes(pin)} disabled={pins.length >= 25 && !pins.includes(pin)}
          onChange={event => setValues({ ...values, pincodes: event.target.checked ? [...pins, pin] : pins.filter(value => value !== pin) })} />{pin}
      </label>)}
      {areas.data && pins.some(pin => !areas.data.some(area => area.pincodes.includes(pin))) &&
        <Button type="button" variant="outline" onClick={() => setValues({ ...values,
          pincodes: pins.filter(pin => areas.data.some(area => area.pincodes.includes(pin))) })}>Remove unavailable PIN codes</Button>}
      {errors.pincodes && <p className="text-sm text-destructive">{errors.pincodes}</p>}
    </fieldset>}
    <label className="grid gap-1 text-sm font-medium">
      {step.evidenceState?"Replace document":protectedProof.has(step.requirement)?"Upload document (required)":"Upload document (optional)"}
      <span className="font-normal">{fileHelp(step.requirement)}</span>
      <input key={fileVersion} className={fieldClass} type="file" accept={evidenceTypes.join(",")}
        onChange={event => setFile(event.target.files?.[0])} aria-describedby="assisted-file-help" />
      <span id="assisted-file-help" className="font-normal text-muted-foreground">
        {step.evidenceState ? "Saving a new version keeps the previous evidence in the case history." : "Uploaded files require a scan before review."}
      </span>
    </label>
    {image && <img src={image} alt="Selected evidence" className="max-h-48 max-w-full rounded-lg object-contain"/>}
    {step.evidenceState && !file && <p role="status" className="text-sm">
      Saved document · Revision {step.revision} · {step.evidenceState === "clean"
        ? "Scan cleared. Open Verification status to preview."
        : step.evidenceState === "quarantined" ? "Awaiting scan clearance. Preview is locked."
        : step.evidenceState === "rejected" ? "Rejected. Upload a replacement for review."
        : "Unavailable."}
    </p>}
    {file && busy && <div role="status"><progress max={100} value={percent} aria-label="Upload"/>{percent===100?" Processing and checking file…":" Uploading "+percent+"%"}</div>}
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={authorized} onChange={event => setAuthorized(event.target.checked)} />
      The applicant authorized me to enter these details and attach any document selected here.
    </label>
    {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <p className="text-sm text-muted-foreground" role="status">{busy?"Working…":changed?"Unsaved · A complete section saves automatically after authorization.":savedAt?"Last saved at "+savedAt:"Complete required fields, then confirm permission to save."}</p>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" value="next" disabled={!authorized || busy}>{failure?"Retry save":"Save and continue"}</Button>
      <Button type="submit" value="exit" variant="outline" disabled={!authorized || busy}>Save and exit</Button>
    </div></fieldset>
  </form>;
}
