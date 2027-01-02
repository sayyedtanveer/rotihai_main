import { hostedRestricted } from "./hostedQaPolicy";
import { startGstOfficialSourceChecks } from "./businessGstOfficialSources";
import { startChefPushWorker } from "./chefPush";
import { startCravingAnalyticsMaintenance } from "./cravingAnalytics";
import { startDeliveryClaimPushWorkers } from "./deliveryClaimPush";
import { startHybridDeliveryWorker } from "./hybridDeliveryRoutes";
import { startMobilePushWorker } from "./mobilePush";
import { startOnboardingEmailDelivery } from "./onboardingNotifications";
import { flushPreparationOutbox } from "./services/preparationOutbox";
import { flushInstantOrderEvents } from "./services/instantOrderEvents";
import { storage } from "./storage";

let started = false;

export function startApplicationWorkers(env = process.env) {
  if (started || hostedRestricted(env) || env.ROTIHAI_LOCAL_QA_MODE) return;
  started = true;
  startGstOfficialSourceChecks();
  startChefPushWorker();
  startCravingAnalyticsMaintenance();
  startDeliveryClaimPushWorkers();
  startHybridDeliveryWorker();
  startMobilePushWorker();
  startOnboardingEmailDelivery();
  setInterval(() => void flushPreparationOutbox(), 15_000).unref();
  if (env.ROTIHAI_QA_INSTANT_ORDER_RELEASE === "true")
    setInterval(() => void flushInstantOrderEvents(), 5_000).unref();
  setInterval(async () => {
    const now = new Date();
    if (now.getHours() !== 2 || now.getMinutes() !== 0) return;
    try {
      const count = await storage.expireOldPendingReferrals();
      console.log("[SCHEDULER] Expired pending referrals:", count);
    } catch {
      console.error("[SCHEDULER] Referral expiration cleanup failed");
    }
  }, 60_000).unref();
}
