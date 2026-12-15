import type { Status } from "./featureRegistry";

export const labels:Record<Status,string> = {
  Enabled:"On",Disabled:"Off",Blocked:"Needs attention",Unknown:"Needs a check",
  "Partially available":"Partly available","Restart required":"Restart needed"
};

const names: Record<string,[string,string]> = {
  "Hosted QA workers and uploads":["Background tasks and uploads","Run scheduled tasks and accept files on the test site."],
  "Hosted agreement writes":["Save agreements","Keep changes to agreements on the test site."],
  "Business onboarding":["Business sign-up","Let businesses start an application."],
  "Hosted onboarding writes":["Save applications","Keep information entered on the test site."],
  "Hybrid prerequisite declaration":["Delivery setup review","Confirm the team has reviewed both delivery options."],
  "Local development OTP":["Practice sign-in","Try a sign-in code on a developer’s computer."],
  "Android app promotion":["Android download link","Invite Android visitors to get the app from Google Play."],
  "Application drafts":["Save for later","Let applicants return to an unfinished form."],
  "Partner applications":["Partner applications","Let new food partners apply online."],
  "Rider applications":["Rider applications","Let new riders apply online."],
  "Business finance writes":["Save finance changes","Allow approved staff to update business finance records."],
  "Invoice issuance":["Create invoices","Let approved staff issue invoices."],
  "Scheduled GST checks":["Automatic GST checks","Check for updates to GST information on a schedule."],
  "Search analytics flag":["Search reports","Review what people searched for when they agreed to share it."],
  "Admin hybrid delivery flag":["Manage delivery options","Let approved staff manage delivery arrangements."],
  "Hybrid queue drain":["Finish pending deliveries","Let existing delivery tasks finish."],
  "Rider agreement enrollment":["Rider agreements","Let riders join delivery agreements."],
  "Checkout GST flag":["GST at checkout","Use the approved GST rules at checkout."],
  "Global delivery pricing flag":["Delivery prices","Use the shared delivery price settings."],
  "Ordinary delivery V2 flag":["Updated delivery fees","Use the newer fee rules for standard deliveries."],
  "Hybrid runtime flag":["Choose a delivery option","Use the available delivery options for new orders."],
  "Chef order alarms":["Kitchen order sounds","Play an alert for kitchen orders."],
  "Rider order alarms":["Rider order sounds","Play an alert for delivery requests."],
  "WhatsApp notifications":["WhatsApp messages","Send updates through WhatsApp."],
  "Customer OTP":["Customer sign-in codes","Send a one-time code to a customer."],
  "Partner OTP":["Partner sign-in codes","Send a one-time code to a food partner."],
  "Rider OTP":["Rider sign-in codes","Send a one-time code to a rider."],
  "Cashfree sandbox":["Cashfree test payments","Try the payment process with test details."],
  "QA manual payment simulation":["Practice payments","Check the payment steps without moving money."],
  "Hosted QA image uploads":["Photo uploads","Let people add photos on the test site."],
  "Web push configuration":["Browser alerts","Send alerts to people who allow them in their browser."],
  "Customer push":["Customer app alerts","Send updates to customers’ phones."],
  "Chef push":["Kitchen app alerts","Send updates to food partners’ phones."],
  "Delivery push":["Rider app alerts","Send updates to riders’ phones."],
  "Onboarding email":["Application emails","Send email updates about new applications."]
};
export function wording(name:string):[string,string] {
  return names[name] ?? [name,"Review the details before making changes."];
}
const needs:Record<string,string>={
  ROTIHAI_QA_FEATURES_ENABLED:"Test site setup",
  ROTIHAI_QA_ONBOARDING_WRITES_ENABLED:"Permission to save test applications",
  ROTIHAI_BUSINESS_ONBOARDING_ENABLED:"Business sign-up",
  ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED:"Save for later",
  ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED:"Partner sign-up",
  ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED:"Rider sign-up",
  ROTIHAI_QA_TEST_PHONES:"Approved test phone numbers",
  ROTIHAI_QA_TEST_EMAILS:"Approved test email addresses",
  ROTIHAI_ONBOARDING_EVIDENCE_KEY:"Protection for uploaded documents",
  JWT_SECRET:"Sign-in protection",
  TWO_FACTOR_API_KEY:"Text message service",
  VITE_ANDROID_PLAY_STORE_URL:"Google Play link",
};
export function need(key:string):string {
  if (needs[key]) return needs[key];
  if (key.startsWith("VITE_")) return "Website · "+need(key.slice(5));
  if (key.includes("TEMPLATE")) return "Approved message wording";
  if (key.includes("OTP")) return "Sign-in code delivery";
  if (key.includes("CLOUDINARY")) return "Photo storage";
  if (key.includes("CASHFREE")) return "Cashfree test account";
  if (key.includes("WHATSAPP") || key.includes("EVOLUTION")) return "WhatsApp account";
  if (key.includes("EMAIL") || key.includes("RESEND")) return "Email delivery";
  if (key.includes("PUSH") || key.includes("EXPO") || key.includes("VAPID")) return "Alert delivery";
  return "Setup by the support team";
}
