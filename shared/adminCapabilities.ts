type ModuleDefinition = {
  id: string;
  name: string;
  screens: string[];
  routes: string[];
  writes?: string[];
  risk?: "sensitive";
};

const modules: ModuleDefinition[] = [
  { id:"dashboard", name:"Dashboard", screens:["dashboard"], routes:["dashboard"] },
  { id:"reports", name:"Reports", screens:["reports","chef-performance"], routes:["reports","chef-performance"] },
  { id:"orders", name:"Orders and dispatch", screens:["orders"], routes:["orders","delivery-logs","delivery-actions","available-chefs","unavailability-actions"], writes:["manage"] },
  { id:"payments", name:"Payments and checkouts", screens:["payments","pending-checkouts"], routes:["payment-reviews","payment-evidence","pending-checkouts"], writes:["manage"], risk:"sensitive" },
  { id:"subscriptions", name:"Subscriptions", screens:["subscriptions"], routes:["subscriptions","subscription-plans","custom-subscription-requests"], writes:["manage"] },
  { id:"catalog", name:"Catalog and inventory", screens:["products","categories","inventory"], routes:["products","categories"], writes:["create","edit","delete"] },
  { id:"partners", name:"Partner records", screens:["partners","chefs"], routes:["partners","chefs"], writes:["create","edit","delete"], risk:"sensitive" },
  { id:"riders", name:"Rider workforce", screens:[], routes:["delivery-personnel"], writes:["create","edit"], risk:"sensitive" },
  { id:"customers", name:"Customer records", screens:["users"], routes:["users"], writes:["edit","delete"], risk:"sensitive" },
  { id:"delivery", name:"Delivery configuration", screens:["delivery-settings","delivery-areas","delivery-time-slots"], routes:["delivery-settings","delivery-areas","delivery-slots","default-coordinates"], writes:["create","edit","delete"], risk:"sensitive" },
  { id:"notifications", name:"Notifications", screens:["notifications"], routes:["notifications"] },
  { id:"settings", name:"Platform configuration", screens:["settings","payment-settings","wallet-settings","cart-settings","roti-settings","notification-settings"], routes:["settings","payment-settings","wallet-settings","cart-settings","roti-settings","notification-settings","sms-settings","platform-fee-config","/api/admin-settings"], writes:["create","edit","delete"], risk:"sensitive" },
  { id:"marketing", name:"Offers, referrals and banners", screens:["offers","offers-demo","referrals","coupons","promotional-banners"], routes:["offers","referrals","referral-rewards","referral-stats","coupons","coupon-stats","promotional-banners"], writes:["create","edit","delete"] },
  { id:"wallet", name:"Wallet activity", screens:["wallet-logs"], routes:["wallet-transactions","wallet-stats"], risk:"sensitive" },
  { id:"analytics", name:"Visitor and search analytics", screens:["visitor-analytics","craving-analytics"], routes:["craving-analytics","analytics"] },
  { id:"onboarding", name:"Partner and Rider onboarding", screens:["onboarding-drafts"], routes:["business-operations"], writes:["create","review","invite","scan","read_evidence","approve","retention","moderate"], risk:"sensitive" },
  { id:"agreements", name:"Onboarding agreements", screens:[], routes:["business-operations/agreements","business-operations/onboarding/agreements"], writes:["prepare","approve","publish"], risk:"sensitive" },
  { id:"finance", name:"Invoices, GST and settlements", screens:["business-finance"], routes:["business-finance","payouts","delivery-partner-payouts"], writes:["prepare","apply_policy","approve","execute"], risk:"sensitive" },
  { id:"access", name:"Admin access management", screens:["settings/access-management"], routes:["access","admins"], writes:["manage","audit"], risk:"sensitive" },
];

const actions: Record<string, [string, string]> = {
  view:["View","Open records and read their details."],
  create:["Create","Add records."],
  edit:["Edit","Change existing records."],
  delete:["Delete","Remove records where supported."],
  manage:["Manage","Perform operational changes."],
  audit:["Inspect audit history","Read recorded access changes, reasons and role assignments."],
  publish:["Publish","Publish an approved version for applicants to accept."],
  review:["Review","Record onboarding reviews and correction decisions."],
  invite:["Invite","Issue onboarding invitations."],
  scan:["Scan evidence","Inspect quarantined files and record scanner decisions."],
  read_evidence:["Read evidence","Read protected onboarding submissions and cleared documents."],
  approve:["Approve","Record decisions subject to independent approval and evidence checks."],
  retention:["Apply retention","Apply the configured retention policy to eligible records."],
  moderate:["Moderate menu","Review proposed Partner menu items."],
  apply_policy:["Apply approved food GST","Submit verified kitchens for independent review using an approved food policy. Cannot author or approve rules."],
  prepare:["Prepare","Prepare Finance documents, rules or reconciliation records."],
  execute:["Issue or reconcile","Post eligible Finance records using the existing evidence controls."],
};

