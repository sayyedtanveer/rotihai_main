import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { MapContainer, TileLayer, Marker, Popup, useMapEvents, useMap } from "react-leaflet";
import 'leaflet/dist/leaflet.css';
import L from "leaflet";
import { useEffect, useRef, useState } from "react";

// Fix Leaflet marker icon issue
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIconRetina,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

interface MapPreviewProps {
  latitude: number;
  longitude: number;
  address: string;
  onLocationSelect: (latitude: number, longitude: number) => void;
  onStatusChange: (status: MapStatus) => void;
  adjusting: boolean;
  disabled?: boolean;
  precision?: string;
  pickup?: boolean;
}

export type MapStatus = "loading" | "ready" | "unavailable";

function PinViewport({ latitude, longitude, adjusting, selected }: {
  selected: {current: [number,number] | null};
  latitude: number;
  longitude: number;
  adjusting: boolean;
}) {
  const map = useMap();
  const previous = useRef({ latitude, longitude, adjusting: false });

  useEffect(() => {
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize({ animate: false, debounceMoveend: true }));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(map.getContainer());
    resize();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [map]);

  useEffect(() => {
    const last = previous.current;
    previous.current = { latitude, longitude, adjusting };
    // A pickup click already lies inside the viewport. Panning on every tap
    // moves the map under the pointer and makes fine adjustments difficult.
    const point = selected.current;
    selected.current = null;
    if (point && point[0] === latitude && point[1] === longitude) return;
    if (adjusting && !last.adjusting) {
      map.setView([latitude, longitude], Math.max(18, map.getZoom()), { animate: false });
    } else if (latitude !== last.latitude || longitude !== last.longitude) {
      map.panTo([latitude, longitude], { animate: false });
    }
  }, [map, latitude, longitude, adjusting]);
  return null;
}

// Interactive map event handler
function MapClickHandler({
  onLocationSelect,
}: {
  onLocationSelect: (lat: number, lon: number) => void;
}) {
  useMapEvents({
    click: (e) => {
      const { lat, lng } = e.latlng;
      onLocationSelect(lat, lng);
    },
  });
  return null;
}

export default function MapPreview({
  latitude,
  longitude,
  address,
  onLocationSelect,
  onStatusChange,
  adjusting,
  disabled = false,
  precision,
  pickup = false,
}: MapPreviewProps) {
  const zoom = precision === 'gps' || precision === 'rooftop' || precision === 'exact' || precision === 'customer_selected' ? 18
    : precision === 'street' ? 17 : precision === 'area' ? 16 : 15;
  const markerPosition: [number, number] = [latitude, longitude];
  const [status, setStatus] = useState<MapStatus>("loading");
  const hasLoadedTile = useRef(false);

  useEffect(() => {
    onStatusChange(status);
  }, [status, onStatusChange]);

  useEffect(() => {
    if (status !== "loading") return;
    const timeout = setTimeout(() => setStatus("unavailable"), 12000);
    return () => clearTimeout(timeout);
  }, [status]);

  const selected = useRef<[number,number] | null>(null);
  const canAdjust = adjusting && !disabled && status === "ready";
  const selectPin = (lat: number, lon: number) => {
    if (canAdjust) {
      if (pickup) selected.current = [lat,lon];
      onLocationSelect(lat, lon);
    }
  };

  return (
    <div style={{ height: "300px", width: "100%", position: "relative" }}>
      <MapContainer
        center={markerPosition}
        zoom={zoom}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          eventHandlers={{
            tileload: () => {
              hasLoadedTile.current = true;
              setStatus("ready");
            },
            load: () => {
              if (!hasLoadedTile.current) setStatus("unavailable");
            },
          }}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
        <PinViewport selected={selected} latitude={latitude} longitude={longitude} adjusting={adjusting} />
        <Marker position={markerPosition} draggable={canAdjust} eventHandlers={{ dragend: e => {
          const point = e.target.getLatLng();
          selectPin(point.lat, point.lng);
        } }}>
          {!pickup && <Popup>
            <div className="text-sm">
              <p className="font-semibold">Your Delivery Location</p>
              <p className="text-xs text-gray-600 mt-1">{address}</p>
              <p className="text-xs text-gray-600 mt-1">
                {latitude.toFixed(6)}, {longitude.toFixed(6)}
              </p>
            </div>
          </Popup>}
        </Marker>
        <MapClickHandler onLocationSelect={selectPin} />
      </MapContainer>
    </div>
  );
}
