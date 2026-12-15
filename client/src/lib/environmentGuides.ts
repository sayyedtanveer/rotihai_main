export type Guide = { purpose: string; impact: string; qa: string; prod: string };
const guides: Record<string, Guide> = {};
function add(key: string, purpose: string, impact: string, qa: string, prod: string) {
  guides[key] = { purpose, impact, qa, prod };
}

const pilot = "false · local or hosted QA only";
const off = "Unset";
const liveOff = "Unset · live execution disabled in this release";

add("ROTIHAI_HOSTED_QA", "Identifies the isolated Render QA service.", "Hosted QA refuses startup without the marker.", "true", off);
add("ROTIHAI_QA_SUPABASE_REF", "Identifies the approved Supabase QA project.", "The QA database check rejects startup.", "Approved QA project reference", off);
add("ROTIHAI_PRODUCTION_SUPABASE_REFS", "Blocks production projects from QA.", "QA startup fails if missing or overlapping.", "Comma-separated live project references", off);
add("ROTIHAI_QA_FRONTEND_ORIGINS", "Allows the QA web application to call the API.", "Missing origins prevent startup. Other websites are denied.", "Comma-separated HTTPS QA origins", off);
add("ROTIHAI_QA_DB_CA_PEM", "Adds the QA database trust certificate.", "Default certificate trust is used.", "Approved CA PEM only if needed", off);
add("ROTIHAI_QA_AGREEMENT_WRITES_ENABLED", "Allows verified hosted agreement changes.", "Hosted agreement writes remain disabled.", "true for agreement tests", off);
add("ROTIHAI_QA_ONBOARDING_WRITES_ENABLED", "Allows verified hosted admin onboarding changes.", "Hosted onboarding writes remain disabled even if draft flags are on.", "true for authorized admin onboarding tests", off);
add("ROTIHAI_QA_FEATURES_ENABLED","Enables verified hosted QA workflows, workers and test providers.","Hosted providers and pilot workflows remain restricted.","true",off);
add("ROTIHAI_QA_TEST_PHONES","Limits hosted SMS and WhatsApp delivery to QA contacts.","OTP and WhatsApp sends are blocked.","Comma-separated ten-digit tester numbers",off);
add("ROTIHAI_QA_TEST_EMAILS","Limits hosted email delivery to QA inboxes.","Recovery and notification emails cannot be delivered.","Comma-separated QA inboxes",off);
add("ROTIHAI_QA_GPAY_SIMULATOR_ENABLED","Enables the admin payment simulator for manual QA orders.","No simulated GPay receipts.","true only in manual mode, false with Cashfree",off);
add("NODE_ENV", "Selects server mode and limits pilot features.", "Hosted QA requires production mode plus verified QA flags.", "production on Render QA", "production");
add("DATABASE_URL", "Connects the API to PostgreSQL.", "Database initialization and data-backed requests fail.", "Dedicated QA database URL", "Live database URL");
add("ALLOW_PROD_DB_IN_DEV", "Overrides the development database guard.", "The guard stays in place. Hosted QA requires this key to be absent.", off, off);
add("PORT", "Selects the API listening port.", "Defaults to 5000. The isolated QA launcher requires 5002.", "5002 for local acceptance, otherwise host port", "Render-provided port");
add("ENABLE_VITE", "Runs the Vite development server alongside the API.", "Use built assets or a separate frontend. Even the string false suppresses Render self-pings.", "false on Render QA", off);
add("RENDER_EXTERNAL_URL", "Supplies the host for periodic health requests.", "No Render self-ping. The API can still serve requests.", "Render-provided URL if hosted", "Render-provided URL");
add("JWT_SECRET", "Signs authentication tokens and supports device registration.", "Login and device checks can fail. Self-onboarding requires at least 32 characters.", "Unique random QA secret, 32+ characters", "Separate stable random secret, 32+ characters");
add("SESSION_SECRET", "Signs session cookies.", "The session middleware uses a development fallback, unsafe for live sessions.", "Unique random QA secret", "Separate stable random secret");
add("ROTIHAI_LOCAL_QA_MODE", "Selects the isolated local database and launcher profile.", "Normal startup loads environment files and skips local QA checks.", "Launcher only · preflight or acceptance", off);
add("ROTIHAI_LOCAL_QA_EVIDENCE", "Allows local acceptance decisions with QA evidence.", "Local QA decisions stay blocked.", "true only via the authorized acceptance launcher", off);
add("ROTIHAI_OPS_USB_PILOT", "Allows pilot phone numbers with the local static OTP flow.", "Static OTP accepts only the restricted test number pattern.", "true only for the local USB pilot", off);
add("ROTIHAI_DEV_STATIC_OTP_ENABLED", "Uses a shared local verification code across roles.", "Each role uses its own OTP provider.", "true only for direct local tests", off);
add("ROTIHAI_DEV_STATIC_OTP_CODE", "Supplies the shared local verification code.", "Static verification fails if selected.", "Private six-digit test code for static mode", off);
add("ROTIHAI_DEV_STATIC_OTP_ALLOWLIST", "Restricts which numbers can use the shared code.", "Static OTP requests fail without an eligible number.", "Comma-separated approved local test numbers", off);
add("TWO_FACTOR_API_KEY", "Authenticates SMS verification requests to 2Factor.", "All roles using 2factor lose SMS verification.", "QA provider key for SMS tests", "Live provider key for SMS");
for (const role of ["customer", "partner", "rider"]) {
  const prefix = role === "customer" ? "CUSTOMER" : "ROTIHAI_" + role.toUpperCase();
  add(prefix+"_OTP_PROVIDER", "Selects the "+role+" phone verification service.", "Without a provider or local override, "+role+" OTP requests fail.", "2factor", "2factor if this flow is live");
  add(prefix+"_OTP_MOCK_CODE", "Supplies a fixed code for local "+role+" tests.", "Mock verification fails. Live SMS is unaffected.", "Six-digit private code only for local mock", off);
  add(prefix+"_OTP_MOCK_PHONES", "Limits simulated "+role+" verification to test accounts.", "No phone can request a mock code.", "Comma-separated local test numbers for mock", off);
  add(role === "customer" ? "TWO_FACTOR_OTP_TEMPLATE" : prefix+"_OTP_TEMPLATE", "Selects the approved "+role+" SMS template.", "2Factor cannot send the "+role+" verification message.", "QA template name for SMS", "Approved live template name if used");
  if (role === "customer") continue;
  add(prefix+"_APPLICATION_ORIGIN", "Permits a separate "+role+" application website.", "Same-host requests still work. A separate application origin fails validation.", "Exact QA origin if cross-host", "Unset while self-service is disabled");
  add(prefix+"_SELF_ONBOARDING_ENABLED", "Opens "+role+" self-service on the API.", "New "+role+" applicants cannot use self-service even if the web link appears.", "true with hosted onboarding writes", pilot);
  add("VITE_"+prefix+"_SELF_ONBOARDING_ENABLED", "Exposes "+role+" application entry points in the web build.", "The web app hides "+role+" self-service even with the API enabled.", "true with matching API flags", "false while API is pilot-only");
}

