import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { DeliveryTimeSlot } from "@shared/schema";
import { DeliveryManagementNav } from "@/components/admin/DeliveryManagementNav";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import api from "@/lib/apiClient";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";

const endpoint = "/api/admin/delivery-slots";
const initial = { startTime: "09:00", endTime: "10:00", label: "", capacity: "50", cutoff: "" };
const fields = [
  { key: "startTime", label: "Start time", type: "time", test: "start-time" },
  { key: "endTime", label: "End time", type: "time", test: "end-time" },
  { key: "label", label: "Display label", type: "text", test: "label" },
  { key: "capacity", label: "Order capacity", type: "number", test: "capacity", min: 1 },
  { key: "cutoff", label: "Cutoff hours (optional)", type: "number", test: "cutoff", min: 0 },
] as const;

export function DeliverySlotEditor({ onDirtyChange, onSavedAndNext }: {
  onDirtyChange?: (dirty: boolean) => void;
  onSavedAndNext?: () => void;
}) {
  const { toast } = useToast();
  const client = useQueryClient();
  const slots = useQuery({ queryKey: [endpoint], queryFn: async () => (await api.get<DeliveryTimeSlot[]>(endpoint)).data });
  const [editing, setEditing] = useState<string>();
  const [form, setForm] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const save = useMutation({
    mutationFn: async (request: { id?: string; data?: object; remove?: boolean; form?: boolean; next?: boolean }) => {
      if (request.remove) await api.delete(endpoint + "/" + request.id);
      else if (request.id) await api.patch(endpoint + "/" + request.id, request.data);
      else await api.post(endpoint, request.data);
    },
    onSuccess: async (_, request) => {
      await client.invalidateQueries({ queryKey: [endpoint] });
      if (request.form) reset();
      toast({ title: request.remove ? "Delivery slot deleted" : "Delivery slot saved" });
      if (request.next) onSavedAndNext?.();
    },
  });
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline) || save.isPending;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  function reset() {
    setEditing(undefined);
    setForm(initial);
    setBaseline(initial);
    save.reset();
  }

  function edit(slot: DeliveryTimeSlot) {
    if (dirty && !window.confirm("Discard the unsaved slot changes?")) return;
    const details = { startTime: slot.startTime, endTime: slot.endTime, label: slot.label,
      capacity: String(slot.capacity), cutoff: String(slot.cutoffHoursBefore ?? "") };
    setEditing(slot.id);
    setForm(details);
    setBaseline(details);
    save.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const next = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "next";
    save.mutate({ id: editing, form: true, next, data: {
      startTime: form.startTime, endTime: form.endTime, label: form.label.trim(), capacity: Number(form.capacity),
      cutoffHoursBefore: form.cutoff === "" ? null : Number(form.cutoff),
    } });
  }

  return <section className="space-y-5 rounded-2xl border bg-card p-5 sm:p-7">
    <div><h2 className="text-xl font-semibold" data-testid="text-slots-title">Delivery time slots</h2>
      <p className="mt-1 text-sm text-muted-foreground">Set time windows for orders and subscriptions that use scheduled delivery.</p></div>
    <form onSubmit={submit} className="space-y-4 rounded-xl border p-4">
      <h3 className="font-semibold">{editing ? "Edit time slot" : "Add time slot"}</h3>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {fields.map(field => <label key={field.key} className="grid gap-1 text-sm">{field.label}
          <Input type={field.type} required={field.key !== "cutoff"} maxLength={field.key === "label" ? 100 : undefined}
            min={"min" in field ? field.min : undefined} step={field.type === "number" ? 1 : undefined}
            value={form[field.key]} data-testid={"input-" + field.test}
            onChange={event => setForm({ ...form, [field.key]: event.target.value })} />
        </label>)}
      </div>
      <p className="text-sm text-muted-foreground">Leave cutoff blank to use the existing default. Enter 1 to stop accepting orders one hour before the slot.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending} data-testid="button-add-slot">{save.isPending ? "Saving…" : editing ? "Save time slot" : "Add slot"}</Button>
        {onSavedAndNext && <Button type="submit" value="next" variant="outline" disabled={save.isPending}>Save and next</Button>}
        {editing && <Button type="button" variant="outline" onClick={reset} disabled={save.isPending}>Cancel edit</Button>}
      </div>
    </form>
    {save.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(save.error, "Could not save the slot.")}</p>}
    {slots.isPending ? <p role="status">Loading time slots…</p> : slots.isError ? <div role="alert">
      {hybridPolicyError(slots.error, "Time slots could not be loaded.")} <Button variant="outline" onClick={() => void slots.refetch()}>Retry</Button>
    </div> : slots.data.length ? <ul className="divide-y" aria-label="Saved time slots">
      {slots.data.map(slot => <li key={slot.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div><h3 className="font-medium">{slot.label}</h3>
          <p className="text-sm text-muted-foreground">{slot.startTime}–{slot.endTime} · Capacity {slot.capacity} · {slot.cutoffHoursBefore == null ? "Default cutoff" : slot.cutoffHoursBefore + "h cutoff"}</p></div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">Active
            <Switch checked={slot.isActive} disabled={save.isPending}
              data-testid={"switch-active-" + slot.id} onCheckedChange={isActive => save.mutate({ id: slot.id, data: { isActive } })} /></label>
          <Button variant="outline" onClick={() => edit(slot)} disabled={save.isPending}>Edit slot</Button>
          <Button variant="outline" disabled={save.isPending} data-testid={"button-delete-" + slot.id}
            onClick={() => { if (window.confirm("Delete this time slot? Deactivate it instead if existing orders use it.")) save.mutate({ id: slot.id, remove: true }); }}>Delete</Button>
        </div>
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">No time slots are configured.</p>}
  </section>;
}

export default function AdminDeliveryTimeSlots() {
  return <AdminLayout><div className="space-y-6">
    <DeliveryManagementNav active="slots" />
    <DeliverySlotEditor />
  </div></AdminLayout>;
}
