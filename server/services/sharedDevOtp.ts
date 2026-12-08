import type { Request } from "express";

export function isOperationsFixtureDatabase() {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return ["postgres:", "postgresql:"].includes(url.protocol) &&
      url.hostname === "127.0.0.1" && url.username === "rotihai_ops_fixture" &&
      url.pathname === "/rotihai_ops_combined" && !url.search && !url.hash;
  } catch { return false; }
}

export function sharedDevOtpEnabled() {
  return process.env.ROTIHAI_DEV_STATIC_OTP_ENABLED === "true" &&
    ["development", "test"].includes(process.env.NODE_ENV ?? "") && isOperationsFixtureDatabase();
}

export function directLoopbackOtpRequest(req: Request) {
  const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  return loopback.includes(req.ip ?? "") && loopback.includes(req.socket?.remoteAddress ?? "") &&
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(req.headers?.host ?? "") &&
    !req.headers?.forwarded && !req.headers?.["x-forwarded-for"] && !req.headers?.["x-forwarded-host"];
}
