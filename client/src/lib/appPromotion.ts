export const appPromotionDismissalKey = "rotihai:android-app-promotion:v1";
const dismissalDuration = 7 * 24 * 60 * 60 * 1000;

export function publicPlayListing(enabled: string | undefined, value: string | undefined) {
  if (enabled !== "true" || !value) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "https://play.google.com" || url.username || url.password ||
        url.pathname !== "/store/apps/details" || url.searchParams.getAll("id").length !== 1) return null;
    const id = url.searchParams.get("id") ?? "";
    if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(id)) return null;
    return url.origin + url.pathname + "?id=" + encodeURIComponent(id);
  } catch {
    return null;
  }
}

export function supportsAppPromotion(userAgent: string, platform: string | undefined, standalone: boolean, appReferrer: string) {
  return !standalone && !appReferrer.startsWith("android-app://") &&
    (platform ? platform === "Android" : /\bAndroid\b/i.test(userAgent)) &&
    !/\b(?:iPhone|iPad|iPod)\b/i.test(userAgent);
}

export function isAppPromotionDismissed(value: string | null, now: number) {
  const until = Number(value);
  return Number.isFinite(until) && until > now && until <= now + dismissalDuration;
}

export function appPromotionDismissedUntil(now: number) {
  return String(now + dismissalDuration);
}
