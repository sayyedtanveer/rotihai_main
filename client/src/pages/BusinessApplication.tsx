import { useRegistration } from "@/lib/useRegistration";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/apiBase";
import { protectedProof, stepData } from "@shared/onboardingFields";
import { ApplicantStart } from "./onboarding/ApplicantStart";
import { KitchenLocation } from "./onboarding/KitchenLocation";
import { PartnerMenuDrafts } from "./onboarding/PartnerMenuDrafts";
import { applicationPlaceholders, referencePlaceholders, riderReferenceCopy, stepHindi, wizardCopy, type Locale } from "./onboarding/strings";
import { ArrowLeft, ArrowRight, Bike, Camera, CheckCircle2, ChefHat, ChevronRight, ClipboardCheck, CloudOff, Clock3, FileUp, Languages, LoaderCircle, LockKeyhole, MapPin, Utensils, Wallet } from "lucide-react";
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
type Values = Record<string, unknown>;
type Step = { requirement: string; status: string; evidenceState: string | null; revision?: number; verifiedByOtp?: boolean };
type Application = {
  caseId?: string;
  kind: "partner" | "rider"; state: string; approvalState: string; ready: boolean;
  steps: Step[]; acceptedAt: string | null; canAcceptAgreement?: boolean;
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

const label = (value: string) => {
  const words = value.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const applicantStatuses: Record<string, string> = {
  submitted: "Application submitted", resubmitted: "Application resubmitted", start_review: "Review started",
  request_correction: "Correction requested", reject: "Application rejected",
  application_approved: "Approved, awaiting activation", application_active: "Activated", application_suspended: "Suspended",
};
const fieldStyle = "rh-control";
const needsAttention = (status: string) => ["missing", "correction_required", "rejected", "mismatch"].includes(status);
const titles: Record<string, string> = {
  legal_identity: "Legal identity", verified_mobile: "Verified mobile number", business_profile: "Business profile",
  confirmed_kitchen: "Business and kitchen addresses", fssai_standing: "FSSAI registration or licence", tax_profile: "Tax status",
  permissions_review: "Required permissions", food_safety: "Food safety", menu_readiness: "Menu, hours and preparation",
  delivery_configuration: "Delivery and commercial terms", bank_beneficiary: "Bank and settlement details",
  age_eligibility: "Age eligibility", service_area: "Delivery service area", rider_safety: "Food and road safety",
  tax_and_benefits_review: "Tax and benefits", agreement: "Review and accept agreement",
};
const fieldNames: Record<string, string> = {
  beneficiary: "Bank account holder name", account: "Bank account number",
  ifsc: "IFSC code", building: "Building or house number", street: "Street or colony", area: "Locality or area", pincode: "PIN code",
  publicName: "Kitchen name customers will see", dateOfBirth: "Date of birth", officialReference: "Reference on your document",
  declaredStanding: "Current licence or registration status", foodPayoutBasis: "How you are paid for food",
  preparationMinutes: "Time to prepare an order (minutes)", dailyCapacity: "Orders you can prepare in a day",
  cancellationAndRefundTerms: "Cancellation and refund terms", pickupInstructions: "How riders can find your entrance",
  preorder: "Lunch and dinner pre-orders (optional)", lunchEnabled: "Take lunch pre-orders", dinnerEnabled: "Take dinner pre-orders",
  lunchMinNoticeHours: "Notice needed for lunch (hours)", dinnerMinNoticeHours: "Notice needed for dinner (hours)",
  nextDayPreorderOpensAt: "Time tomorrow’s orders open",
};
const partnerOrder = ["legal_identity", "verified_mobile", "business_profile", "confirmed_kitchen", "fssai_standing", "tax_profile",
  "permissions_review", "food_safety", "menu_readiness", "delivery_configuration", "bank_beneficiary", "agreement"];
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

function Fields({ schema, value, update, masked, errors, prefix = "", hidden = [], referenceGuide, referencePlaceholder }: {
  schema: z.ZodObject<z.ZodRawShape>; value: Values; update: (value: Values) => void;
  masked?: Record<string, string>; errors?: Record<string, string>; prefix?: string; hidden?: string[];
  referenceGuide?: { label: string; help: string };
  referencePlaceholder?: string;
}) {
  return <div className="grid gap-4 sm:grid-cols-2">
    {Object.entries(schema.shape).filter(([key]) => !hidden.includes(key)).map(([key, original]) => {
      const optional = original instanceof z.ZodOptional;
      const field = optional ? original.unwrap() : original;
      const changed = (next: unknown) => update({ ...value, [key]: next });
      if (field instanceof z.ZodObject) {
        return <fieldset key={key} className="min-w-0 space-y-3 rounded-xl border border-[#eedbd1] p-3 sm:col-span-2">
          <legend className="px-1 font-medium">{fieldNames[key] ?? label(key)}</legend>
          <Fields schema={field} value={(value[key] as Values | undefined) ?? {}} update={changed}
            prefix={prefix + key + "."} errors={errors} />
        </fieldset>;
      }
      if (field instanceof z.ZodLiteral) {
        return <label key={key} className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={value[key] === true} onChange={event => changed(event.target.checked)} />
          {fieldNames[key] ?? label(key)}
        </label>;
      }
      const error = errors?.[prefix + key];
      const errorId = "field-" + prefix + key + "-error";
      const guide = key === "reference" ? referenceGuide : undefined;
      const helpId = "field-" + prefix + key + "-help";
      const describedBy = [guide && helpId, error && errorId].filter(Boolean).join(" ") || undefined;
      return <label key={key} className="grid gap-1 text-sm">
        {guide?.label ?? fieldNames[key] ?? label(key)}{optional && <span className="text-muted-foreground">Optional</span>}
        {field instanceof z.ZodEnum || field instanceof z.ZodBoolean ?
          <select className={fieldStyle} value={value[key] === undefined ? "" : String(value[key])}
            aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
            onChange={event => changed(event.target.value === "" ? undefined :
              field instanceof z.ZodBoolean ? event.target.value === "true" : event.target.value)}>
            <option value="">Choose an option</option>
            {field instanceof z.ZodBoolean ? <><option value="true">Yes</option><option value="false">No</option></> :
              field.options.map((option: string) => <option key={option} value={option}>{label(option)}</option>)}
          </select> :
          <input className={fieldStyle} autoComplete="off" autoCapitalize={key === "ifsc" ? "characters" : undefined} placeholder={masked?.[key] ?? (key === "reference" ? referencePlaceholder : undefined) ?? applicationPlaceholders[key]}
            inputMode={["account", "mobile", "pincode", "number"].includes(key) ? "numeric" : undefined}
            aria-invalid={!!error} aria-label={guide?.label} aria-describedby={describedBy}
            type={field instanceof z.ZodNumber ? "number" : key === "dateOfBirth" ? "date" : key === "nextDayPreorderOpensAt" ? "time" : "text"}
            step={field instanceof z.ZodNumber ? "any" : undefined}
            value={String(value[key] ?? "")}
            onChange={event => changed(event.target.value === "" ? undefined :
              field instanceof z.ZodNumber ? Number(event.target.value) :
                key === "ifsc" ? event.target.value.toUpperCase() : event.target.value)} />}
        {guide && <span id={helpId} className="rh-muted text-xs leading-relaxed">{guide.help}</span>}
        {field instanceof z.ZodArray && <span className="text-muted-foreground">Separate entries with commas.</span>}
        {error && <span id={errorId} className="text-destructive">{error}</span>}
      </label>;
    })}
  </div>;
}

function formData(schema: z.ZodObject<z.ZodRawShape>, values: Values): Values {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => {
    const original = schema.shape[key];
    const field = original instanceof z.ZodOptional ? original.unwrap() : original;
    if (field instanceof z.ZodArray && typeof value === "string") return [key, value.split(",").map(v => v.trim()).filter(Boolean)];
    if (field instanceof z.ZodObject && value) return [key, formData(field, value as Values)];
    return [key, value];
  }));
}

