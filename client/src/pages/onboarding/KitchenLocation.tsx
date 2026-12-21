import { lazy, Suspense, useRef, useState } from "react";
import { CheckCircle2, LocateFixed, LockKeyhole, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getApiUrl } from "@/lib/apiBase";
import type { MapStatus } from "@/components/MapPreview";

const MapPreview = lazy(() => import("@/components/MapPreview"));
const centre = { latitude: 19.0728, longitude: 72.8826 };
type Source = "map_pin" | "gps" | "exact_address";

export function KitchenLocation({ values, patch, supported, assisted = false }: {
  values: Record<string, unknown>;
  patch: (data: Record<string, unknown>) => void;
  supported?: boolean | null;
  assisted?: boolean;
}) {
  const [map, showMap] = useState(false);
  const [status, setStatus] = useState<MapStatus>("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const kitchen = (values.kitchenAddress ?? {}) as Record<string, string>;
  const latitude = typeof values.latitude === "number" ? values.latitude : centre.latitude;
  const longitude = typeof values.longitude === "number" ? values.longitude : centre.longitude;
  const hasPoint = Number.isFinite(values.latitude) && Number.isFinite(values.longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  const ready = hasPoint && !!values.locationSource;
  const mapBox = useRef<HTMLDivElement>(null);
  const select = (lat: number, lng: number, source?: Source, accuracyMeters?: number) => {
    patch({ latitude: lat, longitude: lng, locationSource: source, accuracyMeters, confirmed: false });
    showMap(true);
  };

  async function search() {
    if (!kitchen.area || !/^\d{6}$/.test(kitchen.pincode ?? "")) {
      setError("Enter your area and six-digit PIN code first.");
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch(getApiUrl("/api/geocode-full-address"), {
        method: "POST", headers: { "Content-Type": "application/json" }, referrerPolicy: "no-referrer",
        body: JSON.stringify(kitchen),
      });
      const point = await response.json();
      if (!response.ok || !point.success) throw new Error(point.message || "The address could not be found.");
      select(point.latitude, point.longitude, point.accuracy === "exact" ? "exact_address" : undefined);
      if (point.accuracy !== "exact") setError("This is an approximate result. Move the pin to your pickup entrance.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Try again or place the pin yourself.");
    } finally { setBusy(false); }
  }

  function locate() {
    setError("");
    if (!navigator.geolocation) { setError("Location is unavailable. Search your address or place the pin yourself."); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        select(coords.latitude, coords.longitude, coords.accuracy <= 150 ? "gps" : undefined,
          coords.accuracy > 0 && coords.accuracy <= 150 ? coords.accuracy : undefined);
        if (coords.accuracy > 150) setError("Your location is approximate. Move the pin to your entrance.");
        setBusy(false);
      },
      () => { setBusy(false); setError("Location permission or GPS is unavailable. You can search or place the pin yourself."); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }

  return <section className="rh-soft-card space-y-4 p-3.5 sm:p-4" aria-label="Kitchen pickup location">
    <div className="flex items-start gap-3">
      <span className="rh-icon-tile bg-white"><MapPin size={20} aria-hidden="true" /></span>
      <div><h3 className="font-bold">Pin your pickup entrance</h3>
        <p className="rh-muted mt-1 text-sm">{assisted ? "Use the kitchen’s actual pickup point, confirmed by the applicant." : "Choose exactly where a rider should meet you."}</p></div>
    </div>
    <div className="grid gap-2 sm:flex sm:flex-wrap">
      {!assisted && <Button type="button" className="rh-primary justify-start" disabled={busy} onClick={locate}><LocateFixed size={17} aria-hidden="true" />Use current GPS</Button>}
      <Button type="button" variant="outline" className="rh-secondary justify-start" disabled={busy} onClick={() => void search()}><Search size={16} aria-hidden="true" />{assisted ? "Find kitchen address" : "Find my address"}</Button>
      {!map && <Button type="button" variant="ghost" className="rh-text-button justify-start" disabled={busy} onClick={() => showMap(true)}><MapPin size={16} aria-hidden="true" />Place pin manually</Button>}
    </div>
    {busy && <p role="status" className="text-sm">Finding your location…</p>}
    {error && <p role="status" className="rh-alert p-3 text-sm">{error}</p>}
    {map && <div ref={mapBox} className="relative isolate w-full min-w-0 overflow-hidden rounded-2xl border bg-white">
      <Suspense fallback={<p role="status" className="p-3 text-sm">Opening map…</p>}>
        <MapPreview pickup disabled={busy} latitude={latitude} longitude={longitude} precision="customer_selected"
          address={kitchen.area ?? "Kitchen pickup"} onLocationSelect={(lat, lng) => { select(lat, lng, "map_pin"); setError(""); }}
          onStatusChange={setStatus} adjusting />
      </Suspense>
      <p className="rh-muted p-3 text-sm">{status === "loading" ? "Loading map. Wait for the streets to appear." : status === "unavailable" ? "Map tiles are unavailable. Enter exact coordinates below or check your connection." : "Zoom in and tap the entrance, or drag the pin. The bottom tip marks the pickup point."}</p>
    </div>}
    <details className="rounded-lg border bg-white px-3 py-2">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">Enter exact coordinates</summary>
      <div className="grid gap-2 pb-2 sm:grid-cols-2">
        {(["latitude", "longitude"] as const).map(key => <label key={key} className="grid gap-1 text-sm capitalize">{key}
          <input className="rh-control" disabled={busy} type="number" step="any" min={key==="latitude"?-90:-180} max={key==="latitude"?90:180} value={String(values[key] ?? "")}
            onChange={event => {setError("");patch({ [key]: event.target.value === "" ? undefined : Number(event.target.value), locationSource: "map_pin", accuracyMeters:undefined, confirmed: false });}} />
        </label>)}
      </div>
    </details>
    {hasPoint && <p className="text-sm tabular-nums">{ready ? "Pickup point" : "Approximate location"}: {latitude.toFixed(6)}, {longitude.toFixed(6)}</p>}
    <Button type="button" className={(values.confirmed ? "rh-secondary" : "rh-primary") + " w-full sm:w-auto"} disabled={busy || values.confirmed === true}
      onClick={() => {
        if (!ready) {
          showMap(true);
          setError("Select the exact entrance on the map or enter both coordinates before confirming. The starting pin is only a suggestion.");
          requestAnimationFrame(()=>mapBox.current?.scrollIntoView({block:"center"}));
          return;
        }
        setError("");
        patch({ confirmed: true, country: "IN" });
      }}>
      {values.confirmed === true && <CheckCircle2 size={17} aria-hidden="true" />}
      {values.confirmed ? "Pickup pin confirmed" : "Confirm pickup pin"}
    </Button>
    {values.confirmed === true && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
      Pickup entrance confirmed. {assisted ? "Confirm the applicant's permission below and save this section." : "Complete the remaining fields and save this section."}
    </p>}
    <p className="rh-muted flex items-center gap-2 text-xs"><LockKeyhole size={14} aria-hidden="true" /> Your exact pickup location stays private.</p>
    {supported === false && <p role="status" className="rh-alert p-3 text-sm">You can save this address now. RotiHai needs delivery coverage in this PIN code before your kitchen can go live.</p>}
  </section>;
}