export const adminCapabilities = modules.flatMap(module => ["view", ...(module.writes ?? [])].map(action => ({
  key: module.id + "." + action,
  module: module.name,
  action,
  name: actions[action][0],
  description: module.id === "agreements" && action === "prepare" ? "Draft, preview and submit onboarding terms for independent review." :
    module.id === "onboarding" && action === "approve" ? "Approve eligible applications and perform permitted activation. Independent approval and evidence rules still apply." :
    actions[action][1],
  risk: module.risk ?? "standard",
  dependencies: [
    ...(action === "view" || action === "audit" ? [] : [module.id + ".view"]),
    ...(module.id === "payments" ? ["orders.view"] : []),
  ],
  endpoints: module.routes.map(route => route.startsWith("/") ? route : "/api/admin/" + route),
  screens: module.screens.map(screen => "/admin/" + screen),
  assignable: (module.id !== "access" || action === "audit") && action !== "retention",
})));

const capabilities = new Map(adminCapabilities.map(capability => [capability.key, capability]));
const existing = (key: string) => capabilities.has(key) ? key : undefined;
export const capabilityByKey = (key: string) => capabilities.get(key);
export const screenCapability = (path: string) => adminCapabilities.find(capability => capability.action === "view" && capability.screens.includes(path))?.key;

export const operationCapability = {
  invite:"onboarding.invite", scan:"onboarding.scan", read_evidence:"onboarding.read_evidence",
  review:"onboarding.review", approve:"onboarding.approve", retention:"onboarding.retention",
} as const;
export type OperationPermission = keyof typeof operationCapability;

export function routeCapability(method: string, path: string) {
  const read = method === "GET" || method === "HEAD";
  if (path === "/api/admin/reports/visitors" && read) return "analytics.view";
  if (path === "/api/admin/access/audit" && read) return "access.audit";
  if (path === "/api/admin/auth/reset-password" || path === "/api/admin/auth/test-login") return "access.manage";
  if (path.startsWith("/api/admin/business-operations/")) {
    if (path.endsWith("/status") || path.includes("/notifications")) return "onboarding.view";
    if (/^\/api\/admin\/business-operations\/(?:onboarding\/)?agreements(?:\/|$)/.test(path)) {
      if (read) return "agreements.view";
      if (path.endsWith("/approve") || path.endsWith("/return-for-revision")) return "agreements.approve";
      if (path.endsWith("/publish") || path.endsWith("/cancel") || path.endsWith("/agreements")) return "agreements.publish";
      if (path.includes("/drafts")) return "agreements.prepare";
      return undefined;
    }
    if (path.includes("/menu")) return read ? "onboarding.view" : "onboarding.moderate";
    if (path.includes("/assisted/")) return "onboarding.create";
    if (path.includes("/steps/") || (read && path.includes("/evidence/"))) return "onboarding.view";
    if (read) return "onboarding.view";
    if (path.endsWith("/onboarding")) return "onboarding.create";
    if (path.includes("/invite")) return "onboarding.invite";
    if (path.includes("/retention")) return "onboarding.retention";
    if (path.includes("/evidence")) return "onboarding.view";
    if (path.endsWith("/activation")) return "onboarding.approve";
    if (path.endsWith("/review") || path.endsWith("/actions")) return "onboarding.review";
    return undefined;
  }
  if (path.startsWith("/api/admin/business-finance/") || path.startsWith("/api/admin/payouts") ||
      path.startsWith("/api/admin/delivery-partner-payouts")) {
    if (path.replace(/\/$/,"").endsWith("/tax-applications") && !read) return "finance.apply_policy";
    if (path.endsWith("/checkout-preview")) return "finance.view";
    if (read) return "finance.view";
    if (path.endsWith("/actions")) return "finance.view";
    if (/\/(?:approve|review)(?:\/|$)/.test(path)) return "finance.approve";
    if (/\/(?:issue|mark-paid(?:-bulk)?|reconcile(?:-paid)?)(?:\/|$)/.test(path)) return "finance.execute";
    return "finance.prepare";
  }
  if (path === "/api/payments/gateway/orders/:orderId/refunds") return "finance.execute";
  if (path === "/api/payments/verification-logs/:orderId") return "payments.view";
  if (path === "/api/upload") return "catalog.edit";
  if (path.startsWith("/api/admin/orders/") && /\/(?:payment|settlement|reconciliation)$/.test(path))
    return read ? "finance.view" : "finance.execute";
  if (path.startsWith("/api/admin/subscriptions/") && /(?:payment|reconciliation)/.test(path))
    return read ? "finance.view" : "finance.execute";
  if (path.startsWith("/api/admin/chefs/") && path.includes("/hybrid-delivery")) return read ? "delivery.view" : "delivery.edit";

  const module = modules.find(entry => entry.routes.some(route => {
    const prefix = route.startsWith("/") ? route : "/api/admin/" + route;
    return path === prefix || path.startsWith(prefix + "/");
  }));
  if (!module) return undefined;
  if (read) return module.id + ".view";
  if (module.writes?.includes("manage")) return module.id + ".manage";
  if (path === "/api/admin-settings" && method === "POST") return "settings.edit";
  const action = method === "DELETE" ? "delete" : method === "POST" &&
    module.routes.some(route => path === "/api/admin/" + route) ? "create" : "edit";
  return existing(module.id + "." + action);
}

