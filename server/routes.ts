import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { getCache, setCache, invalidateCache, invalidateCachePrefix } from "./cache";
import { insertOrderSchema, userLoginSchema, insertUserSchema, insertCustomSubscriptionRequestSchema, productOffers, offerUsages } from "@shared/schema";
import { registerAdminRoutes } from "./adminRoutes";
import { registerCustomerOtpRoutes } from "./customerOtpRoutes";
import { registerCustomerMobilePush } from "./customerMobilePush";
import { registerPartnerRoutes } from "./partnerRoutes";
import { registerDeliveryRoutes } from "./deliveryRoutes";
import * as offerService from "./services/offerService";
import gpayVerificationRoutes from "./routes/gpay-verification";
import { setupWebSocket, broadcastNewOrder, broadcastOrderUpdate, broadcastSubscriptionDelivery, broadcastNewSubscriptionToAdmin, broadcastSubscriptionAssignmentToPartner, broadcastWalletUpdate, broadcastOrderCancelledToDelivery, broadcastPreparedOrderToAvailableDelivery, broadcastPaymentInitiated } from "./websocket";
import { hashPassword, verifyPassword, generateAccessToken, generateRefreshToken, requireUser, type AuthenticatedUserRequest } from "./userAuth";
import { verifyToken as verifyUserToken } from "./userAuth";
import { requireAdmin } from "./adminAuth";
import { buildRestaurantConfig, calculateRestaurantStatus } from "./utils/restaurantStatus";
import { sendEmail, createWelcomeEmail, createPasswordResetEmail, createPasswordChangeConfirmationEmail, sendOrderConfirmationEmail, sendAdminOrderNotification, type AdminOrderNotificationParams } from "./emailService";
import { sendOrderPlacedAdminNotification, sendPaymentInitiatedAdminNotification } from "./whatsappService";
import { db, subscriptions, orders, walletSettings, referralRewards, newsletterSubscribers, users, deliveryPersonnel, paymentSettings, adminSettings } from "@shared/db";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import axios from "axios";
import { getRoadAdjustedDistance, ROAD_DISTANCE_MULTIPLIER } from "@shared/deliveryUtils";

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
  registerCustomerOtpRoutes(app);
  registerCustomerMobilePush(app);
  registerAdminRoutes(app);
  registerPartnerRoutes(app);
  registerDeliveryRoutes(app);

  // ✅ Register Google Pay verification routes
  app.use("/api/payments", gpayVerificationRoutes);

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
      const { code, orderAmount, userId: providedUserId } = req.body;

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

      // Sanitize and validate userId if provided
      let userId: string | undefined = providedUserId;
      if (providedUserId && typeof providedUserId === 'string') {
        userId = providedUserId.trim();
      }

      // Try to get userId from auth header
      if (!userId && req.headers.authorization?.startsWith("Bearer ")) {
        try {
          const token = req.headers.authorization.substring(7);
          const payload = verifyUserToken(token);
          if (payload?.userId) userId = payload.userId;
        } catch (tokenError) {
          // Token verification failed, continue without userId
          console.log("Token verification failed for coupon, continuing without userId");
        }
      }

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

  // Check if phone number exists
  app.post("/api/user/check-phone", async (req, res) => {
    try {
      const { phone } = req.body;

      if (!phone) {
        res.status(400).json({ message: "Phone number is required" });
        return;
      }

      const user = await storage.getUserByPhone(phone);
      res.json({ exists: !!user });
    } catch (error) {
      console.error("Phone check error:", error);
      res.status(500).json({ message: "Failed to check phone number" });
    }
  });

  // ✅ NEW: Silent login-or-create — used by checkout for seamless auth
  // No password, no OTP. Just phone → find or create user → return token.
  app.post("/api/user/login-or-create", async (req, res) => {
    try {
      const { name, phone, email, address } = req.body;

      if (!phone) {
        res.status(400).json({ message: "Phone is required" });
        return;
      }

      // 🔍 Check if user exists
      let user = await storage.getUserByPhone(phone);

      if (user) {
        // ✅ CASE 1: Existing user — log them in silently
        await storage.updateUserLastLogin(user.id);
        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user);

        console.log(`[LOGIN-OR-CREATE] Existing user logged in: ${user.id}`);
        res.json({
          user: {
            id: user.id,
            name: user.name,
            phone: user.phone,
            email: user.email,
            address: user.address,
            referralCode: user.referralCode,
          },
          accessToken,
          refreshToken,
        });
        return;
      }

      // 🆕 CASE 2: New user — create account silently
      const generatedPassword = phone.slice(-6);
      const passwordHash = await hashPassword(generatedPassword);

      user = await storage.createUser({
        name: name || "User",
        phone,
        email: email || null,
        address: address || null,
        passwordHash,
        referralCode: null,
        walletBalance: 0,
        latitude: null,
        longitude: null,
      });

      // Generate referral code for new user (non-blocking)
      try {
        const referralCode = await storage.generateReferralCode(user.id);
        user.referralCode = referralCode;
        console.log(`[LOGIN-OR-CREATE] Referral code generated: ${referralCode}`);
      } catch (error: any) {
        console.warn(`[LOGIN-OR-CREATE] Referral code generation failed (non-blocking): ${error.message}`);
      }

      // Send welcome email if email provided (non-blocking)
      if (email) {
        try {
          const emailHtml = createWelcomeEmail(name || "User", phone, generatedPassword);
          await sendEmail({
            to: email,
            subject: '🍽️ Welcome to RotiHai - Your Account Details',
            html: emailHtml,
          });
        } catch (emailError) {
          console.warn("[LOGIN-OR-CREATE] Welcome email failed (non-blocking):", emailError);
        }
      }

      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

      console.log(`[LOGIN-OR-CREATE] New user created: ${user.id}`);
      res.json({
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          address: user.address,
          referralCode: user.referralCode,
        },
        accessToken,
        refreshToken,
      });
    } catch (error) {
      console.error("[LOGIN-OR-CREATE ERROR]", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  // Reset password endpoint (Forgot Password)
  app.post("/api/user/reset-password", async (req, res) => {
    try {
      const { phone } = req.body;

      if (!phone) {
        res.status(400).json({ message: "Phone number is required" });
        return;
      }

      const user = await storage.getUserByPhone(phone);
      if (!user) {
        res.status(404).json({ message: "User not found" });
        return;
      }

      // Generate new password (last 6 digits of phone - same as default)
      const newPassword = phone.slice(-6);
      const passwordHash = await hashPassword(newPassword);

      await storage.updateUser(user.id, { passwordHash });

      // Send password reset email if user has email
      let emailSent = false;
      if (user.email) {
        const emailHtml = createPasswordResetEmail(user.name, user.phone, newPassword);
        emailSent = await sendEmail({
          to: user.email,
          subject: '🔐 Password Reset - RotiHai',
          html: emailHtml,
        });
      }

      res.json({
        message: emailSent
          ? "Password reset successful! Check your email for the new password."
          : "Password reset successful. Your new password is the last 6 digits of your phone number.",
        newPassword: !emailSent ? newPassword : undefined,
        emailSent,
        hint: "Use the last 6 digits of your phone number to login"
      });
    } catch (error) {
      console.error("Password reset error:", error);
      res.status(500).json({ message: "Failed to reset password" });
    }
  });

  // Change password endpoint (for logged-in users)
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
  app.post("/api/user/register", async (req, res) => {
    try {
      const result = insertUserSchema.safeParse(req.body);
      if (!result.success) {
        console.error("User registration validation failed:", result.error.flatten());
        res.status(400).json({
          message: "Invalid user data",
          errors: result.error.flatten().fieldErrors
        });
        return;
      }

      // Sanitize phone number
      const sanitizedPhone = result.data.phone.trim().replace(/\s+/g, '');

      // Allow multiple phone numbers per email (Zomato-like behavior)
      // Just check if this exact phone number is already registered
      const existingPhoneUser = await storage.getUserByPhone(sanitizedPhone);
      if (existingPhoneUser) {
        res.status(409).json({ message: "Phone number already registered. Please use a different phone number." });
        return;
      }

      const passwordHash = await hashPassword(result.data.password);
      const user = await storage.createUser({
        name: result.data.name.trim(),
        phone: sanitizedPhone,
        email: result.data.email ? result.data.email.trim().toLowerCase() : null,
        address: result.data.address ? result.data.address.trim() : null,
        passwordHash,
        referralCode: null,
        walletBalance: 0,
        latitude: null,
        longitude: null,
      });

      // ✅ Generate and assign referral code for new user
      try {
        const referralCode = await storage.generateReferralCode(user.id);
        console.log(`✅ Referral code generated for new user ${user.id}: ${referralCode}`);
        user.referralCode = referralCode;
      } catch (error: any) {
        console.warn(`⚠️ Failed to generate referral code: ${error.message}`);
        // Non-blocking - user still created even if code generation fails
      }

      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

      console.log(`✅ User registered successfully: ${user.id}`);

      res.json({
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          address: user.address,
        },
        accessToken,
        refreshToken,
      });
    } catch (error: any) {
      console.error("Registration error:", error);
      res.status(500).json({
        message: error.message || "Failed to register user"
      });
    }
  });

  // ✅ User login
  app.post("/api/user/login", async (req, res) => {
    try {
      const { phone, password } = req.body;

      if (!phone || !password) {
        res.status(400).json({ message: "Phone and password are required" });
        return;
      }

      const user = await storage.getUserByPhone(phone);
      if (!user) {
        res.status(401).json({ message: "Invalid phone number or password" });
        return;
      }

      const passwordMatch = await verifyPassword(password, user.passwordHash);
      if (!passwordMatch) {
        res.status(401).json({ message: "Invalid phone number or password" });
        return;
      }

      await storage.updateUserLastLogin(user.id);
      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

      res.json({
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          address: user.address,
        },
        accessToken,
        refreshToken,
      });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ message: "Failed to login" });
    }
  });

  // ✅ Forgot password - send new password via email
  app.post("/api/user/forgot-password", async (req, res) => {
    try {
      const { phone } = req.body;

      if (!phone || phone.length !== 10) {
        res.status(400).json({ message: "Valid 10-digit phone number is required" });
        return;
      }

      const user = await storage.getUserByPhone(phone);
      if (!user) {
        res.status(404).json({ message: "No account found with this phone number" });
        return;
      }

      if (!user.email) {
        res.status(400).json({
          message: "No email address registered for this account. Please contact support."
        });
        return;
      }

      // Generate a new temporary password (8 characters)
      const tempPassword = Math.random().toString(36).slice(-8).toUpperCase();
      const hashedPassword = await hashPassword(tempPassword);

      // Update user password
      await storage.updateUser(user.id, { passwordHash: hashedPassword });

      // Send email with new password
      await sendEmail({
        to: user.email,
        subject: '🔐 Password Reset - RotiHai',
        html: createPasswordResetEmail(user.name, user.phone, tempPassword),
      });

      res.json({
        message: "A new password has been sent to your registered email address",
      });
    } catch (error) {
      console.error("Forgot password error:", error);
      res.status(500).json({
        message: "Failed to reset password. Please try again later."
      });
    }
  });

  // User logout (JWT-based)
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


  app.post("/api/user/auto-register", async (req, res) => {
    try {
      const { customerName, phone, email, address } = req.body;

      if (!customerName || !phone) {
        res.status(400).json({ message: "Name and phone are required" });
        return;
      }

      let user = await storage.getUserByPhone(phone);
      let isNewUser = false;
      let generatedPassword;
      let emailSent = false;

      if (!user) {
        isNewUser = true;
        // Default password: last 6 digits of phone number
        generatedPassword = phone.slice(-6);

        if (!generatedPassword || generatedPassword.length < 6) {
          return res.status(400).json({ message: "Invalid phone number: must be at least 6 digits" });
        }

        const passwordHash = await hashPassword(generatedPassword);
        user = await storage.createUser({
          name: customerName,
          phone,
          email: email || null,
          address: address || null,
          passwordHash,
          referralCode: null,
          walletBalance: 0,
          latitude: null,
          longitude: null,
        });
        console.log("New user created:", user.id, "- Default password:", generatedPassword);

        // ✅ Generate and assign referral code for new user
        try {
          const referralCode = await storage.generateReferralCode(user.id);
          console.log(`✅ Referral code generated: ${referralCode}`);
          user.referralCode = referralCode;
        } catch (error: any) {
          console.warn(`⚠️ Failed to generate referral code: ${error.message}`);
          // Non-blocking
        }

        // Send welcome email with password if email is provided
        if (email) {
          const emailHtml = createWelcomeEmail(customerName, phone, generatedPassword);
          emailSent = await sendEmail({
            to: email,
            subject: '🍽️ Welcome to RotiHai - Your Account Details',
            html: emailHtml,
          });

          if (emailSent) {
            console.log(`✅ Welcome email sent to ${email}`);
          }
        }
      } else {
        await storage.updateUserLastLogin(user.id);
        console.log("Existing user logged in:", user.id);
      }

      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

      res.json({
        user: {
          id: user.id,
          name: user.name,
          phone: user.phone,
          email: user.email,
          address: user.address,
          referralCode: user.referralCode,
        },
        accessToken,
        refreshToken,
        defaultPassword: isNewUser ? generatedPassword : undefined,
        emailSent: isNewUser ? emailSent : undefined,
      });
    } catch (error) {
      console.error("Auto-register error:", error);
      res.status(500).json({ message: "Failed to auto-register" });
    }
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
      if (referral && referral.status === "pending" && hasCompletedFirstOrder) {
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
        email: user.email,
        address: user.address,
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
      const { name, email, address, latitude, longitude, defaultDeliveryAddress } = req.body;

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
      
      // Save structured address if provided, fallback to plain string
      if (defaultDeliveryAddress && typeof defaultDeliveryAddress === 'object') {
        updateData.address = JSON.stringify(defaultDeliveryAddress);
      } else if (address && typeof address === 'string') {
        updateData.address = address.trim();
      }
      
      if (latitude !== undefined) updateData.latitude = latitude;
      if (longitude !== undefined) updateData.longitude = longitude;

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

  // Apply referral code during registration
  // Validate referral code (public endpoint - doesn't require authentication)
  app.post("/api/referral/validate", async (req: any, res) => {
    const startTime = Date.now();
    try {
      console.log('[REFERRAL-VALIDATE-ENDPOINT] REQUEST', {
        timestamp: new Date().toISOString(),
        referralCode: req.body.referralCode?.substring(0, 3) + '...',
        orderAmount: req.body.orderAmount
      });

      // 🛡️ Check rate limit for this IP
      const clientIp = req.ip || req.connection.remoteAddress || "unknown";
      if (!checkRateLimitReferralValidation(clientIp)) {
        console.warn(`⚠️ [RATE LIMIT] Referral validation rate limit exceeded for IP: ${clientIp}`);
        return res.status(429).json({
          valid: false,
          message: "Too many validation attempts. Please try again later.",
          retryAfter: REFERRAL_RATE_LIMIT.windowMs / 1000,
        });
      }

      const { referralCode, orderAmount } = req.body;

      if (!referralCode) {
        console.log('[REFERRAL-VALIDATE-ENDPOINT] Missing referral code');
        return res.status(400).json({ valid: false, message: "Referral code is required" });
      }

      // ✅ OPTIMIZATION: Check if code exists FIRST (indexed lookup should be instant)
      const codeCheckStart = Date.now();
      const referrer = await db.query.users.findFirst({
        where: (u, { eq: eqOp }) => eqOp(u.referralCode, referralCode.trim().toUpperCase()),
      });
      const codeCheckTime = Date.now() - codeCheckStart;
      console.log(`[REFERRAL-VALIDATE-ENDPOINT] Code lookup took ${codeCheckTime}ms`, { found: !!referrer });

      if (!referrer) {
        console.log('[REFERRAL-VALIDATE-ENDPOINT] Code not found', { duration: Date.now() - startTime });
        return res.status(400).json({ valid: false, message: "Invalid referral code" });
      }

      // ✅ STRICT FRAUD CHECK: Referrer must have at least one delivered order
      const firstReferrerOrder = await db.query.orders.findFirst({
        where: (o, { and, eq: eqOp }) => and(
          eqOp(o.userId, referrer.id),
          eqOp(o.status, "delivered")
        ),
      });

      if (!firstReferrerOrder) {
        console.log(`⚠️ [REFERRAL-VALIDATE] Referrer has 0 delivered orders. Blocking usage of code: ${referralCode}`);
        return res.status(400).json({
          valid: false,
          message: "Referrer must have completed at least one delivered order before sharing referrals."
        });
      }

      // ✅ Only fetch settings if code is valid
      const settingsStart = Date.now();
      const settings = await storage.getActiveReferralReward();
      const settingsTime = Date.now() - settingsStart;
      console.log(`[REFERRAL-VALIDATE-ENDPOINT] Settings lookup took ${settingsTime}ms`);

      if (!settings?.isActive) {
        console.log('[REFERRAL-VALIDATE-ENDPOINT] Referral system disabled');
        return res.status(400).json({ valid: false, message: "Referral system is currently disabled" });
      }

      // ✅ NEW: Validate minimum order amount if provided
      const minOrderAmount = settings?.minOrderAmount || 0;
      if (orderAmount !== undefined && orderAmount !== null && orderAmount < minOrderAmount) {
        console.log(`⚠️ [REFERRAL-VALIDATE] Minimum order check failed. Required: ₹${minOrderAmount}, Current: ₹${orderAmount}`, { duration: Date.now() - startTime });
        return res.status(400).json({
          valid: false,
          message: `Minimum order amount ₹${minOrderAmount} is required to use a referral code. Current order: ₹${orderAmount}`,
          minOrderAmount,
          currentOrder: orderAmount
        });
      }

      // ✅ Code is valid and meets minimum order requirement
      const bonus = settings.referredBonus || 0;
      const totalTime = Date.now() - startTime;
      console.log(`✅ [REFERRAL-VALIDATE] Code valid. Total response time: ${totalTime}ms`, {
        referrerName: referrer.name,
        bonus,
        minOrderAmount,
        orderAmount
      });

      return res.json({
        valid: true,
        message: `Valid referral code! You'll get ₹${bonus} bonus after your first order is delivered`,
        bonus,
        minOrderAmount,
        bonusNote: "Bonus will be credited after your first order is delivered",
        referrerName: referrer.name || "Friend"
      });
    } catch (error: any) {
      const errorTime = Date.now() - startTime;
      console.error(`❌ [REFERRAL-VALIDATE] Error after ${errorTime}ms:`, error.message);
      console.error("Stack trace:", error.stack);
      res.status(500).json({ valid: false, message: "Error validating referral code" });
    }
  });

  app.post("/api/user/apply-referral", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const { referralCode } = req.body;

      if (!referralCode) {
        res.status(400).json({ message: "Referral code is required" });
        return;
      }

      // Check if system is enabled
      const settings = await storage.getActiveReferralReward();
      if (!settings?.isActive) {
        return res.status(400).json({ message: "Referral system is currently disabled" });
      }

      await storage.applyReferralBonus(referralCode, userId);

      const bonus = settings.referredBonus || 0;
      res.json({
        message: "Referral code applied successfully! 🎁",
        bonus,
        note: "Your ₹50 bonus will be credited to wallet after your first order is delivered",
        status: "pending"
      });
    } catch (error: any) {
      console.error("Error applying referral:", error);
      res.status(400).json({ message: error.message || "Failed to apply referral" });
    }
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

      // Check if user has already applied a referral code
      const referral = await storage.getReferralByReferredId(userId);

      if (referral) {
        res.json({ eligible: false, reason: "You have already used a referral code" });
        return;
      }

      res.json({ eligible: true });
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

      const eligibility = await storage.validateBonusEligibility(userId, orderTotal);
      res.json(eligibility);
    } catch (error: any) {
      console.error("Error checking bonus eligibility:", error);
      res.status(500).json({ message: error.message || "Failed to check bonus eligibility" });
    }
  });

  // Claim referral bonus at checkout
  app.post("/api/user/claim-bonus-at-checkout", requireUser(), async (req: AuthenticatedUserRequest, res) => {
    try {
      const userId = req.authenticatedUser!.userId;
      const { orderTotal, orderId } = req.body;

      if (!orderTotal || orderTotal <= 0) {
        return res.status(400).json({ message: "Order total is required and must be greater than 0" });
      }

      if (!orderId) {
        return res.status(400).json({ message: "Order ID is required" });
      }

      const result = await storage.claimReferralBonusAtCheckout(userId, orderTotal, orderId);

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

      console.log("GET /api/user/orders - User phone:", user.phone);

      // Get delivery settings to determine minimum order amount
      const deliverySettings = await storage.getDeliverySettings();
      const minOrderAmount = deliverySettings[0]?.minOrderAmount || 100;

      // Get all orders and filter by user's phone number
      const allOrders = await storage.getAllOrders();
      const userOrders = allOrders.filter(order =>
        order.phone === user.phone || order.userId === userId
      ).map(order => ({
        ...order,
        isBelowDeliveryMinimum: order.subtotal < minOrderAmount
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
  app.get("/api/products", async (req, res) => {
    try {
      const categoryId = req.query.categoryId as string | undefined;
      const key = categoryId ? `products-cat-${categoryId}` : "products";

      const cached = getCache(key);
      if (cached) {
        return res.json(cached);
      }

      let rawProducts = [];
      if (categoryId) {
        rawProducts = await storage.getProductsByCategoryId(categoryId);
      } else {
        rawProducts = await storage.getAllProducts();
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
          parentProductsByBaseName.set(baseNameLower, p);
        }
      }
      
      const filteredProducts = rawProducts.filter((p) => {
        // 1️⃣ AVAILABILITY CHECK: Hide unavailable products from customer menu
        if (!p.isAvailable) {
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
            if (parentProductsByBaseName.has(baseNameLower)) {
              foundParent = parentProductsByBaseName.get(baseNameLower);
            } else {
              // If no exact match, look for parent with same base name (fuzzy match)
              // This handles case where parent name itself contains size keywords
              // e.g., parent="Fried Rice (Half)" (has_variants=true), legacy="Fried Rice (Full)" (no variants)
              for (const [parentBase, parentProd] of parentProductsByBaseName) {
                // Check if both products have the same base name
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
      const chefs = await storage.getChefs();
      const catMap = new Map(categories.map(c => [c.id, c]));
      const chefMap = new Map(chefs.map(c => [c.id, c]));

      const products = await Promise.all(filteredProducts.map(async (p) => {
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

        // 🆕 Load variants if product has them
        let variants = undefined;
        if (p.hasVariants) {
          variants = await storage.getVariantsByProductId(p.id);
        }

        return { ...p, effectiveMode, ...(variants && { variants }) };
      }));

      setCache(key, products, 5 * 60 * 1000); // 5 min TTL
      res.json(products);
    } catch (error) {
      console.error("Error fetching products:", error);
      res.status(500).json({ message: "Failed to fetch products" });
    }
  });

  // Get a single product by ID
  app.get("/api/products/:id", async (req, res) => {
    try {
      const product = await storage.getProductById(req.params.id);
      if (!product) {
        res.status(404).json({ message: "Product not found" });
        return;
      }
      const categories = await storage.getAllCategories();
      const chefs = await storage.getChefs();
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

      res.json({ ...product, effectiveMode, ...(variants && { variants }) });
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch product" });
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
      const product = await storage.getProductById(productId);
      if (!product) {
        return res.status(404).json({ message: "Product not found" });
      }

      // Get active offer
      const offer = await offerService.getActiveOfferForProduct(productId);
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
   * - products: Array of { id, name, price, hotelPrice, offer: {...} or null, ... }
   */
  app.get("/api/products/with-offers", async (req, res) => {
    try {
      const categoryId = req.query.categoryId as string | undefined;
      const includeOfferDetails = req.query.includeOfferDetails === "true";

      // Get all products (same logic as /api/products)
      let rawProducts = [];
      if (categoryId) {
        rawProducts = await storage.getProductsByCategoryId(categoryId);
      } else {
        rawProducts = await storage.getAllProducts();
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
              for (const [parentBase, parentProd] of parentProductsByBaseName) {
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

      // Fetch active offers for each product in parallel
      const productsWithOffers = await Promise.all(
        filteredProducts.map(async (p) => {
          const offer = await offerService.getActiveOfferForProduct(p.id);
          
          // If offer exists and includeOfferDetails is false, return minimal offer info
          const offerData = offer ? (includeOfferDetails ? offer : {
            id: offer.id,
            name: offer.name,
            promotionalPrice: offer.promotionalPrice,
            maxDiscountedQuantity: offer.maxDiscountedQuantity,
            validUntil: offer.validUntil,
          }) : null;

          return {
            ...p,
            offer: offerData,
          };
        })
      );

      res.json({ products: productsWithOffers });
    } catch (error) {
      console.error("Error fetching products with offers:", error);
      res.status(500).json({ message: "Failed to fetch products with offers" });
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

  // Create an order (no authentication required - supports guest checkout)
  app.post("/api/orders", async (req: any, res) => {
    try {
      console.log("📦 Incoming order body:", JSON.stringify(req.body, null, 2));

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
        // 🆕 Customer coordinates (for accurate delivery calculations and admin map display)
        customerLatitude: sanitizeNumber(body.customerLatitude),
        customerLongitude: sanitizeNumber(body.customerLongitude),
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
            ...(i.specialInstructions ? { specialInstructions: String(i.specialInstructions).trim() } : {}),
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

      // Recompute delivery fee server-side to ensure correct enforcement
      try {
        // Fetch global delivery settings instead of using chef-specific legacy defaults
        const rawSettings = await storage.getDeliverySettings();
        const deliverySettings = rawSettings.map(s => ({
          ...s,
          minOrderAmount: s.minOrderAmount === null ? undefined : s.minOrderAmount
        }));

        // 🛣️ Fetch admin-configured distance multiplier and apply it BEFORE fee calculation
        const roadDistanceMultiplier = await resolveRoadDistanceMultiplier();

        // Use the shared calculateDelivery utility that the frontend uses
        const { calculateDelivery } = await import("@shared/deliveryUtils");
        const chefThreshold = chef?.freeDeliveryThreshold ?? 0;
        const feeResult = calculateDelivery(addressDistance, sanitized.subtotal || 0, deliverySettings, roadDistanceMultiplier, chefThreshold);

        const minOrderAmount = feeResult.minOrderAmount || 0;
        const meetsMinimum = minOrderAmount > 0 && (sanitized.subtotal || 0) >= minOrderAmount;

        // Fee is waived if freeDeliveryEligible is natively true OR if subtotal meets the minimum order threshold
        const expectedDeliveryFee = (feeResult.freeDeliveryEligible || meetsMinimum) ? 0 : feeResult.deliveryFee;

        console.log("[SERVER] Recomputed delivery fee using Admin settings:", {
          baseFee: feeResult.deliveryFee,
          expectedDeliveryFee,
          isFreeDelivery: feeResult.freeDeliveryEligible || meetsMinimum,
          meetsMinimumThreshold: meetsMinimum,
          minOrderAmount,
          subtotal: sanitized.subtotal,
          addressDistance,
          appliedMultiplier: roadDistanceMultiplier
        });

        // Overwrite any client-supplied deliveryFee with server-calculated value
        (sanitized as any).deliveryFee = expectedDeliveryFee;

        // ✅ IMPORTANT: Always store RAW (unadjusted) distance in database
        // This ensures consistency regardless of multiplier settings changes
        // Multiplier is applied ONLY at calculation time (delivery fee, payout)
        (sanitized as any).distance = parseFloat(addressDistance.toFixed(2));

        // 🆕 Also store ADJUSTED distance (after multiplier) for admin transparency
        const { getRoadAdjustedDistance: getAdjustedDist } = await import("@shared/deliveryUtils");
        const adjustedDistance = getAdjustedDist(addressDistance, roadDistanceMultiplier);
        (sanitized as any).adjustedDistance = parseFloat(adjustedDistance.toFixed(2));

        console.log(`[DISTANCE-STORAGE] Storing raw Haversine distance: ${addressDistance}km`);
        console.log(`[DISTANCE-STORAGE] Storing adjusted distance: ${adjustedDistance}km (multiplier: ${roadDistanceMultiplier}x)`);
        console.log(`[DISTANCE-CONFIG] Road multiplier setting: ${roadDistanceMultiplier}x (${roadDistanceMultiplier === 1.0 ? 'DISABLED' : 'ENABLED'})`);
        
        // 🔍 DETAILED DEBUG LOG
        console.log("%c╔════════════════════════════════════════════════════╗", "color: #00aa00;");
        console.log("%c║ [SERVER] DISTANCE CALCULATION & STORAGE            ║", "color: #00aa00; font-weight: bold;");
        console.log("%c╚════════════════════════════════════════════════════╝", "color: #00aa00;");
        console.log("📍 RAW DISTANCE (Haversine formula):");
        console.log(`   Chef Coordinates: lat=${chefLat.toFixed(4)}, lon=${chefLon.toFixed(4)}`);
                   console.log("%c🛣️  ADJUSTED DISTANCE (with road multiplier):", "color: #ff8800; font-weight: bold;");
        console.log(`   Raw Distance: ${addressDistance.toFixed(2)} km`);
        console.log(`   Road Multiplier: ${roadDistanceMultiplier}x (${roadDistanceMultiplier === 1.0 ? "DISABLED - no adjustment" : "ENABLED"})`);
        console.log(`   Formula: ${addressDistance.toFixed(2)} × ${roadDistanceMultiplier} = ${adjustedDistance.toFixed(2)} km`);
        console.log(`   ➜ Final Adjusted: ${adjustedDistance.toFixed(2)} km`);
        console.log("%c✅ SAVING TO DATABASE:", "color: #00cc00; font-weight: bold;");
        console.log(`   orders.distance = ${addressDistance.toFixed(2)}`);
        console.log(`   orders.adjusted_distance = ${adjustedDistance.toFixed(2)}`);
        console.log("━".repeat(50));
        const deliveryPartnerPayout = await storage.calculateDeliveryPartnerPayout(
          adjustedDistance,
          sanitized.addressPincode  // Pass pincode for regional rate matching
        );
        
        console.log(`[DELIVERY-CALC] Raw distance: ${addressDistance}km, Adjusted: ${adjustedDistance}km, Multiplier: ${roadDistanceMultiplier}x`);
        (sanitized as any).deliveryPartnerPayout = deliveryPartnerPayout;

        console.log("[DELIVERY-PARTNER-PAYOUT] Calculated payout:", {
          distance: addressDistance.toFixed(2),
          pincode: sanitized.addressPincode || 'N/A',
          payout: deliveryPartnerPayout
        });

        // Recompute total to reflect server-side fee and discount
        // We MUST also subtract walletAmountUsed and bonusUsedAtCheckout just like the frontend

        // 🆕 Calculate platform fee (convenience fee) from payment settings
        let platformFee = 0;
        try {
          const paymentSettings = await db.query.paymentSettings.findFirst();

          if (paymentSettings && (paymentSettings as any).platformFeeEnabled) {
            const subtotalAmount = sanitized.subtotal || 0;
            const threshold = (paymentSettings as any).platformFeeWaiverThreshold || 200;

            if (subtotalAmount >= threshold) {
              platformFee = 0;
            } else if (subtotalAmount < 100) {
              platformFee = (paymentSettings as any).platformFeeBelow100 || 0;
            } else if (subtotalAmount < 200) {
              platformFee = (paymentSettings as any).platformFeeBelow200 || 0;
            } else {
              platformFee = (paymentSettings as any).platformFeeAbove200 || 0;
            }
          }
          (sanitized as any).platformFee = platformFee;
          console.log("[PLATFORM-FEE] Calculated fee from payment settings:", {
            subtotal: sanitized.subtotal,
            fee: platformFee,
            platformFeeEnabled: (paymentSettings as any)?.platformFeeEnabled,
            threshold: (paymentSettings as any)?.platformFeeWaiverThreshold
          });
        } catch (pfErr) {
          console.error("[PLATFORM-FEE] Error calculating fee:", pfErr);
          (sanitized as any).platformFee = 0; // Safe default if error
        }

        const baseTotal = (sanitized.subtotal || 0) + (sanitized.deliveryFee || 0) + platformFee - (sanitized.discount || 0);

        // Safely extract bonus and wallet amounts, defaulting to 0
        const bonusDeduction = (sanitized as any).bonusUsedAtCheckout || 0;
        const walletDeduction = (sanitized as any).walletAmountUsed || 0;

        (sanitized as any).total = Math.max(0, baseTotal - bonusDeduction - walletDeduction);

        console.log("[SERVER] Final recalculated total:", {
          subtotal: sanitized.subtotal,
          deliveryFee: sanitized.deliveryFee,
          platformFee: (sanitized as any).platformFee || 0,
          discount: sanitized.discount,
          bonusUsed: bonusDeduction,
          walletUsed: walletDeduction,
          finalTotal: (sanitized as any).total
        });
      } catch (feeErr) {
        console.error("Error computing delivery fee on server:", feeErr);
        return res.status(500).json({ message: "Failed to compute delivery fee" });
      }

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

      // 🔍 DEBUG: Log sanitized object before Zod parsing to check adjustedDistance type
      console.log("[ZOD-DEBUG] sanitized object before parsing:", {
        adjustedDistance: (sanitized as any).adjustedDistance,
        adjustedDistanceType: typeof (sanitized as any).adjustedDistance,
        distance: (sanitized as any).distance,
        distanceType: typeof (sanitized as any).distance,
      });

      const result = insertOrderSchema.safeParse(sanitized);
      if (!result.success) {
        console.error("❌ Order validation failed:", result.error.flatten());
        return res.status(400).json({
          message: "Invalid order data",
          errors: result.error.flatten(),
          received: sanitized,
        });
      }

      console.log("📦 [DEBUG] Sanitized order data - items:", JSON.stringify(sanitized.items, null, 2));
      console.log("📦 [DEBUG] Schema result data - items:", JSON.stringify(result.data.items, null, 2));

      // Extract authenticated userId (JWT) or auto-register new user
      let userId: string | undefined;
      let accountCreated = false;
      let generatedPassword: string | undefined;
      let emailSent = false;
      let appliedReferralBonus = 0;

      const referralCodeInput = (req.body as any).referralCode;

      // Log referral code receipt for debugging
      if (referralCodeInput) {
        console.log(`📱 Received referral code in order request: ${referralCodeInput}`);
      }

      if (req.headers.authorization?.startsWith("Bearer ")) {
        const token = req.headers.authorization.substring(7);
        const payload = verifyUserToken(token);
        if (payload?.userId) userId = payload.userId;
      }

      // Auto-register user if phone is provided and we don't already have a valid userId
      // Phone is the PRIMARY identifier (unique per account)
      if (!userId && sanitized.phone) {
        let user = await storage.getUserByPhone(sanitized.phone);

        if (!user) {
          // ✅ FIX 1: CREATE USER BEFORE ORDER (for new users)
          // This ensures order will have userId immediately, avoiding wallet deduction issues
          console.log(`📝 New phone ${sanitized.phone} detected. Creating account before order...`);
          const generatedPwd = sanitized.phone.slice(-6);
          const passwordHash = await hashPassword(generatedPwd);

          user = await storage.createUser({
            name: sanitized.customerName,
            phone: sanitized.phone,
            email: sanitized.email || null,
            address: sanitized.address || null,
            passwordHash,
            referralCode: null,
            walletBalance: 0,
            latitude: customerLatitude,
            longitude: customerLongitude,
          });

          accountCreated = true;
          generatedPassword = generatedPwd;
          console.log(`✅ New user created before order: ${user.id} - Phone: ${sanitized.phone}`);
        } else {
          // EXISTING PHONE = Use existing account
          console.log(`✅ Existing account found with phone: ${sanitized.phone}`);
          await storage.updateUserLastLogin(user.id);

          // Update user coordinates if they've changed (for accurate future delivery fees)
          if (user.latitude !== customerLatitude || user.longitude !== customerLongitude) {
            try {
              await storage.updateUser(user.id, {
                latitude: customerLatitude,
                longitude: customerLongitude,
              });
              console.log(`📍 Updated user coordinates: ${customerLatitude}, ${customerLongitude}`);
            } catch (updateErr) {
              console.warn(`⚠️ Failed to update user coordinates:`, updateErr);
              // Don't fail the order if coordinate update fails
            }
          }

          accountCreated = false;
        }

        userId = user.id;
      }

      // ✅ FIX 3: DEBUG REFERRAL CODE
      if (referralCodeInput) {
        console.log(`🎁 [DEBUG-REFERRAL] Referral Code: ${referralCodeInput}, UserId: ${userId}`);
      }

      // ✅ FIX 2: PASS userId TO ORDER (guaranteed to exist for new users now)
      const orderPayload: any = {
        ...result.data,
        paymentStatus: "pending",
        userId,
        referralCode: referralCodeInput ? referralCodeInput.trim().toUpperCase() : null,
        // ✅ Google Pay verification fields
        paymentSource: "google-pay",
        expectedPayerPhone: sanitized.phone,
        paymentVerificationKey: `Order#${Date.now()}`,
        verificationAttempts: 0,
        // ✅ Set payment expiry (30 minutes from now) - CRITICAL for reliable expiry logic
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      };

      // 🔍 DEBUG: Log what's in orderPayload before insertion
      console.log("[PAYLOAD-DEBUG] orderPayload distance fields:", {
        distance: orderPayload.distance,
        adjustedDistance: orderPayload.adjustedDistance,
        distanceType: typeof orderPayload.distance,
        adjustedDistanceType: typeof orderPayload.adjustedDistance,
      });

      console.log("📦 Creating order with userId:", userId, "accountCreated:", accountCreated);

      // Determine chefId if missing
      if (!orderPayload.chefId && orderPayload.items.length > 0) {
        const firstProduct = await storage.getProductById(orderPayload.items[0].id);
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

          let product = await storage.getProductById(item.id);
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
            const allProducts = await storage.getAllProducts();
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
              const [createdOrder] = await db.insert(orders).values(orderPayload).returning();
              order = createdOrder;
            } else {
              await db.transaction(async (tx) => {
                const { deliveryTimeSlots, orders } = await import("@shared/schema");
                const { eq, and, not, sql } = await import("drizzle-orm");
  
                const [lockedSlot] = await tx.select()
                  .from(deliveryTimeSlots)
                  .where(eq(deliveryTimeSlots.id, orderPayload.deliverySlotId))
                  .for('update');
                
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
                
                const [createdOrder] = await tx.insert(orders).values(orderPayload).returning();
                order = createdOrder;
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
            
            order = await storage.createOrder(orderPayload);
          }
        } catch (error: any) {
          console.warn("Error validating/creating scheduled order:", error);
          return res.status(400).json({ message: error.message || "Failed to process delivery slot" });
        }
      } else {
        // Instant/No slot
        order = await storage.createOrder(orderPayload);
      }

      console.log("✅ Order created successfully:", order.id);
      console.log(`📋 Order Details: userId=${userId}, walletAmountUsed=${order.walletAmountUsed}`);

      // Generate access token for newly created users
      let accessToken: string | undefined;
      if (accountCreated && userId) {
        const user = await storage.getUser(userId);
        if (user) {
          accessToken = generateAccessToken(user);
        }
      }

      // 🚀 SEND RESPONSE IMMEDIATELY - Move heavy operations to background
      res.status(201).json({
        ...order,
        accountCreated,
        defaultPassword: accountCreated ? generatedPassword : undefined,
        emailSent: accountCreated ? emailSent : undefined,
        accessToken: accountCreated ? accessToken : undefined,
        appliedReferralBonus: appliedReferralBonus > 0 ? appliedReferralBonus : undefined,
      });

      // ============================================
      // BACKGROUND OPERATIONS (non-blocking)
      // ============================================

      // Record coupon usage with per-user tracking (background)
      (async () => {
        try {
          if (orderPayload.couponCode && userId) {
            await storage.recordCouponUsage(orderPayload.couponCode, userId, order.id);
          } else if (orderPayload.couponCode) {
            await storage.incrementCouponUsage(orderPayload.couponCode);
          }
        } catch (err) {
          console.error("⚠️ Error recording coupon usage:", err);
        }
      })();

      // Complete referral bonus if this is user's first order (background)
      (async () => {
        try {
          if (userId) {
            console.log(`🔍 [REFERRAL-COMPLETION] Looking for pending referral for userId: ${userId}`);
            const { db: database } = await import("@shared/db");
            const { referrals: referralsTable } = await import("@shared/db");
            const { eq, and } = await import("drizzle-orm");

            const pendingReferral = await database.query.referrals.findFirst({
              where: (r, { eq, and }) => and(
                eq(r.referredId, userId),
                eq(r.status, "pending")
              ),
            });

            console.log(`📊 [REFERRAL-COMPLETION] Pending referral lookup:`, {
              found: !!pendingReferral,
              referralId: pendingReferral?.id,
              status: pendingReferral?.status,
            });

            if (pendingReferral) {
              console.log(`✅ [REFERRAL-COMPLETION] Found pending referral, completing...`);
              // Execute referral completion in a database transaction
              await database.transaction(async (tx) => {
                // Get referred user info using transaction client
                const referredUser = await tx.query.users.findFirst({
                  where: (u, { eq }) => eq(u.id, userId),
                });

                // Mark referral as completed
                await tx.update(referralsTable)
                  .set({
                    status: "completed",
                    referredOrderCompleted: true,
                    completedAt: new Date()
                  })
                  .where(eq(referralsTable.id, pendingReferral.id));

                // Add bonus to referrer's wallet with proper wallet transaction
                await storage.createWalletTransaction({
                  userId: pendingReferral.referrerId,
                  amount: pendingReferral.referrerBonus,
                  type: "referral_bonus",
                  description: `Referral bonus: ${referredUser?.name || 'User'} completed their first order using your code`,
                  referenceId: pendingReferral.id,
                  referenceType: "referral",
                }, tx);

                console.log(`✅ [REFERRAL-COMPLETION] Bonus credited to referrer:`, {
                  referrerId: pendingReferral.referrerId,
                  amount: pendingReferral.referrerBonus,
                  referralId: pendingReferral.id,
                });
              });
            } else {
              console.log(`📋 [REFERRAL-COMPLETION] No pending referral found for user ${userId}`);
            }
          }
        } catch (err) {
          console.error("⚠️ Error processing referral bonus:", err);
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
      res.status(500).json({ message: error.message || "Failed to create order" });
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
      // Allow query by phone for guest users
      else if (req.query.phone) {
        const allOrders = await storage.getAllOrders();
        const userOrders = allOrders.filter(order => order.phone === req.query.phone);
        res.json(userOrders);
      }
      else {
        console.log("GET /api/orders - No valid authentication method found");
        res.status(401).json({ message: "Authentication required or provide phone number" });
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

      // Allow unauthenticated access for order tracking (users receive order ID after placing order)
      const order = await storage.getOrderById(id);

      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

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
      let chefId: string | null = null;
      let targetId = id;
      let paymentNotificationDetails: {
        userName: string;
        userPhone: string;
        amount: number;
      } | null = null;

      const order = await storage.getOrderById(id);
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
  app.post("/api/orders/:id/payment-confirmed", async (req, res) => {
    try {
      const { id } = req.params;

      const order = await storage.getOrderById(id);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }

      let accessToken: string | undefined;
      let refreshToken: string | undefined;
      let userCreated = false;
      let appliedReferralBonus = 0;

      // 🔍 DIAGNOSTICS: Log order state at payment confirmation
      console.log(`📊 [PAYMENT-CONFIRMED-DIAGNOSTICS] Order ${id}:`, {
        userIdExists: !!order.userId,
        hasReferralCode: !!order.referralCode,
        referralCode: order.referralCode || 'NULL',
        phone: order.phone,
        customerName: order.customerName,
      });

      // Check if order userId is null (new user) - create account on payment confirmation
      if (!order.userId) {
        console.log(`📝 Payment confirmed for new user order ${id} - Creating user account`);

        let user = await storage.getUserByPhone(order.phone);

        if (!user) {
          // Create new user account with default password (last 6 digits of phone)
          const generatedPassword = order.phone.slice(-6);
          const passwordHash = await hashPassword(generatedPassword);

          user = await storage.createUser({
            name: order.customerName,
            phone: order.phone,
            email: order.email || null,
            address: order.address || null,
            passwordHash,
            referralCode: null,
            walletBalance: 0,
            latitude: null,
            longitude: null,
          });

          // ✅ Generate and assign referral code for new user
          try {
            const referralCode = await storage.generateReferralCode(user.id);
            console.log(`✅ Referral code generated for new user ${user.id}: ${referralCode}`);
            user.referralCode = referralCode;
          } catch (error: any) {
            console.warn(`⚠️ Failed to generate referral code: ${error.message}`);
            // Non-blocking - order still proceeds
          }

          console.log(`✅ New user created on payment confirmation: ${user.id} - Phone: ${order.phone}`);
          userCreated = true;

          // Send combined welcome + order confirmation email if email provided
          if (SEND_SUBSCRIPTION_EMAILS && order.email) {
            const itemsForEmail = ((order.items as any[]) || []).map((item: any) => ({
              name: item.name,
              quantity: item.quantity,
              price: item.hotelPrice || item.price,
            }));

            const emailSent = await sendOrderConfirmationEmail(order.email, {
              customerName: order.customerName,
              phone: order.phone,
              password: generatedPassword,
              orderId: order.id,
              items: itemsForEmail,
              subtotal: order.subtotal as number,
              deliveryFee: order.deliveryFee as number,
              total: order.total as number,
              deliveryAddress: order.address as string,
              estimatedDeliveryTime: "30-45 minutes",
              chefName: order.chefName || undefined,
              chefPhone: order.chefName ? (await storage.getChefById(order.chefId || ""))?.phone || undefined : undefined,
            });

            if (emailSent) {
              console.log(`✅ Order confirmation email sent to ${order.email}`);
            }
          } else if (order.email) {
            console.log(`📧 Subscription email disabled. Order confirmation skipped for ${order.email}`);
          }

          // Update order with new userId
          await db.update(orders).set({ userId: user.id }).where(eq(orders.id, id));
          order.userId = user.id;

          // Generate tokens for immediate login
          accessToken = generateAccessToken(user);
          refreshToken = generateRefreshToken(user);

          // ✅ FIX 1: Referral creation now happens once after payment confirmed (see line ~2620)
          // Skip creation here - prevent duplicate attempts
        } else {
          console.log(`👤 User already exists with phone ${order.phone}, linking to order`);

          // 🔍 DIAGNOSTICS: Log existing user state
          console.log(`📊 [EXISTING-USER-DIAGNOSTICS]:`, {
            userId: user.id,
            hasReferralCode: !!order.referralCode,
            referralCode: order.referralCode || 'NULL',
          });

          // 🔍 CHECK: Is this user's first use after account was auto-created by admin?
          // Get user's order count BEFORE this payment to detect if this is first login
          const userOrderCount = await db.select()
            .from(orders)
            .where(eq(orders.userId, user.id))
            .then((rows: any) => rows.length);

          const isFirstLoginAfterAdminCreation = userOrderCount === 0 &&
            user.createdAt &&
            (Date.now() - new Date(user.createdAt).getTime()) < 3600000; // Within 1 hour of creation

          console.log(`[DROPDOWN USER] User order count: ${userOrderCount}, isFirstLogin: ${isFirstLoginAfterAdminCreation}`);

          // Link existing user to order
          await db.update(orders).set({ userId: user.id }).where(eq(orders.id, id));
          order.userId = user.id;

          // Generate tokens for login
          accessToken = generateAccessToken(user);
          refreshToken = generateRefreshToken(user);

          // ✅ If this is first login after admin created account, treat as "account just activated"
          // Frontend will show account dialog with welcome message + track order
          if (isFirstLoginAfterAdminCreation) {
            userCreated = true;  // Signal frontend to show account dialog
            console.log(`[DROPDOWN USER] First login detected - showing account dialog`);
          }

          // ✅ FIX 2: Referral creation now happens once after payment confirmed (see line ~2620)
          // Skip creation here - prevent duplicate attempts
        }
      } else {
        console.log(`👤 User already linked to order ${id} (userId: ${order.userId}). Generating tokens for potential auto-login.`);

        // 🔍 DIAGNOSTICS: Log pre-linked user state
        console.log(`📊 [PRE-LINKED-USER-DIAGNOSTICS]:`, {
          userId: order.userId,
          hasReferralCode: !!order.referralCode,
          referralCode: order.referralCode || 'NULL',
          phone: order.phone,
        });

        const existingUser = await storage.getUser(order.userId);
        if (existingUser) {
          accessToken = generateAccessToken(existingUser);
          refreshToken = generateRefreshToken(existingUser);
          console.log(`✅ Tokens generated for existing user: ${existingUser.id}`);
        }

        // ✅ FIX 3: Referral creation now happens once after payment confirmed (see line ~2620)
        // Skip creation here - prevent duplicate attempts
      }

      // Check if order was already paid (for idempotency)
      // Note: We already fetched this at the start as 'order', but get a fresh read for paranoia
      const orderPaymentCheck = await storage.getOrderById(id);
      const isIdempotentCall = orderPaymentCheck?.paymentStatus === "paid";

      if (isIdempotentCall) {
        console.log(`⏭️ Order ${id} already marked as paid. Skipping payment processing...`);
        // Still return the order to client, but don't process again
        res.json({
          message: "Payment already confirmed for this order",
          order: orderPaymentCheck,
        });
        return;
      }

      // ============================================================================
      // 💳 ATOMIC PAYMENT CONFIRMATION + WALLET DEDUCTION (PHASE 2)
      // ============================================================================
      // ✅ KEY CHANGE: Order is marked "paid" ONLY if wallet deduction succeeds
      // This prevents financial leaks (order paid but wallet not deducted)
      // Now handles errors properly - if wallet fails, payment fails
      // ============================================================================

      let walletUpdateResult = null;
      let updatedOrder = null;

      try {
        console.log(`\n💳 ⚠️ [ATOMIC-PHASE2] Starting atomic payment confirmation + wallet deduction`);
        console.log(`💳 [ATOMIC] Order: ${id}, Wallet Amount: ₹${order?.walletAmountUsed || 0}, User: ${order?.userId}`);

        // ✅ Call atomic function - this is now the ONLY place order gets marked "paid"
        // If wallet fails, entire transaction rolls back (order stays unpaid)
        // Order.userId is guaranteed to exist (created before order creation now)
        walletUpdateResult = await storage.confirmPaymentAndDeductWallet(
          id,
          order?.walletAmountUsed,
          order?.userId as string
        );

        updatedOrder = walletUpdateResult.order;

        if (walletUpdateResult.walletDeducted) {
          console.log(`✅ [WALLET] Wallet deducted: ₹${order?.walletAmountUsed}, New balance: ₹${walletUpdateResult.newWalletBalance}`);
          // 📣 Broadcast wallet update to customer in real-time
          if (walletUpdateResult.newWalletBalance !== undefined && order?.userId) {
            broadcastWalletUpdate(order.userId, walletUpdateResult.newWalletBalance);
            console.log(`✅ [WALLET] Broadcast sent to user ${order.userId}`);
          }
        } else {
          console.log(`⏭️ [WALLET] Wallet deduction not needed or idempotent call`);
        }

        // ✅ FIX 4: CREATE REFERRAL AFTER PAYMENT CONFIRMS
        if (updatedOrder?.referralCode && updatedOrder?.userId) {
          try {
            const referrer = await storage.getUserByReferralCode(updatedOrder.referralCode);

            if (referrer && referrer.id !== updatedOrder.userId) {
              // ✅ FIX 1: PREVENT DUPLICATE REFERRALS - check if already exists
              const existingReferral = await storage.getReferralByReferredId(updatedOrder.userId);

              if (!existingReferral) {
                console.log(`[REFERRAL] Creating referral after payment confirm - Referrer: ${referrer.id}, Referred: ${updatedOrder.userId}`);
                await storage.createReferral(referrer.id, updatedOrder.userId);
                console.log(`✅ [REFERRAL] Referral created successfully`);
              } else {
                console.log(`[REFERRAL] Skipped - referral already exists for user ${updatedOrder.userId}`);
              }
            }
          } catch (refError: any) {
            console.warn(`⚠️ [REFERRAL] Error creating referral:`, refError.message);
            // Don't fail payment if referral creation fails
          }
        }

        console.log(`✅ [ATOMIC] Payment confirmed - Order marked paid + Wallet deducted`);

        // 📢 BROADCAST ON PAYMENT CONFIRMATION
        if (updatedOrder) {
          console.log(`\n📣 PAYMENT CONFIRMED - BROADCASTING TO CHEF & ALL AVAILABLE DELIVERY PERSONNEL`);

          // Broadcast to Chef/Partner
          console.log(`\n  1️⃣ Broadcasting to Chef (chefId: ${updatedOrder.chefId})...`);
          broadcastNewOrder(updatedOrder);

          // Broadcast to ALL available delivery personnel (regardless of assignment)
          console.log(`  2️⃣ Broadcasting to ALL available delivery personnel...`);
          await broadcastPreparedOrderToAvailableDelivery(updatedOrder);

          console.log(`✅ BROADCAST COMPLETE - Chef and delivery personnel notified on payment confirmation\n`);
        }

      } catch (paymentError: any) {
        // ❌ If wallet deduction fails, entire payment fails
        // Order is NOT marked as paid (transaction rolled back)
        console.error("❌ [ATOMIC] PAYMENT FAILED - Wallet deduction error:", paymentError.message);
        res.status(400).json({
          message: "Payment confirmation failed",
          error: paymentError.message || "Wallet deduction error",
          details: paymentError.message.includes("Insufficient wallet balance")
            ? "Not enough wallet balance for this order"
            : "Payment processing error",
        });
        return;
      }

      // ✅ MARK PENDING CHECKOUTS AS ABANDONED when payment is confirmed
      // If user had abandoned carts (pending checkouts) for same phone, mark them as abandoned
      // since they're now proceeding with payment
      if (updatedOrder?.phone) {
        try {
          const pendingForPhone = await storage.getPendingCheckoutsByPhone(updatedOrder.phone);
          const pendingIds = pendingForPhone
            .filter(pc => pc.status === "pending" && pc.id !== updatedOrder.id) // Exclude this order
            .map(pc => pc.id);

          if (pendingIds.length > 0) {
            console.log(`[PENDING-CHECKOUT-CLEANUP] Marking ${pendingIds.length} pending checkouts as abandoned for phone ${updatedOrder.phone}`);

            // Mark all old pending checkouts as abandoned
            for (const pendingId of pendingIds) {
              await storage.updatePendingCheckout(pendingId, {
                status: "abandoned",
              } as any);
            }

            console.log(`✅ [PENDING-CHECKOUT-CLEANUP] Marked as abandoned:`, pendingIds);
          }
        } catch (cleanupError: any) {
          console.warn(`⚠️ [PENDING-CHECKOUT-CLEANUP] Error marking pending checkouts as abandoned:`, cleanupError.message);
          // Don't fail payment confirmation if cleanup fails
        }
      }

      const response: any = {
        message: "Payment confirmation received",
        order: updatedOrder,
      };

      // ✅ HANDLE ALL SCENARIOS + RETURN USER DATA FOR TRACK PAGE:
      // userCreated=true means: Show account dialog (NEW user OR first login after admin creation)
      // userCreated=false means: Auto-login without dialog (regular existing user)
      if (userCreated) {
        // Scenario 2 (new user) OR Scenario 1B (first login after admin creation - dropout user)
        response.userCreated = true;  // Frontend will show account dialog
        response.accessToken = accessToken;
        response.refreshToken = refreshToken;

        // Include the default password for display in account dialog
        // For new users: generated just now (last 6 digits of phone)  
        // For first login: also last 6 digits of phone (what admin would have given them)
        response.defaultPassword = order.phone.slice(-6);

        // Include applied referral bonus if any  
        if (appliedReferralBonus > 0) {
          response.appliedReferralBonus = appliedReferralBonus;
        }
      } else if (accessToken && refreshToken) {
        // Scenario 1A: Existing user (not first login), auto-login
        response.userCreated = false;  // No account dialog needed
        response.accessToken = accessToken;
        response.refreshToken = refreshToken;
        console.log(`✅ [RESPONSE] Returning tokens for existing user auto-login`);
      }

      // 📣 BROADCAST to admin, partner/chef, and delivery boy in real-time
      if (updatedOrder) {
        console.log(`\n📣 Broadcasting payment confirmation for order ${updatedOrder.id}`);
        broadcastOrderUpdate(updatedOrder);
      }

      // Prepare a WhatsApp link for the frontend to open (user-triggered, avoids paid API)
      try {
        if (updatedOrder?.chefId) {
          const chef = await storage.getChefById(updatedOrder.chefId);
          if (chef?.phone) {
            const itemsSummary = ((updatedOrder.items as any[]) || [])
              .map((i: any) => `${i.name} x${i.quantity}`)
              .join(", ");
            const message = `🍽️ New Order Received!\n\nOrder ID: ${updatedOrder.id}\nItems: ${itemsSummary}\nDelivery Time: ${updatedOrder.deliveryTime || "ASAP"}\nAddress: ${updatedOrder.address}\n\nPlease accept and start preparation.`;
            const whatsappUrl = `https://wa.me/${chef.phone}?text=${encodeURIComponent(message)}`;
            // Attach WhatsApp URL to the API response so the frontend can open it when user clicks "I Paid"
            (response as any).whatsappUrl = whatsappUrl;
            console.log(`[WHATSAPP READY] Chef ${chef.name} (masked): ${String(chef.phone).slice(-4).padStart(String(chef.phone).length, '*')}`);
          } else {
            console.warn("[WHATSAPP READY] Missing chef phone for chefId:", updatedOrder.chefId);
          }
        }
      } catch (waErr: any) {
        console.error("[WHATSAPP ERROR]", waErr?.message || waErr);
      }

      // ✅ SEND ADMIN EMAIL NOTIFICATION on payment confirmation (background)
      (async () => {
        try {
          console.log(`\n📧 [ADMIN-EMAIL] Sending admin email notification for payment confirmation`);
          
          const adminUsers = await storage.getAllAdmins();
          const adminEmails = adminUsers
            .filter(a => a.email && a.email.trim().length > 0)
            .map(a => a.email.trim());

          if (adminEmails.length === 0) {
            console.warn(`⚠️ [ADMIN-EMAIL] No admin emails found - skipping email notification`);
          } else {
            console.log(`📧 [ADMIN-EMAIL] Found ${adminEmails.length} admin(s) to notify: [${adminEmails.join(", ")}]`);

            // Parse items array
            let itemsArray: Array<{ name: string; quantity: number; price: number }> | undefined;
            if (typeof updatedOrder?.items === 'string') {
              try {
                itemsArray = JSON.parse(updatedOrder.items);
              } catch (e) {
                itemsArray = [];
              }
            } else if (Array.isArray(updatedOrder?.items)) {
              itemsArray = updatedOrder.items;
            } else {
              itemsArray = undefined;
            }

            // Build complete address
            const completeAddress = [
              updatedOrder?.addressBuilding,
              updatedOrder?.addressStreet,
              updatedOrder?.addressArea,
              updatedOrder?.addressCity,
              updatedOrder?.addressPincode
            ].filter(Boolean).join(", ");

            // Get chef name if assigned
            let chefName: string | null = null;
            if (updatedOrder?.chefId) {
              const chef = await storage.getChefById(updatedOrder.chefId);
              if (chef) chefName = chef.name;
            }

            const adminEmailParams: AdminOrderNotificationParams = {
              orderId: updatedOrder?.id || "",
              customerName: updatedOrder?.customerName || "",
              customerPhone: updatedOrder?.phone || "",
              customerEmail: updatedOrder?.email || null,
              chefName: chefName,
              chefPhone: chefName ? (await storage.getChefById(updatedOrder?.chefId || ""))?.phone || undefined : undefined,
              items: itemsArray || [],
              subtotal: updatedOrder?.subtotal || 0,
              deliveryFee: updatedOrder?.deliveryFee || 0,
              platformFee: 0,
              total: updatedOrder?.total || 0,
              deliveryAddress: completeAddress,
              addressPincode: updatedOrder?.addressPincode || null,
              deliveryTime: updatedOrder?.deliveryTime || null,
              paymentStatus: "CONFIRMED",
            };

            const emailSent = await sendAdminOrderNotification(adminEmails, adminEmailParams);
            
            if (emailSent) {
              console.log(`✅ [ADMIN-EMAIL] Admin notification email sent successfully`);
            } else {
              console.warn(`⚠️ [ADMIN-EMAIL] Failed to send admin notification email`);
            }
          }
        } catch (err: any) {
          console.error("❌ [ADMIN-EMAIL] Error sending admin email notification:", err.message);
          // Don't fail payment confirmation if email fails
        }
      })();

      res.json(response);
    } catch (error: any) {
      console.error("Error confirming payment:", error);
      res.status(500).json({ message: error.message || "Failed to confirm payment" });
    }
  });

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

      console.log(`📋 Order found - Current Status: ${order.status}, Payment: ${order.paymentStatus}`);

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
        const [existing] = await tx.select().from(orders).where(eq(orders.id, id)).limit(1);
        if (!existing) return null;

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
  app.get("/api/pending-checkouts/by-phone/:phone", async (req, res) => {
    try {
      const { phone } = req.params;

      if (!phone) {
        return res.status(400).json({ message: "Phone number required" });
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
  app.get("/api/admin/pending-checkouts", async (req: any, res) => {
    try {
      // Optional: Add admin authentication check here
      const pending = await storage.getAllPendingCheckouts();
      res.json(pending);
    } catch (error: any) {
      console.error("Error fetching all pending checkouts:", error);
      res.status(500).json({ message: error.message || "Failed to fetch pending checkouts" });
    }
  });

  // Admin: Delete pending checkout (manual cleanup)
  app.delete("/api/admin/pending-checkouts/:id", async (req: any, res) => {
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
        .where(eq(orders.pendingCheckoutId, id))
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
        paymentStatus: "paid" as const, // Automatically mark as paid since they clicked "I Paid"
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
              
              // ✅ Store raw distance (never pre-adjusted)
              (orderData as any).distance = parseFloat(addressDistance.toFixed(2));
              
              // 🆕 Also store ADJUSTED distance for admin transparency
              const adjustedDistance = getRoadAdjustedDistance(addressDistance, roadDistanceMultiplier);
              (orderData as any).adjustedDistance = parseFloat(adjustedDistance.toFixed(2));
              
              // Apply multiplier at calculation time for payout
              (orderData as any).deliveryPartnerPayout = await storage.calculateDeliveryPartnerPayout(
                adjustedDistance,
                (orderData as any).addressPincode
              );

              console.log(`[PENDING-CHECKOUT] Computed order distance: raw=${(orderData as any).distance}km, adjusted=${(orderData as any).adjustedDistance}km, payout: ₹${(orderData as any).deliveryPartnerPayout}`);
            }
          }
        } catch (err) {
          console.warn(`[PENDING-CHECKOUT] Failed to compute payout distance for order confirmation:`, err);
        }
      }

      const order = await storage.createOrder(orderData);

      // Send WebSocket notification
      const { broadcastNewOrder } = await import("./websocket");
      broadcastNewOrder(order);

      // Mark pending checkout as confirmed
      await storage.markPendingCheckoutAsConfirmedAndDeleted(id, order.id);

      res.json({ message: "Order created successfully", order });
    } catch (error: any) {
      console.error("[PENDING-CHECKOUT] Error creating order from checkout:", error);
      res.status(500).json({ message: error.message || "Failed to create order" });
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

  // Get all chefs
  app.get("/api/chefs", async (_req, res) => {
    try {
      const cached = getCache("chefs");
      const chefs = cached || await storage.getChefs();
      
      if (!cached) {
        setCache("chefs", chefs, 5 * 60 * 1000); // 5 min TTL
      }

      // ✅ Add calculated status to each chef (dynamic, not cached)
      const chefsWithStatus = chefs.map((chef: any) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...chef,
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

      const allChefs = await storage.getChefs();

      console.log(`\n🔍 [DEBUG] /api/chefs/by-area called:`);
      console.log(`   Requested area: "${areaName}"`);
      console.log(`   All chefs in database:`);
      allChefs.forEach(c => {
        console.log(`     - ${c.name}: addressArea="${(c as any).addressArea || (c as any).address_area || 'null'}"`);
      });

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

      console.log(`   Filtered result: ${filteredChefs.length} chef(s) found`);
      filteredChefs.forEach(c => {
        const area = (c as any).addressArea || (c as any).address_area || "No restriction";
        console.log(`     ✅ ${c.name} (${area})`);
      });
      console.log('');

      // ✅ Add calculated status to each chef
      const chefsWithStatus = filteredChefs.map((chef: any) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...chef,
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

      if (isNaN(userLat) || isNaN(userLon) || isNaN(maxDistanceKm)) {
        return res.status(400).json({ error: "Invalid coordinates or distance" });
      }

      const allChefs = await storage.getChefs();

      console.log(`\n🗺️ [DEBUG] /api/chefs/by-location called:`);
      console.log(`   User location: (${userLat}, ${userLon})`);
      console.log(`   Max search radius: ${maxDistanceKm}km`);

      // Calculate distance to each chef and filter
      type ChefWithDistance = (typeof allChefs[0]) & { distanceFromUser?: number };

      const chefsWithDistance: ChefWithDistance[] = allChefs.map(chef => {
        // Haversine formula to calculate distance
        const R = 6371; // Earth's radius in km
        const lat1 = userLat * (Math.PI / 180);
        const lat2 = (chef.latitude || 19.0728) * (Math.PI / 180);
        const deltaLat = ((chef.latitude || 19.0728) - userLat) * (Math.PI / 180);
        const deltaLon = ((chef.longitude || 72.8826) - userLon) * (Math.PI / 180);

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

      console.log(`   Found ${nearbyChefs.length} nearby chef(s):`);
      nearbyChefs.forEach(c => {
        console.log(`     ✅ ${(c as any).name} - ${c.distanceFromUser}km away (max: ${(c as any).maxDeliveryDistanceKm || 5}km)`);
      });
      console.log('');

      // ✅ Add calculated status to each chef
      const chefsWithStatus = nearbyChefs.map((chef: any) => {
        const config = buildRestaurantConfig(chef);
        const status = calculateRestaurantStatus(config);
        return {
          ...chef,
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

      const key = `pincode-${pincode}`;
      const cached = getCache(key);
      if (cached) {
        console.log(`\n📍 [DEBUG] /api/chefs/by-pincode cache hit for pincode: ${pincode}`);
        return res.json(cached);
      }

      const allChefs = await storage.getChefs();

      console.log(`\n📍 [DEBUG] /api/chefs/by-pincode called with pincode: ${pincode}`);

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
          ...chef,
          isCurrentlyOpen: status.isCurrentlyOpen,
          currentScheduleStatus: status.reason,
          nextOpeningTime: status.nextOpeningTime,
          currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt
        };
      });

      setCache(key, chefsWithStatus, 60 * 60 * 1000); // 1 hour TTL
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

      const allChefs = await storage.getChefs();

      // Get all unique areas and their center points
      const areaMap = new Map<string, { count: number; totalLat: number; totalLon: number }>();

      allChefs.forEach(chef => {
        const area = (chef as any).addressArea || (chef as any).address_area;
        if (area) {
          const existing = areaMap.get(area) || { count: 0, totalLat: 0, totalLon: 0 };
          existing.count++;
          existing.totalLat += (chef.latitude || 19.0728); // Default to Kurla West
          existing.totalLon += (chef.longitude || 72.8826);
          areaMap.set(area, existing);
        }
      });

      // Calculate center point for each area
      const areas: Array<{ name: string; centerLat: number; centerLon: number }> = [];
      areaMap.forEach((data, area) => {
        areas.push({
          name: area,
          centerLat: data.totalLat / data.count,
          centerLon: data.totalLon / data.count,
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
      const allChefs = await storage.getChefs();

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
          latitude: data.count > 0 ? data.totalLat / data.count : null,
          longitude: data.count > 0 ? data.totalLon / data.count : null,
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
    try {
      const { chefId } = req.params;

      // Prevent matching with category endpoint - check if it looks like a chef ID
      // Chef IDs typically contain "chef" or are nanoid/uuid format
      // Category IDs are like "cat-roti", "cat-lunch" etc.
      if (!chefId || chefId.startsWith('cat-')) {
        // This looks like a category ID, not a chef ID
        const chefs = await storage.getChefsByCategory(chefId);
        
        // ✅ Add calculated status to each chef
        const chefsWithStatus = chefs.map((chef: any) => {
          const config = buildRestaurantConfig(chef);
          const status = calculateRestaurantStatus(config);
          return {
            ...chef,
            isCurrentlyOpen: status.isCurrentlyOpen,
            currentScheduleStatus: status.reason,
            nextOpeningTime: status.nextOpeningTime,
            currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
            effectiveMode: chef.fulfillmentMode || 'both'
          };
        });
        return res.json(chefsWithStatus);
      }

      const chef = await storage.getChefById(chefId);
      if (!chef) {
        return res.status(404).json({ message: "Chef not found" });
      }

      // ✅ Add calculated status
      const config = buildRestaurantConfig(chef);
      const status = calculateRestaurantStatus(config);
      const chefWithStatus = {
        ...chef,
        isCurrentlyOpen: status.isCurrentlyOpen,
        currentScheduleStatus: status.reason,
        nextOpeningTime: status.nextOpeningTime,
        currentSchedulePeriodEndsAt: status.currentSchedulePeriodEndsAt,
        effectiveMode: chef.fulfillmentMode || 'both'
      };

      res.json(chefWithStatus);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch chef" });
    }
  });

  // Calculate delivery fee based on distance (using admin settings)
  app.post("/api/calculate-delivery", async (req, res) => {
    try {
      const { latitude, longitude, chefId, subtotal = 0 } = req.body;

      if (!latitude || !longitude) {
        res.status(400).json({ message: "Latitude and longitude are required" });
        return;
      }

      // Get chef location (REQUIRED - no hardcoded defaults)
      if (!chefId) {
        res.status(400).json({ message: "Chef ID is required to calculate delivery fee" });
        return;
      }

      const fetchedChef = await storage.getChefById(chefId);
      if (!fetchedChef) {
        res.status(404).json({ message: "Chef not found" });
        return;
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
      const deliveryCalc = calculateDelivery(distance, subtotal, deliverySettings, roadDistanceMultiplier, chefForCalc?.freeDeliveryThreshold ?? 0);

      res.json({
        distance,
        deliveryFee: deliveryCalc.deliveryFee,
        deliveryRangeName: deliveryCalc.deliveryRangeName,
        freeDeliveryEligible: deliveryCalc.freeDeliveryEligible,
        amountForFreeDelivery: deliveryCalc.amountForFreeDelivery,
        estimatedTime: Math.ceil(distance * 2 + 15)
      });
    } catch (error) {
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

  // Public subscription endpoint - allows subscribing without login (auto-creates user account)
  app.post("/api/subscriptions/public", async (req, res) => {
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
      const existingGuestUser = await storage.getUserByPhone(sanitizedPhone);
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

      // Check if user exists, if not create one
      let user = await storage.getUserByPhone(sanitizedPhone);
      let isNewUser = false;
      let generatedPassword: string | undefined;
      let emailSent = false;

      if (!user) {
        isNewUser = true;
        // Phone is PRIMARY identifier - create new account even if email exists
        const newPassword = sanitizedPhone.slice(-6);
        generatedPassword = newPassword;
        const passwordHash = await hashPassword(newPassword);

        try {
          user = await storage.createUser({
            name: customerName.trim(),
            phone: sanitizedPhone,
            email: email ? email.trim().toLowerCase() : null,
            address: address ? address.trim() : null,
            passwordHash,
            referralCode: null,
            walletBalance: 0,
            latitude: latitude || null,
            longitude: longitude || null,
          });

          // ✅ Generate and assign referral code for new user
          try {
            const referralCode = await storage.generateReferralCode(user.id);
            console.log(`✅ Referral code generated: ${referralCode}`);
            user.referralCode = referralCode;
          } catch (error: any) {
            console.warn(`⚠️ Failed to generate referral code: ${error.message}`);
            // Non-blocking
          }

          console.log(`✅ New account created during subscription with phone: ${sanitizedPhone}, Email: ${email || 'Not provided'}`);

          // Send welcome email if provided - disabled for performance
          if (SEND_SUBSCRIPTION_EMAILS && email) {
            const emailHtml = createWelcomeEmail(customerName, sanitizedPhone, newPassword);
            emailSent = await sendEmail({
              to: email,
              subject: '🍽️ Welcome to RotiHai - Your Account Details',
              html: emailHtml,
            });

            if (emailSent) {
              console.log(`✅ Welcome email sent to ${email}`);
            }
          } else if (email) {
            console.log(`📧 Subscription email disabled for performance. Email sending skipped for ${email}`);
          }
        } catch (createUserError: any) {
          console.error("Error creating user during subscription:", createUserError);
          throw createUserError;
        }
      } else {
        console.log(`✅ Existing account found with phone: ${sanitizedPhone}`);
        await storage.updateUserLastLogin(user.id);
      }

      // Generate tokens for the user
      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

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
        accessToken,
        refreshToken,
        isNewUser,
        defaultPassword: isNewUser ? generatedPassword : undefined,
        emailSent: isNewUser ? emailSent : undefined,
      });
    } catch (error: any) {
      console.error("Error creating public subscription:", error);
      res.status(500).json({ message: error.message || "Failed to create subscription" });
    }
  });

  // Public helper: check if a user exists by phone (used by guest subscription flow)
  app.get("/api/users/exists", async (req, res) => {
    try {
      const phone = (req.query.phone as string || "").trim().replace(/\s+/g, '');
      if (!phone || !/^\d{10}$/.test(phone)) {
        res.status(400).json({ message: "Valid 10-digit phone query param is required" });
        return;
      }
      const user = await storage.getUserByPhone(phone);
      res.json({ exists: !!user });
    } catch (error: any) {
      console.error("Error checking user existence:", error);
      res.status(500).json({ message: error.message || "Failed to check user" });
    }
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

  // Submit custom subscription request without login (auto-creates user account)
  app.post("/api/custom-subscription/request/public", async (req, res) => {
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

      // Check if user exists, if not create one
      let user = await storage.getUserByPhone(sanitizedPhone);
      let isNewUser = false;
      let generatedPassword: string | undefined;

      if (!user) {
        isNewUser = true;
        const newPassword = sanitizedPhone.slice(-6);
        generatedPassword = newPassword;
        const passwordHash = await hashPassword(newPassword);

        try {
          user = await storage.createUser({
            name: customerName.trim(),
            phone: sanitizedPhone,
            email: email ? email.trim().toLowerCase() : null,
            address: requestPayload.address ? requestPayload.address.trim() : null,
            passwordHash,
            referralCode: null,
            walletBalance: 0,
            latitude: latitude || null,
            longitude: longitude || null,
          });

          // Generate referral code
          try {
            const referralCode = await storage.generateReferralCode(user.id);
            user.referralCode = referralCode;
          } catch (e: any) {
            console.warn(`Failed to generate referral code: ${e.message}`);
          }
        } catch (createUserError: any) {
          console.error("Error creating user during custom subscription request:", createUserError);
          throw createUserError;
        }
      } else {
        await storage.updateUserLastLogin(user.id);
      }

      // Generate tokens
      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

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
        accessToken,
        refreshToken,
        isNewUser,
        defaultPassword: isNewUser ? generatedPassword : undefined,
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
      endDate.setDate(endDate.getDate() + 30);

      // Calculate duration based on plan frequency for renewal
      let renewalDurationDays = 30;
      if (plan.frequency === "weekly") {
        renewalDurationDays = 7;
      } else if (plan.frequency === "daily") {
        renewalDurationDays = 1;
      }

      const deliveryDays = plan.deliveryDays as string[];
      const totalDeliveries = calculateTotalDeliveries(plan.frequency, deliveryDays, 30, now);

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

  app.post("/api/admin-settings", async (req, res) => {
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
      console.log(`[PINCODE-VALIDATION] Validating pincode: ${pincodeStr}`);

      // LAYER 1: Check if pincode is in admin-configured delivery areas
      const adminAreas = await storage.getAllDeliveryAreas();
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

  // POST /api/geocode-full-address - Geocode full address with smart fallbacks
  // Returns accurate coordinates for delivery fee calculation
  app.post("/api/geocode-full-address", async (req, res) => {
    try {
      const { building, street, area, pincode } = req.body;

      if (!area || !pincode) {
        return res.status(400).json({
          success: false,
          message: "Area and pincode are required",
        });
      }

      console.log(`[GEOCODE-FULL] Geocoding address:`, { building, street, area, pincode });

      // Helper function to try Google Geocoding API
      const tryGoogleGeocode = async (): Promise<{ lat: number; lon: number; accuracy: 'exact' | 'street' | 'area' } | null> => {
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;

        if (!apiKey) {
          console.log(`[GEOCODE-FULL] Google API key not configured, skipping Google Geocoding`);
          return null;
        }

        try {
          // Build full address for Google
          const addressParts = [building, street, area, pincode, 'Mumbai', 'India'].filter(Boolean);
          const fullAddress = addressParts.join(', ');

          console.log(`[GEOCODE-FULL] 1. Requesting Google API: "${fullAddress}"`);

          let response = await axios.get('https://maps.googleapis.com/maps/api/geocode/json', {
            params: {
              address: fullAddress,
              key: apiKey,
            },
            timeout: 10000,
          });

          let results = response.data.results;
          let status = response.data.status;

          // Smart Fallback: If Google Geocoding returned no results due to an overly specific building name
          // (such as flat numbers or "13/19"), retry the search without the building name.
          if ((status !== 'OK' || !results || results.length === 0) && building && building.trim().length > 0) {
            const fallbackParts = [street, area, pincode, 'Mumbai', 'India'].filter(Boolean);
            const fallbackAddress = fallbackParts.join(', ');
            console.log(`⚠️ [GEOCODE-FULL] Google API returned ${status} for full address. Trying fallback without building detail: "${fallbackAddress}"`);
            
            response = await axios.get('https://maps.googleapis.com/maps/api/geocode/json', {
              params: {
                address: fallbackAddress,
                key: apiKey,
              },
              timeout: 10000,
            });
            results = response.data.results;
            status = response.data.status;
          }

          if (status === 'OK' && results && results.length > 0) {
            const result = results[0];
            const location = result.geometry.location;
            const locationType = result.geometry.location_type;

            // Map Google's location_type to our accuracy levels
            let accuracy: 'exact' | 'street' | 'area' = 'area';
            if (locationType === 'ROOFTOP') {
              accuracy = 'exact';
            } else if (locationType === 'RANGE_INTERPOLATED') {
              accuracy = 'street';
            } else if (locationType === 'GEOMETRIC_CENTER' || locationType === 'APPROXIMATE') {
              accuracy = 'area';
            }

            console.log(`✅ [GEOCODE-FULL] Google Response:`, {
              status: 'OK',
              formatted_address: result.formatted_address,
              lat: location.lat,
              lng: location.lng,
              type: locationType,
              accuracy_mapped: accuracy
            });

            return {
              lat: location.lat,
              lon: location.lng,
              accuracy,
            };
          } else {
            console.warn(`❌ [GEOCODE-FULL] Google Failed. Status: ${status}`);
            return null;
          }
        } catch (error: any) {
          console.warn(`⚠️ [GEOCODE-FULL] Google Geocoding failed:`, error.message);
          return null;
        }
      };

      // Helper function to try Google Places API (New) as Fallback
      // This is useful if Geocoding API is disabled but Places API is enabled
      const tryGooglePlacesFallback = async (): Promise<{ lat: number; lon: number; accuracy: 'exact' | 'street' | 'area' } | null> => {
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;
        if (!apiKey) return null;

        try {
          const addressParts = [building, street, area, pincode, 'Mumbai', 'India'].filter(Boolean);
          const textQuery = addressParts.join(', ');

          console.log(`[GEOCODE-FULL] 2. Trying Google Places New API Fallback: "${textQuery}"`);

          let response = await axios.post(
            'https://places.googleapis.com/v1/places:searchText',
            { textQuery },
            {
              headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': apiKey,
                'X-Goog-FieldMask': 'places.formattedAddress,places.location'
              },
              timeout: 10000
            }
          );

          let places = response.data.places;

          // Smart Fallback: If Google Places returned no results due to an overly specific building name
          // retry the query without the building details.
          if ((!places || places.length === 0) && building && building.trim().length > 0) {
            const fallbackParts = [street, area, pincode, 'Mumbai', 'India'].filter(Boolean);
            const fallbackQuery = fallbackParts.join(', ');
            console.log(`⚠️ [GEOCODE-FULL] Google Places returned no results for textQuery. Trying fallback query without building detail: "${fallbackQuery}"`);

            response = await axios.post(
              'https://places.googleapis.com/v1/places:searchText',
              { textQuery: fallbackQuery },
              {
                headers: {
                  'Content-Type': 'application/json',
                  'X-Goog-Api-Key': apiKey,
                  'X-Goog-FieldMask': 'places.formattedAddress,places.location'
                },
                timeout: 10000
              }
            );
            places = response.data.places;
          }

          if (places && places.length > 0) {
            const place = places[0];
            const location = place.location;

            console.log(`✅ [GEOCODE-FULL] Google Places New API Success:`, {
              formatted: place.formattedAddress,
              lat: location.latitude,
              lng: location.longitude
            });

            return {
              lat: location.latitude,
              lon: location.longitude,
              accuracy: 'exact'
            };
          }
          console.warn(`[GEOCODE-FULL] Google Places returned no results`);
          return null;
        } catch (error: any) {
          // Log minimal error to avoid noise
          console.warn(`[GEOCODE-FULL] Google Places Fallback Failed: ${error?.response?.data?.error?.message || error.message}`);
          return null;
        }
      };

      // Helper function to try geocoding with OpenStreetMap (fallback)
      const tryGeocode = async (query: string): Promise<{ lat: number; lon: number } | null> => {
        try {
          const response = await axios.get("https://nominatim.openstreetmap.org/search", {
            params: {
              q: query,
              format: "json",
              limit: 1,
              timeout: 10,
            },
            headers: {
              'User-Agent': 'ReplitRotihai/1.0 (internal-tool)',
              'Accept-Language': 'en'
            },
            timeout: 10000,
          });

          if (response.data && response.data.length > 0) {
            const result = response.data[0];
            return {
              lat: parseFloat(result.lat),
              lon: parseFloat(result.lon),
            };
          }
          return null;
        } catch (error: any) {
          // Log only strict error message
          console.warn(`[GEOCODE-FULL] OSM Failed: ${error.message}`);
          return null;
        }
      };

      // GEOCODING HIERARCHY: Google Geocoding → Google Places (New) → OpenStreetMap → Pincode Center
      let coords: { lat: number; lon: number } | null = null;
      let accuracy: 'exact' | 'street' | 'area' | 'pincode' = 'pincode';
      let source: 'google' | 'openstreetmap' | 'admin_data' = 'admin_data';

      // 1. Try Google Geocoding first (Best)
      const googleResult = await tryGoogleGeocode();
      if (googleResult) {
        coords = { lat: googleResult.lat, lon: googleResult.lon };
        accuracy = googleResult.accuracy;
        source = 'google';
        console.log(`✅ [GEOCODE-FULL] Using Google Geocoding (${accuracy})`);

        // REFINEMENT: If Google Geocoding gave a generic result (Area/Street)
        // but user provided a specific Building Name, try Places API to get exact location.
        if ((accuracy === 'area' || accuracy === 'street') && building && building.trim().length > 2) {
          console.log(`[GEOCODE-FULL] Geocoding was generic (${accuracy}), trying Places API for better accuracy...`);
          const placesResult = await tryGooglePlacesFallback();
          if (placesResult) {
            console.log(`✅ [GEOCODE-FULL] Places API found better match! Upgrading accuracy.`);
            coords = { lat: placesResult.lat, lon: placesResult.lon };
            accuracy = placesResult.accuracy; // 'exact'
            source = 'google';
          }
        }
      }

      // 2. Try Google Places Fallback (If Geocoding Disabled)
      if (!coords) {
        const placesResult = await tryGooglePlacesFallback();
        if (placesResult) {
          coords = { lat: placesResult.lat, lon: placesResult.lon };
          accuracy = placesResult.accuracy;
          source = 'google'; // Still Google info
          console.log(`✅ [GEOCODE-FULL] Using Google Places Fallback (${accuracy})`);
        }
      }

      // 3. Fallback to OpenStreetMap if Google failed
      if (!coords) {
        console.log(`[GEOCODE-FULL] Google APIs failed, trying OpenStreetMap fallbacks...`);
        source = 'openstreetmap';

        // 1. Try full address (most accurate)
        if (building && street) {
          const fullQuery = `${building}, ${street}, ${area}, ${pincode}, Mumbai, India`;
          console.log(`[GEOCODE-FULL] Trying full address: "${fullQuery}"`);
          coords = await tryGeocode(fullQuery);
          if (coords) {
            accuracy = 'exact';
            console.log(`✅ [GEOCODE-FULL] Got exact coordinates from full address`);
          }
        }

        // 2. Try without building (street-level accuracy)
        if (!coords && street) {
          const streetQuery = `${street}, ${area}, ${pincode}, Mumbai, India`;
          console.log(`[GEOCODE-FULL] Trying street-level: "${streetQuery}"`);
          coords = await tryGeocode(streetQuery);
          if (coords) {
            accuracy = 'street';
            console.log(`✅ [GEOCODE-FULL] Got street-level coordinates`);
          }
        }

        // 3. Try area + pincode (area-level accuracy)
        if (!coords) {
          const areaQuery = `${area}, ${pincode}, Mumbai, India`;
          console.log(`[GEOCODE-FULL] Trying area-level: "${areaQuery}"`);
          coords = await tryGeocode(areaQuery);
          if (coords) {
            accuracy = 'area';
            console.log(`✅ [GEOCODE-FULL] Got area-level coordinates`);
          }
        }

        // 4. Final fallback: Use pincode area center from admin data
        if (!coords) {
          console.log(`[GEOCODE-FULL] All geocoding failed, using pincode area center`);
          const adminAreas = await storage.getAllDeliveryAreas();
          const activeAreas = adminAreas.filter((area: any) => area.isActive);

          const matchingArea = activeAreas.find((a: any) => {
            if (!a.pincodes || !Array.isArray(a.pincodes)) return false;
            return a.pincodes.some((p: string | number) => String(p).trim() === String(pincode).trim());
          });

          if (matchingArea) {
            coords = {
              lat: typeof matchingArea.latitude === 'number' ? matchingArea.latitude : parseFloat(String(matchingArea.latitude || 19.0728)),
              lon: typeof matchingArea.longitude === 'number' ? matchingArea.longitude : parseFloat(String(matchingArea.longitude || 72.8826))
            };
            accuracy = 'pincode';
            console.log(`✅ [GEOCODE-FULL] Using pincode area center from admin data`);
          } else {
            return res.status(404).json({
              success: false,
              message: "Could not geocode address. Please verify your address details.",
            });
          }
        }
      }

      // Return the geocoded coordinates
      res.json({
        success: true,
        latitude: coords.lat,
        longitude: coords.lon,
        accuracy,
        source, // 'google', 'openstreetmap', or 'admin_data'
        message: accuracy === 'exact' ? 'Exact location found' :
          accuracy === 'street' ? 'Street-level location found' :
            accuracy === 'area' ? 'Area-level location found' :
              'Using pincode area center',
      });
    } catch (error: any) {
      console.error("[GEOCODE-FULL] Error:", error.message);
      res.status(500).json({
        success: false,
        message: "Failed to geocode address. Please try again.",
      });
    }
  });

  // POST /api/calculate-delivery-fee - Calculate delivery fee based on location and order amount
  app.post("/api/calculate-delivery-fee", async (req, res) => {
    try {
      const { chefId, customerLatitude, customerLongitude, orderAmount } = req.body;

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

      console.log(`\n🚚 [FEE-CALC] Request for Chef "${chef.name}" (${chefId})`);
      console.log(`   - User Location: ${customerLatitude}, ${customerLongitude}`);
      console.log(`   - Chef Location: ${chef.latitude}, ${chef.longitude}`);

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
        (chef as any)?.freeDeliveryThreshold ?? 0
      );

      const feeResult = {
        deliveryFee: feeCalcResult.freeDeliveryEligible ? 0 : feeCalcResult.deliveryFee,
        isFreeDelivery: feeCalcResult.freeDeliveryEligible
      };

      console.log(`✅ [FEE-CALC] Fee: ₹${feeResult.deliveryFee}, Free? ${feeResult.isFreeDelivery}\n`);

      res.json({
        success: true,
        distance: distance || 0,
        deliveryFee: feeResult.deliveryFee,
        isFreeDelivery: feeResult.isFreeDelivery,
        breakdown: {
          subtotal: orderAmount,
          deliveryFee: feeResult.deliveryFee,
          total: orderAmount + (feeResult.isFreeDelivery ? 0 : feeResult.deliveryFee),
        },
      });
    } catch (error: any) {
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
      app.get("/api/push/test", requireAdmin, async (_req: any, res: any) => {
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
      app.post("/api/push/send", requireAdmin, async (req: any, res: any) => {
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
  setupWebSocket(httpServer);

  // 🕐 Set up periodic jobs
  // Run referral expiration cleanup daily at 2 AM
  setInterval(async () => {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();

    // Run at 2:00 AM - 2:01 AM window
    if (hours === 2 && minutes === 0) {
      console.log(`🕐 [SCHEDULER] Running daily referral expiration cleanup at ${now.toISOString()}`);
      try {
        const expiredCount = await storage.expireOldPendingReferrals();
        console.log(`✅ [SCHEDULER] Referral cleanup complete: ${expiredCount} referrals expired`);
      } catch (error: any) {
        console.error(`❌ [SCHEDULER] Error in referral cleanup:`, error.message);
      }
    }
  }, 60 * 1000); // Check every minute
  // ════════════════════════════════════════════════════════════════════════════════
  // 🎁 DYNAMIC PRODUCT OFFERS ADMIN APIs
  // ════════════════════════════════════════════════════════════════════════════════

  /**
   * POST /api/admin/offers
   * Create a new product offer
   */
  app.post("/api/admin/offers", requireAdmin(), async (req: any, res) => {
    try {
      const {
        productId,
        name,
        description,
        promotionalPrice,
        maxDiscountedQuantity,
        maxOrderQuantity,
        validFrom,
        validUntil,
        isActive,
        notes,
      } = req.body;

      console.log("✅ [ADMIN/OFFERS CREATE] Raw request body:", JSON.stringify(req.body, null, 2));
      console.log("✅ [ADMIN/OFFERS CREATE] Destructured isActive:", { isActive, type: typeof isActive });

      // Validate required fields
      if (!productId || !name || promotionalPrice === undefined || maxDiscountedQuantity === undefined) {
        console.error("❌ [ADMIN/OFFERS CREATE] Missing fields");
        return res.status(400).json({
          message: "Missing required fields: productId, name, promotionalPrice, maxDiscountedQuantity",
        });
      }

      // Validate offer configuration
      const validation = await offerService.validateOfferConfig(
        productId,
        promotionalPrice,
        maxDiscountedQuantity,
        new Date(validFrom),
        new Date(validUntil),
        true  // isCreating
      );

      if (!validation.valid) {
        return res.status(400).json({ message: validation.error });
      }

      // Create offer
      // Handle isActive as boolean, string, or number
      let isActiveBoolean = false;
      if (isActive === true || isActive === 'true' || isActive === 1 || isActive === '1') {
        isActiveBoolean = true;
      }
      console.log("🔧 [ADMIN/OFFERS CREATE] Converting isActive:", { 
        input: isActive, 
        inputType: typeof isActive, 
        output: isActiveBoolean,
        willSave: isActiveBoolean ? 'TRUE ✅' : 'FALSE ❌'
      });

      const result = await db.insert(productOffers).values({
        productId,
        name,
        description: description || null,
        promotionalPrice,
        maxDiscountedQuantity,
        maxOrderQuantity: maxOrderQuantity || null,
        validFrom: new Date(validFrom),
        validUntil: new Date(validUntil),
        isActive: isActiveBoolean,  // Use converted boolean
        createdByAdminId: req.user?.id,
        notes: notes || null,
      }).returning();

      console.log("✅ [ADMIN/OFFERS CREATE] Offer created:", {
        id: result[0]?.id,
        promotionalPrice: result[0]?.promotional_price || result[0]?.promotionalPrice,
        isActive: result[0]?.is_active !== undefined ? result[0]?.is_active : result[0]?.isActive,
        rawData: { promotionalPrice, isActive, isActiveType: typeof isActive },
      });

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
  app.put("/api/admin/offers/:offerId", requireAdmin(), async (req: any, res) => {
    try {
      const { offerId } = req.params;
      const {
        name,
        description,
        promotionalPrice,
        maxDiscountedQuantity,
        maxOrderQuantity,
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

      // Validate new configuration if pricing changed
      if (promotionalPrice !== undefined || maxDiscountedQuantity !== undefined || validUntil) {
        const validation = await offerService.validateOfferConfig(
          convertedOffer.productId,
          promotionalPrice ?? convertedOffer.promotionalPrice,
          maxDiscountedQuantity ?? convertedOffer.maxDiscountedQuantity,
          convertedOffer.validFrom,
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
          maxOrderQuantity: maxOrderQuantity ?? convertedOffer.maxOrderQuantity,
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
  app.post("/api/admin/offers/:offerId/activate", requireAdmin(), async (req: any, res) => {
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
  app.post("/api/admin/offers/:offerId/deactivate", requireAdmin(), async (req: any, res) => {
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
  app.delete("/api/admin/offers/:offerId", requireAdmin(), async (req: any, res) => {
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

      if (offer.redemptionCount > 0) {
        return res.status(400).json({
          message: `Cannot delete offer that has been used (${offer.redemptionCount} redemptions)`,
        });
      }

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
   * GET /api/admin/products
   * Get all products for offer creation dropdown
   * (Reuse existing /api/products but add admin context)
   */
  app.get("/api/admin/products", requireAdmin(), async (req: any, res) => {
    try {
      console.log("🔍 [ADMIN/PRODUCTS] Fetching all products...");
      
      const allProducts = await db.query.products.findMany({
        orderBy: (p) => [p.name],
      });

      console.log("✅ [ADMIN/PRODUCTS] Database query executed, found:", allProducts.length, "products");
      
      if (allProducts.length === 0) {
        console.warn("⚠️ [ADMIN/PRODUCTS] No products found in database!");
        return res.json({
          success: true,
          products: [],
        });
      }

      console.log("📦 First product:", allProducts[0]);

      // Enrich with existing offer info
      const enriched = await Promise.all(
        allProducts.map(async (product) => {
          try {
            const activeOffer = await offerService.getActiveOfferForProduct(product.id);
            return {
              id: product.id,
              name: product.name,
              price: product.price,
              hotelPrice: product.hotelPrice,
              offerPercentage: product.offerPercentage,
              chefId: product.chefId,
              categoryId: product.categoryId,
              effectivePrice: Math.round(product.price * (1 - (product.offerPercentage || 0) / 100)),
              hasActiveOffer: !!activeOffer,
              activeOffer,
            };
          } catch (err: any) {
            console.error(`⚠️ Error enriching product ${product.id}:`, err.message);
            // Return without offer info if error
            return {
              id: product.id,
              name: product.name,
              price: product.price,
              hotelPrice: product.hotelPrice,
              offerPercentage: product.offerPercentage,
              chefId: product.chefId,
              categoryId: product.categoryId,
              effectivePrice: Math.round(product.price * (1 - (product.offerPercentage || 0) / 100)),
              hasActiveOffer: false,
              activeOffer: null,
            };
          }
        })
      );

      console.log("✅ [ADMIN/PRODUCTS] Enriched", enriched.length, "products");

      res.json({
        success: true,
        products: enriched,
      });
    } catch (error: any) {
      console.error("[ADMIN/PRODUCTS] Error:", error.message, error.stack);
      res.status(500).json({ message: error.message || "Failed to fetch products" });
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

      const offer = await db.query.productOffers.findFirst({
        where: (o, { eq }) => eq(o.id, offerId),
      });

      if (!offer) {
        return res.status(404).json({ message: "Offer not found" });
      }

      // Generate preview for quantities 1 to requested quantity
      const preview = [];
      for (let qty = 1; qty <= previewQuantity; qty++) {
        const calculation = await offerService.calculateOfferPricing(
          offer.productId,
          qty
        );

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

  // ════════════════════════════════════════════════════════════════════════════════
  // End of Dynamic Product Offers Admin APIs
  // ════════════════════════════════════════════════════════════════════════════════

  return httpServer;
};
