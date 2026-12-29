import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export type DeliveryStep = {
  view: string;
  title: string;
  guidance: string;
  state: string;
  complete: boolean;
  optional?: boolean;
};

export function DeliverySetupSteps({ steps, active, href }: {
  steps: DeliveryStep[];
  active: string;
  href: (step: string) => string;
}) {
  const required = steps.filter(step => !step.optional && step.view !== "coverage");
  const progress = Math.round(100 * required.filter(step => step.complete).length / required.length);
  return <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6" aria-label="Delivery setup progress">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">Delivery Setup</h2>
      <span className="text-sm text-muted-foreground">{progress}% of essential settings ready</span>
    </div>
    <progress className="h-2 w-full accent-primary" aria-label="Essential delivery settings" value={progress} max={100} />
    <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {steps.map((step, index) => <li key={step.view}>
        <Link href={href(step.view)} aria-current={step.view === active ? "step" : undefined}
          className={`block h-full rounded-lg border p-3 ${step.view === active ? "border-primary bg-muted" : "hover:bg-muted/50"}`}>
          <span className="block text-sm font-medium">{index + 1}. {step.title}</span>
          <span className="block text-xs text-muted-foreground">{step.state}{step.optional && " · Optional"}</span>
        </Link>
      </li>)}
    </ol>
  </section>;
}

export function DeliveryStepActions({ steps, active, href, dirty }: {
  steps: DeliveryStep[]; active: string; href: (step: string) => string; dirty: boolean;
}) {
  const index = steps.findIndex(step => step.view === active);
  const step = steps[index];
  if (!step || active === "coverage") return null;
  const next = steps[index + 1];
  return <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
    {index > 0 ? <Button asChild variant="outline"><Link href={href(steps[index - 1].view)}>Previous</Link></Button>
      : <Button asChild variant="outline"><Link href={href("setup")}>Setup summary</Link></Button>}
    {dirty ? <p role="status" className="text-sm text-muted-foreground">Save your changes here to continue.</p>
      : !step.complete && !step.optional ? <p className="text-sm text-muted-foreground">Save the required settings here to continue.</p>
      : <Button asChild><Link href={href(next.view)}>{!step.complete && step.optional ? "Skip for now" : next.view === "coverage" ? "Review setup" : "Next step"}</Link></Button>}
  </footer>;
}
