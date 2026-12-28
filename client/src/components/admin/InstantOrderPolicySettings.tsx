import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";

const key = ["/api/admin/instant-order-policy"];
const types = [["home", "Home Chef"], ["restaurant", "Restaurant"]] as const;
type Policy = Partial<Record<(typeof types)[number][0], boolean>>;

export function InstantOrderPolicySettings() {
  const [policy, setPolicy] = useState<Policy>({});
  const query = useQuery<Policy>({ queryKey: key, retry: false,
    queryFn: async () => (await api.get(key[0])).data });
  useEffect(() => { if (query.data) setPolicy(query.data); }, [query.data]);
  const save = useMutation({
    mutationFn: async () => { await api.put(key[0], policy); },
    onSuccess: () => { void query.refetch(); },
  });
  if (!query.data) return null;
  return (
    <details className="rounded-md border p-4">
      <summary className="font-medium">Instant order approval by business type</summary>
      <p className="my-2 text-sm text-muted-foreground">Applies only to new pilot orders. Payment verification is always required.</p>
      <div className="flex flex-wrap items-end gap-3">
        {types.map(([type, label]) => (
          <label key={type} className="flex flex-col gap-1 text-sm">
            {label}
            <select className="rounded-md border bg-background p-2" disabled={save.isPending}
              value={policy[type] === undefined ? "legacy" : String(policy[type])}
              onChange={e => {
                const value = e.target.value;
                setPolicy(previous => {
                  const next = { ...previous };
                  if (value === "legacy") delete next[type];
                  else next[type] = value === "true";
                  return next;
                });
              }}>
              <option value="legacy">Keep existing workflow</option>
              <option value="true">Pilot: require separate Admin approval</option>
              <option value="false">Pilot: release after payment and Partner acceptance</option>
            </select>
          </label>
        ))}
        <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}>Save approval settings</Button>
      </div>
      {save.isError && <p role="alert" className="mt-2 text-sm text-destructive">Settings were not saved. Please retry.</p>}
      {save.isSuccess && <p role="status" className="mt-2 text-sm">Approval settings saved.</p>}
    </details>
  );
}