add("ROTIHAI_BUSINESS_ONBOARDING_ENABLED", "Allows application reviews, invitations and self-service.", "Review actions and both self-service flows are blocked.", "true with the verified hosted onboarding pilot", pilot);
add("ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED", "Allows onboarding applications to be created and edited.", "Draft writes, corrections and both self-service flows are blocked.", "true with the verified hosted onboarding pilot", pilot);
add("ROTIHAI_ONBOARDING_EVIDENCE_KEY", "Encrypts private application evidence.", "Self-service and protected evidence access fail. Changing the key can make existing evidence unreadable.", "Stable Base64-encoded 32-byte QA key", "Preserve the original protected key wherever evidence exists");
add("ROTIHAI_ONBOARDING_RETENTION_DAYS", "Sets how long onboarding records are retained.", "Retention actions fail validation.", "Approved test period, 1–36500 days", "Only the approved policy duration");
add("ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE", "Links retention decisions to an approved policy.", "Retention writes fail without a valid reference.", "Test policy ID, 6–100 characters", "Approved policy ID if applicable");
add("ROTIHAI_ONBOARDING_EMAIL_ENABLED", "Starts email delivery of application alerts.", "Reviewers receive no onboarding emails. In-app review remains separate.", "true for isolated email tests", pilot);
for (const [key, purpose, qa] of [
  ["ROTIHAI_ONBOARDING_ADMIN_ORIGIN","Builds links to the review dashboard.","HTTPS QA admin origin"],
  ["ROTIHAI_ONBOARDING_EMAIL_FROM","Identifies the sender of application alerts.","Verified sender email"],
  ["ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS","Limits alerts to authorized reviewers.","Comma-separated test inboxes"],
  ["ROTIHAI_ONBOARDING_EMAIL_START_AT","Sets the earliest alert eligible for email.","ISO timestamp with timezone at test start"],
]) add(key, purpose, "The onboarding email worker skips delivery without this setting.", qa, "Unset for pilot-only email delivery");