const read = (...modules: string[]) => grants(...modules.map(module => module + ".view"));
const grants = (...keys: string[]) => [...new Set(keys.flatMap(key => [key, ...(capabilityByKey(key)?.dependencies ?? [])]))];

export const predefinedRoles = [
  { id:"super-admin", name:"Super Admin", description:"Full functional platform access and access management.", permissions:[] },
  {
    id:"admin", name:"Admin", description:"Daily platform administration, including Partner and Rider onboarding.",
    permissions:grants(
      ...read("dashboard","reports","payments","partners","customers","riders","delivery","notifications","onboarding","agreements","analytics"),
      "orders.manage","subscriptions.manage","catalog.create","catalog.edit","marketing.edit",
      "onboarding.create","onboarding.review","onboarding.invite","onboarding.read_evidence","onboarding.approve","onboarding.moderate",
      "agreements.prepare","agreements.approve","agreements.publish",
    ),
  },
  { id:"operations-manager", name:"Operations Manager", description:"Oversee onboarding, orders and delivery operations.", permissions:grants(...read("dashboard","reports","partners","riders","delivery","onboarding"),"orders.manage","subscriptions.manage","onboarding.review") },
  { id:"partner-manager", name:"Partner Manager", description:"Manage Partner records and prepare onboarding applications.", permissions:grants("partners.create","partners.edit","onboarding.create","onboarding.invite","onboarding.moderate") },
  { id:"rider-manager", name:"Rider Manager", description:"Manage Rider records and prepare onboarding applications.", permissions:grants("riders.create","riders.edit","onboarding.create","onboarding.invite") },
  { id:"compliance-officer", name:"Compliance Officer", description:"Review compliance submissions and supporting evidence.", permissions:grants("onboarding.review","onboarding.read_evidence","agreements.view") },
  { id:"finance-manager", name:"Finance Manager", description:"Review Finance records and prepare eligible documents and settlements.", permissions:grants("finance.prepare","payments.view","reports.view") },
  { id:"support-executive", name:"Customer Support Executive", description:"Assist customers with orders and subscriptions.", permissions:read("orders","subscriptions","customers") },
  { id:"order-delivery-executive", name:"Order & Delivery Executive", description:"Manage live orders, dispatch and delivery exceptions.", permissions:grants("orders.manage","riders.view","partners.view") },
  { id:"catalog-manager", name:"Catalog & Content Manager", description:"Maintain products, categories and proposed Partner menus.", permissions:grants("catalog.create","catalog.edit","onboarding.moderate") },
  { id:"marketing-manager", name:"Marketing Manager", description:"Manage offers, referrals and promotional banners.", permissions:grants("marketing.create","marketing.edit","analytics.view") },
  { id:"auditor", name:"Auditor", description:"Read operational reports and authorized Finance records.", permissions:grants(...read("dashboard","reports","finance"),"access.audit") },
];

