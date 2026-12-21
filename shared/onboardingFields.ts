import { z } from "zod";

const text = z.string().trim().min(1).max(160);
const list = z.array(text).max(30);
const attest = z.object({ confirmed: z.literal(true), reference: text }).strict();
const address = z.object({
  building: text, street: text, area: text, city: text, pincode: z.string().regex(/^\d{6}$/, "Enter a six-digit PIN code."),
}).strict();
export const preorderPreference = z.object({
  lunchEnabled: z.boolean().optional(), dinnerEnabled: z.boolean().optional(),
  lunchMinNoticeHours: z.number().int().min(0).max(168).optional(),
  dinnerMinNoticeHours: z.number().int().min(0).max(168).optional(),
  nextDayPreorderOpensAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
}).strict();

export const ifscCode = z.string().trim().toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter an 11-character IFSC with 0 as the fifth character.");

export const stepData: Record<string, z.ZodTypeAny> = {
  legal_identity: z.object({ legalName: text, authorizedName: text.optional(), constitution: text.optional() }).strict(),
  verified_mobile: z.object({ mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number.") }).strict(),
  bank_beneficiary: z.object({
    beneficiary: text, account: z.string().regex(/^\d{6,24}$/, "Enter 6 to 24 digits from your bank account number."), ifsc: ifscCode,
  }).strict(),
  business_profile: z.object({
    description: z.string().trim().max(600).optional(), publicName: text, email: z.string().email().max(160), language: z.enum(["en","hi","mr"]),
    cuisines: list, signatureDishes: list, foodClassification: z.enum(["veg","non_veg","mixed"]),
  }).strict(),
  tax_profile: z.object({
    pan: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional(),
    stateCode: z.string().regex(/^[0-9]{2}$/).optional(),
    registrationType: z.enum(["regular","composition","other"]).optional(),
    registeredFrom: z.string().date().optional(), registrationUntil: z.string().date().optional(),
    gstRegistered: z.boolean(), gstin: z.string().regex(/^[0-9A-Z]{15}$/).optional(),
   }).strict().superRefine((v,ctx)=>{
    if(!v.gstRegistered&&(v.registrationType||v.registeredFrom||v.registrationUntil))
      ctx.addIssue({code:"custom",path:["gstRegistered"],message:"Clear registration details when unregistered."});
    if(v.gstin&&v.stateCode&&!v.gstin.startsWith(v.stateCode))
      ctx.addIssue({code:"custom",path:["stateCode"],message:"Check the state code against the registration."});
    if(v.registrationUntil&&(!v.registeredFrom||v.registeredFrom>=v.registrationUntil))
      ctx.addIssue({code:"custom",path:["registrationUntil"],message:"End date must follow registration."});
    if(v.gstRegistered!==Boolean(v.gstin))
      ctx.addIssue({code:"custom",path:["gstin"],message:"Enter your GSTIN if registered, or clear it if you are not registered."});
  }),
  confirmed_kitchen: z.object({
    businessAddress: address, kitchenAddress: address, latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180), confirmed: z.literal(true),
    country: z.literal("IN").optional(), pickupInstructions: text.optional(),
    locationSource: z.enum(["gps", "map_pin", "exact_address"]).optional(),
    accuracyMeters: z.number().finite().positive().max(10000).optional(),
  }).strict(),
  fssai_standing: z.object({
    kind: z.enum(["registration","state_licence","central_licence","deemed_registration"]),
    number: z.string().regex(/^\d{14}$/, "Enter the 14-digit FSSAI number.").optional(), expiryDate: z.string().date().optional(), officialReference: text, declaredStanding: text,
  }).strict().refine(value => value.kind === "deemed_registration" || Boolean(value.number), { path: ["number"], message: "Enter the licence or registration number." }),
  menu_readiness: z.object({
    hours: text, preparationMinutes: z.number().int().min(1).max(1440), dailyCapacity: z.number().int().positive().max(100000),
    allergens: z.string().trim().max(600), packagingReady: z.literal(true), preorder: preorderPreference.optional(),
  }).strict(),
  delivery_configuration: z.object({
    foodPayoutBasis: text, settlementCycle: text, commissionPolicy: text.optional(),
    cancellationAndRefundTerms: text, hybridPolicyReference: text.optional(),
  }).strict(),
  permissions_review: attest,
  food_safety: attest,
  age_eligibility: z.object({ dateOfBirth: z.string().date() }).strict(),
  service_area: z.object({ pincodes: z.array(z.string().regex(/^\d{6}$/, "Enter a six-digit PIN code.")).min(1).max(25) }).strict(),
  emergency_contact: z.object({ residentialAddress: text.optional(), name: text, mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number.") }).strict(),
  rider_safety: z.object({
    hygiene: z.literal(true), foodHandling: z.literal(true), tamperProtection: z.literal(true),
    pickupAndProof: z.literal(true), roadSafety: z.literal(true), privacy: z.literal(true), incidentReporting: z.literal(true),
  }).strict(),
  equipment_readiness: attest,
  tax_and_benefits_review: attest,
  driving_licence: attest,
  vehicle_registration: attest,
  vehicle_insurance: attest,
  pollution_certificate_review: attest,
};

export const protectedProof = new Set([
  "legal_identity", "verified_mobile", "bank_beneficiary", "fssai_standing", "permissions_review",
  "age_eligibility", "driving_licence", "vehicle_registration", "vehicle_insurance", "pollution_certificate_review",
]);

// Historical evidence must remain readable. Only new Partner writes use these rules.
const partnerIdentity = z.object({
  legalName: text,
  constitution: z.string({ required_error: "Enter the legal structure shown on your documents." }).trim().min(1).max(100),
  authorizedName: z.string({ required_error: "Enter the owner's or authorized signatory's full name." }).trim().min(1).max(160),
}).strict();

const partnerTax = stepData.tax_profile.superRefine((data, ctx) => {
  function issue(field: string, message: string) {
    ctx.addIssue({ code: "custom", path: [field], message });
  }
  if (!/^(0[1-9]|[12][0-9]|3[0-8]|97)$/.test(data.stateCode ?? ""))
    issue("stateCode", "Enter the two-digit business state or UT code, for example 27 for Maharashtra.");
  if (!data.gstRegistered) return;
  if (!data.registrationType) issue("registrationType", "Choose the registration type on the GST certificate.");
  if (!data.registeredFrom) issue("registeredFrom", "Enter the effective date on the GST certificate.");
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(data.gstin ?? ""))
    issue("gstin", "Enter the 15-character GSTIN shown on the certificate.");
  if (data.pan && data.gstin && data.pan !== data.gstin.slice(2, 12))
    issue("pan", "Check that PAN matches the GSTIN.");
});

export function intakeRules(key: string, partner: boolean): z.ZodTypeAny {
  if (partner && key === "legal_identity") return partnerIdentity;
  if (partner && key === "tax_profile") return partnerTax;
  return stepData[key];
}

export function needsGstProof(key: string, values: unknown) {
  return key === "tax_profile" && (values as {gstRegistered?: boolean} | null)?.gstRegistered === true;
}
