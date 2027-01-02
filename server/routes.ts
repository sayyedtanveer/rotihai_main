import { publicChefView } from "./publicChefView";
import { riderHasPickupAtChef, riderPickupView } from "./riderPickup";
import { authorizeDeliveryToken } from "./deliveryAuth";
import { registerCustomerOtpRoutes } from "./customerOtpRoutes";
import { normalizeCustomerPhone } from "./services/customerOtp";
import { products } from "@shared/schema";
import { desc } from "drizzle-orm";
import { requireAdminOrManager } from "./adminAuth";
import * as offerService from "./services/offerService";
import { productOffers, offerUsages } from "@shared/schema";
import { publicCatalogMetadata } from './catalogMetadata';
import {addressProfile,addressUpdate,validCoordinates,orderAddressUpdate} from '../shared/addressLocation';
import {geocodeAddress} from './services/addressGeocoding';
import {registerBillingQuoteRoute,prepareBilling,insertBilledOrder,billingFailure,BillingError,estimateOrdinaryDelivery,ordinaryDeliveryPricing,configuredDeliveryPincodes,checkOrdinaryDeliveryCoverage} from './billing';
import {registerCheckoutRecoveryRoute} from './checkoutRecovery';
import {registerMobilePushRoutes} from './mobilePush';
import {registerCravingAnalytics} from './cravingAnalytics';
import type { Express, Request } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { getCacheGeneration, getCache, setCache, invalidateCache, invalidateCachePrefix } from "./cache";
import { insertOrderSchema, userLoginSchema, insertUserSchema, insertCustomSubscriptionRequestSchema } from "@shared/schema";
import { registerAdminRoutes } from "./adminRoutes";
import { registerPartnerRoutes } from "./partnerRoutes";
import { registerDeliveryRoutes } from "./deliveryRoutes";
import { getHybridDelivery, hybridManaged } from "./hybridDeliveryEngine";
import { registerHybridDeliveryRoutes, respondHybridDeliveryError, runHybridOrderAction } from "./hybridDeliveryRoutes";
import gpayVerificationRoutes, {paymentStatus as readPaymentStatus} from "./routes/gpay-verification";
import orderGatewayRoutes from "./routes/orderGatewayRoutes";
import { publicGatewayMode } from "./services/gatewayProvider";
import { setupWebSocket, broadcastNewOrder, broadcastOrderUpdate, broadcastSubscriptionDelivery, broadcastNewSubscriptionToAdmin, broadcastSubscriptionAssignmentToPartner, broadcastWalletUpdate, broadcastOrderCancelledToDelivery, broadcastPreparedOrderToAvailableDelivery, broadcastPaymentInitiated } from "./websocket";
import { hashPassword, verifyPassword, requireUser, type AuthenticatedUserRequest } from "./userAuth";
import { verifyToken as verifyUserToken } from "./userAuth";
import { recordInstantPaymentReport } from "./services/instantOrderEnrollment";
import { requireAdmin, authorizeAdminToken } from "./adminAuth";
import { buildRestaurantConfig, calculateRestaurantStatus } from "./utils/restaurantStatus";
import { sendEmail, createPasswordChangeConfirmationEmail, sendOrderConfirmationEmail, sendAdminOrderNotification, type AdminOrderNotificationParams } from "./emailService";
import { sendOrderPlacedAdminNotification, sendPaymentInitiatedAdminNotification } from "./whatsappService";
import { db, subscriptions, orders, walletSettings, referralRewards, newsletterSubscribers, users, deliveryPersonnel, paymentSettings, adminSettings } from "@shared/db";
import { and, eq, sql } from "drizzle-orm";
import { ZodError } from "zod";
import axios from "axios";
import { calculateDistance as distanceBetweenPoints, getRoadAdjustedDistance, ordinaryDeliveryPricingVersion, ROAD_DISTANCE_MULTIPLIER } from "@shared/deliveryUtils";
import { paise } from "@shared/billing";

async function resolveRoadDistanceMultiplier(): Promise<number> {
  let roadDistanceMultiplier = ROAD_DISTANCE_MULTIPLIER;

  try {
    const paymentSettingsData = await db.query.paymentSettings.findFirst();
    if (paymentSettingsData) {
      const enabled = (paymentSettingsData as any).enableRoadDistanceMultiplier;
      const dbMultiplier = (paymentSettingsData as any).roadDistanceMultiplier;

      if (enabled === false) {
        roadDistanceMultiplier = 1.0;
      } else if (dbMultiplier) {
        roadDistanceMultiplier = parseFloat(dbMultiplier as any);
      }

      console.log(`[DISTANCE-MULTIPLIER] Resolved multiplier: ${roadDistanceMultiplier}x, enabled: ${enabled}`);
    }
  } catch (err) {
    console.warn(`[DISTANCE-MULTIPLIER] Could not resolve admin multiplier, using default: ${roadDistanceMultiplier}x`, err);
  }

  return roadDistanceMultiplier;
}

// ✅ Constants - Avoid hardcoding enum values
const DEFAULT_DELIVERY_TIME = "09:00";
const WEEKDAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const PAYMENT_INITIATED_ADMIN_NOTIFY_TTL_MS = 5 * 60 * 1000;
const paymentInitiatedAdminNotifications = new Map<string, number>();

function shouldSendPaymentInitiatedAdminNotification(id: string): boolean {
  const now = Date.now();
  const previousSentAt = paymentInitiatedAdminNotifications.get(id);

  if (previousSentAt && now - previousSentAt < PAYMENT_INITIATED_ADMIN_NOTIFY_TTL_MS) {
    return false;
  }

  paymentInitiatedAdminNotifications.set(id, now);

  for (const [key, sentAt] of Array.from(paymentInitiatedAdminNotifications.entries())) {
    if (now - sentAt > PAYMENT_INITIATED_ADMIN_NOTIFY_TTL_MS) {
      paymentInitiatedAdminNotifications.delete(key);
    }
  }

  return true;
}

async function getPrimaryAdminPhoneNumber(): Promise<string | null> {
  try {
    console.log("🔍 [ADMIN-PHONE] Fetching admin phone number from database...");
    const admins = await storage.getAllAdmins();
    console.log(`📊 [ADMIN-PHONE] Found ${admins.length} admin(s) in database`);
    
    // Log all admins for debugging
    admins.forEach((admin, idx) => {
      const hasPhone = admin.phone && admin.phone.trim().length > 0;
      console.log(`   [${idx + 1}] ${admin.username} (${admin.role}): phone=${hasPhone ? "✅ " + admin.phone : "❌ MISSING"}`);
    });

    const hasPhone = (admin: { phone?: string | null }) =>
      typeof admin.phone === "string" && admin.phone.trim().length > 0;
    
    const superAdminWithPhone = admins.find((admin) => admin.role === "super_admin" && hasPhone(admin));
    const anyAdminWithPhone = admins.find(hasPhone);
    const primaryAdmin = superAdminWithPhone || anyAdminWithPhone;

    if (primaryAdmin) {
      const phone = primaryAdmin.phone?.trim() || null;
      console.log(`✅ [ADMIN-PHONE] Selected admin: ${primaryAdmin.username} (${primaryAdmin.role})`);
      console.log(`📞 [ADMIN-PHONE] Admin phone: ${phone}`);
      return phone;
    } else {
        console.warn(`⚠️ [ADMIN-PHONE] NO ADMIN WITH PHONE FOUND! Trying fallback to ADMIN_WHATSAPP_PHONE env var.`);
        const envFallback = process.env.ADMIN_WHATSAPP_PHONE || process.env.SUPPORT_PHONE || null;
        if (envFallback && String(envFallback).trim().length > 0) {
          console.log(`✅ [ADMIN-PHONE] Using fallback admin phone from env: ${envFallback}`);
          return String(envFallback).trim();
        }
        console.warn(`   Required: At least one admin must have a phone number`);
        console.warn(`   To fix: UPDATE admin_users SET phone = '91XXXXXXXXXX' WHERE role = 'super_admin'`);
        return null;
    }
  } catch (error) {
    console.error("❌ [ADMIN-PHONE] Failed to load admin phone from admin_users table:", error);
    return null;
  }
}

// 🛡️ RATE LIMITING: Simple in-memory rate limiter for referral code validation
interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
const REFERRAL_RATE_LIMIT = {
  windowMs: 60 * 1000,  // 1 minute window
  maxRequests: 10,      // Maximum 10 requests per minute per IP
};

// Helper function to check rate limit
function checkRateLimitReferralValidation(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitStore.get(ip);

  if (!entry || now > entry.resetAt) {
    // Create new entry
    rateLimitStore.set(ip, {
      count: 1,
      resetAt: now + REFERRAL_RATE_LIMIT.windowMs,
    });
    return true; // Allow request
  }

  // Increment counter
  if (entry.count < REFERRAL_RATE_LIMIT.maxRequests) {
    entry.count++;
    return true; // Allow request
  }

  return false; // Rate limit exceeded
}

// ⚡ Performance optimization: Disable email sending for subscriptions (can be enabled via env)
const SEND_SUBSCRIPTION_EMAILS = true; // ✅ ENABLED: Sending order confirmation emails via Resend
// Subscription status constants
const SUBSCRIPTION_STATUS = {
  PENDING: "pending",
  ACTIVE: "active",
  PAUSED: "paused",
  CANCELLED: "cancelled",
  EXPIRED: "expired",
} as const;

// Delivery log status constants
const DELIVERY_LOG_STATUS = {
  SCHEDULED: "scheduled",
  PREPARING: "preparing",
  OUT_FOR_DELIVERY: "out_for_delivery",
  DELIVERED: "delivered",
  MISSED: "missed",
  SKIPPED: "skipped",
} as const;

// ✅ Helper: Check if date is a scheduled delivery day based on plan frequency
function isDeliveryDay(date: Date, frequency: string, deliveryDays: string[]): boolean {
  if (!deliveryDays || deliveryDays.length === 0) return false;

  // ✅ NEW: Detect format intelligently - handle BOTH day-of-month AND weekday names
  const hasWeekdayNames = isWeekdayNameFormat(deliveryDays);

  if (hasWeekdayNames) {
    // Format: ["monday", "tuesday", ...] - works for any frequency
    const dayName = date.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
    return deliveryDays.includes(dayName);
  } else {
    // Format: ["1", "15"] - day of month (for monthly or other numeric formats)
    const dayOfMonth = date.getDate().toString();
    return deliveryDays.includes(dayOfMonth);
  }
}

// ✅ Helper: Determine actual delivery days format
function isWeekdayNameFormat(deliveryDays: string[]): boolean {
  return deliveryDays.some(day => WEEKDAY_NAMES.includes(day.toLowerCase()));
}

// ✅ Helper: Calculate NEXT ACTUAL DELIVERY DATE based on plan's frequency and delivery days
function getNextActualDeliveryDate(fromDate: Date, frequency: string, deliveryDays: string[]): Date {
  if (!deliveryDays || deliveryDays.length === 0) {
    // Always return tomorrow, not today
    const tomorrow = new Date(fromDate);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow;
  }

  const checkDate = new Date(fromDate);
  checkDate.setDate(checkDate.getDate() + 1);  // ✅ START FROM TOMORROW, NOT TODAY
  checkDate.setHours(0, 0, 0, 0);

  const maxIterations = frequency === "monthly" ? 32 : 7;
  let iterations = 0;

  while (iterations < maxIterations) {
    // ✅ Use isDeliveryDay which now handles BOTH format types (weekday names AND day-of-month)
    if (isDeliveryDay(checkDate, frequency, deliveryDays)) {
      return new Date(checkDate);
    }

    // Move to next day
    checkDate.setDate(checkDate.getDate() + 1);
    iterations++;
  }

  // Fallback: return tomorrow if no valid day found
  const tomorrow = new Date(fromDate);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return tomorrow;
}

// ✅ Helper: Calculate actual total deliveries for a subscription
function calculateTotalDeliveries(frequency: string, deliveryDays: string[], durationDays: number, startDate?: Date): number {
  if (!deliveryDays || deliveryDays.length === 0) {
    return durationDays; // Fallback: one per day
  }

  if (frequency === "daily") {
    // For daily plans, count actual day occurrences within the duration
    if (!startDate) {
      // If no start date provided, estimate based on weekdays in deliveryDays
      const allWeekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      const hasWeekdayNames = isWeekdayNameFormat(deliveryDays);
      if (hasWeekdayNames && deliveryDays.length === 7) {
        // All 7 days included - daily delivery every day
        return durationDays;
      } else if (hasWeekdayNames) {
        // Specific weekdays only (e.g., Mon-Fri)
        return Math.floor(durationDays / 7) * deliveryDays.length;
      } else {
        // Day-of-month format for daily (unusual but support it)
        return durationDays;
      }
    }
    // Count actual occurrences with start date
    let count = 0;
    const currentDate = new Date(startDate);
    currentDate.setHours(0, 0, 0, 0);

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + durationDays - 1);  // -1 to get exact duration
    endDate.setHours(23, 59, 59, 999);

    const hasWeekdayNames = isWeekdayNameFormat(deliveryDays);
    while (currentDate <= endDate) {
      let shouldCount = false;
      if (hasWeekdayNames) {
        const dayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
        shouldCount = deliveryDays.some(d => d.toLowerCase() === dayName);
      } else {
        shouldCount = isDeliveryDay(currentDate, "daily", deliveryDays);
      }
      if (shouldCount) count++;
      currentDate.setDate(currentDate.getDate() + 1);
    }
    return count;
  }

  if (frequency === "weekly") {
    // For weekly plans, count actual occurrences within the duration
    if (!startDate) {
      return Math.floor(durationDays / 7) * deliveryDays.length;
    }
    // Count actual weekday occurrences
    let count = 0;
    const currentDate = new Date(startDate);
    currentDate.setHours(0, 0, 0, 0);

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + durationDays - 1);  // -1 to get exact duration
    endDate.setHours(23, 59, 59, 999);

    const hasWeekdayNames = isWeekdayNameFormat(deliveryDays);
    while (currentDate <= endDate) {
      let shouldCount = false;
      if (hasWeekdayNames) {
        const dayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
        shouldCount = deliveryDays.some(d => d.toLowerCase() === dayName);
      } else {
        shouldCount = isDeliveryDay(currentDate, "weekly", deliveryDays);
      }
      if (shouldCount) count++;
      currentDate.setDate(currentDate.getDate() + 1);
    }
    return count;
  }

  if (frequency === "monthly") {
    // Check if deliveryDays contains weekday names (misconfigured monthly plan)
    const hasWeekdayNames = isWeekdayNameFormat(deliveryDays);

    if (hasWeekdayNames && startDate) {
      // Count actual weekday occurrences within the duration
      let count = 0;
      const currentDate = new Date(startDate);
      currentDate.setHours(0, 0, 0, 0);

      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + durationDays - 1);  // -1 to get exact duration
      endDate.setHours(23, 59, 59, 999);

      while (currentDate <= endDate) {
        const dayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
        if (deliveryDays.some(d => d.toLowerCase() === dayName)) {
          count++;
        }
        currentDate.setDate(currentDate.getDate() + 1);
      }
      return count;
    } else {
      // Standard monthly plan with day numbers (["1", "15"])
      const monthsInDuration = Math.ceil(durationDays / 30);
      return deliveryDays.length * monthsInDuration;
    }
  }

  return Math.ceil(durationDays / 30);
}

// ✅ Helper: Generate delivery logs for monthly subscriptions upfront
export async function generateSubscriptionDeliveryLogs(
  subscription: any,
  plan: any,
  startDate: Date,
  endDate: Date,
  deliveryTime: string
): Promise<void> {
  try {
    // Generate logs for ALL plan frequencies (weekly, daily, monthly)
    // Skip only if no delivery days configured
    const deliveryDays = plan.deliveryDays as string[];
    if (!deliveryDays || deliveryDays.length === 0) {
      console.log(`⚠️  No delivery days configured for plan ${plan.id}, skipping log generation`);
      return;
    }

    // Generate all delivery dates between startDate and endDate
    const currentDate = new Date(startDate);
    currentDate.setHours(0, 0, 0, 0);

    const normalizedEndDate = new Date(endDate);
    normalizedEndDate.setHours(23, 59, 59, 999);

    let logsCreated = 0;

    // Check if deliveryDays contains weekday names
    const hasWeekdayNames = isWeekdayNameFormat(deliveryDays);

    while (currentDate <= normalizedEndDate) {
      let shouldCreateLog = false;

      if (hasWeekdayNames) {
        // For weekday-named plans (e.g., ["Monday", "Wednesday", "Friday"])
        const dayName = currentDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
        shouldCreateLog = deliveryDays.some(d => d.toLowerCase() === dayName);
      } else {
        // For day-of-month plans (e.g., ["1", "15"] for monthly)
        shouldCreateLog = isDeliveryDay(currentDate, plan.frequency, deliveryDays);
      }

      if (shouldCreateLog) {
        // Check if log already exists for this date
        const existingLog = await storage.getDeliveryLogBySubscriptionAndDate(subscription.id, currentDate);

        if (!existingLog) {
          await storage.createSubscriptionDeliveryLog({
            subscriptionId: subscription.id,
            date: new Date(currentDate), // Create new Date to avoid reference issues
            time: deliveryTime || DEFAULT_DELIVERY_TIME,
            status: DELIVERY_LOG_STATUS.SCHEDULED,
            deliveryPersonId: null,
            notes: null,
          });
          logsCreated++;
        }
      }

      // Move to next day
      currentDate.setDate(currentDate.getDate() + 1);
    }

    if (logsCreated > 0) {
      console.log(`📋 Generated ${logsCreated} delivery log(s) for ${plan.frequency} subscription ${subscription.id}`);
    }
  } catch (error) {
    console.error("Error generating subscription delivery logs:", error);
  }
}

