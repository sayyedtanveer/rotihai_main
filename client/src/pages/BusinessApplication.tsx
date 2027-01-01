import { previewBlob } from "@/lib/evidencePreview";
import { UploadGuide } from "../components/UploadGuide";
import {signature,validateSelection} from "@shared/evidenceLimits";
import { useRegistration } from "@/lib/useRegistration";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/apiBase";
import { intakeRules, needsGstProof, protectedProof, stepData } from "@shared/onboardingFields";
import { AddressChoice, addressesMatch, addressValues, Fields, fileContents, formData, label, titles, type Values } from "./onboarding/ApplicationFields";
import { ApplicantStart } from "./onboarding/ApplicantStart";
import { KitchenLocation } from "./onboarding/KitchenLocation";
import { PartnerMenuDrafts } from "./onboarding/PartnerMenuDrafts";
import { referencePlaceholders, riderReferenceCopy, stepHindi, wizardCopy, type Locale } from "./onboarding/strings";
import { ArrowLeft, ArrowRight, Bike, Camera, CheckCircle2, ChefHat, ChevronRight, ClipboardCheck, CloudOff, Clock3, Languages, LoaderCircle, LockKeyhole, MapPin, Utensils, Wallet } from "lucide-react";
import "./onboarding/partner-onboarding.css";

type DeliveryArea = { id: string; name: string; pincodes: string[]; latitude?: number | null; longitude?: number | null };

function nearbyAreas(areas: DeliveryArea[], position?: GeolocationCoordinates) {
  if (!position) return areas;
  const distance = (area: DeliveryArea) => {
    if (area.latitude == null || area.longitude == null) return Infinity;
    const radians = Math.PI / 180;
    const lat = (area.latitude - position.latitude) * radians;
    const lng = (area.longitude - position.longitude) * radians;
    return Math.sin(lat / 2) ** 2 + Math.cos(position.latitude * radians) * Math.cos(area.latitude * radians) * Math.sin(lng / 2) ** 2;
  };
  return [...areas].sort((a, b) => distance(a) - distance(b));
}
type Step = { requirement: string; status: string; evidenceState: string | null; revision?: number; verifiedByOtp?: boolean };
type Application = {
  caseId?: string;
  kind: "partner" | "rider"; state: string; approvalState: string; canRequestChange?:boolean; ready: boolean;
  steps: Step[]; acceptedAt: string | null; canAcceptAgreement?: boolean; signedCopyAllowed?:boolean;
  intakeOtpRequired?: boolean;
  canVerifyMobile?: boolean;
  assisted?: boolean;
  agreement?: { id: string; terms: string; version: number; content_digest: string; effective_from?: string };
  localQa?: { enabled: boolean; enrolled: boolean; steps?: string[]; missing?: string[]; phase?: string };
  timeline?: { event: string; created_at: string }[];
  correction?: string | null;
  supportedPickup?: boolean | null;
  businessType?: string;
  menuSubmitted?: boolean | null;
  suggestedProfile?: { publicName: string; email: string } | null;
};
const path = "/api/business-operations/application";
const applicantStatuses: Record<string, string> = {
  submitted: "Application submitted", resubmitted: "Application resubmitted", start_review: "Review started",
  request_correction: "Correction requested", reject: "Application rejected",
  application_approved: "Approved, awaiting activation", application_active: "Activated", application_suspended: "Suspended",
};
const needsAttention = (status: string) => ["missing", "correction_required", "rejected", "mismatch"].includes(status);
const partnerStages = [
  { title: ["Account & Kitchen", "Account aur kitchen"], requirements: ["verified_mobile", "business_profile", "confirmed_kitchen", "delivery_configuration"] },
  { title: ["Documents & Bank", "Documents aur bank"], requirements: ["legal_identity", "fssai_standing", "tax_profile", "permissions_review", "food_safety", "bank_beneficiary"] },
  { title: ["Menu Setup", "Menu taiyar karein"], requirements: ["menu_readiness"] },
  { title: ["Agreement & Submit", "Agreement aur submit"], requirements: ["agreement"] },
];
const partnerOrder = partnerStages.flatMap(stage => stage.requirements);
const riderOrder = ["legal_identity", "verified_mobile", "age_eligibility", "service_area", "emergency_contact", "driving_licence",
  "vehicle_registration", "vehicle_insurance", "pollution_certificate_review", "bank_beneficiary", "rider_safety",
  "equipment_readiness", "tax_and_benefits_review", "agreement"];
const stepIcons = { confirmed_kitchen: MapPin, bank_beneficiary: Wallet, menu_readiness: Utensils, agreement: ClipboardCheck };
const stepHelp: Record<string, [string, string]> = {
  legal_identity: ["Use the name shown on your supporting document.", "Document par diya hua naam likhein."],
  business_profile: ["Tell customers what your kitchen is known for.", "Batayein ki aapki kitchen kis khaane ke liye jaani jaati hai."],
  confirmed_kitchen: ["Enter the address, then show riders where to pick up orders.", "Pata likhein aur rider ke liye pickup ki jagah dikhayein."],
  fssai_standing: ["Keep your current FSSAI registration or licence handy.", "Apna FSSAI registration ya licence paas rakhein."],
  bank_beneficiary: ["Enter the account where you’d like to receive payouts.", "Jis account mein payment chahiye, uski details likhein."],
  menu_readiness: ["Tell us when you cook and how many orders you can prepare.", "Batayein aap kab khana banate hain aur kitne orders taiyaar kar sakte hain."],
  agreement: ["Read the current terms before you accept.", "Sweekar karne se pehle shartein padhein."],
};

class ApplicationError extends Error {
  constructor(message: string, readonly status: number, readonly fields?: string[]) { super(message); }
}

