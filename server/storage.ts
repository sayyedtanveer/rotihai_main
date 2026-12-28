import { invalidateVariantRecipe, updateCatalogMetadata, CatalogMetadataError, type MetadataCommand, type CatalogActor } from './catalogMetadata';
import {legacyUserAddressUpdate,addressFields} from '../shared/addressLocation';
type AddressColumns = Pick<User, "addressBuilding" | "addressStreet" | "addressArea" | "addressCity" | "addressPincode" | "addressLandmark" | "locationSource" | "locationPrecision" | "locationConfirmed" | "locationConfirmedAt">;
import {paise} from '@shared/billing';
import { ordinaryDeliveryPricingVersion } from "@shared/deliveryUtils";
import { hybridManaged } from "./hybridDeliveryEngine";
import { publicKitchenCondition, publicProductCondition } from "./publicCatalogEligibility";
import { type Category, type InsertCategory, type Product, type InsertProduct, type Order, type InsertOrder, type User, type UpsertUser, type Chef, type AdminUser, type InsertAdminUser, type PartnerUser, type Subscription, type SubscriptionPlan, type DeliverySetting, type InsertDeliverySetting, type DeliveryPartnerPayout, type InsertDeliveryPartnerPayout, type CartSetting, type InsertCartSetting, type DeliveryPersonnel, type InsertDeliveryPersonnel, type WalletTransaction, type ReferralReward, type PromotionalBanner, type InsertPromotionalBanner, type SubscriptionDeliveryLog, type InsertSubscriptionDeliveryLog, type DeliveryTimeSlot, type InsertDeliveryTimeSlot, type Coupon, type RotiSettings, type InsertRotiSettings, type Visitor, type DeliveryArea, type InsertDeliveryArea, type AdminSettings, type PendingCheckout, type InsertPendingCheckout, type CustomSubscriptionRequest, type InsertCustomSubscriptionRequest, type ChefPreorderSettings, type InsertChefPreorderSettings, type ProductVariant, type InsertProductVariant, type ProductWithVariants } from "@shared/schema";
import { randomBytes, randomUUID } from "crypto";
import { hashPassword } from "./userAuth";
import { normalizeCustomerPhone } from "./services/customerOtp";
import { nanoid } from "nanoid";
import { eq, and, gte, lte, desc, asc, or, isNull, sql, getTableColumns, count, lt, inArray } from "drizzle-orm";
import {
  db, users, categories, products, productVariants, orders, chefs, adminUsers, partnerUsers, subscriptions,
  subscriptionPlans, subscriptionDeliveryLogs, deliverySettings, deliveryPartnerPayouts, cartSettings, deliveryPersonnel, coupons, couponUsages, referrals, walletTransactions, referralRewards, promotionalBanners, deliveryTimeSlots, rotiSettings, visitors, deliveryAreas, adminSettings, payoutTransactions, pendingCheckouts, customSubscriptionRequests, chefPreorderSettings
} from "@shared/db";

export type CreateSubscriptionDeliveryLogInput = Omit<SubscriptionDeliveryLog, "id" | "createdAt" | "updatedAt" | "skipReason" | "chefOverrideId"> & { skipReason?: string | null; chefOverrideId?: string | null };

export type OrderStatusGuard = { expectedStatuses: string[]; assignedTo?: string };

type ReferralTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class DeliveryRateSettingError extends Error {
  constructor(message: string, public status: 400 | 409 = 400) { super(message); }
}

function deliveryRateScope(value: DeliverySetting["pincode"]) {
  const pincode = typeof value === "string" ? value.trim() : value;
  if (pincode && !/^\d{6}$/.test(pincode)) throw new DeliveryRateSettingError("Enter a six-digit pincode or leave it blank for a global rate.");
  return pincode || null;
}

function deliveryRateDistance(value: string) {
  const text = String(value).trim();
  const distance = Number(text);
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text) || distance > 999.99) {
    throw new DeliveryRateSettingError("Enter a distance from 0 to 999.99 km with at most two decimal places.");
  }
  return distance.toFixed(2);
}

export type StoredAdmin = AdminUser & { disabledAt?: string | null; sessionVersion?: number; managed?: boolean };

const adminIdentity = () => ({
  ...getTableColumns(adminUsers),
  disabledAt: sql<string | null>`to_jsonb(admin_users)->>'access_disabled_at'`,
  sessionVersion: sql<number>`coalesce((to_jsonb(admin_users)->>'session_version')::integer, 0)`,
  managed: sql<boolean>`coalesce((to_jsonb(admin_users)->>'access_managed')::boolean, false)`,
});

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByPhone(phone: string): Promise<User | undefined>;
  resolveVerifiedCustomer(phone: string, name: string, createPasswordHash: () => Promise<string>): Promise<{ user: User; isNewUser: boolean }>;
  createUser(user: Omit<User, "id" | "createdAt" | "updatedAt" | "lastLoginAt" | keyof AddressColumns> & Partial<AddressColumns>): Promise<User>;
  updateUserLastLogin(id: string): Promise<void>;
  updateUser(id: string, user: Partial<User>): Promise<User | undefined>;
  deleteUser(id: string): Promise<boolean>;
  getOrdersByUserId(userId: string): Promise<Order[]>;

  getAllCategories(): Promise<Category[]>;
  getCategoryById(id: string): Promise<Category | undefined>;
  createCategory(category: InsertCategory): Promise<Category>;
  updateCategory(id: string, category: Partial<InsertCategory>): Promise<Category | undefined>;
  deleteCategory(id: string): Promise<boolean>;
  reorderCategories(items: { id: string; displayOrder: number }[]): Promise<void>;

  getAllProducts(publicOnly?: boolean): Promise<Product[]>;
  getProductById(id: string, publicOnly?: boolean | "published"): Promise<Product | undefined>;
  getProductsByCategoryId(categoryId: string, publicOnly?: boolean): Promise<Product[]>;
  createProduct(product: InsertProduct, metadataCommand?: MetadataCommand, actor?: CatalogActor): Promise<Product>;
  updateProduct(id: string, product: Partial<InsertProduct>, metadataCommand?: MetadataCommand, actor?: CatalogActor): Promise<Product | undefined>;
  deleteProduct(id: string): Promise<boolean>;

  // 🆕 Product Variant methods
  getVariantsByProductId(productId: string): Promise<ProductVariant[]>;
  getPublicMenuVariants(ids: string[]): Promise<Map<string, ProductVariant[]>>;
  getVariantById(variantId: string): Promise<ProductVariant | undefined>;
  createVariant(variant: InsertProductVariant): Promise<ProductVariant>;
  updateVariant(variantId: string, variant: Partial<InsertProductVariant>): Promise<ProductVariant | undefined>;
  deleteVariant(variantId: string): Promise<boolean>;
  getProductWithVariants(productId: string): Promise<ProductWithVariants | undefined>;

  createOrder(order: InsertOrder): Promise<Order>;
  getOrderById(id: string): Promise<Order | undefined>;
  getAllOrders(): Promise<Order[]>;
  updateOrderStatus(id: string, status: string, guard?: OrderStatusGuard): Promise<Order | undefined>;
  updateOrderChef(id: string, chefId: string, chefName: string): Promise<Order | undefined>;
  updateOrderPaymentStatus(id: string, paymentStatus: "pending" | "paid" | "confirmed"): Promise<Order | undefined>;
  deleteOrder(id: string): Promise<void>;

  getChefs(publicOnly?: boolean): Promise<Chef[]>;
  getChefById(id: string, publicOnly?: boolean): Promise<Chef | null>;
  getChefsByCategory(categoryId: string, publicOnly?: boolean): Promise<Chef[]>;
  createChef(data: Omit<Chef, "id">): Promise<Chef>;
  updateChef(id: string, data: Partial<Chef>, connection?: Pick<typeof db, "update" | "select">): Promise<Chef | undefined>;
  deleteChef(id: string): Promise<boolean>;

  getChefPreorderSettings(chefId: string): Promise<ChefPreorderSettings | null>;
  createChefPreorderSettings(data: InsertChefPreorderSettings): Promise<ChefPreorderSettings>;
  updateChefPreorderSettings(chefId: string, data: Partial<InsertChefPreorderSettings>): Promise<ChefPreorderSettings | undefined>;

  getAdminByUsername(username: string): Promise<StoredAdmin | undefined>;
  getAdminById(id: string): Promise<StoredAdmin | undefined>;
  createAdmin(admin: InsertAdminUser & { passwordHash: string }): Promise<AdminUser>;
  updateAdminLastLogin(id: string): Promise<void>;
  updateAdminRole(id: string, role: string): Promise<AdminUser | undefined>;
  updateAdminPassword(id: string, passwordHash: string): Promise<void>;
  deleteAdmin(id: string): Promise<boolean>;
  getAllAdmins(): Promise<AdminUser[]>;
  getAllUsers(): Promise<User[]>;

  getPartnerByUsername(username: string): Promise<PartnerUser | null>;
  getPartnerById(id: string): Promise<PartnerUser | null>;
  createPartner(data: Omit<PartnerUser, "id" | "createdAt" | "lastLoginAt">): Promise<PartnerUser>;
  updatePartner(id: string, data: Partial<Pick<PartnerUser, "email" | "passwordHash" | "profilePictureUrl">>): Promise<void>;
  updatePartnerLastLogin(id: string): Promise<void>;
  getOrdersByChefId(chefId: string): Promise<Order[]>;
  getPartnerDashboardMetrics(chefId: string): Promise<any>;
  getAllPartners(): Promise<PartnerUser[]>;
  deletePartner(id: string): Promise<boolean>;

  getDashboardMetrics(): Promise<{
    userCount: number;
    orderCount: number;
    totalRevenue: number;
    pendingOrders: number;
    completedOrders: number;
    revenueGrowth: number;
    revenueTrend: "up" | "down" | "flat";
    ordersGrowth: number;
    ordersTrend: "up" | "down" | "flat";
    customersGrowth: number;
    customersTrend: "up" | "down" | "flat";
    statusBreakdown: any;
    revenuePeriods: {
      today: { current: number; previous: number; growth: number; trend: "up" | "down" | "flat" };
      month: { current: number; previous: number; growth: number; trend: "up" | "down" | "flat" };
      year: { current: number; previous: number; growth: number; trend: "up" | "down" | "flat" };
      lifetime: { current: number; previous: number; growth: number; trend: "up" | "down" | "flat" };
    };
    orderPeriods: any;
  }>;
  getDashboardChartsData(): Promise<any>;

  // Subscription methods
  getSubscriptionPlans(): Promise<SubscriptionPlan[]>;
  getSubscriptionPlan(id: string): Promise<SubscriptionPlan | undefined>;
  createSubscriptionPlan(data: Omit<SubscriptionPlan, "id" | "createdAt" | "updatedAt">): Promise<SubscriptionPlan>;
  updateSubscriptionPlan(id: string, data: Partial<SubscriptionPlan>): Promise<SubscriptionPlan | undefined>;
  deleteSubscriptionPlan(id: string): Promise<void>;

  getSubscriptions(): Promise<Subscription[]>;
  getSubscription(id: string): Promise<Subscription | undefined>;
  getSubscriptionsByUserId(userId: string): Promise<Subscription[]>;
  createSubscription(data: Omit<Subscription, "id" | "createdAt" | "updatedAt">): Promise<Subscription>;
  updateSubscription(id: string, data: Partial<Subscription>): Promise<Subscription | undefined>;
  deleteSubscription(id: string): Promise<boolean>;
  getActiveSubscriptionCountByChef(chefId: string): Promise<number>; // Added for load balancing
  findBestChefForCategory(categoryId: string): Promise<Chef | null>; // Added for load balancing
  assignChefToSubscription(subscriptionId: string, chefId: string): Promise<Subscription | undefined>;
  getActiveSubscriptionsByChef(chefId: string): Promise<Subscription[]>; // Added for load balancing

  // Subscription Delivery Log methods
  getSubscriptionDeliveryLogs(subscriptionId: string): Promise<SubscriptionDeliveryLog[]>;
  getSubscriptionDeliveryLogsByDate(date: Date): Promise<SubscriptionDeliveryLog[]>;
  getSubscriptionDeliveryLog(id: string): Promise<SubscriptionDeliveryLog | undefined>;
  createSubscriptionDeliveryLog(data: CreateSubscriptionDeliveryLogInput): Promise<SubscriptionDeliveryLog>;
  updateSubscriptionDeliveryLog(id: string, data: Partial<SubscriptionDeliveryLog>): Promise<SubscriptionDeliveryLog | undefined>;
  deleteSubscriptionDeliveryLog(id: string): Promise<void>;
  getDeliveryLogBySubscriptionAndDate(subscriptionId: string, date: Date): Promise<SubscriptionDeliveryLog | undefined>;

  // Custom Subscription Request methods
  createCustomSubscriptionRequest(data: InsertCustomSubscriptionRequest): Promise<CustomSubscriptionRequest>;
  getCustomSubscriptionRequest(id: string): Promise<CustomSubscriptionRequest | undefined>;
  getCustomSubscriptionRequestsByUserId(userId: string): Promise<CustomSubscriptionRequest[]>;
  getAllCustomSubscriptionRequests(): Promise<CustomSubscriptionRequest[]>;
  updateCustomSubscriptionRequest(id: string, data: Partial<CustomSubscriptionRequest>): Promise<CustomSubscriptionRequest | undefined>;
  getCustomSubscriptionRequestBySubscriptionId(subscriptionId: string): Promise<CustomSubscriptionRequest | undefined>;

  // Delivery settings methods
  getDeliverySettings(includeInactive?: boolean, connection?: Pick<typeof db, "query">): Promise<DeliverySetting[]>;
  getDeliverySetting(id: string): Promise<DeliverySetting | undefined>;
  getDeliverySettingsByPincode(pincode: string): Promise<DeliverySetting[]>;
  getDeliverySettingByPincodeAndDistance(pincode: string, distance: number): Promise<DeliverySetting | undefined>;
  createDeliverySetting(data: Omit<DeliverySetting, "id" | "createdAt" | "updatedAt">): Promise<DeliverySetting>;
  updateDeliverySetting(id: string, data: Partial<DeliverySetting>): Promise<DeliverySetting | undefined>;
  deleteDeliverySetting(id: string): Promise<void>;

  // Delivery Partner Payout Slab methods
  getDeliveryPartnerPayouts(): Promise<DeliveryPartnerPayout[]>;
  getDeliveryPartnerPayout(id: string): Promise<DeliveryPartnerPayout | undefined>;
  getDeliveryPartnerPayoutsByPincode(pincode: string): Promise<DeliveryPartnerPayout[]>;
  getDeliveryPartnerPayoutByPincodeAndDistance(pincode: string | null, distance: number): Promise<DeliveryPartnerPayout | undefined>;
  createDeliveryPartnerPayout(data: InsertDeliveryPartnerPayout): Promise<DeliveryPartnerPayout>;
  updateDeliveryPartnerPayout(id: string, data: Partial<DeliveryPartnerPayout>): Promise<DeliveryPartnerPayout | undefined>;
  deleteDeliveryPartnerPayout(id: string): Promise<boolean>;
  calculateDeliveryPartnerPayout(distance: number | null | undefined, pincode?: string): Promise<number>;

  // 🆕 Platform Fee Config methods
  getPlatformFeeConfig(): Promise<any>;
  savePlatformFeeConfig(config: any): Promise<void>;

  // Cart settings methods
  getCartSettings(): Promise<CartSetting[]>;
  getCartSettingByCategoryId(categoryId: string): Promise<CartSetting | undefined>;
  createCartSetting(data: Omit<CartSetting, "id" | "createdAt" | "updatedAt">): Promise<CartSetting>;
  updateCartSetting(id: string, data: Partial<CartSetting>): Promise<CartSetting | undefined>;
  deleteCartSetting(id: string): Promise<void>;

  // Report methods
  getSalesReport(from: Date, to: Date): Promise<any>;
  getUserReport(from: Date, to: Date): Promise<any>;
  getInventoryReport(): Promise<any>;
  getSubscriptionReport(from: Date, to: Date): Promise<any>;
  getChefReport(from: Date, to: Date, chefId?: string): Promise<any>;
  getRothiaiEarningsReport(from: Date, to: Date): Promise<any>;

  // Delivery Personnel methods
  getDeliveryPersonnelByPhone(phone: string): Promise<DeliveryPersonnel | undefined>;
  getDeliveryPersonnelById(id: string): Promise<DeliveryPersonnel | undefined>;
  getAllDeliveryPersonnel(): Promise<DeliveryPersonnel[]>;
  getAvailableDeliveryPersonnel(): Promise<DeliveryPersonnel[]>;
  createDeliveryPersonnel(data: InsertDeliveryPersonnel & { passwordHash: string }): Promise<DeliveryPersonnel>;
  updateDeliveryPersonnel(id: string, data: Partial<DeliveryPersonnel>): Promise<DeliveryPersonnel | undefined>;
  updateDeliveryPersonnelLastLogin(id: string): Promise<void>;
  deleteDeliveryPersonnel(id: string): Promise<boolean>;

  // Enhanced Order methods
  approveOrder(orderId: string, approvedBy: string): Promise<Order | undefined>;
  acceptOrder(orderId: string, approvedBy: string): Promise<Order | undefined>;
  rejectOrder(orderId: string, rejectedBy: string, reason: string, partnerChefId?: string): Promise<Order | undefined>;
  assignOrderToDeliveryPerson(orderId: string, deliveryPersonId: string, requireAvailable?: boolean): Promise<Order | undefined>;
  updateOrderPickup(orderId: string, deliveryPersonId: string): Promise<Order | undefined>;
  updateOrderDelivery(orderId: string, deliveryPersonId: string): Promise<Order | undefined>;
  getOrdersByDeliveryPerson(deliveryPersonId: string): Promise<Order[]>;

  // Admin dashboard metrics
  getAdminDashboardMetrics(): Promise<{ partnerCount: number; deliveryPersonnelCount: number }>;

  // Referral methods
  generateReferralCode(userId: string): Promise<string>;
  createReferral(referrerId: string, referredId: string, options?: { expiresAt?: Date; firstOrderId?: string }): Promise<any>;
  applyReferralBonus(referralCode: string, newUserId: string, orderAmount: number, options: { connection: ReferralTransaction; orderId: string; signupVerified: boolean }): Promise<void>;
  getReferralsByUser(userId: string): Promise<any[]>;
  getReferralByReferredId(referredId: string): Promise<any | null>;
  getUserByReferralCode(referralCode: string): Promise<any | null>;
  updateReferral(referralId: string, data: Partial<any>): Promise<any | undefined>;
  getUserWalletBalance(userId: string): Promise<number>;
  validateBonusEligibility(userId: string, orderTotal: number): Promise<{
    eligible: boolean;
    bonus: number;
    minOrderAmount: number;
    reason?: string;
  }>;
  getSettledReferralBonus(userId: string, orderId: string): Promise<{
    bonusClaimed: boolean;
    amount: number;
    message: string;
  }>;
  updateWalletBalance(userId: string, amount: number): Promise<void>;

  // Legacy fee utility for repository scripts. Orders use authoritative billing.
  calculateDeliveryFee(hasLocation: boolean, distance: number | null, orderAmount: number, chef: Chef): Promise<{
    deliveryFee: number;
    isFreeDelivery: boolean;
  }>;

  // Enhanced Wallet & Referral methods
  createWalletTransaction(transaction: {
    userId: string;
    amount: number;
    type: "credit" | "debit" | "referral_bonus" | "referral_bonus_claimed" | "order_discount" | "referral_reversal";
    description: string;
    referenceId?: string;
    referenceType?: string;
  }, txClient?: any): Promise<void>;
  getWalletTransactions(userId: string, limit?: number): Promise<any[]>;
  getReferralStats(userId: string): Promise<{
    totalReferrals: number;
    pendingReferrals: number;
    completedReferrals: number;
    totalEarnings: number;
    referralCode: string;
  }>;
  getUserReferralCode(userId: string): Promise<string | null>;
  markReferralComplete(referralId: string): Promise<void>;
  checkReferralEligibility(userId: string, signupVerified: boolean, connection?: ReferralTransaction): Promise<{ eligible: boolean; reason?: string }>;
  validateCheckoutReferral(code: string, userId: string, signupVerified: boolean, orderAmount?: number, connection?: ReferralTransaction): Promise<{ bonus: number; minOrderAmount: number; referrerName: string }>;

  // Promotional Banner methods
  getAllPromotionalBanners(): Promise<PromotionalBanner[]>;
  getActivePromotionalBanners(): Promise<PromotionalBanner[]>;
  createPromotionalBanner(data: InsertPromotionalBanner): Promise<PromotionalBanner>;
  updatePromotionalBanner(id: string, data: Partial<InsertPromotionalBanner>): Promise<PromotionalBanner | null>;
  deletePromotionalBanner(id: string): Promise<boolean>;

  // Delivery Time Slots methods
  getAllDeliveryTimeSlots(): Promise<DeliveryTimeSlot[]>;
  getActiveDeliveryTimeSlots(): Promise<DeliveryTimeSlot[]>;
  getDeliveryTimeSlot(id: string): Promise<DeliveryTimeSlot | undefined>;
  createDeliveryTimeSlot(data: InsertDeliveryTimeSlot): Promise<DeliveryTimeSlot>;
  updateDeliveryTimeSlot(id: string, data: Partial<InsertDeliveryTimeSlot>): Promise<DeliveryTimeSlot | undefined>;
  deleteDeliveryTimeSlot(id: string): Promise<boolean>;

  // Referral Rewards Settings methods
  getAllReferralRewards(): Promise<ReferralReward[]>;
  getActiveReferralReward(): Promise<ReferralReward | undefined>;
  createReferralReward(data: Omit<ReferralReward, "id" | "createdAt" | "updatedAt">): Promise<ReferralReward>;
  updateReferralReward(id: string, data: Partial<ReferralReward>): Promise<ReferralReward | undefined>;
  deleteReferralReward(id: string): Promise<boolean>;

  // Coupon management methods
  getAllCoupons(): Promise<Coupon[]>;
  createCoupon(data: any): Promise<Coupon>;
  deleteCoupon(id: string): Promise<boolean>;
  updateCoupon(id: string, data: Partial<Coupon>): Promise<Coupon | undefined>;
  getCouponStats(): Promise<any[]>;

  // Referral management methods
  getAllReferrals(): Promise<any[]>;
  getReferralById(id: string): Promise<any | undefined>;
  updateReferralStatus(id: string, status: string, referrerBonus: number, referredBonus: number): Promise<void>;
  // Admin referral review methods
  getAdminReferrals(): Promise<any[]>;
  getAdminReferralStats(): Promise<{
    totalReferrals: number;
    pendingReferrals: number;
    approvedReferrals: number;
    cancelledReferrals: number;
    completedReferrals: number;
    totalBonusPaid: number;
  }>;
  adminApproveReferral(id: string, adminNote?: string): Promise<void>;
  adminCancelReferral(id: string, adminNote: string): Promise<void>;
  setReferralFraudFlag(id: string, fraudFlag: boolean): Promise<void>;


  // Wallet transaction methods
  getAllWalletTransactions(dateFilter?: string): Promise<WalletTransaction[]>;

  // Roti Settings methods
  getRotiSettings(): Promise<RotiSettings | undefined>;
  updateRotiSettings(data: Partial<InsertRotiSettings>): Promise<RotiSettings>;

  // SMS Settings methods
  getSMSSettings(): Promise<any | undefined>;
  updateSMSSettings(settings: any): Promise<any>;

  // Delivery Areas methods
  getDeliveryAreas(): Promise<string[]>;
  getAllDeliveryAreas(options?: { strict?: boolean }): Promise<DeliveryArea[]>;
  addDeliveryArea(name: string, pincodes?: string[], latitude?: number, longitude?: number): Promise<DeliveryArea | undefined>;
  updateDeliveryAreas(areas: string[]): Promise<boolean>;
  deleteDeliveryArea(id: string): Promise<boolean>;
  toggleDeliveryAreaStatus(id: string, isActive: boolean): Promise<DeliveryArea | undefined>;

  // Admin Settings methods
  getAdminSetting(key: string): Promise<string | undefined>;
  setAdminSetting(key: string, value: string, description?: string): Promise<void>;
  getDefaultCoordinates(): Promise<{ latitude: number; longitude: number }>;
  setDefaultCoordinates(latitude: number, longitude: number): Promise<void>;

  // Pending Checkouts methods
  savePendingCheckout(data: InsertPendingCheckout): Promise<PendingCheckout>;
  getPendingCheckout(id: string): Promise<PendingCheckout | undefined>;
  getPendingCheckoutsByPhone(phone: string): Promise<PendingCheckout[]>;
  getAllPendingCheckouts(): Promise<PendingCheckout[]>;
  updatePendingCheckout(id: string, data: Partial<PendingCheckout>): Promise<PendingCheckout | undefined>;
  markPendingCheckoutAsConfirmed(id: string, orderId: string): Promise<PendingCheckout | undefined>;
  markPendingCheckoutAsConfirmedAndDeleted(id: string, orderId: string): Promise<PendingCheckout | undefined>;
  deletePendingCheckout(id: string): Promise<boolean>;
}

/**
 * Helper function to convert dates to Date objects for database operations
 * Drizzle ORM's PgTimestamp mapper expects Date objects or null, not ISO strings
 */
function convertDateForDB(value: any): Date | null {
  if (value === null || value === undefined) return null;

  if (typeof value === 'string') {
    // Parse ISO string to Date object
    const date = new Date(value);
    const timestamp = date.getTime();
    if (isNaN(timestamp)) return null;
    return date;
  }

  if (value instanceof Date) {
    const timestamp = value.getTime();
    if (isNaN(timestamp)) return null;
    return value;
  }

  return null;
}

/**
 * Helper function to safely serialize subscription dates
 * Ensures consistent ISO string format across all endpoints
 * 
 * Validation rules:
 * - null/undefined: kept as-is (represents "not scheduled")
 * - Valid ISO strings or Date objects: converted to ISO string
 * - Epoch dates (Jan 1, 1970) or very old dates (before 1980): set to null
 * - Invalid dates (NaN): set to null
 * - Dates too far in future (after year 2100): set to null
 */
