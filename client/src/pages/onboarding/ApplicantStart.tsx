import { invitationCode } from "./invitation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ChefHat, ClipboardCheck, Bike, MapPin, Languages, ShieldCheck, Smartphone, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WorkforceEmailSignIn } from "@/components/WorkforceEmailSignIn";
import { Input } from "@/components/ui/input";
import { copy, riderStartCopy, setupPlaceholders, type Locale } from "./strings";

type Request = <T>(suffix: string, method?: string, body?: unknown) => Promise<T>;
type Stage = "welcome" | "phone" | "code" | "identity" | "resume" | "invite";

export function ApplicantStart({ request, onOpen, onInvite, available, resumeOnly = false, entry, locale, setLocale, rider = false, appEntry = false, localTestMode = false }: {
  request: Request;
  onOpen: () => void;
  onInvite: (token: string) => void;
  available: boolean;
  resumeOnly?: boolean;
  rider?: boolean;
  appEntry?: boolean;
  localTestMode?: boolean;
  entry?: "phone" | "resume" | "invite";
  locale: Locale;
  setLocale: (locale: Locale) => void;
}) {
  const [stage, setStage] = useState<Stage>(entry && (available || (resumeOnly && entry==="resume") || entry === "invite") ? entry : "welcome");
  const [values, setValues] = useState<Record<string, string>>({});
  const [channel, setChannel] = useState<"phone" | "email">("phone");
  const emailOptions = useQuery({
    queryKey: ["application-email-registration", rider],
    queryFn: () => request<{ available: boolean }>("/otp/email"),
    enabled: available,
    retry: false,
  });
  const emailRegistration = channel === "email";
  const [businessType, setBusinessType] = useState("home");
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [viaWhatsApp, setViaWhatsApp] = useState(false);
  const [challenge, setChallenge] = useState("");
  const [proof, setProof] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const words = rider ? { ...copy[locale], ...riderStartCopy[locale] } : copy[locale];
  const testCopy = riderStartCopy[locale];
  const riderTestMode = rider && localTestMode;
  const Art = rider ? Bike : ChefHat;
  const BrandIcon = rider ? Bike : Utensils;

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setError(""); setFieldErrors([]); setBusy(true);
    try { await work(); }
    catch (failure) {
      const message = failure instanceof Error ? failure.message : "Try again when you’re connected.";
      setError(riderTestMode && stage === "phone" && message === "Phone verification is not configured."
        ? testCopy.testNumberRequired : message);
      setFieldErrors((failure as { fields?: string[] } | null)?.fields ?? []);
    } finally { setBusy(false); }
  }

  async function send() {
    const details = await request<{ categories: typeof categories }>("/start");
    const response = emailRegistration
      ? await request<{ challenge: string }>("/otp/email/send", "POST", { email: values.email })
      : await request<{ challenge: string }>("/otp/send", "POST", { phone: values.phone });
    setCategories(details.categories);
    setViaWhatsApp("channel" in response && response.channel === "whatsapp");
    setChallenge(response.challenge);
    setValues(current => ({ ...current, code: "" }));
    setStage("code");
  }

  function field(name: string, label: string, options: React.ComponentProps<typeof Input> = {}) {
    const hasError = fieldErrors.includes(name);
    const placeholder = name === "password" ? (stage === "identity" ? "At least 12 characters" : "Your current password") : setupPlaceholders[name];
    return <div className="space-y-1.5">
      <label htmlFor={"setup-" + name} className="text-sm font-semibold">{label}</label>
      <Input id={"setup-" + name} placeholder={placeholder} {...options} className="rh-control"
        value={values[name] ?? ""} disabled={busy} required
        aria-invalid={hasError} aria-describedby={hasError ? "setup-" + name + "-error" : undefined}
        onChange={event => setValues(current => ({ ...current, [name]: event.target.value }))} />
      {hasError && <p id={"setup-" + name + "-error"} className="text-sm text-destructive">Check this value and try again.</p>}
    </div>;
  }

  const registrationStep = { phone: 1, code: 2, identity: 3 }[stage as "phone" | "code" | "identity"];
  return <div className="mx-auto grid max-w-5xl items-start gap-3 sm:gap-5 md:grid-cols-2">
    <section className={rider && stage !== "welcome" ? "rh-hero p-4 md:flex md:min-h-[28rem] md:flex-col md:justify-between md:p-8" : "rh-hero flex min-h-[13.5rem] flex-col justify-between p-5 sm:p-8 md:min-h-[28rem]"}>
      <span aria-hidden="true" className="rh-hero-art"><Art strokeWidth={1.4} /></span>
      <div className="flex items-center gap-2 text-sm font-bold"><BrandIcon aria-hidden="true" size={18} /> {rider ? "RotiHai Delivery" : "RotiHai Partner"}</div>
      <div className={rider && stage !== "welcome" ? "sr-only md:not-sr-only md:mt-7 md:space-y-3" : "mt-7 space-y-3"}>
        <h1 className="rh-heading max-w-[16ch] text-[clamp(2rem,6vw,4rem)]">{words.welcome}</h1>
        <p className="rh-hero-detail max-w-[29ch] text-sm leading-relaxed sm:text-base">{words.intro}</p>
      </div>
    </section>
    <section className="rh-card grid content-center gap-4 p-5 sm:p-7" aria-busy={busy}>
      <div className={rider && registrationStep ? "flex flex-col items-start gap-2" : "flex min-h-11 items-center justify-between gap-2"}>
        <span className={rider && registrationStep ? "whitespace-nowrap text-sm font-semibold" : "text-sm font-semibold"} aria-live="polite">
          {registrationStep ? (rider ? testCopy.step : words.setupStep) + " " + registrationStep + " / 3" : words.setupLabel}
        </span>
        <label className="flex items-center gap-1.5"><Languages aria-hidden="true" size={16} /><span className="sr-only">Language</span>
          <select className="rh-language" value={locale} onChange={event => setLocale(event.target.value as Locale)}>
            <option value="en">English</option><option value="hi">Hindi / Hinglish</option>
          </select>
        </label>
      </div>
      {stage === "welcome" ? <>
        <div className="grid gap-2.5">
          {resumeOnly && <Button className="rh-secondary" variant="outline" onClick={() => setStage("resume")}>{words.resume}</Button>}
          {available && <><Button className="rh-primary min-h-[3.25rem] justify-between px-4 text-base" onClick={() => setStage("phone")}>{words.start}<ArrowRight size={18} aria-hidden="true" /></Button>
            <Button className="rh-secondary" variant="outline" onClick={() => setStage("resume")}>{words.resume}</Button></>}
          <Button className="rh-text-button justify-self-center underline underline-offset-4" variant="ghost" onClick={() => setStage("invite")}>{words.invite}</Button>
          {rider && <a className="rh-text-button flex min-h-11 items-center justify-center text-sm" href={appEntry ? "rotihai-delivery://onboarding" : "/delivery/login"}>{riderStartCopy[locale].signIn}</a>}
        </div>
        <div className="rh-soft-card space-y-3 p-3.5">
          <h2 className="text-sm font-bold">{words.previewTitle}</h2>
          <ul className="grid gap-2.5 text-sm">
            {[[Smartphone, words.previewPhone], [rider ? MapPin : Utensils, words.previewMenu], [ClipboardCheck, words.previewReview]].map(([Icon, label]) => {
              const Graphic = Icon as typeof Smartphone;
              return <li key={String(label)} className="flex items-center gap-2.5"><Graphic size={17} aria-hidden="true" className="shrink-0 text-[#a22817]" />{String(label)}</li>;
            })}
          </ul>
        </div>
      </> : <form key={stage} className="rh-enter space-y-5" onSubmit={event => {
        event.preventDefault();
        void run(async () => {
          if (stage === "phone") await send();
          if (stage === "code") {
            const result = await request<{ proof: string; email?: string }>(emailRegistration ? "/otp/email/verify" : "/otp/verify",
              "POST", { challenge, code: values.code });
            if (result.email) setValues(current => ({ ...current, email: result.email! }));
            setProof(result.proof);
            setStage("identity");
          }
          if (stage === "identity") {
            const { name, email, username, password, categoryId } = values;
            await request("/register", "POST", rider ? { proof, name, password, mode: values.mode } : { proof, name, email, username, password, categoryId, businessType });
            onOpen();
          }
          if (stage === "resume") {
            await request("/session", "POST", { ...(rider ? { phone: values.phone } : { username: values.username }), password: values.password });
            onOpen();
          }
          if (stage === "invite") {
            const code = invitationCode(values.invitation ?? "", window.location.origin);
            if (!code) throw new Error(locale === "hi"
              ? "Isi site ka poora invitation link ya 64-character code paste karein. Mobile OTP yahan nahi daalein."
              : "Paste the full invitation link for this site or its 64-character code. The mobile OTP goes on the next screen.");
            onInvite(code);
          }
        });
      }}>
        {stage === "phone" && <>
          {!rider && <fieldset className="space-y-3"><legend className="rh-heading text-2xl">{words.kitchen}</legend>
            <div className="grid grid-cols-2 gap-2">{[["home", words.home, ChefHat], ["restaurant", words.hotel, Utensils]].map(option => {
              const [value, title, Icon] = option as [string, string, typeof ChefHat];
              return <label key={value} className="rh-business-choice flex min-h-[5.75rem] cursor-pointer flex-col gap-2 rounded-xl border p-3 text-sm font-semibold">
                <span className="rh-icon-tile"><Icon size={20} aria-hidden="true" /></span>
                <span className="flex items-center gap-2"><input type="radio" name="businessType" checked={businessType === value} onChange={() => setBusinessType(value)} />{title}</span>
              </label>;
            })}</div>
          </fieldset>}
          {emailOptions.data?.available && <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">{locale === "hi" ? "Code kahan bhejein?" : "Where should we send your code?"}</legend>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" aria-pressed={!emailRegistration} disabled={busy}
                onClick={() => { setChannel("phone"); setError(""); }}>Mobile OTP</Button>
              <Button type="button" variant="outline" aria-pressed={emailRegistration} disabled={busy}
                onClick={() => { setChannel("email"); setError(""); }}>Email OTP</Button>
            </div>
          </fieldset>}
          {emailRegistration ? <>
            {field("email", words.email, { type: "email", autoComplete: "email", maxLength: 254 })}
            <p className="rh-muted text-sm">{locale === "hi"
              ? "Email code se application shuru karein. Approval se pehle mobile number verify karna hoga."
              : "Use an email code to start your application. Verify your mobile number before approval."}</p>
          </> : <>
            {field("phone", words.phone, { type: "tel", autoComplete: "tel" })}
            <p className="rh-muted text-sm">{riderTestMode ? testCopy.testNumberHelp : words.phoneHelp}</p>
          </>}
        </>}
        {stage === "code" && <>
          <h2 className="rh-heading text-2xl">{words.verify}</h2>
          {emailRegistration && <p className="rh-muted text-sm" role="status">{locale === "hi"
            ? "Apne email inbox mein 6-digit code dekhein."
            : "Check your inbox for the six-digit email code."}</p>}
          {viaWhatsApp && <p className="rh-muted text-sm" role="status">{locale === "hi"
            ? "WhatsApp par aaya 6-digit code yahan daalein."
            : "Check WhatsApp for your six-digit verification code."}</p>}
          {field("code", words.code, { minLength: 6, maxLength: 6, pattern: "[0-9]{6}", inputMode: "numeric", autoComplete: "one-time-code" })}
          <Button className="rh-text-button" type="button" variant="ghost" disabled={busy} onClick={() => void run(send)}>{words.resend}</Button>
        </>}
        {(stage === "identity" || stage === "resume") && <>
          <h2 className="rh-heading text-2xl">{stage === "identity" ? words.identity : words.resumeTitle}</h2>
          {stage === "identity" && <>
            {emailRegistration && <p className="rh-muted text-sm">{locale === "hi" ? "Email verified" : "Verified email"} · {values.email}</p>}
            {field("name", words.name, { autoComplete: "name" })}
            {rider ? <label className="grid gap-2 text-sm font-semibold">{riderStartCopy[locale].mode}
              <select className="rh-control" value={values.mode ?? ""} required
                onChange={event => setValues(current => ({ ...current, mode: event.target.value }))}>
                <option value="">{riderStartCopy[locale].pickMode}</option>
                <option value="bicycle">{riderStartCopy[locale].bicycle}</option>
                <option value="motor_vehicle">{riderStartCopy[locale].motorbike}</option>
              </select>
            </label> : <>
            {!emailRegistration && field("email", words.email, { type: "email", autoComplete: "email" })}
            <label className="grid gap-2 text-sm font-semibold">{words.category}
              <select className="rh-control" value={values.categoryId ?? ""} required
                onChange={event => setValues(current => ({ ...current, categoryId: event.target.value }))}>
                <option value="">Choose your category</option>
                {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label></>}
          </>}
          {rider ? stage === "resume" && field("phone", words.phone, { type: "tel", autoComplete: "tel" })
            : field("username", words.username, { autoComplete: "username" })}
          {field("password", words.password, { type: "password", minLength: stage === "identity" ? 12 : undefined, autoComplete: stage === "identity" ? "new-password" : "current-password" })}
          {stage === "identity" && <p className="flex items-center gap-2 text-sm"><ShieldCheck size={16} aria-hidden="true" /> Use at least 12 characters.</p>}
        </>}
        {stage === "invite" && <div className="space-y-2">
          {field("invitation", locale === "hi" ? "Invitation link ya code" : "Invitation link or code", {
            type: "password", placeholder: locale === "hi" ? "Link ya code paste karein" : "Paste link or code", autoComplete: "off"
          })}
          <p className="rh-muted text-sm">{locale === "hi" ? "Admin ka poora link paste karein. Code alag se nikalna zaroori nahi hai." : "Paste the entire private link from your admin, or just the code after #."}</p>
        </div>}
        {error && <p className="rh-alert p-3 text-sm" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="rh-secondary" disabled={busy} onClick={() => { setError(""); setStage(stage === "code" ? "phone" : "welcome"); }}><ArrowLeft size={16} aria-hidden="true" />{words.back}</Button>
          <Button type="submit" className="rh-primary grow" disabled={busy}>
            {busy ? words.working : { phone: emailRegistration ? (locale === "hi" ? "Email code bhejein" : "Send email code") : words.sendCode, code: words.verify, identity: words.register, resume: words.resume, invite: "Open application" }[stage]}
          </Button>
        </div>
      </form>}
      {stage === "resume" && <WorkforceEmailSignIn path="/session/email-code" request={request} rider={rider} signedIn={onOpen} />}
    </section>
  </div>;
}
