import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVerifiedAdminSession } from "@/hooks/useAdminAuth";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/apiClient";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";

const endpoint = "/api/admin/delivery-personnel";
const riderApplications = "/admin/onboarding-drafts?view=riders";
type Rider = {
  id: string; name: string; phone: string; email: string | null; status: string;
  isActive: boolean; totalDeliveries: number; onboardingRequired: boolean; caseId: string | null;
};
type Profile = { name: string; phone: string; email: string };
type Action = { kind: "edit" | "delete" | "status"; rider: Rider };

export function DeliveryRiderOperations() {
  const client = useQueryClient();
  const { toast } = useToast();
  const { data: session, isPending } = useVerifiedAdminSession();
  const grants = session?.permissions ?? [];
  const canRead = !!session && (!session.managed || grants.includes("riders.view"));
  const canEdit = !!session && (session.managed ? grants.includes("riders.edit") : ["manager", "super_admin"].includes(session.role));
  const canAdd = !!session && (session.managed ? grants.includes("onboarding.create") : ["manager", "super_admin"].includes(session.role));
  const canOpenCases = !!session && (!session.managed || grants.includes("onboarding.view"));
  const canDelete = session?.role === "super_admin" && !session.managed;
  const [action, setAction] = useState<Action | null>(null);
  const [profile, setProfile] = useState<Profile>({ name: "", phone: "", email: "" });
  const riders = useQuery({
    queryKey: ["/api/admin", "delivery-personnel"],
    enabled: canRead,
    queryFn: async () => (await api.get<Rider[]>(endpoint)).data,
  });
  const change = useMutation({
    mutationFn: async ({ action, edit }: { action: Action; edit?: Partial<Profile> }) => {
      const url = endpoint + "/" + encodeURIComponent(action.rider.id);
      if (action.kind === "delete") await api.delete(url);
      else await api.patch(url, edit ?? { isActive: !action.rider.isActive });
    },
    onSuccess: async (_, { action }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["/api/admin", "delivery-personnel"] }),
        client.invalidateQueries({ queryKey: [endpoint] }),
      ]);
      setAction(null);
      toast({ title: action.kind === "delete" ? "Rider deleted" : "Rider updated" });
    },
  });
  const governed = (rider: Rider) => rider.onboardingRequired || !!rider.caseId;
  const formChanges = action?.kind === "edit" ? Object.fromEntries(
    (["name", "phone", "email"] as const).filter(key =>
      (!governed(action.rider) || key === "email") && profile[key].trim() !== (action.rider[key] ?? ""),
    ).map(key => [key, profile[key].trim()]),
  ) : {};

  function open(kind: Action["kind"], rider: Rider) {
    setProfile({ name: rider.name, phone: rider.phone, email: rider.email ?? "" });
    change.reset();
    setAction({ kind, rider });
  }
  function save(event: FormEvent) {
    event.preventDefault();
    if (action && !change.isPending) change.mutate({ action, edit: action.kind === "edit" ? formChanges : undefined });
  }

  return <section className="space-y-5 rounded-2xl border bg-card p-5 sm:p-7">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 className="text-xl font-semibold">Delivery Operations</h2>
        <p className="mt-1 text-sm text-muted-foreground">Manage existing riders and start applications for new riders.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canAdd && <Button asChild><Link href={riderApplications + "&start=add"}>Add rider</Link></Button>}
        {canOpenCases && <Button variant="outline" asChild><Link href={riderApplications}>Rider applications</Link></Button>}
        <Button variant="outline" asChild><Link href="/admin/orders">View orders</Link></Button>
      </div>
    </header>
    {isPending ? <p role="status">Checking access…</p> : !canRead ? <p role="status">Your account cannot view rider records.</p> :
      riders.isPending ? <p role="status">Loading riders…</p> : riders.isError ? <div role="alert" className="flex flex-wrap items-center gap-3">
        {hybridPolicyError(riders.error, "Riders could not be loaded.")}
        <Button variant="outline" onClick={() => void riders.refetch()}>Retry</Button>
      </div> : riders.data?.length === 0 ? <p>No riders yet. Start with Add rider.</p> :
        <ul className="divide-y" aria-label="Riders">{riders.data?.map(rider => <li key={rider.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="min-w-0 break-words">
            <h3 className="font-semibold">{rider.name}</h3>
            <p className="text-sm text-muted-foreground">{rider.phone}{rider.email ? " · " + rider.email : ""}</p>
            <p className="text-sm text-muted-foreground">{rider.isActive ? `Active · ${rider.status}` : rider.caseId ? "Inactive · see application" : "Inactive"} · {rider.totalDeliveries} deliveries</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit && <Button variant="outline" disabled={change.isPending} onClick={() => open("edit", rider)}>{governed(rider) ? "Edit email" : "Edit details"}</Button>}
            {governed(rider) && canOpenCases && <Button asChild variant="outline"><Link href={rider.caseId ? riderApplications + "&case=" + encodeURIComponent(rider.caseId) : riderApplications}>Open application</Link></Button>}
            {!governed(rider) && canEdit && <Button variant="outline" disabled={change.isPending} onClick={() => open("status", rider)}>{rider.isActive ? "Deactivate" : "Activate"}</Button>}
            {!governed(rider) && !rider.isActive && rider.totalDeliveries === 0 && canDelete &&
              <Button variant="outline" className="text-destructive" disabled={change.isPending} onClick={() => open("delete", rider)}>Delete</Button>}
          </div>
        </li>)}</ul>}
    <Dialog open={!!action} onOpenChange={open => { if (!open && !change.isPending) setAction(null); }}>
      {action && <DialogContent>
        <DialogHeader>
          <DialogTitle>{action.kind === "edit" ? "Edit rider details" : action.kind === "delete" ? "Delete unused rider?" : action.rider.isActive ? "Deactivate rider?" : "Activate rider?"}</DialogTitle>
          <DialogDescription>{action.kind === "edit"
            ? governed(action.rider) ? "Use the Rider application to change verified identity or activation." : "A change to the mobile number changes the rider’s sign-in number."
            : action.kind === "delete" ? `Remove ${action.rider.name} if the account has never been used.`
              : action.rider.isActive ? `${action.rider.name} will lose sign-in and new delivery access.` : `${action.rider.name} can sign in again.`}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={save}>
          {action.kind === "edit" && <>
            {!governed(action.rider) && <>
              <label className="grid gap-1 text-sm">Name<Input value={profile.name} required minLength={2} maxLength={120}
                onChange={event => setProfile({ ...profile, name: event.target.value })} /></label>
              <label className="grid gap-1 text-sm">Mobile number<Input type="tel" value={profile.phone} required maxLength={32}
                onChange={event => setProfile({ ...profile, phone: event.target.value })} /></label>
            </>}
            <label className="grid gap-1 text-sm">Email (optional)<Input type="email" value={profile.email} maxLength={254}
              onChange={event => setProfile({ ...profile, email: event.target.value })} /></label>
          </>}
          {change.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(change.error, "The rider change could not be saved.")}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAction(null)} disabled={change.isPending}>Cancel</Button>
            <Button type="submit" variant={action.kind === "delete" ? "destructive" : "default"}
              disabled={change.isPending || (action.kind === "edit" && !Object.keys(formChanges).length)}>
              {change.isPending ? "Saving…" : action.kind === "edit" ? "Save changes" : action.kind === "delete" ? "Delete rider" : action.rider.isActive ? "Deactivate rider" : "Activate rider"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>}
    </Dialog>
  </section>;
}
