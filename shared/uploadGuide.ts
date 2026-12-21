import { protectedProof } from "./onboardingFields";

const documents: Record<string, [string, string]> = {
  legal_identity: ["Owner identity proof", "A government photo ID showing the owner’s legal name, such as a driving licence."],
  verified_mobile: ["Mobile number proof", "A mobile bill showing your name and number. You still need to verify your number."],
  bank_beneficiary: ["Bank account proof", "A cancelled cheque or passbook page showing the account holder, account number and IFSC."],
  business_profile: ["Business registration proof", "An Udyam certificate or shop registration showing your business name."],
  tax_profile: ["Tax registration proof", "PAN and, if registered, your GST certificate. Combine multiple pages in one PDF."],
  confirmed_kitchen: ["Kitchen address proof", "A utility bill or rental agreement showing the pickup address."],
  menu_readiness: ["Kitchen photo or menu", "A clear photo of the preparation area or a menu with prices."],
  fssai_standing: ["FSSAI proof", "Your FSSAI registration certificate, licence or official proof of deemed registration."],
  delivery_configuration: ["Delivery terms", "A copy of the agreed delivery and payout terms."],
  permissions_review: ["Kitchen permission proof", "A local trade licence or applicable permission letter for this kitchen."],
  food_safety: ["Food safety record", "A hygiene checklist or food safety training certificate."],
  age_eligibility: ["Date of birth proof", "A birth certificate or government ID showing your full date of birth."],
  service_area: ["Delivery area details", "A list of the PIN codes you can cover."],
  emergency_contact: ["Emergency contact details", "A contact card with the person’s name and phone number."],
  rider_safety: ["Safety training proof", "A road safety or food handling training certificate."],
  equipment_readiness: ["Delivery equipment proof", "A clear photo of your insulated delivery bag."],
  tax_and_benefits_review: ["Tax or benefits document", "A PAN card or applicable benefits registration certificate."],
  driving_licence: ["Driving licence", "Your current licence showing the vehicle class and validity dates."],
  vehicle_registration: ["Vehicle registration certificate (RC)", "The RC card or digital RC showing the registration number."],
  vehicle_insurance: ["Vehicle insurance certificate", "The policy page showing the vehicle number and cover dates."],
  pollution_certificate_review: ["Pollution certificate (PUC)", "A current PUC certificate showing the vehicle number and expiry date."],
};

export function uploadGuide(section: string, rider: boolean) {
  const [name, example] = rider && section === "legal_identity"
    ? ["Rider identity proof", "A government photo ID showing your legal name, such as a driving licence."]
    : documents[section] ?? [section.replaceAll("_", " "), "A clear copy showing the details entered above."];
  return { name, example, required: protectedProof.has(section) };
}
