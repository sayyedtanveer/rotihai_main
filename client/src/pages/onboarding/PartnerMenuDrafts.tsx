import { useEffect, useState } from "react";
import { Camera, ImagePlus, Plus, Utensils } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { getImageUrl } from "@/lib/imageUrl";

export type MenuValues = {
  name: string; description: string; categoryId: string; price: number;
  isVeg: boolean; fulfillmentMode: "inherit" | "instant" | "preorder"; preparationMinutes: number;
  variants?: { id: string; name: string; price: number }[];
};
export type MenuItem = {
  id: string; name: string; description: string; category_id: string; price: number;
  image: string | null; is_veg: boolean; is_available: boolean; fulfillment_mode: MenuValues["fulfillmentMode"]; hotel_price?: number; stock_quantity: number;
  partner_preparation_minutes: number | null; partner_catalog_revision: number;
  partner_catalog_state: "private" | "published"; pending_photo: boolean;
  variants?: (NonNullable<MenuValues["variants"]>[number] & { hotel_price?: number | null })[];
  pending: null | { state: "draft" | "submitted" | "correction"; values: MenuValues; reason?: string; priceBasis?: "hotel_agreed" };
};
type Menu = { hotel: boolean; products: MenuItem[]; categories: { id: string; name: string }[] };
type Request = <T>(suffix: string, method?: string, body?: unknown) => Promise<T>;
type Edit = { id: string; revision: number; values: MenuValues };
const control = "rh-control";
const initial: MenuValues = { name: "", description: "", categoryId: "", price: 0, isVeg: true, fulfillmentMode: "inherit", preparationMinutes: 30 };

function useObjectUrl(file: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const value = file ? URL.createObjectURL(file) : "";
    setUrl(value);
    return () => { if (value) URL.revokeObjectURL(value); };
  }, [file]);
  return url;
}

export function PrivatePhoto({ fetchPhoto, id, alt }: {
  fetchPhoto: (id: string) => Promise<Blob>; id: string; alt: string;
}) {
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const url = useObjectUrl(photo);
  useEffect(() => {
    let active = true;
    setError(false);
    fetchPhoto(id).then(value => { if (active) setPhoto(value); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [fetchPhoto, id, retry]);
  return url ? <img src={url} className="aspect-[4/3] w-full rounded-xl object-cover" alt={alt} />
    : error ? <Button type="button" variant="outline" onClick={() => setRetry(value => value + 1)}>Retry photo preview</Button> : null;
}

async function cropPhoto(file: File, zoom: number) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const width = Math.min(bitmap.width, bitmap.height * 4 / 3) / zoom;
    const height = width * 3 / 4;
    canvas.width = Math.min(1200, Math.round(width));
    canvas.height = Math.round(canvas.width * 3 / 4);
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) throw new Error("Choose a different food photo.");
    context.drawImage(bitmap, (bitmap.width - width) / 2, (bitmap.height - height) / 2,
      width, height, 0, 0, canvas.width, canvas.height);
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not compress this photo.")), "image/jpeg", 0.84));
    if (image.size > 2 * 1024 * 1024) throw new Error("This photo is too large. Try a smaller image.");
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("Could not read the photo."));
      reader.readAsDataURL(image);
    });
  } finally { bitmap.close(); }
}