export async function registerRoutes(app: Express): Promise<Server> {
  registerCravingAnalytics(app);
  registerMobilePushRoutes(app);
  registerAdminRoutes(app);
  registerPartnerRoutes(app);
  registerDeliveryRoutes(app);
  registerHybridDeliveryRoutes(app);

  // ✅ Register Google Pay verification routes
  app.use("/api/payments", gpayVerificationRoutes);
  app.use("/api/payments/gateway", orderGatewayRoutes);

  // Helper: compute cutoff hours before a slot based on its start time.
  // We don't currently store per-slot cutoff in the DB, so infer a reasonable default:
  // - Morning Roti slots (08:00 to 11:00) require ordering the previous day by 11 PM
  //   This means: 8 AM slot = 9 hours before, 9 AM = 10 hours, 10 AM = 11 hours, 11 AM = 12 hours
  // - Very early morning slots (before 08:00) require ordering previous day ~10 hours before
  // - Other slots default to 4 hours cutoff
  // Determine cutoff hours for a slot. Prefer per-slot config `cutoffHoursBefore` when available,
  // otherwise fall back to a reasonable default based on startTime.
  const getCutoffHoursBefore = (slotOrStartTime: any) => {
    try {
      // If slot object passed and has explicit cutoff configured, use it
      const slot = typeof slotOrStartTime === 'object' ? slotOrStartTime : null;
      if (slot && typeof slot.cutoffHoursBefore === 'number' && isFinite(slot.cutoffHoursBefore)) {
        return Math.max(0, Math.trunc(slot.cutoffHoursBefore));
      }

      const startTime = typeof slotOrStartTime === 'string' ? slotOrStartTime : slot?.startTime || '00:00';
      const parts = (startTime || "00:00").split(":");
      const hour = parseInt(parts[0], 10);
      if (!isFinite(hour)) return 4;

      // Morning Roti slots (8 AM to 11 AM inclusive) require booking by 11 PM previous day
      // Formula: cutoffHours = hour + 13 (e.g., 8 AM slot needs 21 hours before = 11 PM previous day)
      if (hour >= 8 && hour < 11) {
        return hour + 13;
      }

      // Very early morning slots (before 8 AM) require 10 hours advance booking
      if (hour < 8) {
        return 10;
      }

      // Evening/afternoon slots (noon onwards): use 1 hour cutoff
      // This means if it's 2 PM and user selects 2 PM, it will be next day
      // User must select 3 PM or later for same-day delivery
      if (hour >= 12) {
        return 1;
      }

      // Mid-morning slots (11 AM - noon): 4 hours cutoff
      return 4;
    } catch (e) {
      return 4;
    }
  };

  const computeSlotCutoffInfo = (slot: any, forceNextDay: boolean = false) => {
    const now = new Date();
    console.log(`[CUTOFF] Starting computation - now: ${now.toISOString()}, slot.startTime: ${slot?.startTime}, forceNextDay: ${forceNextDay}`);

    const currentHour = now.getHours();
    const [hStr, mStr] = (slot?.startTime || "00:00").split(":");
    const h = parseInt(hStr || "0", 10) || 0;
    const m = parseInt(mStr || "0", 10) || 0;

    console.log(`[CUTOFF] Parsed time - h: ${h}, m: ${m}, currentHour: ${currentHour}`);

    // Check if this is a morning slot (8 AM to 11 AM)
    const isMorningSlot = h >= 8 && h < 11;
    console.log(`[CUTOFF] Is morning slot: ${isMorningSlot}`);

    // Build a Date for today's occurrence of the slot
    const todaySlot = new Date(now);
    todaySlot.setHours(h, m, 0, 0);
    console.log(`[CUTOFF] Today slot time: ${todaySlot.toISOString()}`);

    // Check if this time slot has already passed today (current time > slot time)
    const slotHasPassed = now > todaySlot;
    console.log(`[CUTOFF] Slot has passed today: ${slotHasPassed}`);

    // Get cutoff hours
    const cutoffHours = getCutoffHoursBefore(slot);
    console.log(`[CUTOFF] Cutoff hours before: ${cutoffHours}`);

    // For today's delivery, calculate cutoff time
    const cutoffMs = cutoffHours * 60 * 60 * 1000;
    const todayCutoffTime = new Date(todaySlot.getTime() - cutoffMs);
    console.log(`[CUTOFF] Today cutoff time: ${todayCutoffTime.toISOString()}`);

    // Determine if we can still order for today's slot
    let deliveryDate: Date;
    let isPastCutoff: boolean;
    let cutoffDate: Date;

    // ✅ FIX: For new subscriptions (forceNextDay=true), ALWAYS schedule from tomorrow onwards
    // For existing order updates, can allow today if before cutoff
    if ((forceNextDay === true) || slotHasPassed || now > todayCutoffTime) {
      console.log(`[CUTOFF] ${forceNextDay ? 'New subscription - forcing next day' : 'Past cutoff'} - scheduling for tomorrow`);
      // Schedule for tomorrow
      deliveryDate = new Date(todaySlot);
      deliveryDate.setDate(deliveryDate.getDate() + 1);
      isPastCutoff = true;

      console.log(`[CUTOFF] Tomorrow delivery date: ${deliveryDate.toISOString()}`);

      // Calculate tomorrow's cutoff
      const tomorrowSlot = new Date(deliveryDate);
      cutoffDate = new Date(tomorrowSlot.getTime() - cutoffMs);
      console.log(`[CUTOFF] Tomorrow cutoff: ${cutoffDate.toISOString()}`);
    } else {
      console.log(`[CUTOFF] Can deliver today`);
      // Can still deliver today
      deliveryDate = todaySlot;
      isPastCutoff = false;
      cutoffDate = todayCutoffTime;
      console.log(`[CUTOFF] Today delivery date: ${deliveryDate.toISOString()}`);
    }

    const result = {
      cutoffHoursBefore: cutoffHours,
      cutoffHours: cutoffHours,
      cutoffDate,
      isPastCutoff,
      nextAvailableDate: deliveryDate,
      isMorningSlot,
      slotHasPassed,
      inMorningRestriction: currentHour >= 8 && currentHour < 11,
    };

    console.log(`[CUTOFF] Final result - nextAvailableDate: ${deliveryDate.toISOString()}, year: ${deliveryDate.getFullYear()}`);
    return result;
  };

  // Helper function to get area coordinates from database (dynamic, not hardcoded)
  // Used by both /api/geocode and /api/validate-pincode endpoints
  const getAreaCoordinatesMap = async (): Promise<Record<string, { lat: number; lon: number; name: string }>> => {
    try {
      const areas = await storage.getAllDeliveryAreas();
      const coordinatesMap: Record<string, { lat: number; lon: number; name: string }> = {};

      areas.forEach(area => {
        const areaLower = area.name.toLowerCase();
        const lat = typeof area.latitude === 'number'
          ? area.latitude
          : parseFloat(String(area.latitude || 19.0728));
        const lon = typeof area.longitude === 'number'
          ? area.longitude
          : parseFloat(String(area.longitude || 72.8826));

        coordinatesMap[areaLower] = {
          lat,
          lon,
          name: area.name
        };
      });

      return coordinatesMap;
    } catch (err) {
      console.error('[COORDINATES] Error fetching area coordinates from database:', err);
      // Fallback used only when DB is unreachable — covers major Mumbai zones so
      // geocoded pincodes still resolve to a sensible area during outages.
      return {
        // Central Mumbai
        "kurla": { lat: 19.0686, lon: 72.8817, name: "Kurla" },
        "kurla west": { lat: 19.0728, lon: 72.8826, name: "Kurla West" },
        "kurla east": { lat: 19.0644, lon: 72.8877, name: "Kurla East" },
        "dadar": { lat: 19.0176, lon: 72.8388, name: "Dadar" },
        "sion": { lat: 19.0413, lon: 72.8657, name: "Sion" },
        "chunabhatti": { lat: 19.0505, lon: 72.8681, name: "Chunabhatti" },
        "chembur": { lat: 19.0522, lon: 72.9005, name: "Chembur" },
        "ghatkopar": { lat: 19.0866, lon: 72.9090, name: "Ghatkopar" },
        "vikhroli": { lat: 19.1009, lon: 72.9265, name: "Vikhroli" },
        "kanjurmarg": { lat: 19.1048, lon: 72.9416, name: "Kanjurmarg" },
        "bhandup": { lat: 19.1442, lon: 72.9347, name: "Bhandup" },
        "mulund": { lat: 19.1726, lon: 72.9566, name: "Mulund" },
        // Western suburbs
        "bandra": { lat: 19.0596, lon: 72.8295, name: "Bandra" },
        "andheri": { lat: 19.1136, lon: 72.8697, name: "Andheri" },
        "andheri west": { lat: 19.1248, lon: 72.8340, name: "Andheri West" },
        "andheri east": { lat: 19.1148, lon: 72.8771, name: "Andheri East" },
        "jogeshwari": { lat: 19.1417, lon: 72.8494, name: "Jogeshwari" },
        "goregaon": { lat: 19.1527, lon: 72.8497, name: "Goregaon" },
        "malad": { lat: 19.1891, lon: 72.8487, name: "Malad" },
        "kandivali": { lat: 19.2167, lon: 72.8521, name: "Kandivali" },
        "borivali": { lat: 19.2324, lon: 72.8567, name: "Borivali" },
        "dahisar": { lat: 19.2636, lon: 72.8560, name: "Dahisar" },
        // South Mumbai
        "worli": { lat: 19.0176, lon: 72.8194, name: "Worli" },
        "colaba": { lat: 18.9067, lon: 72.8147, name: "Colaba" },
        "fort": { lat: 18.9338, lon: 72.8354, name: "Fort" },
        "lower parel": { lat: 18.9937, lon: 72.8196, name: "Lower Parel" },
        "parel": { lat: 18.9955, lon: 72.8384, name: "Parel" },
        "mahim": { lat: 19.0380, lon: 72.8438, name: "Mahim" },
        // Eastern suburbs
        "powai": { lat: 19.1197, lon: 72.9056, name: "Powai" },
        "chandivali": { lat: 19.1146, lon: 72.8992, name: "Chandivali" },
        "sakinaka": { lat: 19.1001, lon: 72.8898, name: "Sakinaka" },
      };
    }
  };

  // Coupon verification route (supports optional userId for per-user limit checking)
  app.post("/api/coupons/verify", async (req: any, res) => {
    try {
      const { code, orderAmount } = req.body;

      // Validate coupon code
      if (!code || typeof code !== 'string' || code.trim().length === 0) {
        res.status(400).json({ message: "Coupon code is required" });
        return;
      }

      // Validate order amount
      if (!orderAmount || typeof orderAmount !== 'number' || orderAmount <= 0 || !isFinite(orderAmount)) {
        res.status(400).json({ message: "Valid order amount is required" });
        return;
      }

      const authorization = req.headers.authorization;
      const userId = authorization?.startsWith("Bearer ") ? verifyUserToken(authorization.slice(7))?.userId : undefined;

      const result = await storage.verifyCoupon(code.trim().toUpperCase(), orderAmount, userId);

      if (!result) {
        res.status(404).json({ message: "Invalid coupon code" });
        return;
      }

      res.json(result);
    } catch (error: any) {
      console.error("Coupon verification error:", error);
      res.status(400).json({ message: error.message || "Failed to verify coupon" });
    }
  });

  // Track visitor analytics - only frontend pages (exclude admin, partner, delivery)
  app.post("/api/track-visitor", async (req, res) => {
    try {
      const { userId, sessionId, page, userAgent, referrer } = req.body;
      const trimmedPage = typeof page === "string" && page.trim() ? page.trim() : "/";
      const normalizedSessionId = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : null;

      // Skip tracking for admin, partner, and delivery routes
      if (trimmedPage.startsWith("/admin") || trimmedPage.startsWith("/partner") || trimmedPage.startsWith("/delivery")) {
        res.json({ success: true });
        return;
      }

      // Only track real frontend sessions with a valid sessionId
      if (!normalizedSessionId) {
        res.json({ success: true });
        return;
      }

      const visitorData = {
        userId: userId || null,
        sessionId: normalizedSessionId,
        page: trimmedPage,
        userAgent: userAgent || req.get("user-agent") || "Unknown",
        ipAddress: req.ip || req.connection.remoteAddress || "Unknown",
        referrer: referrer || null,
      };

      await storage.trackVisitor(visitorData);
      res.json({ success: true });
    } catch (error) {
      console.error("Visitor tracking error:", error);
      // Don't fail the request, just log the error
      res.json({ success: true });
    }
  });

  // Get available delivery time slots (public endpoint)
  app.get("/api/delivery-slots", async (req, res) => {
    try {
      const slots = await storage.getActiveDeliveryTimeSlots();
      res.json(slots);
    } catch (error) {
      console.error("Error fetching delivery slots:", error);
      res.status(500).json({ message: "Failed to fetch delivery slots" });
    }
  });

  // Keep legacy URLs available to old clients with a generic upgrade response.
  for (const path of ["check-phone", "login-or-create", "reset-password", "register", "login", "forgot-password"]) {
    app.post(`/api/user/${path}`, (_req, res) => {
      res.status(410).json({ message: "Verify your mobile number to sign in." });
    });
  }

  app.post("/api/user/change-password", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body;

      if (!currentPassword || !newPassword) {
        res.status(400).json({ message: "Current password and new password are required" });
        return;
      }

      if (newPassword.length < 6) {
        res.status(400).json({ message: "New password must be at least 6 characters long" });
        return;
      }

      const userId = req.authenticatedUser!.userId;
      const user = await storage.getUser(userId);

      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      // Verify current password
      const isValid = await verifyPassword(currentPassword, user.passwordHash);
      if (!isValid) {
        res.status(401).json({ message: "Current password is incorrect" });
        return;
      }

      // Update to new password
      const newPasswordHash = await hashPassword(newPassword);
      await storage.updateUser(user.id, { passwordHash: newPasswordHash });

      // Send confirmation email if user has email
      if (user.email) {
        const emailHtml = createPasswordChangeConfirmationEmail(user.name, user.phone);
        await sendEmail({
          to: user.email,
          subject: '✅ Password Changed Successfully - RotiHai',
          html: emailHtml,
        });
      }

      res.json({
        message: "Password changed successfully",
        success: true
      });
    } catch (error) {
      console.error("Change password error:", error);
      res.status(500).json({ message: "Failed to change password" });
    }
  });

  // User phone-based authentication routes
  app.post("/api/user/logout", async (req, res) => {
    try {
      // For JWT, logout simply means the client deletes the token.
      // (Tokens are stateless — there's nothing to invalidate on the server)
      // However, we could later add refresh token blacklisting here if needed.

      console.log("User logout requested");

      res.json({ message: "Logged out successfully" });
    } catch (error: any) {
      console.error("Logout error:", error);
      res.status(500).json({ message: error.message || "Failed to logout" });
    }
  });


  app.post("/api/user/auto-register", (_req, res) => {
    res.status(410).json({ message: "Verify your mobile number to sign in." });
  });

  app.get("/api/user/profile", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const user = await storage.getUser(req.authenticatedUser!.userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      // ✅ FIX: Check if user has DELIVERED their first order (not just placed)
      // Only show bonus AFTER order is delivered, not when pending/confirmed
      const db = (await import("@shared/db")).db;
      const userOrders = await db.query.orders.findMany({
        where: (o, { eq }) => eq(o.userId, user.id),
      });

      // ✅ CRITICAL: Filter for delivered orders only (status must be "delivered")
      const deliveredOrders = userOrders.filter(order => order.status === "delivered");
      const hasCompletedFirstOrder = deliveredOrders.length > 0;

      // Get referral bonus info if user was referred
      let pendingBonus = null;
      const referral = await db.query.referrals.findFirst({
        where: (r, { eq }) => eq(r.referredId, user.id),
      });

      // ✅ CRITICAL FIX: Only show pending bonus if:
      // 1. Referral is pending AND
      // 2. User has DELIVERED their first order (not just placed/confirmed)
      // This prevents early access to bonus before delivery confirmation
      if (referral && referral.status === "pending" && hasCompletedFirstOrder &&
          !deliveredOrders.some(order => order.id === referral.firstOrderId &&
            (order.billingSnapshot as { referralPolicy?: string } | null)?.referralPolicy === "delivered-wallet")) {
        const settings = await storage.getActiveReferralReward();
        pendingBonus = {
          amount: referral.referredBonus,
          minOrderAmount: settings?.minOrderAmount || 0,
          code: referral.referralCode,
          referrerName: (await storage.getUser(referral.referrerId))?.name,
        };
      }

      // ✅ NEW: Check if user recently earned a referral bonus (as a referrer)
      // Show message to referrer when their referred user completes first order
      let earnedReferralBonuses = 0;
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const recentBonusTransactions = await db.query.walletTransactions.findMany({
        where: (wt, { eq, and: andOp, gte }) => andOp(
          eq(wt.userId, user.id),
          eq(wt.type, "referral_bonus"),
          gte(wt.createdAt, twentyFourHoursAgo)
        ),
      });
      if (recentBonusTransactions.length > 0) {
        earnedReferralBonuses = recentBonusTransactions.reduce((sum, tx) => sum + (tx.amount || 0), 0);
      }

      res.json({
        id: user.id,
        name: user.name,
        phone: user.phone,
        phoneVerified: true,
        email: user.email,
        address: user.address,
        ...addressProfile(user),
        referralCode: user.referralCode,
        walletBalance: user.walletBalance || 0,
        pendingBonus,
        hasCompletedFirstOrder,
        earnedReferralBonuses,
        latitude: user.latitude,
        longitude: user.longitude,
      });
    } catch (error) {
      console.error("Error fetching profile:", error);
      res.status(500).json({ message: "Failed to fetch profile" });
    }
  });

  // Update user profile
  app.put("/api/user/profile", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const { name, email } = req.body;
      if (Object.hasOwn(req.body, "phone")) {
        return res.status(400).json({ message: "Contact support to verify a new account mobile number." });
      }

      // Validate email if provided
      if (email && (typeof email !== 'string' || !email.includes('@'))) {
        res.status(400).json({ message: "Valid email is required" });
        return;
      }

      const user = await storage.getUser(userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      const updateData: any = {};
      if (name && typeof name === 'string') updateData.name = name.trim();
      if (email && typeof email === 'string') updateData.email = email.trim();
      
      try { Object.assign(updateData,addressUpdate(req.body,user)); }
      catch(error) {return res.status(400).json({message:(error as Error).message});}

      if (Object.keys(updateData).length === 0) {
        res.status(400).json({ message: "No valid fields to update" });
        return;
      }

      await storage.updateUser(userId, updateData);

      const updatedUser = await storage.getUser(userId);
      res.json({
        id: updatedUser!.id,
        name: updatedUser!.name,
        phone: updatedUser!.phone,
        email: updatedUser!.email,
        address: updatedUser!.address,
        ...addressProfile(updatedUser),
        referralCode: updatedUser!.referralCode,
        walletBalance: updatedUser!.walletBalance || 0,
        latitude: updatedUser!.latitude,
        longitude: updatedUser!.longitude,
      });
    } catch (error) {
      console.error("Error updating profile:", error);
      res.status(500).json({ message: "Failed to update profile" });
    }
  });

  // Get public referral settings
  app.get("/api/referral-settings", async (req, res) => {
    try {
      const settings = await storage.getActiveReferralReward();
      if (!settings) {
        res.json({
          referrerBonus: 0,
          referredBonus: 0,
          minOrderAmount: 0,
          maxBonusUsagePerOrder: 0,
          maxReferralsPerMonth: 0,
          maxEarningsPerMonth: 0,
          expiryDays: 0,
        });
        return;
      }
      res.json({
        referrerBonus: settings.referrerBonus,
        referredBonus: settings.referredBonus,
        minOrderAmount: settings.minOrderAmount,
        maxBonusUsagePerOrder: settings.maxBonusUsagePerOrder,
        maxReferralsPerMonth: settings.maxReferralsPerMonth,
        maxEarningsPerMonth: settings.maxEarningsPerMonth,
        expiryDays: settings.expiryDays,
      });
    } catch (error) {
      console.error("Error fetching referral settings:", error);
      res.status(500).json({ message: "Failed to fetch referral settings" });
    }
  });

  // Generate referral code for user
  app.post("/api/user/generate-referral", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const user = await storage.getUser(userId);

      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      if (user.referralCode) {
        res.json({ referralCode: user.referralCode });
        return;
      }

      const referralCode = await storage.generateReferralCode(userId);
      res.json({ referralCode });
    } catch (error: any) {
      console.error("Error generating referral code:", error);
      res.status(500).json({ message: error.message || "Failed to generate referral code" });
    }
  });

  app.post("/api/referral/validate", async (req: AuthenticatedUserRequest, res) => {
    if (!checkRateLimitReferralValidation(req.ip || "unknown")) {
      return res.status(429).json({ valid: false, message: "Too many validation attempts. Please try again later." });
    }
    const { referralCode, orderAmount } = req.body;
    if (typeof referralCode !== "string" || !referralCode.trim() || referralCode.length > 64) {
      return res.status(400).json({ valid: false, message: "Enter a valid referral code." });
    }
    try {
      const authorization = req.headers.authorization;
      const customer = authorization?.startsWith("Bearer ") ? verifyUserToken(authorization.slice(7)) : null;
      if (authorization && !customer) return res.status(401).json({ valid: false, message: "Sign in again to check your referral eligibility." });
      // Guest preview checks the code. Buyer eligibility is checked transactionally during order creation.
      const reward = customer
        ? await storage.validateCheckoutReferral(referralCode, customer.userId, customer.phoneVerified === true, orderAmount)
        : await storage.getCheckoutReferralReward(referralCode, orderAmount);
      return res.json({
        valid: true, message: "Your wallet reward follows verified payment and delivery. Your friend also needs a qualifying paid delivery.",
        bonus: reward.bonus, minOrderAmount: reward.minOrderAmount, ...(customer ? { referrerName: reward.referrerName } : {}),
      });
    } catch (error) {
      return res.status(400).json({ valid: false, message: (error as Error).message });
    }
  });

  app.post("/api/user/apply-referral", requireUser(), (_req, res) => {
    res.status(410).json({ message: "Enter the referral code during checkout to apply it to your first qualifying order." });
  });

  // Get user's referrals
  app.get("/api/user/referrals", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const referrals = await storage.getReferralsByUser(userId);
      res.json(referrals);
    } catch (error: any) {
      console.error("Error fetching referrals:", error);
      res.status(500).json({ message: error.message || "Failed to fetch referrals" });
    }
  });

  // Get user's referral code
  app.get("/api/user/referral-code", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const referralCode = await storage.getUserReferralCode(userId);

      if (!referralCode) {
        res.status(404).json({ message: "No referral code found. Generate one first." });
        return;
      }

      res.json({ referralCode });
    } catch (error: any) {
      console.error("Error fetching referral code:", error);
      res.status(500).json({ message: error.message || "Failed to fetch referral code" });
    }
  });

  // Check if user is eligible to apply a referral code
  app.get("/api/user/referral-eligibility", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;

      res.json(await storage.checkReferralEligibility(userId, req.authenticatedUser!.phoneVerified === true));
    } catch (error: any) {
      console.error("Error checking referral eligibility:", error);
      res.status(500).json({ message: error.message || "Failed to check eligibility" });
    }
  });

  // Get user's wallet balance
  app.get("/api/user/wallet", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const balance = await storage.getUserWalletBalance(userId);
      res.json({ balance });
    } catch (error: any) {
      console.error("Error fetching wallet balance:", error);
      res.status(500).json({ message: error.message || "Failed to fetch wallet balance" });
    }
  });

  // Get wallet transactions
  app.get("/api/user/wallet/transactions", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const transactions = await storage.getWalletTransactions(userId, limit);
      res.json(transactions);
    } catch (error: any) {
      console.error("Error fetching wallet transactions:", error);
      res.status(500).json({ message: error.message || "Failed to fetch wallet transactions" });
    }
  });

  // Get referral stats
  app.get("/api/user/referral-stats", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const stats = await storage.getReferralStats(userId);
      res.json(stats);
    } catch (error: any) {
      console.error("Error fetching referral stats:", error);
      res.status(500).json({ message: error.message || "Failed to fetch referral stats" });
    }
  });

  // Check if user is eligible to claim referral bonus at checkout
  app.post("/api/user/check-bonus-eligibility", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const { orderTotal } = req.body;

      if (!orderTotal || orderTotal <= 0) {
        return res.status(400).json({ message: "Order total is required and must be greater than 0" });
      }

      res.json({ eligible: false, bonus: 0, reason: "Earned referral rewards are available in your wallet." });
    } catch (error: any) {
      console.error("Error checking bonus eligibility:", error);
      res.status(500).json({ message: error.message || "Failed to check bonus eligibility" });
    }
  });

  // Claim referral bonus at checkout
  app.post("/api/user/claim-bonus-at-checkout", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const { orderId } = req.body;
      if (typeof orderId !== "string" || !orderId.trim()) return res.status(400).json({ message: "Order ID is required" });
      const result = await storage.getSettledReferralBonus(userId, orderId);

      if (result.bonusClaimed) {
        return res.json(result);
      } else {
        return res.status(400).json(result);
      }
    } catch (error: any) {
      console.error("Error claiming bonus:", error);
      res.status(500).json({ message: error.message || "Failed to claim bonus" });
    }
  });


  // Get subscription delivery schedule
  // REMOVED: Duplicate schedule endpoint - using database-driven approach at line 3623 instead

  // PHASE 4: Skip delivery endpoint - user can skip a scheduled delivery
  app.post("/api/subscriptions/:id/skip-delivery", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const subscriptionId = req.params.id;
      const { deliveryDate, reason } = req.body;

      // 1. Validate request
      if (!subscriptionId) return res.status(400).json({ message: "Subscription ID required" });
      if (!deliveryDate) return res.status(400).json({ message: "Delivery date required" });

      // 2. Get subscription
      const subscription = await storage.getSubscription(subscriptionId);
      if (!subscription) return res.status(404).json({ message: "Subscription not found" });
      if (subscription.userId !== userId) return res.status(403).json({ message: "Unauthorized" });

      // 3. Parse and validate date
      const date = new Date(deliveryDate);
      if (isNaN(date.getTime())) return res.status(400).json({ message: "Invalid date format" });
      date.setHours(0, 0, 0, 0);

      console.log(`[SKIP] User ${userId} skipping delivery for ${subscriptionId} on ${date.toDateString()}`);

      // 4. Create or update delivery log
      const skipNote = reason ? `Skipped: ${reason}` : "Skipped";
      const existingLogs = await storage.getSubscriptionDeliveryLogsByDate(date);
      let log = existingLogs.find(l => l.subscriptionId === subscriptionId);

      if (log) {
        log = await storage.updateSubscriptionDeliveryLog(log.id, {
          status: "skipped",
          notes: skipNote,
          updatedAt: new Date(),
        });
      } else {
        log = await storage.createSubscriptionDeliveryLog({
          subscriptionId,
          date,
          time: subscription.nextDeliveryTime || DEFAULT_DELIVERY_TIME,
          status: "skipped",
          notes: skipNote,
          deliveryPersonId: null,
        });
      }

      // 5. Calculate next delivery date (simple: just +1 day)
      let nextDate = new Date(subscription.nextDeliveryDate);
      nextDate.setDate(nextDate.getDate() + 1);

      // 6. Update subscription
      await storage.updateSubscription(subscriptionId, {
        nextDeliveryDate: nextDate,
      });

      // 7. Get and return updated subscription
      const updatedSubscription = await storage.getSubscription(subscriptionId);

      console.log(`[SKIP] Success: ${subscriptionId} next delivery now ${nextDate.toDateString()}`);

      res.json({
        message: "Delivery skipped successfully",
        skippedDelivery: log,
        updatedSubscription,
      });

    } catch (error: any) {
      console.error("[SKIP] Error:", error.message);
      res.status(500).json({
        message: `Failed to skip delivery: ${error.message}`
      });
    }
  });

  // Mark delivery as completed (called by delivery personnel or auto-scheduled)
  app.post("/api/subscriptions/:id/complete-delivery", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (!subscription.isPaid) {
        res.status(400).json({ message: "Subscription not paid" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Plan not found" });
        return;
      }

      const deliveryHistory = (subscription.deliveryHistory as any[]) || [];
      const now = new Date();

      deliveryHistory.push({
        deliveredAt: now,
        items: plan.items,
        deliveryDate: subscription.nextDeliveryDate,
        deliveryTime: subscription.nextDeliveryTime
      });

      const remainingDeliveries = subscription.remainingDeliveries - 1;
      const deliveryDays = plan.deliveryDays as string[];

      // Calculate next delivery date
      let nextDelivery = new Date(subscription.nextDeliveryDate);
      nextDelivery.setDate(nextDelivery.getDate() + 1);

      // ✅ Dynamic calculation based on plan frequency (weekly/daily vs monthly)
      const maxDateLimit = subscription.endDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
      let attempts = 0;
      const maxAttempts = plan.frequency === "monthly" ? 31 : 7;
      while (nextDelivery <= maxDateLimit && attempts < maxAttempts) {
        const isDeliveryDayCheck = plan.frequency === "monthly"
          ? deliveryDays.includes(nextDelivery.getDate().toString())
          : deliveryDays.includes(nextDelivery.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase());
        if (isDeliveryDayCheck) {
          break;
        }
        nextDelivery.setDate(nextDelivery.getDate() + 1);
        attempts++;
      }

      const updateData: any = {
        remainingDeliveries,
        lastDeliveryDate: now,
        deliveryHistory,
        nextDeliveryDate: nextDelivery
      };

      if (remainingDeliveries <= 0) {
        updateData.status = "completed";
      }

      const updated = await storage.updateSubscription(req.params.id, updateData);
      if (!updated) {
        res.status(500).json({ message: "Failed to update subscription" });
        return;
      }

      // Broadcast subscription delivery update to assigned chef
      if (updated.chefId) {
        broadcastSubscriptionDelivery(updated);
      }

      res.json({ message: "Delivery completed", subscription: updated });
    } catch (error: any) {
      console.error("Error completing delivery:", error);
      res.status(500).json({ message: error.message || "Failed to complete delivery" });
    }
  });

  app.get("/api/user/orders", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      console.log("GET /api/user/orders - User ID:", userId);

      // Get user to find their phone number
      const user = await storage.getUser(userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }


      // Get delivery settings to determine minimum order amount
      const deliverySettings = await storage.getDeliverySettings();
      const minOrderAmount = deliverySettings[0]?.minOrderAmount || 100;

      // Get all orders and filter by user's phone number
      const allOrders = await storage.getAllOrders();
      const userOrders = allOrders.filter(order =>
        order.userId === userId
      ).map(order => ({
        ...order,
        isBelowDeliveryMinimum: (order.billingSnapshot as { delivery?: { pricingVersion?: number } } | null)?.delivery?.pricingVersion !== 2
          && order.subtotal < minOrderAmount
      }));

      console.log("GET /api/user/orders - Found", userOrders.length, "orders");
      res.json(userOrders);
    } catch (error: any) {
      console.error("Error fetching user orders:", error);
      res.status(500).json({ message: error.message || "Failed to fetch orders" });
    }
  });

  // Get all categories
  app.get("/api/categories", async (_req, res) => {
    try {
      const cached = getCache("categories");
      if (cached) {
        return res.json(cached);
      }

      const categories = await storage.getAllCategories();
      setCache("categories", categories, 5 * 60 * 1000); // 5 minutes TTL
      res.json(categories);
    } catch (error) {
      console.error("Error fetching categories:", error);
      res.status(500).json({ message: "Failed to fetch categories" });
    }
  });

  // Get all products
  function customerProduct<T extends { id: string; variants?: { price: number }[] }>(product: T) {
    const { hotelPrice, marginPercent, variants, ...listing } = product as T & { hotelPrice?: unknown; marginPercent?: unknown };
    return { ...listing, ...(variants ? { variants: variants.map(variant => {
      const { hotelPrice, marginPercent, ...publicVariant } = variant as typeof variant & { hotelPrice?: unknown; marginPercent?: unknown };
      return publicVariant;
    }) } : {}) };
  }

  app.get("/api/products", async (req, res) => {
    try {
      const includeUnavailable = req.query.includeUnavailable === "true";
      if (includeUnavailable) res.setHeader("Cache-Control", "no-store");
      const categoryId = req.query.categoryId as string | undefined;
      const key = categoryId ? `products-cat-${categoryId}` : "products";

      const cached = includeUnavailable ? undefined : getCache(key);
      if (cached) {
        return res.json((await offerService.attachCatalogOffers(cached)).map(customerProduct));
      }

      const productReadGeneration = getCacheGeneration();
      let rawProducts = [];
      if (categoryId) {
        rawProducts = await storage.getProductsByCategoryId(categoryId, true);
      } else {
        rawProducts = await storage.getAllProducts(true);
      }

      // 🔍 DEBUG: Log product name patterns to understand naming convention
      const hasVariantsProducts = rawProducts.filter(p => p.hasVariants);
      const nonVariantProducts = rawProducts.filter(p => !p.hasVariants);
      if (hasVariantsProducts.length > 0 || nonVariantProducts.some(p => /\s(half|full|large|medium|small|regular)\s*$/i.test(p.name))) {
        console.log(`[PRODUCTS] Total: ${rawProducts.length}, hasVariants: ${hasVariantsProducts.length}, non-variants: ${nonVariantProducts.length}`);
        hasVariantsProducts.slice(0, 3).forEach(p => console.log(`  ✅ Parent: "${p.name}" (has_variants=true)`));
        nonVariantProducts.filter(p => /\s(half|full|large|medium|small|regular)\s*$/i.test(p.name)).slice(0, 5).forEach(p => console.log(`  ❓ Potential legacy: "${p.name}"`));
      }

      // 🆕 Filter: Hide legacy Half/Full products that are variants of parent products
      // Strategy: If a product name contains size keywords like "(Half)", "(Full)", etc AND
      // there's another product with the same base name but has_variants=true, hide it.
      // This prevents showing "Fried Rice (Half)" and "Fried Rice (Full)" as separate cards
      // when "Fried Rice" exists as a parent with variants.
      
      const sizePatterns = ['\\(half\\)', '\\(full\\)', '\\(large\\)', '\\(medium\\)', '\\(small\\)', '\\(regular\\)', ' half$', ' full$', ' large$', ' medium$', ' small$', ' regular$'];
      
      // Build a map of base product names to parent products for O(1) lookup
      const parentProductsByBaseName = new Map<string, any>();
      for (const p of rawProducts) {
        if (p.hasVariants) {
          const baseNameLower = p.name.toLowerCase().trim();
          parentProductsByBaseName.set(String(p.chefId)+":"+baseNameLower, p);
        }
      }
      
      const filteredProducts = rawProducts.filter((p) => {
        // 1️⃣ AVAILABILITY CHECK: Hide unavailable products from customer menu
        if (!includeUnavailable && !p.isAvailable) {
          console.log(`[FILTERING] Hiding unavailable product "${p.name}"`);
          return false;
        }
        
        // 2️⃣ VARIANT PARENT PRODUCTS: Always keep products with variants (parent products)
        if (p.hasVariants) return true;
        
        // 3️⃣ LEGACY DUPLICATE CHECK: Hide products that have a variant parent with the same base name
        // This filters out legacy products like "Fried Rice (Full)" when "Fried Rice" parent exists
        // But keeps standalone products that don't have a variant parent
        const nameLower = p.name.toLowerCase().trim();
        
        for (const pattern of sizePatterns) {
          const regex = new RegExp(pattern, 'i');
          if (regex.test(nameLower)) {
            // This product name looks like a variant (e.g., "Fried Rice (Full)")
            // Extract base name by removing the size keyword
            let baseNameLower = nameLower;
            for (const pat of sizePatterns) {
              baseNameLower = baseNameLower.replace(new RegExp(pat, 'i'), '').trim();
            }
            
            // Strategy: Look for ANY product with same base name AND has_variants=true
            // This handles two scenarios:
            // 1. Parent is "Fried Rice", legacy is "Fried Rice (Full)" → hide legacy
            // 2. Parent is "Fried Rice (Half)" with has_variants=true, other is "Fried Rice (Full)" → hide Full
            let foundParent = null;
            
            // First try exact match (e.g., "fried rice (full)" → base "fried rice" → "Fried Rice")
            if (parentProductsByBaseName.has(String(p.chefId)+":"+baseNameLower)) {
              foundParent = parentProductsByBaseName.get(String(p.chefId)+":"+baseNameLower);
            } else {
              // If no exact match, look for parent with same base name (fuzzy match)
              // This handles case where parent name itself contains size keywords
              // e.g., parent="Fried Rice (Half)" (has_variants=true), legacy="Fried Rice (Full)" (no variants)
              for (const [parentBase, parentProd] of Array.from(parentProductsByBaseName)) {
                // Check if both products have the same base name
                if (parentProd.chefId !== p.chefId) continue;
                let parentBaseClean = parentProd.name.toLowerCase().trim();
                for (const pat of sizePatterns) {
                  parentBaseClean = parentBaseClean.replace(new RegExp(pat, 'i'), '').trim();
                }
                
                if (parentBaseClean === baseNameLower) {
                  foundParent = parentProd;
                  break;
                }
              }
            }
            
            if (foundParent && foundParent.id !== p.id) {
              // Found a different parent! This is a legacy duplicate - hide it
              console.log(`[FILTERING] Hiding legacy product "${p.name}" (variant parent: "${foundParent.name}")`);
              return false;
            }
          }
        }
        
        // Keep all other products (standalone products without variant parents)
        return true;
      });

      // Compute effectiveMode
      const categories = await storage.getAllCategories();
      const chefs = await storage.getChefs(true);
      const catMap = new Map(categories.map(c => [c.id, c]));
      const chefMap = new Map(chefs.map(c => [c.id, c]));

      const menuVariants = await storage.getPublicMenuVariants(filteredProducts.filter(p=>p.hasVariants).map(p=>p.id));
      const products = filteredProducts.map((p) => {
        const cat = catMap.get(p.categoryId);
        const chef = p.chefId ? chefMap.get(p.chefId) : null;

        let effectiveMode = 'both';
        if (p.fulfillmentMode === 'instant') effectiveMode = 'instant';
        else if (p.fulfillmentMode === 'preorder') effectiveMode = 'preorder';
        else {
          const chefMode = chef?.fulfillmentMode || 'both';
          if (chefMode === 'instant') effectiveMode = 'instant';
          else if (chefMode === 'preorder') effectiveMode = 'preorder';
          else {
            // requiresDeliverySlot on a category is a checkout UI hint (regular slot picker).
            // It does NOT mean pre-order — keep effectiveMode as 'both'.
            effectiveMode = 'both';
          }
        }

        const variants = p.hasVariants ? menuVariants.get(p.id) ?? [] : undefined;

        return { ...p, catalogMetadata: publicCatalogMetadata(p, variants || []), effectiveMode, ...(variants && { variants }) };
      });

      if (productReadGeneration !== getCacheGeneration()) {
        return res.status(503).json({ message: "Menu changed during refresh. Please retry." });
      }
      if (!includeUnavailable) setCache(key, products, 5 * 60 * 1000); // 5 min TTL
      res.json((await offerService.attachCatalogOffers(products)).map(customerProduct));
    } catch (error) {
      console.error("Error fetching products:", error);
      res.status(500).json({ message: "Failed to fetch products" });
    }
  });

  /**
   * 🆕 CUSTOMER OFFER APIs
   * 
   * Phase 1 Implementation: Fetch active offers for products
   * No authentication required - offers are publicly visible
   */

  /**
   * GET /api/products/:productId/offer
   * Get active offer for a specific product (if any)
   * 
   * Response:
   * - offer: { id, name, promotionalPrice, maxDiscountedQuantity, validFrom, validUntil, ... }
   * - null if no active offer
   */
  app.get("/api/products/:productId/offer", async (req, res) => {
    try {
      const { productId } = req.params;

      // Validate product exists
      const product = await storage.getProductById(productId, true);
      if (!product) {
        return res.status(404).json({ message: "Product not found" });
      }

      const variants = product.hasVariants ? await storage.getVariantsByProductId(productId) : undefined;
      const [{ offer }] = await offerService.attachCatalogOffers([{ ...product, variants }]);
      if (!offer) {
        return res.json({ offer: null });
      }

      // Return offer details
      res.json({ offer });
    } catch (error) {
      console.error("Error fetching product offer:", error);
      res.status(500).json({ message: "Failed to fetch product offer" });
    }
  });

  /**
   * GET /api/products/with-offers
   * List all products with their active offers (if any)
   * 
   * Query params:
   * - categoryId (optional): Filter by category
   * - includeOfferDetails (optional): Include full offer details (default: false)
   * 
   * Response:
   * - products: Array of { id, name, price, offer: {...} or null, ... }
   */
  app.get("/api/products/with-offers", async (req, res) => {
    try {
      const categoryId = req.query.categoryId as string | undefined;
      const includeOfferDetails = req.query.includeOfferDetails === "true";

      // Get all products (same logic as /api/products)
      let rawProducts = [];
      if (categoryId) {
        rawProducts = await storage.getProductsByCategoryId(categoryId, true);
      } else {
        rawProducts = await storage.getAllProducts(true);
      }

      // Filter out legacy variants and unavailable products (same as /api/products)
      const sizePatterns = ['\\(half\\)', '\\(full\\)', '\\(large\\)', '\\(medium\\)', '\\(small\\)', '\\(regular\\)', ' half$', ' full$', ' large$', ' medium$', ' small$', ' regular$'];
      
      const parentProductsByBaseName = new Map<string, any>();
      for (const p of rawProducts) {
        if (p.hasVariants) {
          const baseNameLower = p.name.toLowerCase().trim();
          parentProductsByBaseName.set(baseNameLower, p);
        }
      }
      
      const filteredProducts = rawProducts.filter((p) => {
        if (!p.isAvailable) return false;
        if (p.hasVariants) return true;
        
        const nameLower = p.name.toLowerCase().trim();
        for (const pattern of sizePatterns) {
          const regex = new RegExp(pattern, 'i');
          if (regex.test(nameLower)) {
            let baseNameLower = nameLower;
            for (const pat of sizePatterns) {
              baseNameLower = baseNameLower.replace(new RegExp(pat, 'i'), '').trim();
            }
            
            let foundParent = null;
            if (parentProductsByBaseName.has(baseNameLower)) {
              foundParent = parentProductsByBaseName.get(baseNameLower);
            } else {
              for (const [parentBase, parentProd] of Array.from(parentProductsByBaseName)) {
                let parentBaseClean = parentBase;
                for (const pat of sizePatterns) {
                  parentBaseClean = parentBaseClean.replace(new RegExp(pat, 'i'), '').trim();
                }
                if (parentBaseClean === baseNameLower) {
                  foundParent = parentProd;
                  break;
                }
              }
            }
            
            if (foundParent && foundParent.id !== p.id) {
              return false;
            }
          }
        }
        return true;
      });

      const productsWithOffers = await offerService.attachCatalogOffers(filteredProducts);
      res.json({ products: productsWithOffers.map(customerProduct) });
    } catch (error) {
      console.error("Error fetching products with offers:", error);
      res.status(500).json({ message: "Failed to fetch products with offers" });
    }
  });

  // Get a single product by ID
  app.get("/api/products/:id", async (req, res) => {
    try {
      const product = await storage.getProductById(req.params.id, true);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }
      const categories = await storage.getAllCategories();
      const chefs = await storage.getChefs(true);
      const cat = categories.find(c => c.id === product.categoryId);
      const chef = product.chefId ? chefs.find(c => c.id === product.chefId) : null;

      let effectiveMode = 'both';
      if (product.fulfillmentMode === 'instant') effectiveMode = 'instant';
      else if (product.fulfillmentMode === 'preorder') effectiveMode = 'preorder';
      else {
        const chefMode = chef?.fulfillmentMode || 'both';
        if (chefMode === 'instant') effectiveMode = 'instant';
        else if (chefMode === 'preorder') effectiveMode = 'preorder';
        else {
          // requiresDeliverySlot on a category is a checkout UI hint (regular slot picker).
          // It does NOT mean pre-order — keep effectiveMode as 'both'.
          effectiveMode = 'both';
        }
      }

      // 🆕 Load variants if product has them
      let variants = undefined;
      if (product.hasVariants) {
        variants = await storage.getVariantsByProductId(product.id);
      }

      const [pricedProduct] = await offerService.attachCatalogOffers([{ ...product, variants }]);
      res.json({ ...customerProduct(pricedProduct), catalogMetadata: publicCatalogMetadata(product, variants || []), effectiveMode });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch product" });
    }
  });

  app.post("/api/orders/validate-preorder", async (req: any, res) => {
    try {
      const { chefId, deliverySlotId, deliveryDate } = req.body;
      if (!chefId || !deliverySlotId || !deliveryDate) {
        return res.status(400).json({ allowed: false, requiresChefConfirmation: false, warning: "Missing required fields" });
      }

      const { getBusinessToday, getBusinessTomorrow } = await import("@shared/timeFormatter");
      let settings = await storage.getChefPreorderSettings(chefId);
      if (!settings) {
        settings = await storage.createChefPreorderSettings({ chefId });
      }

      // As per user request, tomorrow is now ALWAYS available for preorders
      const isNextDayOpen = true;
      
      const todayStr = getBusinessToday();
      const tomorrowStr = getBusinessTomorrow();
      
      if (deliveryDate !== todayStr && deliveryDate !== tomorrowStr) {
         return res.json({ allowed: false, requiresChefConfirmation: false, warning: "Invalid preorder delivery date. Please refresh." });
      }

      if (deliveryDate === tomorrowStr && !isNextDayOpen) {
         // Tomorrow is technically not open for normal preorders, but we treat it as late if it's placed. 
         // Actually, if we allow them to order, it should just be validated normally based on notice hours.
      }

      let slotStartTime = "11:00";
      let slotEndTime = "16:00";
      if (deliverySlotId === 'preorder-lunch' || deliverySlotId === 'preorder-dinner') {
         const allSettings = await db.query.adminSettings.findMany();
         const settingsMap = Object.fromEntries(allSettings.map((s: any) => [s.key, s.value]));
         slotStartTime = deliverySlotId === 'preorder-lunch' 
            ? (settingsMap.preorder_lunch_start_time || "11:00") 
            : (settingsMap.preorder_dinner_start_time || "18:00");
         slotEndTime = deliverySlotId === 'preorder-lunch' 
            ? (settingsMap.preorder_lunch_end_time || "16:00") 
            : (settingsMap.preorder_dinner_end_time || "22:00");
      } else {
        const slot = await storage.getDeliveryTimeSlot(deliverySlotId);
        if (!slot) {
          return res.json({ allowed: false, requiresChefConfirmation: false, warning: "Selected delivery slot not found." });
        }
        slotStartTime = slot.startTime;
        slotEndTime = slot.endTime;
      }

      // 1. Check if the slot has EXPIRED
      const now = new Date();
      const slotEndDateTime = new Date(`${deliveryDate}T${slotEndTime}:00+05:30`);
      if (slotEndDateTime.getTime() <= now.getTime()) {
         return res.json({ allowed: false, requiresChefConfirmation: false, warning: "This delivery slot has ended and is no longer available." });
      }

      // 2. Check if the slot is LATE
      const slotStartDateTime = new Date(`${deliveryDate}T${slotStartTime}:00+05:30`);
      const hoursUntilSlot = (slotStartDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

      const chefLunchCutoff = settings.lunchMinNoticeHours ?? 24;
      const chefDinnerCutoff = settings.dinnerMinNoticeHours ?? 12;

      let requiredNoticeHours = 24;
      if (deliverySlotId === 'preorder-lunch') {
          requiredNoticeHours = chefLunchCutoff;
      } else if (deliverySlotId === 'preorder-dinner') {
          requiredNoticeHours = chefDinnerCutoff;
      }

      // Late preorder if they missed the cutoff (or if they are ordering for tomorrow before opensAt)
      let isLatePreorder = false;
      if (hoursUntilSlot < requiredNoticeHours) {
          isLatePreorder = true;
      } else if (deliveryDate === tomorrowStr && !isNextDayOpen) {
          // Fallback just in case they try to bypass the UI opensAt check
          isLatePreorder = true;
      }

      if (isLatePreorder) {
        return res.json({ allowed: true, requiresChefConfirmation: true, warning: "Pre-order time has passed. Chef confirmation is required." });
      }

      return res.json({ allowed: true, requiresChefConfirmation: false });
    } catch (error) {
      console.error("Error validating preorder:", error);
      return res.status(500).json({ allowed: false, requiresChefConfirmation: false, warning: "Failed to validate preorder." });
    }
  });

  registerBillingQuoteRoute(app);
  registerCustomerOtpRoutes(app);
  registerCheckoutRecoveryRoute(app);

  // Create an order (no authentication required - supports guest checkout)
  app.post("/api/orders", async (req: any, res) => {
    try {
      let reviewed:any;
      try {
        reviewed=await prepareBilling(req, true);
        if(reviewed.existing)return res.json(reviewed.existing);
        req.reviewedBillingInput=req.body;
        req.body={...req.body,...reviewed.values,userId:reviewed.quote.owner==='guest'?undefined:reviewed.quote.owner};
      }catch(e){return billingFailure(res,e,req);}


      // ✅ FIX 1: VALIDATE PENDING CHECKOUT EXISTS (NOT ORDER)
      const checkoutId = req.body.checkoutId;
      if (checkoutId) {
        const pending = await storage.getPendingCheckout(checkoutId);
        if (!pending) {
          console.warn(`❌ Pending checkout not found: ${checkoutId}`);
          return res.status(400).json({
            message: "Invalid or expired checkout"
          });
        }
        console.log(`✅ Pending checkout validated: ${checkoutId}`);
      }

      // 🔹 Sanitize request before validation
      const body = req.body;

      const sanitizeNumber = (val: any) =>
        typeof val === "string" ? parseFloat(val) : val;

      const sanitized = {
        customerName: body.customerName?.trim(),
        phone: body.phone?.trim(),
        email: body.email || "",
        address: body.address?.trim(),
        // Structured address fields (NEW: for pincode validation)
        addressBuilding: body.addressBuilding?.trim() || "",
        addressStreet: body.addressStreet?.trim() || "",
        addressArea: body.addressArea?.trim() || "",
        addressCity: body.addressCity?.trim() || "Mumbai",
        addressPincode: body.addressPincode?.trim() || "",
        items: Array.isArray(body.items)
          ? body.items.map((i: any) => ({
            id: i.id,
            name: i.name,
            price: sanitizeNumber(i.price),
            quantity: sanitizeNumber(i.quantity),
            categoryId: i.categoryId || undefined,
            chefId: i.chefId || undefined,
            // 🔹 PRESERVE VARIANT INFO for products with sizes (Half/Full, etc.)
            variantId: i.variantId || undefined,
            variantName: i.variantName || undefined,
            // Preserve special cooking instructions — this is saved in JSONB items column
            ...(i.specialInstructions ? { specialInstructions: String(i.specialInstructions) } : {}),
          }))
          : [],
        subtotal: sanitizeNumber(body.subtotal),
        deliveryFee: sanitizeNumber(body.deliveryFee),
        total: sanitizeNumber(body.total),
        chefId: body.chefId || body.items?.[0]?.chefId || "",
        paymentStatus: body.paymentStatus || "pending",
        userId: body.userId || undefined,
        couponCode: body.couponCode || undefined,
        discount: body.discount || 0,
        walletAmountUsed: sanitizeNumber(body.walletAmountUsed) || 0,
        categoryId: body.categoryId || undefined,
        categoryName: body.categoryName || undefined,
        deliveryTime: body.deliveryTime || undefined,
        deliverySlotId: body.deliverySlotId || undefined,
        deliveryDate: body.deliveryDate || undefined,
        deliveryInstructions: typeof body.deliveryInstructions === "string" ? body.deliveryInstructions : undefined,
      };

      // Roti category validation - strict enforcement
      const isRotiCategory = sanitized.categoryName?.toLowerCase() === 'roti' ||
        sanitized.categoryName?.toLowerCase().includes('roti');

      // NOTE: Do not trust client-provided `deliveryFee` — we will recompute it on the server
      // to prevent clients from bypassing delivery charges. The sanitized.deliveryFee value
      // will be overwritten after we compute distance from chef to customer below.

      // 🔒 CRITICAL: Validate DELIVERY ADDRESS is in service zone (NOT customer GPS location)
      // Address-based validation ensures orders can only be delivered to Kurla West area
      const customerLatitude = sanitizeNumber(body.customerLatitude);
      const customerLongitude = sanitizeNumber(body.customerLongitude);

      // We must have ADDRESS coordinates to validate delivery zone
      if (customerLatitude === undefined || customerLongitude === undefined || isNaN(customerLatitude) || isNaN(customerLongitude)) {
        console.log(`🚫 Order blocked - no delivery coordinates provided`);
        return res.status(400).json({
          message: "Delivery address coordinates required. Please enter and confirm your delivery address.",
          requiresAddressValidation: true,
        });
      }

      // Calculate distance from CHEF'S LOCATION to DELIVERY ADDRESS
      const { calculateDistance } = await import("@shared/deliveryUtils");

      // Get chef's location from database (REQUIRED - no hardcoded defaults)
      if (!sanitized.chefId) {
        return res.status(400).json({
          message: "Chef ID is required to calculate delivery distance"
        });
      }

      const chef = await db.query.chefs.findFirst({
        where: (c: any, { eq }: any) => eq(c.id, sanitized.chefId)
      });

      if (!chef) {
        return res.status(404).json({
          message: "Chef not found"
        });
      }

      // Verify chef has valid coordinates
      if (chef.latitude === null || chef.latitude === undefined || chef.longitude === null || chef.longitude === undefined) {
        return res.status(400).json({
          message: "Chef location coordinates not configured. Contact support."
        });
      }

      let chefLat = chef.latitude;
      let chefLon = chef.longitude;
      const chefName = chef.name;
      // Use chef's specific delivery distance limit
      const maxDeliveryDistance = chef.maxDeliveryDistanceKm ?? 5;

      // ✅ CRITICAL: Validate restaurant status (MANDATORY FINAL GATE)
      const config = buildRestaurantConfig(chef);
      const status = calculateRestaurantStatus(config);
      
      console.log(`[ORDER-VALIDATION] Restaurant status check:`, {
        chefId: sanitized.chefId,
        chefName: chefName,
        isCurrentlyOpen: status.isCurrentlyOpen,
        reason: status.reason,
        nextOpening: status.nextOpeningTime
      });
      
      if (!status.isCurrentlyOpen) {
        console.warn(`🚫 Order rejected - restaurant is closed:`, {
          chefId: sanitized.chefId,
          chefName: chefName,
          closedReason: status.reason,
          nextOpening: status.nextOpeningTime
        });
        return res.status(400).json({
          message: "Restaurant is currently closed. Please try again later.",
          restaurantClosed: true,
          reason: status.reason,
          nextOpening: status.nextOpeningTime,
          openingTime: chef.openingTime
        });
      }

      const addressDistance = calculateDistance(chefLat, chefLon, customerLatitude, customerLongitude);

      console.log(`[DELIVERY-ZONE] Validating delivery address:`, {
        address: sanitized.address,
        latitude: customerLatitude,
        longitude: customerLongitude,
        chefName: chefName,
        chefLocation: `${chefLat.toFixed(4)}, ${chefLon.toFixed(4)}`,
        distanceFromChef: addressDistance.toFixed(2),
        maxDeliveryDistance: maxDeliveryDistance,
      });

      if (addressDistance > maxDeliveryDistance) {
        console.log(`🚫 Order blocked - delivery address outside service zone:`, {
          address: sanitized.address,
          chef: chefName,
          distanceFromChef: addressDistance.toFixed(2),
          maxDistance: maxDeliveryDistance,
        });
        return res.status(400).json({
          message: `Delivery not available to this address. ${chefName} delivers within ${maxDeliveryDistance}km. This address is ${addressDistance.toFixed(1)}km away.`,
          outsideDeliveryZone: true,
          addressDistance: addressDistance.toFixed(1),
          maxDistance: maxDeliveryDistance,
          address: sanitized.address,
        });
      }

      // NEW: PINCODE VALIDATION (if available)
      // Validate that order address pincode is in chef's service_pincodes
      const customerPincode = sanitized.addressPincode;
      if (customerPincode && chef && chef.servicePincodes && chef.servicePincodes.length > 0) {
        const pincodeValid = chef.servicePincodes.includes(customerPincode);

        console.log(`[PINCODE-VALIDATION] Chef service pincodes:`, {
          chef: chefName,
          servicePincodes: chef.servicePincodes,
          customerPincode: customerPincode,
          isValid: pincodeValid,
        });

        if (!pincodeValid) {
          console.log(`🚫 Order blocked - customer pincode not in chef's service pincodes:`, {
            chef: chefName,
            customerPincode: customerPincode,
            servicePincodes: chef.servicePincodes,
          });
          return res.status(400).json({
            message: `${chefName} does not deliver to pincode ${customerPincode}. Served pincodes: ${chef.servicePincodes.join(", ")}`,
            pincodeNotInServiceArea: true,
            customerPincode: customerPincode,
            servicePincodes: chef.servicePincodes,
          });
        }

        console.log(`✅ Pincode validated:`, {
          chef: chefName,
          pincode: customerPincode,
        });
      } else if (customerPincode && (!chef || !chef.servicePincodes || chef.servicePincodes.length === 0)) {
        // Chef has no pincode restrictions - backward compatible
        console.log(`[PINCODE-VALIDATION] Chef has no pincode restrictions (backward compatible):`, {
          chef: chefName,
          customerPincode: customerPincode,
        });
      }

      console.log(`✅ Delivery address validated successfully:`, {
        address: sanitized.address,
        chef: chefName,
        distanceFromChef: addressDistance.toFixed(2),
        withinZone: true,
      });

      // All pricing is derived from the same reviewed backend quote.
      Object.assign(sanitized, reviewed.values);
      (sanitized as any).deliveryPartnerPayout = await storage.calculateDeliveryPartnerPayout(reviewed.quote.distance.billingDistanceKm,sanitized.addressPincode);

      if (isRotiCategory) {
        // Get roti settings
        const rotiSettings = await storage.getRotiSettings();
        const now = new Date();
        const currentHour = now.getHours();
        const currentMinutes = now.getMinutes();

        if (rotiSettings?.isActive) {
          // Parse morning block window
          const [blockStartH, blockStartM] = rotiSettings.morningBlockStartTime.split(':').map(Number);
          const [blockEndH, blockEndM] = rotiSettings.morningBlockEndTime.split(':').map(Number);

          const blockStartMinutes = blockStartH * 60 + blockStartM;
          const blockEndMinutes = blockEndH * 60 + blockEndM;
          const currentTimeMinutes = currentHour * 60 + currentMinutes;

          // STRICTLY BLOCK orders during morning window (8 AM - 11 AM by default)
          if (currentTimeMinutes >= blockStartMinutes && currentTimeMinutes < blockEndMinutes) {
            console.log(`🚫 Roti order blocked - current time ${currentHour}:${currentMinutes} is within morning restriction`);
            return res.status(403).json({
              message: rotiSettings.blockMessage || "Roti orders are not available from 8 AM to 11 AM. Please order before 11 PM for next morning delivery.",
              morningRestriction: true,
              isBlocked: true,
              blockStartTime: rotiSettings.morningBlockStartTime,
              blockEndTime: rotiSettings.morningBlockEndTime,
              currentTime: `${currentHour.toString().padStart(2, '0')}:${currentMinutes.toString().padStart(2, '0')}`,
            });
          }
        }

        // If slot provided, validate it and enforce next-day logic
        // Skip this for pre-orders as they use synthetic slots and have their own validation below
        if (sanitized.deliverySlotId && req.body.effectiveMode !== 'preorder') {
          const slot = await storage.getDeliveryTimeSlot(sanitized.deliverySlotId);
          if (!slot) {
            return res.status(400).json({ 
              message: "Selected delivery slot not found",
              debug_line: 2301,
              debug_effectiveMode: req.body.effectiveMode,
              debug_type: typeof req.body.effectiveMode,
              debug_keys: Object.keys(req.body)
            });
          }
          const cutoffInfo = computeSlotCutoffInfo(slot);

          // PREVENT selecting morning slot during morning restriction hours
          if (cutoffInfo.inMorningRestriction && cutoffInfo.isMorningSlot) {
            console.log(`🚫 Morning slot selection blocked during morning hours`);
            return res.status(403).json({
              message: "Morning delivery slots (8 AM - 11 AM) cannot be selected during morning hours. Please order by 11 PM the previous day or select a later time slot.",
              morningRestriction: true,
              isBlocked: true,
              availableAfter: rotiSettings?.morningBlockEndTime || "11:00",
              suggestLaterSlot: true,
            });
          }

          // Auto next-day scheduling notification
          if (cutoffInfo.isPastCutoff) {
            console.log(`📅 Auto-scheduling Roti order for next day - slot cutoff passed`);
          }
        } else {
          // NO SLOT SELECTED - Do NOT set deliveryTime
          // Order should be treated as a regular order, NOT scheduled
          console.log(`⏰ No slot selected: Order will be treated as regular order (not scheduled)`);
        }
      }

      // 🛑 Preorder Validation
      if (req.body.effectiveMode === 'preorder') {
        if (!sanitized.deliverySlotId || !sanitized.deliveryDate) {
          return res.status(400).json({ 
            message: "Pre-order requires both delivery slot and delivery date selection.",
            debug: {
              slotId: sanitized.deliverySlotId,
              date: sanitized.deliveryDate,
              bodyDate: req.body.deliveryDate
            }
          });
        }

        // Validate backend expected date
        let isLatePreorder = false;
        try {
          const { getBusinessToday, getBusinessTomorrow } = await import("@shared/timeFormatter");
          let settings = await storage.getChefPreorderSettings(sanitized.chefId);
          if (!settings) {
            settings = await storage.createChefPreorderSettings({ chefId: sanitized.chefId });
          }

          const opensAt = settings.nextDayPreorderOpensAt || "22:00";
          const [openHour, openMinute] = opensAt.split(":").map(Number);
          
          const now = new Date();
          const businessTime = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
          
          let expectedDate = getBusinessToday();
          let isPastCutoff = false;
          if (businessTime.getHours() > openHour || (businessTime.getHours() === openHour && businessTime.getMinutes() >= openMinute)) {
            expectedDate = getBusinessTomorrow();
            isPastCutoff = true;
          }

          if (sanitized.deliveryDate !== expectedDate) {
            if (sanitized.deliveryDate === getBusinessToday() && isPastCutoff) {
              isLatePreorder = true;
            } else {
              console.log(`🚫 Preorder date mismatch. Expected: ${expectedDate}, Got: ${sanitized.deliveryDate}`);
              return res.status(400).json({
                message: "Invalid preorder delivery date. The availability window has changed. Please refresh the page.",
                expectedDate,
                receivedDate: sanitized.deliveryDate
              });
            }
          }
        } catch (error) {
          console.error("Error validating preorder date:", error);
        }
        
        // Validate slot exists or is a valid synthetic slot
        let slotStartTime = "11:00"; // default
        if (sanitized.deliverySlotId === 'preorder-lunch' || sanitized.deliverySlotId === 'preorder-dinner') {
           const allSettings = await db.query.adminSettings.findMany();
           const settingsMap = Object.fromEntries(allSettings.map((s: any) => [s.key, s.value]));
           slotStartTime = sanitized.deliverySlotId === 'preorder-lunch' 
              ? (settingsMap.preorder_lunch_start_time || "11:00") 
              : (settingsMap.preorder_dinner_start_time || "18:00");
        } else {
          const slot = await storage.getDeliveryTimeSlot(sanitized.deliverySlotId);
          if (!slot) {
            return res.status(400).json({ message: "Selected delivery slot not found for pre-order." });
          }
          slotStartTime = slot.startTime;
        }

        if (isLatePreorder) {
            const now = new Date();
            const businessTime = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
            const currentHour = businessTime.getHours();
            const currentMinute = businessTime.getMinutes();
            const currentTimeMinutes = currentHour * 60 + currentMinute;
            const [startHour, startMinute] = slotStartTime.split(':').map(Number);
            const slotStartMinutes = startHour * 60 + startMinute;
            
            if (currentTimeMinutes >= slotStartMinutes) {
                console.log(`🚫 Late preorder blocked - delivery slot already passed. currentTime: ${currentHour}:${currentMinute}, slot: ${slotStartTime}`);
                return res.status(400).json({
                    message: "This delivery slot is no longer available.",
                    slotPassed: true
                });
            }
            (sanitized as any).requiresChefConfirmation = true;
        } else {
            (sanitized as any).requiresChefConfirmation = false;
        }
        
        // Force the deliveryTime to the start time of the slot for the DB
        sanitized.deliveryTime = slotStartTime;
      }

      // Remove fields that are not in the database schema
      if ((sanitized as any).effectiveMode !== undefined) {
        delete (sanitized as any).effectiveMode;
      }
      
      // Remove undefined deliveryTime and deliverySlotId from sanitized object
      // This ensures they're treated as optional and not validated against
      if (sanitized.deliveryTime === undefined) {
        delete (sanitized as any).deliveryTime;
      }
      if (sanitized.deliverySlotId === undefined) {
        delete (sanitized as any).deliverySlotId;
      }

      const result = insertOrderSchema.safeParse(sanitized);
      if (!result.success) {
        const validationIssues = result.error.issues.map(issue => ({
          path: issue.path.join('.'),
          code: issue.code,
          message: issue.message,
        }));
        console.error("Order validation failed:", validationIssues);
        return res.status(400).json({
          message: "Invalid order data",
          errors: result.error.flatten(),
          validationIssues,
          validationVersion: 2,
        });
      }

      console.log("📦 [DEBUG] Sanitized order data - items:", JSON.stringify(sanitized.items, null, 2));
      console.log("📦 [DEBUG] Schema result data - items:", JSON.stringify(result.data.items, null, 2));

      // Billing binds signed-in quotes to the verified account. Guest orders
      // retain receipt-based tracking and never link by the supplied phone.
      const userId: string | undefined = reviewed.quote.owner === "guest" ? undefined : reviewed.quote.owner;
      const referralCodeInput = reviewed.referralCode;
      if (userId) {
        const customer = await storage.getUser(userId);
        if (!customer || normalizeCustomerPhone(customer.phone) !== normalizeCustomerPhone(sanitized.phone)) {
          return res.status(403).json({ message: "Use the mobile number verified on your account." });
        }
      }

      const orderPayload: any = {
        ...result.data,
        ...reviewed.values,
        status: "pending",
        paymentStatus: "pending",
        userId,
        referralCode: referralCodeInput ? referralCodeInput.trim().toUpperCase() : null,
        // ✅ Google Pay verification fields
        paymentSource: publicGatewayMode() || "google-pay",
        expectedPayerPhone: sanitized.phone,
        paymentVerificationKey: `Order#${Date.now()}`,
        verificationAttempts: 0,
        // ✅ Set payment expiry (30 minutes from now) - CRITICAL for reliable expiry logic
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      };

      console.log("Creating order with account:", Boolean(userId));

      // Determine chefId if missing
      if (!orderPayload.chefId && orderPayload.items.length > 0) {
        const firstProduct = await storage.getProductById(orderPayload.items[0].id, true);
        orderPayload.chefId = firstProduct?.chefId ?? undefined;
      }

      if (!orderPayload.chefId) {
        return res
          .status(400)
          .json({ message: "Unable to determine chefId for the order" });
      }

      // Get chef name and add to order
      const chefFromDb = await storage.getChefById(orderPayload.chefId);
      if (chefFromDb) {
        orderPayload.chefName = chefFromDb.name;
      }

      // Enrich items with hotelPrice (partner's cost price) from products table
      // Also ensure all items belong to the same chef as determined for the order.
      // 🆕 Validate variants if provided
      orderPayload.items = await Promise.all(
        orderPayload.items.map(async (item: any) => {
          console.log(`[ORDER-VALIDATION] Processing item:`, {
            id: item.id,
            name: item.name,
            variantId: item.variantId,
            chefId: item.chefId,
            categoryId: item.categoryId,
          });

          let product = await storage.getProductById(item.id, true);
          console.log(`[ORDER-VALIDATION] Product lookup by id "${item.id}":`, {
            found: !!product,
            hasVariants: product?.hasVariants,
            productId: product?.id,
            productName: product?.name,
          });
          
          // 🆕 If product not found or doesn't have variants but variantId is provided,
          // try to find parent product (in case item.id is legacy variant product)
          if (item.variantId && (!product || !product.hasVariants)) {
            console.log(`[ORDER-VALIDATION] variantId provided but product missing/not parent. Searching for parent...`);
            // Try to find parent product by name
            const allProducts = await storage.getAllProducts(true);
            const itemName = item.name || "";
            
            console.log(`[ORDER-VALIDATION] Searching parent product with:`, {
              itemName: itemName,
              chefId: item.chefId,
              categoryId: item.categoryId,
              totalProductsInDb: allProducts.length,
            });

            // Look for parent product with same base name
            product = allProducts.find((p: any) => {
              const match = p.hasVariants && 
                p.chefId === item.chefId && 
                p.categoryId === item.categoryId &&
                p.name.toLowerCase() === itemName.toLowerCase();
              
              if (match) {
                console.log(`[ORDER-VALIDATION] Found parent product match:`, {
                  productId: p.id,
                  productName: p.name,
                  hasVariants: p.hasVariants,
                });
              }
              return match;
            });

            if (!product) {
              console.log(`[ORDER-VALIDATION] No parent product found!`);
            }
          }
          
          // 🆕 Validate variant if provided
          let variantName: string | undefined = undefined;
          let variantPrice: number = item.price; // Default to provided price
          
          console.log(`[ORDER-VALIDATION] About to check variant validation:`, {
            hasVariantId: !!item.variantId,
            productHasVariants: product?.hasVariants,
            productId: product?.id,
            productName: product?.name,
          });

          if (item.variantId) {
            // Product should have variants
            if (!product?.hasVariants) {
              console.log(`[ORDER-VALIDATION] ERROR: variantId provided but product doesn't have variants`);
              throw new Error(`Variant "${item.variantId}" provided for single-price product "${product?.name || item.name}"`);
            }
            
            // Get and validate variant
            const variant = await storage.getVariantById(item.variantId);
            console.log(`[ORDER-VALIDATION] Variant lookup:`, {
              variantId: item.variantId,
              found: !!variant,
              variantProductId: variant?.productId,
              expectedProductId: product.id,
            });

            if (!variant) {
              throw new Error(`Variant not found: ${item.variantId}`);
            }
            if (variant.productId !== product.id) {
              console.log(`[ORDER-VALIDATION] ERROR: Variant belongs to different product:`, {
                variantProductId: variant.productId,
                expectedProductId: product.id,
              });
              throw new Error(`Variant ${item.variantId} does not belong to product ${product.id}`);
            }
            if (!variant.isActive || !variant.isAvailable) {
              throw new Error(`Variant "${variant.name}" is no longer available for this product`);
            }
            
            // Use variant price and name
            variantPrice = variant.price;
            variantName = variant.name;
            console.log(`[ORDER-VALIDATION] Variant validated successfully:`, {
              variantName,
              variantPrice,
            });
          } else if (product?.hasVariants) {
            // Product requires variant selection
            console.log(`[ORDER-VALIDATION] ERROR: Product has variants but no variantId provided`);
            throw new Error(`Product "${product.name}" requires a size selection`);
          }
          
          console.log(`[ORDER-VALIDATION] Item validation complete:`, {
            itemId: item.id,
            finalPrice: variantPrice,
            variantName,
          });

          return {
            ...item,
            price: variantPrice, // Use validated variant price or product price
            hotelPrice: product?.hotelPrice || 0, // Add partner's cost price to order item
            chefId: product?.chefId || item.chefId || undefined,
            variantId: item.variantId || undefined, // Include variant ID in order snapshot
            variantName, // Include variant name in order snapshot
          };
        })
      );

      // Keep the authoritative selling prices after legacy variant/cost enrichment.
      orderPayload.items=orderPayload.items.map((item:any,index:number)=>({...item,...reviewed.quote.items[index]}));
      // Validate that all items are from the same chef (prevent multi-chef single order)
      const itemChefIds = Array.from(new Set(orderPayload.items.map((it: any) => it.chefId || "").filter(Boolean)));
      if (itemChefIds.length > 1) {
        console.warn("🚫 Attempt to create order with items from multiple chefs:", itemChefIds);
        return res.status(400).json({ message: "Order contains items from multiple chefs. Please checkout each chef's cart separately." });
      }

      // Calculate and set deliveryDate if deliverySlotId is provided
      let order: any;
      const { randomUUID } = await import("crypto");
      orderPayload.id = randomUUID();

      if (orderPayload.deliverySlotId) {
        try {
          // Only consider it a preorder if explicitly marked as such or using synthetic preorder slots
          const isPreorder = req.body.effectiveMode === 'preorder' || 
                             (typeof orderPayload.deliverySlotId === 'string' && 
                              orderPayload.deliverySlotId.startsWith('preorder-'));

          let slot: any = null;
          if (isPreorder && (orderPayload.deliverySlotId === 'preorder-lunch' || orderPayload.deliverySlotId === 'preorder-dinner')) {
             const allSettings = await db.query.adminSettings.findMany();
             const settingsMap = Object.fromEntries(allSettings.map((s: any) => [s.key, s.value]));
             const startTime = orderPayload.deliverySlotId === 'preorder-lunch' 
                ? (settingsMap.preorder_lunch_start_time || "11:00") 
                : (settingsMap.preorder_dinner_start_time || "18:00");
             slot = { id: orderPayload.deliverySlotId, startTime };
          } else {
             slot = await storage.getDeliveryTimeSlot(orderPayload.deliverySlotId);
          }

          if (!slot) {
            return res.status(400).json({ 
              message: "Selected delivery slot not found",
              debug_isPreorder: isPreorder,
              debug_bodyDate: req.body.deliveryDate,
              debug_slotId: orderPayload.deliverySlotId,
              debug_effectiveMode: req.body.effectiveMode,
              debug_allKeys: Object.keys(req.body)
            });
          }

          if (isPreorder) {
            // === PRE-ORDER LOGIC ===
            const { 
              getBusinessTomorrow, 
              createBusinessDateTime, 
            } = await import("@shared/timeFormatter");
            const { 
              classifySlotMealPeriod, 
              validateMealPeriodBoundaries, 
              calculateEffectiveCutoff 
            } = await import("@shared/deliveryUtils");
            
            const requestedDateStr = req.body.deliveryDate;
            
            // Chef leave validation (Date strings compare correctly)
            if (chefFromDb?.leaveStartDate && chefFromDb?.leaveEndDate) {
              if (requestedDateStr >= chefFromDb.leaveStartDate && requestedDateStr <= chefFromDb.leaveEndDate) {
                return res.status(400).json({ message: "Chef is on leave on the selected date." });
              }
            }

            // Admin Settings Loading
            const allSettings = await db.query.adminSettings.findMany();
            const settingsMap = Object.fromEntries(allSettings.map((s: any) => [s.key, s.value]));

            const lunchStart = settingsMap.preorder_lunch_start_time;
            const lunchEnd = settingsMap.preorder_lunch_end_time;
            const dinnerStart = settingsMap.preorder_dinner_start_time;
            const dinnerEnd = settingsMap.preorder_dinner_end_time;

            if (!lunchStart || !lunchEnd || !dinnerStart || !dinnerEnd) {
              return res.status(400).json({ message: "Pre-order meal periods are not fully configured." });
            }

            const boundaries = { lunchStart, lunchEnd, dinnerStart, dinnerEnd };
            const boundariesValid = validateMealPeriodBoundaries(boundaries);
            if (boundariesValid !== null) {
              return res.status(400).json({ message: `Admin configuration error: ${boundariesValid}` });
            }

            const period = classifySlotMealPeriod(slot.startTime, boundaries);
            
            const chefNoticeHours = period === 'lunch' 
              ? (chefFromDb?.preorderSettings?.lunchMinNoticeHours || 0)
              : period === 'dinner' 
                ? (chefFromDb?.preorderSettings?.dinnerMinNoticeHours || 0) 
                : 0;

            const slotDeliveryDateTime = createBusinessDateTime(requestedDateStr, slot.startTime);
            const slotEndDateTime = createBusinessDateTime(requestedDateStr, period === 'lunch' ? lunchEnd : dinnerEnd);
            
            const effectiveCutoffDate = calculateEffectiveCutoff(
              slotDeliveryDateTime, 
              slot.cutoffHoursBefore || 0, 
              chefNoticeHours
            );

            // 1. Check if physically expired
            if (new Date() > slotEndDateTime) {
              return res.status(400).json({ message: "This delivery slot has ended and is no longer available." });
            }

            // 2. Check if it's a late preorder
            if (new Date() > effectiveCutoffDate) {
              orderPayload.requiresChefConfirmation = true;
            }
            orderPayload.deliveryDate = requestedDateStr;
            
            // Lock slot and check capacity inside a transaction
            if (orderPayload.deliverySlotId === 'preorder-lunch' || orderPayload.deliverySlotId === 'preorder-dinner') {
              const { orders } = await import("@shared/schema");
              const [createdOrder] = await insertBilledOrder(orderPayload, undefined, reviewed.guestReferral).then(order=>[order]);
              order = createdOrder;
            } else {
              await db.transaction(async (tx) => {
                const { deliveryTimeSlots, orders } = await import("@shared/schema");
                const { eq, and, not, sql } = await import("drizzle-orm");
  
                const [lockedSlot] = await tx.select()
                  .from(deliveryTimeSlots)
                  .where(eq(deliveryTimeSlots.id, orderPayload.deliverySlotId))
                  .for('update');
                
                // Exact order replays do not reserve or compete for another spot.
                order = await insertBilledOrder(orderPayload, tx, reviewed.guestReferral, async () => {
                  if (!lockedSlot || !lockedSlot.isActive) {
                    throw new Error("Invalid or inactive delivery slot.");
                  }
                  const [result] = await tx.select({ count: sql<number>`count(*)` })
                    .from(orders)
                    .where(and(
                      eq(orders.deliveryDate, requestedDateStr),
                      eq(orders.deliverySlotId, lockedSlot.id),
                      not(eq(orders.status, 'cancelled'))
                    ));
                  if (result.count >= lockedSlot.capacity) {
                    throw new Error("This delivery slot is fully booked. Please select another slot.");
                  }
                });
              });
            }
            
          } else {
            // === LEGACY/INSTANT ROTI LOGIC ===
            const cutoffInfo = computeSlotCutoffInfo(slot);
            const deliveryDate = cutoffInfo.nextAvailableDate;
            const year = deliveryDate.getFullYear();
            const month = String(deliveryDate.getMonth() + 1).padStart(2, '0');
            const day = String(deliveryDate.getDate()).padStart(2, '0');
            orderPayload.deliveryDate = `${year}-${month}-${day}`;
            console.log(`📅 Set legacy deliveryDate to: ${orderPayload.deliveryDate}`);
            
            order = await insertBilledOrder(orderPayload, undefined, reviewed.guestReferral);
          }
        } catch (error: any) {
          console.warn("Error validating/creating scheduled order:", error);
          return billingFailure(res,error,req);
        }
      } else {
        // Instant/No slot
        const buyer = req.headers.authorization?.startsWith("Bearer ")
          ? verifyUserToken(req.headers.authorization.slice(7))?.userId : undefined;
        order = await insertBilledOrder(orderPayload, undefined, reviewed.guestReferral, undefined, buyer);
      }

      if(order._billingReplay){const {_billingReplay,...saved}=order;return res.json(saved);}
      console.log("✅ Order created successfully:", order.id);
      console.log(`📋 Order Details: userId=${userId}, walletAmountUsed=${order.walletAmountUsed}`);

      res.status(201).json(order);

      // ============================================
      // BACKGROUND OPERATIONS (non-blocking)
      // ============================================

      // Record coupon usage with per-user tracking (background)
      (async () => {
        try {
          if (!order.billingSnapshot && orderPayload.couponCode && userId) {
            await storage.recordCouponUsage(orderPayload.couponCode, userId, order.id);
          } else if (!order.billingSnapshot && orderPayload.couponCode) {
            await storage.incrementCouponUsage(orderPayload.couponCode);
          }
        } catch (err) {
          console.error("⚠️ Error recording coupon usage:", err);
        }
      })();

      // Send WhatsApp notification to admin and broadcast (background)
      (async () => {
        try {
          console.log(`\n${'='.repeat(80)}`);
          console.log(`📡 BACKGROUND TASKS FOR ORDER ${order.id}`);
          console.log(`${'='.repeat(80)}`);
          
          // Broadcast to WebSocket clients
          console.log(`\n1️⃣ Broadcasting to WebSocket clients...`);
          broadcastNewOrder(order);
          console.log(`   ✅ Broadcast sent`);

          // Send admin notification
          console.log(`\n2️⃣ Fetching admin phone number...`);
          const adminPhone = await getPrimaryAdminPhoneNumber();
          
          if (!adminPhone) {
            console.warn(`   ❌ No admin phone found - will skip WhatsApp`);
          } else {
            console.log(`   ✅ Admin phone retrieved: ${adminPhone}`);
          }

          // 📝 Ensure items is an array and not a JSON string
          let itemsArray: Array<{ name: string; quantity: number; price: number }> | undefined;
          if (typeof order.items === 'string') {
            try {
              itemsArray = JSON.parse(order.items);
            } catch (e) {
              itemsArray = [];
            }
          } else if (Array.isArray(order.items)) {
            itemsArray = order.items;
          } else {
            itemsArray = undefined;
          }

          const itemsText = itemsArray 
            ? itemsArray.map(i => `${i.quantity}x ${i.name} (₹${i.price})`).join("\n")
            : "Items not available";

          // 👉 EVOLUTION GO LOCAL TESTING INTEGRATION
          if (process.env.WHATSAPP_PROVIDER === "evolution") {
            console.log(`\n3️⃣ 🧪 EVOLUTION GO: Sending notifications...`);
            const { sendEvolutionTextMessage } = await import("./evolutionGoService");

            const deliveryType = order.deliveryDate ? "Pre-order" : "Instant";
            const deliveryTimeStr = order.deliveryDate 
              ? `${order.deliveryDate} at ${order.deliveryTime || 'TBD'}`
              : "As soon as possible";

            // Chef Notification
            if (order.chefId) {
              const chef = await storage.getChefById(order.chefId);
              if (chef && chef.phone) {
                const chefMessage = `🔔 *New Order Received (Test)* 🔔\n*Order ID:* ${order.id.slice(0, 8)}\n*Customer:* ${order.customerName}\n*Type:* ${deliveryType}\n*Delivery Time:* ${deliveryTimeStr}\n\n*Items:*\n${itemsText}\n\n*Total:* ₹${order.total}`;
                await sendEvolutionTextMessage(chef.phone, chefMessage);
              } else {
                console.warn(`   ❌ EVOLUTION GO: Chef phone missing for chefId ${order.chefId}`);
              }
            }

            // Admin Notification
            if (adminPhone) {
              const adminMessage = `🚨 *New Order (Admin Test)* 🚨\n*Order ID:* ${order.id.slice(0, 8)}\n*Chef:* ${order.chefName || order.chefId || "Unknown"}\n*Customer:* ${order.customerName}\n*Type:* ${deliveryType}\n*Delivery Time:* ${deliveryTimeStr}\n\n*Items:*\n${itemsText}\n\n*Total:* ₹${order.total}`;
              await sendEvolutionTextMessage(adminPhone, adminMessage);
            }

          } else {
            // 👉 EXISTING META API LOGIC
            console.log(`\n3️⃣ Sending WhatsApp notification to admin...`);
            
            //  Build complete address
            const completeAddress = [
              order.addressBuilding,
              order.addressStreet,
              order.addressArea,
              order.addressCity,
              order.addressPincode
            ].filter(Boolean).join(", ");
            
            const whatsappResult = await sendOrderPlacedAdminNotification(
              order.id,
              order.customerName,
              order.total,
              adminPhone,
              itemsArray,
              completeAddress,
              order.phone,
              order.deliveryTime
            );
          }
          // Note: Actual WhatsApp send status will be visible in async logs above
          console.log(`${'='.repeat(80)}\n`);
        } catch (err) {
          console.error("❌ Error in background notification tasks:", err);
        }
      })();
    } catch (error: any) {
      console.error("❌ Create order error:", error);
      billingFailure(res,error,req);
    }
  });


  // ✅ Phase 2: Get ONLY the most recent active order for banner optimization
  app.get("/api/orders/active", async (req: any, res) => {
    try {
      let userId: string | null = null;

      // Try to extract userId from JWT token
      if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
        try {
          const token = req.headers.authorization.substring(7);
          const payload = verifyUserToken(token);
          if (payload && payload.userId) {
            userId = payload.userId;
          }
        } catch (tokenError) {
          // Ignore invalid token
        }
      }

      // Or try Replit auth
      if (!userId && req.isAuthenticated && req.isAuthenticated() && req.user?.claims?.sub) {
        userId = req.user.claims.sub;
      }

      if (!userId) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }

      const user = await storage.getUser(userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      // Memory-based query for this template
      const allOrders = await storage.getAllOrders();
      const activeStatuses = ['pending', 'confirmed', 'accepted_by_chef', 'preparing', 'prepared', 'accepted_by_delivery', 'out_for_delivery'];

      const { getBusinessToday } = await import("@shared/timeFormatter");
      const todayStr = getBusinessToday();

      const activeOrders = allOrders
        .filter(order => order.userId === userId)
        .filter(order => {
          if (!activeStatuses.includes(order.status)) return false;
          
          // ALWAYS exclude future orders regardless of status
          if (order.deliveryDate && order.deliveryDate > todayStr) {
            return false;
          }
          
          // Ignore expired pending orders (abandoned checkouts)
          if (order.status === 'pending' && order.paymentStatus === 'pending') {
            const expiresAt = order.expiresAt ? new Date(order.expiresAt) : null;
            if (expiresAt && new Date() > expiresAt) {
              return false;
            }
          }
          
          return true;
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()); // DESC

      if (activeOrders.length === 0) {
        res.json(null);
        return;
      }

      const activeOrder = activeOrders[0];

      let chefName = "Chef";
      try {
        if (activeOrder.chefId) {
          const chef = await storage.getChefById(activeOrder.chefId);
          if (chef) chefName = chef.name;
        }
      } catch (err) {
        console.error("Failed to fetch chef name for active order", err);
      }

      // Return exact fields needed by frontend ActiveOrderBanner
      res.json({
        order: {
          id: activeOrder.id,
          status: activeOrder.status,
          paymentStatus: activeOrder.paymentStatus || "pending",
          total: activeOrder.total,
          chefName: chefName,
          createdAt: activeOrder.createdAt
        }
      });
    } catch (error: any) {
      console.error("GET /api/orders/active error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Get user's orders (supports both authenticated users and phone-based lookup)
  app.get("/api/orders", async (req: any, res) => {
    try {
      console.log("GET /api/orders - Auth header:", req.headers.authorization ? "Present" : "Missing");
      console.log("GET /api/orders - Query params:", req.query);

      // Check if user is authenticated via Replit auth
      if (req.isAuthenticated && req.isAuthenticated() && req.user?.claims?.sub) {
        const userId = req.user.claims.sub;
        const user = await storage.getUser(userId);
        if (!user) {
          res.status(404).json({ message: "User not found" });
          return;
        }

        const allOrders = await storage.getAllOrders();
        const userOrders = allOrders.filter(order =>
          (order.billingSnapshot as any)?.orderSource==="WHATSAPP" ? order.userId===userId :
          order.email === user.email || order.phone === user.email
        );
        res.json(userOrders);
      }
      // Check if user is authenticated via phone auth (JWT)
      else if (req.headers.authorization?.startsWith("Bearer ")) {
        const token = req.headers.authorization.substring(7);
        const { verifyToken } = await import("./userAuth");
        const payload = verifyToken(token);

        if (payload) {
          console.log("GET /api/orders - Valid token for user:", payload.userId);
          const orders = await storage.getOrdersByUserId(payload.userId);
          res.json(orders);
        } else {
          console.log("GET /api/orders - Invalid token");
          res.status(401).json({ message: "Invalid token" });
        }
      }
      else {
        res.status(401).json({ message: "Sign in to see your order history." });
      }
    } catch (error) {
      console.error("Error fetching orders:", error);
      res.status(500).json({ message: "Failed to fetch orders" });
    }
  });

  // Get order by ID
  app.get("/api/orders/:id", async (req, res) => {
    try {
      const { id } = req.params;

      const order = await storage.getOrderById(id);
      if ((order?.billingSnapshot as any)?.orderSource==="WHATSAPP") {
        const token=req.get("Authorization");
        const customer=token?.startsWith("Bearer ")?verifyUserToken(token.slice(7)):null;
        if (!customer?.userId || customer.userId!==order?.userId) return res.sendStatus(404);
        res.setHeader("Cache-Control","private, no-store");
        return res.json({id:order.id,status:order.status,paymentStatus:order.paymentStatus,total:order.total,orderSource:"WHATSAPP"});
      }

      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      res.setHeader("Cache-Control", "private, no-store");
      res.json(order);
    } catch (error: any) {
      console.error("Error fetching order:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // User initiated payment (notify chef immediately and alert admin for verification)
  app.post("/api/orders/:id/payment-initiated", async (req, res) => {
    try {
      const { id } = req.params;
      const token = req.headers.authorization;
      const report = await recordInstantPaymentReport(id, token?.startsWith("Bearer ")
        ? verifyUserToken(token.slice(7))?.userId : undefined);
      if (report === "forbidden") return res.sendStatus(404);
      if (report === "closed") return res.status(409).json({ message: "This order no longer accepts payment reports." });
      if (report === "reported") return res.json({ success: true, paymentReported: true });
      let chefId: string | null = null;
      let targetId = id;
      let paymentNotificationDetails: {
        userName: string;
        userPhone: string;
        amount: number;
      } | null = null;

      const order = await storage.getOrderById(id);
      if ((order?.billingSnapshot as any)?.orderSource==="WHATSAPP") return res.sendStatus(404);
      if (order) {
        chefId = order.chefId || null;
        paymentNotificationDetails = {
          userName: order.customerName || "",
          userPhone: order.phone || "",
          amount: Number(order.total) || 0,
        };
      } else {
        const pendingCheckout = await storage.getPendingCheckout(id);
        if (pendingCheckout) {
          chefId = pendingCheckout.chefId || null;
          paymentNotificationDetails = {
            userName: pendingCheckout.customerName || "",
            userPhone: pendingCheckout.phone || "",
            amount: Number(pendingCheckout.total) || 0,
          };
        }
      }

      if (chefId) {
        broadcastPaymentInitiated(chefId, targetId);
      }

      const adminPhone = await getPrimaryAdminPhoneNumber();
      if (paymentNotificationDetails && shouldSendPaymentInitiatedAdminNotification(targetId)) {
        sendPaymentInitiatedAdminNotification(
          targetId,
          paymentNotificationDetails.userName,
          paymentNotificationDetails.userPhone,
          paymentNotificationDetails.amount,
          adminPhone
        ).catch(error => {
          console.error("Error sending payment initiated admin WhatsApp:", error);
        });
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error("Error in payment-initiated:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Confirm payment manually by user
  // A customer declaration can read settlement status but cannot settle an order.
  app.post("/api/orders/:id/payment-confirmed", readPaymentStatus);

  // ✅ Cancel order when user clicks Cancel on QR page
  app.post("/api/orders/:id/cancel", async (req, res) => {
    try {
      const { id } = req.params;

      if (!id) {
        return res.status(400).json({
          message: "Order ID is required",
          errorCode: "MISSING_ORDER_ID"
        });
      }

      console.log(`\n🔄 CANCEL REQUEST: Attempting to cancel order ${id}`);

      const order = await storage.getOrderById(id);
      if (!order) {
        console.log(`❌ CANCEL FAILED: Order ${id} not found`);
        return res.status(404).json({
          message: "Order not found",
          errorCode: "ORDER_NOT_FOUND"
        });
      }

      if ((order.billingSnapshot as any)?.orderSource==="WHATSAPP") {
        const bearer=req.get("Authorization");
        const customer=bearer?.startsWith("Bearer ")?verifyUserToken(bearer.slice(7)):null;
        if (!customer?.userId || customer.userId!==order.userId) return res.sendStatus(403);
      }
      console.log(`📋 Order found - Current Status: ${order.status}, Payment: ${order.paymentStatus}`);

      if (hybridManaged(order)) {
        const token = req.get("Authorization");
        const customer = token?.startsWith("Bearer ") ? verifyUserToken(token.slice(7)) : null;
        if (!customer?.userId || customer.userId !== order.userId) {
          return res.status(403).json({ code: "HYBRID_CANCEL_AUTH_REQUIRED", message: "Sign in as the order owner or contact support to cancel." });
        }
        try {
          const execution = await getHybridDelivery(order.id);
          const result = await runHybridOrderAction(order, {
            expectedRevision: execution?.revision, operationId: `customer-cancel:${order.id}`,
          }, { role: "customer", id: customer.userId }, { type: "cancel", reason: "Cancelled by the customer before payment." });
          return res.json({ ...result.order, deliveryPartnerPayout: undefined });
        } catch (cause) { return respondHybridDeliveryError(res, cause); }
      }

      // Only allow cancelling orders that are still pending (not yet paid/completed)
      if (order.paymentStatus === "paid" || order.paymentStatus === "confirmed") {
        console.log(`❌ CANCEL FAILED: Order ${id} already paid/confirmed - Cannot cancel`);
        return res.status(400).json({
          message: "Cannot cancel order - payment already confirmed",
          errorCode: "PAYMENT_ALREADY_CONFIRMED",
          currentPaymentStatus: order.paymentStatus
        });
      }

      // Atomically cancel order and, if assigned, release the delivery person and capture who was assigned
      const txResult = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(orders).where(eq(orders.id, id)).limit(1).for("update");
        if (!existing) return null;

        if (["paid","confirmed"].includes(existing.paymentStatus)) return { paymentConfirmed:true } as const;
        const prevAssignedTo = existing.assignedTo;

        const [updatedOrder] = await tx.update(orders)
          .set({
            status: "cancelled",
            assignedTo: null,
            assignedAt: null,
            deliveryPersonName: null,
            deliveryPersonPhone: null
          })
          .where(eq(orders.id, id))
          .returning();

        if (prevAssignedTo) {
          // mark delivery person available again
          await tx.update(deliveryPersonnel).set({ status: "available" }).where(eq(deliveryPersonnel.id, prevAssignedTo));
        }

        return { updatedOrder, prevAssignedTo };
      });

      if (txResult && "paymentConfirmed" in txResult) {
        return res.status(409).json({message:"Payment already confirmed.",errorCode:"PAYMENT_ALREADY_CONFIRMED"});
      }
      if (!txResult) {
        console.log(`❌ CANCEL FAILED: Order ${id} not found during transaction`);
        return res.status(404).json({ message: "Order not found", errorCode: "ORDER_NOT_FOUND" });
      }

      const { updatedOrder, prevAssignedTo } = txResult;

      console.log(`✅ Order ${id} successfully cancelled - Status: ${updatedOrder.status}`);

      // Broadcast order cancellation to admin in real-time
      console.log(`📡 Broadcasting cancellation to admin...`);
      broadcastOrderUpdate(updatedOrder);

      // Notify assigned delivery person (real-time or pending) if there was one
      if (prevAssignedTo) {
        try {
          await broadcastOrderCancelledToDelivery(prevAssignedTo, id, "Order cancelled by customer");
        } catch (err) {
          console.error(`⚠️ Error broadcasting cancellation to delivery ${prevAssignedTo}:`, err);
        }
      }

      res.json({
        message: "Order cancelled successfully",
        order: updatedOrder,
        success: true
      });
    } catch (error: any) {
      console.error(`❌ CANCEL ERROR for order ${req.params.id}:`, {
        message: error.message,
        stack: error.stack,
        code: error.code
      });
      res.status(500).json({
        message: error.message || "Failed to cancel order",
        errorCode: "CANCEL_ERROR",
        details: process.env.NODE_ENV === "development" ? error.message : undefined
      });
    }
  });

  // ============ PENDING CHECKOUTS ENDPOINTS ============

  // Save pending checkout details (when user clicks "Pay & Confirm")
  app.post("/api/pending-checkouts", async (req: any, res) => {
    try {
      const checkoutData = req.body;

      // Validation
      if (!checkoutData.phone || !checkoutData.customerName) {
        return res.status(400).json({ message: "Phone and customer name required" });
      }

      const pending = await storage.savePendingCheckout(checkoutData);

      console.log(`✅ Pending checkout saved: ${pending.id}`);
      res.status(201).json(pending);
    } catch (error: any) {
      console.error("Error saving pending checkout:", error);
      res.status(500).json({ message: error.message || "Failed to save checkout" });
    }
  });

  // Get pending checkouts by phone (for user to track)
  app.get("/api/pending-checkouts/by-phone/:phone", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const { phone } = req.params;

      if (!phone) {
        return res.status(400).json({ message: "Phone number required" });
      }

      if (normalizeCustomerPhone(phone) !== normalizeCustomerPhone(req.authenticatedUser!.phone)) {
        return res.status(403).json({ message: "This checkout belongs to a different mobile number." });
      }
      const pending = await storage.getPendingCheckoutsByPhone(phone);
      res.json(pending);
    } catch (error: any) {
      console.error("Error fetching pending checkouts:", error);
      res.status(500).json({ message: error.message || "Failed to fetch pending checkouts" });
    }
  });

  // Get the latest pending checkout for the logged in user
  app.get("/api/pending-checkouts/latest", async (req: any, res) => {
    try {
      let userId: string | null = null;

      // Try to extract userId from JWT token
      if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
        try {
          const token = req.headers.authorization.substring(7);
          const { verifyToken } = await import("./userAuth");
          const payload = verifyToken(token);
          if (payload && payload.userId) {
            userId = payload.userId;
          }
        } catch (tokenError) {
          // Ignore invalid token
        }
      }

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user || !user.phone) {
        return res.status(404).json({ message: "User not found or no phone number" });
      }

      const pending = await storage.getPendingCheckoutsByPhone(user.phone);
      const activePending = pending.filter(p => p.status === "pending").sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      if (activePending.length > 0) {
        res.json(activePending[0]);
      } else {
        res.json(null);
      }
    } catch (error: any) {
      console.error("Error fetching latest pending checkout:", error);
      res.status(500).json({ message: error.message || "Failed to fetch latest pending checkout" });
    }
  });

  // Admin: Get all pending checkouts
  app.get("/api/admin/pending-checkouts", requireAdmin(), async (req: any, res) => {
    try {
      const pending = await storage.getAllPendingCheckouts();
      res.json(pending);
    } catch (error: any) {
      console.error("Error fetching all pending checkouts:", error);
      res.status(500).json({ message: error.message || "Failed to fetch pending checkouts" });
    }
  });

  // Admin: Delete pending checkout (manual cleanup)
  app.delete("/api/admin/pending-checkouts/:id", requireAdmin(), async (req: any, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deletePendingCheckout(id);

      if (!deleted) {
        return res.status(404).json({ message: "Pending checkout not found" });
      }

      console.log(`✅ Pending checkout deleted: ${id}`);
      res.json({ message: "Pending checkout deleted" });
    } catch (error: any) {
      console.error("Error deleting pending checkout:", error);
      res.status(500).json({ message: error.message || "Failed to delete pending checkout" });
    }
  });

  // Cancel pending checkout (same as delete but with explicit cancel intent)
  app.post("/api/pending-checkouts/:id/cancel", async (req: any, res) => {
    try {
      const { id } = req.params;
      console.log(`[PENDING-CHECKOUT] Cancelling checkout: ${id}`);
      // ✅ Minimal fix: Also cancel the associated order in the database if it exists
      const updatedOrders = await db.update(orders)
        .set({ status: "cancelled" })
        .where(and(eq(orders.pendingCheckoutId, id), sql`${orders.billingSnapshot}->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb`))
        .returning();

      if (updatedOrders.length > 0) {
        console.log(`[PENDING-CHECKOUT] ✅ Associated order ${updatedOrders[0].id} also cancelled.`);
      }

      const deleted = await storage.deletePendingCheckout(id);

      if (!deleted) {
        return res.status(404).json({ message: "Pending checkout not found" });
      }

      console.log(`✅ Pending checkout cancelled/deleted: ${id}`);
      res.json({ message: "Pending checkout cancelled" });
    } catch (error: any) {
      console.error("[PENDING-CHECKOUT] Error cancelling checkout:", error);
      res.status(500).json({ message: error.message || "Failed to cancel checkout" });
    }
  });

  // Convert pending checkout to actual order and confirm it
  app.post("/api/pending-checkouts/:id/confirm", async (req: any, res) => {
    try {
      const { id } = req.params;

      console.log(`[PENDING-CHECKOUT] POST confirm checkout - ID: ${id}`);

      const pendingCheckout = await storage.getPendingCheckout(id);
      if (!pendingCheckout) {
        return res.status(404).json({ message: "Pending checkout not found" });
      }

      // Convert pending checkout data to order data
      const orderData = {
        chefId: pendingCheckout.chefId || undefined,
        categoryId: pendingCheckout.categoryId || undefined,
        categoryName: pendingCheckout.categoryName || undefined,
        customerName: pendingCheckout.customerName,
        phone: pendingCheckout.phone,
        email: pendingCheckout.email || undefined,
        address: pendingCheckout.address || "",
        addressBuilding: pendingCheckout.addressBuilding || undefined,
        addressStreet: pendingCheckout.addressStreet || undefined,
        addressArea: pendingCheckout.addressArea || undefined,
        addressCity: pendingCheckout.addressCity || undefined,
        addressPincode: pendingCheckout.addressPincode || undefined,
        customerLatitude: pendingCheckout.customerLatitude,
        customerLongitude: pendingCheckout.customerLongitude,
        subtotal: Number(pendingCheckout.subtotal) || 0,
        deliveryFee: Number(pendingCheckout.deliveryFee) || 0,
        discount: Number(pendingCheckout.discount) || 0,
        total: Number(pendingCheckout.total) || 0,
        couponCode: pendingCheckout.couponCode || undefined,
        referralCode: pendingCheckout.referralCode || undefined,
        walletAmountUsed: Number(pendingCheckout.walletAmountUsed) || 0,
        bonusUsedAtCheckout: Number(pendingCheckout.bonusUsedAtCheckout) || 0,
        deliverySlotId: pendingCheckout.deliverySlotId || undefined,
        deliveryTime: pendingCheckout.deliveryTime || undefined,
        deliveryDate: pendingCheckout.deliveryDate || undefined,
        paymentStatus: "pending" as const,
        paymentMethod: "qr" as const,
        status: "pending" as const, // Waiting for chef to accept
        items: pendingCheckout.items as any,
      };

      if (typeof orderData.customerLatitude !== "undefined" && typeof orderData.customerLongitude !== "undefined") {
        try {
          const { calculateDistance } = await import("@shared/deliveryUtils");

          if (!orderData.chefId) {
            console.warn(`[PENDING-CHECKOUT] No chefId provided, skipping distance calculation`);
          } else {
            const chef = await storage.getChefById(orderData.chefId);
            if (!chef) {
              console.warn(`[PENDING-CHECKOUT] Chef not found: ${orderData.chefId}`);
            } else if (chef.latitude === null || chef.latitude === undefined || chef.longitude === null || chef.longitude === undefined) {
              console.warn(`[PENDING-CHECKOUT] Chef has no coordinates: ${orderData.chefId}`);
            } else {
              const chefLat = chef.latitude;
              const chefLon = chef.longitude;

              const addressDistance = calculateDistance(
                chefLat,
                chefLon,
                Number(orderData.customerLatitude),
                Number(orderData.customerLongitude)
              );

              const roadDistanceMultiplier = await resolveRoadDistanceMultiplier();
              const adjustedDistance = getRoadAdjustedDistance(addressDistance, roadDistanceMultiplier);
              const distanceForPayout = roadDistanceMultiplier === 1.0 ? addressDistance : adjustedDistance;

              (orderData as any).distance = distanceForPayout.toFixed(2);
              (orderData as any).deliveryPartnerPayout = await storage.calculateDeliveryPartnerPayout(
                distanceForPayout,
                (orderData as any).addressPincode
              );

              console.log(`[PENDING-CHECKOUT] Computed order distance: ${(orderData as any).distance}km, payout: ₹${(orderData as any).deliveryPartnerPayout}`);
            }
          }
        } catch (err) {
          console.warn(`[PENDING-CHECKOUT] Failed to compute payout distance for order confirmation:`, err);
        }
      }

      const legacyReq={...req,headers:req.headers,body:{...orderData,idempotencyKey:'pending-checkout-'+id},get:()=>undefined};
      const reviewed=await prepareBilling(legacyReq);
      const order=reviewed.existing||await insertBilledOrder({...orderData,...reviewed.values,pendingCheckoutId:id,paymentStatus:'pending',status:'pending'});


      // Send WebSocket notification
      const { broadcastNewOrder } = await import("./websocket");
      broadcastNewOrder(order);

      // Mark pending checkout as confirmed
      await storage.markPendingCheckoutAsConfirmedAndDeleted(id, order.id);

      res.json({ message: "Order created successfully", order });
    } catch (error: any) {
      console.error("[PENDING-CHECKOUT] Error creating order from checkout:", error);
      billingFailure(res,error);
    }
  });

  // Mark pending checkout as confirmed and soft deleted (after successful payment)
  app.patch("/api/pending-checkouts/:id/confirm", async (req: any, res) => {
    try {
      const { id } = req.params;
      const { orderId } = req.body;

      console.log(`[PENDING-CHECKOUT] Confirming checkout - ID: ${id}, Order: ${orderId}`);

      const updated = await storage.markPendingCheckoutAsConfirmedAndDeleted(id, orderId);

      if (!updated) {
        console.warn(`[PENDING-CHECKOUT] ⚠️ Pending checkout not found: ${id}`);
        return res.status(404).json({ message: "Pending checkout not found" });
      }

      console.log(`✅ [PENDING-CHECKOUT] Confirmed and soft deleted:`, {
        checkoutId: updated.id,
        status: updated.status,
        isDeleted: updated.isDeleted,
        orderId: updated.orderId,
      });

      res.json({ message: "Pending checkout confirmed", data: updated });
    } catch (error: any) {
      console.error("[PENDING-CHECKOUT] Error confirming pending checkout:", error);
      res.status(500).json({ message: error.message || "Failed to confirm pending checkout" });
    }
  });

  // Public discovery and authorized pickup share this prefix. Always use the current master data.
  app.use("/api/chefs", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });

  // Get all chefs
  app.get("/api/chefs", async (_req, res) => {
    try {
      const chefs = await storage.getChefs(true);

      // Calculate status from the current public catalog.
      const chefsWithStatus = chefs.map((chef: any) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...publicChefView(chef),
          isCurrentlyOpen: status.isCurrentlyOpen,
          currentScheduleStatus: status.reason,
          nextOpeningTime: status.nextOpeningTime,
          currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
          effectiveMode: chef.fulfillmentMode || 'both'
        };
      });

      res.json(chefsWithStatus);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch chefs" });
    }
  });

  // 🔴 CRITICAL: Get chefs by delivery area - Only show chefs that serve the selected area
  app.get("/api/chefs/by-area/:areaName", async (req, res) => {
    try {
      const { areaName } = req.params;

      if (!areaName || areaName.trim().length === 0) {
        return res.status(400).json({ message: "Area name is required" });
      }

      const allChefs = await storage.getChefs(true);

      // Filter chefs that serve this delivery area
      // Chef serves area if:
      // 1. Chef's address_area matches the selected area (exact match) - Kurla West chef only in Kurla West
      // 2. Or chef has no area restriction (address_area is null/empty) - serves everywhere
      const filteredChefs = allChefs.filter(chef => {
        const chefArea = (chef as any).addressArea || (chef as any).address_area;

        // If chef has no area restriction, they serve everywhere
        if (!chefArea) return true;

        // If chef has area restriction, must match selected area exactly
        return chefArea.toLowerCase().trim() === areaName.toLowerCase().trim();
      });

      // ✅ Add calculated status to each chef
      const chefsWithStatus = filteredChefs.map((chef: any) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...publicChefView(chef),
          isCurrentlyOpen: status.isCurrentlyOpen,
          currentScheduleStatus: status.reason,
          nextOpeningTime: status.nextOpeningTime,
          currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt
        };
      });

      res.json(chefsWithStatus);
    } catch (error) {
      console.error("❌ Error fetching chefs by area:", error);
      res.status(500).json({ message: "Failed to fetch chefs for delivery area" });
    }
  });

  // ============================================
  // Distance-based chef filtering (Zomato-style)
  // ============================================
  app.get("/api/chefs/by-location", async (req, res) => {
    try {
      const { latitude, longitude, maxDistance } = req.query;

      // Validate input
      if (!latitude || !longitude) {
        return res.status(400).json({ error: "Missing latitude or longitude" });
      }

      const userLat = parseFloat(latitude as string);
      const userLon = parseFloat(longitude as string);
      const maxDistanceKm = maxDistance ? parseFloat(maxDistance as string) : 15; // Default 15km radius

      if (!validCoordinates(userLat,userLon) || !Number.isFinite(maxDistanceKm) || maxDistanceKm<0) {
        return res.status(400).json({ error: "Invalid coordinates or distance" });
      }

      const allChefs = await storage.getChefs(true);

      // Calculate distance to each chef and filter
      type ChefWithDistance = (typeof allChefs[0]) & { distanceFromUser?: number };

      const chefsWithDistance: ChefWithDistance[] = allChefs.filter(chef=>validCoordinates(chef.latitude,chef.longitude)).map(chef => {
        // Haversine formula to calculate distance
        const R = 6371; // Earth's radius in km
        const lat1 = userLat * (Math.PI / 180);
        const lat2 = chef.latitude * (Math.PI / 180);
        const deltaLat = (chef.latitude - userLat) * (Math.PI / 180);
        const deltaLon = (chef.longitude - userLon) * (Math.PI / 180);

        const a = Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
          Math.cos(lat1) * Math.cos(lat2) *
          Math.sin(deltaLon / 2) * Math.sin(deltaLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const distance = R * c;

        return {
          ...chef,
          distanceFromUser: parseFloat(distance.toFixed(2))
        } as ChefWithDistance;
      });

      // Filter chefs within max delivery distance
      const maxDeliveryDistance = (chef: ChefWithDistance) => {
        const chefMaxDistance = (chef as any).maxDeliveryDistanceKm || 5;
        return (chef.distanceFromUser || 0) <= chefMaxDistance;
      };

      const nearbyChefs = chefsWithDistance
        .filter(chef => maxDeliveryDistance(chef))
        .sort((a, b) => (a.distanceFromUser || 0) - (b.distanceFromUser || 0));

      // ✅ Add calculated status to each chef
      const chefsWithStatus = nearbyChefs.map((chef) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...publicChefView(chef),
          distanceFromUser: chef.distanceFromUser == null ? undefined : Math.round(chef.distanceFromUser * 2) / 2,
          isCurrentlyOpen: status.isCurrentlyOpen,
          currentScheduleStatus: status.reason,
          nextOpeningTime: status.nextOpeningTime,
          currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt
        };
      });

      res.json(chefsWithStatus);
    } catch (error) {
      console.error("❌ Error fetching chefs by location:", error);
      res.status(500).json({ message: "Failed to fetch nearby chefs" });
    }
  });

  // ============================================
  // Get chefs by pincode - Filter chefs serving the given pincode
  // ============================================
  app.get("/api/chefs/by-pincode/:pincode", async (req, res) => {
    try {
      const { pincode } = req.params;

      // Validate pincode format
      if (!pincode || !/^\d{5,6}$/.test(pincode)) {
        return res.status(400).json({ error: "Invalid pincode format. Must be 5-6 digits." });
      }
      if ((await ordinaryDeliveryPricing()).rateScope === "global") {
        const areas = await storage.getAllDeliveryAreas();
        if (!areas.some(area => area.isActive && configuredDeliveryPincodes(area.pincodes).includes(pincode))) return res.json([]);
      }

      const allChefs = await storage.getChefs(true);


      // Filter chefs that serve this pincode
      const chefsServingPincode = allChefs.filter(chef => {
        // Check if chef's servicePincodes includes this pincode
        const servicePincodes = (chef.servicePincodes || []) as string[];
        const servesThisPincode = servicePincodes.includes(pincode);

        if (servesThisPincode) {
          console.log(`   ✅ ${(chef as any).name} serves pincode ${pincode}`);
        }

        return servesThisPincode;
      });

      console.log(`   Found ${chefsServingPincode.length} chef(s) serving pincode ${pincode}`);
      console.log('');

      // ✅ Add calculated status to each chef
      const chefsWithStatus = chefsServingPincode.map((chef: any) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...publicChefView(chef),
          isCurrentlyOpen: status.isCurrentlyOpen,
          currentScheduleStatus: status.reason,
          nextOpeningTime: status.nextOpeningTime,
          currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt
        };
      });

      res.json(chefsWithStatus);
    } catch (error) {
      console.error("❌ Error fetching chefs by pincode:", error);
      res.status(500).json({ message: "Failed to fetch chefs for pincode" });
    }
  });

  // ============================================
  // PHASE 1.1: Reverse geocoding - Detect area from GPS coordinates
  // ============================================
  app.get("/api/areas/by-coordinates", async (req, res) => {
    try {
      const { latitude, longitude } = req.query;

      if (!latitude || !longitude) {
        return res.status(400).json({ error: "Missing latitude or longitude" });
      }

      const lat = parseFloat(latitude as string);
      const lon = parseFloat(longitude as string);

      // Validate coordinates
      if (isNaN(lat) || isNaN(lon)) {
        return res.status(400).json({ error: "Invalid coordinates" });
      }

      const allChefs = await storage.getChefs(true);

      // Get all unique areas and their center points
      const areaMap = new Map<string, { count: number; totalLat: number; totalLon: number }>();

      allChefs.forEach(chef => {
        const area = (chef as any).addressArea || (chef as any).address_area;
        if (area) {
          const existing = areaMap.get(area) || { count: 0, totalLat: 0, totalLon: 0 };
          existing.count++;
          existing.totalLat += chef.latitude; // Default to Kurla West
          existing.totalLon += chef.longitude;
          areaMap.set(area, existing);
        }
      });

      // Calculate center point for each area
      const areas: Array<{ name: string; centerLat: number; centerLon: number }> = [];
      areaMap.forEach((data, area) => {
        areas.push({
          name: area,
          centerLat: Number((data.totalLat / data.count).toFixed(2)),
          centerLon: Number((data.totalLon / data.count).toFixed(2)),
        });
      });

      // Find closest area
      let closestArea: { name: string; centerLat: number; centerLon: number } | null = null;
      let closestDistance = Infinity;

      areas.forEach((area) => {
        // Haversine distance calculation
        const dLat = (area.centerLat - lat) * Math.PI / 180;
        const dLon = (area.centerLon - lon) * Math.PI / 180;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat * Math.PI / 180) * Math.cos(area.centerLat * Math.PI / 180) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const distance = 6371 * c; // Earth radius in km

        if (distance < closestDistance) {
          closestDistance = distance;
          closestArea = area;
        }
      });

      if (!closestArea) {
        return res.json({ area: null, distance: null, confidence: "none" });
      }

      // High confidence if within 5km, low confidence otherwise
      const confidence = closestDistance < 5 ? "high" : "low";

      const areaName = (closestArea as any).name;
      console.log(`📍 [AREA DETECTION] Coordinates (${lat.toFixed(2)}, ${lon.toFixed(2)}) → Area: ${areaName} (${closestDistance.toFixed(2)}km, ${confidence})`);

      res.json({
        area: areaName,
        distance: closestDistance,
        confidence,
      });
    } catch (error) {
      console.error("❌ Error detecting area from coordinates:", error);
      res.status(500).json({ error: "Failed to detect area" });
    }
  });

  // ============================================
  // PHASE 1.2: Get all available delivery areas
  // ============================================
  app.get("/api/areas", async (req, res) => {
    try {
      const allChefs = await storage.getChefs(true);

      // Build a map of area → averaged center coordinates (from actual chef locations)
      const areaMap = new Map<string, { totalLat: number; totalLon: number; count: number }>();

      allChefs.forEach(chef => {
        const area = ((chef as any).addressArea || (chef as any).address_area)?.trim();
        if (!area) return;

        const lat = typeof chef.latitude === 'number' ? chef.latitude : parseFloat(String(chef.latitude));
        const lon = typeof chef.longitude === 'number' ? chef.longitude : parseFloat(String(chef.longitude));

        // Only accumulate valid coordinates
        if (!isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0) {
          const existing = areaMap.get(area) || { totalLat: 0, totalLon: 0, count: 0 };
          existing.totalLat += lat;
          existing.totalLon += lon;
          existing.count++;
          areaMap.set(area, existing);
        } else if (!areaMap.has(area)) {
          // Area exists but chef has no coordinates — add placeholder so area still appears
          areaMap.set(area, { totalLat: 0, totalLon: 0, count: 0 });
        }
      });

      // Convert to sorted array with averaged coordinates
      const areaList = Array.from(areaMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, data]) => ({
          name,
          // Use averaged chef coordinates for this area; 0/0 count means no coordinates available
          latitude: data.count > 0 ? Number((data.totalLat / data.count).toFixed(2)) : null,
          longitude: data.count > 0 ? Number((data.totalLon / data.count).toFixed(2)) : null,
        }));

      console.log(`📍 [AREAS LIST] Returning ${areaList.length} areas: ${areaList.map(a => a.name).join(", ")}`);

      res.json(areaList);
    } catch (error) {
      console.error("❌ Error fetching areas:", error);
      res.status(500).json({ error: "Failed to fetch areas" });
    }
  });

  // Get specific chef by ID
  app.get("/api/chefs/:chefId", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.vary("Authorization");
    try {
      const { chefId } = req.params;

      // Prevent matching with category endpoint - check if it looks like a chef ID
      // Chef IDs typically contain "chef" or are nanoid/uuid format
      // Category IDs are like "cat-roti", "cat-lunch" etc.
      if (!chefId || chefId.startsWith('cat-')) {
        // This looks like a category ID, not a chef ID
        const chefs = await storage.getChefsByCategory(chefId, true);
        
        // ✅ Add calculated status to each chef
        const chefsWithStatus = chefs.map((chef: any) => {
          const config = buildRestaurantConfig(chef);
          const status = calculateRestaurantStatus(config);
          return {
            ...publicChefView(chef),
            isCurrentlyOpen: status.isCurrentlyOpen,
            currentScheduleStatus: status.reason,
            nextOpeningTime: status.nextOpeningTime,
            currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
            effectiveMode: chef.fulfillmentMode || 'both'
          };
        });
        return res.json(chefsWithStatus);
      }

      const header = req.get("Authorization");
      const rider = header?.startsWith("Bearer ") ? await authorizeDeliveryToken(header.slice(7)) : null;
      const assignedPickup = rider && await riderHasPickupAtChef(rider.deliveryId, chefId);
      const chef = await storage.getChefById(chefId, !assignedPickup);
      if (!chef) {
        return res.status(404).json({ message: "Chef not found" });
      }

      // ✅ Add calculated status
      const config = buildRestaurantConfig(chef);
      const status = calculateRestaurantStatus(config);
      const chefWithStatus = {
        ...publicChefView(chef),
        isCurrentlyOpen: status.isCurrentlyOpen,
        currentScheduleStatus: status.reason,
        nextOpeningTime: status.nextOpeningTime,
        currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
        effectiveMode: chef.fulfillmentMode || 'both'
      };

      // Installed Rider clients use their existing session for this kitchen lookup.
      const pickup = assignedPickup ? riderPickupView(chef) : null;
      res.json(pickup ? { ...chefWithStatus, ...pickup } : chefWithStatus);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch chef" });
    }
  });

  app.post("/api/chefs/:chefId/delivery-coverage", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { latitude, longitude, pincode } = req.body ?? {};
    if (!validCoordinates(latitude, longitude) || typeof pincode !== "string" || !/^\d{6}$/.test(pincode)) {
      return res.status(400).json({ message: "Choose a valid delivery pin and pincode." });
    }
    try {
      const chef = await storage.getChefById(req.params.chefId, true);
      if (!chef || !validCoordinates(chef.latitude, chef.longitude)) {
        return res.status(404).json({ message: "Kitchen delivery location is unavailable." });
      }
      if (chef.servicePincodes?.length && !chef.servicePincodes.includes(pincode)) {
        return res.status(422).json({ message: "This kitchen does not deliver to your pincode." });
      }
      const distance = distanceBetweenPoints(latitude, longitude, chef.latitude, chef.longitude);
      if (distance > (chef.maxDeliveryDistanceKm ?? 5)) {
        return res.status(422).json({ message: "This point is outside your kitchen’s delivery area. Move the pin or choose another kitchen." });
      }
      if ((await ordinaryDeliveryPricing()).rateScope === "global") await checkOrdinaryDeliveryCoverage(chef,pincode,distance);
      return res.json({ distance: Math.round(distance * 2) / 2 });
    } catch (error) {
      if (error instanceof BillingError) return res.status(422).json({ code: error.code, message: error.message });
      return res.status(503).json({ message: "Delivery coverage is temporarily unavailable." });
    }
  });
  // Calculate delivery fee based on distance (using admin settings)
  app.post("/api/calculate-delivery", async (req, res) => {
    try {
      const { latitude, longitude, chefId, subtotal = 0, addressPincode, pincode = addressPincode } = req.body;
      const pricingVersion = ordinaryDeliveryPricingVersion();

      if (pricingVersion === 1 && (!latitude || !longitude)) {
        res.status(400).json({ message: "Latitude and longitude are required" });
        return;
      }

      // Get chef location (REQUIRED - no hardcoded defaults)
      if (!chefId) {
        res.status(400).json({ message: "Chef ID is required to calculate delivery fee" });
        return;
      }

      const fetchedChef = await storage.getChefById(chefId, true);
      if (!fetchedChef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      if (pricingVersion === 2) {
        res.setHeader("Cache-Control", "no-store");
        const estimate = await estimateOrdinaryDelivery(latitude, longitude, pincode, fetchedChef);
        return res.json({ ...estimate, estimatedTime: Math.ceil(estimate.distance * 2 + 15) });
      }
      if (fetchedChef.latitude === null || fetchedChef.latitude === undefined ||
          fetchedChef.longitude === null || fetchedChef.longitude === undefined) {
        res.status(400).json({ message: "Chef location coordinates not configured" });
        return;
      }

      const chefLat = fetchedChef.latitude;
      const chefLon = fetchedChef.longitude;
      const chefForCalc = fetchedChef;

      // Import delivery utilities
      const { calculateDistance, calculateDelivery } = await import("@shared/deliveryUtils");

      // Calculate distance
      const distance = calculateDistance(latitude, longitude, chefLat, chefLon);

      // Get admin delivery settings
      const deliverySettingsRaw = await storage.getDeliverySettings();

      // Map null minOrderAmount to undefined for type compatibility
      const deliverySettings = deliverySettingsRaw.map(setting => ({
        ...setting,
        minOrderAmount: setting.minOrderAmount ?? undefined
      }));

      // Fetch admin-configured distance multiplier
      let roadDistanceMultiplier = 1.5;
      try {
        const paymentSettingsData = await db.query.paymentSettings.findFirst();
        if (paymentSettingsData) {
          const enabled = (paymentSettingsData as any).enableRoadDistanceMultiplier;
          const dbMultiplier = (paymentSettingsData as any).roadDistanceMultiplier;
          if (enabled === false) {
            roadDistanceMultiplier = 1.0;
          } else if (dbMultiplier) {
            roadDistanceMultiplier = parseFloat(dbMultiplier as any);
          }
        }
      } catch (err) {
        console.warn(`[DISTANCE-MULTIPLIER] Could not fetch admin settings:`, err);
      }

      // Calculate delivery fee using admin settings, applying chef-specific threshold
      const deliveryCalc = calculateDelivery(distance, subtotal, deliverySettings, roadDistanceMultiplier, chefForCalc?.freeDeliveryThreshold ?? 0, typeof pincode === "string" ? pincode : undefined);
      if (deliveryCalc.pricingConflict) return res.status(503).json({ message: "Delivery rates overlap for this address." });

      res.json({
        distance,
        deliveryPricingVersion: pricingVersion,
        deliveryFee: deliveryCalc.deliveryFee,
        deliveryRangeName: deliveryCalc.deliveryRangeName,
        freeDeliveryEligible: deliveryCalc.freeDeliveryEligible,
        amountForFreeDelivery: deliveryCalc.amountForFreeDelivery,
        estimatedTime: Math.ceil(distance * 2 + 15)
      });
    } catch (error) {
      if (error instanceof BillingError) return billingFailure(res, error);
      console.error("Error calculating delivery:", error);
      res.status(500).json({ message: "Failed to calculate delivery" });
    }
  });

  // Get all subscription plans (public access)
  app.get("/api/subscription-plans", async (_req, res) => {
    try {
      const plans = await storage.getSubscriptionPlans();
      res.json(plans);
    } catch (error) {
      console.error("Error fetching subscription plans:", error);
      res.status(500).json({ message: "Failed to fetch subscription plans" });
    }
  });

  // Public route to fetch active promotional banners
  app.get("/api/promotional-banners", async (_req, res) => {
    try {
      const banners = await storage.getActivePromotionalBanners();
      res.json(banners);
    } catch (error) {
      console.error("Error fetching promotional banners:", error);
      res.status(500).json({ message: "Failed to fetch promotional banners" });
    }
  });

  // Compatibility endpoint for the Web subscription form.
  app.post("/api/subscriptions/public", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const {
        customerName,
        phone,
        email,
        address,
        latitude,
        longitude,
        planId,
        deliveryTime = DEFAULT_DELIVERY_TIME,
        deliverySlotId,
        durationDays = 30
      } = req.body;

      // Validate required fields
      if (!customerName || !phone) {
        res.status(400).json({ message: "Customer name and phone are required" });
        return;
      }

      if (!planId) {
        res.status(400).json({ message: "Plan ID is required" });
        return;
      }

      // Validate phone format (10 digits)
      const sanitizedPhone = phone.trim().replace(/\s+/g, '');
      if (!/^\d{10}$/.test(sanitizedPhone)) {
        res.status(400).json({ message: "Valid 10-digit phone number is required" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      // Check for duplicate subscription (for guest subscriptions)
      const existingGuestUser = await storage.getUser(req.authenticatedUser!.userId);
      if (!existingGuestUser || normalizeCustomerPhone(existingGuestUser.phone) !== sanitizedPhone) {
        return res.status(403).json({ message: "Use the mobile number verified on your account." });
      }
      if (existingGuestUser) {
        const allGuestSubs = await storage.getSubscriptions();
        const guestSubscriptions = allGuestSubs.filter((s: any) => s.userId === existingGuestUser.id);
        const hasDuplicateSubscription = guestSubscriptions?.some(
          (sub: any) => sub.planId === planId && sub.status !== SUBSCRIPTION_STATUS.EXPIRED && sub.status !== SUBSCRIPTION_STATUS.CANCELLED
        );
        if (hasDuplicateSubscription) {
          res.status(409).json({
            message: "You already have an active subscription to this plan",
            code: "DUPLICATE_SUBSCRIPTION",
            existingSubscriptionId: guestSubscriptions?.find((s: any) => s.planId === planId)?.id
          });
          return;
        }
      }

      // Auto-calculate durationDays based on plan frequency if using default value
      let calculatedDurationDays = durationDays;
      if (durationDays === 30) { // Using default - adjust based on frequency
        if (plan.frequency === "weekly") {
          calculatedDurationDays = 7;
        } else if (plan.frequency === "monthly") {
          calculatedDurationDays = 30;
        } else if (plan.frequency === "daily") {
          calculatedDurationDays = 1;
        }
      }

      // Get category to check if it's Roti
      const category = await storage.getCategoryById(plan.categoryId);
      const isRotiCategory = category?.name?.toLowerCase() === 'roti' ||
        category?.name?.toLowerCase().includes('roti');

      // Validate: If subscription is for Roti category, deliverySlotId is required
      if (isRotiCategory && !deliverySlotId) {
        res.status(400).json({
          message: "Delivery time slot is required for Roti category subscriptions",
          requiresDeliverySlot: true,
          categoryName: category?.name
        });
        return;
      }

      // Roti category slot requirement is already validated above.
      // We do NOT validate cutoff for subscriptions here because subscriptions naturally
      // start on the next available delivery date, which is handled below.

      const user = existingGuestUser;

      // Create the subscription
      const now = new Date();
      let nextDelivery = new Date(now);
      let finalDeliveryTime = deliveryTime; // Start with provided delivery time

      // If this is a slot-based subscription, calculate the correct next delivery date AND time
      if (deliverySlotId) {
        const slot = await storage.getDeliveryTimeSlot(deliverySlotId);
        if (slot) {
          // ✅ FIX: Force next day for subscription creation (never same-day delivery)
          const cutoffInfo = computeSlotCutoffInfo(slot, true);
          nextDelivery = new Date(cutoffInfo.nextAvailableDate);
          finalDeliveryTime = slot.startTime; // Extract time from slot (e.g., "20:00" for 8PM)
          console.log(`📅 Subscription next delivery date set from slot: ${nextDelivery.toISOString()}, time: ${finalDeliveryTime}`);
        } else {
          // Fallback if slot not found
          nextDelivery.setDate(nextDelivery.getDate() + 1);
        }
      } else {
        // Non-slot subscriptions default to tomorrow
        nextDelivery.setDate(nextDelivery.getDate() + 1);
      }

      const endDate = new Date(now);
      endDate.setDate(endDate.getDate() + calculatedDurationDays);

      // ✅ Calculate total deliveries based on frequency and duration
      const deliveryDays = plan.deliveryDays as string[];
      const totalDeliveries = calculateTotalDeliveries(plan.frequency, deliveryDays, calculatedDurationDays, now);

      const subscriptionData: any = {
        userId: user.id,
        planId,
        chefId: null,
        chefAssignedAt: null,
        deliverySlotId: deliverySlotId || null,
        customerName: user.name || customerName.trim(),
        phone: user.phone || sanitizedPhone,
        email: user.email || (email ? email.trim().toLowerCase() : null),
        // ✅ FIX: Handle both address objects and strings
        address: user.address || (address
          ? typeof address === 'object'
            ? JSON.stringify(address)
            : address.trim()
          : null),
        status: SUBSCRIPTION_STATUS.PENDING,
        startDate: now,
        endDate,
        nextDeliveryDate: nextDelivery,
        nextDeliveryTime: finalDeliveryTime,
        customItems: null,
        remainingDeliveries: totalDeliveries,
        totalDeliveries,
        isPaid: false,
        paymentTransactionId: null,
        originalPrice: plan.price,
        discountAmount: 0,
        walletAmountUsed: 0,
        couponCode: null,
        couponDiscount: 0,
        finalAmount: plan.price,
        paymentNotes: null,
        lastDeliveryDate: null,
        deliveryHistory: [],
        pauseStartDate: null,
        pauseResumeDate: null,
      };

      const subscription = await storage.createSubscription(subscriptionData);

      console.log(`✅ Public subscription created: ${subscription.id} for user ${user.id}`);

      // ✅ Generate delivery logs upfront for all plan frequencies
      // Start from nextDelivery (tomorrow), not from now (today)
      await generateSubscriptionDeliveryLogs(subscription, plan, nextDelivery, endDate, finalDeliveryTime);

      // ✅ FIX: Verify nextDeliveryDate matches the first generated log for public subscriptions
      const publicSubLogs = await storage.getSubscriptionDeliveryLogs(subscription.id);
      if (publicSubLogs && publicSubLogs.length > 0) {
        const firstLog = publicSubLogs.sort((a, b) =>
          new Date(a.date).getTime() - new Date(b.date).getTime()
        )[0];
        const firstLogDate = new Date(firstLog.date);
        firstLogDate.setHours(0, 0, 0, 0);
        const currentNextDeliveryDate = new Date(subscription.nextDeliveryDate);
        currentNextDeliveryDate.setHours(0, 0, 0, 0);
        if (firstLogDate.getTime() !== currentNextDeliveryDate.getTime()) {
          await storage.updateSubscription(subscription.id, { nextDeliveryDate: firstLog.date });
          console.log(`✅ Corrected public subscription nextDeliveryDate to match first log`);
        }
      }

      // ✅ UPDATE USER PROFILE WITH ADDRESS - enables pre-fill for next subscription
      if (subscriptionData.address) {
        try {
          await storage.updateUser(user.id, {
            address: subscriptionData.address,
          });
          console.log(`[PUBLIC-SUB] ✅ Updated user profile with subscription address`);
        } catch (updateError: any) {
          console.warn(`[PUBLIC-SUB] ⚠️ Failed to update user address in profile:`, updateError.message);
          // Don't fail the subscription creation if profile update fails
        }
      }

      // Broadcast new subscription notification to admin
      broadcastNewSubscriptionToAdmin(subscription, plan.name);

      res.status(201).json({
        subscription: {
          ...subscription,
          frequency: plan.frequency,  // ✅ Include frequency for frontend use
        },
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          address: user.address,
        },
      });
    } catch (error: any) {
      console.error("Error creating public subscription:", error);
      res.status(500).json({ message: error.message || "Failed to create subscription" });
    }
  });

  app.get("/api/users/exists", (_req, res) => {
    res.status(410).json({ message: "Verify your mobile number to sign in." });
  });

  // Helper to safely convert Date to ISO string
  const toISOStringOrNull = (date: any, fieldName: string = "unknown"): string | null => {
    try {
      console.log(`[ISO-CONVERT] Converting ${fieldName}: type=${typeof date}`);

      if (!date) {
        console.log(`[ISO-CONVERT] ${fieldName} is null/empty, returning null`);
        return null;
      }

      // Handle Date objects
      if (date instanceof Date) {
        // FIRST CHECK: Validate the Date object itself is valid before calling toISOString
        const timeValue = date.getTime();
        console.log(`[ISO-CONVERT] ${fieldName} - getTime(): ${timeValue}, isNaN: ${isNaN(timeValue)}`);

        if (isNaN(timeValue)) {
          console.warn(`[ISO-CONVERT] ${fieldName} - INVALID DATE OBJECT (getTime returned NaN), returning null`);
          return null;
        }

        // NOW it's safe to call toISOString
        const isoStr = date.toISOString();
        console.log(`[ISO-CONVERT] ${fieldName} - toISOString succeeded: ${isoStr}`);

        const parsedDate = new Date(isoStr);
        const year = parsedDate.getFullYear();
        console.log(`[ISO-CONVERT] ${fieldName} - Parsed year: ${year}`);

        // CRITICAL: Reject epoch dates (1970) and dates outside acceptable range
        if (year < 1980 || year > 2100) {
          if (year === 1970) {
            console.error(`[ISO-CONVERT] ${fieldName} - EPOCH DATE DETECTED (1970)! This indicates a database issue. Returning null to prevent frontend errors.`);
            console.error(`  Time value: ${timeValue}, ISO: ${isoStr}`);
          } else {
            console.warn(`[ISO-CONVERT] ${fieldName} - INVALID YEAR: ${year}, returning null`);
          }
          return null;
        }
        return isoStr;
      }

      // Handle ISO strings
      if (typeof date === 'string') {
        console.log(`[ISO-CONVERT] ${fieldName} is string: "${date}"`);
        const parsed = new Date(date);
        const time = parsed.getTime();
        console.log(`[ISO-CONVERT] ${fieldName} - Parsed string, getTime(): ${time}, year: ${parsed.getFullYear()}`);

        if (isNaN(time)) {
          console.warn(`[ISO-CONVERT] ${fieldName} - Invalid date string, returning null`);
          return null;
        }

        const year = parsed.getFullYear();
        if (year < 1980 || year > 2100) {
          console.warn(`[ISO-CONVERT] ${fieldName} - Invalid year: ${year}, returning null`);
          return null;
        }

        return date;
      }

      console.log(`[ISO-CONVERT] ${fieldName} - Unhandled type, returning null`);
      return null;
    } catch (e) {
      console.error(`[ISO-CONVERT] Error converting ${fieldName}: type=${typeof date}, error:`, e);
      return null;
    }
  };

  // Get user's subscriptions
  app.get("/api/subscriptions", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const allSubscriptions = await storage.getSubscriptions();
      const filteredByUserId = allSubscriptions.filter(s => s.userId === userId);
      
      const userSubscriptions = [];
      for (const s of filteredByUserId) {
        const plan = await storage.getSubscriptionPlan(s.planId);
        const isCustom = plan?.sectionName === "Custom Subscriptions";
        
        if (isCustom && !s.isPaid && s.status !== "active") {
          // Skip unpaid custom subscriptions from active subscriptions list
          continue;
        }
        userSubscriptions.push(s);
      }

      // Serialize timestamps to ISO strings for proper frontend handling
      const serialized = userSubscriptions.map(s => {
        try {
          console.log(`\n[SERIALIZE-SUB] ===== Starting serialization for ${s.id} =====`);
          const result = {
            ...s,
            startDate: toISOStringOrNull(s.startDate, `${s.id}.startDate`),
            endDate: toISOStringOrNull(s.endDate, `${s.id}.endDate`),
            nextDeliveryDate: toISOStringOrNull(s.nextDeliveryDate, `${s.id}.nextDeliveryDate`),
            lastDeliveryDate: toISOStringOrNull(s.lastDeliveryDate, `${s.id}.lastDeliveryDate`),
            chefAssignedAt: toISOStringOrNull(s.chefAssignedAt, `${s.id}.chefAssignedAt`),
            pauseStartDate: toISOStringOrNull(s.pauseStartDate, `${s.id}.pauseStartDate`),
            pauseResumeDate: toISOStringOrNull(s.pauseResumeDate, `${s.id}.pauseResumeDate`),
            createdAt: toISOStringOrNull(s.createdAt, `${s.id}.createdAt`),
            updatedAt: toISOStringOrNull(s.updatedAt, `${s.id}.updatedAt`),
          };
          console.log(`[SERIALIZE-SUB] Completed serialization for ${s.id}`);
          console.log(`[SERIALIZE-SUB] Final nextDeliveryDate for ${s.id}: ${result.nextDeliveryDate}`);
          return result;
        } catch (e) {
          console.error(`[SERIALIZE-SUB] Error serializing subscription ${s.id}:`, e);
          console.error('Subscription data:', {
            id: s.id,
            startDate: s.startDate,
            endDate: s.endDate,
            nextDeliveryDate: s.nextDeliveryDate,
            lastDeliveryDate: s.lastDeliveryDate,
            chefAssignedAt: s.chefAssignedAt,
            pauseStartDate: s.pauseStartDate,
            pauseResumeDate: s.pauseResumeDate,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
          });
          throw e;
        }
      });

      console.log(`[SUBSCRIPTIONS] Returning ${serialized.length} subscriptions for user ${userId}`);

      // Log each subscription's nextDeliveryDate for debugging
      serialized.forEach((sub: any) => {
        if (sub.nextDeliveryDate === null) {
          console.log(`[SUB-GET] ${sub.id}: nextDeliveryDate is NULL after serialization`);
        } else {
          const date = new Date(sub.nextDeliveryDate);
          const year = date.getFullYear();
          if (year === 1970) {
            console.warn(`[SUB-GET] ${sub.id}: nextDeliveryDate is 1970! Raw value: ${sub.nextDeliveryDate}`);
          } else {
            console.log(`[SUB-GET] ${sub.id}: nextDeliveryDate = ${sub.nextDeliveryDate}, year = ${year}`);
          }
        }
      });

      res.json(serialized);
    } catch (error) {
      console.error("Error fetching user subscriptions:", error);
      res.status(500).json({ message: "Failed to fetch subscriptions" });
    }
  });

  // GET price per roti setting
  app.get("/api/custom-subscription/price-per-roti", async (req, res) => {
    try {
      const priceStr = await storage.getAdminSetting("price_per_roti");
      const price = priceStr ? parseInt(priceStr, 10) : 8;
      res.json({ pricePerRoti: price });
    } catch (error: any) {
      console.error("Error fetching price per roti:", error);
      res.status(500).json({ message: error.message || "Failed to fetch price per roti" });
    }
  });

  // Submit custom subscription request
  app.post("/api/custom-subscription/request", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const user = await storage.getUser(userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      const body = req.body;
      const parsed = insertCustomSubscriptionRequestSchema.safeParse({
        ...body,
        userId,
        customerName: user.name,
        phone: user.phone,
        email: user.email || null,
      });

      if (!parsed.success) {
        res.status(400).json({ message: parsed.error.errors[0]?.message || "Invalid input" });
        return;
      }

      // Check slot exists if provided
      if (parsed.data.deliverySlotId) {
        const slot = await storage.getDeliveryTimeSlot(parsed.data.deliverySlotId);
        if (!slot) {
          res.status(404).json({ message: "Delivery time slot not found" });
          return;
        }
      }

      const created = await storage.createCustomSubscriptionRequest(parsed.data);

      // Broadcast to admin via WebSocket
      const { broadcastNewCustomRequest } = await import("./websocket");
      broadcastNewCustomRequest(created);

      res.status(201).json(created);
    } catch (error: any) {
      console.error("Error creating custom subscription request:", error);
      res.status(500).json({ message: error.message || "Failed to create custom subscription request" });
    }
  });

  // Compatibility endpoint for the Web custom subscription form.
  app.post("/api/custom-subscription/request/public", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const {
        customerName,
        phone,
        email,
        latitude,
        longitude,
        ...requestPayload
      } = req.body;

      if (!customerName || !phone) {
        res.status(400).json({ message: "Customer name and phone are required" });
        return;
      }

      // Validate phone format (10 digits)
      const sanitizedPhone = phone.trim().replace(/\s+/g, '');
      if (!/^\d{10}$/.test(sanitizedPhone)) {
        res.status(400).json({ message: "Valid 10-digit phone number is required" });
        return;
      }

      const user = await storage.getUser(req.authenticatedUser!.userId);
      if (!user || normalizeCustomerPhone(user.phone) !== sanitizedPhone) {
        return res.status(403).json({ message: "Use the mobile number verified on your account." });
      }

      const parsed = insertCustomSubscriptionRequestSchema.safeParse({
        ...requestPayload,
        userId: user.id,
        customerName: user.name,
        phone: user.phone,
        email: user.email || null,
      });

      if (!parsed.success) {
        res.status(400).json({ message: parsed.error.errors[0]?.message || "Invalid input" });
        return;
      }

      // Check slot exists if provided
      if (parsed.data.deliverySlotId) {
        const slot = await storage.getDeliveryTimeSlot(parsed.data.deliverySlotId);
        if (!slot) {
          res.status(404).json({ message: "Delivery time slot not found" });
          return;
        }
      }

      const created = await storage.createCustomSubscriptionRequest(parsed.data);

      // Broadcast to admin via WebSocket
      const { broadcastNewCustomRequest } = await import("./websocket");
      broadcastNewCustomRequest(created);

      res.status(201).json({
        request: created,
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          address: user.address,
        },
      });
    } catch (error: any) {
      console.error("Error creating public custom subscription request:", error);
      res.status(500).json({ message: error.message || "Failed to submit request" });
    }
  });

  // GET user's custom subscription requests
  app.get("/api/custom-subscription/requests", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const requests = await storage.getCustomSubscriptionRequestsByUserId(userId);
      res.json(requests);
    } catch (error: any) {
      console.error("Error fetching custom subscription requests:", error);
      res.status(500).json({ message: error.message || "Failed to fetch custom subscription requests" });
    }
  });

  // Create a subscription
  app.post("/api/subscriptions", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const {
        planId,
        deliveryTime = DEFAULT_DELIVERY_TIME,
        deliverySlotId,
        durationDays = 30,
        address,
        latitude,
        longitude
      } = req.body;

      if (!planId) {
        res.status(400).json({ message: "Plan ID is required" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      // Check for duplicate subscription to same plan
      const allSubscriptions = await storage.getSubscriptions();
      const userSubs = allSubscriptions.filter((s: any) => s.userId === userId);
      const hasDuplicateSubscription = userSubs?.some(
        (sub: any) => sub.planId === planId && sub.status !== SUBSCRIPTION_STATUS.EXPIRED && sub.status !== SUBSCRIPTION_STATUS.CANCELLED
      );
      if (hasDuplicateSubscription) {
        res.status(409).json({
          message: "You already have an active subscription to this plan",
          code: "DUPLICATE_SUBSCRIPTION",
          existingSubscriptionId: userSubs?.find((s: any) => s.planId === planId)?.id
        });
        return;
      }

      // Auto-calculate durationDays based on plan frequency if using default value
      let calculatedDurationDays = durationDays;
      if (durationDays === 30) { // Using default - adjust based on frequency
        if (plan.frequency === "weekly") {
          calculatedDurationDays = 7;
        } else if (plan.frequency === "monthly") {
          calculatedDurationDays = 30;
        } else if (plan.frequency === "daily") {
          calculatedDurationDays = 1;
        }
      }

      // Get category to check if it's Roti
      const category = await storage.getCategoryById(plan.categoryId);
      const isRotiCategory = category?.name?.toLowerCase() === 'roti' ||
        category?.name?.toLowerCase().includes('roti');

      // Validate: If subscription is for Roti category, deliverySlotId is required
      if (isRotiCategory && !deliverySlotId) {
        res.status(400).json({
          message: "Delivery time slot is required for Roti category subscriptions",
          requiresDeliverySlot: true,
          categoryName: category?.name
        });
        return;
      }

      const user = await storage.getUser(userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      const now = new Date();
      let nextDelivery = new Date(now);
      let finalDeliveryTime = deliveryTime; // Start with provided delivery time

      console.log(`\n[SUB-CREATE] ===== STARTING SUBSCRIPTION CREATION =====`);
      console.log(`[SUB-CREATE] planId: ${planId}, deliverySlotId: ${deliverySlotId}, deliveryTime: ${deliveryTime}`);
      console.log(`[SUB-CREATE] [1] Initial values - now: ${now.toISOString()}, nextDelivery: ${nextDelivery.toISOString()}`);

      // If this is a slot-based subscription, calculate the correct next delivery date AND time
      if (deliverySlotId) {
        console.log(`[SUB-CREATE] [2] Slot ID provided: ${deliverySlotId}`);
        const slot = await storage.getDeliveryTimeSlot(deliverySlotId);
        console.log(`[SUB-CREATE] [3] Slot lookup result: ${slot ? 'FOUND' : 'NOT FOUND'}`);
        if (slot) {
          console.log(`[SUB-CREATE] [4] Slot details - id: ${slot.id}, startTime: ${slot.startTime}`);
          // ✅ FIX: Force next day for subscription creation (never same-day delivery)
          const cutoffInfo = computeSlotCutoffInfo(slot, true);
          console.log(`[SUB-CREATE] [5] Cutoff info computed - nextAvailableDate: ${cutoffInfo.nextAvailableDate.toISOString()}`);
          nextDelivery = new Date(cutoffInfo.nextAvailableDate);
          finalDeliveryTime = slot.startTime; // Extract time from slot (e.g., "20:00" for 8PM)
          console.log(`[SUB-CREATE] [6] Setting nextDelivery from slot - ${nextDelivery.toISOString()}, finalDeliveryTime: ${finalDeliveryTime}`);
          console.log(`📅 Subscription next delivery date set from slot: ${nextDelivery.toISOString()}, time: ${finalDeliveryTime}`);
        } else {
          // Fallback if slot not found
          console.log(`[SUB-CREATE] [4B] Slot not found, using fallback - adding 1 day`);
          nextDelivery.setDate(nextDelivery.getDate() + 1);
          console.log(`[SUB-CREATE] [5B] After fallback - nextDelivery: ${nextDelivery.toISOString()}`);
        }
      } else {
        // Non-slot subscriptions: calculate next actual delivery date based on plan's frequency and deliveryDays
        console.log(`[SUB-CREATE] [2B] No slot ID, calculating next delivery based on plan frequency/days`);
        const deliveryDays = plan.deliveryDays as string[];
        nextDelivery = getNextActualDeliveryDate(now, plan.frequency, deliveryDays);
        console.log(`[SUB-CREATE] [3B] After plan-based calculation - nextDelivery: ${nextDelivery.toISOString()}`);
      }

      console.log(`[SUB-CREATE] [7] Final nextDelivery before validation: ${nextDelivery.toISOString()}, year: ${nextDelivery.getFullYear()}, time: ${nextDelivery.getTime()}`);

      // ✅ CRITICAL FIX: Calculate endDate from nextDelivery, not from now
      // If user subscribes today (now), nextDelivery is tomorrow
      // For 30-day plan: endDate should be nextDelivery + 29 days (not now + 29 days)
      // This ensures logs go from nextDelivery to endDate (exactly 30 days, not 29)
      const endDate = new Date(nextDelivery);
      endDate.setDate(endDate.getDate() + calculatedDurationDays - 1);  // -1 to get exact duration (e.g., 30 days)

      // Calculate total deliveries based on frequency and duration
      const deliveryDays = plan.deliveryDays as string[];
      const totalDeliveries = calculateTotalDeliveries(plan.frequency, deliveryDays, calculatedDurationDays, nextDelivery);

      // VALIDATION: Ensure nextDelivery is valid before saving
      if (!nextDelivery || isNaN(nextDelivery.getTime())) {
        console.error(`[SUB-CREATE] ERROR: Invalid nextDelivery date!`, { nextDelivery, isoString: nextDelivery?.toISOString?.() });
        res.status(400).json({ message: "Invalid delivery date calculation. Please contact support." });
        return;
      }

      const nextDeliveryYear = nextDelivery.getFullYear();
      if (nextDeliveryYear < 1980 || nextDeliveryYear > 2100) {
        console.error(`[SUB-CREATE] ERROR: Invalid year in nextDelivery!`, { nextDelivery: nextDelivery.toISOString(), year: nextDeliveryYear });
        res.status(400).json({ message: "Delivery date is outside valid range. Please try again." });
        return;
      }

      const subscriptionData: any = { // Use a different variable name to avoid conflict
        userId,
        planId,
        chefId: null,
        chefAssignedAt: null,
        deliverySlotId: deliverySlotId || null,
        customerName: user.name || "",
        phone: user.phone || "",
        email: user.email || "",
        // ✅ FIX: Handle both address objects and strings
        // If address is an object (from SubscriptionAddress), serialize to JSON
        // If it's already a string, use as-is
        address: address
          ? typeof address === 'object'
            ? JSON.stringify(address)
            : address.trim()
          : (user.address || ""),
        status: SUBSCRIPTION_STATUS.PENDING, // Start as pending until payment is confirmed
        startDate: now,
        endDate,
        nextDeliveryDate: nextDelivery,
        nextDeliveryTime: finalDeliveryTime,
        customItems: null,
        remainingDeliveries: totalDeliveries,
        totalDeliveries,
        isPaid: false,
        paymentTransactionId: null,
        originalPrice: plan.price,
        discountAmount: 0,
        walletAmountUsed: 0,
        couponCode: null,
        couponDiscount: 0,
        finalAmount: plan.price,
        paymentNotes: null,
        lastDeliveryDate: null,
        deliveryHistory: [],
        pauseStartDate: null,
        pauseResumeDate: null,
      };

      console.log(`[SUB-CREATE] About to save subscription with nextDeliveryDate:`, {
        value: subscriptionData.nextDeliveryDate,
        valueString: String(subscriptionData.nextDeliveryDate),
        isoString: subscriptionData.nextDeliveryDate?.toISOString?.(),
        year: subscriptionData.nextDeliveryDate?.getFullYear?.(),
        time: subscriptionData.nextDeliveryDate?.getTime?.(),
        isDate: subscriptionData.nextDeliveryDate instanceof Date,
      });

      const subscription = await storage.createSubscription(subscriptionData);

      console.log(`[SUB-CREATE] ===== AFTER STORAGE.CREATE =====`);
      console.log(`[SUB-CREATE] Returned subscription nextDeliveryDate:`, {
        value: subscription.nextDeliveryDate,
        type: typeof subscription.nextDeliveryDate,
        valueString: String(subscription.nextDeliveryDate),
        isDate: subscription.nextDeliveryDate instanceof Date,
      });

      if (subscription.nextDeliveryDate instanceof Date) {
        const time = subscription.nextDeliveryDate.getTime();
        const year = subscription.nextDeliveryDate.getFullYear();
        console.log(`[SUB-CREATE] As Date object: getTime()=${time}, getFullYear()=${year}, isNaN=${isNaN(time)}`);
        if (!isNaN(time)) {
          console.log(`[SUB-CREATE] toISOString(): ${subscription.nextDeliveryDate.toISOString()}`);
        } else {
          console.log(`[SUB-CREATE] WARNING: getTime() is NaN - INVALID DATE!`);
        }
      } else if (typeof subscription.nextDeliveryDate === 'string') {
        console.log(`[SUB-CREATE] Is string: "${subscription.nextDeliveryDate}"`);
        const parsed = new Date(subscription.nextDeliveryDate);
        console.log(`[SUB-CREATE] Parsed as Date: getTime()=${parsed.getTime()}, getFullYear()=${parsed.getFullYear()}`);
      } else {
        console.log(`[SUB-CREATE] Unknown type: ${typeof subscription.nextDeliveryDate}`);
      }

      console.log(`✅ Subscription created: ${subscription.id}`);

      // ✅ Generate delivery logs upfront for all plan frequencies
      // Start from nextDelivery (tomorrow), not from now (today)
      await generateSubscriptionDeliveryLogs(subscription, plan, nextDelivery, endDate, finalDeliveryTime);

      // ✅ FIX: Verify nextDeliveryDate matches the first generated log
      // This ensures consistency between subscription.nextDeliveryDate and actual scheduled deliveries
      const allLogs = await storage.getSubscriptionDeliveryLogs(subscription.id);
      if (allLogs && allLogs.length > 0) {
        const firstLog = allLogs.sort((a, b) =>
          new Date(a.date).getTime() - new Date(b.date).getTime()
        )[0];
        const firstLogDate = new Date(firstLog.date);
        firstLogDate.setHours(0, 0, 0, 0);
        const currentNextDeliveryDate = new Date(subscription.nextDeliveryDate);
        currentNextDeliveryDate.setHours(0, 0, 0, 0);
        if (firstLogDate.getTime() !== currentNextDeliveryDate.getTime()) {
          await storage.updateSubscription(subscription.id, { nextDeliveryDate: firstLog.date });
          console.log(`✅ Corrected nextDeliveryDate to match first log`);
        }
      }

      // ✅ UPDATE USER PROFILE WITH ADDRESS - enables pre-fill for next subscription
      // Save the subscription address to user profile so it can be reused
      // for future subscriptions and orders (prevents asking for address repeatedly)
      if (subscriptionData.address) {
        try {
          await storage.updateUser(userId, {
            address: subscriptionData.address,
          });
          console.log(`[SUB-CREATE] ✅ Updated user profile with subscription address`);
        } catch (updateError: any) {
          console.warn(`[SUB-CREATE] ⚠️ Failed to update user address in profile:`, updateError.message);
          // Don't fail the subscription creation if profile update fails
        }
      }

      // Broadcast new subscription notification to admin
      broadcastNewSubscriptionToAdmin(subscription, plan.name);

      // ✅ Include frequency in response for frontend use
      res.status(201).json({
        ...subscription,
        frequency: plan.frequency,
      });
    } catch (error: any) {
      console.error("Error creating subscription:", error);
      res.status(500).json({ message: error.message || "Failed to create subscription" });
    }
  });

  // Pause a subscription with optional date range
  app.post("/api/subscriptions/:id/pause", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      let { pauseStartDate, pauseResumeDate } = req.body;

      // Ensure dates are properly parsed
      if (pauseStartDate) {
        pauseStartDate = new Date(pauseStartDate);
        pauseStartDate.setHours(0, 0, 0, 0);
      } else {
        pauseStartDate = new Date();
        pauseStartDate.setHours(0, 0, 0, 0);
      }

      if (pauseResumeDate) {
        pauseResumeDate = new Date(pauseResumeDate);
        pauseResumeDate.setHours(0, 0, 0, 0);
      }

      // Calculate pause duration in days
      const pauseDurationDays = pauseResumeDate
        ? Math.floor((pauseResumeDate.getTime() - pauseStartDate.getTime()) / (1000 * 60 * 60 * 24))
        : 0;

      // Mark all deliveries between pauseStartDate and pauseResumeDate as "skipped"
      if (pauseResumeDate) {
        const allLogs = await storage.getSubscriptionDeliveryLogs(req.params.id);
        for (const log of allLogs) {
          const logDate = new Date(log.date);
          logDate.setHours(0, 0, 0, 0);

          // If this log falls between pause dates, mark it as skipped (paused delivery)
          if (logDate >= pauseStartDate && logDate < pauseResumeDate) {
            await storage.updateSubscriptionDeliveryLog(log.id, {
              status: DELIVERY_LOG_STATUS.SKIPPED,
              notes: "Delivery skipped due to subscription pause period",
              updatedAt: new Date(),
            });
          }
        }
      }

      // Extend endDate by pause duration to keep subscription period intact
      const currentEndDate = subscription.endDate ? new Date(subscription.endDate) : new Date();
      const newEndDate = new Date(currentEndDate);
      newEndDate.setDate(newEndDate.getDate() + pauseDurationDays);

      // Prepare update data
      const updateData: any = {
        status: SUBSCRIPTION_STATUS.PAUSED,
        pauseStartDate: pauseStartDate,
        pauseResumeDate: pauseResumeDate || null,
        endDate: newEndDate, // ✅ Extend endDate by pause duration
      };

      const updated = await storage.updateSubscription(req.params.id, updateData);

      // ✅ Generate new logs for the extended period to maintain total delivery count
      if (pauseDurationDays > 0 && pauseResumeDate) {
        const plan = await storage.getSubscriptionPlan(subscription.planId);
        if (plan) {
          const deliveryDaysArray = plan.deliveryDays as string[];
          let logDate = new Date(currentEndDate);
          logDate.setDate(logDate.getDate() + 1);

          // Generate logs for each extended day that matches the plan's delivery days
          while (logDate <= newEndDate) {
            const dayName = logDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
            const isValidDeliveryDay = plan.frequency === "monthly"
              ? deliveryDaysArray.includes(logDate.getDate().toString())
              : deliveryDaysArray.includes(dayName);

            if (isValidDeliveryDay) {
              // Check if log already exists for this date
              const existingLog = await storage.getDeliveryLogBySubscriptionAndDate(subscription.id, logDate);
              if (!existingLog) {
                await storage.createSubscriptionDeliveryLog({
                  subscriptionId: subscription.id,
                  date: new Date(logDate),
                  time: subscription.nextDeliveryTime || DEFAULT_DELIVERY_TIME,
                  status: DELIVERY_LOG_STATUS.SCHEDULED,
                  deliveryPersonId: null,
                  notes: "Created to extend subscription after pause period",
                });
              }
            }

            logDate.setDate(logDate.getDate() + 1);
          }
        }
      }

      // ✅ FIX: Convert endDate to Date before calling toDateString()
      const originalEndDateStr = subscription.endDate instanceof Date
        ? subscription.endDate.toDateString()
        : subscription.endDate ? new Date(subscription.endDate).toDateString() : 'N/A';

      console.log(`⏸️ Subscription ${req.params.id} paused`);
      console.log(`   Pause period: ${pauseStartDate.toDateString()} to ${pauseResumeDate?.toDateString() || 'indefinite'}`);
      console.log(`   Pause duration: ${pauseDurationDays} days`);
      console.log(`   End date extended from ${originalEndDateStr} to ${newEndDate.toDateString()}`);
      console.log(`   Skipped deliveries between pause dates`);

      // ✅ Broadcast pause notification to chef and admin
      try {
        const { broadcastSubscriptionUpdate } = await import("./websocket");
        broadcastSubscriptionUpdate(updated);
      } catch (err) {
        console.log("Note: WebSocket broadcast attempted for pause notification");
      }

      res.json(updated);
    } catch (error: any) {
      console.error("Error pausing subscription:", error);
      res.status(500).json({ message: error.message || "Failed to pause subscription" });
    }
  });

  // Resume a subscription
  app.post("/api/subscriptions/:id/resume", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      const updated = await storage.updateSubscription(req.params.id, {
        status: "active",
        pauseStartDate: null,
        pauseResumeDate: null
      });

      console.log(`▶️ Subscription ${req.params.id} resumed`);

      // ✅ Broadcast resume notification to chef and admin
      try {
        const { broadcastSubscriptionUpdate } = await import("./websocket");
        broadcastSubscriptionUpdate(updated);
      } catch (err) {
        console.log("Note: WebSocket broadcast attempted for resume notification");
      }

      res.json(updated);
    } catch (error: any) {
      console.error("Error resuming subscription:", error);
      res.status(500).json({ message: error.message || "Failed to resume subscription" });
    }
  });

  // Update delivery time preference
  app.patch("/api/subscriptions/:id/delivery-time", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      const { deliveryTime } = req.body;
      if (!deliveryTime) {
        res.status(400).json({ message: "Delivery time is required" });
        return;
      }

      const updated = await storage.updateSubscription(req.params.id, {
        nextDeliveryTime: deliveryTime
      });

      console.log(`🕐 Subscription ${req.params.id} delivery time updated to ${deliveryTime}`);

      res.json(updated);
    } catch (error: any) {
      console.error("Error updating delivery time:", error);
      res.status(500).json({ message: error.message || "Failed to update delivery time" });
    }
  });

  // Get delivery logs for a subscription
  app.get("/api/subscriptions/:id/delivery-logs", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      const logs = await storage.getSubscriptionDeliveryLogs(req.params.id);
      // Strip internal field chefOverrideId from customer-facing response
      const safeLogs = logs.map(({ chefOverrideId, ...safeLog }: any) => safeLog);
      res.json(safeLogs);
    } catch (error: any) {
      console.error("Error fetching delivery logs:", error);
      res.status(500).json({ message: error.message || "Failed to fetch delivery logs" });
    }
  });

  // Confirm subscription payment (user confirms after paying via QR)
  // Supports both authenticated users and guest/public subscriptions
  app.post("/api/subscriptions/:id/payment-confirmed", async (req: any, res) => {
    try {
      const { paymentTransactionId } = req.body;

      if (!paymentTransactionId || paymentTransactionId.trim() === "") {
        res.status(400).json({ message: "Payment transaction ID is required" });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      // Optional authentication check - verify if user is logged in
      let userId: string | undefined;
      if (req.headers.authorization?.startsWith("Bearer ")) {
        const token = req.headers.authorization.substring(7);
        const payload = verifyUserToken(token);
        if (payload?.userId) {
          userId = payload.userId;

          // If authenticated, verify the subscription belongs to this user
          if (subscription.userId !== userId) {
            res.status(403).json({ message: "Unauthorized - This subscription belongs to another user" });
            return;
          }
        }
      }

      // For guest users (no auth token), we trust the subscription ID
      // The subscription was just created in the public flow, so it's safe

      if (subscription.isPaid) {
        res.status(400).json({ message: "Subscription already paid" });
        return;
      }

      const updated = await storage.updateSubscription(req.params.id, {
        paymentTransactionId: paymentTransactionId.trim(),
      });

      console.log(`💳 Subscription ${req.params.id} payment confirmed - TxnID: ${paymentTransactionId.trim()}`);

      if (updated) {
        // Check if there is an associated custom subscription request
        const customRequest = await storage.getCustomSubscriptionRequestBySubscriptionId(req.params.id);
        if (customRequest) {
          // Update custom request status to "paid"
          await storage.updateCustomSubscriptionRequest(customRequest.id, {
            status: "paid",
          });
          
          // Broadcast custom request status update
          const { broadcastCustomRequestUpdate } = await import("./websocket");
          const updatedRequest = await storage.getCustomSubscriptionRequest(customRequest.id);
          if (updatedRequest) {
            broadcastCustomRequestUpdate(updatedRequest);
          }
        } else {
          // Broadcast standard subscription update to notify admin/chef/customer/browser
          const { broadcastSubscriptionUpdate } = await import("./websocket");
          broadcastSubscriptionUpdate(updated);
        }

        // Also send a lightweight email to the customer confirming we received their payment submission - disabled for performance
        if (SEND_SUBSCRIPTION_EMAILS) {
          try {
            const customerEmail = updated.email || null;
            if (customerEmail) {
              const emailHtml = `
                <html>
                  <body style="font-family: Arial; max-width:600px; margin:auto;">
                    <h2>Payment received — awaiting verification</h2>
                    <p>Hi ${updated.customerName || ''},</p>
                    <p>We received your payment submission for subscription <b>${updated.id}</b>.</p>
                    <p>Transaction ID: <b>${paymentTransactionId.trim()}</b></p>
                    <p>Our admin team will verify the payment shortly and activate your subscription.</p>
                    <p>Thank you for subscribing with RotiHai.</p>
                  </body>
                </html>
              `;

              const emailSent = await sendEmail({
                to: customerEmail,
                subject: `Payment received for your subscription ${updated.id}`,
                html: emailHtml,
              });

              console.log(`📧 Payment submission email ${emailSent ? 'sent' : 'skipped'} to customer: ${customerEmail}`);
            }
          } catch (e) {
            console.error('Error sending payment email to customer:', e);
          }
        } else {
          console.log(`📧 Subscription email disabled for performance. Payment email skipped`);
        }

        // Also log admin notification intent for clarity (broadcastSubscriptionUpdate will notify admins)
        console.log(`📣 Payment verification notification queued for admin for subscription ${req.params.id}`);
      }

      res.json({
        message: "Payment confirmation submitted. Admin will verify shortly.",
        subscription: updated
      });
    } catch (error: any) {
      console.error("Error confirming subscription payment:", error);
      res.status(500).json({
        message: error.message || "Failed to confirm payment"
      });
    }
  });

  // Renew subscription (creates a new subscription for the same plan)
  app.post("/api/subscriptions/:id/renew", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const oldSubscription = await storage.getSubscription(req.params.id);

      if (!oldSubscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (oldSubscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(oldSubscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      if (plan.isActive === false) {
        res.status(400).json({ message: "This subscription plan is no longer available for renewal." });
        return;
      }

      const user = await storage.getUser(userId);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      const now = new Date();
      let nextDelivery = new Date(now);
      let finalDeliveryTime = oldSubscription.nextDeliveryTime || DEFAULT_DELIVERY_TIME; // Use old time as default

      // If this is a slot-based subscription, calculate the correct next delivery date AND time
      if (oldSubscription.deliverySlotId) {
        const slot = await storage.getDeliveryTimeSlot(oldSubscription.deliverySlotId);
        if (!slot || slot.isActive === false) {
          res.status(400).json({ message: "The previous delivery slot is unavailable. Choose an available plan and delivery time." });
          return;
        }
        if (slot) {
          const cutoffInfo = computeSlotCutoffInfo(slot);
          nextDelivery = new Date(cutoffInfo.nextAvailableDate);
          finalDeliveryTime = slot.startTime; // Extract time from slot (e.g., "20:00" for 8PM)
          console.log(`📅 Renewed subscription next delivery date set from slot: ${nextDelivery.toISOString()}, time: ${finalDeliveryTime}`);
        } else {
          // Fallback if slot not found
          nextDelivery.setDate(nextDelivery.getDate() + 1);
        }
      } else {
        // Non-slot subscriptions default to tomorrow
        nextDelivery.setDate(nextDelivery.getDate() + 1);
      }

      const endDate = new Date(now);


      // Calculate duration based on plan frequency for renewal
      let renewalDurationDays = 30;
      if (plan.frequency === "weekly") {
        renewalDurationDays = 7;
      } else if (plan.frequency === "daily") {
        renewalDurationDays = 1;
      }

      endDate.setDate(endDate.getDate() + renewalDurationDays);

      const deliveryDays = plan.deliveryDays as string[];
      const totalDeliveries = calculateTotalDeliveries(plan.frequency, deliveryDays, renewalDurationDays, now);

      const newSubscription = await storage.createSubscription({
        userId,
        planId: oldSubscription.planId,
        chefId: oldSubscription.chefId || null,
        chefAssignedAt: null,
        deliverySlotId: oldSubscription.deliverySlotId || null,
        customerName: user.name || "",
        phone: user.phone || "",
        email: user.email || "",
        address: user.address || "",
        status: SUBSCRIPTION_STATUS.PENDING,
        startDate: now,
        endDate,
        nextDeliveryDate: nextDelivery,
        nextDeliveryTime: finalDeliveryTime,
        customItems: null,
        remainingDeliveries: totalDeliveries,
        totalDeliveries,
        isPaid: false,
        paymentTransactionId: null,
        originalPrice: plan.price,
        discountAmount: 0,
        walletAmountUsed: 0,
        couponCode: null,
        couponDiscount: 0,
        finalAmount: plan.price,
        paymentNotes: null,
        lastDeliveryDate: null,
        deliveryHistory: [],
        pauseStartDate: null,
        pauseResumeDate: null,
      });

      console.log(`🔄 Subscription renewed for user ${userId} - New subscription ID: ${newSubscription.id}`);

      // ✅ Generate delivery logs upfront for all plan frequencies
      // Start from nextDelivery (tomorrow), not from now (today)
      await generateSubscriptionDeliveryLogs(newSubscription, plan, nextDelivery, endDate, finalDeliveryTime);

      // ✅ FIX: Verify nextDeliveryDate matches the first generated log for renewals
      const renewalLogs = await storage.getSubscriptionDeliveryLogs(newSubscription.id);
      if (renewalLogs && renewalLogs.length > 0) {
        const firstLog = renewalLogs.sort((a, b) =>
          new Date(a.date).getTime() - new Date(b.date).getTime()
        )[0];
        const firstLogDate = new Date(firstLog.date);
        firstLogDate.setHours(0, 0, 0, 0);
        const currentNextDeliveryDate = new Date(newSubscription.nextDeliveryDate);
        currentNextDeliveryDate.setHours(0, 0, 0, 0);
        if (firstLogDate.getTime() !== currentNextDeliveryDate.getTime()) {
          await storage.updateSubscription(newSubscription.id, { nextDeliveryDate: firstLog.date });
          console.log(`✅ Corrected renewed subscription nextDeliveryDate to match first log`);
        }
      }

      res.status(201).json(newSubscription);
    } catch (error: any) {
      console.error("Error renewing subscription:", error);
      res.status(500).json({ message: error.message || "Failed to renew subscription" });
    }
  });

  // Update delivery time for a subscription
  app.patch("/api/subscriptions/:subscriptionId/delivery-time", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const { subscriptionId } = req.params;
      const { deliveryTime } = req.body;

      if (!deliveryTime || typeof deliveryTime !== "string") {
        res.status(400).json({ message: "Valid delivery time is required" });
        return;
      }

      // Validate time format (HH:mm)
      if (!/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(deliveryTime)) {
        res.status(400).json({ message: "Invalid time format. Use HH:mm" });
        return;
      }

      const subscription = await storage.getSubscription(subscriptionId);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      const updated = await storage.updateSubscription(subscriptionId, {
        nextDeliveryTime: deliveryTime,
      });

      console.log(`⏰ Updated subscription ${subscriptionId} delivery time to: ${deliveryTime}`);
      res.json(updated);
    } catch (error: any) {
      console.error("Error updating delivery time:", error);
      res.status(500).json({ message: error.message || "Failed to update delivery time" });
    }
  });

  // Get subscription schedule with delivery history
  app.get("/api/subscriptions/:id/schedule", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const subscription = await storage.getSubscription(req.params.id);

      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      if (subscription.userId !== userId) {
        res.status(403).json({ message: "Unauthorized" });
        return;
      }

      const plan = await storage.getSubscriptionPlan(subscription.planId);
      if (!plan) {
        res.status(404).json({ message: "Subscription plan not found" });
        return;
      }

      const logs = await storage.getSubscriptionDeliveryLogs(req.params.id);

      // Sort logs by date in ascending order (earliest first)
      const sortedLogs = logs.sort((a, b) => {
        const dateA = a.date instanceof Date ? a.date.getTime() : new Date(a.date).getTime();
        const dateB = b.date instanceof Date ? b.date.getTime() : new Date(b.date).getTime();
        return dateA - dateB;
      });

      // Ensure dates are properly formatted as ISO strings
      const scheduleItems = sortedLogs.map(log => {
        const logDate = log.date instanceof Date ? log.date : new Date(log.date);

        // Build human-readable skip reason for the user
        let displayReason: string | undefined;
        if (log.status === "skipped") {
          if ((log as any).skipReason === "platform_chef_unavailable") {
            displayReason = "Skipped — chef unavailable (subscription extended by 1 day)";
          } else if (log.notes && log.notes.startsWith("Skipped: ")) {
            displayReason = log.notes.replace(/^Skipped: /, "");
          } else if (log.notes && log.notes !== "Delivery skipped due to subscription pause period") {
            displayReason = log.notes;
          } else if (log.notes === "Delivery skipped due to subscription pause period") {
            displayReason = "Subscription paused";
          }
        }

        return {
          date: logDate.toISOString(),
          time: log.time,
          items: plan.items,
          status: log.status,       // Preserve actual status (scheduled, delivered, skipped, etc.)
          skipReason: displayReason, // Human-readable reason, only set for skipped entries
        };
      });

      // Ensure subscription dates are properly formatted
      const subscriptionFormatted = {
        ...subscription,
        startDate: subscription.startDate instanceof Date ? subscription.startDate.toISOString() : subscription.startDate,
        endDate: subscription.endDate instanceof Date ? subscription.endDate.toISOString() : subscription.endDate,
        nextDeliveryDate: subscription.nextDeliveryDate instanceof Date ? subscription.nextDeliveryDate.toISOString() : subscription.nextDeliveryDate,
      };

      res.json({
        subscription: subscriptionFormatted,
        plan,
        schedule: scheduleItems,
        remainingDeliveries: subscription.remainingDeliveries,
        totalDeliveries: subscription.totalDeliveries,
        deliveryHistory: sortedLogs.map((log: any) => {
          // Strip internal field chefOverrideId from customer-facing response
          const { chefOverrideId, ...safeLog } = log;
          return {
            ...safeLog,
            date: log.date instanceof Date ? log.date.toISOString() : log.date
          };
        })
      });
    } catch (error: any) {
      console.error("Error fetching subscription schedule:", error);
      res.status(500).json({ message: error.message || "Failed to fetch schedule" });
    }
  });

  // Cancel subscription route removed - users can only pause/resume
  // Admin can manage subscriptions through admin routes if needed

  // Public delivery settings endpoint (no auth required for cart calculations)
  app.get("/api/delivery-settings", async (req, res) => {
    try {
      const settings = await storage.getDeliverySettings();
      if ((await ordinaryDeliveryPricing()).rateScope === "global") return res.json(settings.filter(rate => !rate.pincode?.trim()));
      res.json(settings);
    } catch (error: any) {
      console.error("Error fetching delivery settings:", error);
      res.status(500).json({ message: error.message || "Failed to fetch delivery settings" });
    }
  });

  // Cart Settings APIs - Public endpoint to get cart minimum order settings
  app.get("/api/cart-settings", async (req, res) => {
    try {
      const settings = await storage.getCartSettings();
      res.json(settings);
    } catch (error: any) {
      console.error("Error fetching cart settings:", error);
      res.status(500).json({ message: error.message || "Failed to fetch cart settings" });
    }
  });

  app.get("/api/cart-settings/category/:categoryId", async (req, res) => {
    try {
      const setting = await storage.getCartSettingByCategoryId(req.params.categoryId);
      if (!setting) {
        res.status(404).json({ message: "Cart setting not found for this category" });
        return;
      }
      res.json(setting);
    } catch (error: any) {
      console.error("Error fetching cart setting:", error);
      res.status(500).json({ message: error.message || "Failed to fetch cart setting" });
    }
  });

  // ================== Roti Settings APIs ==================

  // Public: Get roti time settings (for checkout blocking logic)
  // --- ADMIN SETTINGS API ---
  app.get("/api/admin-settings", async (req, res) => {
    try {
      const allSettings = await db.query.adminSettings.findMany();
      // Convert Array of {key, value} to Object map
      const settingsMap = Object.fromEntries(allSettings.map(s => [s.key, s.value]));
      res.json(settingsMap);
    } catch (error) {
      console.error("Failed to fetch admin settings:", error);
      res.status(500).json({ error: "Failed to fetch admin settings" });
    }
  });

  app.post("/api/admin-settings", requireAdminOrManager(), async (req, res) => {
    // This reviewed setting must never bypass the dedicated super-admin publication route.
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'cravingBuddyVocabularyV1')) {
      return res.status(403).json({ error: 'Publish reviewed vocabulary through the authorized Craving Buddy settings endpoint.' });
    }
    try {
      const updates = req.body; // Expects object: { key1: value1, key2: value2 }
      
      const operations = Object.entries(updates).map(async ([key, value]) => {
        // Upsert setting
        const existing = await db.query.adminSettings.findFirst({
          where: eq(adminSettings.key, key)
        });
        
        if (existing) {
          await db.update(adminSettings)
            .set({ value: String(value), updatedAt: new Date() })
            .where(eq(adminSettings.key, key));
        } else {
          await db.insert(adminSettings).values({
            key,
            value: String(value),
          });
        }
      });
      
      await Promise.all(operations);
      res.json({ message: "Settings updated successfully" });
    } catch (error) {
      console.error("Failed to update admin settings:", error);
      res.status(500).json({ error: "Failed to update admin settings" });
    }
  });

  app.get("/api/roti-settings", async (req, res) => {
    try {
      let settings = await storage.getRotiSettings();

      // Return default settings if none exist
      if (!settings) {
        settings = {
          id: "",
          morningBlockStartTime: "08:00",
          morningBlockEndTime: "11:00",
          lastOrderTime: "23:00",
          blockMessage: "Roti orders are not available from 8 AM to 11 AM. Please order before 11 PM for next morning delivery.",
          prepareWindowHours: 2,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      }

      // Calculate if currently in blocked period
      const now = new Date();
      const currentHour = now.getHours();
      const currentMinutes = now.getMinutes();
      const currentTimeMinutes = currentHour * 60 + currentMinutes;

      const [startHour, startMin] = settings.morningBlockStartTime.split(":").map(Number);
      const [endHour, endMin] = settings.morningBlockEndTime.split(":").map(Number);
      const [lastHour, lastMin] = settings.lastOrderTime.split(":").map(Number);

      const blockStartMinutes = startHour * 60 + startMin;
      const blockEndMinutes = endHour * 60 + endMin;
      const lastOrderMinutes = lastHour * 60 + lastMin;

      const isInBlockedPeriod = currentTimeMinutes >= blockStartMinutes && currentTimeMinutes < blockEndMinutes;
      const isPastLastOrderTime = currentTimeMinutes >= lastOrderMinutes;

      res.json({
        ...settings,
        isInBlockedPeriod,
        isPastLastOrderTime,
        currentTime: `${String(currentHour).padStart(2, "0")}:${String(currentMinutes).padStart(2, "0")}`,
      });
    } catch (error: any) {
      console.error("Error fetching roti settings:", error);
      res.status(500).json({ message: error.message || "Failed to fetch roti settings" });
    }
  });

  // Public wallet settings endpoint (for checkout page)
  app.get("/api/wallet-settings", async (req, res) => {
    try {
      const walletSetting = await db.query.walletSettings.findFirst({
        where: (ws, { eq }) => eq(ws.isActive, true)
      });

      const defaultWallet = {
        maxUsagePerOrder: 0,
        minOrderAmount: 0,
        referrerBonus: 0,
        referredBonus: 0
      };

      const response = walletSetting || defaultWallet;
      console.log("[WALLET] Public endpoint returning:", response);
      res.json(response);
    } catch (error: any) {
      console.error("Error fetching wallet settings:", error);
      res.status(500).json({ message: error.message || "Failed to fetch wallet settings" });
    }
  });

  // Admin: Update roti time settings
  app.put("/api/admin/roti-settings", requireAdmin(), async (req: any, res) => {
    try {
      const { morningBlockStartTime, morningBlockEndTime, lastOrderTime, blockMessage, prepareWindowHours, isActive } = req.body;

      // Validate time formats
      const timeRegex = /^\d{2}:\d{2}$/;
      if (morningBlockStartTime && !timeRegex.test(morningBlockStartTime)) {
        res.status(400).json({ message: "Invalid morningBlockStartTime format. Use HH:mm" });
        return;
      }
      if (morningBlockEndTime && !timeRegex.test(morningBlockEndTime)) {
        res.status(400).json({ message: "Invalid morningBlockEndTime format. Use HH:mm" });
        return;
      }
      if (lastOrderTime && !timeRegex.test(lastOrderTime)) {
        res.status(400).json({ message: "Invalid lastOrderTime format. Use HH:mm" });
        return;
      }

      // Validate prepareWindowHours
      if (prepareWindowHours !== undefined && (typeof prepareWindowHours !== "number" || prepareWindowHours < 1 || prepareWindowHours > 24)) {
        res.status(400).json({ message: "Prepare window hours must be between 1 and 24" });
        return;
      }

      const settings = await storage.updateRotiSettings({
        morningBlockStartTime,
        morningBlockEndTime,
        lastOrderTime,
        blockMessage,
        prepareWindowHours,
        isActive,
      });

      res.json(settings);
    } catch (error: any) {
      console.error("Error updating roti settings:", error);
      res.status(500).json({ message: error.message || "Failed to update roti settings" });
    }
  });

  // Admin: Assign a chef/partner to a subscription
  app.patch("/api/admin/subscriptions/:id/assign-chef", requireAdmin(), async (req: any, res) => {
    try {
      const { chefId } = req.body;
      if (!chefId) {
        res.status(400).json({ message: "Chef ID is required" });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const chef = await storage.getChefById(chefId);
      if (!chef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      const updated = await storage.updateSubscription(req.params.id, { chefId, chefAssignedAt: new Date() });
      console.log(`👨‍🍳 Subscription ${req.params.id} assigned to chef ${chefId}`);

      if (!updated) {
        res.status(500).json({ message: "Failed to update subscription" });
        return;
      }

      // Get plan name for notification (safe now that `updated` exists)
      const plan = await storage.getSubscriptionPlan(updated.planId);

      // Broadcast the subscription update
      const { broadcastSubscriptionUpdate, broadcastSubscriptionAssignmentToPartner } = await import("./websocket");
      broadcastSubscriptionUpdate(updated);
      // Notify the assigned partner
      await broadcastSubscriptionAssignmentToPartner(updated, chef.name, plan?.name);

      res.json(updated);
    } catch (error: any) {
      console.error("Error assigning chef to subscription:", error);
      res.status(500).json({ message: error.message || "Failed to assign chef" });
    }
  });

  // Admin: Get subscriptions needing reassignment (assigned but not delivered for 1-2 days)
  app.get("/api/admin/subscriptions/reassignment-pending", requireAdmin(), async (req: any, res) => {
    try {
      const allSubscriptions = await storage.getSubscriptions();
      const allOrders = await storage.getAllOrders();
      const now = new Date();
      const reassignmentThresholdDays = 2; // Reassign if no delivery in 2 days

      const pendingReassignments = allSubscriptions.filter(sub => {
        // Must have a chef assigned
        if (!sub.chefId || !sub.chefAssignedAt) return false;

        // Must be active and paid
        if (sub.status !== SUBSCRIPTION_STATUS.ACTIVE || !sub.isPaid) return false;

        // Check if assigned more than threshold days ago AND no recent delivery
        const daysSinceAssignment = Math.floor((now.getTime() - new Date(sub.chefAssignedAt).getTime()) / (1000 * 60 * 60 * 24));
        const daysSinceLastDelivery = sub.lastDeliveryDate ? Math.floor((now.getTime() - new Date(sub.lastDeliveryDate).getTime()) / (1000 * 60 * 60 * 24)) : daysSinceAssignment;

        // Flag for reassignment if assigned 2+ days ago with no delivery
        return daysSinceAssignment >= reassignmentThresholdDays && daysSinceLastDelivery >= reassignmentThresholdDays;
      });

      // Fetch chef details for each subscription
      const enrichedReassignments = await Promise.all(pendingReassignments.map(async (sub) => {
        const chef = sub.chefId ? await storage.getChefById(sub.chefId) : null;
        const plan = await storage.getSubscriptionPlan(sub.planId);

        // Check if there's a scheduled order that wasn't completed
        // Since orders don't have subscriptionId field, match by deliverySlot
        const subscriptionOrders = allOrders.filter(o =>
          o.deliverySlotId === sub.deliverySlotId &&
          o.status !== "completed" &&
          o.status !== "cancelled"
        );

        const overdueOrders = subscriptionOrders.filter(o => {
          if (!o.deliveryTime || !o.deliveryDate) return false;
          const orderTime = new Date(`${o.deliveryDate}T${o.deliveryTime}`);
          return orderTime < now;
        });

        return {
          ...sub,
          currentChefName: chef?.name,
          planName: plan?.name,
          overdueOrderCount: overdueOrders.length,
          overdueOrders: overdueOrders.map(o => ({
            id: o.id,
            status: o.status,
            scheduledFor: o.deliveryDate,
            time: o.deliveryTime,
          })),
        };
      }));

      console.log(`⚠️ Found ${enrichedReassignments.length} subscriptions pending reassignment`);
      if (enrichedReassignments.length > 0) {
        console.log(`📋 Details:`, enrichedReassignments.map(r => ({
          subscriptionId: r.id,
          chef: r.currentChefName,
          overdueOrders: r.overdueOrderCount,
        })));
      }
      res.json(enrichedReassignments);
    } catch (error: any) {
      console.error("Error fetching pending reassignments:", error);
      res.status(500).json({ message: error.message || "Failed to fetch pending reassignments" });
    }
  });

  // Admin: Reassign subscription to a different chef
  app.patch("/api/admin/subscriptions/:id/reassign-chef", requireAdmin(), async (req: any, res) => {
    try {
      const { newChefId } = req.body;
      if (!newChefId) {
        res.status(400).json({ message: "New chef ID is required" });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const newChef = await storage.getChefById(newChefId);
      if (!newChef) {
        res.status(404).json({ message: "Chef not found" });
        return;
      }

      const oldChefId = subscription.chefId;
      const updated = await storage.updateSubscription(req.params.id, { chefId: newChefId, chefAssignedAt: new Date() });

      console.log(`🔄 Subscription ${req.params.id} reassigned from chef ${oldChefId} to ${newChefId}`);
      res.json({
        message: "Subscription reassigned successfully",
        subscription: updated,
        previousChefId: oldChefId,
        newChefId: newChefId
      });
    } catch (error: any) {
      console.error("Error reassigning subscription:", error);
      res.status(500).json({ message: error.message || "Failed to reassign subscription" });
    }
  });

  // Admin: Reschedule a subscription order to next available slot (when chef didn't complete)
  app.post("/api/admin/subscriptions/:id/reschedule-order", requireAdmin(), async (req: any, res) => {
    try {
      const { orderId, reason } = req.body;
      if (!orderId) {
        res.status(400).json({ message: "Order ID is required" });
        return;
      }

      const subscription = await storage.getSubscription(req.params.id);
      if (!subscription) {
        res.status(404).json({ message: "Subscription not found" });
        return;
      }

      const order = await storage.getOrderById(orderId);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      // Check if order belongs to this subscription (by comparing dates/slot, since subscriptionId isn't in schema)
      // For now, just proceed if order exists

      // Get the subscription's delivery slot details
      if (!subscription.deliverySlotId) {
        res.status(400).json({ message: "Subscription has no delivery slot" });
        return;
      }

      const slot = await storage.getDeliveryTimeSlot(subscription.deliverySlotId);
      if (!slot) {
        res.status(400).json({ message: "Delivery slot not found for subscription" });
        return;
      }

      // Calculate next available delivery date using the slot cutoff logic
      const cutoffInfo = computeSlotCutoffInfo(slot);
      const nextDeliveryDate = new Date(cutoffInfo.nextAvailableDate);
      // Move to the next occurrence after the current scheduled date
      nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 1);

      console.log(`📅 Rescheduling subscription ${req.params.id}, order ${orderId} to ${nextDeliveryDate.toISOString()}`);
      console.log(`   Reason: ${reason || 'Chef did not complete delivery'}`);

      // Update subscription with new delivery date and unassign chef (needs reassignment for next cycle)
      const updatedSubscription = await storage.updateSubscription(req.params.id, {
        nextDeliveryDate: nextDeliveryDate,
        chefId: null,
        chefAssignedAt: null,
      });

      // Update order status to "rescheduled" to indicate it's been moved
      await storage.updateOrderStatus(orderId, "rescheduled");

      // Create a new order for the new delivery date with the same items
      const newOrderData = {
        userId: order.userId,
        customerName: order.customerName,
        phone: order.phone,
        email: order.email || "",
        address: order.address,
        items: order.items as any,
        subtotal: order.subtotal,
        deliveryFee: order.deliveryFee,
        discount: order.discount,
        total: order.total,
        status: "pending",
        deliveryDate: nextDeliveryDate.toISOString().split('T')[0],
        deliveryTime: slot.startTime,
        deliverySlotId: subscription.deliverySlotId,
        categoryId: order.categoryId,
        categoryName: order.categoryName,
        chefId: order.chefId,
        chefName: order.chefName,
        paymentStatus: order.paymentStatus,
      };

      const newOrder = await storage.createOrder(newOrderData as any);

      console.log(`✅ New order created: ${newOrder.id} for reschedule`);

      // Notify user about the reschedule
      console.log(`📬 Notifying user ${order.userId} about rescheduled delivery on ${nextDeliveryDate.toDateString()}`);

      res.json({
        message: "Order rescheduled successfully",
        updatedSubscription,
        rescheduledOrder: order,
        newOrder: newOrder,
        newDeliveryDate: nextDeliveryDate,
        reason: reason || "Chef did not complete delivery",
      });
    } catch (error: any) {
      console.error("Error rescheduling order:", error);
      res.status(500).json({ message: error.message || "Failed to reschedule order" });
    }
  });

  // Admin: Auto-reschedule all overdue orders
  app.post("/api/admin/subscriptions/auto-reschedule-overdue", requireAdmin(), async (req: any, res) => {
    try {
      const allSubscriptions = await storage.getSubscriptions();
      const allOrders = await storage.getAllOrders();
      const now = new Date();
      let rescheduledCount = 0;
      const results: any[] = [];

      for (const subscription of allSubscriptions) {
        // Only process active subscriptions with assigned chef
        if (subscription.status !== SUBSCRIPTION_STATUS.ACTIVE || !subscription.chefId) continue;

        // Find all non-completed orders for this subscription
        // Since orders don't have subscriptionId, check by deliveryDate/slot matching
        const subscriptionOrders = allOrders.filter(o =>
          o.deliverySlotId === subscription.deliverySlotId &&
          o.status !== "completed" &&
          o.status !== "cancelled" &&
          o.status !== "rescheduled"
        );

        // Find overdue orders (scheduled time has passed)
        const overdueOrders = subscriptionOrders.filter(o => {
          const orderTime = o.deliveryTime && o.deliveryDate
            ? new Date(`${o.deliveryDate}T${o.deliveryTime}`)
            : o.deliveryDate ? new Date(o.deliveryDate) : null;
          return orderTime && orderTime < now;
        });

        // Reschedule each overdue order
        for (const order of overdueOrders) {
          try {
            if (!subscription.deliverySlotId) continue;

            const slot = await storage.getDeliveryTimeSlot(subscription.deliverySlotId);
            if (!slot) continue;

            const cutoffInfo = computeSlotCutoffInfo(slot);
            const nextDeliveryDate = new Date(cutoffInfo.nextAvailableDate);
            nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 1);

            // Update subscription
            await storage.updateSubscription(subscription.id, {
              nextDeliveryDate: nextDeliveryDate,
              chefId: null,
              chefAssignedAt: null,
            });

            // Mark old order as rescheduled
            await storage.updateOrderStatus(order.id, "rescheduled");

            // Create new order for rescheduled date
            const newOrderData = {
              userId: order.userId,
              customerName: order.customerName,
              phone: order.phone,
              email: order.email || "",
              address: order.address,
              items: order.items as any,
              subtotal: order.subtotal,
              deliveryFee: order.deliveryFee,
              discount: order.discount,
              total: order.total,
              distance: order.distance,
              deliveryPartnerPayout: (order as any).deliveryPartnerPayout,
              status: "pending",
              deliveryDate: nextDeliveryDate.toISOString().split('T')[0],
              deliveryTime: slot.startTime,
              deliverySlotId: subscription.deliverySlotId,
              categoryId: order.categoryId,
              categoryName: order.categoryName,
              chefId: order.chefId,
              chefName: order.chefName,
              paymentStatus: order.paymentStatus,
            };

            const newOrder = await storage.createOrder(newOrderData as any);

            rescheduledCount++;
            results.push({
              subscriptionId: subscription.id,
              orderId: order.id,
              newOrderId: newOrder.id,
              newDeliveryDate: nextDeliveryDate,
              reason: "Auto-rescheduled: Chef did not complete delivery",
            });

            console.log(`✅ Auto-rescheduled subscription ${subscription.id}, order ${order.id} to ${nextDeliveryDate.toDateString()}`);
          } catch (error) {
            console.error(`❌ Failed to reschedule order ${order.id}:`, error);
            results.push({
              subscriptionId: subscription.id,
              orderId: order.id,
              error: "Failed to reschedule",
            });
          }
        }
      }

      console.log(`🔄 Auto-reschedule complete: ${rescheduledCount} orders rescheduled`);
      res.json({
        message: "Auto-reschedule complete",
        rescheduledCount,
        results,
      });
    } catch (error: any) {
      console.error("Error in auto-reschedule:", error);
      res.status(500).json({ message: error.message || "Failed to auto-reschedule orders" });
    }
  });

  // ============ DELIVERY FEE ENDPOINTS ============

  // POST /api/geocode - Convert address/pincode to coordinates using OpenStreetMap
  // Smart address geocoding with fallback for vague addresses
  app.post("/api/geocode", async (req, res) => {
    try {
      const { address, pincode } = req.body;
      console.log(`[GEOCODE-DEBUG] Body:`, JSON.stringify(req.body));



      if (!address && !pincode) {
        return res.status(400).json({
          success: false,
          message: "Either address or pincode must be provided",
        });
      }

      const query = address || pincode;
      console.log(`[GEOCODE] Attempting to geocode: "${query}"`);

      // Helper function to geocode an address
      const geocodeQuery = async (searchQuery: string) => {
        try {
          const response = await axios.get("https://nominatim.openstreetmap.org/search", {
            params: {
              q: searchQuery,
              format: "json",
              limit: 1,
              addressdetails: 1,
            },
            headers: {
              "User-Agent": "Replitrotihai-App",
            },
            timeout: 5000,
          });

          if (response.data && response.data.length > 0) {
            return response.data[0];
          }
          return null;
        } catch (error) {
          console.error(`[GEOCODE] Error geocoding "${searchQuery}":`, error instanceof Error ? error.message : error);
          return null;
        }
      };

      // First attempt: Try the exact address/pincode as provided
      let result = await geocodeQuery(query);

      // Second attempt: If address provided, try appending Mumbai for context
      if (!result && address) {
        const withMumbai = address + ", Mumbai";
        console.log(`[GEOCODE] Trying with Mumbai context: "${withMumbai}"`);
        result = await geocodeQuery(withMumbai);
      }

      // Third attempt: Extract area keywords when full address fails
      // This handles: "39/18, LJG colony, Kurla west, Mumbai" → extracts "Kurla west, Mumbai"
      if (!result && address) {
        console.log(`[GEOCODE] Full address failed, attempting area extraction...`);

        const areaKeywords = [
          "kurla", "bandra", "andheri", "dadar", "colaba", "mahim",
          "worli", "powai", "thane", "airoli", "mulund", "borivali",
          "malad", "kandivali", "goregaon", "dombivli", "navi", "vile parle",
          "santacruz", "chembur", "vikhroli", "ghatkopar", "kanjurmarg"
        ];

        const addressLower = address.toLowerCase();

        // Find the LAST (rightmost) occurrence of any area keyword
        // This skips shop/building names that come before the area
        let lastAreaIndex = -1;
        let lastAreaKeyword = "";

        for (const keyword of areaKeywords) {
          const index = addressLower.lastIndexOf(keyword);
          if (index > lastAreaIndex) {
            lastAreaIndex = index;
            lastAreaKeyword = keyword;
          }
        }

        // If we found an area keyword, extract from there onwards
        if (lastAreaKeyword) {
          // Get the substring starting from the area keyword
          const extractedArea = address.substring(lastAreaIndex).trim();
          const areaQuery = extractedArea + ", Mumbai";

          console.log(`[GEOCODE] Extracted area: "${areaQuery}" from full address`);
          result = await geocodeQuery(areaQuery);

          if (result) {
            console.log(`[GEOCODE] ✅ Area extraction successful: "${areaQuery}"`);
          }
        }
      }

      // If we got a result, verify it matches the requested area and pincode
      if (result) {
        const latitude = parseFloat(result.lat);
        const longitude = parseFloat(result.lon);
        const formattedAddress = result.display_name || query;

        console.log(`✅ [GEOCODE] Successfully geocoded: ${query} -> (${latitude}, ${longitude})`);

        // PINCODE VALIDATION (NEW): Validate pincode if provided
        // This is a NEW layer of validation BEFORE area validation
        if (pincode) {
          const pincodeRegex = /^\d{5,6}$/;
          if (!pincodeRegex.test(pincode)) {
            console.warn(`🚫 [PINCODE-VALIDATION] Invalid pincode format:`, pincode);
            return res.status(400).json({
              success: false,
              message: "Pincode must be 5-6 digits",
              invalidPincode: true,
            });
          }

          console.log(`[PINCODE-VALIDATION] Validating pincode: ${pincode}`);

          // Extract pincode from geocoded address if available
          const geocodedPostcode = result.address?.postcode;
          console.log(`[PINCODE-VALIDATION] Geocoded postcode: ${geocodedPostcode}, User pincode: ${pincode}`);

          // Note: We store user's provided pincode for validation against chef's service_pincodes
          // The geocoded postcode is informational but user's pincode is authoritative
          console.log(`✅ [PINCODE-VALIDATION] Pincode format validated: ${pincode}`);
        }

        // DESIGN CHOICE: Stricter area validation
        // If user specifies a SUB-AREA (Kurla East), we validate against that exact sub-area
        // We DON'T allow "close enough" - the area name MUST match the geocoded location
        // This prevents orders going to wrong service zones even if distance permits

        if (address) {
          const areaKeywords = [
            "kurla", "bandra", "andheri", "dadar", "colaba", "mahim",
            "worli", "powai", "thane", "airoli", "mulund", "borivali",
            "malad", "kandivali", "goregaon", "dombivli", "navi", "vile parle",
            "santacruz", "chembur", "vikhroli", "ghatkopar", "kanjurmarg"
          ];

          const addressLower = address.toLowerCase();

          // Find which area keyword(s) the user mentioned
          const mentionedAreas: string[] = [];
          for (const keyword of areaKeywords) {
            if (addressLower.includes(keyword)) {
              mentionedAreas.push(keyword);
            }
          }

          // Fetch dynamic area coordinates from database (not hardcoded)
          const areaCoordinates = await getAreaCoordinatesMap();

          if (mentionedAreas.length > 0) {
            // Calculate distance from geocoded point to each known area
            const calculateDist = (lat1: number, lon1: number, lat2: number, lon2: number) => {
              const R = 6371;
              const dLat = ((lat2 - lat1) * Math.PI) / 180;
              const dLon = ((lon2 - lon1) * Math.PI) / 180;
              const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
              const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
              return R * c;
            };

            // Find which area the geocoded coordinates actually belong to
            const areaDistances = Object.entries(areaCoordinates)
              .map(([key, val]) => ({
                area: key,
                name: val.name,
                distance: calculateDist(latitude, longitude, val.lat, val.lon),
              }))
              .sort((a, b) => a.distance - b.distance);

            let effectiveArea = areaDistances[0];

            // IMPROVEMENT: Check if ANY area within 2km matches the user's mentioned area
            // This handles cases where geocoded point is slightly closer to a neighboring area
            // e.g., User says "Kurla West", point is 0.4km from Kurla East and 0.5km from Kurla West.
            // We should accept Kurla West.
            const nearbyAreas = areaDistances.filter(a => a.distance <= 2.0);

            const matchedNearbyArea = nearbyAreas.find(candidate => {
              return mentionedAreas.some(mentioned => {
                // Exact match (e.g., "kurla west" == "kurla west")
                if (mentioned === candidate.area) return true;
                // Partial match for generic areas (e.g., user said "kurla", got "kurla west")
                if (mentioned === "kurla" && candidate.area.startsWith("kurla")) return true;
                return false;
              });
            });

            if (matchedNearbyArea) {
              console.log(`✅ [GEOCODE-VERIFY] Found nearby matching area: ${matchedNearbyArea.name} (${matchedNearbyArea.distance.toFixed(2)}km)`);
              effectiveArea = matchedNearbyArea;
            }

            const exactAreaMatch = mentionedAreas.some(mentioned => {
              // Exact match (e.g., "kurla west" == "kurla west")
              if (mentioned === effectiveArea.area) return true;

              // Partial match for generic areas (e.g., user said "kurla", got "kurla west")
              if (mentioned === "kurla" && effectiveArea.area.startsWith("kurla")) return true;

              return false;
            });

            if (!exactAreaMatch) {
              // Area mismatch - reject regardless of distance
              console.warn(`🚫 [GEOCODE-VERIFY] Area mismatch - rejecting address!`, {
                requestedArea: mentionedAreas[0],
                detectedArea: effectiveArea.name,
                distance: effectiveArea.distance.toFixed(2),
                note: "User specified different area than geocoded result",
              });

              return res.status(400).json({
                success: false,
                message: `The address you entered is in ${effectiveArea.name}, not ${mentionedAreas[0]}. Please use an address in ${mentionedAreas[0]} or select a different area.`,
                detectedArea: effectiveArea.name,
                requestedArea: mentionedAreas[0],
                areaMismatch: true,
              });
            }

            console.log(`✅ [GEOCODE-VERIFY] Area verified - matches requested area:`, {
              requested: mentionedAreas[0],
              detected: effectiveArea.name,
              distance: effectiveArea.distance.toFixed(2),
            });

            // THIRD VALIDATION: Check if this area is in admin's approved delivery-areas list
            try {
              const adminAreas = await storage.getDeliveryAreas();
              const adminAreaNames = adminAreas.map(a => a.toLowerCase());

              const areaInDeliveryList = adminAreaNames.some(adminArea => {
                // Check if detected area is in admin's delivery list
                // E.g., "Kurla West" matches "kurla west" in admin list
                return adminArea === effectiveArea.name.toLowerCase() ||
                  adminArea.includes(effectiveArea.name.toLowerCase());
              });

              if (!areaInDeliveryList) {
                console.warn(`🚫 [GEOCODE-VERIFY] Area not in admin delivery-areas list!`, {
                  detectedArea: effectiveArea.name,
                  adminAreas: adminAreaNames,
                });

                return res.status(400).json({
                  success: false,
                  message: `Sorry, we don't deliver to ${effectiveArea.name} yet. We deliver to: ${adminAreaNames.join(", ")}. Please select a different area.`,
                  detectedArea: effectiveArea.name,
                  availableAreas: adminAreaNames,
                  notInDeliveryList: true,
                });
              }

              console.log(`✅ [GEOCODE-VERIFY] Area is in admin delivery-areas list:`, {
                area: effectiveArea.name,
                adminAreas: adminAreaNames,
              });
            } catch (err) {
              console.error("[GEOCODE-VERIFY] Error checking admin areas:", err);
              // Don't fail - let order proceed if we can't check admin list
            }
          }
        }

        res.json({
          success: true,
          latitude,
          longitude,
          formattedAddress,
          pincode: pincode || undefined, // Return pincode if provided
        });
      } else {
        console.warn(`❌ [GEOCODE] Could not geocode: ${query}`);
        return res.status(404).json({
          success: false,
          message: "Address not found. Try using area name (e.g., 'Kurla West, Mumbai') or click on map to select your location.",
        });
      }
    } catch (error: any) {
      console.error("[GEOCODE] Geocoding error:", error.message);

      if (error.code === "ECONNABORTED") {
        return res.status(504).json({
          success: false,
          message: "Geocoding service timeout. Please try again.",
        });
      }

      res.status(500).json({
        success: false,
        message: "Failed to geocode address. Please try again.",
      });
    }
  });

  // POST /api/validate-pincode - Validate if pincode is in delivery zone
  // PRIORITY 1: Check against admin-configured pincodes (direct lookup - no API call)
  // PRIORITY 2: Fallback to geocoding if admin hasn't configured pincodes
  app.post("/api/validate-pincode", async (req, res) => {
    try {
      const { pincode } = req.body;

      if (!pincode || !/^\d{5,6}$/.test(String(pincode).trim())) {
        return res.status(400).json({
          success: false,
          message: "Invalid pincode format. Please enter 5-6 digits.",
        });
      }

      const pincodeStr = String(pincode).trim();
      const globalPricing = (await ordinaryDeliveryPricing()).rateScope === "global";
      if (globalPricing && !/^\d{6}$/.test(pincodeStr)) {
        return res.status(400).json({ success: false, message: "Enter a six-digit delivery pincode." });
      }
      console.log(`[PINCODE-VALIDATION] Validating pincode: ${pincodeStr}`);

      // LAYER 1: Check if pincode is in admin-configured delivery areas
      const adminAreas = await storage.getAllDeliveryAreas({ strict: globalPricing });
      const activeAreas = adminAreas.filter((area: any) => area.isActive);

      console.log(`[PINCODE-VALIDATION] Checking against ${activeAreas.length} active delivery areas with configured pincodes`);

      // Find which area has this pincode
      const matchingArea = activeAreas.find((area: any) => {
        if (!area.pincodes || !Array.isArray(area.pincodes)) return false;
        // Robust matching: convert both to strings and trim
        return area.pincodes.some((p: string | number) =>
          String(p).trim() === pincodeStr
        );
      });

      if (matchingArea) {
        console.log(`✅ [PINCODE-VALIDATION] Pincode ${pincodeStr} found in delivery area: ${matchingArea.name}`);

        // Get coordinates from database (admin configured)
        const areaCoords = {
          lat: typeof matchingArea.latitude === 'number' ? matchingArea.latitude : parseFloat(String(matchingArea.latitude || 19.0728)),
          lon: typeof matchingArea.longitude === 'number' ? matchingArea.longitude : parseFloat(String(matchingArea.longitude || 72.8826))
        };

        console.log(`[PINCODE-VALIDATION] Using dynamic coordinates for area "${matchingArea.name}":`, areaCoords);

        // Fetch coordinates for this area for distance-based filtering on frontend
        // Use area center coordinates for accurate distance calculation
        return res.json({
          success: true,
          pincode: pincodeStr,
          area: matchingArea.name,
          areaId: matchingArea.id,
          message: `Delivery available in ${matchingArea.name}`,
          // Return actual area center coordinates for accurate distance calculation
          latitude: areaCoords.lat,
          longitude: areaCoords.lon,
        });
      }

      if (globalPricing) {
        return res.status(422).json({ success: false, message: "This pincode is not configured for an active RotiHai delivery area." });
      }
      console.log(`[PINCODE-VALIDATION] Pincode ${pincodeStr} not found in admin-configured pincodes, falling back to geocoding...`);

      // LAYER 2: Fallback to geocoding if admin hasn't configured this pincode
      const query = `${pincodeStr}, Mumbai, India`;

      try {
        const response = await axios.get("https://nominatim.openstreetmap.org/search", {
          params: {
            q: query,
            format: "json",
            limit: 1,
            timeout: 10,
          },
          timeout: 10000,
        });

        if (!response.data || response.data.length === 0) {
          console.warn(`[PINCODE-VALIDATION] Pincode not found in admin config or geocoding: ${pincodeStr}`);
          return res.status(404).json({
            success: false,
            message: "Pincode not configured. Please enter a pincode in our delivery areas.",
          });
        }

        const result = response.data[0];
        const latitude = parseFloat(result.lat);
        const longitude = parseFloat(result.lon);
        const formattedAddress = result.display_name || "";

        console.log(`[PINCODE-VALIDATION] Geocoded pincode ${pincodeStr} to:`, {
          lat: latitude,
          lon: longitude,
          address: formattedAddress,
        });

        // Extract area from formatted address
        const addressParts = formattedAddress.split(",").map((p: string) => p.trim().toLowerCase());
        const mentionedAreas = addressParts.filter((part: string) =>
          part.length > 0 && part !== "india" && part !== "mumbai" && !part.match(/^\d+$/)
        );

        console.log(`[PINCODE-VALIDATION] Extracted areas from address:`, mentionedAreas);

        // Fetch dynamic area coordinates from database (not hardcoded)
        const areaCoordinates = await getAreaCoordinatesMap();

        // Calculate distance from geocoded point to each known area
        const calculateDist = (lat1: number, lon1: number, lat2: number, lon2: number) => {
          const R = 6371;
          const dLat = ((lat2 - lat1) * Math.PI) / 180;
          const dLon = ((lon2 - lon1) * Math.PI) / 180;
          const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
          const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          return R * c;
        };

        // Find which area the geocoded coordinates belong to
        const areaDistances = Object.entries(areaCoordinates)
          .map(([key, val]) => ({
            area: key,
            name: val.name,
            distance: calculateDist(latitude, longitude, val.lat, val.lon),
          }))
          .sort((a, b) => a.distance - b.distance);

        const closestArea = areaDistances[0];
        const adminAreaNames = activeAreas.map((area: any) => area.name.toLowerCase());

        // Check if closest area is in admin's approved delivery areas
        const isInDeliveryZone = adminAreaNames.some((adminArea: string) =>
          closestArea.area.includes(adminArea) || adminArea.includes(closestArea.area)
        );

        if (!isInDeliveryZone) {
          console.warn(`[PINCODE-VALIDATION] ❌ Pincode ${pincodeStr} is outside delivery zone. Closest area: ${closestArea.name}`);
          return res.status(403).json({
            success: false,
            message: `Sorry, we don't deliver to ${closestArea.name} yet. We currently deliver to: ${adminAreaNames.join(", ") || "Kurla West"}`,
          });
        }

        console.log(`[PINCODE-VALIDATION] ✅ Pincode ${pincodeStr} is in delivery zone (via geocoding): ${closestArea.name}`);
        return res.json({
          success: true,
          pincode: pincodeStr,
          area: closestArea.name,
          latitude,
          longitude,
          formattedAddress,
          source: "geocoding",
        });

      } catch (geocodeError: any) {
        console.error(`[PINCODE-VALIDATION] Geocoding error:`, geocodeError.message);
        return res.status(500).json({
          success: false,
          message: "Could not validate pincode. Please try again.",
        });
      }

    } catch (error: any) {
      console.error("[PINCODE-VALIDATION] Error:", error.message);
      res.status(500).json({
        success: false,
        message: "Validation failed. Please try again.",
      });
    }
  });

  // Existing endpoint: suggestions only. Customer must confirm the selected map point.
  app.post("/api/geocode-full-address", async (req, res) => {
    const {building,street,area,pincode,city}=req.body;
    if(typeof area!=='string'||!area.trim()||!/^\d{6}$/.test(String(pincode))||[building,street,area,city].some(v=>v!=null&&(typeof v!=='string'||v.length>500)))return res.status(400).json({success:false,message:'Enter a valid area and six-digit pincode.'});
    try {
      const point=await geocodeAddress({building,street,area:area.trim(),pincode:String(pincode),city},()=>storage.getAllDeliveryAreas());
      if(!point)return res.status(422).json({success:false,code:'LOCATION_UNAVAILABLE',message:'We could not locate this address. Check the street and pincode, then retry.'});
      return res.json({success:true,...point,message:point.accuracy==='pincode'?'Approximate pincode centre. Move the pin to your building and confirm.':'Review the suggested pin and confirm your delivery location.'});
    } catch {return res.status(503).json({success:false,message:'Location lookup is temporarily unavailable. Please retry.'});}
  });

  // POST /api/calculate-delivery-fee - Calculate delivery fee based on location and order amount
  app.post("/api/calculate-delivery-fee", async (req, res) => {
    try {
      const { chefId, customerLatitude, customerLongitude, orderAmount, addressPincode, pincode = addressPincode } = req.body;
      const pricingVersion = ordinaryDeliveryPricingVersion();

      if (!chefId) {
        return res.status(400).json({
          success: false,
          message: "chefId is required",
        });
      }

      if (typeof orderAmount !== "number" || orderAmount < 0) {
        return res.status(400).json({
          success: false,
          message: "orderAmount must be a non-negative number",
        });
      }

      // Get chef details
      const chef = await storage.getChefById(chefId);
      if (!chef) {
        return res.status(404).json({
          success: false,
          message: "Chef not found",
        });
      }


      if (pricingVersion === 2) {
        res.setHeader("Cache-Control", "no-store");
        if (!Number.isFinite(orderAmount) || Number(orderAmount.toFixed(2)) !== orderAmount ||
            !Number.isSafeInteger(Math.round(orderAmount * 100))) {
          throw new BillingError(400, "INVALID_CART", "Provide an order amount in rupees and paise.");
        }
        const estimate = await estimateOrdinaryDelivery(customerLatitude, customerLongitude, pincode, chef);
        const totalPaise = paise(orderAmount) + paise(estimate.deliveryFee);
        if (!Number.isSafeInteger(totalPaise)) {
          throw new BillingError(400, "INVALID_CART", "The order amount is outside the supported range.");
        }
        return res.json({
          ...estimate,
          success: true,
          isFreeDelivery: false,
          breakdown: { subtotal: orderAmount, deliveryFee: estimate.deliveryFee, total: totalPaise / 100 },
        });
      }

      // Calculate distance if location provided
      let distance: number | null = null;

      if (customerLatitude && customerLongitude && chef.latitude && chef.longitude) {
        // Haversine formula to calculate distance between two coordinates
        const R = 6371; // Earth's radius in km
        const dLat = ((chef.latitude - customerLatitude) * Math.PI) / 180;
        const dLng = ((chef.longitude - customerLongitude) * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos((customerLatitude * Math.PI) / 180) *
          Math.cos((chef.latitude * Math.PI) / 180) *
          Math.sin(dLng / 2) *
          Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        distance = Math.round((R * c + Number.EPSILON) * 100) / 100; // Round to 2 decimals

        console.log(`   - Calculated Distance: ${distance} km`);
      } else {
        console.log(`   - Distance not calculated (missing coordinates)`);
      }

      // Use shared utility to calculate delivery fee using Admin Settings
      const rawSettings = await storage.getDeliverySettings();
      const deliverySettings = rawSettings.map(s => ({
        ...s,
        minOrderAmount: s.minOrderAmount === null ? undefined : s.minOrderAmount
      }));
      const { calculateDelivery } = await import("@shared/deliveryUtils");

      // Fetch admin-configured distance multiplier
      let roadDistanceMultiplier = 1.5;
      try {
        const paymentSettingsData = await db.query.paymentSettings.findFirst();
        if (paymentSettingsData) {
          const enabled = (paymentSettingsData as any).enableRoadDistanceMultiplier;
          const dbMultiplier = (paymentSettingsData as any).roadDistanceMultiplier;
          if (enabled === false) {
            roadDistanceMultiplier = 1.0;
          } else if (dbMultiplier) {
            roadDistanceMultiplier = parseFloat(dbMultiplier as any);
          }
        }
      } catch (err) {
        console.warn(`[DISTANCE-MULTIPLIER] Could not fetch admin settings:`, err);
      }

      const feeCalcResult = calculateDelivery(
        distance || 0,
        orderAmount,
        deliverySettings,
        roadDistanceMultiplier,
        (chef as any)?.freeDeliveryThreshold ?? 0,
        typeof pincode === "string" ? pincode : undefined
      );
      if (feeCalcResult.pricingConflict) return res.status(503).json({ success: false, message: "Delivery rates overlap for this address." });

      const feeResult = {
        deliveryFee: feeCalcResult.freeDeliveryEligible ? 0 : feeCalcResult.deliveryFee,
        isFreeDelivery: feeCalcResult.freeDeliveryEligible
      };

      console.log(`✅ [FEE-CALC] Fee: ₹${feeResult.deliveryFee}, Free? ${feeResult.isFreeDelivery}\n`);

      res.json({
        success: true,
        distance: distance || 0,
        deliveryPricingVersion: pricingVersion,
        deliveryFee: feeResult.deliveryFee,
        isFreeDelivery: feeResult.isFreeDelivery,
        breakdown: {
          subtotal: orderAmount,
          deliveryFee: feeResult.deliveryFee,
          total: orderAmount + (feeResult.isFreeDelivery ? 0 : feeResult.deliveryFee),
        },
      });
    } catch (error: any) {
      if (error instanceof BillingError) {
        return res.status(error.status).json({ success: false, code: error.code, message: error.message });
      }
      console.error("Delivery fee calculation error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to calculate delivery fee",
      });
    }
  });

      // ================= PUSH NOTIFICATIONS ENDPOINTS =================

      // Get VAPID public key for client subscription setup
      app.get("/api/push/vapid-public-key", async (req, res) => {
        try {
          const { getVapidPublicKeyAsync, isPushConfiguredAsync } = await import("./pushService.js");

          const configured = await isPushConfiguredAsync();
          if (!configured) {
            return res.status(503).json({
              message: "Push notifications not configured",
              vapidPublicKey: null,
            });
          }

          const publicKey = await getVapidPublicKeyAsync();
          if (!publicKey) {
            return res.status(503).json({
              message: "VAPID public key not available",
              vapidPublicKey: null,
            });
          }

          res.json({
            vapidPublicKey: publicKey,
            message: "VAPID public key retrieved successfully",
          });
        } catch (error: any) {
          console.error("Error fetching VAPID key:", error);
          res.status(500).json({
            message: "Failed to fetch VAPID key",
            error: error.message,
          });
        }
      });

      // Debug route (DEV ONLY) - expose whether VAPID env vars are available
      app.get("/api/debug/vapid", async (req, res) => {
        if (process.env.NODE_ENV === "production") {
          return res.status(404).json({ message: "Not found" });
        }

        try {
          const publicKey = process.env.VAPID_PUBLIC_KEY || null;
          const privateKey = process.env.VAPID_PRIVATE_KEY || null;
          res.json({
            vapidPublicKeyExists: !!publicKey,
            vapidPrivateKeyExists: !!privateKey,
            vapidPublicKeySample: publicKey ? publicKey.slice(0, 10) + "..." : null,
          });
        } catch (err: any) {
          res.status(500).json({ message: "error", error: err.message });
        }
      });

      async function allowsLegacyAdminPush(request: Request, adminId: unknown) {
        const header = request.headers.authorization;
        if (!header?.startsWith("Bearer ")) return false;
        return (await authorizeAdminToken(header.slice(7)))?.adminId === adminId;
      }

      // Register for push notifications
      app.post("/api/push/subscribe", async (req, res) => {
        try {
          console.log("[PUSH-SUBSCRIBE] 📥 Incoming request:", {
            bodyType: typeof req.body,
            bodyKeys: Object.keys(req.body || {}),
            hasSubscription: !!req.body?.subscription,
            subscriptionType: typeof req.body?.subscription,
            subscriptionKeys: Object.keys(req.body?.subscription || {}),
            userType: req.body?.userType,
            userId: req.body?.userId,
          });

          const { subscription, userType, userId } = req.body;
          if (userType === "admin" && !await allowsLegacyAdminPush(req, userId)) {
            return res.status(403).json({ message: "Current Admin authorization is required." });
          }

          // Validate required fields
          if (!subscription || !subscription.endpoint) {
            console.warn("[PUSH-SUBSCRIBE] ⚠️ Validation failed: missing subscription or endpoint");
            return res.status(400).json({
              message: "Invalid subscription data - missing endpoint",
            });
          }

          if (!userType || !userId) {
            console.warn("[PUSH-SUBSCRIBE] ⚠️ Validation failed: missing userType or userId");
            return res.status(400).json({
              message: "Missing userType or userId",
            });
          }

          // Validate user type
          const validTypes = ["admin", "chef", "delivery", "customer"];
          if (!validTypes.includes(userType)) {
            console.warn("[PUSH-SUBSCRIBE] ⚠️ Validation failed: invalid userType", userType);
            return res.status(400).json({
              message: `Invalid userType. Must be one of: ${validTypes.join(", ")}`,
            });
          }

          console.log("[PUSH-SUBSCRIBE] ✅ Validation passed, importing db...");

          // Import after validation
          const { db } = await import("@shared/db");
          const { pushSubscriptions } = await import("@shared/schema");
          const { eq, and } = await import("drizzle-orm");

          console.log("[PUSH-SUBSCRIBE] ✅ Modules imported, checking for existing subscription...");

          // Check if subscription already exists (same user + userType)
          let existing;
          try {
            existing = await db
              .select()
              .from(pushSubscriptions)
              .where(
                and(
                  eq(pushSubscriptions.userId, userId),
                  eq(pushSubscriptions.userType, userType)
                )
              )
              .limit(1);
            console.log(`[PUSH-SUBSCRIBE] ✅ DB query for existing subscription completed: ${existing.length} found`);
          } catch (dbError: any) {
            console.error("[PUSH-SUBSCRIBE] ❌ DB query failed:", dbError.message, dbError.stack);
            throw dbError;
          }

          if (existing.length > 0) {
            console.log(`[PUSH-SUBSCRIBE] 🔄 Updating existing subscription for ${userType} ${userId}`);
            try {
              await db
                .update(pushSubscriptions)
                .set({
                  subscription: subscription as any,
                  isActive: true,
                  lastActivatedAt: new Date(),
                })
                .where(eq(pushSubscriptions.id, existing[0].id));
              console.log(`✅ [PUSH-SUBSCRIBE] Push subscription updated for ${userType} ${userId}`);
            } catch (updateError: any) {
              console.error("[PUSH-SUBSCRIBE] ❌ Update failed:", updateError.message, updateError.stack);
              throw updateError;
            }
          } else {
            console.log(`[PUSH-SUBSCRIBE] ➕ Creating new subscription for ${userType} ${userId}`);
            try {
              const insertData = {
                userId,
                userType: userType as any,
                subscription: subscription as any,
                isActive: true,
              };
              console.log("[PUSH-SUBSCRIBE] 📝 Insert data:", {
                userId: insertData.userId,
                userType: insertData.userType,
                hasSubscription: !!insertData.subscription,
                subscriptionKeys: Object.keys(insertData.subscription || {}),
                isActive: insertData.isActive,
              });

              await db.insert(pushSubscriptions).values(insertData as any);
              console.log(`✅ [PUSH-SUBSCRIBE] Push subscription registered for ${userType} ${userId}`);
            } catch (insertError: any) {
              console.error("[PUSH-SUBSCRIBE] ❌ Insert failed:", insertError.message, insertError.stack);
              console.error("[PUSH-SUBSCRIBE] ❌ Insert error details:", {
                code: insertError.code,
                constraint: insertError.constraint,
                detail: insertError.detail,
              });
              throw insertError;
            }
          }

          res.json({
            success: true,
            message: "Successfully registered for push notifications",
          });
        } catch (error: any) {
          console.error("[PUSH-SUBSCRIBE] ❌ Catch-all error:", error.message);
          console.error("[PUSH-SUBSCRIBE] ❌ Full error:", error);
          res.status(500).json({
            success: false,
            message: "Failed to register for push notifications",
            error: error.message,
          });
        }
      });

      // Unsubscribe from push notifications
      app.post("/api/push/unsubscribe", async (req, res) => {
        try {
          const { userId, userType } = req.body;
          if (userType === "admin" && !await allowsLegacyAdminPush(req, userId)) {
            return res.status(403).json({ message: "Current Admin authorization is required." });
          }

          if (!userId || !userType) {
            return res.status(400).json({
              message: "Missing userId or userType",
            });
          }

          const { db } = await import("@shared/db");
          const { pushSubscriptions } = await import("@shared/schema");
          const { eq, and } = await import("drizzle-orm");

          // Mark subscriptions as inactive
          await db
            .update(pushSubscriptions)
            .set({ isActive: false })
            .where(
              and(
                eq(pushSubscriptions.userId, userId),
                eq(pushSubscriptions.userType, userType)
              )
            );

          console.log(`🗑️ Push subscriptions removed for ${userType} ${userId}`);

          res.json({
            success: true,
            message: "Successfully unsubscribed from push notifications",
          });
        } catch (error: any) {
          console.error("Error unsubscribing from push notifications:", error);
          res.status(500).json({
            success: false,
            message: "Failed to unsubscribe from push notifications",
          });
        }
      });

      // ── Diagnostic: test push end-to-end synchronously ───────────────────────
      // GET /api/push/test  (admin only)
      // Returns: configuration status, subscription count, and the real send result.
      // Use this to verify that the server can reach the push gateway.
      app.get("/api/push/test", requireAdminOrManager(), async (_req: any, res: any) => {
        try {
          const { sendPushToAllAdmins, isPushConfiguredAsync, getVapidPublicKeyAsync } = await import("./pushService.js");
          const { db } = await import("@shared/db");
          const { pushSubscriptions } = await import("@shared/schema");
          const { eq, and } = await import("drizzle-orm");

          const configured = await isPushConfiguredAsync();
          const publicKey  = await getVapidPublicKeyAsync();

          const activeSubs = await db
            .select({ id: pushSubscriptions.id, userType: pushSubscriptions.userType,
                      endpointPrefix: pushSubscriptions.subscription })
            .from(pushSubscriptions)
            .where(and(eq(pushSubscriptions.userType, "admin"), eq(pushSubscriptions.isActive, true)));

          if (!configured) {
            return res.json({ configured: false, subscriptions: activeSubs.length,
                              message: "Push not configured — check VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY env vars" });
          }

          if (activeSubs.length === 0) {
            return res.json({ configured: true, publicKey: publicKey.slice(0, 20) + "…",
                              subscriptions: 0,
                              message: "No active admin subscriptions found. Open the admin panel in your browser and grant notification permission." });
          }

          // Actually send a test notification — synchronous so the result is visible
          const result = await sendPushToAllAdmins({
            title: "🔔 RotiHai Push Test",
            body:  "If you see this, server→browser push is working!",
            tag:   "push-test",
            data:  { url: "/admin" },
          });

          return res.json({
            configured: true,
            publicKey:  publicKey.slice(0, 20) + "…",
            subscriptions: activeSubs.length,
            sendResult: result,
            message: (result.sentCount ?? 0) > 0
              ? "✅ Push delivered — check your browser notifications"
              : "❌ Push send failed — check server logs for error details",
          });
        } catch (err: any) {
          return res.status(500).json({ error: err.message });
        }
      });

      // Send push notification to users (triggered by admin actions)
      // Responds immediately with 202 — actual delivery happens in the background
      // so the client never waits on a slow/failing push-gateway request.
      app.post("/api/push/send", requireAdminOrManager(), async (req: any, res: any) => {
        const { userType, userId, notification } = req.body;

        if (!notification || !notification.title || !notification.body) {
          return res.status(400).json({ message: "Missing notification title or body" });
        }

        if (!userType || (userType !== "admin" && !userId)) {
          return res.status(400).json({ message: "Must provide userType and userId (or userType=admin for broadcast)" });
        }

        // Respond immediately so the client is never blocked by push-gateway latency
        res.status(202).json({ success: true, message: "Push notification queued" });

        // Fire-and-forget — errors are logged but never propagate to the client
        setImmediate(async () => {
          try {
            const { sendPushToUser, sendPushToAllAdmins, isPushConfiguredAsync } = await import("./pushService.js");
            const configured = await isPushConfiguredAsync();
            if (!configured) {
              console.log("[PUSH] /api/push/send: push not configured, skipping");
              return;
            }
            if (userType === "admin" && !userId) {
              await sendPushToAllAdmins(notification);
            } else {
              await sendPushToUser(userId, userType, notification);
            }
          } catch (err: any) {
            console.warn("[PUSH] Background send failed:", err.message);
          }
        });
      });



  // ============================================
  // NEWSLETTER SUBSCRIPTION
  // ============================================
  app.post("/api/newsletter/subscribe", async (req, res) => {
    try {
      const { email } = req.body;

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, message: "Please enter a valid email address." });
      }

      // Check if already subscribed
      const existing = await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.email, email.toLowerCase().trim())).limit(1);

      if (existing.length > 0) {
        if (existing[0].isActive) {
          return res.json({ success: true, message: "You're already subscribed!" });
        }
        // Re-activate
        await db.update(newsletterSubscribers)
          .set({ isActive: true, unsubscribedAt: null })
          .where(eq(newsletterSubscribers.email, email.toLowerCase().trim()));
        return res.json({ success: true, message: "Welcome back! You've been re-subscribed." });
      }

      // New subscription
      await db.insert(newsletterSubscribers).values({
        email: email.toLowerCase().trim(),
      });

      console.log(`📧 New newsletter subscriber: ${email}`);
      res.json({ success: true, message: "Successfully subscribed! You'll receive special offers and updates." });
    } catch (error: any) {
      console.error("Newsletter subscription error:", error);
      res.status(500).json({ success: false, message: "Something went wrong. Please try again." });
    }
  });

  // 🧪 TEST ENDPOINT - Send WhatsApp test message to admin
  app.post("/api/test-whatsapp-admin", async (req: any, res) => {
    try {
      console.log("\n🧪 [TEST] WhatsApp admin notification test started");

      const adminPhone = await getPrimaryAdminPhoneNumber();

      if (!adminPhone) {
        console.warn("❌ [TEST] No admin phone found");
        return res.status(400).json({
          success: false,
          message: "No admin phone configured in database",
          debug: {
            error: "Admin phone not found",
            check_db: "SELECT phone FROM admin_users WHERE role = 'super_admin' LIMIT 1",
          },
        });
      }

      const testMessage = `
🧪 *TEST MESSAGE* 🧪

This is a test WhatsApp message from RotiHai
Sent at: ${new Date().toLocaleString()}

If you received this, WhatsApp integration is working! ✅

-RotiHai Admin System
      `.trim();

      console.log(`📤 [TEST] Sending test message to: ${adminPhone}`);
      console.log(`📝 [TEST] Message length: ${testMessage.length} chars`);

      // Import sendWhatsAppMessage from whatsappService
      const { sendWhatsAppMessage } = await import("./whatsappService");

      const sent = await sendWhatsAppMessage(adminPhone, testMessage);

      if (sent) {
        console.log(`✅ [TEST] Test message sent successfully to ${adminPhone}`);
        res.json({
          success: true,
          message: "Test message sent successfully!",
          debug: {
            phone: adminPhone,
            message_length: testMessage.length,
            timestamp: new Date().toISOString(),
          },
        });
      } else {
        console.error(`❌ [TEST] Failed to send test message to ${adminPhone}`);
        res.status(500).json({
          success: false,
          message: "Failed to send test message",
          debug: {
            phone: adminPhone,
            error: "sendWhatsAppMessage returned false",
          },
        });
      }
    } catch (error: any) {
      console.error("❌ [TEST] Error in WhatsApp test endpoint:", error);
      res.status(500).json({
        success: false,
        message: "Error sending test message",
        error: error.message,
        debug: {
          timestamp: new Date().toISOString(),
        },
      });
    }
  });

  const httpServer = createServer(app);
  
  // ✅ Fix ECONNRESET errors - Set appropriate timeouts
  // Keep-alive timeout should be longer than the proxy timeout (default 120s)
  httpServer.keepAliveTimeout = 65000; // 65 seconds (longer than nginx/proxy timeout)
  httpServer.headersTimeout = 66000; // Slightly longer than keepAliveTimeout
  
  setupWebSocket(httpServer);

  /**
   * POST /api/admin/offers
   * Create a new product offer
   */
  app.post("/api/admin/offers", requireAdminOrManager(), async (req: any, res) => {
    try {
      const {
        productId,
        name,
        description,
        promotionalPrice,
        maxDiscountedQuantity,
        maxOrderQuantity,
        maxRedemptions,
        validFrom,
        validUntil,
        isActive,
        notes,
      } = req.body;

      if (typeof productId !== 'string' || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ message: "Choose a product and enter an offer name." });
      }
      if (![maxOrderQuantity, maxRedemptions].every(offerService.isOptionalOfferLimit)) {
        return res.status(400).json({ message: "Optional limits must be positive whole numbers." });
      }
      const isActiveBoolean = isActive === true;
      const validation = await offerService.validateOfferConfig(
        productId, promotionalPrice, maxDiscountedQuantity,
        new Date(validFrom), new Date(validUntil), isActiveBoolean
      );
      if (!validation.valid) return res.status(400).json({ message: validation.error });

      const result = await db.insert(productOffers).values({
        productId,
        name,
        description: description || null,
        promotionalPrice,
        maxDiscountedQuantity,
        maxOrderQuantity: maxOrderQuantity ?? null,
        maxRedemptions: maxRedemptions ?? null,
        validFrom: new Date(validFrom),
        validUntil: new Date(validUntil),
        isActive: isActiveBoolean,  // Use converted boolean
        createdByAdminId: req.admin?.adminId,
        notes: notes || null,
      }).returning();

      res.json({
        success: true,
        message: "Offer created successfully",
        offer: result[0],
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS CREATE]", error.message);
      res.status(500).json({ message: error.message || "Failed to create offer" });
    }
  });