add("ROTIHAI_BUSINESS_FINANCE_ENABLED", "Unlocks finance pilot actions.", "Finance writes, pilot tax checks and invoice issuance are unavailable.", "true for finance tests", pilot);
add("ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED", "Allows invoice issuance separately from finance access.", "Issuing new invoices is blocked.", "true with the finance pilot for issuance tests", pilot);
add("ROTIHAI_INVOICE_CHROMIUM", "Selects a Chromium executable for Unicode invoice PDFs.", "The built-in renderer handles supported text only. Other invoices cannot render.", "Reviewed executable path with fonts for Unicode tests", "Reviewed path if Unicode rendering is needed");
add("ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED", "Schedules official GST source checks.", "Scheduled checks stop. This does not set tax rates.", "true with finance for scheduler tests", pilot);
add("ROTIHAI_CHECKOUT_GST_ENABLED", "Selects the pilot tax calculation at checkout.", "The pilot GST calculation is skipped.", "true only in approved finance test scenarios", "false outside QA");
add("ROTIHAI_GLOBAL_DELIVERY_PRICING_ENABLED", "Selects global delivery pricing.", "Global rates are bypassed and existing pricing rules apply.", "true for global rate tests, false for baseline", "Keep the approved pricing configuration");
add("ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED", "Selects version 2 of ordinary delivery fees.", "Version 1 remains active.", "true for V2 tests, false for V1", "Keep the approved fee version");
add("ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED", "Exposes hybrid delivery management in Admin.", "Hybrid admin operations are unavailable. Runtime routing has its own switch.", "true for admin workflow tests", "false unless approved for rollout");
add("ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED", "Records verification of hybrid delivery prerequisites.", "Hybrid validation can reject orders if runtime is on without verification.", "true only after prerequisite checks pass", "false while runtime is pilot-only");
add("ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED", "Routes eligible orders through hybrid delivery policies.", "Orders follow the existing delivery path.", "true only after prerequisites are verified", pilot);
add("ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED", "Allows existing hybrid work to finish in QA.", "Explicit false blocks draining. Unset allows it only with verified prerequisites in development or hosted QA.", "true after verifying QA prerequisites", "false outside QA");
add("ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED", "Opens enrollment in subscription rider agreements.", "New rider agreements cannot be enrolled.", "true for enrollment tests", pilot);

add("ROTIHAI_ORDER_PAYMENT_PROVIDER", "Selects order payment gateway execution.", "Unset or manual skips the gateway. This release rejects cashfree_production.", "cashfree_sandbox with test keys, manual for GPay simulation", "manual or unset in this release");
add("CASHFREE_ENV", "Isolates sandbox and production gateway credentials.", "Cashfree validation fails. Manual payments remain separate.", "sandbox for gateway tests", liveOff);
add("ROTIHAI_PAYMENT_TEST_DATABASE_URL", "Confirms gateway tests use an isolated database.", "Local gateway tests fail the database check. Verified hosted QA uses its approved QA database.", "Unset on Render QA", off);
add("ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL", "Confirms the database for live gateway validation.", "The live profile fails validation. Sandbox requires this to be absent.", off, liveOff);
add("ROTIHAI_MOCK_WEBHOOK_SECRET", "Authenticates simulated payment callbacks.", "Mock gateway tests cannot initialize.", "Test-only random secret, 32+ characters", off);
for (const [suffix, purpose, qa] of [
  ["CLIENT_ID","Identifies the Cashfree merchant account.","Sandbox client ID"],
  ["CLIENT_SECRET","Authenticates Cashfree API requests.","Sandbox client secret"],
  ["RETURN_ORIGIN","Sets the website customers return to after payment.","HTTPS QA origin without a path"],
  ["NOTIFY_URL","Routes gateway callbacks to the server.","Optional HTTPS URL ending in /api/payments/gateway/webhook"],
]) {
  add("CASHFREE_SANDBOX_"+suffix, purpose, suffix === "NOTIFY_URL" ? "No per-order callback URL is sent." : "Cashfree sandbox initialization fails.", qa, off);
  add("CASHFREE_PRODUCTION_"+suffix, purpose, "Live profile validation fails. Keeping this unset allows isolated sandbox testing.", off, liveOff);
}

