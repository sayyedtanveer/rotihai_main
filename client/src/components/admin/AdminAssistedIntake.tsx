import { UploadGuide } from "../UploadGuide";
import { previewBlob } from "@/lib/evidencePreview";
import { formats as evidenceTypes,validateSelection } from "@shared/evidenceLimits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { intakeRules, needsGstProof, protectedProof, stepData } from "@shared/onboardingFields";
import { Button } from "@/components/ui/button";
import api from "@/lib/apiClient";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";
import { AddressChoice, addressesMatch, addressValues, Fields, fileContents, formData, label, titles, type Values } from "@/pages/onboarding/ApplicationFields";
import { KitchenLocation } from "@/pages/onboarding/KitchenLocation";

type IntakeStep = { change?:boolean; status:string; evidenceId:string|null; requirement: string; revision: number | null; evidenceState: string | null };
function displayValue(value:unknown):string {
  if(Array.isArray(value)) return value.map(displayValue).join(", ");
  if(value && typeof value==="object") return Object.values(value).filter(Boolean).map(displayValue).join(", ");
  if(typeof value==="boolean")return value?"Yes":"No";
  return String(value ?? "").trim() || "Not provided";
}
const fieldClass = "min-h-10 min-w-0 rounded-md border bg-background px-3 py-2";


type Controls = {preview:(key:string)=>void;rider:boolean;onDirty:(dirty:boolean)=>void;onSaving:(busy:boolean)=>void;advance:(exit:boolean)=>void};
export function AdminAssistedIntake({ change, endpoint, route, steps, canRead, preferred, rider, preview, ...controls }: Controls & {
  endpoint: string; route: string; change?:boolean; steps: IntakeStep[]; canRead: boolean; preferred?:string;
}) {

  const available = steps.filter(step => Object.hasOwn(stepData, step.requirement) && step.requirement !== "verified_mobile");
  const [active,setActive]=useState(()=>(available.find(s=>s.requirement===preferred)??available.find(s=>!s.revision)??available[0])?.requirement??"");
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  function switchSection(key:string){
    if(saving || (dirty && !confirm("Discard your unsaved details?")))return;
    setDirty(false);controls.onDirty(false);setActive(key);
  }
  const selected = available.find(step => step.requirement === active);
  return <section id="intake-form" tabIndex={-1} className="min-w-0 scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-label="Assisted intake">
    <div>
      {change ? <h2 className="text-lg font-semibold">Request a profile change</h2> : <><h2 className="text-lg font-semibold">Enter details and upload documents</h2>
      <p className="mt-1 text-sm text-muted-foreground">Prepare this application with the applicant’s permission. After saving, send their invitation. They verify their mobile by OTP, review the details, accept the agreement and submit the application.</p></>}
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
      <label className="grid gap-1 text-sm font-medium">Application section
        <select value={active} disabled={saving} onChange={event => switchSection(event.target.value)} className={fieldClass}>
          <option value="">Choose a section</option>
          {available.map(step => <option key={step.requirement} value={step.requirement}>
            {titles[step.requirement] ?? label(step.requirement)}{step.revision ? " · Saved" : ""}
          </option>)}
        </select>
      </label>
      {selected && <Button type="button" variant="outline" disabled={saving} onClick={() => switchSection("")}>Close section</Button>}
    </div>
    {selected && <IntakeStepForm preview={preview} rider={rider} key={route+":"+active} endpoint={endpoint} route={route} step={{...selected,change}} canRead={canRead}
      onDirty={value=>{setDirty(value);controls.onDirty(value);}}
      onSaving={value=>{setSaving(value);controls.onSaving(value);}}
      advance={exit=>{
        const next=available.find(step=>!step.revision && step.requirement!==active);
        if(!exit && next){setActive(next.requirement);return;}
        controls.advance(exit);
      }} />}
  </section>;
}