function serializeSubscription(sub: any): any {
  if (!sub) return sub;
  const serialized = { ...sub };

  // Helper to safely convert any date field
  const convertDateField = (dateValue: any, fieldName: string = "unknown"): string | null => {
    if (!dateValue) {
      console.log(`[CONVERT-FIELD] ${fieldName}: null/empty input, returning null`);
      return null;
    }
    try {
      console.log(`[CONVERT-FIELD] ${fieldName}: type=${typeof dateValue}, isDate=${dateValue instanceof Date}, value=${dateValue}`);

      // If already a string and looks like ISO string, return as-is
      if (typeof dateValue === 'string') {
        // Validate it's a proper ISO string by checking if parsing works
        const dateObj = new Date(dateValue);
        const timestamp = dateObj.getTime();
        const year = dateObj.getFullYear();

        console.log(`[CONVERT-FIELD] ${fieldName} (string): timestamp=${timestamp}, isNaN=${isNaN(timestamp)}, year=${year}`);

        if (!isNaN(timestamp) && year >= 1980 && year <= 2100) {
          console.log(`[CONVERT-FIELD] ${fieldName}: returning ISO string as-is`);
          return dateValue; // Return the original ISO string
        }
        console.log(`[CONVERT-FIELD] ${fieldName}: invalid string date, returning null`);
        return null; // Invalid or out of range
      }

      // If it's a Date object
      const dateObj = new Date(dateValue);
      const timestamp = dateObj.getTime();
      const year = dateObj.getFullYear();

      console.log(`[CONVERT-FIELD] ${fieldName} (Date obj): timestamp=${timestamp}, isNaN=${isNaN(timestamp)}, year=${year}`);

      // Check if date is valid (not NaN)
      if (!isNaN(timestamp)) {
        // Reject epoch (1970), very old dates (before 1980), and dates too far in future (after 2100)
        if (year >= 1980 && year <= 2100) {
          const isoStr = dateObj.toISOString();
          console.log(`[CONVERT-FIELD] ${fieldName}: returning ISO string: ${isoStr}`);
          return isoStr;
        }
        console.log(`[CONVERT-FIELD] ${fieldName}: year out of range (${year}), returning null`);
      }
      // Invalid date or out of range - return null
      console.log(`[CONVERT-FIELD] ${fieldName}: invalid date or NaN, returning null`);
      return null;
    } catch (e) {
      // If date parsing fails, return null
      console.log(`[CONVERT-FIELD] ${fieldName}: exception caught, returning null`, e);
      return null;
    }
  };

  // Convert ALL date fields to ISO strings or null
  // CRITICAL: This prevents epoch (1970) dates from being sent to frontend
  serialized.startDate = convertDateField(serialized.startDate, 'startDate');
  serialized.endDate = convertDateField(serialized.endDate, 'endDate');
  serialized.nextDeliveryDate = convertDateField(serialized.nextDeliveryDate, 'nextDeliveryDate');
  serialized.lastDeliveryDate = convertDateField(serialized.lastDeliveryDate, 'lastDeliveryDate');
  serialized.chefAssignedAt = convertDateField(serialized.chefAssignedAt, 'chefAssignedAt');
  serialized.pauseStartDate = convertDateField(serialized.pauseStartDate, 'pauseStartDate');
  serialized.pauseResumeDate = convertDateField(serialized.pauseResumeDate, 'pauseResumeDate');
  serialized.createdAt = convertDateField(serialized.createdAt, 'createdAt');
  serialized.updatedAt = convertDateField(serialized.updatedAt, 'updatedAt');

  // VALIDATION: Ensure nextDeliveryDate is valid (not 1970 or null)
  if (serialized.nextDeliveryDate === null) {
    console.warn(`[SERIALIZE] ${serialized.id}: nextDeliveryDate is NULL after conversion`);
  } else {
    const dateObj = new Date(serialized.nextDeliveryDate);
    const year = dateObj.getFullYear();
    if (year === 1970) {
      console.error(`[SERIALIZE] ${serialized.id}: nextDeliveryDate is 1970! This should not happen.`);
      console.error(`  Raw value: ${serialized.nextDeliveryDate}`);
      console.error(`  Original input: ${sub.nextDeliveryDate}`);
    }
  }

  return serialized;
}

// The legacy payout report can create a liability while reading orders.
// Direct checkout saves the hotel basis before payment and fulfillment.
function directEarningsFilter(order: Pick<typeof orders, "billingSnapshot" | "status" | "paymentStatus" | "deliveredAt">) {
  return sql`(${order.billingSnapshot}->>'orderSource' IS DISTINCT FROM 'WHATSAPP'
    OR (${order.status} = 'delivered' AND ${order.paymentStatus} = 'confirmed' AND ${order.deliveredAt} IS NOT NULL))`;
}

export class MemStorage implements IStorage {
  private users: Map<string, User>;
  private categories: Map<string, Category> = new Map();
  private chefsData: Map<string, Chef> = new Map(); // Renamed from 'chefs' to 'chefsData' for clarity
  private products: Map<string, Product> = new Map();
  private orders: Map<string, Order> = new Map();
  private adminUsers: Map<string, AdminUser> = new Map();
  private subscriptionPlans: Map<string, SubscriptionPlan> = new Map();
  private subscriptions: Map<string, Subscription> = new Map();

  constructor() {
    this.users = new Map();
    this.categories = new Map();
    this.chefsData = new Map(); // Initialize chefsData
    this.products = new Map();
    this.orders = new Map();
    this.adminUsers = new Map();
    this.subscriptionPlans = new Map();
    this.subscriptions = new Map();
    // this.seedData(); // Seed data is not directly applicable to the DB-backed storage
  }