add("RESEND_API_KEY", "Authenticates outbound email via Resend.", "Admin recovery emails and onboarding email delivery are unavailable.", "Restricted QA key", "Live key for recovery email");
add("GOOGLE_MAPS_API_KEY", "Enables Google address geocoding.", "Google lookup is skipped. Other address lookup paths remain.", "Restricted QA maps key for lookup tests", "Restricted live maps key if used");
add("CRAVING_ANALYTICS_ENABLED", "Controls craving analytics collection.", "New craving events are not collected.", "true for analytics tests", "true only for approved collection");
add("CRAVING_ANALYTICS_RETENTION_DAYS", "Sets the analytics retention window.", "Defaults to 30 days.", "30 unless testing expiry", "Approved duration, 1–365 days");
for (const [suffix, label] of [["CLOUD_NAME","cloud name"],["API_KEY","API key"],["API_SECRET","API secret"]]) {
  add("CLOUDINARY_"+suffix, "Supplies the "+label+" for Cloudinary image storage.", "Authenticated Cloudinary uploads cannot use this account.", "QA Cloudinary "+label, "Live Cloudinary "+label+" if used");
}
for (const [role, prefix, flag] of [["customer","","MOBILE"],["chef","CHEF_","CHEF"],["rider","DELIVERY_","DELIVERY"]]) {
  add(flag+"_PUSH_ENABLED", "Controls "+role+" mobile push dispatch.", "New "+role+" push alerts are not dispatched.", "true with a configured QA app", "true for an approved, configured app");
  add(prefix+"EXPO_ACCESS_TOKEN", "Authenticates Expo requests for the "+role+" app.", "Secure Expo projects reject unauthenticated sends.", "QA token if required by Expo", "Live token if required by Expo");
  if (role === "customer") continue;
  add(prefix+"EXPO_PROJECT_ID", "Identifies the dedicated "+role+" Expo project.", "Missing or reused project IDs block "+role+" push configuration.", "Distinct QA project UUID", "Distinct live project UUID");
  add(prefix+"ORDER_ALARM_V1", "Selects the custom "+role+" order alert sound.", "Push uses the standard alert behavior.", "true for compatible alarm builds", "true only for compatible app versions");
}
add("CUSTOMER_EXPO_PROJECT_ID", "Checks that chef and rider apps use separate Expo projects.", "The server cannot detect reuse of the customer project ID.", "Customer QA project UUID", "Customer live project UUID");
add("CHEF_PUSH_KEY_HEX", "Encrypts chef device tokens.", "Chef push registration and dispatch cannot use protected tokens.", "Stable random 64-digit hex key", "Separate stable 64-digit hex key");
add("VAPID_EMAIL", "Identifies the browser push operator.", "Uses the built-in admin contact.", "Monitored QA email", "Monitored operator email");
for (const part of ["public","private"]) {
  add("VAPID_"+part.toUpperCase()+"_KEY", part==="public" ? "Identifies the web push application to browsers." : "Signs browser push requests.", "Browser push cannot initialize with an incomplete key pair.", "QA VAPID "+part+" key", "Matching live VAPID "+part+" key");
}
add("SMS_SETTINGS", "Loads legacy SMS settings as JSON.", "No legacy SMS configuration is returned. Role OTP uses separate keys.", "Test JSON only for legacy SMS", "Approved JSON if legacy SMS is used");
add("ADMIN_WHATSAPP_PHONE", "Supplies a fallback admin alert destination.", "The support phone is tried if an admin contact is unavailable.", "Test destination only", "Authorized admin phone");
add("SUPPORT_PHONE", "Supplies the last fallback for WhatsApp admin alerts.", "Alerts may lack a destination if all admin contacts are absent.", "Test support number", "Monitored support number");
add("WHATSAPP_PROVIDER", "Selects the Evolution branch for order alerts.", "The default WhatsApp path is used.", "evolution for Evolution tests, otherwise unset", "evolution for Evolution, otherwise unset");
for (const [key,label] of [["API_TOKEN","access token"],["API_URL","API base URL"],["PHONE_NUMBER_ID","sender phone ID"]]) {
  add("WHATSAPP_"+key, "Provides the WhatsApp Cloud "+label+".", "Cloud text and template sends are skipped.", "Test "+label, "Live "+label+" for Cloud messaging");
}
for (const [key,label] of [["API_KEY","API key"],["BASE_URL","base URL"],["INSTANCE","instance name"]]) {
  add("EVOLUTION_GO_"+key, "Provides the Evolution Go "+label+".", "Evolution messaging cannot initialize.", "Test "+label+" if selected", "Live "+label+" if selected");
}
add("WHATSAPP_TEMPLATE_LANGUAGE", "Selects the locale of approved WhatsApp templates.", "Defaults to en_US. A mismatched locale can prevent delivery.", "Match test template locale", "Match approved live locale");
for (const type of ["order","payment"]) {
  add("WHATSAPP_TEMPLATE_"+type.toUpperCase()+"_ADMIN", "Chooses the admin "+type+" alert template.", "Text fallback may fail outside the active messaging window.", "Approved test "+type+" template name", "Approved live "+type+" template name");
}

