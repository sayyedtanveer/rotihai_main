import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import api from "@/lib/apiClient";
import { hybridPolicyError, useHybridDelivery } from "@/lib/adminHybridDelivery";

const field = "grid gap-1.5 text-sm font-medium";
const select = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function ApplicationDraftStart({ kind, endpoint, invite, onCreated }: {
  kind: "partner" | "rider"; endpoint: string; invite: boolean; onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [categoryId, setCategory] = useState("");
  const [businessType, setBusinessType] = useState("home");
  const [mode, setMode] = useState("bicycle");
  const [initialPassword, setPassword] = useState("");
  const request = useRef<{ signature: string; caseId: string } | undefined>(undefined);
  const categories = useQuery({ queryKey: ["/api/admin/categories"], enabled: kind === "partner", retry: false,
    queryFn: async () => (await api.get<{ id: string; name: string }[]>("/api/admin/categories")).data });
  const hybrid = useHybridDelivery(kind === "partner");
  const businessTypes = hybrid.data?.policies.filter(policy => policy.kind === "businessType" && policy.status === "approved" &&
    !["home", "restaurant"].includes(policy.key)) ?? [];
  const create = useMutation({
    mutationFn: async (body: object) => (await api.post<{ case: { id: string } }>(endpoint, body)).data,
    onSuccess: data => { setPassword(""); onCreated(data.case.id); },
  });
  const dirty = Boolean(name || phone || initialPassword || categoryId || businessType !== "home" || mode !== "bicycle");
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const confirmNavigation = (event: MouseEvent) => {
      const link = event.target instanceof Element && event.target.closest("a[href]");
      if (!link || link.getAttribute("href") === location.pathname + location.search || link.getAttribute("target") === "_blank" ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!window.confirm("Leave this application and discard the details you haven’t saved?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", confirmNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", confirmNavigation, true);
    };
  }, [dirty]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    const body = kind === "partner" ? { kind, name: name.trim(), phone, categoryId, businessType }
      : { kind, name: name.trim(), phone, mode, initialPassword };
    const signature = JSON.stringify(body);
    if (request.current?.signature !== signature) request.current = { signature, caseId: crypto.randomUUID() };
    create.mutate({ ...body, caseId: request.current.caseId });
  }

  return <section className="overflow-hidden rounded-2xl border bg-card shadow-sm" aria-labelledby="draft-start">
    <header className="border-b bg-muted/40 px-5 py-4 sm:px-7">
      <h2 id="draft-start" className="text-xl font-semibold">{kind === "partner" ? "Add New Partner" : "Add New Rider"}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{invite
        ? "Save these basic details, then choose Issue invitation and share the link privately."
        : "Save the name and contact details to start a draft. You can then enter details and upload documents with the applicant’s permission, or invite them to fill in the form themselves."}</p>
    </header>
    <form className="grid gap-5 p-5 sm:grid-cols-2 sm:p-7" onSubmit={submit}>
      <label className={field}>{kind === "partner" ? "Business name (required)" : "Rider name (required)"}
        <Input required minLength={2} maxLength={120} value={name} onChange={event => setName(event.target.value)} />
      </label>
      <label className={field}>Contact mobile
        <Input required pattern="[6-9][0-9]{9}" maxLength={10} type="tel" inputMode="numeric" autoComplete="off"
          value={phone} onChange={event => setPhone(event.target.value)} aria-describedby="draft-mobile-help" />
        <span id="draft-mobile-help" className="font-normal text-muted-foreground">10 digits. Verification happens during onboarding.</span>
      </label>
      {kind === "partner" ? <>
        <label className={field}>Business type
          <select className={select} value={businessType} onChange={event => setBusinessType(event.target.value)}>
            <option value="home">Home Chef</option><option value="restaurant">Hotel / Restaurant</option>
            {!businessTypes.some(policy => ["cloud_kitchen", "cloud-kitchen"].includes(policy.key)) &&
              <option value="cloud_kitchen" disabled>Cloud Kitchen (policy approval required)</option>}
            {businessTypes.map(policy => <option key={policy.key} value={policy.key}>
              {policy.key.split(/[-_]/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")}</option>)}
          </select>
          <span className="font-normal text-muted-foreground">Other types appear after approval in Business Type Policies.</span>
        </label>
        <label className={field}>Food category
          <select required className={select} value={categoryId} onChange={event => setCategory(event.target.value)}>
            <option value="">{categories.isPending ? "Loading categories…" : "Select a category"}</option>
            {categories.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {categories.data?.length === 0 && <Link className="underline" href="/admin/categories">Create a food category first</Link>}
          {categories.isError && <button type="button" className="justify-self-start underline" onClick={() => void categories.refetch()}>Retry loading categories</button>}
        </label>
      </> : <>
        <label className={field}>Delivery mode
          <select className={select} aria-label="Delivery mode" aria-describedby="draft-delivery-mode-help"
            value={mode} onChange={event => setMode(event.target.value)}>
            <option value="walking">Walking</option><option value="bicycle">Bicycle</option><option value="motor_vehicle">Motor vehicle</option>
          </select>
          <span id="draft-delivery-mode-help" className="font-normal text-muted-foreground">{mode === "motor_vehicle" ? "Vehicle and licence documents will be required." : "Motor-vehicle documents are waived for this mode."}</span>
        </label>
        <label className={field}>Initial Rider password
          <Input required type="password" minLength={12} maxLength={64} autoComplete="new-password"
            value={initialPassword} onChange={event => setPassword(event.target.value)} />
          <span className="font-normal text-muted-foreground">Use at least 12 characters. Share it securely after activation.</span>
        </label>
      </>}
      {create.isError && <p role="alert" className="text-sm text-destructive sm:col-span-2">{hybridPolicyError(create.error, "Could not save the application.")}</p>}
      <div className="flex justify-end border-t pt-4 sm:col-span-2">
        <Button type="submit" size="lg" disabled={create.isPending || (kind === "partner" && !categories.data?.length)}>
          {create.isPending ? "Saving…" : "Save and open application"}
        </Button>
      </div>
    </form>
  </section>;
}