  async getUser(id: string): Promise<User | undefined> {
    return db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, id) });
  }

  async getUserByPhone(phone: string): Promise<User | undefined> {
    return db.query.users.findFirst({ where: (user, { eq }) => eq(user.phone, phone) });
  }

  async resolveVerifiedCustomer(phone: string, name: string, createPasswordHash: () => Promise<string>) {
    return db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(21703, hashtext(${phone}))`);
      const matches = await this.findCustomersForPhone(phone, tx);
      if (matches.length > 1) throw new Error("Ambiguous customer identity");
      const existing = matches[0];
      if (existing) {
        await tx.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, existing.id));
        return { user: existing, isNewUser: false };
      }
      const user = await this.createUser({
        name, phone, email: null, address: null, passwordHash: await createPasswordHash(),
        referralCode: null, walletBalance: 0, latitude: null, longitude: null,
      }, tx);
      return { user, isNewUser: true };
    });
  }

  private findCustomersForPhone(phone: string, tx: ReferralTransaction) {
    const digits = sql`regexp_replace(${users.phone}, '[[:space:]()-]', '', 'g')`;
    return tx.select().from(users).where(sql`${digits} IN (${phone}, ${"+91" + phone}, ${"91" + phone})`).limit(2);
  }

  async reserveGuestReferralCustomer(phoneInput: unknown, tx: ReferralTransaction) {
    const phone = normalizeCustomerPhone(phoneInput);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(21703, hashtext(${phone}))`);
    if ((await this.findCustomersForPhone(phone, tx)).length) {
      throw new Error("Referral codes are available only to new customers.");
    }
    // Keep the checkout name and contact details on the order. This account can only be claimed through verified sign-in.
    return this.createUser({ name: "Customer", phone, email: null, address: null,
      passwordHash: await hashPassword(randomBytes(32).toString("hex")),
      referralCode: null, walletBalance: 0, latitude: null, longitude: null }, tx);
  }

  async createUser(userData: Omit<User, "id" | "createdAt" | "updatedAt" | "lastLoginAt" | keyof AddressColumns> & Partial<AddressColumns>, connection: Pick<typeof db, "insert"> = db): Promise<User> {
    const id = randomUUID();

    // Auto-generate referral code for new user
    const referralCode = userData.referralCode || `REF${nanoid(8).toUpperCase()}`;

    const user: User = {
      addressBuilding:null,addressStreet:null,addressArea:null,addressCity:null,addressPincode:null,addressLandmark:null,
      locationSource:null,locationPrecision:null,locationConfirmed:false,locationConfirmedAt:null,
      ...userData,
      ...legacyUserAddressUpdate(userData),
      referralCode,
      id,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await connection.insert(users).values(user);
    return user;
  }

  async updateUserLastLogin(id: string): Promise<void> {
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, id));
  }

  async updateUser(id: string, userData: Partial<User>): Promise<User | undefined> {
    const needsLegacyAddress=typeof userData.address==='string'&&!addressFields.some(k=>(userData as any)['address'+k[0].toUpperCase()+k.slice(1)]!==undefined);
    const addressPatch=needsLegacyAddress?legacyUserAddressUpdate(userData,await this.getUser(id)||{}):{};
    await db.update(users).set({ ...userData, ...addressPatch, updatedAt: new Date() }).where(eq(users.id, id));
    return this.getUser(id);
  }

  async getOrdersByUserId(userId: string): Promise<Order[]> {
    return db.query.orders.findMany({
      where: (order, { eq }) => eq(order.userId, userId),
      orderBy: (order, { desc }) => [desc(order.createdAt)],
    });
  }

  async deleteUser(id: string): Promise<boolean> {
    await db.delete(users).where(eq(users.id, id));
    return true;
  }

  async getAllCategories(): Promise<Category[]> {
    return db.query.categories.findMany({
      orderBy: (c, { asc }) => [asc(c.displayOrder)],
    });
  }

  async getCategoryById(id: string): Promise<Category | undefined> {
    return db.query.categories.findFirst({ where: (c, { eq }) => eq(c.id, id) });
  }

  async createCategory(insertCategory: InsertCategory): Promise<Category> {
    const id = randomUUID();
    const category: Category = { requiresDeliverySlot: false, displayOrder: 999, ...insertCategory, id };
    await db.insert(categories).values(category);
    return category;
  }

  async updateCategory(id: string, updateData: Partial<InsertCategory>): Promise<Category | undefined> {
    await db.update(categories).set(updateData).where(eq(categories.id, id));
    return this.getCategoryById(id);
  }

  async deleteCategory(id: string): Promise<boolean> {
    await db.delete(categories).where(eq(categories.id, id));
    return true;
  }

  async reorderCategories(items: { id: string; displayOrder: number }[]): Promise<void> {
    // Batch update each category's displayOrder inside a single transaction
    await db.transaction(async (tx) => {
      for (const item of items) {
        await tx
          .update(categories)
          .set({ displayOrder: item.displayOrder })
          .where(eq(categories.id, item.id));
      }
    });
  }

  async getAllProducts(publicOnly = false): Promise<Product[]> {
    if (publicOnly) return db.select().from(products).where(publicProductCondition());
    return db.query.products.findMany();
  }

  async getProductById(id: string, publicOnly: boolean | "published" = false): Promise<Product | undefined> {
    if (publicOnly) {
      const [product] = await db.select().from(products)
        .where(and(eq(products.id, id), publicProductCondition(publicOnly === "published")));
      return product;
    }
    return db.query.products.findFirst({ where: (p, { eq }) => eq(p.id, id) });
  }

  async getProductsByCategoryId(categoryId: string, publicOnly = false): Promise<Product[]> {
    if (publicOnly) return db.select().from(products).where(and(eq(products.categoryId, categoryId), publicProductCondition()));
    // This filter should apply to products within a category.
    // If the intention is to show restaurants/partners, this logic might need adjustment
    // to filter chefs/partners based on category, not products.
    return db.query.products.findMany({ where: (p, { eq }) => eq(p.categoryId, categoryId) });
  }

  async createProduct(insertProduct: InsertProduct, metadataCommand?: MetadataCommand, actor?: CatalogActor): Promise<Product> {
    const id = randomUUID();
    const marginPercent = insertProduct.marginPercent !== undefined
      ? typeof insertProduct.marginPercent === 'number'
        ? insertProduct.marginPercent.toString()
        : insertProduct.marginPercent
      : "0";

    // Determine if product has variants
    const hasVariants = (insertProduct as any).variants && (insertProduct as any).variants.length > 0;

    const product: Product = {
      ...insertProduct,
      catalogMetadata: null,
      id,
      rating: insertProduct.rating || "4.5",
      reviewCount: insertProduct.reviewCount || 0,
      isVeg: insertProduct.isVeg !== undefined ? insertProduct.isVeg : true,
      isCustomizable: insertProduct.isCustomizable !== undefined ? insertProduct.isCustomizable : false,
      chefId: insertProduct.chefId || null,
      image: insertProduct.image ?? null,
      fulfillmentMode: insertProduct.fulfillmentMode || "inherit",
      stockQuantity: insertProduct.stockQuantity !== undefined ? insertProduct.stockQuantity : 100,
      lowStockThreshold: insertProduct.lowStockThreshold !== undefined ? insertProduct.lowStockThreshold : 20,
      isAvailable: insertProduct.isAvailable !== undefined ? insertProduct.isAvailable : true,
      offerPercentage: insertProduct.offerPercentage ?? 0,
      hotelPrice: insertProduct.hotelPrice ?? 0,
      marginPercent,
      hasVariants,
      // Normalise optional fields to their DB defaults (prevent undefined leaking into Product type)
      section: insertProduct.section ?? null,
      sectionOrder: insertProduct.sectionOrder ?? 0,
      sortOrder: insertProduct.sortOrder ?? 0,
    };
    if (metadataCommand?.catalogMetadataAction === "verify") throw new CatalogMetadataError(400, "Create a draft first; verify saved product and variant IDs separately");
    if (metadataCommand) product.catalogMetadata = updateCatalogMetadata(product, {}, [], metadataCommand, actor);
    await db.insert(products).values(product);

    // If variants provided, create them
    if (hasVariants && (insertProduct as any).variants) {
      for (const variant of (insertProduct as any).variants) {
        await this.createVariant({
          ...variant,
          productId: id,
        });
      }
    }

    return product;
  }

  async updateProduct(id: string, updateData: Partial<InsertProduct>, metadataCommand?: MetadataCommand, actor?: CatalogActor): Promise<Product | undefined> {
    const sanitizedData: any = { ...updateData };
    // Stored review objects can only be produced by the server review workflow.
    if ("catalogMetadata" in sanitizedData) throw new CatalogMetadataError(400, "Use the validated metadata command");

    // Convert marginPercent to string if it's a number
    if (sanitizedData.marginPercent !== undefined && typeof sanitizedData.marginPercent === 'number') {
      sanitizedData.marginPercent = sanitizedData.marginPercent.toString();
    }

    // Serialize recipe edits and metadata approvals on the same product row.
    return db.transaction(async tx => {
      const [current] = await tx.select().from(products).where(eq(products.id, id)).for("update");
      if (!current) return undefined;
      const variants = await tx.select().from(productVariants).where(eq(productVariants.productId, id));
      const metadata = updateCatalogMetadata(current, sanitizedData, variants, metadataCommand, actor);
      const [updated] = await tx.update(products).set({ ...sanitizedData, catalogMetadata: metadata }).where(eq(products.id, id)).returning();
      return updated;
    });
  }

  async deleteProduct(id: string): Promise<boolean> {
    await db.delete(products).where(eq(products.id, id));
    return true;
  }

  // 🆕 Product Variant Methods
  async getVariantsByProductId(productId: string): Promise<ProductVariant[]> {
    return db.query.productVariants.findMany({
      where: (v, { eq, and }) => and(eq(v.productId, productId), eq(v.isActive, true)),
      orderBy: (v) => v.sortOrder,
    });
  }

  async getPublicMenuVariants(ids: string[]): Promise<Map<string, ProductVariant[]>> {
    const grouped = new Map<string, ProductVariant[]>();
    // Bound query size and pool use during cold cache refreshes.
    for (let offset=0; offset<ids.length; offset+=500) {
      const rows = await db.select().from(productVariants)
        .where(and(inArray(productVariants.productId,ids.slice(offset,offset+500)),eq(productVariants.isActive,true)))
        .orderBy(productVariants.productId,productVariants.sortOrder);
      for (const row of rows) {
        const group = grouped.get(row.productId);
        if (group) group.push(row);
        else grouped.set(row.productId,[row]);
      }
    }
    return grouped;
  }

  async getVariantById(variantId: string): Promise<ProductVariant | undefined> {
    return db.query.productVariants.findFirst({
      where: (v, { eq }) => eq(v.id, variantId),
    });
  }

  async createVariant(insertVariant: InsertProductVariant): Promise<ProductVariant> {
    const id = randomUUID();
    const marginPercent = insertVariant.marginPercent !== undefined
      ? typeof insertVariant.marginPercent === 'number'
        ? insertVariant.marginPercent.toString()
        : insertVariant.marginPercent
      : "0";

    const variant: ProductVariant = {
      id,
      productId: insertVariant.productId,
      name: insertVariant.name,
      displayName: insertVariant.displayName || null,
      description: insertVariant.description || null,
      hotelPrice: insertVariant.hotelPrice || null,
      price: insertVariant.price,
      marginPercent,
      isAvailable: insertVariant.isAvailable !== undefined ? insertVariant.isAvailable : true,
      stockQuantity: insertVariant.stockQuantity ?? 100,
      lowStockThreshold: insertVariant.lowStockThreshold ?? 20,
      sortOrder: insertVariant.sortOrder || 0,
      isActive: insertVariant.isActive !== undefined ? insertVariant.isActive : true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.insert(productVariants).values(variant);
    return variant;
  }

  async updateVariant(variantId: string, updateData: Partial<InsertProductVariant>): Promise<ProductVariant | undefined> {
    const sanitizedData: any = {
      ...updateData,
      updatedAt: new Date(),
    };

    // Convert marginPercent to string if it's a number
    if (sanitizedData.marginPercent !== undefined && typeof sanitizedData.marginPercent === 'number') {
      sanitizedData.marginPercent = sanitizedData.marginPercent.toString();
    }

    const found = await this.getVariantById(variantId);
    if (!found) return undefined;
    return db.transaction(async tx => {
      // Same parent lock as metadata approval; recipe revision changes atomically.
      const [parent] = await tx.select().from(products).where(eq(products.id, found.productId)).for("update");
      const [current] = await tx.select().from(productVariants).where(eq(productVariants.id, variantId)).for("update");
      if (!current) return undefined;
      const recipeChanged = ['name', 'displayName', 'description', 'productId'].some(key => key in sanitizedData && sanitizedData[key] !== (current as any)[key]);
      if (parent && recipeChanged) {
        await tx.update(products).set({ catalogMetadata: invalidateVariantRecipe(parent, variantId) }).where(eq(products.id, parent.id));
      }
      const [updated] = await tx.update(productVariants).set(sanitizedData).where(eq(productVariants.id, variantId)).returning();
      return updated;
    });
  }

  async deleteVariant(variantId: string): Promise<boolean> {
    const found = await this.getVariantById(variantId);
    if (!found) return true;
    return db.transaction(async tx => {
      const [parent] = await tx.select().from(products).where(eq(products.id, found.productId)).for("update");
      if (parent) await tx.update(products).set({ catalogMetadata: invalidateVariantRecipe(parent, variantId) }).where(eq(products.id, parent.id));
      await tx.delete(productVariants).where(eq(productVariants.id, variantId));
      return true;
    });
  }

  async getProductWithVariants(productId: string): Promise<ProductWithVariants | undefined> {
    const product = await this.getProductById(productId);
    if (!product) return undefined;

    const variants = await this.getVariantsByProductId(productId);
    return {
      ...product,
      variants,
    };
  }

  async createOrder(insertOrder: InsertOrder): Promise<Order> {
    const id = randomUUID();
    const orderData = {
      id,
      customerName: insertOrder.customerName,
      phone: insertOrder.phone,
      email: insertOrder.email || null,
      address: insertOrder.address,
      // Structured address fields
      addressBuilding: (insertOrder as any).addressBuilding || null,
      addressStreet: (insertOrder as any).addressStreet || null,
      addressArea: (insertOrder as any).addressArea || null,
      addressCity: (insertOrder as any).addressCity || null,
      addressPincode: (insertOrder as any).addressPincode || null,
      items: insertOrder.items,
      subtotal: insertOrder.subtotal,
      deliveryFee: insertOrder.deliveryFee,
      discount: insertOrder.discount || 0,
      platformFee: insertOrder.platformFee || 0,
      couponCode: insertOrder.couponCode || null,
      referralCode: (insertOrder as any).referralCode || null,
      total: insertOrder.total,
      status: insertOrder.paymentStatus || "pending",
      paymentStatus: "pending" as const,
      paymentQrShown: true,
      chefId: insertOrder.chefId || null,
      chefName: insertOrder.chefName || null,
      userId: insertOrder.userId ? insertOrder.userId : null,
      categoryId: insertOrder.categoryId || null,
      categoryName: insertOrder.categoryName || null,
      deliveryTime: insertOrder.deliveryTime || null,
      deliverySlotId: insertOrder.deliverySlotId || null,
      deliveryDate: (insertOrder as any).deliveryDate || null,
      walletAmountUsed: insertOrder.walletAmountUsed || 0,
      distance: (insertOrder as any).distance || null,
      deliveryPartnerPayout: (insertOrder as any).deliveryPartnerPayout || null,
      createdAt: new Date(),
    };

    try {
      const [createdOrder] = await db.insert(orders).values(orderData).returning();
      return createdOrder;
    } catch (error: any) {
      // If foreign key constraint fails for userId, try again without userId
      if (error.code === '23503' && error.message.includes('user_id')) {
        console.warn("Foreign key constraint for userId - creating order without userId reference");
        orderData.userId = null;
        const [createdOrder] = await db.insert(orders).values(orderData).returning();
        return createdOrder;
      }
      throw error;
    }
  }

  async getOrderById(id: string): Promise<Order | undefined> {
    return db.query.orders.findFirst({ where: (o, { eq }) => eq(o.id, id) });
  }

  async getAllOrders(): Promise<Order[]> {
    return db.query.orders.findMany();
  }

  async updateOrderStatus(id: string, status: string, guard?: OrderStatusGuard): Promise<Order | undefined> {
    const [order] = await db.update(orders).set({
      // Preserve known legacy readiness without inventing its missing timestamp.
      status: status === "accepted_by_delivery"
        ? sql`case when ${orders.status} = 'prepared' and ${orders.preparedAt} is null then 'prepared' else ${status} end`
        : status === "prepared" ? sql`case when ${orders.status} = 'accepted_by_delivery' and ${orders.deliveryAcceptedAt} is null then ${orders.status} else ${status} end` : status,
      ...(status === "accepted_by_delivery" ? {deliveryAcceptedAt:sql`coalesce(${orders.deliveryAcceptedAt}, now())`} : {}),
      ...(status === "prepared" ? {preparedAt:sql`coalesce(${orders.preparedAt}, now())`} : {}),
      ...(status === "delivered" ? {deliveredAt:sql`coalesce(${orders.deliveredAt}, now())`} : {}),
    }).where(guard ? and(eq(orders.id,id),inArray(orders.status,guard.expectedStatuses),
        guard.assignedTo === undefined ? undefined : eq(orders.assignedTo,guard.assignedTo),
        status === "accepted_by_delivery" && guard.assignedTo !== undefined ? isNull(orders.deliveryAcceptedAt) : undefined) : eq(orders.id,id)).returning();
    if(order && ["cancelled","rejected","expired"].includes(status))
      await this.recheckInvalidatedRewards(id).catch(()=>console.warn("Reward reversal queued for reconciliation"));
    return order || undefined;
  }

  async updateOrderPaymentStatus(id: string, paymentStatus: "pending" | "paid" | "confirmed"): Promise<Order | undefined> {
    const [order] = await db
      .update(orders)
      .set({ paymentStatus })
      .where(eq(orders.id, id))
      .returning();
    return order || undefined;
  }

  async deleteOrder(id: string): Promise<void> {
    await db.delete(orders).where(eq(orders.id, id));
  }

  async updateOrderChef(id: string, chefId: string, chefName: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders)
      .set({ chefId, chefName, isReassigned: true })
      .where(and(eq(orders.id, id), or(eq(orders.status, "pending"), eq(orders.status, "confirmed"))))
      .returning();
    return updated;
  }

  async getChefs(publicOnly = false): Promise<Chef[]> {
    const result = await db.select().from(chefs).where(publicOnly ? publicKitchenCondition() : undefined);
    const settings = await db.select().from(chefPreorderSettings);
    const settingsMap = new Map(settings.map(s => [s.chefId, s]));

    return result.map(chef => ({
      ...chef,
      latitude: (chef as any).latitude ?? 19.0728,
      longitude: (chef as any).longitude ?? 72.8826,
      preorderSettings: settingsMap.get(chef.id) || null,
    }));
  }


  async getChefById(id: string, publicOnly = false): Promise<Chef | null> {
    const [chef] = await db.select().from(chefs).where(and(eq(chefs.id, id), publicOnly ? publicKitchenCondition() : undefined)).limit(1);
    if (!chef) return null;
    const [settings] = await db.select().from(chefPreorderSettings).where(eq(chefPreorderSettings.chefId, id));
    return { ...chef, preorderSettings: settings || null };
  }

  async getChefsByCategory(categoryId: string, publicOnly = false): Promise<Chef[]> {
    if (publicOnly) return db.select().from(chefs).where(and(eq(chefs.categoryId, categoryId), publicKitchenCondition()));
    // This method, when called with a category, should return chefs/partners
    // associated with that category. The current implementation does this.
    return db.query.chefs.findMany({ where: (c, { eq }) => eq(c.categoryId, categoryId) });
  }

  async createChef(data: Omit<Chef, "id">): Promise<Chef> {
    const id = nanoid();
    // Include address (full string), latitude, longitude, and structured address fields
    const chefData = {
      id,
      name: data.name,
      description: data.description,
      image: data.image,
      rating: data.rating,
      reviewCount: data.reviewCount,
      categoryId: data.categoryId,
      address: (data as any).address || null, // Full address string
      addressBuilding: (data as any).addressBuilding || null,
      addressStreet: (data as any).addressStreet || null,
      addressArea: (data as any).addressArea || null,
      addressCity: (data as any).addressCity || "Mumbai",
      addressPincode: (data as any).addressPincode || null,
      latitude: (data as any).latitude ?? 19.0728,
      longitude: (data as any).longitude ?? 72.8826,
      isActive: false,
      defaultDeliveryFee: (data as any).defaultDeliveryFee ?? 20,
      deliveryFeePerKm: (data as any).deliveryFeePerKm ?? 5,
      freeDeliveryThreshold: (data as any).freeDeliveryThreshold ?? 200,
      servicePincodes: (data as any).servicePincodes || null,
      maxDeliveryDistanceKm: (data as any).maxDeliveryDistanceKm ?? 5,
      isVerified: false,
      // FSSAI / Compliance
      fssaiNumber: (data as any).fssaiNumber || null,
      fssaiVerified: false,
      chefType: (data as any).chefType || null,
      complianceStatus: "pending",
      allowManualOrderAssignment: (data as any).allowManualOrderAssignment === true,
    };

    await db.insert(chefs).values(chefData as any);
    const created = await this.getChefById(id);
    return created || (chefData as any as Chef);
  }

  async updateChef(id: string, data: Partial<Chef>, connection: Pick<typeof db, "update" | "select"> = db): Promise<Chef | undefined> {
    // Filter out undefined values and prepare update data
    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.image !== undefined) updateData.image = data.image;
    if (data.rating !== undefined) updateData.rating = data.rating;
    if (data.reviewCount !== undefined) updateData.reviewCount = data.reviewCount;
    if (data.categoryId !== undefined) updateData.categoryId = data.categoryId;
    if ((data as any).address !== undefined) updateData.address = (data as any).address;
    if ((data as any).addressBuilding !== undefined) updateData.addressBuilding = (data as any).addressBuilding;
    if ((data as any).addressStreet !== undefined) updateData.addressStreet = (data as any).addressStreet;
    if ((data as any).addressArea !== undefined) updateData.addressArea = (data as any).addressArea;
    if ((data as any).addressCity !== undefined) updateData.addressCity = (data as any).addressCity;
    if ((data as any).addressPincode !== undefined) updateData.addressPincode = (data as any).addressPincode;
    if ((data as any).latitude !== undefined) updateData.latitude = (data as any).latitude;
    if ((data as any).longitude !== undefined) updateData.longitude = (data as any).longitude;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if ((data as any).defaultDeliveryFee !== undefined) updateData.defaultDeliveryFee = (data as any).defaultDeliveryFee;
    if ((data as any).deliveryFeePerKm !== undefined) updateData.deliveryFeePerKm = (data as any).deliveryFeePerKm;
    if ((data as any).freeDeliveryThreshold !== undefined) updateData.freeDeliveryThreshold = (data as any).freeDeliveryThreshold;
    if ((data as any).maxDeliveryDistanceKm !== undefined) updateData.maxDeliveryDistanceKm = (data as any).maxDeliveryDistanceKm;
    if ((data as any).servicePincodes !== undefined) updateData.servicePincodes = (data as any).servicePincodes;
    if ((data as any).isVerified !== undefined) updateData.isVerified = (data as any).isVerified;
    // FSSAI / Compliance fields
    if ((data as any).fssaiNumber !== undefined) updateData.fssaiNumber = (data as any).fssaiNumber || null;
    if ((data as any).fssaiVerified !== undefined) updateData.fssaiVerified = (data as any).fssaiVerified;
    if ((data as any).chefType !== undefined) updateData.chefType = (data as any).chefType || null;
    if ((data as any).complianceStatus !== undefined) updateData.complianceStatus = (data as any).complianceStatus;
    // Auto Schedule fields
    if ((data as any).autoScheduleEnabled !== undefined) updateData.autoScheduleEnabled = (data as any).autoScheduleEnabled;
    if ((data as any).openingTime !== undefined) updateData.openingTime = (data as any).openingTime || null;
    if ((data as any).closingTime !== undefined) updateData.closingTime = (data as any).closingTime || null;
    if ((data as any).fulfillmentMode !== undefined) updateData.fulfillmentMode = (data as any).fulfillmentMode;
    if ((data as any).allowManualOrderAssignment !== undefined) updateData.allowManualOrderAssignment = (data as any).allowManualOrderAssignment;

    console.log("🔥 updateChef() - Received data:", { id, incomingMaxDeliveryDistanceKm: (data as any).maxDeliveryDistanceKm, servicePincodes: (data as any).servicePincodes, updateData });

    const [updated] = await connection.update(chefs).set(updateData).where(eq(chefs.id, id)).returning();
    if (!updated) return undefined;
    
    // Also attach preorderSettings since consumers might expect it
    const [settings] = await connection.select().from(chefPreorderSettings).where(eq(chefPreorderSettings.chefId, id));
    return { ...updated, preorderSettings: settings || null };
  }

  async deleteChef(id: string): Promise<boolean> {
    const [deleted] = await db.delete(chefs).where(eq(chefs.id, id)).returning();
    return !!deleted;
  }

  async getChefPreorderSettings(chefId: string): Promise<ChefPreorderSettings | null> {
    const [settings] = await db
      .select()
      .from(chefPreorderSettings)
      .where(eq(chefPreorderSettings.chefId, chefId));
    return settings || null;
  }

  async createChefPreorderSettings(data: InsertChefPreorderSettings): Promise<ChefPreorderSettings> {
    const [settings] = await db.insert(chefPreorderSettings).values(data).returning();
    return settings;
  }

  async updateChefPreorderSettings(chefId: string, data: Partial<InsertChefPreorderSettings>): Promise<ChefPreorderSettings | undefined> {
    const [settings] = await db
      .update(chefPreorderSettings)
      .set(data)
      .where(eq(chefPreorderSettings.chefId, chefId))
      .returning();
    return settings;
  }

  async getAdminByUsername(username: string): Promise<StoredAdmin | undefined> {
    return (await db.select(adminIdentity()).from(adminUsers).where(eq(adminUsers.username, username)).limit(1))[0];
  }

  async getAdminById(id: string): Promise<StoredAdmin | undefined> {
    return (await db.select(adminIdentity()).from(adminUsers).where(eq(adminUsers.id, id)).limit(1))[0];
  }

  async createAdmin(adminData: InsertAdminUser & { passwordHash: string }): Promise<AdminUser> {
    const id = randomUUID();
    const admin: AdminUser = {
      id,
      username: adminData.username,
      email: adminData.email,
      phone: adminData.phone || null,
      passwordHash: adminData.passwordHash,
      role: adminData.role || "viewer",
      lastLoginAt: null,
      createdAt: new Date(),
    };
    await db.insert(adminUsers).values(admin);
    return admin;
  }

  async updateAdminLastLogin(id: string): Promise<void> {
    await db.update(adminUsers).set({ lastLoginAt: new Date() }).where(eq(adminUsers.id, id));
  }

  async updateAdminRole(id: string, role: string): Promise<AdminUser | undefined> {
    await db.update(adminUsers).set({ role: role as "super_admin" | "manager" | "viewer" }).where(eq(adminUsers.id, id));
    return this.getAdminById(id);
  }

  async updateAdminPassword(id: string, passwordHash: string): Promise<void> {
    await db.update(adminUsers).set({ passwordHash: passwordHash }).where(eq(adminUsers.id, id));
  }

  async deleteAdmin(id: string): Promise<boolean> {
    await db.delete(adminUsers).where(eq(adminUsers.id, id));
    return true;
  }

  async getAllAdmins(): Promise<AdminUser[]> {
    // ✅ Explicitly select all fields including email and phone
    const result = await db
      .select()
      .from(adminUsers)
      .execute();
    
    console.log("[STORAGE-DEBUG] getAllAdmins() result:", {
      count: result.length,
      fields: result.length > 0 ? Object.keys(result[0]) : [],
      admins: result.map(admin => ({
        id: admin.id,
        username: admin.username,
        email: admin.email,
        phone: admin.phone,
        role: admin.role
      }))
    });
    
    return result;
  }

  async getAllUsers(): Promise<User[]> {
    return db.query.users.findMany();
  }

  async getPartnerByUsername(username: string): Promise<PartnerUser | null> {
    try {
      const trimmedUsername = username.trim().toLowerCase();
      const result = await db
        .select()
        .from(partnerUsers)
        .where(eq(partnerUsers.username, trimmedUsername))
        .limit(1);
      return result[0] || null;
    } catch (error) {
      console.error("Error getting partner by username:", error);
      return null;
    }
  }

  async getPartnerById(id: string): Promise<PartnerUser | null> {
    const partner = await db.query.partnerUsers.findFirst({ where: (p, { eq }) => eq(p.id, id) });
    return partner || null;
  }

  async createPartner(data: Omit<PartnerUser, "id" | "createdAt" | "lastLoginAt">): Promise<PartnerUser> {
    try {
      const id = randomUUID();
      const newPartner: PartnerUser = {
        id,
        ...data,
        createdAt: new Date(),
        lastLoginAt: null,
      };
      await db.insert(partnerUsers).values(newPartner);
      return newPartner;
    } catch (error: any) {
      console.error("DB error creating partner:", error?.message || error);
      if (error?.code) console.error("DB error code:", error.code);
      if (error?.detail) console.error("DB error detail:", error.detail);
      if (error?.stack) console.error(error.stack);
      throw error;
    }
  }

  async updatePartner(id: string, data: Partial<Pick<PartnerUser, "email" | "passwordHash" | "profilePictureUrl">>): Promise<void> {
    await db.update(partnerUsers).set(data).where(eq(partnerUsers.id, id));
  }

  async updatePartnerLastLogin(id: string): Promise<void> {
    await db.update(partnerUsers).set({ lastLoginAt: new Date() }).where(eq(partnerUsers.id, id));
  }

  async getOrdersByChefId(chefId: string): Promise<Order[]> {
    const orderRecords = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.chefId, chefId),
          eq(orders.paymentStatus, 'confirmed')
        )
      )
      .orderBy(desc(orders.createdAt));

    return orderRecords.map(this.mapOrder);
  }

  async getPartnerDashboardMetrics(chefId: string) {
    const chefOrders = await this.getOrdersByChefId(chefId);

    const totalOrders = chefOrders.length;
    const totalRevenue = chefOrders.reduce((sum, order) => sum + order.total, 0);

    const statusCounts = chefOrders.reduce((acc, order) => {
      acc[order.status] = (acc[order.status] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayOrders = chefOrders.filter(order =>
      new Date(order.createdAt) >= today
    ).length;

    return {
      totalOrders,
      totalRevenue,
      pendingOrders: statusCounts.pending || 0,
      completedOrders: statusCounts.completed || 0,
      todayOrders,
      statusBreakdown: statusCounts,
    };
  }

  async getDashboardMetrics(): Promise<{
    userCount: number;
    orderCount: number;
    totalRevenue: number;
    pendingOrders: number;
    completedOrders: number;
    revenueGrowth: number;
    revenueTrend: "up" | "down" | "flat";
    ordersGrowth: number;
    ordersTrend: "up" | "down" | "flat";
    customersGrowth: number;
    customersTrend: "up" | "down" | "flat";
    statusBreakdown: any;
    revenuePeriods: any;
    orderPeriods: any;
    visitorMetrics: any;
    activeChefsToday: number;
    activeDeliveryPartnersToday: number;
    cancelledOrdersToday: number;
    averageOrderValueToday: number;
    newCustomersToday: number;
  }> {
    const orders = await db.query.orders.findMany();
    const users = await db.query.users.findMany();
    const chefs = await db.query.chefs.findMany();
    const deliveryPersonnel = await db.query.deliveryPersonnel.findMany();
    const visitors = await db.query.visitors.findMany();
    
    // Dynamically import analytics to avoid circular deps if any
    const { 
      calculateRevenueMetrics, 
      getPeriodRevenueComparison, 
      getPeriodOrderComparison,
      getOrderStatusBreakdown,
      getCustomerMetrics,
      getPeriodRange,
      getVisitorMetricsForToday,
      filterOrdersByCreatedDateRange,
      filterOrdersByDateRange,
      isValidRevenueOrder
    } = await import("./analytics");

    const statusBreakdown = getOrderStatusBreakdown(orders);
    
    // Build revenue periods for Today, Month, Year, and Lifetime
    const revenuePeriods = {
      today: getPeriodRevenueComparison(orders, "today"),
      month: getPeriodRevenueComparison(orders, "month"),
      year: getPeriodRevenueComparison(orders, "year"),
      lifetime: getPeriodRevenueComparison(orders, "lifetime"),
    };

    // Keep only Today, Month for order periods
    const orderPeriods = {
      today: getPeriodOrderComparison(orders, "today"),
      week: getPeriodOrderComparison(orders, "week"),
      month: getPeriodOrderComparison(orders, "month"),
    };

    const customerMetrics = getCustomerMetrics(orders, users, getPeriodRange("month"));
    const prevCustomerMetrics = getCustomerMetrics(orders, users, getPeriodRange("month", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)));

    const customersGrowth = prevCustomerMetrics.newCustomersInPeriod === 0 
      ? (customerMetrics.newCustomersInPeriod > 0 ? 100 : 0)
      : Number((((customerMetrics.newCustomersInPeriod - prevCustomerMetrics.newCustomersInPeriod) / prevCustomerMetrics.newCustomersInPeriod) * 100).toFixed(1));
    const customersTrend = customersGrowth > 0 ? "up" : customersGrowth < 0 ? "down" : "flat";

    // Get visitor metrics for today and total unique visitors
    const visitorMetricsToday = getVisitorMetricsForToday(visitors);
    
    // ✅ Calculate total unique visitors (all unique frontend sessionIds across all time)
    const allUniqueSessionIds = new Set(
      visitors
        .filter(v => v.sessionId && v.sessionId.trim() !== '')
        .filter(v => !v.page?.startsWith("/admin") && !v.page?.startsWith("/partner") && !v.page?.startsWith("/delivery"))
        .map(v => v.sessionId)
    );
    const totalUniqueVisitors = allUniqueSessionIds.size;

    // ✅ Simplified visitor metrics - only what matters: today's unique + total unique
    const visitorMetrics = {
      todaysUniqueVisitors: visitorMetricsToday.uniqueVisitors,
      totalUniqueVisitors: totalUniqueVisitors,
    };

    // Get active chefs today (chefs who have delivered/completed orders today)
    const todayRange = getPeriodRange("today");
    const ordersDeliveredToday = filterOrdersByDateRange(orders, todayRange).filter(isValidRevenueOrder);
    const activeChefsToday = new Set(ordersDeliveredToday.map(o => o.chefId).filter(Boolean)).size;

    // Get active delivery partners today (who have delivered orders today)
    const activeDeliveryPartnersToday = new Set(
      ordersDeliveredToday
        .filter(o => (o as any).assignedTo)
        .map(o => (o as any).assignedTo)
    ).size;

    // Get cancelled orders today
    const cancelledOrdersToday = filterOrdersByDateRange(orders, todayRange)
      .filter(o => o.status === "cancelled").length;

    // Get average order value today
    const validOrdersToday = ordersDeliveredToday;
    const averageOrderValueToday = validOrdersToday.length > 0
      ? Math.round(validOrdersToday.reduce((sum, o) => sum + (o.total || 0), 0) / validOrdersToday.length)
      : 0;

    // Get new customers today
    const newCustomersToday = filterOrdersByCreatedDateRange(orders, todayRange)
      .filter(o => {
        const userOrders = orders.filter(uo => uo.userId === o.userId);
        return userOrders.length === 1; // First order
      }).length;

    // Get monthly early revenue (advance/prepaid orders)
    const monthRange = getPeriodRange("month");
    const yearRange = getPeriodRange("year");
    const advanceOrders = filterOrdersByDateRange(orders, monthRange)
      .filter(o => o.paymentStatus === "confirmed" && (o.status === "pending" || o.status === "accepted"));
    const monthlyEarlyRevenue = advanceOrders.reduce((sum, o) => sum + (o.total || 0), 0);

    // ✅ CRITICAL: Count only valid revenue orders (paid/confirmed AND delivered/completed)
    const validRevenueOrders = orders.filter(isValidRevenueOrder);
    const completedValidOrders = validRevenueOrders.length;

    // ── Platform Profit ──────────────────────────────────────────────────────
    // Profit = (selling price − hotel/cost price) × qty for each item in valid orders.
    // Uses the same formula as getRotihaiReport (the "platform commission" calculation).
    const calcProfit = (orderSlice: typeof validRevenueOrders): number => {
      let commission = 0;
      for (const order of orderSlice) {
        for (const item of order.items as any[]) {
          commission += ((item.price || 0) - (item.hotelPrice || 0)) * (item.quantity || 1);
        }
      }
      return Math.round(commission);
    };

    const profitLifetime = calcProfit(validRevenueOrders);

    const todayValidOrders  = filterOrdersByDateRange(validRevenueOrders, todayRange);
    const monthValidOrders  = filterOrdersByDateRange(validRevenueOrders, monthRange);
    const yearValidOrders2  = filterOrdersByDateRange(validRevenueOrders, yearRange);

    const profitToday  = calcProfit(todayValidOrders);
    const profitMonth  = calcProfit(monthValidOrders);
    const profitYear   = calcProfit(yearValidOrders2);

    // ✅ Count unique customers (users who have placed at least one order)
    const customerIds = new Set(orders.filter(o => o.userId).map(o => o.userId));
    const totalCustomers = customerIds.size;

    // Debug logging with detailed breakdown
    const deliveredOrders = orders.filter(o => o.status === "delivered" || o.status === "completed");
    const paymentStatusBreakdown = deliveredOrders.reduce((acc, o) => {
      acc[o.paymentStatus || 'undefined'] = (acc[o.paymentStatus || 'undefined'] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    // Year period detail
    const yearOrders = filterOrdersByDateRange(orders, yearRange);
    const yearValidOrders = yearOrders.filter(isValidRevenueOrder);

    console.log('[DASHBOARD METRICS] 📊 ACCURATE CALCULATION:', {
      // User metrics
      totalUsersInSystem: users.length,
      totalCustomers: totalCustomers,
      // Order metrics
      totalOrdersInSystem: orders.length,
      deliveredOrCompletedOrders: deliveredOrders.length,
      validRevenueOrders: completedValidOrders,
      // Payment accuracy
      paidOrders: orders.filter(o => o.paymentStatus === "paid").length,
      confirmedOrders: orders.filter(o => o.paymentStatus === "confirmed").length,
      deliveredStatus: orders.filter(o => o.status === "delivered").length,
      completedStatus: orders.filter(o => o.status === "completed").length,
      // Year period detail
      yearPeriodStart: yearRange.start.toISOString(),
      yearPeriodEnd: yearRange.end.toISOString(),
      ordersInYearPeriod: yearOrders.length,
      validRevenueOrdersInYear: yearValidOrders.length,
      yearRevenue: revenuePeriods?.year?.current ?? 0,
      paymentStatusBreakdown: paymentStatusBreakdown,
    });

    // Ensure safe defaults for all fields
    const safeMetrics = {
      userCount: totalCustomers,
      orderCount: completedValidOrders,
      totalRevenue: revenuePeriods?.lifetime?.current ?? 0,
      pendingOrders: statusBreakdown?.pending ?? 0,
      completedOrders: completedValidOrders,
      revenueGrowth: revenuePeriods?.month?.growth ?? 0,
      revenueTrend: revenuePeriods?.month?.trend ?? 'flat',
      ordersGrowth: orderPeriods?.month?.growth ?? 0,
      ordersTrend: orderPeriods?.month?.trend ?? 'flat',
      customersGrowth: customersGrowth ?? 0,
      customersTrend: (customersTrend ?? 'flat') as "up" | "down" | "flat",
      statusBreakdown: statusBreakdown ?? { 
        pending: 0, 
        accepted: 0, 
        preparing: 0, 
        ready: 0, 
        outForDelivery: 0, 
        delivered: 0, 
        cancelled: 0 
      },
      revenuePeriods: revenuePeriods ?? {
        today: { current: 0, previous: 0, growth: 0, trend: 'flat' },
        month: { current: 0, previous: 0, growth: 0, trend: 'flat' },
        year: { current: 0, previous: 0, growth: 0, trend: 'flat' },
        lifetime: { current: 0, previous: 0, growth: 0, trend: 'flat' }
      },
      orderPeriods: orderPeriods ?? {
        today: { current: 0, previous: 0, growth: 0, trend: 'flat' },
        month: { current: 0, previous: 0, growth: 0, trend: 'flat' }
      },
      visitorMetrics: visitorMetrics ?? {
        todaysUniqueVisitors: 0,
        totalUniqueVisitors: 0
      },
      activeChefsToday: activeChefsToday ?? 0,
      activeDeliveryPartnersToday: activeDeliveryPartnersToday ?? 0,
      cancelledOrdersToday: cancelledOrdersToday ?? 0,
      averageOrderValueToday: averageOrderValueToday ?? 0,
      newCustomersToday: newCustomersToday ?? 0,
      monthlyEarlyRevenue: monthlyEarlyRevenue ?? 0,
      profitToday:    profitToday   ?? 0,
      profitMonth:    profitMonth   ?? 0,
      profitYear:     profitYear    ?? 0,
      profitLifetime: profitLifetime ?? 0,
    };

    console.log('[DASHBOARD METRICS] Response structure:', {
      hasRevenuePeriods: !!safeMetrics.revenuePeriods,
      hasOrderPeriods: !!safeMetrics.orderPeriods,
      hasVisitorMetrics: !!safeMetrics.visitorMetrics,
      visitorMetricsKeys: Object.keys(safeMetrics.visitorMetrics),
      revenuePeriodKeys: Object.keys(safeMetrics.revenuePeriods),
      orderPeriodKeys: Object.keys(safeMetrics.orderPeriods),
      monthlyEarlyRevenue: safeMetrics.monthlyEarlyRevenue,
    });

    return safeMetrics;
  }

  async getDashboardChartsData(): Promise<any> {
    try {
      const orders = await db.query.orders.findMany();
      const { generateRevenueTrendChart, generateTopSellingItems, generateTopAreas } = await import("./analytics");

      const chartsData = {
        revenueTrend: {
          today: generateRevenueTrendChart(orders, 'today') ?? [],
          '7days': generateRevenueTrendChart(orders, '7days') ?? [],
          '30days': generateRevenueTrendChart(orders, '30days') ?? [],
          '90days': generateRevenueTrendChart(orders, '90days') ?? [],
          '12months': generateRevenueTrendChart(orders, '12months') ?? [],
        },
        topItems: generateTopSellingItems(orders, 10) ?? [],
        topAreas: generateTopAreas(orders, 10) ?? [],
      };

      console.log('[DASHBOARD CHARTS] Response structure:', {
        hasRevenueTrend: !!chartsData.revenueTrend,
        topItemsCount: chartsData.topItems?.length ?? 0,
        topAreasCount: chartsData.topAreas?.length ?? 0,
        revenueTrendPeriods: Object.keys(chartsData.revenueTrend),
      });

      return chartsData;
    } catch (error) {
      console.error('[DASHBOARD CHARTS] Error fetching charts data:', error);
      // Return safe defaults on error
      return {
        revenueTrend: {
          today: [],
          '7days': [],
          '30days': [],
          '90days': [],
          '12months': [],
        },
        topItems: [],
        topAreas: [],
      };
    }
  }

  // Coupons
  async verifyCoupon(code: string, orderAmount: number, userId?: string, connection:Pick<typeof db,"query">=db): Promise<{
    code: string;
    discountAmount: number;
    discountType: string;
  } | null> {
    const coupon = await connection.query.coupons.findFirst({
      where: (coupons, { eq, and }) =>
        and(eq(coupons.code, code.toUpperCase()), eq(coupons.isActive, true)),
    });

    if (!coupon) throw new Error("Invalid coupon code");

    return this.evaluateCoupon(coupon,orderAmount,userId,connection);
  }

  async evaluateCoupon(coupon:Coupon,orderAmount:number,userId?:string,connection:Pick<typeof db,"query">=db){
    if(!coupon.isActive)throw new Error("Coupon inactive.");
    if(!Number.isFinite(orderAmount)||orderAmount<=0)throw new Error("No eligible regular-priced products.");
    const now = Date.now();
    const validFrom = new Date(coupon.validFrom).getTime();
    const validUntil = new Date(coupon.validUntil).getTime();

    if (isNaN(validFrom) || isNaN(validUntil)) {
      throw new Error("Invalid coupon date format");
    }

    if (now < validFrom) throw new Error("Coupon not active yet");
    if (now > validUntil) throw new Error("Coupon has expired");

    if (orderAmount < coupon.minOrderAmount) {
      throw new Error(`Minimum order amount of ₹${coupon.minOrderAmount} required`);
    }

    if (coupon.usageLimit) {
      const held=await connection.query.couponUsages.findMany({where:and(eq(couponUsages.couponId,coupon.id),eq(couponUsages.state,"reserved")),columns:{id:true}});
      if(coupon.usedCount+held.length>=coupon.usageLimit)throw new Error("Coupon usage limit reached.");
    }
    if (!userId && coupon.perUserLimit) throw new Error("Verify your mobile number to use this coupon.");
    if(userId && coupon.perUserLimit){
      const usages=await connection.query.couponUsages.findMany({where:and(eq(couponUsages.couponId,coupon.id),eq(couponUsages.userId,userId),
        inArray(couponUsages.state,["reserved","consumed","legacy"])),columns:{id:true}});
      if(usages.length>=coupon.perUserLimit)throw new Error("Your coupon usage limit is reached.");
    }
    const subtotal=paise(orderAmount);
    const raw=coupon.discountType==="percentage" ? subtotal*coupon.discountValue : coupon.discountValue*100;
    if(!Number.isSafeInteger(raw) || raw<0)throw new Error("Invalid coupon value.");
    let saving=coupon.discountType==="percentage" ? Math.round(raw/100) : raw;
    if(coupon.discountType==="percentage" && coupon.maxDiscount!=null)saving=Math.min(saving,paise(coupon.maxDiscount));
    if(saving<=0)throw new Error("This coupon offers no savings on this basket.");
    const discountAmount=saving/100;
    return {
      code: coupon.code,
      discountAmount,
      discountType: coupon.discountType,
    };
  }

  async recordCouponUsage(code: string, userId: string, orderId?: string): Promise<void> {
    const coupon = await db.query.coupons.findFirst({
      where: (coupons, { eq }) => eq(coupons.code, code.toUpperCase()),
    });

    if (coupon) {
      // Record in coupon_usages table
      await db.insert(couponUsages).values({
        id: randomUUID(),
        couponId: coupon.id,
        userId,
        orderId: orderId || null,
        usedAt: new Date(),
      });

      // Also increment total usage count
      await db.update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(eq(coupons.code, code.toUpperCase()));
    }
  }

  async incrementCouponUsage(code: string): Promise<void> {
    const coupon = await db.query.coupons.findFirst({
      where: (coupons, { eq }) => eq(coupons.code, code.toUpperCase()),
    });

    if (coupon) {
      await db.update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(eq(coupons.code, code.toUpperCase()));
    }
  }

  async getCouponUserUsage(couponId: string, userId: string): Promise<number> {
    const usages = await db.query.couponUsages.findMany({
      where: (usages, { eq, and }) =>
        and(eq(usages.couponId, couponId), eq(usages.userId, userId), inArray(usages.state,["legacy","reserved","consumed"])),
    });
    return usages.length;
  }

  async getCouponByCode(code: string): Promise<{
    id: string;
    code: string;
    discountType: "percentage" | "fixed";
    discountValue: number;
    minOrderAmount: number;
    maxDiscountAmount: number | null;
    usageLimit: number | null;
    usedCount: number;
    perUserLimit: number | null;
    isActive: boolean;
    expiryDate: Date | null;
    validFrom: Date;
  } | null> {
    const coupon = await db.query.coupons.findFirst({
      where: (coupons, { eq }) => eq(coupons.code, code.toUpperCase()),
    });
    if (!coupon) return null;
    return {
      id: coupon.id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderAmount: coupon.minOrderAmount,
      maxDiscountAmount: coupon.maxDiscount,
      usageLimit: coupon.usageLimit,
      usedCount: coupon.usedCount,
      perUserLimit: coupon.perUserLimit,
      isActive: coupon.isActive,
      expiryDate: coupon.validUntil,
      validFrom: coupon.validFrom,
    };
  }

  // Subscription Plans
  async getSubscriptionPlans(): Promise<SubscriptionPlan[]> {
    return db.query.subscriptionPlans.findMany({
      orderBy: (sp, { asc }) => [asc(sp.sectionOrder), asc(sp.name)],
    });
  }

  async getSubscriptionPlan(id: string): Promise<SubscriptionPlan | undefined> {
    return db.query.subscriptionPlans.findFirst({ where: (sp, { eq }) => eq(sp.id, id) });
  }

  async createSubscriptionPlan(data: Omit<SubscriptionPlan, "id" | "createdAt" | "updatedAt">): Promise<SubscriptionPlan> {
    const id = randomUUID();
    const plan: SubscriptionPlan = {
      ...data,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.insert(subscriptionPlans).values(plan);
    return plan;
  }

  async updateSubscriptionPlan(id: string, data: Partial<SubscriptionPlan>): Promise<SubscriptionPlan | undefined> {
    await db.update(subscriptionPlans).set({ ...data, updatedAt: new Date() }).where(eq(subscriptionPlans.id, id));
    return this.getSubscriptionPlan(id);
  }

  async deleteSubscriptionPlan(id: string): Promise<void> {
    await db.delete(subscriptionPlans).where(eq(subscriptionPlans.id, id));
  }

  // Subscriptions
  async getSubscriptions(): Promise<Subscription[]> {
    const subs = await db.query.subscriptions.findMany();
    return subs.map(serializeSubscription);
  }

  async getSubscription(id: string): Promise<Subscription | undefined> {
    const sub = await db.query.subscriptions.findFirst({ where: (s, { eq }) => eq(s.id, id) });

    // DEBUG: Log raw database response to understand date field types
    if (sub) {
      console.log(`\n[DB-DEBUG] getSubscription(${id}) - Raw DB response:`);
      console.log(`  startDate: type=${typeof sub.startDate}, value=${sub.startDate}, isDate=${sub.startDate instanceof Date}`);
      console.log(`  nextDeliveryDate: type=${typeof sub.nextDeliveryDate}, value=${sub.nextDeliveryDate}, isDate=${sub.nextDeliveryDate instanceof Date}`);
      console.log(`  originalPrice: type=${typeof sub.originalPrice}, value=${sub.originalPrice}`);
      if (sub.startDate instanceof Date) {
        console.log(`  startDate getTime()=${sub.startDate.getTime()}, year=${sub.startDate.getFullYear()}`);
      }
      if (sub.nextDeliveryDate instanceof Date) {
        console.log(`  nextDeliveryDate getTime()=${sub.nextDeliveryDate.getTime()}, year=${sub.nextDeliveryDate.getFullYear()}`);
      }
    }

    return sub ? serializeSubscription(sub) : undefined;
  }

  async createSubscription(data: Omit<Subscription, "id" | "createdAt" | "updatedAt">): Promise<Subscription> {
    const id = randomUUID();
    const now = new Date();
    const insertData: any = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
    };

    console.log(`[CREATE-SUB-DEBUG] Input nextDeliveryDate:`, {
      value: data.nextDeliveryDate,
      type: typeof data.nextDeliveryDate,
      isDate: data.nextDeliveryDate instanceof Date,
    });

    // Convert all date fields to Date objects for Drizzle ORM
    insertData.startDate = convertDateForDB(insertData.startDate);
    insertData.endDate = convertDateForDB(insertData.endDate);
    insertData.nextDeliveryDate = convertDateForDB(insertData.nextDeliveryDate);
    insertData.lastDeliveryDate = convertDateForDB(insertData.lastDeliveryDate);
    insertData.chefAssignedAt = convertDateForDB(insertData.chefAssignedAt);
    insertData.pauseStartDate = convertDateForDB(insertData.pauseStartDate);
    insertData.pauseResumeDate = convertDateForDB(insertData.pauseResumeDate);
    insertData.createdAt = convertDateForDB(insertData.createdAt);
    insertData.updatedAt = convertDateForDB(insertData.updatedAt);

    console.log(`[CREATE-SUB-DEBUG] After conversion nextDeliveryDate:`, {
      value: insertData.nextDeliveryDate,
      type: typeof insertData.nextDeliveryDate,
      isDate: insertData.nextDeliveryDate instanceof Date,
    });

    // CRITICAL: Ensure nextDeliveryDate is NEVER null (it's NOT NULL in schema)
    // If not provided, use startDate as the first delivery date
    if (!insertData.nextDeliveryDate && insertData.startDate) {
      insertData.nextDeliveryDate = insertData.startDate;
      console.log(`[CREATE-SUB] nextDeliveryDate not provided, using startDate as default`);
    }

    // Fallback: if still no date, use today
    if (!insertData.nextDeliveryDate) {
      insertData.nextDeliveryDate = now;
      console.log(`[CREATE-SUB] nextDeliveryDate still missing, defaulting to now`);
    }

    console.log(`[CREATE-SUB-DEBUG] Final insertData:`, {
      nextDeliveryDate: insertData.nextDeliveryDate,
      startDate: insertData.startDate,
      endDate: insertData.endDate,
    });

    await db.insert(subscriptions).values(insertData);
    const created = await this.getSubscription(id);
    return created!;
  }

  /**
   * PHASE 2: Helper function to sync deliveryHistory when delivery status changes
   * Ensures both subscriptionDeliveryLogs and subscriptions.deliveryHistory stay in sync
   * 
   * @param subscriptionId - ID of the subscription
   * @param status - New delivery status ("delivered" | "missed" | "skipped")
   * @param deliveryDate - Date of the delivery (defaults to today)
   * @param notes - Optional notes about the delivery
   */
  async syncDeliveryHistory(
    subscriptionId: string,
    status: "delivered" | "missed" | "skipped",
    deliveryDate?: Date,
    notes?: string
  ): Promise<void> {
    try {
      const subscription = await this.getSubscription(subscriptionId);
      if (!subscription) {
        console.warn(`[SYNC-HISTORY] Subscription ${subscriptionId} not found`);
        return;
      }

      const deliveryHistory = (subscription.deliveryHistory as any[]) || [];
      const today = deliveryDate || new Date();

      // Create new delivery record
      const newRecord = {
        date: today.toISOString(),
        status: status,
        notes: notes || undefined,
      };

      // Check if already exists for this date (prevent duplicates)
      const existingIndex = deliveryHistory.findIndex(
        (record: any) => {
          const recordDate = new Date(record.date);
          recordDate.setHours(0, 0, 0, 0);
          const compareDate = new Date(today);
          compareDate.setHours(0, 0, 0, 0);
          return recordDate.getTime() === compareDate.getTime();
        }
      );

      if (existingIndex >= 0) {
        // Update existing record
        deliveryHistory[existingIndex] = { ...deliveryHistory[existingIndex], ...newRecord };
      } else {
        // Add new record
        deliveryHistory.push(newRecord);
      }

      // Update subscription with new deliveryHistory
      await db.update(subscriptions)
        .set({
          deliveryHistory: deliveryHistory,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, subscriptionId));

      console.log(`✅ [SYNC-HISTORY] Synced delivery history for ${subscriptionId}: status=${status}`);
    } catch (error) {
      console.error(`❌ [SYNC-HISTORY] Error syncing delivery history:`, error);
    }
  }

  async updateSubscription(id: string, data: Partial<Subscription>): Promise<Subscription | undefined> {
    // Convert Date objects to ISO strings before updating, since database stores ISO strings
    const updateData: any = { ...data };

    console.log(`[UPDATE-SUB] Starting update for subscription ${id}`);
    console.log(`[UPDATE-SUB] Input data keys:`, Object.keys(updateData));

    // List of date field names that need conversion
    const dateFields = ['startDate', 'endDate', 'nextDeliveryDate', 'chefAssignedAt', 'pauseStartDate', 'pauseResumeDate', 'lastDeliveryDate'];

    // Process ONLY date fields - safely convert Date objects to ISO strings
    for (const fieldName of dateFields) {
      if (fieldName in updateData) {
        const value = updateData[fieldName];

        if (value === undefined || value === null) {
          // Keep null values as-is (nullable columns)
          continue;
        }

        const converted = convertDateForDB(value);
        if (converted === null) {
          // Don't update if conversion fails (invalid date)
          console.log(`[UPDATE-SUB] Conversion failed for ${fieldName}, removing from update`);
          delete updateData[fieldName];
        } else {
          console.log(`[UPDATE-SUB] ${fieldName}: ${typeof value} -> ${converted}`);
          updateData[fieldName] = converted;
        }
      }
    }

    // Always update updatedAt
    updateData.updatedAt = new Date();

    console.log(`[UPDATE-SUB] Final updateData:`, updateData);
    console.log(`[UPDATE-SUB] About to call db.update...`);

    await db.update(subscriptions).set(updateData).where(eq(subscriptions.id, id));

    console.log(`[UPDATE-SUB] Update successful, calling getSubscription...`);
    return this.getSubscription(id);
  }

  async deleteSubscription(id: string): Promise<boolean> {
    await db.delete(subscriptions).where(eq(subscriptions.id, id));
    return true;
  }

  async getSubscriptionsByUserId(userId: string): Promise<Subscription[]> {
    const subs = await db.query.subscriptions.findMany({ where: (s, { eq }) => eq(s.userId, userId) });
    return subs.map(serializeSubscription);
  }

  // Get active subscriptions count for a chef
  async getActiveSubscriptionCountByChef(chefId: string): Promise<number> {
    const result = await db.query.subscriptions.findMany({
      where: (s, { and, eq }) => and(
        eq(s.chefId, chefId),
        eq(s.status, "active")
      ),
    });
    return result.length;
  }

  // Find the best available chef for a category (load balancing)
  async findBestChefForCategory(categoryId: string): Promise<Chef | null> {
    // Get all active chefs for this category
    const activeChefs = await db.query.chefs.findMany({
      where: (c, { and, eq }) => and(
        eq(c.categoryId, categoryId),
        eq(c.isActive, true)
      ),
    });

    if (activeChefs.length === 0) {
      return null;
    }

    // Find the chef with the least number of active subscriptions
    let bestChef = activeChefs[0];
    let minSubscriptions = await this.getActiveSubscriptionCountByChef(activeChefs[0].id);

    for (let i = 1; i < activeChefs.length; i++) {
      const chef = activeChefs[i];
      const subCount = await this.getActiveSubscriptionCountByChef(chef.id);
      if (subCount < minSubscriptions) {
        minSubscriptions = subCount;
        bestChef = chef;
      }
    }

    return bestChef;
  }

  // Assign chef to subscription
  async assignChefToSubscription(subscriptionId: string, chefId: string): Promise<Subscription | undefined> {
    return this.updateSubscription(subscriptionId, {
      chefId,
      chefAssignedAt: new Date(),
    });
  }

  // Get active subscriptions by chef
  async getActiveSubscriptionsByChef(chefId: string): Promise<Subscription[]> {
    const subs = await db.query.subscriptions.findMany({
      where: (s, { and, eq }) => and(
        eq(s.chefId, chefId),
        eq(s.status, "active")
      ),
    });
    return subs.map(serializeSubscription);
  }

  // Get active AND paused subscriptions for a chef (for partner dashboard)
  async getActiveAndPausedSubscriptionsByChef(chefId: string): Promise<Subscription[]> {
    const subs = await db.query.subscriptions.findMany({
      where: (s, { and, eq, inArray }) => and(
        eq(s.chefId, chefId),
        inArray(s.status, ["active", "paused"])  // ✅ Include both active and paused
      ),
    });
    return subs.map(serializeSubscription);
  }

  // Subscription Delivery Logs
  async getSubscriptionDeliveryLogs(subscriptionId: string): Promise<SubscriptionDeliveryLog[]> {
    return db.query.subscriptionDeliveryLogs.findMany({
      where: (log, { eq }) => eq(log.subscriptionId, subscriptionId),
      orderBy: (log, { desc }) => [desc(log.date)],
    });
  }

  async getSubscriptionDeliveryLogsByDate(date: Date): Promise<SubscriptionDeliveryLog[]> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    return db.query.subscriptionDeliveryLogs.findMany({
      where: (log, { and, gte, lte }) => and(
        gte(log.date, startOfDay),
        lte(log.date, endOfDay)
      ),
    });
  }

  async getSubscriptionDeliveryLog(id: string): Promise<SubscriptionDeliveryLog | undefined> {
    return db.query.subscriptionDeliveryLogs.findFirst({ where: (log, { eq }) => eq(log.id, id) });
  }

  async createSubscriptionDeliveryLog(data: CreateSubscriptionDeliveryLogInput): Promise<SubscriptionDeliveryLog> {
    const id = randomUUID();
    const now = new Date();
    const logData = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      skipReason: data.skipReason ?? null,
      chefOverrideId: data.chefOverrideId ?? null,
    };

    // Convert date field to ISO string if it's a Date object
    const insertData: any = { ...logData };
    insertData.date = convertDateForDB(insertData.date);
    insertData.createdAt = convertDateForDB(insertData.createdAt);
    insertData.updatedAt = convertDateForDB(insertData.updatedAt);
    insertData.skipReason = insertData.skipReason ?? null;
    insertData.chefOverrideId = insertData.chefOverrideId ?? null;

    await db.insert(subscriptionDeliveryLogs).values(insertData);
    return logData;
  }

  async updateSubscriptionDeliveryLog(id: string, data: Partial<SubscriptionDeliveryLog>): Promise<SubscriptionDeliveryLog | undefined> {
    const updateData: any = { ...data, updatedAt: new Date() };

    // Convert date field to ISO string if it's a Date object
    if (updateData.date !== undefined) {
      updateData.date = convertDateForDB(updateData.date);
    }
    updateData.updatedAt = convertDateForDB(updateData.updatedAt);

    await db.update(subscriptionDeliveryLogs).set(updateData).where(eq(subscriptionDeliveryLogs.id, id));
    return this.getSubscriptionDeliveryLog(id);
  }

  async deleteSubscriptionDeliveryLog(id: string): Promise<void> {
    await db.delete(subscriptionDeliveryLogs).where(eq(subscriptionDeliveryLogs.id, id));
  }

  async getDeliveryLogBySubscriptionAndDate(subscriptionId: string, date: Date): Promise<SubscriptionDeliveryLog | undefined> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    return db.query.subscriptionDeliveryLogs.findFirst({
      where: (log, { and, eq, gte, lte }) => and(
        eq(log.subscriptionId, subscriptionId),
        gte(log.date, startOfDay),
        lte(log.date, endOfDay)
      ),
    });
  }

  // Custom Subscription Requests implementation
  async createCustomSubscriptionRequest(data: InsertCustomSubscriptionRequest): Promise<CustomSubscriptionRequest> {
    const id = randomUUID();
    const now = new Date();
    const requestData: CustomSubscriptionRequest = {
      ...data,
      id,
      email: data.email || null,
      addressBuilding: (data as any).addressBuilding || null,
      addressStreet: (data as any).addressStreet || null,
      addressArea: (data as any).addressArea || null,
      addressCity: (data as any).addressCity || "Mumbai",
      addressPincode: (data as any).addressPincode || null,
      deliverySlotId: data.deliverySlotId || null,
      assignedChefId: null,
      status: "pending_chef_assignment",
      rejectionReason: null,
      approvedBy: null,
      approvedAt: null,
      subscriptionId: null,
      createdAt: now,
      updatedAt: now,
    };

    const insertData = {
      ...requestData,
      createdAt: convertDateForDB(requestData.createdAt) as Date,
      updatedAt: convertDateForDB(requestData.updatedAt) as Date,
    };

    await db.insert(customSubscriptionRequests).values(insertData);
    return requestData;
  }

  async getCustomSubscriptionRequest(id: string): Promise<CustomSubscriptionRequest | undefined> {
    return db.query.customSubscriptionRequests.findFirst({
      where: (r, { eq }) => eq(r.id, id),
    });
  }

  async getCustomSubscriptionRequestsByUserId(userId: string): Promise<CustomSubscriptionRequest[]> {
    return db.query.customSubscriptionRequests.findMany({
      where: (r, { eq }) => eq(r.userId, userId),
      orderBy: (r, { desc }) => [desc(r.createdAt)],
    });
  }

  async getAllCustomSubscriptionRequests(): Promise<CustomSubscriptionRequest[]> {
    return db.query.customSubscriptionRequests.findMany({
      orderBy: (r, { desc }) => [desc(r.createdAt)],
    });
  }

  async updateCustomSubscriptionRequest(id: string, data: Partial<CustomSubscriptionRequest>): Promise<CustomSubscriptionRequest | undefined> {
    const updateData: any = {
      ...data,
      updatedAt: new Date(),
    };

    if (updateData.approvedAt !== undefined) {
      updateData.approvedAt = convertDateForDB(updateData.approvedAt);
    }
    updateData.updatedAt = convertDateForDB(updateData.updatedAt);

    await db.update(customSubscriptionRequests).set(updateData).where(eq(customSubscriptionRequests.id, id));
    return this.getCustomSubscriptionRequest(id);
  }

  async getCustomSubscriptionRequestBySubscriptionId(subscriptionId: string): Promise<CustomSubscriptionRequest | undefined> {
    return db.query.customSubscriptionRequests.findFirst({
      where: (r, { eq }) => eq(r.subscriptionId, subscriptionId),
    });
  }

  async getSalesReport(from: Date, to: Date) {
    const allOrders = await db.query.orders.findMany();
    const filteredOrders = allOrders.filter(o => {
      const createdAt = new Date(o.createdAt);
      return createdAt >= from && createdAt <= to;
    });

    const totalRevenue = filteredOrders.reduce((sum, order) => sum + order.total, 0);
    const totalOrders = filteredOrders.length;
    const averageOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    const productSales = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const order of filteredOrders) {
      for (const item of order.items as any[]) {
        const existing = productSales.get(item.id) || { name: item.name, quantity: 0, revenue: 0 };
        productSales.set(item.id, {
          name: item.name,
          quantity: existing.quantity + item.quantity,
          revenue: existing.revenue + (item.price * item.quantity),
        });
      }
    }

    const topProducts = Array.from(productSales.entries())
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      totalRevenue,
      totalOrders,
      averageOrderValue,
      topProducts,
      revenueChange: 0,
      ordersChange: 0,
    };
  }

  async getUserReport(from: Date, to: Date) {
    const allUsers = await db.query.users.findMany();
    const newUsers = allUsers.filter(u => u.createdAt && new Date(u.createdAt) >= from && new Date(u.createdAt) <= to);

    const topCustomers: any[] = [];

    return {
      totalUsers: allUsers.length,
      newUsers: newUsers.length,
      activeUsers: 0,
      userGrowth: 0,
      topCustomers,
    };
  }

  async getInventoryReport() {
    const allProducts = await db.query.products.findMany();
    const allCategories = await db.query.categories.findMany();

    const categoryStats = allCategories.map(cat => {
      const catProducts = allProducts.filter(p => p.categoryId === cat.id);
      return {
        name: cat.name,
        productCount: catProducts.length,
        revenue: 0,
      };
    });

    return {
      totalProducts: allProducts.length,
      lowStock: 0,
      outOfStock: 0,
      categories: categoryStats,
    };
  }

  async getSubscriptionReport(from: Date, to: Date) {
    const subs = await db.select().from(subscriptions);
    const plans = await db.select().from(subscriptionPlans);

    const planStats = plans.map(plan => {
      const planSubs = subs.filter(s => s.planId === plan.id);
      return {
        id: plan.id,
        name: plan.name,
        subscriberCount: planSubs.length,
        revenue: planSubs.length * plan.price,
      };
    });

    return {
      totalSubscriptions: subs.length,
      activeSubscriptions: subs.filter(s => s.status === 'active').length,
      pausedSubscriptions: subs.filter(s => s.status === 'paused').length,
      cancelledSubscriptions: subs.filter(s => s.status === 'cancelled').length,
      subscriptionRevenue: planStats.reduce((sum, p) => sum + p.revenue, 0),
      topPlans: planStats.sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    };
  }

  async getChefReport(from: Date, to: Date, chefId?: string) {
    try {
      // Get all chefs
      const allChefs = await db.query.chefs.findMany();

      // Get all orders in date range
      const allOrders = await db.query.orders.findMany({ where: order => directEarningsFilter(order) });
      const periodOrders = allOrders.filter(o => {
        const createdAt = new Date(o.createdAt);
        return createdAt >= from && createdAt <= to;
      });
      // Managed delivery and agreed food figures are shown in the order reconciliation panel.
      const filteredOrders = periodOrders.filter(order => !hybridManaged(order));

      // If specific chef requested, filter orders
      let chefOrders = filteredOrders;
      let targetChefs = allChefs;

      if (chefId) {
        chefOrders = filteredOrders.filter(o => o.chefId === chefId);
        targetChefs = allChefs.filter(c => c.id === chefId);
      }

      // Calculate stats per chef
      const chefStats = targetChefs.map(chef => {
        const orders = chefOrders.filter(o => o.chefId === chef.id);

        // Calculate chef earnings: sum of hotelPrice for each item (what chef gets)
        let chefEarnings = 0;
        const productSales = new Map<string, { name: string; quantity: number; revenue: number }>();

        for (const order of orders) {
          // Chef earnings = hotelPrice * quantity for each item
          for (const item of order.items as any[]) {
            const itemChefEarning = item.hotelPrice ? Math.round(item.hotelPrice * item.quantity) : 0;
            chefEarnings += itemChefEarning;

            // Track top products by selling price
            const existing = productSales.get(item.id) || { name: item.name, quantity: 0, revenue: 0 };
            productSales.set(item.id, {
              name: item.name,
              quantity: existing.quantity + item.quantity,
              revenue: existing.revenue + (item.price * item.quantity),
            });
          }
        }

        const ordersCount = orders.length;
        const avgEarning = ordersCount > 0 ? Math.round(chefEarnings / ordersCount) : 0;

        const topProducts = Array.from(productSales.entries())
          .map(([id, data]) => ({ id, ...data }))
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 3);

        return {
          id: chef.id,
          name: chef.name,
          chefEarnings,  // Changed from totalRevenue
          totalOrders: ordersCount,
          averageEarning: avgEarning,  // Changed from averageOrderValue
          topProducts,
          rating: typeof chef.rating === 'number' ? chef.rating : (parseFloat(chef.rating) || 0),
          isVerified: chef.isVerified || false,
        };
      });

      // Sort by earnings
      const sortedChefs = chefStats.sort((a, b) => b.chefEarnings - a.chefEarnings);

      // Overall stats
      const totalChefEarnings = chefOrders.reduce((sum, o) => {
        const orderChefEarnings = (o.items as any[]).reduce((itemSum, item) => {
          return itemSum + (item.hotelPrice ? Math.round(item.hotelPrice * item.quantity) : 0);
        }, 0);
        return sum + orderChefEarnings;
      }, 0);
      const totalOrdersCount = chefOrders.length;

      return {
        totalChefEarnings,
        totalOrders: totalOrdersCount,
        managedOrdersExcluded: periodOrders.filter(order => hybridManaged(order) && (!chefId || order.chefId === chefId)).length,
        chefCount: targetChefs.length,
        averageEarningsPerChef: targetChefs.length > 0 ? Math.round(totalChefEarnings / targetChefs.length) : 0,
        chefStats: sortedChefs,
      };
    } catch (error) {
      console.error("Error in getChefReport:", error);
      throw error;
    }
  }

  async getRothiaiEarningsReport(from: Date, to: Date) {
    try {
      // Get all orders in date range
      const allOrders = await db.query.orders.findMany({ where: order => directEarningsFilter(order) });
      const periodOrders = allOrders.filter(o => {
        const createdAt = new Date(o.createdAt);
        return createdAt >= from && createdAt <= to;
      });
      // Managed delivery and agreed food figures are shown in the order reconciliation panel.
      const filteredOrders = periodOrders.filter(order => !hybridManaged(order));

      let foodPriceDifference = 0;
      let historicalPriceDifference = 0;
      let itemsMissingHotelBasis = 0;
      let deliveryFeeEarnings = 0;  // All delivery fees
      let discountTaken = 0;  // Discounts applied
      let walletUsed = 0;  // Wallet amount used by customers

      for (const order of filteredOrders) {
        for (const item of order.items as any[]) {
          const itemPriceDifference = (item.price - (item.hotelPrice || 0)) * item.quantity;
          historicalPriceDifference += Math.round(itemPriceDifference);
          if (Number.isSafeInteger(item.hotelPrice) && item.hotelPrice > 0) {
            foodPriceDifference += Math.round(itemPriceDifference);
          } else {
            itemsMissingHotelBasis++;
          }
        }
        deliveryFeeEarnings += order.deliveryFee;
        discountTaken += order.discount;
        walletUsed += order.walletAmountUsed;
      }

      const grossRothiaiEarnings = historicalPriceDifference + deliveryFeeEarnings + discountTaken;

      // Match linked referrals to the scope of this legacy financial report.
      const managedOrderIds = new Set(allOrders.filter(hybridManaged).map(order => order.id));
      const allReferrals = await db.query.referrals.findMany();
      let referralBonusesSpent = 0;
      for (const referral of allReferrals) {
        if (referral.firstOrderId && managedOrderIds.has(referral.firstOrderId)) continue;
        // Only count completed or approved referrals within the date range
        if ((referral.status === 'completed' || referral.status === 'approved') && referral.createdAt) {
          const createdAt = new Date(referral.createdAt);
          if (createdAt >= from && createdAt <= to) {
            referralBonusesSpent += (referral.referrerBonus || 0) + (referral.referredBonus || 0);
          }
        }
      }

      // Net earnings = Gross earnings - Referral bonuses paid
      const totalRothiaiEarnings = grossRothiaiEarnings - referralBonusesSpent;

      // Get category-wise breakdown
      const categoryEarnings = new Map<string, { name: string; orders: number; earnings: number }>();
      for (const order of filteredOrders) {
        const catId = order.categoryId || 'unknown';
        const catName = order.categoryName || 'Other';
        const existing = categoryEarnings.get(catId) || { name: catName, orders: 0, earnings: 0 };

        // Preserve the historical category earnings formula.
        let historicalOrderSpread = 0;
        for (const item of order.items as any[]) {
          const itemPriceDifference = (item.price - (item.hotelPrice || 0)) * item.quantity;
          historicalOrderSpread += Math.round(itemPriceDifference);
        }
        const orderEarnings = historicalOrderSpread + order.deliveryFee + order.discount;
        categoryEarnings.set(catId, {
          name: catName,
          orders: existing.orders + 1,
          earnings: existing.earnings + orderEarnings,
        });
      }

      const categoryBreakdown = Array.from(categoryEarnings.values())
        .sort((a, b) => b.earnings - a.earnings);

      return {
        totalOrders: filteredOrders.length,
        managedOrdersExcluded: periodOrders.length - filteredOrders.length,
        grossRothiaiEarnings,
        totalRothiaiEarnings,  // NET after referral bonuses
        breakdown: {
          foodPriceDifference,
          itemsMissingHotelBasis,
          platformCommission: historicalPriceDifference, // Deprecated historical field, not a commission deduction.
          deliveryFeeEarnings,
          discountTaken,
          walletUsed,
          referralBonusesSpent,  // NEW: What platform paid out for referrals
        },
        categoryBreakdown,
      };
    } catch (error) {
      console.error("Error in getRothiaiEarningsReport:", error);
      throw error;
    }
  }

  async getChefPayoutDetails(from: Date, to: Date, chefId?: string) {
    try {
      // The DB writes local wall time into created_at. Compare instants in the same
      // session zone before Drizzle interprets a zone-less timestamp as UTC.
      const periodOrders = await db.query.orders.findMany({
        where: order => sql`${directEarningsFilter(order)}
          AND ${order.createdAt} BETWEEN ${from.toISOString()}::timestamptz AND ${to.toISOString()}::timestamptz`,
      });
      // Managed delivery and agreed food figures are shown in the order reconciliation panel.
      const filteredOrders = periodOrders.filter(order => !hybridManaged(order));

      // If specific chef requested, filter by chefId
      let chefOrders = filteredOrders;
      if (chefId) {
        chefOrders = filteredOrders.filter(o => o.chefId === chefId);
      }

      // Build detailed order list with item-wise calculations
      const detailedOrders = await Promise.all(chefOrders.map(async order => {
        let totalChefEarning = 0;
        let totalRotihaiEarning = 0;

        const items = (order.items as any[]).map(item => {
          const itemChefEarning = item.hotelPrice ? Math.round(item.hotelPrice * item.quantity) : 0;
          const itemPrice = item.price ? Math.round(item.price * item.quantity) : 0;
          const itemRotihaiEarning = Math.max(0, itemPrice - itemChefEarning);
          
          totalChefEarning += itemChefEarning;
          totalRotihaiEarning += itemRotihaiEarning;

          return {
            id: item.id,
            name: item.name,
            price: item.price,
            hotelPrice: item.hotelPrice || 0,
            quantity: item.quantity,
            chefEarning: itemChefEarning,
            rotihaiEarning: itemRotihaiEarning,
          };
        });

        // Get payout status for this order - check if exists
        let payout = await db.query.payoutTransactions.findFirst({
          where: (pt, { eq }) => eq(pt.orderId, order.id),
        });

        const basisVerified = items.length > 0 && items.every(item =>
          Number.isSafeInteger(item.hotelPrice) && item.hotelPrice > 0 &&
          Number.isSafeInteger(item.quantity) && item.quantity > 0);
        // Existing payout evidence remains authoritative. A missing basis requires review.
        if (!payout && order.chefId && basisVerified) {
          try {
            const newPayout = await this.createChefPayout(
              order.chefId,
              order.id,
              totalChefEarning,
              "bank"
            );
            payout = newPayout;
          } catch (err) {
            console.warn(`Failed to auto-create payout for order ${order.id}:`, err);
          }
        }

        return {
          id: order.id,
          createdAt: order.createdAt,
          customerName: order.customerName,
          phone: order.phone,
          chefId: order.chefId || "",
          chefName: order.chefName || "Unknown Chef",
          status: order.status,
          paymentStatus: order.paymentStatus,
          deliveredAt: order.deliveredAt,
          items,
          subtotal: order.subtotal,
          totalChefEarning,
          totalRotihaiEarning,
          orderIncome: totalChefEarning,
          payoutBasisReviewRequired: !basisVerified,
          payoutId: payout?.id || null,
          paidToChef: payout?.status === "paid",
          paidAt: payout?.paidAt?.toISOString(),
        };
      }));

      // Calculate totals
      const totalOrders = detailedOrders.length;
      const totalChefEarnings = detailedOrders.reduce((sum, o) => sum + (o.payoutBasisReviewRequired ? 0 : o.totalChefEarning), 0);
      const totalRotihaiEarnings = detailedOrders.reduce((sum, o) => sum + (o.payoutBasisReviewRequired ? 0 : o.totalRotihaiEarning), 0);

      return {
        totalOrders,
        totalChefEarnings,
        totalRotihaiEarnings,
        managedOrdersExcluded: periodOrders.filter(order => hybridManaged(order) && (!chefId || order.chefId === chefId)).length,
        orders: detailedOrders,
      };
    } catch (error) {
      console.error("Error in getChefPayoutDetails:", error);
      throw error;
    }
  }

  async createChefPayout(chefId: string, orderId: string, amount: number, paymentMethod?: string) {
    try {
      const payout = await db.insert(payoutTransactions).values({
        chefId,
        orderId,
        amount,
        status: "pending",
        paymentMethod,
      }).returning();
      return payout[0];
    } catch (error) {
      console.error("Error creating chef payout:", error);
      throw error;
    }
  }

  async getChefPayoutStatus(orderId: string) {
    try {
      const payout = await db.query.payoutTransactions.findFirst({
        where: (pt, { eq }) => eq(pt.orderId, orderId),
      });
      return payout;
    } catch (error) {
      console.error("Error getting payout status:", error);
      return null;
    }
  }

  async getDeliverySettings(includeInactive = false, connection: Pick<typeof db, "query"> = db): Promise<DeliverySetting[]> {
    return connection.query.deliverySettings.findMany({ where: includeInactive ? undefined : (ds, { eq }) => eq(ds.isActive, true) });
  }

  async getDeliverySetting(id: string): Promise<DeliverySetting | undefined> {
    return db.query.deliverySettings.findFirst({ where: (ds, { eq }) => eq(ds.id, id) });
  }

  // NEW: Get delivery settings filtered by pincode
  async getDeliverySettingsByPincode(pincode: string): Promise<DeliverySetting[]> {
    return db.query.deliverySettings.findMany({
      where: (ds, { eq, and, or, isNull }) => and(
        eq(ds.isActive, true),
        or(
          eq(ds.pincode, pincode),  // Exact pincode match
          isNull(ds.pincode)         // Settings with no pincode (apply to all)
        )
      )
    });
  }

  // NEW: Get best matching delivery setting for pincode and distance
  async getDeliverySettingByPincodeAndDistance(pincode: string, distance: number): Promise<DeliverySetting | undefined> {
    const settings = await this.getDeliverySettingsByPincode(pincode);

    // Find the setting where distance falls within minDistance and maxDistance
    for (const setting of settings) {
      const minDist = parseFloat(String(setting.minDistance));
      const maxDist = parseFloat(String(setting.maxDistance));

      if (distance >= minDist && distance <= maxDist) {
        return setting;
      }
    }

    // If no exact match found, return the closest one (useful for edge cases)
    if (settings.length > 0) {
      return settings[0];
    }

    return undefined;
  }

  async createDeliverySetting(data: Omit<DeliverySetting, "id" | "createdAt" | "updatedAt">): Promise<DeliverySetting> {
    const id = randomUUID();
    const setting: DeliverySetting = {
      ...data,
      id,
      isActive: data.isActive ?? true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    return db.transaction(async tx => {
      await tx.execute(sql`LOCK TABLE delivery_settings IN SHARE ROW EXCLUSIVE MODE`);
      const checked = await this.validateDeliveryRate(setting, tx);
      const [created] = await tx.insert(deliverySettings).values(checked).returning();
      return created;
    });
  }

  async updateDeliverySetting(id: string, data: Partial<DeliverySetting>): Promise<DeliverySetting | undefined> {
    const updateData: any = { updatedAt: new Date() };
    
    if (data.name !== undefined) updateData.name = data.name;
    if (data.minDistance !== undefined) updateData.minDistance = String(data.minDistance);
    if (data.maxDistance !== undefined) updateData.maxDistance = String(data.maxDistance);
    if (data.price !== undefined) updateData.price = parseInt(String(data.price));
    if (data.minOrderAmount !== undefined) updateData.minOrderAmount = parseInt(String(data.minOrderAmount));
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.pincode !== undefined) updateData.pincode = data.pincode;

    return db.transaction(async tx => {
      await tx.execute(sql`LOCK TABLE delivery_settings IN SHARE ROW EXCLUSIVE MODE`);
      const current = await tx.query.deliverySettings.findFirst({ where: eq(deliverySettings.id, id) });
      if (!current) return undefined;
      const checked = await this.validateDeliveryRate({ ...current, ...updateData }, tx);
      const [updated] = await tx.update(deliverySettings).set({ ...updateData,
        pincode: checked.pincode, minDistance: checked.minDistance, maxDistance: checked.maxDistance,
      }).where(eq(deliverySettings.id, id)).returning();
      return updated;
    });
  }

  private async validateDeliveryRate(setting: DeliverySetting, tx: ReferralTransaction) {
    const pincode = deliveryRateScope(setting.pincode);
    const minDistance = deliveryRateDistance(setting.minDistance);
    const maxDistance = deliveryRateDistance(setting.maxDistance);
    if (Number(minDistance) > Number(maxDistance)) throw new DeliveryRateSettingError("Minimum distance cannot exceed maximum distance.");
    if (setting.isActive) {
      const active = await tx.query.deliverySettings.findMany({ where: eq(deliverySettings.isActive, true) });
      const conflict = active.find(rate => rate.id !== setting.id && (rate.pincode?.trim() || null) === pincode &&
        Number(minDistance) <= Number(rate.maxDistance) && Number(maxDistance) >= Number(rate.minDistance));
      if (conflict) {
        throw new DeliveryRateSettingError(`This range overlaps “${conflict.name}” (${conflict.minDistance}–${conflict.maxDistance} km) for ${pincode || "global rates"}.`, 409);
      }
    }
    return { ...setting, pincode, minDistance, maxDistance };
  }

  async deleteDeliverySetting(id: string): Promise<void> {
    await db.delete(deliverySettings).where(eq(deliverySettings.id, id));
  }

  // ──────────────────── DELIVERY PARTNER PAYOUT METHODS ────────────────────

  async getDeliveryPartnerPayouts(): Promise<DeliveryPartnerPayout[]> {
    return await db.select().from(deliveryPartnerPayouts);
  }

  async getDeliveryPartnerPayout(id: string): Promise<DeliveryPartnerPayout | undefined> {
    const result = await db
      .select()
      .from(deliveryPartnerPayouts)
      .where(eq(deliveryPartnerPayouts.id, id));
    return result[0];
  }

  async getDeliveryPartnerPayoutsByPincode(pincode: string, connection: Pick<typeof db, "select"> = db): Promise<DeliveryPartnerPayout[]> {
    return await connection
      .select()
      .from(deliveryPartnerPayouts)
      .where(and(
        eq(deliveryPartnerPayouts.isActive, true),
        or(
          isNull(deliveryPartnerPayouts.pincode),
          eq(deliveryPartnerPayouts.pincode, pincode)
        )
      ));
  }

  async getDeliveryPartnerPayoutByPincodeAndDistance(
    pincode: string | null,
    distance: number,
    options?: { connection?: Pick<typeof db, "select">; strict?: boolean },
  ): Promise<DeliveryPartnerPayout | undefined> {
    const payoutSlabs = await this.getDeliveryPartnerPayoutsByPincode(pincode || '', options?.connection);
    if (options?.strict) {
      // Hybrid payouts require an unambiguous configured rate. Legacy dispatch retains its existing selection and defaults.
      const matches = payoutSlabs.filter(slab => {
        const min = Number(slab.minDistance);
        const max = Number(slab.maxDistance);
        return Number.isFinite(min) && Number.isFinite(max) && min >= 0 && min <= distance && distance <= max;
      });
      const local = pincode ? matches.filter(slab => slab.pincode === pincode) : [];
      const scoped = local.length ? local : matches.filter(slab => !slab.pincode);
      if (scoped.length === 1) return scoped[0];
      const lower = scoped.find(slab => Number(slab.minDistance) < distance && Number(slab.maxDistance) === distance);
      const upper = scoped.find(slab => Number(slab.minDistance) === distance && Number(slab.maxDistance) > distance);
      return scoped.length === 2 && lower && upper ? lower : undefined;
    }

    console.log(`[PARTNER-PAYOUT-SLAB-MATCH] Evaluating ${payoutSlabs.length} slabs for distance: ${distance}km, pincode: ${pincode || 'N/A'}`);

    for (const slab of payoutSlabs) {
      const minDist = parseFloat(String(slab.minDistance));
      const maxDist = parseFloat(String(slab.maxDistance));
      const matches = distance >= minDist && distance <= maxDist;
      console.log(`[PARTNER-PAYOUT-SLAB-MATCH] Slab: ${minDist}-${maxDist}km (₹${slab.payoutAmount}) | distance ${distance} >= ${minDist} = ${distance >= minDist}, distance ${distance} <= ${maxDist} = ${distance <= maxDist} | Match: ${matches}`);
      if (matches) {
        return slab;
      }
    }
    return undefined;
  }

  async createDeliveryPartnerPayout(
    data: InsertDeliveryPartnerPayout
  ): Promise<DeliveryPartnerPayout> {
    const id = randomUUID();
    const now = new Date();

    // Parse and round distances to 2 decimal places
    const minDist = parseFloat(String(data.minDistance));
    const maxDist = parseFloat(String(data.maxDistance));
    const roundedMin = Math.round(minDist * 100) / 100;
    const roundedMax = Math.round(maxDist * 100) / 100;

    const name = data.name || `${roundedMin}km - ${roundedMax}km`;

    console.log("[PAYOUT-CREATE] Inserting:", {
      minDistance: roundedMin,
      maxDistance: roundedMax,
      payoutAmount: data.payoutAmount,
    });

    try {
      // Create the full payout object with all required fields
      const payout: DeliveryPartnerPayout = {
        id,
        name,
        minDistance: roundedMin as any, // Drizzle will handle decimal conversion
        maxDistance: roundedMax as any,
        payoutAmount: parseInt(String(data.payoutAmount)),
        pincode: data.pincode || null,
        isActive: data.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };

      // Insert into database
      await db.insert(deliveryPartnerPayouts).values(payout);
    } catch (dbError: any) {
      console.error("[PAYOUT-CREATE] DB Insert Error:", {
        message: dbError.message,
        code: dbError.code,
        detail: dbError.detail,
      });
      throw dbError;
    }

    // Return with formatted strings (as stored in DB)
    return {
      id,
      name,
      minDistance: roundedMin.toFixed(2),
      maxDistance: roundedMax.toFixed(2),
      payoutAmount: parseInt(String(data.payoutAmount)),
      pincode: data.pincode || null,
      isActive: data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    } as DeliveryPartnerPayout;
  }

  async updateDeliveryPartnerPayout(
    id: string,
    data: Partial<DeliveryPartnerPayout>
  ): Promise<DeliveryPartnerPayout | undefined> {
    await db
      .update(deliveryPartnerPayouts)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(deliveryPartnerPayouts.id, id));
    return this.getDeliveryPartnerPayout(id);
  }

  async deleteDeliveryPartnerPayout(id: string): Promise<boolean> {
    const result = await db
      .delete(deliveryPartnerPayouts)
      .where(eq(deliveryPartnerPayouts.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  async getCartSettings(): Promise<CartSetting[]> {
    return db.query.cartSettings.findMany({ where: (cs, { eq }) => eq(cs.isActive, true) });
  }

  async getCartSettingByCategoryId(categoryId: string): Promise<CartSetting | undefined> {
    return db.query.cartSettings.findFirst({ where: (cs, { eq }) => eq(cs.categoryId, categoryId) });
  }

  async createCartSetting(data: Omit<CartSetting, "id" | "createdAt" | "updatedAt">): Promise<CartSetting> {
    const id = randomUUID();

    // Fetch category name if not provided
    let categoryName = data.categoryName;
    if (!categoryName) {
      const category = await this.getCategoryById(data.categoryId);
      if (!category) {
        throw new Error("Category not found");
      }
      categoryName = category.name;
    }

    const setting: CartSetting = {
      ...data,
      categoryName,
      id,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.insert(cartSettings).values(setting);
    return setting;
  }

  async updateCartSetting(id: string, data: Partial<CartSetting>): Promise<CartSetting | undefined> {
    // If categoryId is being updated, fetch and update categoryName too
    let updateData = { ...data };
    if (data.categoryId && !data.categoryName) {
      const category = await this.getCategoryById(data.categoryId);
      if (category) {
        updateData.categoryName = category.name;
      }
    }

    await db.update(cartSettings).set({ ...updateData, updatedAt: new Date() }).where(eq(cartSettings.id, id));
    return db.query.cartSettings.findFirst({ where: (cs, { eq }) => eq(cs.id, id) });
  }

  async deleteCartSetting(id: string): Promise<void> {
    await db.delete(cartSettings).where(eq(cartSettings.id, id));
  }

  async getDeliveryPersonnelByPhone(phone: string): Promise<DeliveryPersonnel | undefined> {
    return db.query.deliveryPersonnel.findFirst({ where: (dp, { eq }) => eq(dp.phone, phone) });
  }

  async getDeliveryPersonnelById(id: string): Promise<DeliveryPersonnel | undefined> {
    return db.query.deliveryPersonnel.findFirst({ where: (dp, { eq }) => eq(dp.id, id) });
  }

  async getDeliveryPersonnel(id: string): Promise<DeliveryPersonnel | undefined> {
    return this.getDeliveryPersonnelById(id);
  }

  async getAllDeliveryPersonnel(): Promise<DeliveryPersonnel[]> {
    return db.query.deliveryPersonnel.findMany();
  }

  async getAvailableDeliveryPersonnel(): Promise<DeliveryPersonnel[]> {
    // Return all active delivery personnel regardless of status
    // Admin can assign to any active personnel
    return db.query.deliveryPersonnel.findMany({
      where: (dp, { eq }) => eq(dp.isActive, true),
      orderBy: (dp, { asc }) => [asc(dp.status)] // Show "available" first
    });
  }

  async createDeliveryPersonnel(data: InsertDeliveryPersonnel & { passwordHash: string }): Promise<DeliveryPersonnel> {
    const id = randomUUID();
    const deliveryPerson: DeliveryPersonnel = {
      id,
      name: data.name,
      phone: data.phone,
      email: data.email || null,
      passwordHash: data.passwordHash,
      status: "offline",
      currentLocation: data.currentLocation || null,
      isActive: false,
      totalDeliveries: 0,
      rating: "5.0",
      createdAt: new Date(),
      lastLoginAt: null,
    };
    await db.insert(deliveryPersonnel).values(deliveryPerson);
    return deliveryPerson;
  }

  async updateDeliveryPersonnel(id: string, data: Partial<DeliveryPersonnel>): Promise<DeliveryPersonnel | undefined> {
    await db.update(deliveryPersonnel).set(data).where(eq(deliveryPersonnel.id, id));
    return this.getDeliveryPersonnelById(id);
  }

  async updateDeliveryPersonnelLastLogin(id: string): Promise<void> {
    await db.update(deliveryPersonnel).set({ lastLoginAt: new Date() }).where(eq(deliveryPersonnel.id, id));
  }

  async deleteDeliveryPersonnel(id: string): Promise<boolean> {
    await db.delete(deliveryPersonnel).where(eq(deliveryPersonnel.id, id));
    return true;
  }

  async getAllPartners(): Promise<PartnerUser[]> {
    return await db.select().from(partnerUsers);
  }

  async deletePartner(id: string): Promise<boolean> {
    await db.delete(partnerUsers).where(eq(partnerUsers.id, id));
    return true;
  }

  async approveOrder(orderId: string, approvedBy: string): Promise<Order | undefined> {
    const [order] = await db
      .update(orders)
      .set({
        status: "approved",
        approvedBy,
        approvedAt: new Date()
      })
      .where(eq(orders.id, orderId))
      .returning();
    return order;
  }

  async acceptOrder(orderId: string, approvedBy: string): Promise<Order | undefined> {
    const [order] = await db
      .update(orders)
      .set({
        status: "confirmed",
        paymentStatus: "confirmed",
        approvedBy,
        approvedAt: new Date()
      })
      .where(and(eq(orders.id, orderId),sql`(${orders.billingSnapshot} IS NULL OR ${orders.paymentStatus} IN ('paid','confirmed'))`))
      .returning();
    return order;
  }

  async rejectOrder(orderId: string, rejectedBy: string, reason: string, partnerChefId?: string): Promise<Order | undefined> {
    const order = await this.getOrderById(orderId);
    if (!order) return undefined;

    const [updatedOrder] = await db
      .update(orders)
      .set({
        status: "rejected",
        rejectedBy,
        rejectionReason: reason
      })
      .where(partnerChefId ? and(eq(orders.id, orderId), eq(orders.chefId, partnerChefId), eq(orders.status, "confirmed"), eq(orders.paymentStatus, "confirmed")) : eq(orders.id, orderId))
      .returning();

    return updatedOrder;
  }

  async assignOrderToDeliveryPerson(orderId: string, deliveryPersonId: string, requireAvailable = false): Promise<Order | undefined> {
    try {
      // Get delivery person details
      const deliveryPerson = await this.getDeliveryPersonnelById(deliveryPersonId);
      if (!deliveryPerson?.isActive) throw Object.assign(new Error("Rider is inactive"), { code: "RIDER_INELIGIBLE" });

      console.log(`📦 Attempting atomic assign of order ${orderId} to delivery person ${deliveryPerson.name} (${deliveryPerson.phone})`);

      // Perform atomic check-and-set inside a transaction to avoid race conditions.
      const result = await db.transaction(async (tx) => {
        // Match the managed dispatch lock ordering: order first, then Rider.
        const [current] = await tx.select({ assignedTo: orders.assignedTo }).from(orders)
          .where(eq(orders.id, orderId)).for("update");
        if (!current || current.assignedTo) return null;
        const [rider] = await tx.select().from(deliveryPersonnel).where(eq(deliveryPersonnel.id, deliveryPersonId)).for("update");
        if (!rider?.isActive || (requireAvailable && rider.status !== "available")) {
          throw Object.assign(new Error("Rider is not eligible for a new assignment"), { code: "RIDER_INELIGIBLE" });
        }

        // Try to update the order only if it's currently unassigned
        // ✅ IMPORTANT: Do NOT change status to 'assigned' - keep current status (accepted_by_chef or prepared)
        // The status should only change when chef marks ready (prepared) or delivery completes
        const [updatedOrder] = await tx
          .update(orders)
          .set({
            assignedTo: deliveryPersonId,
            deliveryAcceptedAt: null,
            assignedAt: new Date(),
            deliveryPersonName: deliveryPerson.name,
            deliveryPersonPhone: deliveryPerson.phone
          })
          .where(and(eq(orders.id, orderId),isNull(orders.assignedTo),inArray(orders.status,["accepted_by_chef","prepared"])))
          .returning();

        if (!updatedOrder) {
          // Nothing updated — someone else claimed the order already
          return null;
        }

        // Mark delivery person busy inside same transaction
        await tx.update(deliveryPersonnel).set({ status: "busy" }).where(eq(deliveryPersonnel.id, deliveryPersonId));

        return updatedOrder;
      });

      if (!result) {
        // Order was already assigned by another process
        const latest = await this.getOrderById(orderId);
        if (latest?.assignedTo === deliveryPersonId && ["accepted_by_chef","prepared","accepted_by_delivery","out_for_delivery"].includes(latest.status)) return latest;
        const err: any = new Error("Order changed or already assigned");
        err.code = "ALREADY_ASSIGNED";
        err.current = latest;
        throw err;
      }

      console.log(`✅ Order ${orderId} assigned successfully to ${deliveryPerson.name} (${deliveryPerson.phone})`);
      return this.mapOrder(result);
    } catch (error) {
      console.error("Error assigning order to delivery person:", error);
      throw error;
    }
  }

  async updateOrderPickup(orderId: string, deliveryPersonId: string): Promise<Order | undefined> {
    const [order] = await db.update(orders).set({
      status:"out_for_delivery",pickedUpAt:sql`coalesce(${orders.pickedUpAt}, now())`,
    }).where(and(eq(orders.id,orderId),eq(orders.assignedTo,deliveryPersonId),
      inArray(orders.status,["accepted_by_chef","prepared","accepted_by_delivery"]))).returning();
    return order;
  }

  async updateOrderDelivery(orderId: string, deliveryPersonId: string): Promise<Order | undefined> {
    return db.transaction(async tx => {
      const [order] = await tx.update(orders).set({
        status:"delivered",deliveredAt:sql`coalesce(${orders.deliveredAt}, now())`,
      }).where(and(eq(orders.id,orderId),eq(orders.assignedTo,deliveryPersonId),eq(orders.status,"out_for_delivery"))).returning();
      if (!order) return undefined;
      // Only the winner of the transition increments this counter.
      await tx.update(deliveryPersonnel).set({status:"available",totalDeliveries:sql`${deliveryPersonnel.totalDeliveries} + 1`})
        .where(eq(deliveryPersonnel.id,deliveryPersonId));
      return order;
    });
  }

  async getOrdersByDeliveryPerson(deliveryPersonId: string): Promise<Order[]> {
    const orderRecords = await db
      .select()
      .from(orders)
      .where(eq(orders.assignedTo, deliveryPersonId))
      .orderBy(desc(orders.createdAt));

    return orderRecords.map(this.mapOrder);
  }

  async getAdminDashboardMetrics(): Promise<{ partnerCount: number; deliveryPersonnelCount: number }> {
    const partners = await db.select().from(partnerUsers);
    const delivery = await db.select().from(deliveryPersonnel);

    return {
      partnerCount: partners.length,
      deliveryPersonnelCount: delivery.length,
    };
  }

  async generateReferralCode(userId: string): Promise<string> {
    const code = `REF${nanoid(8).toUpperCase()}`;
    await db.update(users).set({ referralCode: code }).where(eq(users.id, userId));
    return code;
  }

  async createReferral(referrerId: string, referredId: string, options?: { expiresAt?: Date; firstOrderId?: string }): Promise<any> {
    const referrer = await this.getUser(referrerId);
    if (!referrer?.referralCode) {
      throw new Error("Referrer does not have a referral code");
    }

    const settings = await this.getActiveReferralReward();
    const referrerBonusAmount = settings?.referrerBonus || 0;
    const referredBonusAmount = settings?.referredBonus || 0;

    if (!settings || settings.expiryDays == null) throw new Error("Referral validity unavailable.");
    let expiresAt = options?.expiresAt;
    if (!expiresAt) {
      expiresAt = new Date(Date.now() + settings.expiryDays * 86400000);
    }

    const referral = {
      referrerId,
      referredId,
      referralCode: referrer.referralCode,
      status: "pending",
      referrerBonus: referrerBonusAmount,
      referredBonus: referredBonusAmount,
      referredOrderCompleted: false,
      expiresAt,
      firstOrderId: options?.firstOrderId || null,
    };

    const [created] = await db.insert(referrals).values(referral).returning();
    return created;
  }

  async validateCheckoutReferral(code: string, userId: string, signupVerified: boolean, orderAmount?: number, connection: ReferralTransaction | typeof db = db) {
    const eligibility = await this.checkReferralEligibility(userId, signupVerified, connection);
    if (!eligibility.eligible) throw new Error(eligibility.reason);
    if (eligibility.pendingCode && eligibility.pendingCode !== code.trim().toUpperCase()) throw new Error("Use your original referral code.");
    const pending = eligibility.pendingCode ? await connection.query.referrals.findFirst({where:eq(referrals.referredId,userId)}) : null;
    const reward = await this.getCheckoutReferralReward(code, pending ? undefined : orderAmount, connection, userId);
    if (pending && orderAmount !== undefined && (!Number.isFinite(orderAmount) || orderAmount < (pending.qualifyingMinimum ?? reward.minOrderAmount))) throw new Error("Your order is below the referral minimum.");
    return pending ? {...reward,bonus:pending.referredBonus,minOrderAmount:pending.qualifyingMinimum ?? reward.minOrderAmount} : reward;
  }

  async getCheckoutReferralReward(code: string, orderAmount?: number, connection: ReferralTransaction | typeof db = db, userId?: string) {
    const settings = await this.getActiveReferralReward(connection);
    if (!settings?.isActive) throw new Error("Referral system is currently disabled.");
    const referrer = await connection.query.users.findFirst({ where: eq(users.referralCode, code.trim().toUpperCase()) });
    if (!referrer) throw new Error("Invalid referral code.");
    if (userId) {
      const buyer = await connection.query.users.findFirst({ where: eq(users.id, userId) });
      const canonical = (phone: string) => phone.replace(/[\s()-]/g, "").replace(/^(?:\+91|91)(?=\d{10}$)/, "");
      if (!buyer || referrer.id === buyer.id || canonical(referrer.phone) === canonical(buyer.phone)) {
        throw new Error("You cannot use your own referral code.");
      }
    }
    if (orderAmount !== undefined && (!Number.isFinite(orderAmount) || orderAmount < settings.minOrderAmount)) {
      throw new Error(`Minimum order amount ₹${settings.minOrderAmount} is required to use a referral code.`);
    }
    return { bonus: settings.referredBonus, minOrderAmount: settings.minOrderAmount, referrerName: referrer.name,
      referrerId: referrer.id, referrerBonus: settings.referrerBonus, expiryDays: settings.expiryDays };
  }

  async applyReferralBonus(referralCode: string, newUserId: string, orderAmount: number, options: { connection: ReferralTransaction; orderId: string; signupVerified: boolean }): Promise<void> {
    const tx = options.connection;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(21702, hashtext(${newUserId}))`);
    await this.lockReferralAccounting(tx);
    const reward = await this.validateCheckoutReferral(referralCode, newUserId, options.signupVerified, orderAmount, tx);
    const existing = await tx.query.referrals.findFirst({where:eq(referrals.referredId,newUserId)});
    if (existing) {
      if(existing.referrerId !== reward.referrerId || existing.status !== 'pending' || existing.referredOrderCompleted)
        throw new Error("Your previous invitation cannot be changed.");
      await tx.update(referrals).set({ firstOrderId:options.orderId }).where(eq(referrals.id,existing.id));
      return;
    }
    if(reward.expiryDays==null) throw new Error("Referral validity unavailable.");
    await tx.insert(referrals).values({
      qualifyingMinimum: reward.minOrderAmount,
      referrerId: reward.referrerId,
      referredId: newUserId,
      referralCode: referralCode.trim().toUpperCase(),
      status: "pending",
      firstOrderId: options.orderId,
      referrerBonus: reward.referrerBonus,
      referredBonus: reward.bonus,
      referredOrderCompleted: false,
      expiresAt: new Date(Date.now() + reward.expiryDays * 86400000),
    });
  }

  // All attribution and earned-reward transitions serialize in PostgreSQL.
  private lockReferralAccounting(tx: ReferralTransaction) {
    return tx.execute(sql`SELECT pg_advisory_xact_lock(21701, 1)`);
  }

  private async hasVerifiedReferralPayment(tx: ReferralTransaction | typeof db, order: Order) {
    if (!["paid", "confirmed"].includes(order.paymentStatus ?? "")) return false;
    const amountPaise = Math.round(Number(order.total)*100);
    const wallet = Math.round(Number(order.walletAmountUsed ?? 0)*100);
    if (!Number.isSafeInteger(amountPaise) || !Number.isSafeInteger(wallet) || wallet<0 || amountPaise<0 || amountPaise+wallet<=0) return false;
    if (wallet) {
      const debit = await tx.query.walletTransactions.findFirst({where:and(
        eq(walletTransactions.referenceType,"order"),eq(walletTransactions.referenceId,order.id),
        eq(walletTransactions.userId,order.userId!),eq(walletTransactions.type,"debit"))});
      if (!debit || Math.round(debit.amount*100)!==wallet || Math.round((debit.balanceBefore-debit.balanceAfter)*100)!==wallet) return false;
    }
    if (!amountPaise) return wallet>0;
    const {rows} = await tx.execute(sql`
      SELECT 1 WHERE (EXISTS (SELECT 1 FROM payment_receipts WHERE order_id = ${order.id}
        AND outcome='confirmed' AND currency='INR' AND amount_paise=${amountPaise})
        OR EXISTS (SELECT 1 FROM payment_verification_log WHERE order_id=${order.id}
          AND verification_status='admin_verified' AND actual_reference IS NOT NULL
          AND amount_match AND actual_amount*100=${amountPaise}))
        AND NOT EXISTS (SELECT 1 FROM order_gateway_refunds WHERE order_id=${order.id}
          AND state='success' HAVING SUM(amount_paise)>=${amountPaise})`);
    return rows.length>0;
  }

  private isAuthenticatedReferralOrder(order: Order, userId: string) {
    const billing = order.billingSnapshot as { owner?: string; referralIdentityVerified?: boolean } | null;
    return order.userId === userId && billing?.owner === userId;
  }

  async completeReferralOnFirstOrder(userId: string | null, orderId: string, approval?: {id:string;note?:string}) {
    const event = await db.query.orders.findFirst({where:eq(orders.id,orderId)});
    if (!event?.userId || (userId && event.userId!==userId) || event.status!=="delivered") return null;
    const incoming = await db.query.referrals.findFirst({where:eq(referrals.referredId,event.userId)});
    if (approval && incoming?.id!==approval.id) return null;
    const outgoing = await db.query.referrals.findMany({where:and(eq(referrals.referrerId,event.userId),eq(referrals.status,"pending"))});
    const inviters = new Set([...(incoming ? [incoming.referrerId] : []),...(outgoing.length ? [event.userId] : [])]);
    let result = null;
    for (const inviter of inviters) {
      const pending = await db.query.referrals.findMany({where:and(eq(referrals.referrerId,inviter),eq(referrals.status,"pending"))});
      pending.sort((a,b)=>a.createdAt.getTime()-b.createdAt.getTime() || a.id.localeCompare(b.id));
      for (const item of pending) {
        const target = item.firstOrderId || (item.referredId===event.userId ? orderId : null);
        if (!target || (item.referredId===event.userId && orderId!==target) || (approval && item.id!==approval.id)) continue;
        const issued = await this.settleReferral(item.referredId,target,approval);
        if (issued) {
          if (item.id===incoming?.id) result=issued;
          await this.notifyReferralWallets(issued);
        }
      }
    }
    return result;
  }

  private async notifyReferralWallets(result:{referredUserId:string;referrerUserId:string;referredUserBonus:number;referrerUserBonus:number}) {
    try {
      const {broadcastWalletUpdate}=await import("./websocket");
      for(const [id,value] of [[result.referredUserId,result.referredUserBonus],[result.referrerUserId,result.referrerUserBonus]] as const)
        if(value>0) broadcastWalletUpdate(id,await this.getUserWalletBalance(id));
    } catch { console.warn("Reward committed. Wallet refresh pending."); }
  }

  private async settleReferral(buyer:string,orderId:string,approval?:{id:string;note?:string}) {
    return db.transaction(async tx=>{
      await this.lockReferralAccounting(tx);
      const matches=await tx.select().from(referrals).where(eq(referrals.referredId,buyer));
      if(matches.length!==1) return null;
      const [referral]=matches;
      if(referral.status!=="pending" || referral.fraudFlag || referral.referrerId===buyer ||
        (approval && approval.id!==referral.id) || (referral.firstOrderId && referral.firstOrderId!==orderId)) return null;
      const order=await tx.query.orders.findFirst({where:eq(orders.id,orderId)});
      if(!order || order.userId!==buyer || order.status!=="delivered" || !order.createdAt || order.createdAt<referral.createdAt) return null;
      const snapshot=order.billingSnapshot as any;
      const modern=snapshot?.referralPolicy==="delivered-wallet";
      const guest=modern && snapshot?.owner==="guest" && snapshot.guestReferralAccountId===buyer;
      if(!guest && (!this.isAuthenticatedReferralOrder(order,buyer) || (modern && snapshot.referralIdentityVerified!==true))) return null;
      if(modern && referral.firstOrderId!==order.id) return null;
      const settings=await this.getActiveReferralReward(tx);
      if(!settings?.isActive) return null;
      const minimum=referral.qualifyingMinimum ?? settings.minOrderAmount;
      if(Number(order.subtotal)<minimum || !(await this.hasVerifiedReferralPayment(tx,order))) return null;
      const expiry=referral.expiresAt ?? (settings.expiryDays!=null ? new Date(referral.createdAt.getTime()+settings.expiryDays*86400000) : null);
      if(!expiry || Date.now()>expiry.getTime()) return null;
      const referrer=await tx.query.users.findFirst({where:eq(users.id,referral.referrerId)});
      if(!referrer || (!modern && (!referrer.createdAt || referral.createdAt.getTime()-referrer.createdAt.getTime()<7*86400000))) return null;
      const credits=await tx.query.walletTransactions.findMany({where:and(eq(walletTransactions.referenceType,"referral"),eq(walletTransactions.referenceId,referral.id))});
      if(credits.some(c=>c.type==="referral_reversal")) return null;
      const paid=(id:string)=>credits.some(c=>c.userId===id && c.type==="referral_bonus");
      const referredAmount=modern && !paid(buyer) ? referral.referredBonus : 0;
      let basis:string|undefined;
      if(!paid(referrer.id) && referral.referrerBonus>0){
        const start=new Date(Date.now()+19800000);
        start.setUTCDate(1); start.setUTCHours(0,0,0,0);
        const month=new Date(start.getTime()-19800000);
        const ids=(await tx.query.referrals.findMany({where:eq(referrals.referrerId,referrer.id),columns:{id:true}})).map(r=>r.id);
        const earned=await tx.query.walletTransactions.findMany({where:and(eq(walletTransactions.userId,referrer.id),
          eq(walletTransactions.type,"referral_bonus"),eq(walletTransactions.referenceType,"referral"),
          gte(walletTransactions.createdAt,month),inArray(walletTransactions.referenceId,ids))});
        if(earned.length<(settings.maxReferralsPerMonth??0) &&
          earned.reduce((sum,c)=>sum+Math.round(c.amount*100),0)+referral.referrerBonus*100<=(settings.maxEarningsPerMonth??0)*100){
          basis=await this.findReferrerOrder(tx,referrer.id,minimum);
        }
      }
      const amount=basis ? referral.referrerBonus : 0;
      const complete=!!basis || paid(referrer.id) || referral.referrerBonus===0;
      if(!amount && !referredAmount && referral.referredOrderCompleted && !complete) return null;
      for(const credit of [{userId:buyer,amount:referredAmount},{userId:referrer.id,amount}].sort((a,b)=>a.userId.localeCompare(b.userId))){
        if(credit.amount>0) await this.createWalletTransaction({...credit,type:"referral_bonus",description:"Verified paid delivery reward",referenceId:referral.id,referenceType:"referral"},tx);
      }
      await tx.update(referrals).set({status:complete ? (approval?"approved":"completed") : "pending",
        referredOrderCompleted:true,firstOrderId:order.id,qualifyingReferrerOrderId:basis,completedAt:complete?new Date():null,
        ...(approval && complete?{adminNote:approval.note??null}:{})}).where(eq(referrals.id,referral.id));
      if(!amount && !referredAmount) return null;
      return {referredUserBonus:referredAmount,referredUserId:buyer,referrerUserBonus:amount,referrerUserId:referrer.id};
    });
  }

  private async findReferrerOrder(tx:ReferralTransaction,id:string,minimum:number) {
    const candidates=await tx.query.orders.findMany({where:and(eq(orders.userId,id),eq(orders.status,"delivered")),
      orderBy:[asc(orders.createdAt),asc(orders.id)]});
    for(const candidate of candidates){
      if(!this.isAuthenticatedReferralOrder(candidate,id) || !(Number(candidate.subtotal)>=minimum)) continue;
      if(await this.hasVerifiedReferralPayment(tx,candidate)) return candidate.id;
    }
    return undefined;
  }

  async reconcileDeliveredReferrals() {
    await this.recheckInvalidatedRewards();
    const candidates = await db.select({ id: orders.id, buyer: referrals.referredId }).from(referrals)
      .innerJoin(orders, eq(orders.id, referrals.firstOrderId))
      .where(and(eq(referrals.status, "pending"), eq(referrals.fraudFlag, false), eq(orders.status, "delivered"),
        sql`${orders.billingSnapshot}->>'referralPolicy' = 'delivered-wallet'`,
        sql`(${referrals.expiresAt} IS NULL OR now() <= ${referrals.expiresAt})`))
      .orderBy(asc(referrals.createdAt),asc(referrals.id));
    for (const order of candidates) {
      try {
        const issued=await this.settleReferral(order.buyer,order.id);
        if(issued)await this.notifyReferralWallets(issued);
      }
      catch (error) { console.error("Could not settle a delivered referral", error); }
    }
  }

  async getReferralsByUser(userId: string) {
    const rows=await db.select({id:referrals.id,name:users.name,createdAt:referrals.createdAt,status:referrals.status,
      completedAt:referrals.completedAt,referrerBonus:referrals.referrerBonus,referredOrderCompleted:referrals.referredOrderCompleted,
      reversed:referrals.referrerReversedAt,delivery:orders.status,payment:orders.paymentStatus})
      .from(referrals).leftJoin(users,eq(users.id,referrals.referredId)).leftJoin(orders,eq(orders.id,referrals.firstOrderId))
      .where(eq(referrals.referrerId,userId)).orderBy(desc(referrals.createdAt));
    return rows.map(({name,reversed,delivery,payment,...r})=>{
      const first=name?.trim().split(/\s+/)[0];
      const status=reversed ? "reversed" : r.status;
      const reason=status==="pending" ? r.referredOrderCompleted ? "Waiting for your qualifying paid delivery or monthly allowance"
        : delivery==="delivered" || payment==="pending_verification" ? "Waiting for payment verification" : "Waiting for your friend’s qualifying delivery"
        : ["completed","approved"].includes(status) ? "Reward credited" : status==="expired" ? "Referral expired" : status==="reversed" ? "Reward reversed" : "No longer eligible";
      return {...r,status,reason,referredName:first && /^[\p{L}\p{M}'-]{1,32}$/u.test(first) ? first : "Invited customer"};
    });
  }

  async getReferralByReferredId(referredId: string): Promise<any | null> {
    const referral = await db.query.referrals.findFirst({
      where: (r, { eq }) => eq(r.referredId, referredId),
    });
    return referral || null;
  }

  async getUserByReferralCode(referralCode: string): Promise<any | null> {
    const user = await db.query.users.findFirst({
      where: (u, { eq }) => eq(u.referralCode, referralCode.trim().toUpperCase()),
    });
    return user || null;
  }

  async updateReferral(referralId: string, data: Partial<any>): Promise<any | undefined> {
    const [updated] = await db.update(referrals)
      .set(data)
      .where(eq(referrals.id, referralId))
      .returning();
    return updated;
  }

  // 🕐 Expire old pending referrals (daily cleanup job)
  async expireOldPendingReferrals(): Promise<number> {
    try {
      const settings = await this.getActiveReferralReward();
      const expiryDays = settings?.expiryDays;
      if(expiryDays==null) return 0;

      return await db.transaction(async tx => {
        await this.lockReferralAccounting(tx);
        const updated = await tx.update(referrals).set({ status: "expired" })
          .where(and(eq(referrals.status, "pending"),
            sql`COALESCE(${referrals.expiresAt}, ${referrals.createdAt} + ${expiryDays} * interval '1 day') < ${new Date().toISOString()}::timestamp`))
          .returning({ id: referrals.id });
        return updated.length;
      });
    } catch (error: any) {
      console.error(`❌ [REFERRAL EXPIRY] Error expiring old referrals:`, error.message);
      return 0;
    }
  }

  async getUserWalletBalance(userId: string): Promise<number> {
    const user = await this.getUser(userId);
    return user?.walletBalance || 0;
  }

  async validateBonusEligibility(userId: string, orderTotal: number, connection: ReferralTransaction | typeof db = db): Promise<{
    eligible: boolean;
    bonus: number;
    minOrderAmount: number;
    reason?: string;
  }> {
    const unavailable = (reason: string) => ({ eligible: false, bonus: 0, minOrderAmount: 0, reason });
    const matches = await connection.select().from(referrals).where(eq(referrals.referredId, userId));
    if (matches.length !== 1) return unavailable("No eligible referral was found.");
    const [referral] = matches;
    if (referral.fraudFlag || !["pending", "completed", "approved"].includes(referral.status)) {
      return unavailable("This referral is no longer eligible.");
    }
    const settings = await this.getActiveReferralReward();
    if (!settings?.isActive) return unavailable("Referral system is disabled.");
    const expiry = referral.expiresAt ?? new Date(referral.createdAt.getTime() + (settings.expiryDays ?? 30) * 86400000);
    if (Date.now() > expiry.getTime()) return unavailable("This referral has expired.");

    const { rows } = await connection.execute(sql`
      SELECT 1 FROM orders o
      WHERE o.user_id = ${userId} AND o.billing_snapshot->>'owner' = ${userId}
        AND o.created_at >= ${referral.createdAt.toISOString()}::timestamp
        AND o.status = 'delivered' AND o.payment_status IN ('paid', 'confirmed')
        AND o.subtotal >= ${settings.minOrderAmount}
      LIMIT 1`);
    if (!rows.length) return unavailable("You must receive a qualifying delivered order with confirmed payment before claiming the bonus.");

    const prior = await connection.execute(sql`
      SELECT 1 FROM wallet_transactions w
      WHERE w.user_id = ${userId} AND (
        (w.type = 'referral_bonus' AND w.reference_type = 'referral' AND w.reference_id = ${referral.id})
        OR w.type = 'referral_bonus_claimed'
      ) LIMIT 1`);
    if (prior.rows.length) return unavailable("Your referral bonus was already issued or used.");

    const bonus = Math.min(referral.referredBonus, settings.referredBonus, settings.maxBonusUsagePerOrder ?? 0);
    const minOrderAmount = settings.minOrderAmount;
    if (!Number.isFinite(orderTotal) || orderTotal < minOrderAmount || bonus <= 0) {
      return { eligible: false, bonus: 0, minOrderAmount, reason: "The order does not qualify for the referral bonus." };
    }
    return { eligible: true, bonus, minOrderAmount };
  }

  async getSettledReferralBonus(userId: string, orderId: string) {
    const order = await db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.userId, userId)) });
    if (order && this.isAuthenticatedReferralOrder(order, userId) &&
        !["cancelled", "rejected", "expired"].includes(order.status) &&
        await this.hasVerifiedReferralPayment(db, order)) {
      const entry = await db.query.walletTransactions.findFirst({
        where: and(eq(walletTransactions.userId, userId), eq(walletTransactions.referenceId, orderId),
          eq(walletTransactions.referenceType, "order"), eq(walletTransactions.type, "referral_bonus_claimed")),
      });
      if (entry) return { bonusClaimed: true, amount: entry.amount, message: "Referral bonus applied." };
    }
    return { bonusClaimed: false, amount: 0, message: "No verified referral bonus is available for this order." };
  }

  // Only the verified payment service may redeem the checkout discount, within settlement.
  async claimReferralBonusAtCheckout(userId: string, order: Order, amount: number, tx: ReferralTransaction) {
    if (!tx || !this.isAuthenticatedReferralOrder(order, userId) ||
        ["cancelled", "rejected", "expired"].includes(order.status) || amount <= 0) {
      throw new Error("Invalid checkout bonus order.");
    }
    await this.lockReferralAccounting(tx);
    await tx.select().from(users).where(eq(users.id, userId)).for("update");
    const eligibility = await this.validateBonusEligibility(userId, Number(order.subtotal), tx);
    if (!eligibility.eligible || eligibility.bonus < amount) {
      throw new Error("Reviewed referral bonus is no longer available.");
    }
    await this.createWalletTransaction({
      userId, amount, type: "referral_bonus_claimed",
      description: "Referral bonus applied at verified checkout",
      referenceId: order.id, referenceType: "order",
    }, tx);
  }

  async updateWalletBalance(userId: string, amount: number): Promise<void> {
    await db.update(users)
      .set({ walletBalance: sql`${users.walletBalance} + ${amount}` })
      .where(eq(users.id, userId));
  }

  /**
   * Calculate delivery fee based on location availability and order amount
   * 
   * Logic:
   * 1. If user has location → Calculate fee based on distance
   * 2. If location not available → Use default delivery fee from chef settings
   * 3. Apply free delivery threshold if order amount qualifies
   * 
   * @param hasLocation - Whether geolocation is available
   * @param distance - Distance in km (null if no location)
   * @param orderAmount - Total order amount before delivery
   * @param chef - Chef object with delivery fee settings
   * @returns Delivery fee and free delivery flag
   */
  async calculateDeliveryFee(
    hasLocation: boolean,
    distance: number | null,
    orderAmount: number,
    chef: Chef
  ): Promise<{ deliveryFee: number; isFreeDelivery: boolean }> {
    if (ordinaryDeliveryPricingVersion() === 2) {
      throw new Error("An address and configured delivery rate are required. Use the authoritative delivery estimate or checkout quote.");
    }
    // Get chef's delivery settings (with defaults)
    const defaultFee = (chef as any).defaultDeliveryFee || 20; // Default ₹20
    const feePerKm = (chef as any).deliveryFeePerKm || 5; // Default ₹5 per km
    const freeDeliveryThreshold = (chef as any).freeDeliveryThreshold || 200; // Default ₹200

    let deliveryFee = defaultFee;
    let isFreeDelivery = false;

    // Calculate fee based on location availability
    if (hasLocation && distance !== null && distance > 0) {
      // Distance-based fee calculation
      deliveryFee = Math.ceil(distance * feePerKm);
    } else {
      // No location - use default fee
      deliveryFee = defaultFee;
    }

    // Check if order qualifies for free delivery
    if (orderAmount >= freeDeliveryThreshold) {
      isFreeDelivery = true;
      deliveryFee = 0;
    }

    console.log(`💰 [DELIVERY FEE] Calculated for order ₹${orderAmount}:`, {
      hasLocation,
      distance: distance ? `${distance.toFixed(1)} km` : 'N/A',
      defaultFee,
      feePerKm,
      calculatedFee: isFreeDelivery ? 0 : deliveryFee,
      freeDeliveryThreshold,
      isFreeDelivery,
    });

    return {
      deliveryFee,
      isFreeDelivery,
    };
  }

  /**
   * Calculate delivery partner payout based on distance and configured slabs
   *
   * Distance-slab based earning structure (customizable by admin via database):
   * Default slabs:
   * - 0 to 1 km: ₹10
   * - 1 to 2 km: ₹15
   * - 2 to 3 km: ₹20
   * - 3 to 4 km: ₹25
   * - 4+ km: ₹30
   *
   * @param distance - Distance in km (null or 0 defaults to ₹10)
   * @param pincode - Optional: customer pincode for regional rate matching
   * @returns Payout amount in ₹
   */
  async calculateDeliveryPartnerPayout(
    distance: number | null | undefined,
    pincode?: string
  ): Promise<number> {
    // Handle null/zero distance with default
    if (!distance || distance <= 0) {
      return 10;  // Default payout when no distance
    }

    try {
      // Use distance directly — caller already provides correctly-adjusted distance
      console.log(`[PARTNER-PAYOUT] Input distance: ${distance}km, Pincode: ${pincode || 'N/A'}`);
      
      const matchingSlab = await this.getDeliveryPartnerPayoutByPincodeAndDistance(
        pincode || null,
        distance
      );

      console.log(`[PARTNER-PAYOUT] Distance used for slab matching: ${distance}km`);
      console.log(`[PARTNER-PAYOUT] Matched slab: ${matchingSlab ? `${matchingSlab.minDistance}-${matchingSlab.maxDistance}km, Payout: ₹${matchingSlab.payoutAmount}` : 'NONE'}`);

      if (matchingSlab) {
        console.log(`[PARTNER-PAYOUT] RESULT: Distance: ${distance}km, Pincode: ${pincode || 'N/A'}, Payout: ₹${matchingSlab.payoutAmount}`);
        return matchingSlab.payoutAmount;
      }

      // Fallback if no matching slab found
      console.warn(`[PARTNER-PAYOUT] No matching slab found for distance ${distance}km, using default ₹10`);
      return 10;
    } catch (error) {
      console.error("[PARTNER-PAYOUT] Error fetching slab config:", error);
      // Fallback to safe default on database error
      return 10;
    }
  }

  // 🆕 Platform Fee Config Methods
  async getPlatformFeeConfig(): Promise<any> {
    try {
      const setting = await db.query.adminSettings.findFirst({
        where: eq(adminSettings.key, "platformFeeConfig"),
      });

      if (!setting) {
        // Default config if not set
        return {
          enabled: false,
          below100: 0,
          below200: 0,
          above200: 0,
        };
      }

      return JSON.parse(setting.value);
    } catch (error) {
      console.error("[PLATFORM-FEE] Error fetching config:", error);
      // Return safe default on error
      return {
        enabled: false,
        below100: 0,
        below200: 0,
        above200: 0,
      };
    }
  }

  async savePlatformFeeConfig(config: any): Promise<void> {
    try {
      const existing = await db.query.adminSettings.findFirst({
        where: eq(adminSettings.key, "platformFeeConfig"),
      });

      if (existing) {
        // Update existing
        await db.update(adminSettings)
          .set({
            value: JSON.stringify(config),
            updatedAt: new Date(),
          })
          .where(eq(adminSettings.key, "platformFeeConfig"));
        console.log("[PLATFORM-FEE] Config updated:", config);
      } else {
        // Create new
        await db.insert(adminSettings).values({
          key: "platformFeeConfig",
          value: JSON.stringify(config),
          description: "Platform fee configuration for orders - Platform Fee by order amount tier",
        });
        console.log("[PLATFORM-FEE] Config created:", config);
      }
    } catch (error) {
      console.error("[PLATFORM-FEE] Error saving config:", error);
      throw error;
    }
  }

  async createWalletTransaction(transaction: {
    userId: string;
    amount: number;
    type: "credit" | "debit" | "referral_bonus" | "referral_bonus_claimed" | "order_discount" | "referral_reversal";
    description: string;
    referenceId?: string;
    referenceType?: string;
  }, txClient?: any): Promise<void> {
    // Validate amount is positive
    if (transaction.amount <= 0) {
      throw new Error("Transaction amount must be positive");
    }

    console.log(`\n💳 [STORAGE] createWalletTransaction called:`);
    console.log(`💳 [STORAGE]   Type: ${transaction.type}`);
    console.log(`💳 [STORAGE]   Amount: ₹${transaction.amount}`);
    console.log(`💳 [STORAGE]   Amount type: ${typeof transaction.amount}`);
    console.log(`💳 [STORAGE]   User ID: ${transaction.userId}`);

    // Use provided transaction client or default db
    if(!txClient)return db.transaction(tx=>this.createWalletTransaction(transaction,tx));
    const dbClient = txClient;

    // Fetch user using the same transaction client to ensure atomic reads
    const [user] = await dbClient.select().from(users).where(eq(users.id,transaction.userId)).for('update');

    if (!user) throw new Error("User not found");

    const balanceBefore = user.walletBalance;
    console.log(`💳 [STORAGE]   Read from DB - walletBalance: ${balanceBefore} (type: ${typeof balanceBefore})`);

    const amountChange = (transaction.type === "debit" || transaction.type === "referral_reversal") ? -transaction.amount : transaction.amount;
    console.log(`💳 [STORAGE]   AmountChange: ${amountChange}`);

    const balanceAfter = (Math.round(balanceBefore*100)+Math.round(amountChange*100))/100;
    console.log(`💳 [STORAGE]   Calculation: ${balanceBefore} + ${amountChange} = ${balanceAfter}`);

    if (balanceAfter < 0) {
      throw new Error("Insufficient wallet balance");
    }

    // Execute both operations atomically with the same client
    await dbClient.insert(walletTransactions).values({
      userId: transaction.userId,
      amount: transaction.amount,
      type: transaction.type,
      description: transaction.description,
      referenceId: transaction.referenceId || null,
      referenceType: transaction.referenceType || null,
      balanceBefore,
      balanceAfter,
    });
    console.log(`💳 [STORAGE]   Inserted into walletTransactions table`);

    // Update user's wallet balance using the same transaction client
    await dbClient.update(users)
      .set({ walletBalance: balanceAfter })
      .where(eq(users.id, transaction.userId));
    console.log(`💳 [STORAGE]   Updated users table - walletBalance set to: ${balanceAfter}`);
    console.log(`💳 [STORAGE] createWalletTransaction completed\n`);
  }

  async getWalletTransactions(userId: string, limit: number = 50): Promise<any[]> {
    return db.query.walletTransactions.findMany({
      where: (t, { eq }) => eq(t.userId, userId),
      orderBy: (t, { desc }) => [desc(t.createdAt)],
      limit,
    });
  }

  /**
   * ⚠️ ATOMIC PAYMENT CONFIRMATION + WALLET DEDUCTION (PHASE 2 - SAFE FIX)
   * 
   * CRITICAL: Order status ONLY updated AFTER wallet succeeds
   * - Prevents order showing "paid" without wallet deduction
   * - Fails entire transaction if wallet deduction required but fails
   * - Idempotent: Multiple calls safe
   * 
   * Fixes:
   * 1. ✅ Idempotency check at START (early return if already paid)
   * 2. ✅ Wallet balance validated BEFORE order status update
   * 3. ✅ Required wallet deduction MUST succeed (throws error if insufficient)
   * 4. ✅ Order marked "paid" ONLY after wallet succeeds
   * 5. ✅ Entire transaction atomic - all-or-nothing
   */
  async confirmPaymentAndDeductWallet(
    orderId: string,
    walletAmountUsed?: number,
    userId?: string,
    transaction?: Parameters<Parameters<typeof db.transaction>[0]>[0],
    verifiedAdminId?: string
  ): Promise<{
    order: Order;
    walletDeducted: boolean;
    newWalletBalance?: number;
    error?: string;
  }> {
    const settle = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
      console.log(`\n🔒 [ATOMIC-PHASE2] Starting atomic payment + wallet transaction for order ${orderId}...`);

      // ============================================================================
      // STEP 0: IDEMPOTENCY CHECK (EARLY RETURN IF ALREADY PAID)
      // ============================================================================
      console.log(`🔒 [ATOMIC] Step 0: Idempotency check - fetch current order status (WITH ROW LOCK)`);
      const [existingOrder] = await tx.select().from(orders).where(eq(orders.id,orderId)).for('update');

      if (!existingOrder) {
        throw new Error(`Order ${orderId} not found`);
      }

      if (verifiedAdminId && !["rejected","cancelled","expired"].includes(existingOrder.status)) {
        await tx.execute(sql`INSERT INTO payment_verification_log
          (id,order_id,check_attempt_number,expected_amount,actual_amount,amount_match,verification_status,actual_reference)
          VALUES (${"admin:"+orderId},${orderId},1,${existingOrder.total},${existingOrder.total},true,'admin_verified',${verifiedAdminId})
          ON CONFLICT (id) DO NOTHING`);
      }
      // ✅ If already paid, this is a duplicate confirmation → return early
      if (["paid","confirmed"].includes(existingOrder.paymentStatus)) {
        console.log(`✅ [ATOMIC] Idempotency: Order already paid - returning early (no duplicate deduction)`);
        return {
          order: existingOrder,
          walletDeducted: false,
          newWalletBalance: undefined,
        };
      }

      if (!existingOrder.userId) {
        // ✅ FIX: If order has no userId but we have userId parameter, order was just updated
        // Use the provided userId (from payment-confirmed endpoint after user account creation)
        if (!userId) {
          throw new Error(`Order ${orderId} has no userId and no userId provided`);
        }
        console.log(`✅ [ATOMIC] Order has no userId in DB, but userId provided: ${userId} (order just updated)`);
      }

      // Use provided values or from order - guaranteed to be non-null due to checks above
      const actualUserId: string = (userId || existingOrder.userId)!;
      if (!actualUserId) {
        throw new Error(`Unable to determine userId for order ${orderId}`);
      }
      let actualWalletAmount = walletAmountUsed || existingOrder.walletAmountUsed || 0;

      // ✅ FIX 5: ENFORCE WALLET LIMIT (BACKEND)
      // Ensure wallet usage doesn't exceed configured max per order
      // A reviewed bill fixes the wallet deduction. Do not cap it using a different policy at payment.
      if(existingOrder.billingSnapshot) actualWalletAmount=existingOrder.walletAmountUsed;
      else {
        const limits=await tx.query.walletSettings.findFirst();
        actualWalletAmount=Math.min(actualWalletAmount,limits?.maxUsagePerOrder||0);
      }

      const bonusCredit=Number((existingOrder.billingSnapshot as any)?.bill?.bonusCreditPaise||0)/100;
      if(bonusCredit>0){
        if (!transaction) throw new Error("Referral bonus requires verified settlement.");
        await this.claimReferralBonusAtCheckout(actualUserId, existingOrder, bonusCredit, tx);
        actualWalletAmount+=bonusCredit;
      }
      let newWalletBalance = undefined;
      let walletDeducted = false;

      // ============================================================================
      // STEP 1: VALIDATE WALLET BALANCE BEFORE UPDATING ORDER (CRITICAL ORDER!)
      // ============================================================================
      if (actualWalletAmount > 0) {
        console.log(`🔒 [ATOMIC] Step 1: Checking wallet balance for user ${actualUserId}...`);

        const [user] = await tx.select().from(users).where(eq(users.id,actualUserId)).for('update');

        if (!user) {
          throw new Error(`User ${actualUserId} not found`);
        }

        const currentBalance = user.walletBalance || 0;
        console.log(`🔒 [ATOMIC]   Current balance: ₹${currentBalance}, Need to deduct: ₹${actualWalletAmount}`);

        // ⚠️ CRITICAL: If wallet insufficient, FAIL ENTIRE OPERATION (throw error)
        // This prevents order from being marked "paid" without wallet deduction
        if (currentBalance < actualWalletAmount) {
          throw new Error(
            `Insufficient wallet balance: ₹${currentBalance} < ₹${actualWalletAmount} required. Transaction failed.`
          );
        }

        console.log(`🔒 [ATOMIC] Step 2: Attempting wallet transaction insert with unique constraint check...`);

        // Step 2: Try to insert wallet transaction (unique constraint will prevent duplicates)
        const balanceAfter = (paise(currentBalance)-paise(actualWalletAmount))/100;

        try {
          await tx.insert(walletTransactions).values({
            userId: actualUserId,
            amount: actualWalletAmount,
            type: "debit",
            description: `Wallet payment for order #${orderId}`,
            referenceId: orderId,
            referenceType: "order",
            balanceBefore: currentBalance,
            balanceAfter: balanceAfter,
          });
          console.log(`🔒 [ATOMIC]   ✅ Wallet transaction inserted`);

          // Step 3: Update wallet balance (same transaction)
          console.log(`🔒 [ATOMIC] Step 3: Update user wallet balance to ₹${balanceAfter}`);
          await tx
            .update(users)
            .set({ walletBalance: balanceAfter })
            .where(eq(users.id, actualUserId));

          newWalletBalance = balanceAfter;
          walletDeducted = true;
          console.log(`🔒 [ATOMIC]   ✅ Wallet balance updated`);
        } catch (insertError: any) {
          // If unique constraint violated, it means this order was already deducted
          // This shouldn't happen with idempotency check, but handle gracefully
          if (insertError.code === "23505" || insertError.message.includes("duplicate")) {
            console.log(`⏭️ [ATOMIC] Duplicate wallet transaction detected - already deducted for order ${orderId}`);
            // Fetch current balance to return
            const refreshedUser = await tx.query.users.findFirst({
              where: eq(users.id, actualUserId),
            });
            newWalletBalance = refreshedUser?.walletBalance;
            walletDeducted = false;
          } else {
            throw insertError;
          }
        }
      }

      // ============================================================================
      // STEP FINAL: UPDATE ORDER STATUS TO "PAID" (ONLY AFTER WALLET SUCCEEDS!)
      // ============================================================================
      // 🔴 CRITICAL: This MUST happen AFTER wallet deduction succeeds
      // If wallet fails above, we never reach this point (transaction rolls back)
      console.log(`🔒 [ATOMIC] Step FINAL: Update order payment status to 'paid' (after wallet succeeded)`);
      const [updatedOrder] = await tx
        .update(orders)
        .set({ paymentStatus: "paid" })
        .where(eq(orders.id, orderId))
        .returning();

      if (!updatedOrder) {
        throw new Error(`Failed to update order ${orderId} status`);
      }

      console.log(`✅ [ATOMIC] Transaction committed successfully - Order paid + Wallet deducted`);
      return {
        order: updatedOrder,
        walletDeducted,
        newWalletBalance,
      };
    };
    return transaction ? settle(transaction) : db.transaction(settle, { isolationLevel: "serializable" });
  }

  async getReferralStats(userId: string) {
    const [user, settings, history, ledger] = await Promise.all([
      this.getUser(userId), this.getActiveReferralReward(),
      db.query.referrals.findMany({ where: eq(referrals.referrerId, userId) }),
      db.query.walletTransactions.findMany({ where: and(eq(walletTransactions.userId, userId),
        eq(walletTransactions.referenceType, "referral")) }),
    ]);
    const startOfMonth = new Date(Date.now()+19800000);
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0,0,0,0);
    startOfMonth.setTime(startOfMonth.getTime()-19800000);
    const ids = new Set(history.map(referral => referral.id));
    const sum = (since?: Date) => ledger.reduce((total, entry) => {
      if (!entry.referenceId || !ids.has(entry.referenceId) || (since && entry.createdAt < since)) return total;
      const amount = Math.round(entry.amount * 100);
      return total + (entry.type === "referral_bonus" ? amount : entry.type === "referral_reversal" ? -amount : 0);
    }, 0) / 100;
    const totalEarnings = sum();
    return {
      totalReferrals: history.length,
      pendingReferrals: history.filter(referral => referral.status === "pending").length,
      completedReferrals: history.filter(referral => ["completed", "approved"].includes(referral.status) && !referral.referrerReversedAt).length,
      expiredReferrals: history.filter(referral => referral.status === "expired").length,
      totalEarnings, totalEarned: totalEarnings, monthlyEarned: sum(startOfMonth),
      monthlyLimit: settings?.maxEarningsPerMonth ?? 0, referralCode: user?.referralCode ?? "",
    };
  }

  async getUserReferralCode(userId: string): Promise<string | null> {
    const user = await this.getUser(userId);
    return user?.referralCode || null;
  }

  async markReferralComplete(referralId: string): Promise<void> {
    await db.update(referrals)
      .set({ status: "completed", completedAt: new Date() })
      .where(eq(referrals.id, referralId));
  }

  async checkReferralEligibility(userId: string, signupVerified: boolean, connection: ReferralTransaction | typeof db = db) {
    if (!signupVerified) return { eligible:false, verificationRequired:true, reason:"Verify your mobile number first." };
    const existing = await connection.query.referrals.findFirst({where:eq(referrals.referredId,userId)});
    if (existing && (existing.status !== "pending" || existing.fraudFlag || existing.referredOrderCompleted ||
        !existing.expiresAt || existing.expiresAt.getTime() < Date.now()))
      return { eligible:false, reason:"Your referral is already used or expired." };
    const buyer = await connection.query.users.findFirst({ where: eq(users.id, userId) });
    if (!buyer) return { eligible: false, reason: "Customer account not found." };
    const phone = buyer.phone.replace(/[\s()-]/g, "").replace(/^(?:\+91|91)(?=\d{10}$)/, "");
    const guestPhone = sql`regexp_replace(${orders.phone}, '[[:space:]()-]', '', 'g')`;
    const prior = await connection.query.orders.findFirst({
      where: and(or(eq(orders.userId,userId),and(isNull(orders.userId),
        sql`${guestPhone} IN (${phone}, ${"+91"+phone}, ${"91"+phone})`,
        or(eq(orders.status,"delivered"),inArray(orders.paymentStatus,["paid","confirmed"])))),
        sql`${orders.status} NOT IN ('cancelled','expired','rejected','failed')
          AND COALESCE(${orders.paymentStatus}::text,'pending') NOT IN ('failed','abandoned')
          AND NOT (COALESCE(${orders.paymentStatus}::text,'pending')='pending' AND EXISTS (
            SELECT 1 FROM coupon_usages u WHERE u.order_id=${orders.id} AND u.state='released'))`),
    });
    return prior ? { eligible:false,reason:"An existing order must be resolved before using a referral." }
      : { eligible:true, pendingCode:existing?.referralCode };
  }


  // Promotional Banners
  async getAllPromotionalBanners(): Promise<PromotionalBanner[]> {
    return db.query.promotionalBanners.findMany({ orderBy: [desc(promotionalBanners.displayOrder)] });
  }

  async getActivePromotionalBanners(): Promise<PromotionalBanner[]> {
    return db.query.promotionalBanners.findMany({
      where: eq(promotionalBanners.isActive, true),
      orderBy: [asc(promotionalBanners.displayOrder)], // Ensure they display in order
    });
  }

  async createPromotionalBanner(data: InsertPromotionalBanner): Promise<PromotionalBanner> {
    const id = randomUUID();
    const banner: PromotionalBanner = {
      id,
      title: data.title,
      subtitle: data.subtitle,
      buttonText: data.buttonText,
      gradientFrom: data.gradientFrom ?? "orange-600",
      gradientVia: data.gradientVia ?? "amber-600",
      gradientTo: data.gradientTo ?? "yellow-600",
      emoji1: data.emoji1 ?? "🍽️",
      emoji2: data.emoji2 ?? "🥘",
      emoji3: data.emoji3 ?? "🍛",
      actionType: data.actionType ?? "subscription",
      actionValue: data.actionValue ?? null,
      isActive: data.isActive ?? true,
      displayOrder: data.displayOrder ?? 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const [createdBanner] = await db.insert(promotionalBanners).values(banner).returning();
    return createdBanner;
  }

  async updatePromotionalBanner(id: string, data: Partial<InsertPromotionalBanner>): Promise<PromotionalBanner | null> {
    const [updated] = await db.update(promotionalBanners)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(promotionalBanners.id, id))
      .returning();
    return updated || null;
  }

  async deletePromotionalBanner(id: string): Promise<boolean> {
    const result = await db.delete(promotionalBanners)
      .where(eq(promotionalBanners.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  // Delivery Time Slots
  async getAllDeliveryTimeSlots(): Promise<DeliveryTimeSlot[]> {
    return db.query.deliveryTimeSlots.findMany({
      orderBy: (slot, { asc }) => [asc(slot.startTime)]
    });
  }

  async getActiveDeliveryTimeSlots(): Promise<DeliveryTimeSlot[]> {
    return db.query.deliveryTimeSlots.findMany({
      where: (slot, { eq }) => eq(slot.isActive, true),
      orderBy: (slot, { asc }) => [asc(slot.startTime)]
    });
  }

  async getDeliveryTimeSlot(id: string): Promise<DeliveryTimeSlot | undefined> {
    return db.query.deliveryTimeSlots.findFirst({ where: (slot, { eq }) => eq(slot.id, id) });
  }

  async getDeliveryTimeSlotById(id: string): Promise<DeliveryTimeSlot | undefined> {
    return db.query.deliveryTimeSlots.findFirst({ where: (slot, { eq }) => eq(slot.id, id) });
  }

  async createDeliveryTimeSlot(data: InsertDeliveryTimeSlot): Promise<DeliveryTimeSlot> {
    const id = randomUUID();
    const slot: DeliveryTimeSlot = {
      id,
      ...data,
      cutoffHoursBefore: data.cutoffHoursBefore ?? null,
      currentOrders: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const [created] = await db.insert(deliveryTimeSlots).values(slot).returning();
    return created;
  }

  async updateDeliveryTimeSlot(id: string, data: Partial<InsertDeliveryTimeSlot>): Promise<DeliveryTimeSlot | undefined> {
    const [updated] = await db.update(deliveryTimeSlots)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(deliveryTimeSlots.id, id))
      .returning();
    return updated || undefined;
  }

  async deleteDeliveryTimeSlot(id: string): Promise<boolean> {
    const result = await db.delete(deliveryTimeSlots).where(eq(deliveryTimeSlots.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  private mapOrder(order: any): Order {
    return {
      ...order,
      items: typeof order.items === 'string' ? JSON.parse(order.items) : order.items,
      createdAt: new Date(order.createdAt),
      updatedAt: order.updatedAt ? new Date(order.updatedAt) : null,
      deliveredAt: order.deliveredAt ? new Date(order.deliveredAt) : null,
      pickedUpAt: order.pickedUpAt ? new Date(order.pickedUpAt) : null,
      approvedAt: order.approvedAt ? new Date(order.approvedAt) : null,
      assignedAt: order.assignedAt ? new Date(order.assignedAt) : null,
    };
  }

  // Roti Settings Management
  async getRotiSettings(): Promise<RotiSettings | undefined> {
    const settings = await db.query.rotiSettings.findFirst({
      where: (rs, { eq }) => eq(rs.isActive, true),
      orderBy: (rs, { desc }) => [desc(rs.createdAt)],
    });
    return settings || undefined;
  }

  async updateRotiSettings(data: Partial<InsertRotiSettings>): Promise<RotiSettings> {
    // Get existing settings or create new
    const existing = await this.getRotiSettings();

    if (existing) {
      const [updated] = await db.update(rotiSettings)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(rotiSettings.id, existing.id))
        .returning();
      return updated;
    } else {
      const [created] = await db.insert(rotiSettings)
        .values({ ...data, isActive: true } as any)
        .returning();
      return created;
    }
  }

  // SMS Settings
  async getSMSSettings(): Promise<any | undefined> {
    try {
      // Store in localStorage-like object in memory (or could use admin_settings table if exists)
      const settings = process.env.SMS_SETTINGS ? JSON.parse(process.env.SMS_SETTINGS) : null;
      return settings;
    } catch (error) {
      console.error("Error getting SMS settings:", error);
      return { enableSMS: false };
    }
  }

  async updateSMSSettings(settings: any): Promise<any> {
    try {
      // In production, this should be stored in database
      // For now, storing in memory
      const smsSettings = {
        enableSMS: settings.enableSMS || false,
        smsGateway: settings.smsGateway || "twilio",
        fromNumber: settings.fromNumber || "",
        apiKey: settings.apiKey || "",
        updatedAt: new Date()
      };

      console.log(`✅ SMS Settings updated: ${smsSettings.enableSMS ? "ENABLED" : "DISABLED"}`);
      return smsSettings;
    } catch (error) {
      console.error("Error updating SMS settings:", error);
      throw error;
    }
  }

  // Referral Rewards Settings
  async getAllReferralRewards(): Promise<ReferralReward[]> {
    return db.query.referralRewards.findMany({
      orderBy: (rr, { desc }) => [desc(rr.createdAt)]
    });
  }

  async getActiveReferralReward(connection:Pick<typeof db,"query">=db): Promise<ReferralReward | undefined> {
    const settings = await connection.query.referralRewards.findFirst({
      where: (rr, { eq }) => eq(rr.isActive, true),
      orderBy: (rr, { desc }) => [desc(rr.createdAt)]
    });

    return settings;
  }

  async createReferralReward(data: Omit<ReferralReward, "id" | "createdAt" | "updatedAt">): Promise<ReferralReward> {
    const id = randomUUID();
    const reward: ReferralReward = {
      id,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const [created] = await db.insert(referralRewards).values(reward).returning();
    return created;
  }

  async updateReferralReward(id: string, data: Partial<ReferralReward>): Promise<ReferralReward | undefined> {
    const [updated] = await db.update(referralRewards)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(referralRewards.id, id))
      .returning();
    return updated || undefined;
  }

  async deleteReferralReward(id: string): Promise<boolean> {
    const result = await db.delete(referralRewards).where(eq(referralRewards.id, id));
    return (result.rowCount ?? 0) > 0;
  }

  // Get all coupons (for admin)
  async getAllCoupons(): Promise<Coupon[]> {
    return db.query.coupons.findMany({
      orderBy: (c, { desc }) => [desc(c.createdAt)]
    });
  }

  // Create coupon
  async createCoupon(data: any): Promise<Coupon> {
    const id = randomUUID();
    const coupon = {
      id,
      ...data,
      usedCount: 0,
      createdAt: new Date(),
    };
    const [created] = await db.insert(coupons).values(coupon).returning();
    return created;
  }

  // Delete coupon
  async deleteCoupon(id: string): Promise<boolean> {
    return db.transaction(async tx=>{
      const [coupon]=await tx.select({id:coupons.id}).from(coupons).where(eq(coupons.id,id)).for('update');
      if(!coupon)return false;
      const usage=await tx.query.couponUsages.findFirst({where:eq(couponUsages.couponId,id)});
      if(usage)throw new Error("This coupon has history. Disable it instead.");
      await tx.delete(coupons).where(eq(coupons.id,id));
      return true;
    });
  }

  // Update coupon
  async updateCoupon(id: string, data: Partial<Coupon>): Promise<Coupon | undefined> {
    const [updated] = await db.update(coupons)
      .set({ ...data })
      .where(eq(coupons.id, id))
      .returning();
    return updated || undefined;
  }

  // Get coupon statistics
  async getCouponStats(): Promise<any[]> {
    const allCoupons = await db.query.coupons.findMany();

    const stats = [];
    for (const coupon of allCoupons) {
      // Get all usages for this coupon
      const usages = await db.query.couponUsages.findMany({
        where: (cu, { eq }) => and(eq(cu.couponId,coupon.id),inArray(cu.state,["legacy","consumed"])),
      });

      // Count unique users
      const uniqueUsers = new Set(usages.map((u: any) => u.userId)).size;

      // Get last used date
      let lastUsed = null;
      if (usages.length > 0) {
        const sorted = [...usages].sort((a: any, b: any) =>
          new Date(b.usedAt).getTime() - new Date(a.usedAt).getTime()
        );
        lastUsed = sorted[0].usedAt;
      }

      stats.push({
        id: coupon.id,
        code: coupon.code,
        totalUsed: usages.length,
        uniqueUsers,
        totalDiscount: 0, // Would need order data to calculate accurately
        avgDiscount: 0, // Would need order data to calculate accurately
        lastUsed,
      });
    }

    return stats;
  }

  // ================= NEW REFERRAL MANAGEMENT METHODS =================

  // Get all referrals
  async getAllReferrals(): Promise<any[]> {
    return db.query.referrals.findMany({
      orderBy: (r, { desc }) => [desc(r.createdAt)]
    });
  }

  // Get referral by ID
  async getReferralById(id: string): Promise<any | undefined> {
    return db.query.referrals.findFirst({
      where: (r, { eq: equals }) => equals(r.id, id)
    });
  }

  // Update referral status
  async updateReferralStatus(id: string, status: string, referrerBonus: number, referredBonus: number): Promise<void> {
    await db.update(referrals)
      .set({
        status,
        referrerBonus,
        referredBonus,
        referredOrderCompleted: status === "completed",
        completedAt: status === "completed" ? new Date() : null,
      })
      .where(eq(referrals.id, id));
  }

  // ================= ADMIN REFERRAL REVIEW METHODS =================

  // Get all referrals enriched with referrer/referred user data and first order info
  async getAdminReferrals(): Promise<any[]> {
    const allReferrals = await db.query.referrals.findMany({
      orderBy: (r, { desc }) => [desc(r.createdAt)],
    });

    // Enrich each referral with user data and first order info
    const enriched = await Promise.all(
      allReferrals.map(async (referral) => {
        const [referrer, referred] = await Promise.all([
          this.getUser(referral.referrerId),
          this.getUser(referral.referredId),
        ]);

        // Get referred user's first completed order
        let firstOrder: any = null;
        if (referral.referredId) {
          const referredOrders = await db.query.orders.findMany({
            where: (o, { eq: eqOp }) => eqOp(o.userId, referral.referredId),
            orderBy: (o, { asc }) => [asc(o.createdAt)],
          });
          firstOrder = referredOrders.find(
            (o) => o.status === "delivered" || o.status === "completed"
          ) || referredOrders[0] || null;
        }

        return {
          id: referral.id,
          referrerId: referral.referrerId,
          referredId: referral.referredId,
          referralCode: referral.referralCode,
          status: referral.status,
          referrerBonus: referral.referrerBonus,
          referredBonus: referral.referredBonus,
          referredOrderCompleted: referral.referredOrderCompleted,
          adminNote: referral.adminNote,
          fraudFlag: referral.fraudFlag,
          createdAt: referral.createdAt,
          completedAt: referral.completedAt,
          // Referrer info
          referrerName: referrer?.name || null,
          referrerPhone: referrer?.phone || null,
          // Referred user info
          referredName: referred?.name || null,
          referredPhone: referred?.phone || null,
          referredAddress: referred?.address || firstOrder?.address || null,
          referredLatitude: referred?.latitude || null,
          referredLongitude: referred?.longitude || null,
          // First order info
          firstOrderId: firstOrder?.id || null,
          firstOrderPaymentStatus: firstOrder?.paymentStatus || null,
        };
      })
    );

    return enriched;
  }

  // Get aggregate admin referral stats
  async getAdminReferralStats(): Promise<{
    totalReferrals: number;
    pendingReferrals: number;
    approvedReferrals: number;
    cancelledReferrals: number;
    completedReferrals: number;
    totalBonusPaid: number;
  }> {
    const allReferrals = await db.query.referrals.findMany();

    const totalReferrals = allReferrals.length;
    const pendingReferrals = allReferrals.filter((r) => r.status === "pending").length;
    const approvedReferrals = allReferrals.filter((r) => r.status === "approved").length;
    const cancelledReferrals = allReferrals.filter((r) => r.status === "cancelled").length;
    const completedReferrals = allReferrals.filter((r) => r.status === "completed").length;
    const { rows } = await db.execute(sql`SELECT COALESCE(SUM(CASE WHEN type = 'referral_reversal' THEN -amount ELSE amount END), 0) AS amount
      FROM wallet_transactions WHERE (reference_type = 'referral' AND type IN ('referral_bonus', 'referral_reversal'))
         OR (reference_type = 'order' AND type = 'referral_bonus_claimed')`);
    const totalBonusPaid = Number(rows[0]?.amount ?? 0);

    return {
      totalReferrals,
      pendingReferrals,
      approvedReferrals,
      cancelledReferrals,
      completedReferrals,
      totalBonusPaid,
    };
  }

  // Admin approve referral — credits referrer bonus to their wallet
  async adminApproveReferral(id: string, adminNote?: string): Promise<void> {
    const referral = await this.getReferralById(id);
    if (!referral) throw new Error("Referral not found");
    if (["approved", "completed"].includes(referral.status)) return;
    if (referral.status !== "pending") throw new Error("Referral is no longer pending.");
    const candidates = await db.query.orders.findMany({
      where: and(eq(orders.userId, referral.referredId), eq(orders.status, "delivered")),
      orderBy: (order, { asc }) => [asc(order.createdAt), asc(order.id)],
    });
    for (const order of candidates) {
      if (await this.completeReferralOnFirstOrder(referral.referredId, order.id, { id, note: adminNote })) return;
    }
    const current = await this.getReferralById(id);
    if (current && ["approved", "completed"].includes(current.status)) return;
    throw new Error("No eligible delivered order was found.");
  }

  // The original recovery rule never debits later top-ups to recoup spent rewards.
  private async reverseReferralCredits(tx:ReferralTransaction,id:string,userIds:string[],reason:string) {
      for (const userId of userIds.sort()) {
        const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
        if (!user) throw new Error("Wallet account not found.");
        const credit = await tx.query.walletTransactions.findFirst({
          where: and(eq(walletTransactions.userId, userId),
            eq(walletTransactions.type, "referral_bonus"), eq(walletTransactions.referenceType, "referral"),
            eq(walletTransactions.referenceId, id)),
        });
        if (!credit) continue;
        const prior = await tx.query.walletTransactions.findFirst({
          where: and(eq(walletTransactions.userId, userId), eq(walletTransactions.type, "referral_reversal"),
            eq(walletTransactions.referenceId, id)),
        });
        if (prior) continue;
        // Count debits against this credit before other funds. Later credits cannot
        // replenish the portion already spent, and a balance reduction caps recovery.
        const debits = await tx.select().from(walletTransactions).where(and(
          eq(walletTransactions.userId, userId), gte(walletTransactions.createdAt, credit.createdAt),
          sql`${walletTransactions.balanceAfter} < ${walletTransactions.balanceBefore}`,
        ));
        const amountPaise = Math.round(credit.amount * 100);
        const spentPaise = debits.reduce((sum, entry) =>
          sum + Math.round((entry.balanceBefore - entry.balanceAfter) * 100), 0);
        const remaining = Math.min(Math.round(user.walletBalance * 100), amountPaise - spentPaise);
        if (remaining > 0) {
          await this.createWalletTransaction({
            userId, amount: remaining / 100, type: "referral_reversal", description: reason,
            referenceId: id, referenceType: "referral",
          }, tx);
        }
      }
  }

  async recheckInvalidatedRewards(orderId?:string) {
    const affected = await db.execute(sql`
      SELECT DISTINCT r.id FROM referrals r JOIN orders o
        ON o.id IN (r.first_order_id,r.qualifying_referrer_order_id)
      WHERE r.referred_order_completed AND r.status NOT IN ('fraud','cancelled')
        AND (${orderId??null}::varchar IS NULL OR o.id=${orderId??null})
        AND (o.status IN ('cancelled','rejected','expired') OR o.payment_status::text IN ('failed','refunded')
        OR (o.total>0 AND (SELECT sum(amount_paise) FROM order_gateway_refunds
            WHERE order_id=o.id AND state='success')>=o.total*100))`);
    for (const row of affected.rows) {
      const reversed=await db.transaction(async tx=>{
        await this.lockReferralAccounting(tx);
        const r=await tx.query.referrals.findFirst({where:eq(referrals.id,String(row.id))});
        if(!r || !r.firstOrderId || ['cancelled','fraud'].includes(r.status)) return;
        const buyerOrder=await tx.query.orders.findFirst({where:eq(orders.id,r.firstOrderId)});
        const reason="Qualifying order cancelled or refunded";
        if(!buyerOrder || buyerOrder.status!=="delivered" || !await this.hasVerifiedReferralPayment(tx,buyerOrder)){
          await this.reverseReferralCredits(tx,r.id,[r.referredId,r.referrerId],reason);
          await tx.update(referrals).set({status:"cancelled",adminNote:reason}).where(eq(referrals.id,r.id));
          return r;
        }
        if(!r.qualifyingReferrerOrderId || r.referrerReversedAt) return;
        const minimum=r.qualifyingMinimum ?? (await this.getActiveReferralReward(tx))?.minOrderAmount;
        if(minimum==null) return;
        const alternative=await this.findReferrerOrder(tx,r.referrerId,minimum);
        if(alternative){
          await tx.update(referrals).set({qualifyingReferrerOrderId:alternative}).where(eq(referrals.id,r.id));
          return;
        }
        await this.reverseReferralCredits(tx,r.id,[r.referrerId],reason);
        await tx.update(referrals).set({referrerReversedAt:new Date(),qualifyingReferrerOrderId:null,adminNote:reason}).where(eq(referrals.id,r.id));
        return r;
      });
      if(reversed) await this.notifyReferralWallets({referredUserId:reversed.referredId,referrerUserId:reversed.referrerId,referredUserBonus:reversed.referredBonus,referrerUserBonus:reversed.referrerBonus});
    }
  }

  private async closeReferral(id: string, status: "cancelled" | "fraud", reason: string) {
    await db.transaction(async tx => {
      await this.lockReferralAccounting(tx);
      const referral = await tx.query.referrals.findFirst({ where: eq(referrals.id, id) });
      if (!referral) throw new Error("Referral not found");
      if (["cancelled", "fraud"].includes(referral.status)) return;
      await this.reverseReferralCredits(tx,id,[referral.referredId,referral.referrerId],reason);
      await tx.update(referrals).set({
        status, adminNote: reason, ...(status === "fraud" ? { fraudFlag: true } : {}),
      }).where(eq(referrals.id, id));
    });
  }

  async adminCancelReferral(id: string, adminNote: string): Promise<void> {
    await this.closeReferral(id, "cancelled", adminNote);
  }

  async setReferralFraudFlag(id: string, fraudFlag: boolean): Promise<void> {
    if (fraudFlag) {
      await this.closeReferral(id, "fraud", "Referral flagged for fraud by Admin.");
      return;
    }
    await db.transaction(async tx => {
      await this.lockReferralAccounting(tx);
      const [updated] = await tx.update(referrals).set({ fraudFlag: false })
        .where(eq(referrals.id, id)).returning();
      if (!updated) throw new Error("Referral not found");
    });
  }

  // ================= NEW WALLET TRANSACTION METHODS =================

  // Get all wallet transactions (for admin)
  async getAllWalletTransactions(dateFilter?: string): Promise<WalletTransaction[]> {
    if (dateFilter) {
      const filterDate = new Date(dateFilter);
      const startOfDay = new Date(filterDate.setHours(0, 0, 0, 0));
      const endOfDay = new Date(filterDate.setHours(23, 59, 59, 999));

      return db.query.walletTransactions.findMany({
        where: (wt, { and, gte: gteOp, lte: lteOp }) => and(
          gteOp(wt.createdAt, startOfDay),
          lteOp(wt.createdAt, endOfDay)
        ),
        orderBy: (wt, { desc }) => [desc(wt.createdAt)]
      });
    }

    return db.query.walletTransactions.findMany({
      orderBy: (wt, { desc }) => [desc(wt.createdAt)],
      limit: 500
    });
  }

  // ==================== VISITOR TRACKING ====================

  private buildFrontendVisitorFilter() {
    return sql`
      ${visitors.page} NOT LIKE '/admin%' AND
      ${visitors.page} NOT LIKE '/partner%' AND
      ${visitors.page} NOT LIKE '/delivery%' AND
      ${visitors.sessionId} != ''
    `;
  }

  async trackVisitor(data: any): Promise<any> {
    try {
      const result = await db.insert(visitors).values(data).returning();
      return result[0];
    } catch (error) {
      console.error("Error tracking visitor:", error);
      return null;
    }
  }

  async getTotalVisitors(): Promise<number> {
    try {
      const result = await db
        .select({ count: count() })
        .from(visitors)
        .where(this.buildFrontendVisitorFilter());
      return result[0]?.count || 0;
    } catch (error) {
      console.error("Error getting total visitors:", error);
      return 0;
    }
  }

  async getUniqueVisitors(): Promise<number> {
    try {
      const result = await db
        .selectDistinct({ sessionId: visitors.sessionId })
        .from(visitors)
        .where(this.buildFrontendVisitorFilter());
      return result.length;
    } catch (error) {
      console.error("Error getting unique visitors:", error);
      return 0;
    }
  }

  async getTodayVisitors(): Promise<number> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      const result = await db
        .select({ count: count() })
        .from(visitors)
        .where(and(
          gte(visitors.createdAt, today),
          lt(visitors.createdAt, tomorrow),
          this.buildFrontendVisitorFilter()
        ));

      return result[0]?.count || 0;
    } catch (error) {
      console.error("Error getting today's visitors:", error);
      return 0;
    }
  }

  async getVisitorsByPage(): Promise<any[]> {
    try {
      const result = await db
        .select({
          page: visitors.page,
          count: count(),
        })
        .from(visitors)
        .where(this.buildFrontendVisitorFilter())
        .groupBy(visitors.page)
        .orderBy((t) => desc(t.count));

      return result;
    } catch (error) {
      console.error("Error getting visitors by page:", error);
      return [];
    }
  }

  async getVisitorsLastNDays(days: number = 7): Promise<any[]> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const result = await db
        .select({
          date: sql`DATE(${visitors.createdAt})`,
          count: count(),
        })
        .from(visitors)
        .where(and(gte(visitors.createdAt, startDate), this.buildFrontendVisitorFilter()))
        .groupBy(sql`DATE(${visitors.createdAt})`)
        .orderBy((t) => t.date);

      return result;
    } catch (error) {
      console.error("Error getting visitors by date:", error);
      return [];
    }
  }

  // ============================================
  // DELIVERY AREAS MANAGEMENT (DB-backed)
  // ============================================
  async getDeliveryAreas(): Promise<string[]> {
    try {
      const result = await db.select({ name: deliveryAreas.name })
        .from(deliveryAreas)
        .where(eq(deliveryAreas.isActive, true))
        .orderBy(asc(deliveryAreas.name));
      return result.map(r => r.name);
    } catch (error) {
      console.error("[STORAGE] Error fetching delivery areas:", error);
      // Return empty array instead of crashing
      return [];
    }
  }

  async getAllDeliveryAreas(options?: { strict?: boolean }): Promise<DeliveryArea[]> {
    try {
      return await db.select()
        .from(deliveryAreas)
        .orderBy(asc(deliveryAreas.name));
    } catch (error) {
      if (options?.strict) throw error;
      console.error("[STORAGE] Error fetching all delivery areas:", error);
      return [];
    }
  }

  async addDeliveryArea(name: string, pincodes?: string[], latitude?: number, longitude?: number): Promise<DeliveryArea | undefined> {
    try {
      const trimmedName = name.trim();
      if (!trimmedName) return undefined;

      const result = await db.insert(deliveryAreas)
        .values({
          name: trimmedName,
          isActive: true,
          pincodes: pincodes && pincodes.length > 0 ? pincodes : [],
          latitude: latitude !== undefined ? latitude : null,
          longitude: longitude !== undefined ? longitude : null
        })
        .returning();
      console.log("[STORAGE] Delivery area added:", trimmedName, "with pincodes:", pincodes, "lat:", latitude, "lon:", longitude);
      return result[0];
    } catch (error) {
      console.error("[STORAGE] Error adding delivery area:", error);
      return undefined;
    }
  }

  async updateDeliveryArea(id: string, name?: string, pincodes?: string[], latitude?: number, longitude?: number): Promise<DeliveryArea | undefined> {
    try {
      const updateData: any = {};
      if (name !== undefined) updateData.name = name.trim();
      if (pincodes !== undefined) updateData.pincodes = pincodes;
      if (latitude !== undefined) updateData.latitude = latitude;
      if (longitude !== undefined) updateData.longitude = longitude;

      const result = await db.update(deliveryAreas)
        .set(updateData)
        .where(eq(deliveryAreas.id, id))
        .returning();

      console.log("[STORAGE] Delivery area updated:", id, updateData);
      return result[0];
    } catch (error) {
      console.error("[STORAGE] Error updating delivery area:", error);
      return undefined;
    }
  }

  async updateDeliveryAreas(areaNames: string[]): Promise<boolean> {
    try {
      // Delete all existing areas
      await db.delete(deliveryAreas);

      // Insert new areas
      const trimmedAreas = areaNames
        .map(a => a.trim())
        .filter(a => a.length > 0);

      if (trimmedAreas.length > 0) {
        await db.insert(deliveryAreas)
          .values(trimmedAreas.map(name => ({ name, isActive: true })));
      }

      console.log("[STORAGE] Delivery areas updated:", trimmedAreas);
      return true;
    } catch (error) {
      console.error("[STORAGE] Error updating delivery areas:", error);
      return false;
    }
  }

  async deleteDeliveryArea(id: string): Promise<boolean> {
    try {
      const result = await db.delete(deliveryAreas)
        .where(eq(deliveryAreas.id, id))
        .returning();
      console.log("[STORAGE] Delivery area deleted:", id);
      return result.length > 0;
    } catch (error) {
      console.error("[STORAGE] Error deleting delivery area:", error);
      return false;
    }
  }

  async toggleDeliveryAreaStatus(id: string, isActive: boolean): Promise<DeliveryArea | undefined> {
    try {
      const result = await db.update(deliveryAreas)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(deliveryAreas.id, id))
        .returning();
      console.log("[STORAGE] Delivery area status toggled:", id, isActive);
      return result[0];
    } catch (error) {
      console.error("[STORAGE] Error toggling delivery area status:", error);
      return undefined;
    }
  }

  // Admin Settings methods
  async getAdminSetting(key: string): Promise<string | undefined> {
    try {
      const result = await db.select().from(adminSettings).where(eq(adminSettings.key, key)).limit(1);
      return result[0]?.value;
    } catch (error) {
      console.error("[STORAGE] Error getting admin setting:", key, error);
      return undefined;
    }
  }

  async setAdminSetting(key: string, value: string, description?: string): Promise<void> {
    try {
      // Try to update first
      const updated = await db.update(adminSettings)
        .set({ value, description: description || null, updatedAt: new Date() })
        .where(eq(adminSettings.key, key))
        .returning();

      // If no existing setting, insert new one
      if (updated.length === 0) {
        await db.insert(adminSettings).values({
          id: randomUUID(),
          key,
          value,
          description: description || null,
        });
      }
      console.log("[STORAGE] Admin setting saved:", key, "=", value);
    } catch (error) {
      console.error("[STORAGE] Error setting admin setting:", key, error);
    }
  }

  async getDefaultCoordinates(): Promise<{ latitude: number; longitude: number }> {
    try {
      const lat = await this.getAdminSetting("default_latitude");
      const lon = await this.getAdminSetting("default_longitude");

      return {
        latitude: parseFloat(lat || "19.0728"),
        longitude: parseFloat(lon || "72.8826"),
      };
    } catch (error) {
      console.error("[STORAGE] Error getting default coordinates:", error);
      // Fallback to Mumbai center
      return { latitude: 19.0728, longitude: 72.8826 };
    }
  }

  async setDefaultCoordinates(latitude: number, longitude: number): Promise<void> {
    try {
      await this.setAdminSetting("default_latitude", String(latitude), "Default latitude for new areas and chefs");
      await this.setAdminSetting("default_longitude", String(longitude), "Default longitude for new areas and chefs");
      console.log("[STORAGE] Default coordinates updated:", { latitude, longitude });
    } catch (error) {
      console.error("[STORAGE] Error setting default coordinates:", error);
    }
  }

  // ============ PENDING CHECKOUTS METHODS ============

  async savePendingCheckout(data: InsertPendingCheckout): Promise<PendingCheckout> {
    const id = randomUUID();
    const now = new Date();

    const pending: PendingCheckout = {
      id,
      ...data,
      status: "pending",
      orderId: null,
      createdAt: now,
      updatedAt: now,
    } as PendingCheckout;

    await db.insert(pendingCheckouts).values(pending);
    console.log(`✅ Pending checkout saved: ${id} for phone ${data.phone}`);
    return pending;
  }

  async getPendingCheckout(id: string): Promise<PendingCheckout | undefined> {
    return db.query.pendingCheckouts.findFirst({
      where: (pc, { eq }) => eq(pc.id, id),
    });
  }

  async getPendingCheckoutsByPhone(phone: string): Promise<PendingCheckout[]> {
    return db.query.pendingCheckouts.findMany({
      where: (pc, { eq }) => eq(pc.phone, phone),
      orderBy: (pc, { desc }) => [desc(pc.createdAt)],
    });
  }

  async getAllPendingCheckouts(): Promise<PendingCheckout[]> {
    return db.query.pendingCheckouts.findMany({
      where: (pc, { eq }) => eq(pc.isDeleted, false),
      orderBy: (pc, { desc }) => [desc(pc.createdAt)],
    });
  }

  async updatePendingCheckout(id: string, data: Partial<PendingCheckout>): Promise<PendingCheckout | undefined> {
    await db.update(pendingCheckouts)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(pendingCheckouts.id, id));
    return this.getPendingCheckout(id);
  }

  async markPendingCheckoutAsConfirmed(id: string, orderId: string): Promise<PendingCheckout | undefined> {
    return this.updatePendingCheckout(id, {
      status: "confirmed",
      orderId,
    } as any);
  }

  async markPendingCheckoutAsConfirmedAndDeleted(id: string, orderId: string): Promise<PendingCheckout | undefined> {
    console.log(`[DEBUG] Updating pending checkout: id=${id}, orderId=${orderId}`);

    // Get the current checkout to find the phone number
    const currentCheckout = await this.getPendingCheckout(id);
    if (!currentCheckout) {
      console.warn(`[DEBUG] Pending checkout not found: ${id}`);
      return undefined;
    }

    console.log(`[PENDING-CHECKOUT-CLEANUP] Phone: ${currentCheckout.phone}, Current ID: ${id}`);

    // ✅ Mark ALL other pending checkouts for this phone as "abandoned"
    // (This handles the case where user abandoned previous checkouts and came back to pay)
    const otherCheckouts = await db.query.pendingCheckouts.findMany({
      where: (pc, { eq, and }) => and(
        eq(pc.phone, currentCheckout.phone),
        eq(pc.status, "pending")
      ),
    });

    if (otherCheckouts.length > 0) {
      const otherIds = otherCheckouts
        .filter(pc => pc.id !== id) // Exclude current checkout
        .map(pc => pc.id);

      if (otherIds.length > 0) {
        console.log(`[PENDING-CHECKOUT-CLEANUP] Marking ${otherIds.length} old pending checkouts as abandoned for ${currentCheckout.phone}`);

        await db.update(pendingCheckouts)
          .set({
            status: "abandoned",
            updatedAt: new Date(),
          })
          .where(inArray(pendingCheckouts.id, otherIds));

        console.log(`✅ [PENDING-CHECKOUT-CLEANUP] Abandoned old pending checkouts:`, otherIds);
      }
    }

    // ✅ Now update the current checkout as confirmed and soft-deleted
    await db.update(pendingCheckouts)
      .set({
        status: "confirmed",
        orderId: orderId,
        isDeleted: true,
        updatedAt: new Date(),
      })
      .where(eq(pendingCheckouts.id, id));

    const updated = await this.getPendingCheckout(id);
    console.log(`[DEBUG] Pending checkout updated:`, {
      id,
      status: updated?.status,
      isDeleted: updated?.isDeleted,
      orderId: updated?.orderId,
      updatedAt: updated?.updatedAt,
    });

    return updated;
  }

  async deletePendingCheckout(id: string): Promise<boolean> {
    const result = await db.delete(pendingCheckouts)
      .where(eq(pendingCheckouts.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

}

export const storage = new MemStorage();
