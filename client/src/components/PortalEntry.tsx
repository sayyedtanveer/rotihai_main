import { useRegistration } from "@/lib/useRegistration";
import { type ReactNode } from "react";
import { ArrowUpRight, Bike, ChefHat } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PortalEntry({ rider = false, children }: { rider?: boolean; children: ReactNode }) {
  const registrationOptions = useRegistration();
  const name = rider ? "Rider" : "Partner";
  const Icon = rider ? Bike : ChefHat;
  const path = "/business-application?" + (rider ? "kind=rider&" : "");
  const applications = registrationOptions.business &&
    (rider ? registrationOptions.rider : registrationOptions.partner);
  return <main className="min-h-screen bg-[#faf7ef] px-4 py-8 text-[#20382d] sm:px-8 md:grid md:place-items-center">
    <div className="mx-auto w-full max-w-4xl overflow-hidden rounded-3xl border border-[#d9ded4] bg-white shadow-xl md:grid md:grid-cols-2">
      <section className="bg-[#173f34] p-7 text-white sm:p-10">
        <p className="text-lg font-bold tracking-tight">RotiHai</p>
        <Icon className="mb-4 mt-8 h-9 w-9 text-[#efbd73]" aria-hidden="true"/>
        <h1 className="text-4xl font-semibold tracking-tight">{name} Portal</h1>
        {!applications && registrationOptions.resume && <a className="mt-5 block underline" href={path+"intent=resume"}>Continue application</a>}
        {applications && <div className="mt-6 space-y-4"><p className="text-sm leading-relaxed text-white/85">Apply to {rider ? "deliver with" : "bring your kitchen to"} RotiHai. Already started? Sign in to your application to see its progress.</p>
          <Button asChild className="min-h-11 w-full bg-[#f6cb88] text-[#27392c] hover:bg-[#ffe1ac]"><a href={path+"intent=start"}>Register as {name}<ArrowUpRight size={16}/></a></Button>
          <a className="block rounded py-2 text-center text-sm font-semibold underline underline-offset-4" href={path+"intent=resume"}>Continue application / Check application status</a>
        </div>}
        {!rider && registrationOptions.business && <a className="mt-4 block rounded border border-white/50 px-3 py-3 text-center text-sm font-semibold hover:bg-white/10" href={path+"intent=invite"}>Open invitation link or code</a>}
      </section>
      <section className="p-7 sm:p-10"><h2 className="text-2xl font-semibold">Dashboard sign-in</h2>
        <p className="mb-6 mt-2 text-sm leading-relaxed text-slate-600">After activation, use your {rider ? "delivery account phone number" : "kitchen account username"} and password to open your dashboard.</p>
        {children}
      </section>
    </div>
  </main>;
}