async function request<T>(token: string, suffix = "", method = "GET", body?: unknown, caseId?: string): Promise<T> {
  if (method !== "GET" && !navigator.onLine) throw new Error("You’re offline. Your edits are still here. Reconnect to save them.");
  const rider = new URLSearchParams(window.location.search).get("kind") === "rider";
  const riderAccountRoute = rider && /^\/(start|otp\/|register|contact\/phone\/|session$|session\/email-code(?:\/|$))/.test(suffix);
  const response = await fetch(getApiUrl(path + (riderAccountRoute ? "/rider" : "") + suffix + (rider ? "?kind=rider" : "")), {
    method, credentials: token ? "omit" : "include", cache: "no-store", referrerPolicy: "no-referrer",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(caseId ? { "X-RotiHai-Application-Case": caseId } : {}),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ApplicationError(data?.message || "The application service is temporarily unavailable.", response.status, data?.fields);
  return data;
}

const initialToken = () => {
  const value = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return /^[0-9a-f]{64}$/.test(value) ? value : "";
};

function ApplicationMobileVerification({ kind, send, verified, collectMobile = false }: {
  kind: Application["kind"];
  send: <T>(suffix: string, method: string, body?: unknown) => Promise<T>;
  verified: () => void;
  collectMobile?: boolean;
}) {
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const prefix = collectMobile ? "/contact/phone" : (kind === "rider" ? "/rider" : "") + "/assisted/otp";
  const requestCode = useMutation({
    mutationFn: () => send<{ challenge: string; qaTest?: boolean }>(prefix + "/send", "POST", collectMobile ? { phone } : undefined),
    onSuccess: data => { setChallenge(data.challenge); setCode(""); },
  });
  const verify = useMutation({
    mutationFn: () => send(prefix + "/verify", "POST", { challenge, code, ...(collectMobile ? { phone } : {}) }),
    onSuccess: () => { setCode(""); verified(); },
  });
  const failure = verify.error ?? requestCode.error;
  const busy = requestCode.isPending || verify.isPending;
  return <section className="rh-card mx-auto max-w-lg space-y-4 p-5">
    <h2 className="rh-heading text-xl">Verify your mobile number</h2>
    <p className="text-sm">{requestCode.data?.qaTest ? "QA test mode. Enter the six-digit test code from the Super Admin. No SMS was sent." : collectMobile
      ? "Verify the mobile number you will use for this account. This step is required before approval."
      : "Request a code for the mobile number on this application to review the saved details and read the agreement."}</p>
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (!busy && /^\d{6}$/.test(code)) verify.mutate(); }}>
      {collectMobile && <label className="grid gap-1 text-sm font-medium">Mobile number
        <input className="rh-control" value={phone} onChange={event => { setPhone(event.target.value); setChallenge(""); setCode(""); }}
          type="tel" autoComplete="tel" inputMode="tel" disabled={busy} />
      </label>}
      {challenge && <label className="grid gap-1 text-sm font-medium">Verification code
        <input className="rh-control" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
      </label>}
      <div className="flex flex-wrap gap-2">
        {challenge && <Button type="submit" className="rh-primary" disabled={busy || code.length !== 6}>Verify code</Button>}
        <Button type="button" variant={challenge ? "outline" : "default"} disabled={busy || (collectMobile && !phone.trim())} onClick={() => { verify.reset(); requestCode.mutate(); }}>
          {requestCode.isPending ? "Sending…" : challenge ? "Send a new code" : "Send verification code"}
        </Button>
      </div>
    </form>
    {failure && <p role="alert" className="rh-alert p-3 text-sm">{failure.message}</p>}
  </section>;
}

