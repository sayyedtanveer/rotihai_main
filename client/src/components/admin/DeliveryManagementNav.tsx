import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export const navigation = [
  { view: "setup", label: "Guided setup", tab: "partners" },
  { view: "areas", label: "Delivery areas", tab: "area-editor" },
  { view: "slots", label: "Time slots", tab: "slot-editor" },
  { view: "pricing", label: "Global Delivery Pricing", tab: "settings" },
  { view: "payouts", label: "Hotel / Rider Payouts", tab: "payouts" },
  { view: "coverage", label: "Coverage Preview", tab: "coverage" },
  { view: "business", label: "Business Type Policies", tab: "business" },
  { view: "hotel", label: "Hotel Delivery Policies", tab: "hotel" },
  { view: "operations", label: "Delivery Operations", tab: "personnel" },
] as const;
const path = "/admin/delivery-settings";
export function DeliveryManagementNav({ active }: { active: typeof navigation[number]["view"] }) {
  const selected = active === "operations" || active === "coverage" ? active : "setup";
  const sections = [
    { view: "setup", label: "Delivery Setup" },
    { view: "operations", label: "Delivery Operations" },
    { view: "coverage", label: "Configuration Review" },
  ] as const;
  return <nav className="flex flex-wrap gap-2" aria-label="Delivery Management">
    {sections.map(item => <Button key={item.view} asChild variant={selected === item.view ? "default" : "outline"}>
      <Link href={`${path}?view=${item.view}`} aria-current={selected === item.view ? "page" : undefined}>{item.label}</Link>
    </Button>)}
  </nav>;
}
