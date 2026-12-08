import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export const navigation = [
  { view: "setup", label: "Guided setup", tab: "partners" },
  { view: "pricing", label: "Global Delivery Pricing", tab: "settings" },
  { view: "payouts", label: "Hotel / Rider Payouts", tab: "payouts" },
  { view: "coverage", label: "Coverage Preview", tab: "coverage" },
  { view: "business", label: "Business Type Policies", tab: "business" },
  { view: "hotel", label: "Hotel Delivery Policies", tab: "hotel" },
  { view: "operations", label: "Delivery Operations", tab: "personnel" },
] as const;
const path = "/admin/delivery-settings";
export function DeliveryManagementNav({active, hotelRoute = path + "?view=hotel"}: { active: typeof navigation[number]["view"] | "areas" | "slots"; hotelRoute?: string }) {
  return <nav className="flex flex-wrap gap-2" aria-label="Delivery Management">
          <Button asChild variant={active === "areas" ? "default" : "outline"}><Link aria-current={active === "areas" ? "page" : undefined} href="/admin/delivery-areas">Delivery Areas</Link></Button>
          <Button asChild variant={active === "slots" ? "default" : "outline"}><Link aria-current={active === "slots" ? "page" : undefined} href="/admin/delivery-time-slots">Delivery Time Slots</Link></Button>
          {navigation.map(item => <Button key={item.view} asChild variant={active === item.view ? "default" : "outline"}>
            <Link href={item.view === "hotel" ? hotelRoute : `${path}?view=${item.view}`} aria-current={active === item.view ? "page" : undefined}>{item.label}</Link>
          </Button>)}
        </nav>;
}