export function PartnerMenuDrafts({ request, upload, fetchPhoto, editable, active, notifyDirty, notifySaved, caseId }: {
  request: Request; upload: (body: unknown, progress: (percent: number) => void) => Promise<void>;
  fetchPhoto: (id: string) => Promise<Blob>; editable: boolean; active: boolean;
  notifyDirty: (dirty: boolean) => void;
  notifySaved: () => void;
  caseId?: string;
}) {
  const menu = useQuery({ queryKey: ["partner-application-menu", caseId], queryFn: () => request<Menu>("/menu"), retry: false, gcTime: 0 });
  const hotel = menu.data?.hotel === true;
  const [edit, setEdit] = useState<Edit>();
  const [existingSizes, setExistingSizes] = useState<Set<string>>(() => new Set());
  const [file, setFile] = useState<File | null>(null);
  const preview = useObjectUrl(file);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [saved, setSaved] = useState("");
  const [dirty, setDirty] = useState(false);
  const [availabilityPending, setAvailabilityPending] = useState<string | null>(null);
  const [stock, setStock] = useState<Record<string, number>>({});
  useEffect(() => { notifyDirty(dirty); return () => notifyDirty(false); }, [dirty, notifyDirty]);

  function open(item?: MenuItem) {
    setSaved(""); setError(""); setZoom(1); setFile(null); setDirty(false);
    setExistingSizes(new Set(item?.variants?.map(variant => variant.id) ?? []));
    const pending = item?.pending;
    const compatible = pending && (!hotel || pending.priceBasis === "hotel_agreed");
    if (hotel && pending && !compatible) setError("Confirm the agreed payout for this dish and each size before resubmitting this older draft.");
    const values = item && (pending ? { ...pending.values } : {
      name: item.name, description: item.description, categoryId: item.category_id, price: item.price,
      isVeg: item.is_veg, fulfillmentMode: item.fulfillment_mode, preparationMinutes: item.partner_preparation_minutes ?? 30, variants: item.variants,
    });
    if (item && values && hotel && !compatible) {
      values.price = item.hotel_price ?? 0;
      values.variants = values.variants?.map(({ id, name }) => ({ id, name, price: item.variants?.find(v => v.id === id)?.hotel_price ?? 0 }));
    }
    if (values?.variants) values.variants = values.variants.map(({ id, name, price }) => ({ id, name, price }));
    setEdit(item && values ? { id: item.id, revision: item.partner_catalog_revision, values } : { id: crypto.randomUUID(), revision: 0, values: { ...initial, categoryId: menu.data?.categories[0]?.id ?? "" } });
  }
  function change<K extends keyof MenuValues>(key: K, value: MenuValues[K]) {
    setEdit(current => current && ({ ...current, values: { ...current.values, [key]: value } }));
    setDirty(true);
  }
  async function save(submit: boolean) {
    if (!edit || progress !== null) return;
    setProgress(0); setError(""); setSaved("");
    try {
      if (!navigator.onLine) throw new Error("You’re offline. Your edits are still here. Reconnect and retry.");
      const photo = file ? { type: "image/jpeg", content: await cropPhoto(file, zoom) } : undefined;
      await upload({ ...edit, submit, ...(hotel ? { priceBasis: "hotel_agreed" } : {}), ...(photo ? { photo } : {}) }, setProgress);
      setDirty(false); setFile(null); setEdit(undefined);
      setSaved(submit ? "Dish sent for review." : "Menu draft saved.");
      notifySaved();
      await menu.refetch();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The dish could not be saved. Try again."); }
    finally { setProgress(null); }
  }
  function select(file?: File) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setError("Choose a JPEG, PNG, or WebP photo up to 20 MB."); return;
    }
    setFile(file); setZoom(1); setDirty(true); setError("");
  }
  async function changeAvailability(item: MenuItem, change: { isAvailable?: boolean; stockQuantity?: number }) {
    setAvailabilityPending(item.id); setError("");
    try {
      await request("/menu/" + encodeURIComponent(item.id) + "/availability", "PATCH", change);
      await menu.refetch();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not update availability."); }
    finally { setAvailabilityPending(null); }
  }

  return <section className="rh-enter space-y-4" aria-label="My menu">
    <div className="rh-card flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="flex items-start gap-3">
        <span className="rh-icon-tile"><Utensils size={21} aria-hidden="true" /></span>
        <div><h3 className="rh-heading text-2xl">My menu</h3>
        <p className="rh-muted mt-1 text-sm">Add a dish with its price and photo, then send it for review.</p></div>
      </div>
      {menu.isSuccess && editable && !edit && <Button type="button" className="rh-primary w-full sm:w-auto" onClick={() => open()}><Plus size={17} aria-hidden="true" /> Add dish</Button>}
    </div>
    {menu.isPending && <p role="status">Loading your menu…</p>}
    {menu.isError && <div className="rh-alert space-y-2 p-4"><p role="alert">{menu.error.message}</p><Button className="rh-secondary" type="button" variant="outline" onClick={() => void menu.refetch()}>Retry menu</Button></div>}
    {!menu.isPending && !menu.isError && !menu.data?.products.length && !edit &&
      <div className="rh-soft-card border-dashed p-5 text-sm">
        <span className="rh-icon-tile bg-white"><Utensils size={22} aria-hidden="true" /></span>
        <p className="mt-2 text-base font-bold">What do people love from your kitchen?</p><p className="rh-muted mt-1">Start with a dish you’re proud to serve.</p>
      </div>}
    {edit && <form className="rh-card rh-enter grid gap-4 p-4 sm:p-5" aria-label="Edit menu dish" onSubmit={event => { event.preventDefault(); void save(false); }}>
      <div className="rh-soft-card space-y-3 p-3.5">
        <div className="flex items-start gap-3">
          <span className="rh-icon-tile bg-white"><Camera size={20} aria-hidden="true" /></span>
          <div><h4 className="text-base font-bold">Food photo</h4><p className="rh-muted mt-1 text-sm">Required for review, optional for a draft. Use an existing photo or upload a new one. Example: the full dish in daylight. JPG, PNG or WebP up to 20 MB.</p></div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button asChild type="button" className="rh-primary"><label className="cursor-pointer focus-within:ring-2 focus-within:ring-[#8e1532]"><Camera size={16} aria-hidden="true" />Take food photo<input className="sr-only" type="file" aria-label="Take food photo" accept="image/*" capture="environment" onChange={e => select(e.target.files?.[0])} /></label></Button>
          <Button asChild type="button" variant="outline" className="rh-secondary"><label className="cursor-pointer focus-within:ring-2 focus-within:ring-[#8e1532]"><ImagePlus size={16} aria-hidden="true" />Choose photo<input className="sr-only" type="file" aria-label="Choose photo" accept="image/jpeg,image/png,image/webp" onChange={e => select(e.target.files?.[0])} /></label></Button>
        </div>
        {preview && <div className="space-y-2">
          <div className="aspect-[4/3] max-w-sm overflow-hidden rounded-2xl"><img src={preview} alt="Crop preview of your dish" className="h-full w-full object-cover" style={{ transform: "scale(" + zoom + ")" }} /></div>
          <label className="grid max-w-sm gap-1 text-sm font-medium">Zoom crop <input className="min-h-11" type="range" min={1} max={3} step={0.05} value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label>
        </div>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">Dish name<input className={control} required minLength={2} placeholder="e.g. Paneer paratha" value={edit.values.name} onChange={e => change("name", e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">{hotel ? "Your Agreed Price (₹)" : "Selling price (₹)"}<input className={control} required min={1} type="number" placeholder="e.g. 120" value={edit.values.price || ""} onChange={e => change("price", e.target.valueAsNumber)} /></label>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">Description<textarea className="rh-control min-h-20" required placeholder="e.g. Two parathas served with curd" value={edit.values.description} onChange={e => change("description", e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">Category<select className={control} required value={edit.values.categoryId} onChange={e => change("categoryId", e.target.value)}>
          {menu.data?.categories.map(category => <option value={category.id} key={category.id}>{category.name}</option>)}
        </select></label>
        <label className="grid gap-1 text-sm font-medium">Prep time (minutes)<input className={control} min={1} max={1440} required type="number" placeholder="e.g. 25" value={edit.values.preparationMinutes || ""} onChange={e => change("preparationMinutes", e.target.valueAsNumber)} /></label>
        <label className="grid gap-1 text-sm font-medium">Food type<select className={control} value={String(edit.values.isVeg)} onChange={e => change("isVeg", e.target.value === "true")}><option value="true">Vegetarian</option><option value="false">Non-vegetarian</option></select></label>
        <label className="grid gap-1 text-sm font-medium">Order timing<select className={control} value={edit.values.fulfillmentMode} onChange={e => change("fulfillmentMode", e.target.value as MenuValues["fulfillmentMode"])}>
          <option value="inherit">Kitchen schedule</option><option value="instant">Made to order</option><option value="preorder">Pre-order only</option>
        </select></label>
      </div>
      <details className="rounded-xl border bg-white p-3">
        <summary className="cursor-pointer py-1 text-sm font-semibold">Sizes and prices · optional</summary>
        <div className="mt-3 space-y-3">
          {(edit.values.variants ?? []).map(variant => <div key={variant.id} className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-[9rem] flex-1 gap-1 text-sm">Size name
              <input className={control} required maxLength={100} placeholder="e.g. Regular" value={variant.name} readOnly={existingSizes.has(variant.id)}
                onChange={event => change("variants", edit.values.variants?.map(item => item.id === variant.id ? { ...item, name: event.target.value } : item))} />
            </label>
            <label className="grid w-24 gap-1 text-sm">{hotel ? "Your Agreed Price (₹)" : "Price (₹)"}
              <input className={control} required type="number" min={1} placeholder="e.g. 150" value={variant.price || ""}
                onChange={event => change("variants", edit.values.variants?.map(item => item.id === variant.id ? { ...item, price: event.target.valueAsNumber } : item))} />
            </label>
            {!existingSizes.has(variant.id) && <Button type="button" variant="ghost" className="min-h-11"
              onClick={() => change("variants", edit.values.variants?.filter(item => item.id !== variant.id))}>Remove size</Button>}
          </div>)}
          <Button type="button" variant="outline" className="min-h-11" disabled={(edit.values.variants?.length ?? 0) >= 16}
            onClick={() => change("variants", [...(edit.values.variants ?? []), { id: crypto.randomUUID(), name: "", price: 0 }])}>Add size</Button>
        </div>
      </details>
      {progress !== null && <div role="status" className="space-y-1 text-sm">
        <progress className="w-full" value={progress} max={100} aria-label="Photo upload" />{progress === 100 ? "Saving the draft…" : "Uploading and saving…"}
      </div>}
      {error && <p role="alert" className="rh-alert p-3 text-sm">{error}</p>}
      <div className="rh-savebar flex flex-wrap gap-2">
        <Button type="submit" variant="outline" className="rh-secondary grow sm:grow-0" disabled={progress !== null}>Save draft</Button>
        <Button type="button" className="rh-primary grow sm:grow-0" disabled={progress !== null} onClick={event => {
          if (event.currentTarget.form?.reportValidity()) void save(true);
        }}>Send dish for review</Button>
        <Button type="button" variant="ghost" className="rh-text-button" disabled={progress !== null} onClick={() => {
          if (!dirty || window.confirm("Discard these unsaved menu edits?")) { setEdit(undefined); setDirty(false); setFile(null); }
        }}>Close editor</Button>
      </div>
    </form>}
    {!edit && error && <p role="alert" className="rh-alert p-3 text-sm">{error}</p>}
    {saved && <p role="status" className="rh-pill" data-tone="good">{saved}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      {menu.data?.products.map(item => <article key={item.id} className="rh-card space-y-3 p-3.5">
        {item.pending_photo ? <PrivatePhoto fetchPhoto={fetchPhoto} id={item.id} alt={item.name} />
          : item.image ? <img src={getImageUrl(item.image)} loading="lazy" className="aspect-[4/3] w-full rounded-xl object-cover" alt={item.name} />
            : <div className="rh-soft-card grid aspect-[4/3] place-items-center"><Utensils size={24} aria-hidden="true" /></div>}
        <div className="flex items-start justify-between gap-2">
          <h4 className="rh-heading text-lg">{item.pending?.values.name ?? item.name}</h4>
                    {hotel ? <div className="text-sm text-right">
            <p>Agreed payout per item {item.hotel_price ? `₹${item.hotel_price}` : "Awaiting review"}</p>
            <p>Customer listing {item.price > 0 && item.partner_catalog_state !== "private" ? `₹${item.price}` : "Awaiting review"}</p>
            {item.variants?.map(size => <p key={size.id}>{size.name} · {size.hotel_price ? `₹${size.hotel_price} payout` : "Payout under review"} · ₹{size.price} listing</p>)}
          </div> : <span className="shrink-0 text-lg font-bold">₹{item.pending?.values.price ?? item.price}</span>}
        </div>
        <p className="rh-pill" data-tone={item.pending?.state === "correction" ? "bad" : item.pending || !item.is_available ? "warning" : "good"}>
          {item.pending?.state === "submitted" ? "In review" : item.pending?.state === "correction" ? "Needs changes" : item.pending ? "Private draft" : item.is_available ? "Available" : "Sold out"}
        </p>
        {item.pending?.reason && <p className="rh-alert p-3 text-sm">{item.pending.reason}</p>}
        {active && item.partner_catalog_state === "published" && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault(); void changeAvailability(item, { stockQuantity: stock[item.id] ?? item.stock_quantity });
        }}>
          <label className="grid gap-1 text-sm">Servings in stock
            <input className="min-h-11 w-24 rounded-lg border px-3 text-base" type="number" min={0} max={100000} required
              value={Number.isFinite(stock[item.id] ?? item.stock_quantity) ? stock[item.id] ?? item.stock_quantity : ""}
              onChange={event => setStock(current => ({ ...current, [item.id]: event.target.valueAsNumber }))} />
          </label>
          <Button type="submit" className="rh-secondary" variant="outline" disabled={availabilityPending !== null}>Update stock</Button>
        </form>}
        <div className="flex flex-wrap gap-2">
          {editable && item.pending?.state !== "submitted" && !edit && <Button type="button" className="rh-secondary" variant="outline" onClick={() => open(item)}>Edit dish</Button>}
          {active && item.partner_catalog_state === "published" && <Button type="button" className="min-h-11" variant="ghost"
            disabled={availabilityPending !== null || !item.is_available && item.stock_quantity === 0}
            onClick={() => void changeAvailability(item, { isAvailable: !item.is_available })}>{item.is_available ? "Mark sold out" : "Make available"}</Button>}
        </div>
      </article>)}
    </div>
  </section>;
}
