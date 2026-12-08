export function ProductOfferRibbon({ label }: { label?: string }) {
  if (!label) return null;

  return (
    <span
      className="my-1 inline-block max-w-full self-start rounded-l-sm bg-gradient-to-b from-amber-100 via-amber-300 to-amber-500 py-1 pl-2.5 pr-5 text-left text-xs font-semibold leading-snug text-amber-950"
      style={{ clipPath: "polygon(0 0, 100% 0, calc(100% - 8px) 50%, 100% 100%, 0 100%)" }}
    >
      {label}
    </span>
  );
}
