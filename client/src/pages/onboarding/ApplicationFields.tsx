import {legalChoices,stateChoices} from "@shared/taxChoices";
import { z } from "zod";
import { applicationPlaceholders } from "./strings";

export type Values = Record<string, unknown>;

export function addressesMatch(values: Values) {
  const business = values.businessAddress as Values | undefined;
  const kitchen = values.kitchenAddress as Values | undefined;
  if (!business) return true;
  return !!kitchen && Object.keys({...business, ...kitchen}).every(key => business[key] === kitchen[key]);
}

export function addressValues(values: Values, same: boolean): Values {
  return same ? {...values, businessAddress: values.kitchenAddress} : values;
}

export function AddressChoice({checked, onChange}: {checked: boolean; onChange: (same:boolean)=>void}) {
  return <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm">
    <input type="checkbox" className="mt-1" checked={checked} onChange={event=>onChange(event.target.checked)} />
    <span><strong>Business address is the same as kitchen address</strong>
      <span className="mt-1 block font-normal">Enter the kitchen address where riders collect orders. Uncheck if the registered business address is different.</span>
    </span>
  </label>;
}
export const label = (value: string) => {
  const words = value.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const titles: Record<string, string> = {
  legal_identity: "Legal identity", verified_mobile: "Verified mobile number", business_profile: "Business profile",
  confirmed_kitchen: "Business and kitchen addresses", fssai_standing: "FSSAI registration or licence", tax_profile: "Tax status",
  permissions_review: "Required permissions", food_safety: "Food safety", menu_readiness: "Menu, hours and preparation",
  delivery_configuration: "Delivery and commercial terms", bank_beneficiary: "Bank and settlement details",
  age_eligibility: "Age eligibility", service_area: "Delivery service area", rider_safety: "Food and road safety",
  tax_and_benefits_review: "Tax and benefits", agreement: "Review and accept agreement",
};
const fieldNames: Record<string, string> = {
  constitution:"Legal constitution (business structure)", authorizedName:"Authorized signatory’s full name",
  gstin:"GSTIN", pan:"PAN", stateCode:"Business state or UT code", gstRegistered:"Registered for GST?",
  registrationType:"GST registration type", registeredFrom:"Registration effective from", registrationUntil:"First day no longer registered",
  residentialAddress: "Rider home address (private)", expiryDate: "Expiry date on document", description: "Kitchen description",
  beneficiary: "Bank account holder name", account: "Bank account number",
  ifsc: "IFSC code", building: "Building or house number", street: "Street or colony", area: "Locality or area", pincode: "PIN code",
  publicName: "Kitchen name customers will see", dateOfBirth: "Date of birth", officialReference: "Reference on your document",
  declaredStanding: "Current licence or registration status", foodPayoutBasis: "How you are paid for food",
  preparationMinutes: "Time to prepare an order (minutes)", dailyCapacity: "Orders you can prepare in a day",
  cancellationAndRefundTerms: "Cancellation and refund terms", pickupInstructions: "How riders can find your entrance",
  preorder: "Lunch and dinner pre-orders (optional)", lunchEnabled: "Take lunch pre-orders", dinnerEnabled: "Take dinner pre-orders",
  lunchMinNoticeHours: "Notice needed for lunch (hours)", dinnerMinNoticeHours: "Notice needed for dinner (hours)",
  nextDayPreorderOpensAt: "Time tomorrow’s orders open",
};

export function Fields({ schema, value, update, masked, errors, prefix = "", hidden = [], referenceGuide, referencePlaceholder, fieldClass = "rh-control" }: {
  schema: z.ZodObject<z.ZodRawShape>; value: Values; update: (value: Values) => void;
  masked?: Record<string, string>; errors?: Record<string, string>; prefix?: string; hidden?: string[];
  referenceGuide?: { label: string; help: string };
  referencePlaceholder?: string;
  fieldClass?: string;
}) {
  return <div className="grid gap-4 sm:grid-cols-2">
    {Object.entries(schema.shape).sort(([a],[b]) => {
      const order = ["gstRegistered","stateCode","pan","gstin","registrationType","registeredFrom","registrationUntil"];
      return order.indexOf(a) - order.indexOf(b);
    }).filter(([key]) => !hidden.includes(key) && (!["registeredFrom","registrationUntil","registrationType","gstin"].includes(key)||value.gstRegistered===true)).map(([key, original]) => {
      const optional = original instanceof z.ZodOptional;
      const field = optional ? original.unwrap() : original;
      const changed = (next: unknown) => {
        const copy={...value,[key]:next};
        if(key==="gstRegistered"&&next!==true) for(const name of ["registeredFrom","registrationUntil","registrationType","gstin"])delete copy[name];
        update(copy);
      };
      if (field instanceof z.ZodObject) {
        return <fieldset key={key} className="min-w-0 space-y-3 rounded-xl border border-[#eedbd1] p-3 sm:col-span-2">
          <legend className="px-1 font-medium">{fieldNames[key] ?? label(key)}</legend>
          <Fields schema={field} value={(value[key] as Values | undefined) ?? {}} update={changed}
            prefix={prefix + key + "."} errors={errors} fieldClass={fieldClass} />
        </fieldset>;
      }
      if (field instanceof z.ZodLiteral) {
        return <label key={key} className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={value[key] === true} onChange={event => changed(event.target.checked)} />
          {fieldNames[key] ?? label(key)}
        </label>;
      }
      const error = errors?.[prefix + key];
      const errorId = "field-" + prefix + key + "-error";
      const guide = key === "reference" ? referenceGuide : undefined;
      const requiredForBilling = ["constitution","authorizedName","stateCode","gstin","registrationType","registeredFrom"].includes(key);
      const hint = key === "constitution" ? "Use the legal structure on the documents, e.g. sole proprietorship or partnership."
        : key === "authorizedName" ? "For a sole proprietor signing personally, enter the owner's full name."
        : key === "stateCode" ? "Use two digits, e.g. 27 for Maharashtra."
        : key === "gstRegistered" ? "Choose No if unregistered. This does not set a GST rate."
        : undefined;
      const helpId = "field-" + prefix + key + "-help";
      const describedBy = [(guide || hint) && helpId, error && errorId].filter(Boolean).join(" ") || undefined;
      return <label key={key} className="grid gap-1 text-sm">
        {guide?.label ?? fieldNames[key] ?? label(key)}{optional && <span className="text-muted-foreground">{requiredForBilling ? "Required" : "Optional"}</span>}
        {key==="stateCode"?<select className={fieldClass} value={String(value[key]??"")} onChange={e=>changed(e.target.value||undefined)}><option value="">Select state or UT</option>{Object.entries(stateChoices).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select>:field instanceof z.ZodEnum || field instanceof z.ZodBoolean ?
          <select className={fieldClass} value={value[key] === undefined ? "" : String(value[key])}
            aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
            onChange={event => changed(event.target.value === "" ? undefined :
              field instanceof z.ZodBoolean ? event.target.value === "true" : event.target.value)}>
            <option value="">Choose an option</option>
            {field instanceof z.ZodBoolean ? <><option value="true">Yes</option><option value="false">No</option></> :
              field.options.map((option: string) => <option key={option} value={option}>{label(option)}</option>)}
          </select> :
          <input className={fieldClass} autoComplete="off" list={key==="constitution"?"partner-business-types":undefined} autoCapitalize={key === "ifsc" ? "characters" : undefined} placeholder={masked?.[key] ?? (key === "reference" ? referencePlaceholder : undefined) ?? applicationPlaceholders[key]}
            inputMode={["account", "mobile", "pincode", "number", "stateCode"].includes(key) ? "numeric" : undefined}
            aria-invalid={!!error} aria-label={guide?.label} aria-describedby={describedBy}
            type={key==="account" ? "password" : field instanceof z.ZodNumber ? "number" : ["dateOfBirth","expiryDate","registeredFrom","registrationUntil"].includes(key) ? "date" : key === "nextDayPreorderOpensAt" ? "time" : "text"}
            step={field instanceof z.ZodNumber ? "any" : undefined}
            value={String(value[key] ?? "")}
            onChange={event => changed(event.target.value === "" ? undefined :
              field instanceof z.ZodNumber ? Number(event.target.value) :
                ["ifsc","pan","gstin"].includes(key) ? event.target.value.toUpperCase() : event.target.value)} />}
        {key === "constitution" && <datalist id="partner-business-types">
          {legalChoices.map(name=><option key={name} value={name}/>)}
        </datalist>}
        {hint && <span id={helpId} className="text-xs text-muted-foreground">{hint}</span>}
        {guide && <span id={helpId} className="rh-muted text-xs leading-relaxed">{guide.help}</span>}
        {field instanceof z.ZodArray && <span className="text-muted-foreground">Separate entries with commas.</span>}
        {error && <span id={errorId} className="text-destructive">{error}</span>}
      </label>;
    })}
  </div>;
}

export function formData(schema: z.ZodObject<z.ZodRawShape>, values: Values): Values {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => {
    const original = schema.shape[key];
    const field = original instanceof z.ZodOptional ? original.unwrap() : original;
    if (field instanceof z.ZodArray && typeof value === "string") return [key, value.split(",").map(v => v.trim()).filter(Boolean)];
    if (field instanceof z.ZodObject && value) return [key, formData(field, value as Values)];
    return [key, value];
  }));
}

export function fileContents(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1]));
    reader.addEventListener("error", () => reject(new Error("The document could not be read.")));
    reader.readAsDataURL(file);
  });
}