const evidenceLimit = 2 * 1024 * 1024;
const riderPhotoLimit = 20 * 1024 * 1024;

async function documentPhoto(file: File) {
  if (file.size <= evidenceLimit || file.type === "application/pdf") return file;
  const image = await createImageBitmap(file).catch(() => { throw new Error("We couldn’t read this photo. Choose a JPEG or PNG."); });
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("We couldn’t prepare this photo. Choose a smaller file.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!jpeg || jpeg.size > evidenceLimit) throw new Error("This photo is too large. Choose a smaller photo or PDF.");
    return new File([jpeg], "document-photo.jpg", { type: "image/jpeg" });
  } finally { image.close(); }
}

function fileContents(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1]));
    reader.addEventListener("error", () => reject(new Error("The document could not be read.")));
    reader.readAsDataURL(file);
  });
}

class ApplicationError extends Error {
  constructor(message: string, readonly status: number, readonly fields?: string[]) { super(message); }
}

async function request<T>(token: string, suffix = "", method = "GET", body?: unknown, caseId?: string): Promise<T> {
  if (method !== "GET" && !navigator.onLine) throw new Error("You’re offline. Your edits are still here. Reconnect to save them.");
  const rider = new URLSearchParams(window.location.search).get("kind") === "rider";
  const riderAccountRoute = rider && /^\/(start|otp\/|register|session$)/.test(suffix);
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
  const [file, setFile] = useState<File>();
  const [evidencePreview, setEvidencePreview] = useState("");
  const previewEvidence = file?.type === "image/jpeg" || file?.type === "image/png";
  useEffect(() => {
    if (!file || !previewEvidence) {
      setEvidencePreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setEvidencePreview(url);
    return () => URL.revokeObjectURL(url);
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
  const application = useQuery({
    queryKey: [path, token], queryFn: () => request<Application>(token), enabled: (!!token || selfService || registrationOptions.resume) && !opening && !handoffError, retry: false,
    refetchInterval: query => query.state.data ? 30000 : false,
  });
  useEffect(() => {
    if (!handoff || exchanged.current) return;
    exchanged.current = true;
    void request("", "/session/handoff", "POST", { handoff })
      .catch((failure: Error) => setHandoffError(failure.message))
      .finally(() => setOpening(false));
  }, [handoff]);
  const record = application.data;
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
  const shape = rules instanceof z.ZodEffects ? rules.innerType() : rules;
  const changeStep = (step: string) => {
    if (step === active && selected && !menuPanel) return;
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
    setFile(undefined); setErrors([]); setConsent(false); confirmAgreement(undefined); action.reset();
  };
  const action = useMutation({
    mutationFn: async (input: { suffix: string; method: string; body?: unknown; formSnapshot?: string; riderEvidence?: File }) => {
      let body = input.body;
      if (input.riderEvidence) {
        const prepared = await documentPhoto(input.riderEvidence);
        body = { ...(body as Record<string, unknown>), evidence: { mediaType: prepared.type, content: await fileContents(prepared) } };
      }
      return authenticatedRequest(input.suffix, input.method, body);
    },
    onSuccess: async (result, input) => {
      if (input.formSnapshot) setSavedValues(input.formSnapshot);
      const revision = (result as { revision?: number } | undefined)?.revision;
      if (revision) setSavedRevision(revision);
      await application.refetch();
      if (input.suffix === "/local-qa/identity") select(undefined);
      setFile(undefined);
    },
    onError: (error, input) => {
      if (input.suffix === "/agreement") {
        confirmAgreement(undefined);
        if (error instanceof ApplicationError && error.status === 409) void application.refetch();
      }
      if (input.suffix === "/steps/service_area" && error instanceof ApplicationError && error.status === 409) void serviceAreas.refetch();
    },
  });
  const editable = record?.state === "draft" || record?.state === "needs_correction";
  const revision = activeStep?.revision ?? 0;
  useEffect(() => {
    if (!currentCase) return;
    if (previousCase.current && currentCase !== previousCase.current) {
      hydrated.current = "";
      lastSaved.current = "";
      select(undefined); setValues({}); setSavedValues(""); setSavedRevision(undefined); setMasked({});
      setFile(undefined); setConsent(false); confirmAgreement(undefined); setErrors([]); setFieldErrors({});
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
        if (active === "confirmed_kitchen" && result.data.businessAddress) {
          setSameAddress(JSON.stringify(result.data.businessAddress) === JSON.stringify(result.data.kitchenAddress));
        }
      })
      .catch((failure: Error) => { if (alive) setErrors([failure.message]); })
      .finally(() => { if (alive) setHydrating(false); });
    return () => { alive = false; };
  }, [active, authenticatedRequest, editable, locale, record?.suggestedProfile, revision]);
  const canAutosave = editable && online && !hydrating && consent && !file && !protectedProof.has(active) && shape instanceof z.ZodObject;
  const formValues = active === "confirmed_kitchen" && sameAddress
    ? { ...values, businessAddress: values.kitchenAddress } : values;
  const validatedDraft = canAutosave ? rules.safeParse(formData(shape as z.ZodObject<z.ZodRawShape>, formValues)) : undefined;
  const autosaveKey = validatedDraft?.success ? JSON.stringify([active, validatedDraft.data]) : "";
  const currentValues = JSON.stringify(values);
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
      {!identityRevision && <p className="rh-muted text-sm">Save your legal identity before accepting the agreement.</p>}
      <label className="rh-soft-card flex items-start gap-3 p-3 text-sm"><input className="mt-0.5 size-4" type="checkbox"
        disabled={!identityRevision || action.isPending} checked={confirmedAgreement === agreementKey}
        onChange={event => confirmAgreement(event.target.checked ? agreementKey : undefined)} />
        I have read and agree to version {agreement.version} of these terms.</label>
      <Button type="button" className="rh-primary" disabled={!identityRevision || confirmedAgreement !== agreementKey || action.isPending || !online}
        onClick={() => action.mutate({ suffix: "/agreement", method: "POST", body: {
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
      <p className="rh-hero-detail mt-1.5 max-w-xl text-sm leading-relaxed">{editable ? "Complete your checklist and send it for review when you’re ready." : "Follow your review and see your next steps."}</p>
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
      available={selfService} resumeOnly={!selfService && registrationOptions.resume} entry={sessionExpired && !!record ? "resume" : entry.get("intent") === "start" ? "phone" : entry.get("intent") === "resume" ? "resume" : riderEntry && entry.get("intent") === "invite" ? "invite" : undefined}
      request={(suffix, method, body) => request("", suffix, method, body)}
      onOpen={() => {
        setReauthenticate(false);
        setHandoffError("");
        action.reset();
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
    {record && <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]">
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
        <details open={checklistOpen} onToggle={event => setChecklistOpen(event.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold">{words.steps}<ChevronRight size={16} aria-hidden="true" className={checklistOpen ? "rotate-90" : undefined} /></summary>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1">{steps.map(step => <li key={step.requirement}>
          <button type="button" className="rh-step-choice flex items-center justify-between gap-2 text-sm"
            aria-current={!menuPanel && active === step.requirement ? "step" : undefined} disabled={action.isPending}
            onClick={() => changeStep(step.requirement)}>
            <span><strong className="block leading-snug">{stepName(step.requirement)}</strong><span className="rh-muted text-xs">{label(step.status)}
            {step.evidenceState && " · " + label(step.evidenceState)}</span></span>
            {!needsAttention(step.status) ? <CheckCircle2 size={17} className="shrink-0 text-[#236147]" aria-hidden="true" /> : <ChevronRight size={16} className="shrink-0" aria-hidden="true" />}
          </button>
          </li>)}
          {canUseMenu && record.menuSubmitted != null && <li>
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
      {editable && !menuPanel ? <section className="rh-card space-y-4 p-4 sm:p-6" aria-label="Current application step">
        <div className="flex items-center justify-between gap-2">
          <span className="rh-pill">{words.step} {Math.max(1, steps.findIndex(step => step.requirement === active) + 1)} / {steps.length}</span>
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
        {activeStep?.verifiedByOtp ? <div className="space-y-3"><p className="flex items-center gap-2"><CheckCircle2 size={18} /> Your number was verified when you registered.</p>
          {next && <Button className="min-h-11" onClick={() => changeStep(next.requirement)}>{words.next}</Button>}</div>
        : active === "agreement" ? agreementPanel
        : active === "legal_identity" && record.localQa?.enrolled ? <div className="space-y-2">
          <p className="text-sm">The labeled synthetic identity document is saved for local QA review.</p>
          {next && <Button type="button" onClick={() => changeStep(next.requirement)}>Continue</Button>}
        </div>
        : !hydrating && shape instanceof z.ZodObject && <form key={active} className="rh-enter space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (!consent || action.isPending || !online) return;
          const parsed = rules.safeParse(formData(shape, formValues));
          if (!parsed.success) {
            setFieldErrors(Object.fromEntries(parsed.error.issues.map(issue => [issue.path.join("."), issue.message])));
            setErrors(parsed.error.issues.map(issue => (issue.path.length ? label(issue.path.join(" ")) + " · " : "") + issue.message));
            return;
          }
          if (protectedProof.has(active) && !file) { setErrors(["Attach the supporting evidence for this step."]); return; }
          const riderEvidence = record.kind === "rider" ? file : undefined;
          const maximum = riderEvidence && riderEvidence.type !== "application/pdf" ? riderPhotoLimit : evidenceLimit;
          if (file && (file.size > maximum || !["application/pdf","image/jpeg","image/png"].includes(file.type))) {
            setErrors([riderEvidence ? "Choose a PDF up to 2 MB or a JPEG or PNG photo up to 20 MB." : "Choose a PDF, JPEG or PNG up to 2 MB."]); return;
          }
          setErrors([]); setFieldErrors({});
          hydrated.current = active;
          lastSaved.current = JSON.stringify([active, parsed.data]);
          try {
            action.mutate({ suffix: "/steps/" + active, method: "PUT",
              formSnapshot: currentValues, riderEvidence,
              body: { consent: true, data: parsed.data, expectedRevision: savedRevision ?? revision, ...(file && !riderEvidence ? { evidence: { mediaType: file.type, content: await fileContents(file) } } : {}) },
            });
          } catch (error) { setErrors([error instanceof Error ? error.message : "The document could not be read."]); }
        }}>
          {active === "confirmed_kitchen" && <label className="rh-soft-card flex min-h-11 items-start gap-2 p-3 text-sm font-medium">
            <input type="checkbox" className="mt-1" checked={sameAddress} onChange={event => {
              setSameAddress(event.target.checked);
              if (!event.target.checked) setValues(current => ({ ...current, businessAddress: current.businessAddress ?? current.kitchenAddress }));
            }} />
            My business address is the same as my kitchen address
          </label>}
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
          {(protectedProof.has(active) || active === "menu_readiness") && <label className="rh-soft-card grid gap-2 p-3.5 text-sm">
            <span className="flex items-center gap-2 font-semibold"><FileUp size={18} aria-hidden="true" /> {active === "menu_readiness" ? "Menu or kitchen photo (optional)" : "Supporting evidence"}</span>
            <span className="rh-muted text-xs">{record.kind === "rider" ? "PDF up to 2 MB. Larger JPEG and PNG photos are compressed before upload." : "PDF, JPEG or PNG · Up to 2 MB"}</span>
            <input className="min-h-12 min-w-0 rounded-xl border bg-white p-2 file:mr-2 file:rounded-lg file:border-0 file:bg-[#ffede1] file:px-3 file:py-2 file:font-semibold" key={active + String(action.isSuccess)}
              type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => { select(active); setFile(event.target.files?.[0]); }} />
            <span className="rh-muted flex items-start gap-2 text-xs"><LockKeyhole className="shrink-0" size={14} aria-hidden="true" /> Only authorized reviewers can open this file. Cover unnecessary identifiers before uploading.</span>
          </label>}
          {record.kind === "rider" && protectedProof.has(active) && <div className="rh-soft-card grid gap-2 p-3">
            <input id="rider-evidence-camera" className="peer sr-only" type="file" accept="image/jpeg,image/png"
              capture="environment" onChange={event => { const selectedFile = event.target.files?.[0]; if (selectedFile) { select(active); setFile(selectedFile); } }} />
            <label className="rh-secondary flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-semibold peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
              htmlFor="rider-evidence-camera"><Camera size={18} aria-hidden="true" /> Take a document photo</label>
            {evidencePreview && <img className="max-h-40 rounded-lg border object-contain" src={evidencePreview} alt="Selected document preview" />}
            {file && <p role="status" className="break-all text-sm">{file.name} is selected. Save this step to upload it.</p>}
          </div>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent}
            onChange={event => setConsent(event.target.checked)} />
            {words.consent}
          </label>
          {!!errors.length && <ul role="alert" className="rh-alert space-y-1 p-3 text-sm">{errors.map(message => <li key={message}>{message}</li>)}</ul>}
          <div className="rh-savebar flex flex-wrap items-center gap-2">
            <Button type="submit" className="rh-primary grow sm:grow-0" disabled={!consent || action.isPending || !online}>{action.isPending ? words.saving : words.save}</Button>
            {next && !dirty && !needsAttention(activeStep?.status ?? "missing") && <Button type="button" className="rh-secondary grow sm:grow-0" variant="outline" onClick={() => changeStep(next.requirement)}>{words.next}<ArrowRight size={16} aria-hidden="true" /></Button>}
          </div>
        </form>}
      </section> : !editable && <section className="rh-card rh-enter space-y-3 p-5">
        <span className="rh-icon-tile"><ClipboardCheck size={23} aria-hidden="true" /></span>
        <h2 className="rh-heading text-2xl">Application tracking</h2>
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
      {editable && <section className="rh-card space-y-3 p-4 sm:p-5">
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