function IntakeStepForm({ preview, rider, endpoint, route, step, canRead, onDirty,onSaving,advance }: Controls & {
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
    if(revision || !changed || !authorized || busy || failure) return;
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
  const [sameAddress, setSameAddress] = useState(true);
  const kitchen = step.requirement === "confirmed_kitchen";
  const areas = useQuery({ queryKey: [route, "assisted", "service-areas"], enabled: riderArea, retry: false,
    queryFn: async () => (await api.get<{ name: string; pincodes: string[] }[]>(route + "/assisted/service-areas")).data });
  const pins = Array.isArray(values.pincodes) ? values.pincodes as string[] : [];

  const [editing, setEditing] = useState(!step.revision);
  const [loaded, setLoaded] = useState(0);
  const [retry, setRetry] = useState(0);
  const [replace, setReplace] = useState(false);
  const target = Math.max(step.revision ?? 0, revision);
  const waiting = !editing && canRead && target > loaded;
  const keep = canRead && step.evidenceState === "clean" && step.evidenceId && revision === step.revision
    ? step.evidenceId : undefined;
  useEffect(() => {
    if (!waiting) return;
    const controller = new AbortController();
    setFailure("");
    void api.get<{data:Values;revision:number}>(route + "/steps/" + step.requirement, {signal:controller.signal})
      .then(({data}) => {
        if(controller.signal.aborted)return;
        const next = { ...data.data };
        const placeholders: Record<string,string> = {};
        for(const [key,value] of Object.entries(next)){
          if(typeof value === "string" && value.startsWith("\u2022".repeat(4))){
            placeholders[key]=value;
            delete next[key];
          }
        }
        setSameAddress(addressesMatch(next));
        setValues(next);setMasked(placeholders);setLoaded(data.revision);setRevision(data.revision);
      }).catch(error=>{
        if(!controller.signal.aborted)setFailure(hybridPolicyError(error,"Could not load the saved details."));
      });
    return ()=>controller.abort();
  },[waiting,target,route,step.requirement,retry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !authorized || busy) return;
    setFailure(""); setNotice(""); setErrors({});
    if(Object.keys(masked).some(key=>!(key==="gstin"&&step.requirement==="tax_profile"&&values.gstRegistered===false)&&!values[key])){setFailure("Re-enter the masked fields before saving.");return;}
    if(bank && values.account!==confirmAccount){setFailure("Account numbers must match.");return;}
    const valid = intakeRules(step.requirement, !rider).safeParse(formData(shape, kitchen ? addressValues(values,sameAddress) : values));
    if (!valid.success) {
      setErrors(Object.fromEntries(valid.error.issues.map(issue => [issue.path.join("."), issue.message])));
      setFailure("Check the highlighted fields and try again.");
      return;
    }
    if ((protectedProof.has(step.requirement) || needsGstProof(step.requirement,values) || replace || step.evidenceState) && !file && (!keep || replace)) {
      setFailure("Choose the supporting document to save this section.");
      return;
    }
    setBusy(true);setPercent(0);
    try {
      if(file)try{await validateSelection(file,step.requirement);}catch(e){setFailure((e as Error).message);return;}
      const evidence = file ? { mediaType: file.type, content: await fileContents(file) } : undefined;
      const saved = await api.put<{ revision: number }>(route + "/assisted/steps/" + step.requirement, {
        ...(step.change ? {profileChange:true}:{}), authorized: true, expectedRevision: revision, data: valid.data, ...(evidence ? { evidence } : keep ? {keepEvidenceId:keep} : {}),
      },{timeout:60000,onUploadProgress:event=>{if(event.total)setPercent(Math.round(event.loaded*100/event.total));}});
      mark(false);setConfirmAccount("");setSavedAt(new Date().toLocaleTimeString("en-IN"));
      setRevision(saved.data.revision);setFile(undefined);setReplace(false);setEditing(false);
      const safe = {...valid.data} as Values;
      const hidden:Record<string,string>={};
      for(const key of ["account","mobile","pan"]){
        const raw=safe[key];
        if(typeof raw==="string"){hidden[key]="\u2022".repeat(4)+raw.slice(-4);delete safe[key];}
      }
      setSameAddress(addressesMatch(safe));
      setValues(canRead?safe:{});setMasked(hidden);setLoaded(saved.data.revision);
      setFileVersion(version => version + 1); setAuthorized(false);
      setNotice(evidence ? "Document saved." : "Saved to the application.");
      const action=((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value;
      void queries.invalidateQueries({ queryKey: [endpoint,route.slice(route.lastIndexOf("/")+1)] });
      if(action==="next" || action==="exit") advance(action==="exit");
    } catch (error) { setFailure(hybridPolicyError(error, "Could not save this section.")); }
    finally { setBusy(false); }
  }

  if (!(shape instanceof z.ZodObject)) return null;
  if (waiting) return <div role="status" className="rounded-lg border p-4 text-sm">
    {failure ? <>{failure} <Button variant="outline" onClick={()=>setRetry(n=>n+1)}>Retry</Button></> : "Loading saved details…"}
  </div>;
  const documentStatus = step.evidenceState && step.revision === revision && <div className="flex flex-wrap items-center gap-2 text-sm">
    <span>Saved document · {keep ? "Scan cleared" : step.evidenceState==="quarantined" ? "Awaiting scan clearance" : step.evidenceState}</span>
    {keep && <Button type="button" size="sm" variant="outline" onClick={()=>preview(step.requirement)}>Preview</Button>}
    {canRead && !replace && <Button type="button" size="sm" variant="outline" onClick={()=>{setEditing(true);setReplace(true);}}>Replace document</Button>}
  </div>;
  if(!editing) return <section className="space-y-4 rounded-lg border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{titles[step.requirement] ?? label(step.requirement)}</h3>
      <span role="status" className="text-sm">Saved · {step.revision!==revision ? "Updating status" : step.status==="verified" ? "Verified" : step.status==="submitted" ? "Pending verification" : label(step.status)}</span>
    </div>
    {canRead ? <dl className="grid gap-3 sm:grid-cols-2">
      {Object.entries({...values,...masked}).map(([key,value])=><div key={key} className="min-w-0">
        <dt className="text-sm capitalize text-muted-foreground">{label(key)}</dt>
        <dd className="break-words font-medium">{displayValue(value)}</dd>
      </div>)}
    </dl> : <p>Saved. You need document access to view these details.</p>}
    {documentStatus}
    {step.change && step.status==="submitted" ? <p>Change awaiting independent review. The approved version remains active.</p> : canRead && <Button type="button" variant="outline" onClick={()=>setEditing(true)}>{step.change?"Request change":"Edit Details"}</Button>}
  </section>;
  return <form ref={form} onChange={()=>{mark(true);setFailure("");setNotice("");}} onSubmit={submit} autoComplete="off" className="min-w-0 space-y-4 rounded-lg border p-4">
    <fieldset disabled={busy} className="grid min-w-0 gap-4"><div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium">{titles[step.requirement] ?? label(step.requirement)}</h3>
      {!!revision && <Button type="button" variant="outline" size="sm" onClick={()=>{
        mark(false);setLoaded(0);setEditing(false);setFailure("");setErrors({});setReplace(false);
        setFile(undefined);setConfirmAccount("");setAuthorized(false);setNotice("");
      }}>Cancel edit</Button>}
    </div>
    <p className="text-sm text-muted-foreground">All fields are required unless marked optional. Saving a change creates a new revision for review.</p>
    {kitchen && <AddressChoice checked={sameAddress} onChange={same=>{
      setSameAddress(same);setErrors({});
    }} />}
    <Fields schema={shape} value={values} update={next=>setValues(kitchen && next.kitchenAddress!==values.kitchenAddress
      ? {...next, confirmed:false, locationSource:undefined} : next)} errors={errors} masked={masked} fieldClass={fieldClass}
      hidden={kitchen ? ["latitude", "longitude", "locationSource", "accuracyMeters", "confirmed", "country", ...(sameAddress ? ["businessAddress"] : [])] : riderArea ? ["pincodes"] : rider && step.requirement === "legal_identity" ? ["constitution","authorizedName"] : []} />
    {bank && <label className="grid gap-1 text-sm">Confirm account number (required)<input className={fieldClass} type="password" inputMode="numeric" autoComplete="new-password" value={confirmAccount} onChange={e=>setConfirmAccount(e.target.value)}/></label>}
    {kitchen && <div className="rh-setup"><KitchenLocation assisted values={values}
      patch={patch => {
        mark(true);setFailure("");setNotice("");
        setErrors(previous=>({...previous,confirmed:""}));
        setValues(existing => ({ ...existing, ...patch }));
      }} /></div>}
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
    {documentStatus}
    {keep && !replace && <p className="text-sm">Your saved document will be used for this revision.</p>}
    {(!keep || replace) && <label className="grid gap-1 text-sm font-medium">
      <UploadGuide gstProof={needsGstProof(step.requirement,values)} section={step.requirement} rider={rider} replace={!!step.evidenceState} />
      <input key={fileVersion} className={fieldClass} type="file" accept={evidenceTypes.join(",")}
        onChange={event => setFile(event.target.files?.[0])} aria-describedby="assisted-file-help" />
      <span id="assisted-file-help" className="font-normal text-muted-foreground">
        {step.evidenceState ? "Saving a new version keeps the previous evidence in the case history." : "Uploaded files require a scan before review."}
      </span>
    </label>}
    {image && <img src={image} alt="Selected evidence" className="max-h-48 max-w-full rounded-lg object-contain"/>}
    {file && busy && <div role="status"><progress max={100} value={percent} aria-label="Upload"/>{percent===100?" Processing and checking file…":" Uploading "+percent+"%"}</div>}
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={authorized} onChange={event => setAuthorized(event.target.checked)} />
      The applicant authorized me to enter these details and attach any document selected here.
    </label>
    {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <p className="text-sm text-muted-foreground" role="status">{busy?"Working…":revision?"Confirm permission and save your changes.":changed?"Unsaved · A complete section saves automatically after authorization.":savedAt?"Last saved at "+savedAt:"Complete required fields, then confirm permission to save."}</p>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" value="next" disabled={!authorized || busy}>{failure?"Retry save":step.change?"Submit change for review":"Save and continue"}</Button>
      {!step.change && <Button type="submit" value="exit" variant="outline" disabled={!authorized || busy}>Save and exit</Button>}
    </div></fieldset>
  </form>;
}