/**
 * Convert offer from database snake_case to camelCase
 */
function convertOfferToCamelCase(offer: any): any {
  if (!offer) return offer;
  
  return {
    id: offer.id,
    productId: offer.product_id ?? offer.productId,
    name: offer.name,
    description: offer.description,
    promotionalPrice: offer.promotional_price ?? offer.promotionalPrice,
    maxDiscountedQuantity: offer.max_discounted_quantity ?? offer.maxDiscountedQuantity,
    maxOrderQuantity: offer.max_order_quantity ?? offer.maxOrderQuantity,
    validFrom: offer.valid_from ?? offer.validFrom,
    validUntil: offer.valid_until ?? offer.validUntil,
    isActive: offer.is_active ?? offer.isActive,
    maxRedemptions: offer.max_redemptions ?? offer.maxRedemptions,
    redemptionCount: offer.redemption_count ?? offer.redemptionCount,
    createdAt: offer.created_at ?? offer.createdAt,
    updatedAt: offer.updated_at ?? offer.updatedAt,
    activatedAt: offer.activated_at ?? offer.activatedAt,
    deactivatedAt: offer.deactivated_at ?? offer.deactivatedAt,
    createdByAdminId: offer.created_by_admin_id ?? offer.createdByAdminId,
    notes: offer.notes,
  };
}