add("VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED", "Exposes business application routes and portal links.", "Some onboarding routes and links are hidden even if the server is ready.", "true for application tests", "false while onboarding is pilot-only");
add("VITE_ROTIHAI_LOCAL_TEST_MODE", "Labels local USB pilot application screens.", "The test-mode notice is hidden. This flag does not enable server OTP.", "true only for local USB pilot builds", off);
add("VITE_LOCAL_CUSTOMER_OTP_PROXY", "Routes local OTP calls through the development proxy.", "Local verification uses normal API routing.", "1 only for local proxy tests", off);
add("VITE_API_URL", "Directs web API and image requests to a separate host.", "Calls use local or same-origin defaults. A split deployment may lose API access.", "QA API origin for split hosting", "Live HTTPS API origin if separate");
add("VITE_WS_URL", "Overrides the live update connection address.", "The web client derives a default socket address.", "QA socket URL if separate", "Live wss URL if separate");
add("VITE_ANDROID_APP_PROMOTION_ENABLED", "Shows the Android app promotion on eligible devices.", "The Play Store promotion is hidden.", "true with a valid listing for promotion tests", "true only after publication");
add("VITE_ANDROID_PLAY_STORE_URL", "Sets the destination of the Android promotion.", "An absent or invalid URL hides the promotion.", "Valid QA Play Store listing for tests", "Published Play Store listing");
for (const [key,label] of [["VITE_UPI_ID","UPI ID"],["VITE_MERCHANT_PHONE","merchant phone"]]) {
  add(key, "Supplies the default "+label+" for payment settings and the web app.", "A built-in merchant value may appear. Verify saved Admin settings separately.", "Explicit test "+label+" on server and web", "Verified live "+label+" on server and web");
}

export function environmentGuide(key: string): Guide {
  const guide = guides[key];
  if (key === "VITE_API_URL") return {...guide, qa:"HTTPS Render QA API origin in the Vercel build"};
  if (key === "ENABLE_VITE") return {...guide, impact:"Hosted QA requires the literal value false. Unset fails startup."};
  return guides[key] ?? {
    purpose: "This server key is newer than the web guide.",
    impact: "Verify its behavior before changing it.",
    qa: "Pending review", prod: "Pending review",
  };
}