export default function BusinessApplication() {
  const registrationOptions = useRegistration();
  const partnerSelfService = registrationOptions.partner;
  const localTestMode = import.meta.env.VITE_ROTIHAI_LOCAL_TEST_MODE === "true" &&
    ["127.0.0.1", "localhost", "10.0.2.2"].includes(window.location.hostname);
  const [token, setToken] = useState(initialToken);
  const [entry] = useState(() => new URLSearchParams(window.location.search));
  const riderEntry = entry.get("kind") === "rider";
  const selfService = riderEntry ? registrationOptions.rider : partnerSelfService;
  const [handoff] = useState(() => window.location.hash.match(/^#handoff=([0-9a-f]{64})$/)?.[1]);
  const [handoffError, setHandoffError] = useState("");
  const [reauthenticate, setReauthenticate] = useState(false);
  const [opening, setOpening] = useState(Boolean(handoff));
  const [locale, setLocale] = useState<Locale>(() => localStorage.getItem("rotihai-application-language") === "hi" ? "hi" : "en");
  const words = wizardCopy[locale];
  const stepName = (requirement: string) => (locale === "hi" ? stepHindi[requirement] : undefined) ?? titles[requirement] ?? label(requirement);
  const chooseLanguage = (language: Locale) => {
    setLocale(language);
    localStorage.setItem("rotihai-application-language", language);
  };
  const [online, setOnline] = useState(() => navigator.onLine);
  const exchanged = useRef(false);
  const [selected, select] = useState<string | undefined>(entry.get("section") === "menu" ? "menu_readiness" : undefined);
  const [values, setValues] = useState<Values>({});
  const [uploadPercent,setUploadPercent]=useState(0);
  const [signedCopy,setSignedCopy]=useState<File>();
  const [file, setFile] = useState<File>();
  const riderCamera = useRef<HTMLInputElement>(null);
  const [evidencePreview, setEvidencePreview] = useState("");
  const previewEvidence = file?.type === "image/jpeg" || file?.type === "image/png";
  useEffect(() => {
    if (!file || !previewEvidence) {
      setEvidencePreview("");
      return;
    }
    let active=true, url="";
    setEvidencePreview("");
    void previewBlob(file).then(blob=>{
      if(active){url=URL.createObjectURL(blob);setEvidencePreview(url);}
    }).catch(()=>{if(active)setEvidencePreview("");});
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  }, [file, previewEvidence]);
  const [areaPosition, setAreaPosition] = useState<GeolocationCoordinates>();
  const [areaMessage, setAreaMessage] = useState("");
  const [locatingArea, setLocatingArea] = useState(false);
  const [consent, setConsent] = useState(false);
  const [confirmedAgreement, confirmAgreement] = useState<string>();
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [masked, setMasked] = useState<Record<string, string>>({});
  const [savedRevision, setSavedRevision] = useState<number>();
  const [hydrating, setHydrating] = useState(false);
  const [menuDirty, setMenuDirty] = useState(false);
  const [menuPanel, setMenuPanel] = useState(entry.get("section") === "menu");
  const [sameAddress, setSameAddress] = useState(true);
  const [checklistOpen, setChecklistOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const heading = useRef<HTMLHeadingElement>(null);
  const applicationReview = useRef<HTMLHeadingElement>(null);
  const hydrated = useRef("");
  const lastSaved = useRef("");
  const [savedValues, setSavedValues] = useState("");
  const query = useQueryClient();
  useEffect(() => {
    if (initialToken() || handoff) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    return () => { query.removeQueries({ queryKey: [path] }); };
  }, [handoff, query]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  const [inviteEntry, setInviteEntry] = useState(entry.get("intent") === "invite");
  const enteringInvite = inviteEntry && !token;
  const application = useQuery({
    queryKey: [path, token], queryFn: () => request<Application>(token), enabled: !enteringInvite && (!!token || selfService || registrationOptions.resume) && !opening && !handoffError, retry: false,
    refetchInterval: query => query.state.data ? 30000 : false,
  });
  useEffect(() => {
    if (!handoff || exchanged.current) return;
    exchanged.current = true;
    void request("", "/session/handoff", "POST", { handoff })
      .catch((failure: Error) => setHandoffError(failure.message))
      .finally(() => setOpening(false));
  }, [handoff]);
  const record = enteringInvite ? undefined : application.data;
  const currentCase = record?.caseId;
  const previousCase = useRef<string>();
  const authenticatedRequest = useCallback(async <T,>(suffix: string, method?: string, body?: unknown) => {
    try { return await request<T>(token, suffix, method, body, currentCase); }
    catch (error) {
      if (error instanceof ApplicationError && error.status === 401) setReauthenticate(true);
      throw error;
    }
  }, [token, currentCase]);
  const sequence = record?.kind === "rider" ? riderOrder : partnerOrder;
  const steps = (record?.steps ?? []).filter(step => !record?.localQa?.enrolled || record.localQa.steps?.includes(step.requirement)).sort((a, b) => {
    const index = (requirement: string) => sequence.includes(requirement) ? sequence.indexOf(requirement) : sequence.length;
    return index(a.requirement) - index(b.requirement);
  });
  const active = (steps.some(step => step.requirement === selected) ? selected : undefined)
    ?? steps.find(step => needsAttention(step.status))?.requirement ?? "agreement";
  const currentPartnerStage = menuPanel ? 2 : Math.max(0, partnerStages.findIndex(stage => stage.requirements.includes(active)));
  const checklistSteps = record?.kind === "partner"
    ? steps.filter(step => partnerStages[currentPartnerStage].requirements.includes(step.requirement))
    : steps;
  const serviceAreas = useQuery({
    queryKey: [path, "service-areas", currentCase],
    queryFn: () => authenticatedRequest<DeliveryArea[]>("/service-areas"),
    enabled: record?.kind === "rider" && active === "service_area",
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    refetchInterval: 30000,
  });
  const activeStep = steps.find(step => step.requirement === active);
  const rules = stepData[active];
  const validation = intakeRules(active, record?.kind === "partner");
  const gstProof = needsGstProof(active, values);
  const shape = rules instanceof z.ZodEffects ? rules.innerType() : rules;
  const changeStep = (step: string) => {
    if (step === active && selected && !menuPanel) {
      if (!window.matchMedia("(min-width: 1024px)").matches) setChecklistOpen(false);
      heading.current?.focus();
      return;
    }
    if ((dirty || menuDirty) && !window.confirm("Leave this step and discard the changes you haven’t saved?")) return;
    hydrated.current = "";
    setHydrating(false);
    setSameAddress(true);
    setMenuPanel(false);
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      setChecklistOpen(false);
      requestAnimationFrame(() => heading.current?.focus());
    }
    select(step); setValues({}); setSavedValues(""); setSavedRevision(undefined); setMasked({}); setFieldErrors({});
    setFile(undefined);setSignedCopy(undefined); setErrors([]); setConsent(false); confirmAgreement(undefined); action.reset();
  };
  const chooseFile=async(value?:File)=>{
    setFile(undefined);setUploadPercent(0);
    if(!value)return;
    try{await validateSelection(value,active);select(active);setFile(value);setErrors([]);}
    catch(error){setErrors([(error as Error).message]);}
  };
  async function chooseRiderPhoto(photo: File) {
    if (photo.type) return chooseFile(photo);
    try {
      const type = signature(new Uint8Array(await photo.slice(0, 8).arrayBuffer()));
      await chooseFile(type.startsWith("image/") ? new File([photo], photo.name, { type }) : photo);
    } catch {
      setErrors(["Couldn’t read this photo. Take it again or choose a JPG or PNG file."]);
    }
  }
  const action = useMutation({
    mutationFn: async (input: { suffix: string; method: string; body?: unknown; formSnapshot?: string; attachment?: File }) => {
      let body = input.body;
      if (input.attachment) {
        const prepared = input.attachment;
        await validateSelection(prepared,input.suffix.split("/").at(-1)??"");
        body = { ...(body as Record<string, unknown>), evidence: { mediaType: prepared.type, content: await fileContents(prepared) } };
        setUploadPercent(0);
        return new Promise<unknown>((resolve,reject)=>{
          const xhr=new XMLHttpRequest();
          xhr.open(input.method,getApiUrl(path+input.suffix+(record?.kind==="rider"?"?kind=rider":"")));
          xhr.withCredentials=!token;xhr.timeout=60000;
          xhr.setRequestHeader("Content-Type","application/json");
          if(token)xhr.setRequestHeader("Authorization","Bearer "+token);
          if(currentCase)xhr.setRequestHeader("X-RotiHai-Application-Case",currentCase);
          xhr.upload.onprogress=e=>{if(e.lengthComputable)setUploadPercent(Math.round(e.loaded*100/e.total));};
          xhr.responseType="json";
          xhr.onload=()=>{
            if(xhr.status===401)setReauthenticate(true);
            if(xhr.status>=200 && xhr.status<300 && xhr.response)resolve(xhr.response);
            else if (record?.kind === "rider" && xhr.status === 503 && /screening/i.test(xhr.response?.message ?? ""))
              reject(new ApplicationError("Document check is temporarily unavailable. Your file is still selected. Try again in a moment.", 503));
            else reject(new ApplicationError(xhr.response?.message||"Upload failed. Retry with the selected file.",xhr.status,xhr.response?.fields));
          };
          xhr.onerror=xhr.ontimeout=()=>reject(new Error("Upload interrupted. Retry after reconnecting."));
          xhr.send(JSON.stringify(body));
        });
      }
      return authenticatedRequest(input.suffix, input.method, body);
    },
    onSuccess: async (result, input) => {
      if (input.formSnapshot) setSavedValues(input.formSnapshot);
      const revision = (result as { revision?: number } | undefined)?.revision;
      if (revision) setSavedRevision(revision);
      await application.refetch();
      if (input.suffix === "/local-qa/identity") select(undefined);
      setFile(undefined);setSignedCopy(undefined);
    },
    onError: (error, input) => {
      if (input.suffix === "/agreement") {
        confirmAgreement(undefined);
        if (error instanceof ApplicationError && error.status === 409) void application.refetch();
      }
      if (input.suffix === "/steps/service_area" && error instanceof ApplicationError && error.status === 409) void serviceAreas.refetch();
    },
  });
  const change = Boolean(record?.canRequestChange && selected===active && activeStep?.revision &&
    activeStep.status!=="submitted" && !["verified_mobile","agreement"].includes(active));
  const editable = change || record?.state === "draft" || record?.state === "needs_correction";
  const revision = activeStep?.revision ?? 0;
  useEffect(() => {
    if (!currentCase) return;
    if (previousCase.current && currentCase !== previousCase.current) {
      hydrated.current = "";
      lastSaved.current = "";
      setSameAddress(true);
      select(undefined); setValues({}); setSavedValues(""); setSavedRevision(undefined); setMasked({});
      setFile(undefined);setSignedCopy(undefined); setConsent(false); confirmAgreement(undefined); setErrors([]); setFieldErrors({});
    }
    previousCase.current = currentCase;
  }, [currentCase]);
  useEffect(() => {
    if (!editable || active === "agreement" || hydrated.current === active) return;
    if (!revision) {
      if (active === "business_profile" && record?.suggestedProfile) {
        const suggested = { ...record.suggestedProfile, language: locale };
        hydrated.current = active;
        setValues(suggested);
        setSavedValues(JSON.stringify(suggested));
      }
      return;
    }
    let alive = true;
    setHydrating(true);
    void authenticatedRequest<{ data: Values; masked: Record<string, string> }>("/steps/" + active)
      .then(result => {
        if (!alive) return;
        hydrated.current = active;
        setValues(result.data);
        setSavedValues(JSON.stringify(result.data));
        setSavedRevision(revision);
        setMasked(result.masked);
        if (active === "confirmed_kitchen") setSameAddress(addressesMatch(result.data));
      })
      .catch((failure: Error) => { if (alive) setErrors([failure.message]); })
      .finally(() => { if (alive) setHydrating(false); });
    return () => { alive = false; };
  }, [active, authenticatedRequest, editable, locale, record?.suggestedProfile, revision]);
  const canAutosave = !change && editable && online && !hydrating && consent && !file && !protectedProof.has(active) && !gstProof && shape instanceof z.ZodObject;
  const formValues = active === "confirmed_kitchen" ? addressValues(values,sameAddress) : values;
  const validatedDraft = canAutosave ? validation.safeParse(formData(shape as z.ZodObject<z.ZodRawShape>, formValues)) : undefined;
  const autosaveKey = validatedDraft?.success ? JSON.stringify([active, validatedDraft.data]) : "";
  const currentValues = JSON.stringify(formValues);
  const dirty = editable && (Boolean(file) || (currentValues !== "{}" && currentValues !== savedValues));
  useEffect(() => {
    if (!dirty && !menuDirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, menuDirty]);
  const persistStep = action.mutate;
  const isSaving = action.isPending;
  useEffect(() => {
    if (!autosaveKey || lastSaved.current === autosaveKey || isSaving) return;
    const timer = window.setTimeout(() => {
      const [requirement, data] = JSON.parse(autosaveKey);
      lastSaved.current = autosaveKey;
      hydrated.current = active;
      persistStep({ suffix: "/steps/" + requirement, method: "PUT", formSnapshot: currentValues,
        body: { consent: true, data, expectedRevision: savedRevision ?? revision } });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [active, autosaveKey, currentValues, isSaving, persistStep, revision, savedRevision]);
  const fetchMenuPhoto = useCallback(async (id: string) => {
    const response = await fetch(getApiUrl(path + "/menu/" + encodeURIComponent(id) + "/photo"), {
      credentials: token ? "omit" : "include", headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(currentCase ? { "X-RotiHai-Application-Case": currentCase } : {}),
      },
      cache: "no-store", referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error("Photo unavailable.");
    return response.blob();
  }, [token, currentCase]);
  const uploadDish = (body: unknown, updateProgress: (percent: number) => void) =>
    new Promise<void>((resolve, reject) => {
      const upload = new XMLHttpRequest();
      upload.open("PUT", getApiUrl(path + "/menu"));
      upload.withCredentials = !token;
      upload.timeout = 45000;
      upload.setRequestHeader("Content-Type", "application/json");
      if (token) upload.setRequestHeader("Authorization", "Bearer " + token);
      if (currentCase) upload.setRequestHeader("X-RotiHai-Application-Case", currentCase);
      upload.upload.onprogress = event => { if (event.lengthComputable) updateProgress(Math.round(event.loaded * 100 / event.total)); };
      upload.onload = () => {
        if (upload.status >= 200 && upload.status < 300) { resolve(); return; }
        let message = "The dish could not be saved. Your edits are still here.";
        try { message = JSON.parse(upload.responseText).message || message; } catch { /* Use the local message. */ }
        if (upload.status === 401) setReauthenticate(true);
        reject(new ApplicationError(message, upload.status));
      };
      upload.onerror = upload.ontimeout = () => reject(new Error("The upload was interrupted. Your edits are still here. Try again."));
      upload.send(JSON.stringify(body));
    });
  const menuNeeded = record?.menuSubmitted === false;
  const total = steps.length + Number(record?.menuSubmitted != null);
  const progress = steps.filter(step => !needsAttention(step.status)).length + Number(record?.menuSubmitted === true);
  const next = steps.find(step => step.requirement !== active && needsAttention(step.status));
  const identityRevision = steps.find(step => step.requirement === "legal_identity")?.revision;
  const agreement = record?.agreement;
  const agreementKey = agreement && `${currentCase}:${agreement.id}:${agreement.content_digest}:${identityRevision}`;
  const agreementDate = (value: string) => new Date(value).toLocaleString(locale === "hi" ? "hi-IN" : "en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }) + " IST";
  const agreementPanel = record && (agreement ? <div className="space-y-4" key={agreementKey}>
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <strong>Version {agreement.version}</strong>
      {agreement.effective_from && <span className="rh-muted">· Effective {agreementDate(agreement.effective_from)}</span>}
    </div>
    <article tabIndex={0} aria-label="Full agreement terms" className="rh-soft-card max-h-[55vh] overflow-y-auto whitespace-pre-wrap break-words p-4 text-sm leading-relaxed sm:p-5">{agreement.terms}</article>
    {record.businessType === "restaurant" && editable && <p className="rounded-xl bg-[#fff4e7] p-3 text-sm">Hotel self-delivery is set up after activation. RotiHai will review your delivery coverage and rates and ask you to accept your Hotel’s delivery terms.</p>}
    {record.acceptedAt ? <>
      <p className="rh-pill" data-tone="good" role="status"><CheckCircle2 size={16} aria-hidden="true" /> Accepted {agreementDate(record.acceptedAt)}</p>
      {editable && <Button type="button" className="rh-primary" onClick={() => {
        if (next) changeStep(next.requirement);
        else applicationReview.current?.focus();
      }}>Continue <ArrowRight size={16} aria-hidden="true" /></Button>}
    </> : (record.canAcceptAgreement ?? editable) && <>
      {record.signedCopyAllowed && <label className="grid gap-2 text-sm">Signed agreement (optional) · PDF only, up to 2 MB. Example: the original signed PDF of this agreement. This does not replace your acceptance.
        <input type="file" accept="application/pdf" key={agreementKey} disabled={action.isPending} onChange={event=>{
          const copy=event.target.files?.[0];setSignedCopy(undefined);setUploadPercent(0);
          if(!copy)return;
          if(copy.type!=="application/pdf"||copy.size>2097152){event.target.value="";setErrors(["Choose the original signed PDF up to 2 MB. Do not modify a signed file."]);return;}
          setSignedCopy(copy);
        }}/>
        {signedCopy && action.isPending && <span role="status">{uploadPercent===100?"Processing securely…":"Uploading "+uploadPercent+"%"}</span>}
      </label>}
      {!identityRevision && <p className="rh-muted text-sm">Save your legal identity before accepting the agreement.</p>}
      <label className="rh-soft-card flex items-start gap-3 p-3 text-sm"><input className="mt-0.5 size-4" type="checkbox"
        disabled={!identityRevision || action.isPending} checked={confirmedAgreement === agreementKey}
        onChange={event => confirmAgreement(event.target.checked ? agreementKey : undefined)} />
        I have read and agree to version {agreement.version} of these terms.</label>
      <Button type="button" className="rh-primary" disabled={!identityRevision || confirmedAgreement !== agreementKey || action.isPending || !online}
        onClick={() => action.mutate({ suffix: "/agreement", method: "POST", attachment:signedCopy, body: {
          id: agreement.id, digest: agreement.content_digest, accepted: true, identityRevision,
        } })}>{action.isPending ? words.saving : "Accept and continue"}</Button>
    </>}
  </div> : <p className="text-sm">The effective terms are unavailable. Contact RotiHai to continue.</p>);
  const sessionExpired = (reauthenticate || (application.error instanceof ApplicationError && application.error.status === 401) ||
    (action.error instanceof ApplicationError && action.error.status === 401));
  const canUseMenu = (partnerSelfService || registrationOptions.resume) && record?.kind === "partner";
  const StepIcon = stepIcons[active as keyof typeof stepIcons] ?? (active === "service_area" ? MapPin : ClipboardCheck);
  const AppIcon = record?.kind === "rider" ? Bike : ChefHat;
  const percentage = Math.round(progress / Math.max(total, 1) * 100);
  const saveTone = isSaving ? "warning" : dirty || menuDirty ? "warning" : savedRevision || action.isSuccess ? "good" : undefined;
  const saveLabel = isSaving ? words.saving : dirty || menuDirty ? words.unsaved : savedRevision || action.isSuccess ? words.saved : "";
  return <main className="rh-setup">
    {localTestMode &&
      <p className="mx-auto max-w-6xl px-4 pt-2 text-xs font-semibold" role="status">TEST MODE · USB pilot numbers only.</p>}
    <div className="mx-auto w-full max-w-6xl space-y-3 p-3.5 sm:space-y-5 sm:p-7">
    {entry.get("from") === "app" && !riderEntry && <a className="rh-text-button inline-flex items-center gap-2 px-2 text-sm" href="rotihai-partner://onboarding"><ArrowLeft size={17} aria-hidden="true" /> Back to Partner App</a>}
    {record && <header className="rh-hero p-5 sm:p-7">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold"><AppIcon className="shrink-0" size={18} aria-hidden="true" /> {record.kind === "rider" ? "RotiHai Delivery" : "RotiHai Partner"}</p>
        <label className="flex items-center gap-1.5"><Languages size={16} aria-hidden="true" /><span className="sr-only">Language</span>
        <select className="rh-language max-w-[7rem]"
          value={locale} onChange={event => chooseLanguage(event.target.value as Locale)}>
          <option value="en">English</option><option value="hi">Hindi / Hinglish</option>
        </select>
        </label>
      </div>
      <h1 className="rh-heading mt-2.5 text-[clamp(1.8rem,5vw,3.15rem)]">{label(record.kind)} application</h1>
      <p className="mt-2 font-semibold">{record.approvalState === "active" ? "Activated" : record.approvalState === "suspended" ? "Suspended" : record.state === "needs_correction" ? "Needs correction" : record.state === "rejected" ? "Application closed" : record.approvalState === "approved" ? "Approved · awaiting activation" : editable ? "Draft" : "Pending review"}</p>
      <p className="rh-hero-detail mt-1.5 max-w-xl text-sm leading-relaxed">{editable
        ? record.assisted ? "Review the details RotiHai helped prepare, complete any missing sections and submit when you’re ready."
          : "Complete your checklist and send it for review when you’re ready."
        : "Follow your review and see your next steps."}</p>
    </header>}
    {record?.localQa?.enrolled && <section className="rh-soft-card space-y-1 p-4" aria-label="Local QA status">
      <p className="text-sm font-bold">LOCAL QA / NOT PRODUCTION VERIFIED</p>
      <p className="text-sm">{record.localQa.phase === "local_qa_activate" ? "QA activation recorded. This account cannot go live."
        : record.localQa.phase === "local_qa_approve" ? "QA approval recorded. An authorized Admin can complete QA activation."
          : record.localQa.phase === "local_qa_review" ? "QA review recorded. Independent QA approval is next."
            : "Complete the local checklist. Regulatory and bank checks are excluded from this QA run."}</p>
    </section>}
    {!online && <p role="status" className="rh-soft-card flex items-center gap-2 p-3 text-sm"><CloudOff size={19} className="shrink-0" aria-hidden="true" /> You’re offline. Changes stay on this screen until you reconnect and save.</p>}
    {handoffError && <p role="alert" className="rh-alert p-3 text-sm">{handoffError}</p>}
    {((application.isFetching && !record) || opening) && <p role="status">Loading application…</p>}
    {(!record && !application.isFetching && !opening || sessionExpired) && <ApplicantStart
      locale={locale} setLocale={chooseLanguage} localTestMode={localTestMode} rider={riderEntry || record?.kind === "rider"} appEntry={entry.get("from") === "app"}
      available={selfService} resumeOnly={!selfService && registrationOptions.resume} entry={sessionExpired && !!record ? "resume" : entry.get("intent") === "start" ? "phone" : entry.get("intent") === "resume" ? "resume" : inviteEntry ? "invite" : undefined}
      request={(suffix, method, body) => request("", suffix, method, body)}
      onOpen={() => {
        setReauthenticate(false);
        setHandoffError("");
        action.reset();
        setInviteEntry(false);
        if (token) setToken(""); else void application.refetch();
      }}
      onInvite={value => { setReauthenticate(false); setHandoffError(""); if (value === token) void application.refetch(); else setToken(value); }} />}
    {application.isError && (token || !sessionExpired) && <p role="alert" className="rounded-xl border bg-white p-3 text-sm text-destructive">{application.error.message}</p>}
    {record?.kind === "rider" && riderEntry && !token && !sessionExpired && <Button variant="ghost" className="rh-text-button"
      onClick={() => { if (dirty || menuDirty) return; void authenticatedRequest("/session", "DELETE")
        .then(() => { void application.refetch(); }).catch(failure => setErrors([failure.message])); }}
      disabled={dirty || menuDirty || !online}>Sign out of application</Button>}
    {!!record?.timeline?.length && <details className="rh-card p-4">
      <summary className="cursor-pointer font-semibold">Application updates</summary>
      <ol className="mt-3 grid gap-2 text-sm">
        {record.timeline.map((item, index) => <li key={item.event + item.created_at + index} className="rh-soft-card px-3 py-2">
          <span>{applicantStatuses[item.event] ?? item.event}</span>
          <time className="rh-muted block text-xs" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("en-IN")}</time>
        </li>)}
      </ol>
    </details>}
    {record?.intakeOtpRequired && !sessionExpired && <ApplicationMobileVerification key={record.caseId} kind={record.kind}
      send={authenticatedRequest} verified={() => void application.refetch()} />}
    {record && !record.intakeOtpRequired && <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]">
      <section className="rh-card space-y-2.5 p-4 sm:p-5" aria-label="Readiness Passport">
        <div className="flex items-start justify-between gap-2">
          <div><h2 className="text-base font-bold">{words.progress}</h2>
            <p className="rh-muted mt-1 text-sm">{progress} / {total} {words.completed} · {total - progress} {words.left}</p></div>
          <span aria-hidden="true" className="rh-pill">{percentage}%</span>
        </div>
        <div role="progressbar" aria-label="Application progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={total}
          className="rh-meter">
          <div style={{ width: percentage + "%" }} />
        </div>
        {record.kind === "partner" && <nav aria-label="Partner onboarding stages" className="pt-1">
          <ol className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            {partnerStages.map((stage, index) => {
              const sections = steps.filter(step => stage.requirements.includes(step.requirement));
              const pending = sections.find(step => needsAttention(step.status));
              const menuPending = index === 2 && record.menuSubmitted === false;
              const target = pending ?? sections[0];
              const current = index === currentPartnerStage;
              return <li key={stage.title[0]} className="min-w-0">
                <button type="button" aria-current={current ? "step" : undefined}
                  disabled={!target || action.isPending || !editable}
                  onClick={() => { if (target) changeStep(target.requirement); }}
                  className="flex min-h-14 w-full items-center gap-2 rounded-xl border bg-white px-2.5 py-2 text-left text-xs font-semibold aria-[current=step]:border-[#236147] aria-[current=step]:bg-[#edf6ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#236147] disabled:opacity-70 sm:text-sm">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#edf3ed] text-[#236147]" aria-hidden="true">
                    {sections.length > 0 && !pending && !menuPending ? <CheckCircle2 size={16} /> : index + 1}
                  </span>
                  <span>{stage.title[locale === "hi" ? 1 : 0]}</span>
                </button>
              </li>;
            })}
          </ol>
        </nav>}
        <details open={checklistOpen} onToggle={event => setChecklistOpen(event.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold">{record.kind === "partner" ? (locale === "hi" ? "Is stage ki checklist" : "View stage checklist") : words.steps}<ChevronRight size={16} aria-hidden="true" className={checklistOpen ? "rotate-90" : undefined} /></summary>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1">{checklistSteps.map(step => <li key={step.requirement}>
          <button type="button" className="rh-step-choice flex items-center justify-between gap-2 text-sm"
            aria-current={!menuPanel && active === step.requirement ? "step" : undefined} disabled={action.isPending}
            onClick={() => changeStep(step.requirement)}>
            <span><strong className="block leading-snug">{stepName(step.requirement)}</strong><span className="rh-muted text-xs">{label(step.status)}
            {step.evidenceState && " · " + label(step.evidenceState)}</span>
            {record.kind === "rider" && step.status === "submitted" &&
              <span className="rh-muted block text-xs">Saved · waiting for review</span>}
            {editable && step.status === "missing" && <strong className="block text-xs underline underline-offset-2">
              {step.requirement === "agreement" ? "Review agreement" : step.requirement === "verified_mobile" ? "Verify mobile" :
                protectedProof.has(step.requirement) ? "Upload document" : "Add details"}
            </strong>}</span>
            {!needsAttention(step.status) ? <CheckCircle2 size={17} className="shrink-0 text-[#236147]" aria-hidden="true" /> : <ChevronRight size={16} className="shrink-0" aria-hidden="true" />}
          </button>
          </li>)}
          {canUseMenu && record.menuSubmitted != null && (record.kind !== "partner" || currentPartnerStage === 2) && <li>
            <button type="button" className="rh-step-choice flex items-center justify-between gap-2 text-sm"
              aria-current={menuPanel ? "step" : undefined} disabled={dirty || action.isPending}
              onClick={() => {
                setMenuPanel(true);
                if (!window.matchMedia("(min-width: 1024px)").matches) setChecklistOpen(false);
              }}>
              <span><strong className="block">{locale === "hi" ? "Mera menu" : "My menu"}</strong>
                <span className="rh-muted text-xs">{record.menuSubmitted ? label("submitted") : label("missing")}</span></span>
              {record.menuSubmitted ? <CheckCircle2 size={17} className="text-[#236147]" aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            </button>
          </li>}
          </ul>
        </details>
      </section>
      <div className="min-w-0 space-y-4">
      {editable && !menuPanel && (record.kind !== "partner" || currentPartnerStage === 1) && <details className="rh-card p-4">
        <summary className="cursor-pointer font-semibold">Documents · Upload or replace</summary>
        <p className="my-2 text-sm">Upload PDF, JPG or PNG. Maximum size 2 MB. {record.kind === "partner" && "Kitchen photos can be up to 5 MB. "}Select a section to add a document.</p>
        <div className="grid gap-2 sm:grid-cols-2">{checklistSteps.filter(step=>step.requirement!=="agreement" && step.requirement!=="verified_mobile").map(step=>
          <button key={step.requirement} type="button" disabled={action.isPending} className="rounded-lg border p-3 text-left text-sm" onClick={()=>changeStep(step.requirement)}>
            {label(step.requirement)} · {step.evidenceState?label(step.evidenceState):protectedProof.has(step.requirement)?"Required":step.requirement==="tax_profile"?"Required if GST registered":"Optional"}
          </button>)}</div>
      </details>}
      {editable && !menuPanel ? <section className="rh-card space-y-4 p-4 sm:p-6" aria-label="Current application step">
        <div className="flex items-center justify-between gap-2">
          <span className="rh-pill">{record.kind === "partner" ? `Stage ${currentPartnerStage + 1} / ${partnerStages.length}` : `${words.step} ${Math.max(1, steps.findIndex(step => step.requirement === active) + 1)} / ${steps.length}`}</span>
          {saveLabel && <span className="rh-pill" data-tone={saveTone} role="status">
            {isSaving ? <LoaderCircle size={14} className="motion-safe:animate-spin" aria-hidden="true" /> : dirty || menuDirty ? <Clock3 size={14} aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}{saveLabel}
          </span>}
        </div>
        <div className="flex items-start gap-3">
          <span className="rh-icon-tile"><StepIcon size={21} aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 ref={heading} tabIndex={-1} className="rh-heading text-2xl focus:outline-none sm:text-3xl">{stepName(active)}</h2>
            {stepHelp[active] && <p className="rh-muted mt-1.5 text-sm leading-relaxed">{stepHelp[active][locale === "hi" ? 1 : 0]}</p>}
            <span className="rh-muted mt-2 block text-xs font-semibold">{words.required}</span>
          </div>
        </div>
        {canUseMenu && active === "menu_readiness" && <div className="rh-soft-card space-y-2 p-3">
          <p className="text-sm">Save your kitchen hours and prep details here. Add and send at least one dish for review in your menu editor.</p>
          <Button type="button" className="rh-secondary" variant="outline" disabled={dirty || action.isPending} onClick={() => setMenuPanel(true)}>Open menu editor <ArrowRight size={16} aria-hidden="true" /></Button>
        </div>}
        {record.correction && <div role="status" className="rh-soft-card p-3 text-sm"><strong className="block">Changes requested</strong>RotiHai asked you to review {label(record.correction).toLowerCase()}. Save the updated details and send your application again.</div>}
        {active === "legal_identity" && record.localQa?.enabled && !record.localQa.enrolled && <section className="rh-soft-card space-y-2 p-4">
          <p className="font-semibold">Use local QA identity evidence</p>
          <p className="rh-muted text-sm">Create a labeled synthetic document for this test case. This permanently restricts the account to local QA.</p>
          <Button type="button" variant="outline" disabled={dirty || !online || action.isPending}
            onClick={() => action.mutate({ suffix: "/local-qa/identity", method: "POST", body: { confirmed: true } })}>Create local QA evidence</Button>
        </section>}
        {hydrating && <p role="status" className="text-sm">Restoring your saved details…</p>}
        {["correction_required","rejected","mismatch"].includes(record.steps.find(step => step.requirement === active)?.status ?? "") &&
          <p role="status" className="text-sm text-destructive">Compare this section against the original evidence, correct the details and save a new version.</p>}
        {activeStep?.verifiedByOtp ? <div className="space-y-3"><p className="flex items-center gap-2"><CheckCircle2 size={18} /> Your mobile number is verified by OTP.</p>
          {next && <Button className="min-h-11" onClick={() => changeStep(next.requirement)}>{words.next}</Button>}</div>
        : active === "verified_mobile" && record.canVerifyMobile
          ? <ApplicationMobileVerification key={record.caseId} kind={record.kind} collectMobile
              send={authenticatedRequest} verified={() => void application.refetch()} />
        : active === "agreement" ? agreementPanel
        : active === "legal_identity" && record.localQa?.enrolled ? <div className="space-y-2">
          <p className="text-sm">The labeled synthetic identity document is saved for local QA review.</p>
          {next && <Button type="button" onClick={() => changeStep(next.requirement)}>Continue</Button>}
        </div>
        : !hydrating && shape instanceof z.ZodObject && <form key={active} className="rh-enter space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (!consent || action.isPending || !online) return;
          const parsed = validation.safeParse(formData(shape, formValues));
          if (!parsed.success) {
            setFieldErrors(Object.fromEntries(parsed.error.issues.map(issue => [issue.path.join("."), issue.message])));
            setErrors(parsed.error.issues.map(issue => (issue.path.length ? label(issue.path.join(" ")) + " · " : "") + issue.message));
            return;
          }
          if ((protectedProof.has(active) || gstProof) && !file) { setErrors(["Attach the supporting evidence for this step."]); return; }
          const attachment=file;
          setErrors([]); setFieldErrors({});
          hydrated.current = active;
          lastSaved.current = JSON.stringify([active, parsed.data]);
          try {
            action.mutate({ suffix: "/steps/" + active, method: "PUT",
              formSnapshot: currentValues, attachment,
              body: { ...(change ? {profileChange:true}:{}), consent: true, data: parsed.data, expectedRevision: savedRevision ?? revision },
            });
          } catch (error) { setErrors([error instanceof Error ? error.message : "The document could not be read."]); }
        }}>
          {active === "confirmed_kitchen" && <AddressChoice checked={sameAddress} onChange={same=>{
            setSameAddress(same);setFieldErrors({});setErrors([]);
          }} />}
          <Fields schema={shape} value={values} masked={masked} errors={fieldErrors}
            referenceGuide={record.kind === "rider" ? riderReferenceCopy[active]?.[locale] : undefined}
            referencePlaceholder={referencePlaceholders[active]}
            hidden={active === "confirmed_kitchen"
              ? ["latitude", "longitude", "confirmed", "locationSource", "accuracyMeters", "country", ...(sameAddress ? ["businessAddress"] : [])]
              : record.kind === "rider" && active === "service_area" ? ["pincodes"]
                : record.kind === "rider" && active === "legal_identity" ? ["authorizedName", "constitution"] : []}
            update={updated => {
              select(active);
              setValues(active === "confirmed_kitchen" && JSON.stringify(updated.kitchenAddress) !== JSON.stringify(values.kitchenAddress)
                ? { ...updated, confirmed: false, locationSource: undefined } : updated);
            }} />
          {active === "service_area" && record.kind === "rider" && <fieldset className="rh-soft-card grid gap-3 p-4">
            <legend className="font-semibold">Where would you like to deliver?</legend>
            <p className="rh-muted text-sm">Choose up to 25 PIN codes from active delivery areas.</p>
            {navigator.geolocation && <Button type="button" className="rh-secondary justify-self-start" variant="outline"
              disabled={locatingArea || serviceAreas.isPending} onClick={() => {
                setLocatingArea(true); setAreaMessage("");
                navigator.geolocation.getCurrentPosition(({ coords }) => {
                  setAreaPosition(coords); setLocatingArea(false);
                  setAreaMessage("Closest configured areas are shown first. Select your PIN codes below.");
                }, () => {
                  setLocatingArea(false); setAreaMessage("We couldn’t use your location. You can still choose a PIN code.");
                }, { timeout: 8000, maximumAge: 30000 });
              }}><MapPin size={17} aria-hidden="true" />{locatingArea ? "Finding your area…" : "Show areas near me"}</Button>}
            {areaMessage && <p role="status" className="rh-muted text-sm">{areaMessage}</p>}
            {serviceAreas.isPending && <p role="status">Loading delivery areas…</p>}
            {serviceAreas.isError && <div role="alert"><p>We couldn’t load delivery areas.</p>
              <Button type="button" className="rh-secondary" variant="outline" onClick={() => void serviceAreas.refetch()}>Try again</Button></div>}
            {serviceAreas.data?.length === 0 && <p>No delivery areas are open yet. Check back later.</p>}
            {(() => {
              const chosen = Array.isArray(values.pincodes) ? values.pincodes : typeof values.pincodes === "string" ? values.pincodes.split(",").map(code => code.trim()).filter(Boolean) : [];
              const listed = new Set(serviceAreas.data?.flatMap(area => area.pincodes));
              const shown = new Set<string>();
              const options = nearbyAreas(serviceAreas.data ?? [], areaPosition).map(area => ({ ...area, pincodes: area.pincodes.filter(code => {
                if (shown.has(code)) return false;
                shown.add(code);
                return true;
              }) })).filter(area => area.pincodes.length > 0);
              const retired = serviceAreas.data ? chosen.filter(code => !listed.has(code)) : [];
              return <>{retired.length > 0 && <div className="rh-soft-card space-y-2 p-3" role="status">
                <p className="text-sm">Previously saved PIN codes no longer offered · {retired.join(", ")}</p>
                <Button type="button" variant="outline" onClick={() => {
                  select(active);
                  setValues(current => ({ ...current, pincodes: chosen.filter(code => listed.has(code)) }));
                }}>Remove unavailable PIN codes</Button>
              </div>}{options.map(area => <div key={area.id} className="rounded-xl bg-white p-3">
                <p className="mb-1 text-sm font-semibold">{area.name}</p>
                <div className="flex flex-wrap gap-2">{area.pincodes.map(code =>
                  <label key={code} className="rh-business-choice flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm">
                    <input type="checkbox" checked={chosen.includes(code)} disabled={!chosen.includes(code) && chosen.length >= 25}
                      onChange={event => {
                        select(active);
                        setValues(current => ({ ...current, pincodes: event.target.checked ? [...chosen, code] : chosen.filter(value => value !== code) }));
                      }} />
                    {code}
                  </label>
                )}</div>
              </div>)}</>;
            })()}
            {fieldErrors.pincodes && <p className="text-sm text-destructive">{fieldErrors.pincodes}</p>}
          </fieldset>}
          {active === "confirmed_kitchen" && <>
            <p className="text-sm">Country · India</p>
            <KitchenLocation values={values} supported={record.supportedPickup}
              patch={patch => { select(active); setValues(current => ({ ...current, ...patch })); }} />
          </>}
          {Object.hasOwn(stepData,active) && <div className="rh-soft-card grid gap-2 p-3.5 text-sm">
            <UploadGuide gstProof={gstProof} section={active} rider={record.kind==="rider"} replace={!!activeStep?.evidenceState} />
            {record.kind === "rider" && protectedProof.has(active) && <>
              <input ref={riderCamera} hidden type="file" accept="image/*" capture="environment"
                onChange={event => {
                  const photo = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (photo) void chooseRiderPhoto(photo);
                }} />
              <Button type="button" variant="outline" className="rh-secondary justify-self-start"
                disabled={action.isPending} onClick={() => riderCamera.current?.click()}>
                <Camera size={18} aria-hidden="true" /> Take photo
              </Button>
              <p className="rh-muted text-xs">If the camera doesn’t open, take a photo with your phone’s Camera app, then choose the file below.</p>
            </>}
            <label className="grid min-w-0 gap-1.5">
              <span className="font-semibold">Choose file</span>
              <input className="min-h-12 min-w-0 rounded-xl border bg-white p-2 file:mr-2 file:rounded-lg file:border-0 file:bg-[#ffede1] file:px-3 file:py-2 file:font-semibold" key={active + String(action.isSuccess)}
                type="file" accept="application/pdf,image/jpeg,image/png" disabled={action.isPending}
                onChange={event => {
                  const selectedFile = event.currentTarget.files?.[0];
                  if (selectedFile) void chooseFile(selectedFile);
                }} />
            </label>
            <span className="rh-muted flex items-start gap-2 text-xs"><LockKeyhole className="shrink-0" size={14} aria-hidden="true" /> Only authorized reviewers can open this file. Cover unnecessary identifiers before uploading.</span>
            {record.kind === "rider" && <>
              {file && action.isPending && <span role="status"><progress aria-label="Uploading evidence" value={uploadPercent} max={100}/>{uploadPercent===100?" Processing securely…":" Uploading "+uploadPercent+"%"}</span>}
              {evidencePreview && <img className="max-h-40 rounded-lg border object-contain" src={evidencePreview} alt="Selected document preview" />}
              {file && <p role="status" className="break-all text-sm">{file.name} is selected. Save this step to upload it.</p>}
            </>}
          </div>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent}
            onChange={event => setConsent(event.target.checked)} />
            {words.consent}
          </label>
          {!!errors.length && <ul role="alert" className="rh-alert space-y-1 p-3 text-sm">{errors.map(message => <li key={message}>{message}</li>)}</ul>}
          <div className="rh-savebar flex flex-wrap items-center gap-2">
            <Button type="submit" className="rh-primary grow sm:grow-0" disabled={!consent || action.isPending || !online}>{action.isPending ? words.saving : action.isError && file ? "Retry upload" : change ? "Submit change for review" : words.save}</Button>
            {next && !dirty && !needsAttention(activeStep?.status ?? "missing") && <Button type="button" className="rh-secondary grow sm:grow-0" variant="outline" onClick={() => changeStep(next.requirement)}>{words.next}<ArrowRight size={16} aria-hidden="true" /></Button>}
          </div>
        </form>}
      </section> : !editable && <section className="rh-card rh-enter space-y-3 p-5">
        <span className="rh-icon-tile"><ClipboardCheck size={23} aria-hidden="true" /></span>
        <h2 className="rh-heading text-2xl">Application tracking</h2>
        {record.canRequestChange && <div className="space-y-2"><strong>Request a profile change</strong>
          <p>Your approved details remain active during review. Mobile verification and signed agreements are locked.</p>
          {steps.filter(s=>s.revision && !["verified_mobile","agreement"].includes(s.requirement)).map(s=>
            <button className="block underline" type="button" key={s.requirement} disabled={s.status==="submitted"} onClick={()=>changeStep(s.requirement)}>
              {stepName(s.requirement)} · {s.status==="submitted"?"Awaiting review":s.status==="verified"?"Request change":"Revise request"}
            </button>)}</div>}
        <p className="rh-pill" data-tone={record.approvalState === "active" ? "good" : record.state === "rejected" || record.approvalState === "suspended" ? "bad" : "warning"}>{record.approvalState === "active" ? (record.kind === "rider" ? "Your delivery account is active" : "Your kitchen is live") : record.approvalState === "approved" ? "Approved, awaiting activation" : record.state === "rejected" ? "Application closed" : record.approvalState === "suspended" ? (record.kind === "rider" ? "Delivery account suspended" : "Kitchen suspended") : "RotiHai is reviewing your application"}</p>
        <p className="rh-muted text-sm">{record.approvalState === "active" ? (record.kind === "rider" ? "Sign in and go online when you’re ready to accept deliveries." : "You can edit your menu and update availability from this screen.")
          : record.state === "rejected" ? "Contact RotiHai if you have a question about the review."
          : "Come back here for the current decision and any steps that need your attention."}</p>
        {(record.canAcceptAgreement || record.acceptedAt) && <details className="rh-soft-card p-4" open={record.canAcceptAgreement && !record.acceptedAt ? true : undefined}>
          <summary className="cursor-pointer font-semibold">{record.acceptedAt ? "View accepted agreement" : "Review the current agreement"}</summary>
          <div className="mt-3">{agreementPanel}</div>
        </details>}
        {record.kind === "partner" && record.approvalState === "active" && <Button asChild className="rh-primary"><a href={entry.get("from") === "app" ? "rotihai-partner://onboarding" : "/partner/login"}>Sign in to Partner dashboard</a></Button>}
        {record.kind === "rider" && <>
          <ol className="grid gap-2" aria-label="Application milestones">
            {[
              ["Application submitted", true],
              ["Evidence reviewed", record.ready || ["approved", "active", "suspended"].includes(record.approvalState)],
              ["Approved", ["approved", "active", "suspended"].includes(record.approvalState)],
              ["Activated", record.approvalState === "active"],
            ].map(([title, complete]) => <li key={String(title)} className="rh-soft-card flex items-center gap-2 p-3 text-sm">
              {complete ? <CheckCircle2 aria-hidden="true" size={17} /> : <Clock3 aria-hidden="true" size={17} />}
              <span>{title}</span>
              <span className="ml-auto text-xs">{complete ? "Complete" : record.state === "rejected" || record.approvalState === "suspended" ? "Closed" : "Pending"}</span>
            </li>)}
          </ol>
          {record.approvalState === "active" && <Button asChild className="rh-primary">
            <a href={entry.get("from") === "app" ? "rotihai-delivery://onboarding" : "/delivery/login"}>Sign in to delivery</a>
          </Button>}
        </>}</section>}
      {canUseMenu && menuPanel && editable && <Button type="button" variant="outline" className="rh-secondary" onClick={() => {
        if (!menuDirty || window.confirm("Discard your unsaved menu changes?")) setMenuPanel(false);
      }}><ArrowLeft size={16} aria-hidden="true" />Back to kitchen details</Button>}
      {canUseMenu && (menuPanel || record.approvalState === "active") &&
        <PartnerMenuDrafts key={currentCase || token || "owner"} caseId={currentCase} request={authenticatedRequest} upload={uploadDish}
          fetchPhoto={fetchMenuPhoto} editable={editable || record.approvalState === "active"} active={record.approvalState === "active"}
          notifyDirty={setMenuDirty} notifySaved={() => void application.refetch()} />}
      {action.isError && <p role="alert" className="rh-alert p-3 text-sm">{action.error.message}</p>}
      {action.isSuccess && !dirty && (!editable || menuPanel) && <p role="status" className="rh-pill" data-tone="good">{words.saved}</p>}
      {editable && !change && <section className="rh-card space-y-3 p-4 sm:p-5">
        <h2 ref={applicationReview} tabIndex={-1} className="text-lg font-semibold">{words.review}</h2>
        <p className="text-sm">{menuNeeded ? "Send at least one dish with a food photo for review before submitting."
          : progress < total ? "Finish the required steps above. You can come back to this application later." : "Check the saved details before sending your application to RotiHai."}</p>
        {canUseMenu && menuNeeded && !menuPanel && active !== "menu_readiness" && <Button className="rh-secondary" variant="outline" disabled={dirty} onClick={() => setMenuPanel(true)}>Open menu editor</Button>}
        <Button className="rh-primary w-full sm:w-auto" disabled={!online || progress < total || action.isPending || dirty || menuDirty} onClick={() =>
          action.mutate({ suffix: "/submit", method: "POST" })}>{words.submit}</Button>
      </section>}
      </div>
    </div>}
    </div>
  </main>;
}
