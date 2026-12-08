type AddressFields = {
  latitude?: unknown;
  longitude?: unknown;
  address?: string | null;
  addressBuilding?: string | null;
  addressStreet?: string | null;
  addressArea?: string | null;
  addressCity?: string | null;
  addressPincode?: string | null;
};

function coordinates(latitude: unknown, longitude: unknown) {
  const values = [latitude, longitude].map(value =>
    (typeof value === "number" || (typeof value === "string" && value.trim())) ? Number(value) : NaN);
  const [lat, lon] = values;
  if (!values.every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return;
  return `${lat},${lon}`;
}

function addressText(value: AddressFields) {
  const parts = [value.addressBuilding, value.addressStreet, value.addressArea, value.addressCity, value.addressPincode];
  const structured = parts.map(part => part?.trim()).filter(Boolean).join(", ");
  const saved = value.address?.trim();
  return (value.addressBuilding?.trim() || value.addressStreet?.trim()) ? structured : saved || structured;
}

export function orderDirectionsUrl(
  order: AddressFields & { customerLatitude?: unknown; customerLongitude?: unknown },
  chef?: AddressFields,
) {
  if (!chef) return null;
  const kitchenPin = coordinates(chef.latitude, chef.longitude);
  const kitchenAddress = addressText(chef);
  const origin = kitchenPin === "19.0728,72.8826" && kitchenAddress ? kitchenAddress : kitchenPin || kitchenAddress;
  const destination = coordinates(order.customerLatitude, order.customerLongitude) || addressText(order);
  if (!origin || !destination) return null;
  const params = new URLSearchParams({ api: "1", origin, destination, travelmode: "driving" });
  return `https://www.google.com/maps/dir/?${params}`;
}
