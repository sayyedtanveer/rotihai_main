import type { RequestHandler } from "express";

export function adminLoginLimit(now = Date.now): RequestHandler {
  const windowMs = 60_000;
  let resetAt = 0;
  let total = 0;
  const attempts = new Map<string, number>();

  return (req, res, next) => {
    const time = now();
    if (time >= resetAt) {
      resetAt = time + windowMs;
      total = 0;
      attempts.clear();
    }
    const raw: unknown = req.body?.username;
    const key = typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 128) : "";
    const count = attempts.get(key) ?? 0;
    if (total >= 120 || count >= 8) {
      res.set("Retry-After", String(Math.ceil((resetAt - time) / 1000)));
      res.status(429).json({ message: "Too many login attempts. Try again shortly." });
      return;
    }
    total++;
    attempts.set(key, count + 1);
    next();
  };
}
