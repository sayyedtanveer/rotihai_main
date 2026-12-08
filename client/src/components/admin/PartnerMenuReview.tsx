import { useCallback, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import api from "@/lib/apiClient";
import { PrivatePhoto, type MenuItem } from "@/pages/onboarding/PartnerMenuDrafts";

export function PartnerMenuReview({ route }: { route: string }) {
  const [reason, setReason] = useState<Record<string, string>>({});
  const [supplierPrice, setSupplierPrice] = useState<Record<string, number>>({});
  const [customerPrice, setCustomerPrice] = useState<Record<string, number>>({});
  const [photo, setPhoto] = useState<string>();
  const url = route + "/menu";
  const queries = useQueryClient();
  const menu = useQuery({
    queryKey: [url], queryFn: async () => (await api.get<{ products: MenuItem[]; hotel: boolean }>(url)).data,
    retry: false,
  });
  const review = useMutation({
    mutationFn: ({ item, action }: { item: MenuItem; action: "approve" | "correction" }) =>
      api.post(url + "/" + encodeURIComponent(item.id), {
        action, revision: item.partner_catalog_revision,
        ...(action === "correction" ? { reason: reason[item.id]?.trim() }
          : menu.data?.hotel ? {
            hotelPrice: supplierPrice[item.id],
            customerPrice: customerPrice[item.id],
            variantPrices: Object.fromEntries((item.pending?.values.variants ?? []).map(size => [size.id, {
              hotelPrice: supplierPrice[item.id + ":" + size.id], customerPrice: customerPrice[item.id + ":" + size.id],
            }])),
          } : {}),
      }),
    onSuccess: async () => {
      await menu.refetch();
      await queries.invalidateQueries({ queryKey: ["/api/admin/business-operations/onboarding"] });
    },
  });
  const fetchPhoto = useCallback(async (id: string) => {
    const result = await api.get<Blob>(url + "/" + encodeURIComponent(id) + "/photo", { responseType: "blob" });
    return result.data;
  }, [url]);
  const pending = menu.data?.products.filter(item => item.pending?.state === "submitted") ?? [];
  return <section className="space-y-3 rounded-xl border bg-card p-4" aria-label="Partner menu review">
    <h3 className="font-semibold">Partner menu review</h3>
    <p className="text-sm text-muted-foreground">Verify the food photo and review pricing before approving. Existing approved details stay live during a replacement review.</p>
    {menu.isError && <p role="alert" className="text-sm text-destructive">Menu review is unavailable. Check the Partner catalog schema and your access.</p>}
    {menu.isSuccess && !pending.length && <p className="text-sm">No dishes are waiting for review.</p>}
    {pending.map(item => {
      const draft = item.pending!;
      const agreed = draft.priceBasis === "hotel_agreed";
      const rows = [{ id: item.id, name: "Dish", price: draft.values.price, saved: item.partner_catalog_state !== "private" ? item.price : undefined },
        ...(draft.values.variants ?? []).map(size => ({ ...size, id: item.id + ":" + size.id, saved: item.variants?.find(v => v.id === size.id)?.price }))];
      return <article key={item.id} className="space-y-3 rounded-lg border p-3">
      <div>
        <h4 className="font-medium">{draft.values.name}{!menu.data?.hotel && ` · ₹${draft.values.price}`}</h4>
        <p className="text-sm">{item.pending!.values.description}</p>
        {!menu.data?.hotel && !!item.pending!.values.variants?.length && <ul className="mt-2 text-sm">
          {item.pending!.values.variants.map(variant => <li key={variant.id}>{variant.name} · ₹{variant.price}</li>)}
        </ul>}
      </div>
      {item.pending_photo && <div className="max-w-xs">
        {photo === item.id ? <PrivatePhoto fetchPhoto={fetchPhoto} id={item.id} alt="Proposed food photo" /> :
          <Button type="button" variant="outline" onClick={() => setPhoto(item.id)}>Review photo</Button>}
      </div>}
      {menu.data?.hotel && <>
        {!agreed && <p className="text-sm">Older submission. Enter both prices from verified records or return the dish for correction.</p>}
        {rows.map(row => {
          const payout = agreed ? row.price : supplierPrice[row.id];
          const selling = customerPrice[row.id] ?? (agreed ? row.saved : undefined);
          return <fieldset key={row.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
            <legend className="px-1 text-sm font-semibold">{row.name}</legend>
            <label className="grid gap-1 text-sm">Hotel Agreed Price (₹)
              <input type="number" min={1} max={100000} readOnly={agreed} className="min-h-11 rounded-lg border bg-background px-3"
                value={payout || ""} onChange={e => setSupplierPrice(current => ({ ...current, [row.id]: e.target.valueAsNumber }))}/>
            </label>
            <label className="grid gap-1 text-sm">Customer Selling Price (₹)
              <input type="number" min={1} max={100000} className="min-h-11 rounded-lg border bg-background px-3"
                value={selling || ""} onChange={e => setCustomerPrice(current => ({ ...current, [row.id]: e.target.valueAsNumber }))}/>
            </label>
            {!!payout && !!selling && <p className="text-sm sm:col-span-2">Gross list difference per item ₹{selling - payout}</p>}
          </fieldset>;
        })}
      </>}
      <label className="grid gap-1 text-sm">Reason to send back
        <input maxLength={300} className="min-h-11 rounded-lg border bg-background px-3" value={reason[item.id] ?? ""}
          onChange={event => setReason(current => ({ ...current, [item.id]: event.target.value }))} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button disabled={review.isPending || item.pending_photo && photo !== item.id}
          onClick={() => review.mutate({ item, action: "approve" })}>Approve dish</Button>
        <Button variant="outline" disabled={review.isPending || (reason[item.id]?.trim().length ?? 0) < 3}
          onClick={() => review.mutate({ item, action: "correction" })}>Request dish correction</Button>
      </div>
    </article>; })}
    {review.isError && <p role="alert" className="text-sm text-destructive">{review.error.message}</p>}
  </section>;
}
