// Keep production application imports lazy: hosted QA must never initialize them.
if (process.env.RENDER === "true" || Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA")) {
  await import("./hostedQaReadiness.js");
} else {
  await import("./index.js");
}

export {};