/**
 * GET /api/admin/offers
 * List offers with filtering
 */
  app.get("/api/admin/offers", requireAdmin(), async (req: any, res) => {
    try {
      const { status = "all", limit = "50", offset = "0" } = req.query;

      // The management table lists saved configurations, including expired offers still enabled by Admin.
      if (req.query.view === "management") {
        const rows = await db.select({offer: productOffers, productName: products.name})
          .from(productOffers).leftJoin(products, eq(products.id, productOffers.productId))
          .orderBy(desc(productOffers.createdAt));
        return res.json({success: true, offers: rows.map(({offer, productName}) => ({...offer, productName}))});
      }

      const offers = await offerService.getOffers(
        status as "active" | "expired" | "scheduled" | "all",
        parseInt(limit),
        parseInt(offset)
      );

      // Convert to camelCase and enrich with product names
      const enriched = await Promise.all(
        offers.map(async (offer: any) => {
          const convertedOffer = convertOfferToCamelCase(offer);
          const product = await db.query.products.findFirst({
            where: (p, { eq }) => eq(p.id, convertedOffer.productId),
          });
          return {
            ...convertedOffer,
            productName: product?.name,
            productPrice: product?.price,
            productOfferPercentage: product?.offerPercentage,
          };
        })
      );

      res.json({
        success: true,
        offers: enriched,
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS LIST]", error);
      res.status(500).json({ message: error.message || "Failed to fetch offers" });
    }
  });

  /**
   * GET /api/admin/offers/:offerId
   * Get offer details with product info
   */
  app.get("/api/admin/offers/:offerId", requireAdmin(), async (req: any, res) => {
    try {
      const { offerId } = req.params;

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      if (!offer) {
        return res.status(404).json({ message: "Offer not found" });
      }

      const product = await db.query.products.findFirst({
        where: (p, { eq }) => eq(p.id, offer.productId),
      });

      // Get usage statistics
      const stats = await offerService.getOfferUsageStats(offerId);

      res.json({
        success: true,
        offer,
        product,
        stats,
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS GET]", error);
      res.status(500).json({ message: error.message || "Failed to fetch offer" });
    }
  });

  /**
   * PUT /api/admin/offers/:offerId
   * Update an offer (only inactive offers or non-active fields)
   */
  app.put("/api/admin/offers/:offerId", requireAdminOrManager(), async (req: any, res) => {
    try {
      const { offerId } = req.params;
      const {
        name,
        description,
        promotionalPrice,
        maxDiscountedQuantity,
        maxOrderQuantity,
        maxRedemptions,
        validFrom,
        validUntil,
        notes,
      } = req.body;

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      if (!offer) {
        return res.status(404).json({ message: "Offer not found" });
      }

      // Convert offer to camelCase
      const convertedOffer = convertOfferToCamelCase(offer);

      // Only allow updates if offer is not currently active
      // (You can modify this logic based on business requirements)
      if (convertedOffer.isActive) {
        return res.status(400).json({
          message: "Cannot edit active offers. Deactivate first.",
        });
      }

      if (![maxOrderQuantity, maxRedemptions].every(offerService.isOptionalOfferLimit)) {
        return res.status(400).json({ message: "Optional limits must be positive whole numbers." });
      }
      if (promotionalPrice !== undefined || maxDiscountedQuantity !== undefined || validFrom !== undefined || validUntil !== undefined) {
        const validation = await offerService.validateOfferConfig(
          convertedOffer.productId,
          promotionalPrice ?? convertedOffer.promotionalPrice,
          maxDiscountedQuantity ?? convertedOffer.maxDiscountedQuantity,
          validFrom === undefined ? convertedOffer.validFrom : new Date(validFrom),
          validUntil ? new Date(validUntil) : convertedOffer.validUntil,
          false,  // isCreating
          offerId
        );

        if (!validation.valid) {
          return res.status(400).json({ message: validation.error });
        }
      }

      // Update offer
      const result = await db
        .update(productOffers)
        .set({
          name: name ?? convertedOffer.name,
          description: description ?? convertedOffer.description,
          promotionalPrice: promotionalPrice ?? convertedOffer.promotionalPrice,
          maxDiscountedQuantity: maxDiscountedQuantity ?? convertedOffer.maxDiscountedQuantity,
          maxOrderQuantity: maxOrderQuantity === undefined ? convertedOffer.maxOrderQuantity : maxOrderQuantity,
          maxRedemptions: maxRedemptions === undefined ? convertedOffer.maxRedemptions : maxRedemptions,
          validFrom: validFrom === undefined ? convertedOffer.validFrom : new Date(validFrom),
          validUntil: validUntil ? new Date(validUntil) : convertedOffer.validUntil,
          notes: notes ?? convertedOffer.notes,
          updatedAt: new Date(),
        })
        .where(eq(productOffers.id, offerId))
        .returning();

      const updatedOffer = convertOfferToCamelCase(result[0]);

      res.json({
        success: true,
        message: "Offer updated successfully",
        offer: updatedOffer,
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS UPDATE]", error);
      res.status(500).json({ message: error.message || "Failed to update offer" });
    }
  });

  /**
   * POST /api/admin/offers/:offerId/activate
   * Activate an offer
   */
  app.post("/api/admin/offers/:offerId/activate", requireAdminOrManager(), async (req: any, res) => {
    try {
      const { offerId } = req.params;

      await offerService.activateOffer(offerId);

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      res.json({
        success: true,
        message: "Offer activated successfully",
        offer,
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS ACTIVATE]", error);
      res.status(400).json({ message: error.message || "Failed to activate offer" });
    }
  });

  /**
   * POST /api/admin/offers/:offerId/deactivate
   * Deactivate an offer
   */
  app.post("/api/admin/offers/:offerId/deactivate", requireAdminOrManager(), async (req: any, res) => {
    try {
      const { offerId } = req.params;

      await offerService.deactivateOffer(offerId);

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      res.json({
        success: true,
        message: "Offer deactivated successfully",
        offer,
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS DEACTIVATE]", error);
      res.status(500).json({ message: error.message || "Failed to deactivate offer" });
    }
  });

  /**
   * DELETE /api/admin/offers/:offerId
   * Delete an offer (only if not active and not used)
   */
  app.delete("/api/admin/offers/:offerId", requireAdminOrManager(), async (req: any, res) => {
    try {
      const { offerId } = req.params;

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      if (!offer) {
        return res.status(404).json({ message: "Offer not found" });
      }

      if (offer.isActive) {
        return res.status(400).json({ message: "Cannot delete active offers" });
      }

      const [usage] = await db.select({ id: offerUsages.id }).from(offerUsages)
        .where(eq(offerUsages.offerId, offerId)).limit(1);
      if (usage) return res.status(400).json({ message: "An offer with order history cannot be deleted." });

      await db.delete(productOffers).where(eq(productOffers.id, offerId));

      res.json({
        success: true,
        message: "Offer deleted successfully",
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS DELETE]", error);
      res.status(500).json({ message: error.message || "Failed to delete offer" });
    }
  });

  /**
   * POST /api/admin/offers/:offerId/pricing-preview
   * Get pricing preview for an offer (for admin UI)
   */
  app.post("/api/admin/offers/:offerId/pricing-preview", requireAdmin(), async (req: any, res) => {
    try {
      const { offerId } = req.params;
      const { quantity: previewQuantity = 10 } = req.body;
      if (!Number.isSafeInteger(previewQuantity) || previewQuantity < 1 || previewQuantity > 100) {
        return res.status(400).json({ message: "Preview quantity must be a whole number from 1 to 100" });
      }

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      if (!offer) {
        return res.status(404).json({ message: "Offer not found" });
      }

      const product = await storage.getProductById(offer.productId);
      if (!product) return res.status(404).json({ message: "Product not found" });

      const preview = [];
      const maxPreviewQuantity = Math.min(previewQuantity, offer.maxOrderQuantity ?? previewQuantity);
      for (let qty = 1; qty <= maxPreviewQuantity; qty++) {
        const calculation = offerService.previewOfferPricing(product, offer, qty);

        if (calculation) {
          preview.push({
            qty,
            ...calculation,
          });
        }
      }

      res.json({
        success: true,
        preview,
      });
    } catch (error: any) {
      console.error("[ADMIN/OFFERS PREVIEW]", error);
      res.status(500).json({ message: error.message || "Failed to generate preview" });
    }
  });

  return httpServer;
}
