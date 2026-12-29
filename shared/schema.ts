import {couponTimestamp} from "./couponDates";
import type { CatalogMetadata } from './catalogMetadata';
import type { HybridPolicy, HybridPolicyReferences } from './hybridDeliveryPolicy';
import { sql } from "drizzle-orm";
import { pgTable, bigserial, text, varchar, integer, numeric, decimal, boolean, timestamp, date, jsonb, index, uniqueIndex, pgEnum, real, uuid, primaryKey, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import * as crypto from "crypto";

export const adminRoleEnum = pgEnum("admin_role", ["super_admin", "manager", "viewer", "managed"]);
export const fulfillmentModeEnum = pgEnum("fulfillment_mode", ["instant", "preorder", "both"]);
export const productFulfillmentModeEnum = pgEnum("product_fulfillment_mode", ["inherit", "instant", "preorder"]);

export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 20 }).notNull(), // Multiple phone numbers allowed per email
  email: varchar("email", { length: 255 }),
  address: text("address"), // Compatibility mirror; structured columns below are authoritative.
  addressBuilding: text("address_building"),
  addressStreet: text("address_street"),
  addressArea: text("address_area"),
  addressCity: text("address_city"),
  addressPincode: text("address_pincode"),
  addressLandmark: text("address_landmark"),
  locationSource: text("location_source"),
  locationPrecision: text("location_precision"),
  locationConfirmed: boolean("location_confirmed").notNull().default(false),
  locationConfirmedAt: timestamp("location_confirmed_at", { withTimezone: true }),
  passwordHash: text("password_hash").notNull(),
  referralCode: varchar("referral_code", { length: 20 }).unique(),
  walletBalance: numeric("wallet_balance", {precision:14,scale:2,mode:"number"}).notNull().default(0),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),

  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  latitude: real("latitude"),
  longitude: real("longitude"),
});

export const adminUsers = pgTable("admin_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: varchar("username", { length: 50 }).notNull().unique(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  role: adminRoleEnum("role").notNull().default("viewer"),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const partnerUsers = pgTable("partner_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  chefId: text("chef_id").notNull().unique(),
  username: varchar("username", { length: 50 }).notNull().unique(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  profilePictureUrl: text("profile_picture_url"),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const categories = pgTable("categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description").notNull(),
  image: text("image").notNull(),
  iconName: text("icon_name").notNull(),
  itemCount: text("item_count").notNull(),
  requiresDeliverySlot: boolean("requires_delivery_slot").notNull().default(false),
  displayOrder: integer("display_order").notNull().default(999),
});

export const chefs = pgTable("chefs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  description: text("description").notNull(),
  image: text("image").notNull(),
  rating: text("rating").notNull(),
  reviewCount: integer("review_count").notNull(),
  categoryId: text("category_id").notNull(),
  address: text("address"), // Chef's physical address (optional)
  // Structured address components (added for better search/filtering)
  addressBuilding: text("address_building"),
  addressStreet: text("address_street"),
  addressArea: text("address_area"),
  addressCity: text("address_city"),
  addressPincode: text("address_pincode"),
  latitude: real("latitude").notNull().default(19.0728),
  longitude: real("longitude").notNull().default(72.8826),
  isActive: boolean("is_active").notNull().default(true),
  // Delivery fee configuration
  defaultDeliveryFee: integer("default_delivery_fee").notNull().default(20), // Fallback fee when no location
  deliveryFeePerKm: integer("delivery_fee_per_km").notNull().default(5), // ₹ per km
  freeDeliveryThreshold: integer("free_delivery_threshold").notNull().default(200), // Free delivery above this amount
  maxDeliveryDistanceKm: integer("max_delivery_distance_km").notNull().default(5), // Max delivery distance in km
  // Service pincodes - which pincodes this chef serves (pincode-based filtering)
  servicePincodes: text("service_pincodes").array(), // Array of valid pincodes like ["400070", "400086", "400025"]
  isVerified: boolean("is_verified").notNull().default(false), // Verified chef badge (verified by platform)
  // ── FSSAI & Compliance (admin-controlled, all optional) ─────────────────────
  fssaiNumber: text("fssai_number"),                                         // FSSAI licence number
  fssaiVerified: boolean("fssai_verified").notNull().default(false),          // Admin-confirmed licence
  chefType: text("chef_type"),                                               // 'home' | 'restaurant' | null
  complianceStatus: text("compliance_status").notNull().default("pending"),   // 'pending' | 'verified' | 'rejected'
  // ── Auto Schedule Configuration (optional) ──────────────────────────────
  autoScheduleEnabled: boolean("auto_schedule_enabled").notNull().default(false), // Enable auto-schedule feature
  openingTime: varchar("opening_time", { length: 5 }),                       // Opening time in HH:mm format (e.g., "09:00")
  closingTime: varchar("closing_time", { length: 5 }),                       // Closing time in HH:mm format (e.g., "22:00")
  // ── Subscription Availability (separate from isActive/openingTime/closingTime) ─
  subscriptionAvailabilityStatus: text("subscription_availability_status").notNull().default("available"), // 'available' | 'unavailable_today' | 'on_leave'
  leaveStartDate: date("leave_start_date"),                                 // DATE — chef leave is date-based, no time component
  leaveEndDate: date("leave_end_date"),                                     // DATE — chef leave is date-based, no time component
  fulfillmentMode: fulfillmentModeEnum("fulfillment_mode").notNull().default("instant"), // 'instant' | 'preorder' | 'both'
  allowManualOrderAssignment: boolean("allow_manual_order_assignment").notNull().default(false), // Allow admin to reassign orders to this chef manually
});

export const chefPreorderSettings = pgTable("chef_preorder_settings", {
  chefId: text("chef_id").primaryKey().references(() => chefs.id),
  lunchEnabled: boolean("lunch_enabled").notNull().default(false),
  lunchMinNoticeHours: integer("lunch_min_notice_hours").notNull().default(24),
  dinnerEnabled: boolean("dinner_enabled").notNull().default(false),
  dinnerMinNoticeHours: integer("dinner_min_notice_hours").notNull().default(12),
  nextDayPreorderOpensAt: varchar("next_day_preorder_opens_at", { length: 5 }).notNull().default("22:00"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertChefPreorderSettingsSchema = createInsertSchema(chefPreorderSettings).omit({
  createdAt: true,
  updatedAt: true,
});
export type InsertChefPreorderSettings = z.infer<typeof insertChefPreorderSettingsSchema>;
export type ChefPreorderSettings = typeof chefPreorderSettings.$inferSelect;


export const products = pgTable("products", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  hotelPrice: integer("hotel_price").notNull().default(0), // ← NEW: Cost from hotel/supplier (₹)
  price: integer("price").notNull(), // ← RotiHai selling price (₹)
  image: text("image"),
  rating: decimal("rating", { precision: 2, scale: 1 }).notNull().default("4.5"),
  reviewCount: integer("review_count").notNull().default(0),
  isVeg: boolean("is_veg").notNull().default(true),
  isCustomizable: boolean("is_customizable").notNull().default(false),
  stockQuantity: integer("stock_quantity").notNull().default(100),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(20),
  isAvailable: boolean("is_available").notNull().default(true),
  categoryId: varchar("category_id").notNull(),
  chefId: text("chef_id"),
  offerPercentage: integer("offer_percentage").notNull().default(0), // Existing field now stores rupees off per item.
  marginPercent: decimal("margin_percent", { precision: 5, scale: 2 }).default("0"), // ← NEW: Auto-calculated margin %
  // Menu Sections Support (for grouping products within a category)
  section: text("section"), // NEW: Section name (e.g., "Aloo & Noodle Frankies"), NULL for ungrouped
  sectionOrder: integer("section_order").notNull().default(0), // NEW: Controls section display order (lower = first)
  sortOrder: integer("sort_order").notNull().default(0), // NEW: Controls product order within section (lower = first)
  fulfillmentMode: productFulfillmentModeEnum("fulfillment_mode").notNull().default("inherit"), // 'inherit' | 'instant' | 'preorder'
  catalogMetadata: jsonb("catalog_metadata").$type<CatalogMetadata>(),
  hasVariants: boolean("has_variants").notNull().default(false), // ← NEW: Whether product uses variants
});

// 🆕 Product Variants Table - Support for multiple sizes/options per product
export const productVariants = pgTable("product_variants", {
  id: text("id").primaryKey().default(sql`gen_random_uuid()::text`),
  productId: text("product_id").notNull(), // Foreign key reference to products.id
  
  // Variant Identity
  name: varchar("name", { length: 100 }).notNull(),              // "Half", "Full", "Regular", "Large", "Family", custom
  displayName: varchar("display_name", { length: 100 }),         // Optional: Friendly display (e.g., "Half Plate")
  description: text("description"),                              // Optional: Variant description
  
  // Pricing
  hotelPrice: integer("hotel_price"),                            // Optional: Override parent hotel price (cost)
  price: integer("price").notNull(),                             // Variant selling price (₹)
  marginPercent: decimal("margin_percent", { precision: 5, scale: 2 }), // Auto-calculated margin %
  
  // Availability
  isAvailable: boolean("is_available").notNull().default(true),
  stockQuantity: integer("stock_quantity").notNull().default(100),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(20),
  
  // Ordering & Display
  sortOrder: integer("sort_order").notNull().default(0),         // Lower = first in variant list
  
  // Status
  isActive: boolean("is_active").notNull().default(true),
  
  // Audit
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("unique_variant_name_per_product").on(table.productId, table.name),
  index("idx_product_variants_product_id").on(table.productId),
  index("idx_product_variants_active").on(table.productId, table.isActive),
  index("idx_product_variants_created").on(table.createdAt),
]);

export const paymentStatusEnum = pgEnum("payment_status", ["pending", "pending_verification", "paid", "confirmed"]);
export const deliveryPersonnelStatusEnum = pgEnum("delivery_personnel_status", ["available", "busy", "offline"]);

export const deliveryPersonnel = pgTable("delivery_personnel", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  phone: text("phone").unique(),
  email: text("email"),
  passwordHash: text("password_hash").notNull(),
  status: deliveryPersonnelStatusEnum("status").notNull().default("available"),
  currentLocation: text("current_location"),
  isActive: boolean("is_active").notNull().default(true),
  totalDeliveries: integer("total_deliveries").notNull().default(0),
  rating: decimal("rating", { precision: 2, scale: 1 }).default("5.0"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at"),
});

export const checkoutQuotes = pgTable("checkout_quotes", {
 id: varchar("id").primaryKey(), owner: text("owner").notNull(), inputHash: text("input_hash").notNull(),
 data: jsonb("data").notNull(), expiresAt: timestamp("expires_at").notNull(), createdAt: timestamp("created_at").notNull().defaultNow(),
});
export const orders = pgTable("orders", {
 billingSnapshot: jsonb("billing_snapshot"), billingQuoteId: varchar("billing_quote_id").unique(),
 billingIdempotencyKey: text("billing_idempotency_key").unique(), billingRequestHash: text("billing_request_hash"),
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"),
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  address: text("address").notNull(),
  // Structured address components (added for better search/filtering)
  addressBuilding: text("address_building"),
  addressStreet: text("address_street"),
  addressArea: text("address_area"),
  addressCity: text("address_city"),
  addressPincode: text("address_pincode"),
  items: jsonb("items").notNull(),
  subtotal: numeric("subtotal", {precision:14,scale:2,mode:"number"}).notNull(),
  deliveryFee: numeric("delivery_fee", {precision:14,scale:2,mode:"number"}).notNull(),
  discount: numeric("discount", {precision:14,scale:2,mode:"number"}).notNull().default(0),
  platformFee: numeric("platform_fee", {precision:14,scale:2,mode:"number"}).notNull().default(0), // 🆕 Platform Fee - configurable from admin
  couponCode: varchar("coupon_code", { length: 50 }),
  referralCode: varchar("referral_code", { length: 20 }),
  walletAmountUsed: numeric("wallet_amount_used", {precision:14,scale:2,mode:"number"}).notNull().default(0),
  total: numeric("total", {precision:14,scale:2,mode:"number"}).notNull(),
  status: text("status").notNull().default("pending"),
  requiresChefConfirmation: boolean("requires_chef_confirmation").notNull().default(false),
  paymentStatus: paymentStatusEnum("payment_status").notNull().default("pending"),
  paymentQrShown: boolean("payment_qr_shown").notNull().default(false),
  chefId: text("chef_id"),
  chefName: text("chef_name"),
  isReassigned: boolean("is_reassigned").notNull().default(false), // Track if order was reassigned to a different chef
  categoryId: varchar("category_id"), // Category of the order (for Roti validation)
  categoryName: text("category_name"), // Category name for display
  deliveryTime: text("delivery_time"), // Required for Roti orders (HH:mm format)
  deliveryDate: text("delivery_date"), // Date for scheduled orders (YYYY-MM-DD format)
  deliverySlotId: varchar("delivery_slot_id"), // Reference to delivery time slot
  approvedBy: text("approved_by"),
  rejectedAt: timestamp("rejected_at"),
  approvedAt: timestamp("approved_at"),
  rejectedBy: text("rejected_by"),
  rejectionReason: text("rejection_reason"),
  assignedTo: text("assigned_to"),
  deliveryPersonName: text("delivery_person_name"),
  deliveryPersonPhone: text("delivery_person_phone"),
  assignedAt: timestamp("assigned_at"),
  preparedAt: timestamp("prepared_at", { withTimezone: true }),
  deliveryAcceptedAt: timestamp("delivery_accepted_at", { withTimezone: true }),
  deliveryInstructions: text("delivery_instructions"),
  pickedUpAt: timestamp("picked_up_at"),
  deliveredAt: timestamp("delivered_at"),
  createdAt: timestamp("created_at").notNull().default(sql`now()`),
  expiresAt: timestamp("expires_at").notNull().default(sql`now() + interval '30 minutes'`), // Payment deadline for pending orders
  // PendingCheckout link — set when order is created from a PendingCheckout (prevents duplicates)
  pendingCheckoutId: varchar("pending_checkout_id").unique(), // UNIQUE: one order per pending checkout
  // Google Pay verification fields
  paymentVerificationKey: varchar("payment_verification_key", { length: 100 }),
  expectedPayerPhone: varchar("expected_payer_phone", { length: 20 }),
  paymentSource: varchar("payment_source", { length: 50 }),
  gpayTransactionId: varchar("gpay_transaction_id", { length: 100 }).unique(),
  phoneMatch: boolean("phone_match"),
  amountMatch: boolean("amount_match"),
  referenceMatch: boolean("reference_match"),
  paymentVerifiedBy: varchar("payment_verified_by", { length: 50 }),
  verificationAttempts: integer("verification_attempts").notNull().default(0),
  // Delivery partner payout tracking
  distance: decimal("distance", { precision: 5, scale: 2 }), // Distance in km (nullable for old orders)
  deliveryPartnerPayout: integer("delivery_partner_payout"), // Distance-slab based payout (nullable for old orders)
});

export const paymentVerificationLog = pgTable("payment_verification_log", {
  id: varchar("id", { length: 100 }).primaryKey(),
  orderId: varchar("order_id").notNull(),
  checkAttemptNumber: integer("check_attempt_number").notNull(),
  expectedPhone: varchar("expected_phone", { length: 20 }),
  actualPhone: varchar("actual_phone", { length: 20 }),
  phoneMatch: boolean("phone_match"),
  expectedAmount: numeric("expected_amount", {precision:14,scale:2,mode:"number"}),
  actualAmount: numeric("actual_amount", {precision:14,scale:2,mode:"number"}),
  amountMatch: boolean("amount_match"),
  expectedReference: varchar("expected_reference", { length: 100 }),
  actualReference: varchar("actual_reference", { length: 100 }),
  referenceMatch: boolean("reference_match"),
  verificationStatus: varchar("verification_status", { length: 50 }),
  failureReason: varchar("failure_reason", { length: 500 }),
  gpayTransactionId: varchar("gpay_transaction_id", { length: 100 }),
  checkedAt: timestamp("checked_at").notNull().defaultNow(),
});

export const deliverySettings = pgTable("delivery_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  minDistance: decimal("min_distance", { precision: 5, scale: 2 }).notNull(),
  maxDistance: decimal("max_distance", { precision: 5, scale: 2 }).notNull(),
  price: integer("price").notNull(),
  minOrderAmount: integer("min_order_amount").default(0), // Minimum order for this range
  // Pincode field - which pincode this delivery setting applies to
  pincode: varchar("pincode", { length: 6 }), // Optional: specific pincode (e.g., "400070", "400086")
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const deliveryPartnerPayouts = pgTable("delivery_partner_payouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  minDistance: decimal("min_distance", { precision: 5, scale: 2 }).notNull(),
  maxDistance: decimal("max_distance", { precision: 5, scale: 2 }).notNull(),
  payoutAmount: integer("payout_amount").notNull(),
  pincode: varchar("pincode", { length: 6 }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const cartSettings = pgTable("cart_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  categoryId: varchar("category_id").notNull().unique(),
  categoryName: text("category_name").notNull(),
  minOrderAmount: integer("min_order_amount").notNull().default(100),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const discountTypeEnum = pgEnum("discount_type", ["percentage", "fixed"]);

export const coupons = pgTable("coupons", {
  isPublic: boolean("is_public").notNull().default(false),
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: varchar("code", { length: 50 }).notNull().unique(),
  description: text("description").notNull(),
  discountType: discountTypeEnum("discount_type").notNull(),
  discountValue: integer("discount_value").notNull(),
  minOrderAmount: integer("min_order_amount").notNull().default(0),
  maxDiscount: integer("max_discount"),
  usageLimit: integer("usage_limit"),
  usedCount: integer("used_count").notNull().default(0),
  perUserLimit: integer("per_user_limit").default(1), // How many times each user can use this coupon
  validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const couponUsages = pgTable("coupon_usages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  couponId: varchar("coupon_id").notNull(),
  userId: varchar("user_id"),
  state: text("state").notNull().default("legacy"),
  changedAt: timestamp("changed_at", {withTimezone:true}),
  orderId: varchar("order_id"), // Reference to the order where coupon was used
  usedAt: timestamp("used_at").notNull().defaultNow(),
}, (table) => [
  index("IDX_coupon_usages_coupon_user").on(table.couponId, table.userId),
]);

export const referrals = pgTable("referrals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  referrerId: varchar("referrer_id").notNull(), // User who refers
  referredId: varchar("referred_id").notNull(), // User who was referred
  referralCode: varchar("referral_code", { length: 20 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // pending, completed, expired, approved, cancelled
  qualifyingMinimum: integer("qualifying_minimum"),
  qualifyingReferrerOrderId: varchar("qualifying_referrer_order_id"),
  referrerReversedAt: timestamp("referrer_reversed_at"),
  referrerBonus: integer("referrer_bonus").notNull().default(0), // Bonus amount for referrer
  referredBonus: integer("referred_bonus").notNull().default(0), // Bonus amount for referred user
  referredOrderCompleted: boolean("referred_order_completed").notNull().default(false),
  firstOrderId: varchar("first_order_id"), // Link to user's first order after referral
  expiresAt: timestamp("expires_at"), // Referral expiry date (if not used by then, it expires)
  adminNote: text("admin_note"), // Admin reason for approve/cancel
  fraudFlag: boolean("fraud_flag").notNull().default(false), // Soft fraud flag set by admin
  createdAt: timestamp("created_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  index("IDX_referrals_referrer").on(table.referrerId, table.status),
  index("IDX_referrals_referred").on(table.referredId),
  index("IDX_referrals_expires").on(table.expiresAt),
]);

export const transactionTypeEnum = pgEnum("transaction_type", ["credit", "debit", "referral_bonus", "referral_bonus_claimed", "order_discount", "referral_reversal"]);

export const walletTransactions = pgTable("wallet_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  amount: numeric("amount", {precision:14,scale:2,mode:"number"}).notNull(),
  type: transactionTypeEnum("type").notNull(),
  description: text("description").notNull(),
  referenceId: varchar("reference_id"), // Order ID or Referral ID
  referenceType: varchar("reference_type", { length: 50 }), // 'order', 'referral', etc
  balanceBefore: numeric("balance_before", {precision:14,scale:2,mode:"number"}).notNull(),
  balanceAfter: numeric("balance_after", {precision:14,scale:2,mode:"number"}).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("IDX_wallet_user_created").on(table.userId, table.createdAt),
  // ⚠️ CRITICAL: Unique constraint prevents duplicate wallet deductions for same order
  // Prevents race condition where multiple payment confirmations deduct twice
  uniqueIndex("UQ_wallet_user_reference_type").on(table.userId, table.referenceId, table.type),
]);

export const walletSettings = pgTable("wallet_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  maxUsagePerOrder: integer("max_usage_per_order").notNull().default(10),
  minOrderAmount: integer("min_order_amount").notNull().default(0),
  referrerBonus: integer("referrer_bonus").notNull().default(100),
  referredBonus: integer("referred_bonus").notNull().default(50),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type WalletSettings = typeof walletSettings.$inferSelect;
export type InsertWalletSettings = typeof walletSettings.$inferInsert;

// 🆕 Payment Settings Table (stores admin-configured fees)
export const paymentSettings = pgTable("payment_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  merchantPhone: varchar("merchant_phone", { length: 20 }).notNull(),
  merchantName: varchar("merchant_name", { length: 255 }).notNull(),
  upiId: varchar("upi_id", { length: 100 }),
  supportPhone: varchar("support_phone", { length: 20 }),
  platformFeeEnabled: boolean("platform_fee_enabled").notNull().default(false),
  platformFeeBelow100: integer("platform_fee_below_100").notNull().default(0),
  platformFeeBelow200: integer("platform_fee_below_200").notNull().default(0),
  platformFeeAbove200: integer("platform_fee_above_200").notNull().default(0),
  platformFeeWaiverThreshold: integer("platform_fee_waiver_threshold").notNull().default(200),
  enableRoadDistanceMultiplier: boolean("enable_road_distance_multiplier").notNull().default(true), // 🛣️ Toggle to enable/disable multiplier
  roadDistanceMultiplier: decimal("road_distance_multiplier", { precision: 3, scale: 2 }).notNull().default("1.50"), // 1.5x default multiplier for road distance
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type PaymentSettings = typeof paymentSettings.$inferSelect;
export type InsertPaymentSettings = typeof paymentSettings.$inferInsert;

export const payoutTransactions = pgTable("payout_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  chefId: text("chef_id").notNull(),
  orderId: varchar("order_id").notNull(),
  amount: integer("amount").notNull(),  // Chef earning amount
  status: varchar("status", { length: 20 }).notNull().default("pending"),  // pending, paid, failed
  paymentMethod: varchar("payment_method", { length: 50 }),  // bank, upi, cash, etc
  transactionId: varchar("transaction_id"),  // Reference to payment gateway
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  paidAt: timestamp("paid_at"),
  failedAt: timestamp("failed_at"),
  failureReason: text("failure_reason"),
}, (table) => [
  index("IDX_payout_chef").on(table.chefId),
  index("IDX_payout_order").on(table.orderId),
  index("IDX_payout_status").on(table.status),
  index("IDX_payout_created").on(table.createdAt),
]);

export const referralRewards = pgTable("referral_rewards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  referrerBonus: integer("referrer_bonus").notNull().default(50), // ₹50 for referrer
  referredBonus: integer("referred_bonus").notNull().default(50), // ₹50 for referred user
  minOrderAmount: integer("min_order_amount").notNull().default(0), // Min order to qualify
  maxBonusUsagePerOrder: integer("max_bonus_usage_per_order").default(10), // Max bonus that can be used per order (e.g., ₹10 max even if bonus is ₹50)
  maxReferralsPerMonth: integer("max_referrals_per_month").default(10),
  maxEarningsPerMonth: integer("max_earnings_per_month").default(500),
  expiryDays: integer("expiry_days").default(30), // Days for referred user to complete first order
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const subscriptionStatusEnum = pgEnum("subscription_status", ["pending", "active", "paused", "cancelled", "expired"]);
export const subscriptionFrequencyEnum = pgEnum("subscription_frequency", ["daily", "weekly", "monthly"]);
export const deliveryLogStatusEnum = pgEnum("delivery_log_status", ["scheduled", "preparing", "prepared", "accepted_by_delivery", "out_for_delivery", "delivered", "missed", "skipped"]);

export const subscriptionPlans = pgTable("subscription_plans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description").notNull(),
  categoryId: varchar("category_id").notNull(),
  sectionName: text("section_name").notNull().default("General"),
  sectionOrder: integer("section_order").notNull().default(0), // Controls section display order (lower = first)
  frequency: subscriptionFrequencyEnum("frequency").notNull(),
  price: integer("price").notNull(),
  deliveryDays: jsonb("delivery_days").notNull(), // Array of days: ["monday", "tuesday", etc]
  items: jsonb("items").notNull(), // Default items included
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const subscriptions = pgTable("subscriptions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  planId: varchar("plan_id").notNull(),
  chefId: text("chef_id"), // Chef assigned to handle this subscription
  chefAssignedAt: timestamp("chef_assigned_at").default(sql`null`), // When chef was assigned - used to track if reassignment needed
  deliverySlotId: varchar("delivery_slot_id"), // Reference to delivery time slot
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  address: text("address").notNull(),
  status: subscriptionStatusEnum("status").notNull().default("active"),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date"),
  nextDeliveryDate: timestamp("next_delivery_date").notNull(),
  nextDeliveryTime: text("next_delivery_time").default("09:00"), // Delivery time (HH:mm format)
  customItems: jsonb("custom_items"), // User customized items
  remainingDeliveries: integer("remaining_deliveries").notNull().default(30), // Track remaining deliveries
  totalDeliveries: integer("total_deliveries").notNull().default(30), // Total deliveries in subscription
  isPaid: boolean("is_paid").notNull().default(false),
  paymentTransactionId: text("payment_transaction_id"),
  // Payment breakdown fields for admin adjustments
  originalPrice: integer("original_price"), // Original plan price
  discountAmount: integer("discount_amount").default(0), // Admin-applied discount
  walletAmountUsed: integer("wallet_amount_used").default(0), // Wallet balance deducted
  couponCode: text("coupon_code"), // Coupon code applied
  couponDiscount: integer("coupon_discount").default(0), // Discount from coupon
  finalAmount: integer("final_amount"), // Final amount after all adjustments
  paymentNotes: text("payment_notes"), // Admin notes for payment adjustments
  lastDeliveryDate: timestamp("last_delivery_date"),
  deliveryHistory: jsonb("delivery_history").default([]), // Array of delivery records
  pauseStartDate: timestamp("pause_start_date"), // Advanced pause: start date
  pauseResumeDate: timestamp("pause_resume_date"), // Advanced pause: auto-resume date
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Subscription Delivery Logs - tracks each scheduled delivery
export const subscriptionDeliveryLogs = pgTable("subscription_delivery_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  subscriptionId: varchar("subscription_id").notNull(),
  date: timestamp("date").notNull(),
  time: text("time").notNull().default("09:00"), // HH:mm format
  status: deliveryLogStatusEnum("status").notNull().default("scheduled"),
  deliveryPersonId: varchar("delivery_person_id"), // nullable
  notes: text("notes"),
  skipReason: text("skip_reason"),       // null = customer skip; 'platform_chef_unavailable' = platform skip
  chefOverrideId: text("chef_override_id"), // null unless delivery was reassigned to a different chef
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Chef Unavailability — pure audit/history table for unavailability events.
// NO status column — source of truth is chefs.subscriptionAvailabilityStatus.
// No chef_unavailability_actions table; pending actions are derived at query time.
export const chefUnavailability = pgTable("chef_unavailability", {
  id: text("id").primaryKey().default(sql`gen_random_uuid()::text`),
  chefId: text("chef_id").notNull().references(() => chefs.id),
  unavailabilityType: text("unavailability_type").notNull(), // 'unavailable_today' | 'on_leave'
  leaveStartDate: date("leave_start_date"),                 // DATE — date-based business logic
  leaveEndDate: date("leave_end_date"),                     // DATE — date-based business logic
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  index("idx_chef_unavailability_chef_id").on(t.chefId),
  index("idx_chef_unavailability_created").on(t.createdAt),
]);

export type ChefUnavailability = typeof chefUnavailability.$inferSelect;
export type InsertChefUnavailability = typeof chefUnavailability.$inferInsert;

export const insertCategorySchema = createInsertSchema(categories).omit({
  id: true,
});

export const insertProductSchema = createInsertSchema(products).omit({
  catalogMetadata: true, // Validated separately: clients cannot submit stored review records.
  id: true,
}).extend({
  hotelPrice: z.number().min(0).optional(), // ← NEW: Cost from hotel/supplier
  marginPercent: z.union([z.number(), z.string()]).transform(v => typeof v === 'string' ? parseFloat(v) : v).optional(), // ← NEW: Auto-calculated margin (handle DECIMAL from DB)
  isCustomizable: z.boolean().default(false).optional(),
  offerPercentage: z.number().int().min(0).max(999999).optional(),
  fulfillmentMode: z.enum(["inherit", "instant", "preorder"]).optional(),
  hasVariants: z.boolean().default(false).optional(), // ← NEW: Whether product uses variants
  createdAt: z.date().or(z.string()).optional(),
  updatedAt: z.date().or(z.string()).optional(),
  // Support creating product with variants in one request
  variants: z.array(z.object({
    name: z.string().min(1, "Variant name required"),
    displayName: z.string().optional(),
    description: z.string().optional(),
    hotelPrice: z.number().min(0).optional(),
    price: z.number().min(1, "Price must be at least ₹1"),
    stockQuantity: z.number().int().min(0).default(100),
    lowStockThreshold: z.number().int().min(0).default(20),
    sortOrder: z.number().int().min(0).default(0),
  })).optional(),
});

// 🆕 Product Variant Schema
export const insertProductVariantSchema = createInsertSchema(productVariants).omit({
  id: true,
}).extend({
  productId: z.string().min(1, "Product ID required"),
  name: z.string().min(1, "Variant name required").max(100),
  displayName: z.string().max(100).optional(),
  description: z.string().optional(),
  hotelPrice: z.number().min(0).optional(),
  price: z.number().min(1, "Price must be at least ₹1"),
  marginPercent: z.union([z.number(), z.string()]).transform(v => typeof v === 'string' ? parseFloat(v) : v).optional(),
  stockQuantity: z.number().int().min(0).default(100),
  lowStockThreshold: z.number().int().min(0).default(20),
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true).optional(),
  isAvailable: z.boolean().default(true).optional(),
});

export const insertChefSchema = createInsertSchema(chefs, {
  servicePincodes: z.array(z.string().regex(/^\d{5,6}$/, "Pincode must be 5-6 digits")).optional().nullable(),
  // FSSAI / compliance fields – all optional so admin can save without them
  fssaiNumber: z.string().optional().nullable(),
  fssaiVerified: z.boolean().optional(),
  chefType: z.enum(["home", "restaurant"]).optional().nullable(),
  complianceStatus: z.enum(["pending", "verified", "rejected"]).optional(),
  fulfillmentMode: z.enum(["instant", "preorder", "both"]).optional(),
}).omit({
  id: true,
});

// Assuming orderItemSchema is defined elsewhere and needs to be available
const orderItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  hotelPrice: z.number().optional(), // ← Partner's cost price
  quantity: z.number(),
  variantId: z.string().optional(), // ← NEW: Variant ID if product has variants
  variantName: z.string().optional(), // ← NEW: Variant name (e.g., "Half", "Full")
});

export const insertOrderSchema = createInsertSchema(orders, {
  items: z.array(z.object({
    id: z.string(),
    name: z.string(),
    price: z.number(),
    hotelPrice: z.number().optional(), // ← Partner's cost price
    quantity: z.number(),
    variantId: z.string().nullish().transform(value => value ?? undefined), // ← NEW: Variant ID if product has variants
    variantName: z.string().optional(), // ← NEW: Variant name (e.g., "Half", "Full")
    specialInstructions: z.string().optional(), // ← Optional cooking instructions
  })),
  status: z.enum([
    'pending',              // Order placed, waiting for payment confirmation
    'confirmed',            // Payment confirmed, sent to chef
    'accepted_by_chef',     // Chef accepted the order
    'preparing',            // Chef is preparing the food
    'prepared',             // Food ready, waiting for pickup
    'accepted_by_delivery', // Delivery person accepted
    'out_for_delivery',     // Delivery person picked up, on the way
    'delivered',            // Order delivered to customer
    'completed',            // Order completed
    'cancelled'             // Order cancelled
  ]).default('pending'),
  paymentStatus: z.enum(['pending', 'paid', 'confirmed']).default('pending'),
  userId: z.string().optional().nullable(), // userId is optional - user created on payment
  categoryId: z.string().optional(),
  categoryName: z.string().optional(),
  deliveryTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, "Invalid time format").optional(),
  deliverySlotId: z.string().optional(),
}).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
  approvedBy: true,
  rejectedAt: true,
  rejectedBy: true,
  rejectionReason: true,
  pickedUpAt: true,
  preparedAt: true,
  deliveryAcceptedAt: true,
  deliveredAt: true,
  assignedTo: true,
  deliveryPersonName: true,
  deliveryPersonPhone: true,
});

export type InsertCategory = z.infer<typeof insertCategorySchema>;
export type Category = typeof categories.$inferSelect;
export type InsertChef = z.infer<typeof insertChefSchema>;
export type Chef = typeof chefs.$inferSelect & { distanceFromUser?: number, preorderSettings?: ChefPreorderSettings | null }; // distanceFromUser added by distance-based endpoint
export type InsertProduct = z.infer<typeof insertProductSchema>;
export type Product = typeof products.$inferSelect;

// 🆕 ProductVariant types
export type InsertProductVariant = z.infer<typeof insertProductVariantSchema>;
export type ProductVariant = typeof productVariants.$inferSelect;

// Product with variants loaded
export type ProductWithVariants = Product & { variants: ProductVariant[] };

export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type Order = typeof orders.$inferSelect;

export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;

export const insertUserSchema = createInsertSchema(users, {
  name: z.string().min(1, { message: "Name must be at least 1 character long" }),
  phone: z.string().min(10, { message: "Phone number must be at least 10 digits long" }),
  email: z.string().email({ message: "Invalid email address" }).optional().nullable(),
  address: z.string().optional().nullable(),
  passwordHash: z.string().min(6, { message: "Password must be at least 6 characters long" }),
  referralCode: z.string().optional().nullable(),
  walletBalance: z.number().int().default(0),
}).omit({
  id: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  password: z.string().min(6, { message: "Password must be at least 6 characters long" }),
});

export const userLoginSchema = z.object({
  phone: z.string(),
  password: z.string(),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type UserLogin = z.infer<typeof userLoginSchema>;

export const insertAdminUserSchema = createInsertSchema(adminUsers, {
  username: z.string().min(3, { message: "Username must be at least 3 characters long" }),
  email: z.string().email({ message: "Invalid email address" }),
  role: z.enum(["super_admin", "manager", "viewer"]).default("viewer"),
  phone: z.string().optional(),
}).omit({
  id: true,
  lastLoginAt: true,
  createdAt: true,
  passwordHash: true,
}).extend({
  password: z.string().min(8, { message: "Password must be at least 8 characters long" }),
});

export const adminLoginSchema = z.object({
  username: z.string(),
  password: z.string(),
});

export type InsertAdminUser = z.infer<typeof insertAdminUserSchema>;
export type AdminUser = typeof adminUsers.$inferSelect;
export type AdminLogin = z.infer<typeof adminLoginSchema>;

export const insertPartnerUserSchema = createInsertSchema(partnerUsers, {
  chefId: z.string().min(1, { message: "Chef ID is required" }),
  username: z.string().min(3, { message: "Username must be at least 3 characters long" }),
  email: z.string().email({ message: "Invalid email address" }),
}).omit({
  id: true,
  lastLoginAt: true,
  createdAt: true,
  passwordHash: true,
}).extend({
  password: z.string().min(8, { message: "Password must be at least 8 characters long" }),
});

export const partnerLoginSchema = z.object({
  username: z.string(),
  password: z.string(),
});

export type InsertPartnerUser = z.infer<typeof insertPartnerUserSchema>;
export type PartnerUser = typeof partnerUsers.$inferSelect;
export type PartnerLogin = z.infer<typeof partnerLoginSchema>;

export const insertSubscriptionPlanSchema = createInsertSchema(subscriptionPlans);

// Promotional Banner Table
export const promotionalBanners = pgTable("promotional_banners", {
  id: varchar("id").primaryKey().$defaultFn(() => {
    if (typeof window !== "undefined" && window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
    // Fallback for node environment or older browser environments
    try {
      const cryptoMod = require("crypto");
      if (cryptoMod && cryptoMod.randomUUID) {
        return cryptoMod.randomUUID();
      }
    } catch (e) {}
    // Basic random string generator as ultimate fallback
    return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  }),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull(),
  buttonText: text("button_text").notNull(),
  gradientFrom: varchar("gradient_from", { length: 50 }).notNull().default("orange-600"),
  gradientVia: varchar("gradient_via", { length: 50 }).notNull().default("amber-600"),
  gradientTo: varchar("gradient_to", { length: 50 }).notNull().default("yellow-600"),
  emoji1: varchar("emoji_1", { length: 10 }).notNull().default("🍽️"),
  emoji2: varchar("emoji_2", { length: 10 }).notNull().default("🥘"),
  emoji3: varchar("emoji_3", { length: 10 }).notNull().default("🍛"),
  actionType: varchar("action_type", { length: 50 }).notNull().default("subscription"), // subscription, category, url
  actionValue: text("action_value"), // category id or url
  isActive: boolean("is_active").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type PromotionalBanner = typeof promotionalBanners.$inferSelect;
export type InsertPromotionalBanner = typeof promotionalBanners.$inferInsert;
export const insertPromotionalBannerSchema = createInsertSchema(promotionalBanners);

export const insertSubscriptionSchema = createInsertSchema(subscriptions, {
  userId: z.string().min(1, { message: "User ID is required" }),
  planId: z.string().min(1, { message: "Plan ID is required" }),
  chefId: z.string().optional(), // Chef/Partner assigned to subscription
  customerName: z.string().min(1, { message: "Customer name is required" }),
  phone: z.string().min(10, { message: "Phone number must be at least 10 digits long" }),
  address: z.string().min(1, { message: "Address is required" }),
  status: z.enum(["pending", "active", "paused", "cancelled", "expired"]).default("active"),
  startDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()).optional(),
  endDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()).optional(),
  nextDeliveryDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()).optional(),
  nextDeliveryTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, { message: "Invalid time format. Use HH:mm." }).default("09:00"),
  customItems: z.array(z.object({ id: z.string(), name: z.string(), quantity: z.number() })).optional(),
  remainingDeliveries: z.number().int().min(0).default(30),
  totalDeliveries: z.number().int().min(0).default(30),
  isPaid: z.boolean().default(false),
  paymentTransactionId: z.string().optional(),
  lastDeliveryDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()).optional(),
  deliveryHistory: z.array(z.object({ deliveryDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()), status: z.string() })).default([]),
  pauseStartDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()).optional(),
  pauseResumeDate: z.preprocess((arg) => arg ? new Date(arg as string) : null, z.date().nullable()).optional(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertDeliverySettingSchema = createInsertSchema(deliverySettings, {
  name: z.string().min(1, { message: "Setting name is required" }),
  minDistance: z.number({ message: "Minimum distance is required" }),
  maxDistance: z.number({ message: "Maximum distance is required" }),
  price: z.number({ message: "Price is required" }),
  pincode: z.string().regex(/^\d{5,6}$/, { message: "Pincode must be 5-6 digits" }).optional().nullable(),
  isActive: z.boolean().default(true),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSubscriptionPlan = z.infer<typeof insertSubscriptionPlanSchema>;
export type SubscriptionPlan = typeof subscriptionPlans.$inferSelect;
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;
export type Subscription = typeof subscriptions.$inferSelect;

export const insertSubscriptionDeliveryLogSchema = createInsertSchema(subscriptionDeliveryLogs, {
  subscriptionId: z.string().min(1, { message: "Subscription ID is required" }),
  date: z.preprocess((arg) => new Date(arg as string), z.date()),
  time: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, { message: "Invalid time format. Use HH:mm." }).default("09:00"),
  status: z.enum(["scheduled", "preparing", "out_for_delivery", "delivered", "missed", "skipped"]).default("scheduled"),
  deliveryPersonId: z.string().optional(),
  notes: z.string().optional(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSubscriptionDeliveryLog = z.infer<typeof insertSubscriptionDeliveryLogSchema>;
export type SubscriptionDeliveryLog = typeof subscriptionDeliveryLogs.$inferSelect;

export type InsertDeliverySetting = z.infer<typeof insertDeliverySettingSchema>;
export type DeliverySetting = typeof deliverySettings.$inferSelect;

export const insertDeliveryPartnerPayoutSchema = createInsertSchema(deliveryPartnerPayouts, {
  name: z.string().min(1, "Name is required").optional(),
  minDistance: z.number(),
  maxDistance: z.number(),
  payoutAmount: z.number().positive("Payout amount must be positive"),
  pincode: z.string().regex(/^\d{5,6}$/, "Pincode must be 5-6 digits").optional().nullable(),
  isActive: z.boolean().default(true),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertDeliveryPartnerPayout = z.infer<typeof insertDeliveryPartnerPayoutSchema>;
export type DeliveryPartnerPayout = typeof deliveryPartnerPayouts.$inferSelect;

export const insertCartSettingSchema = createInsertSchema(cartSettings, {
  categoryId: z.string().min(1, { message: "Category ID is required" }),
  categoryName: z.string().min(1, { message: "Category name is required" }),
  minOrderAmount: z.number().int().default(100),
  isActive: z.boolean().default(true),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertCartSetting = z.infer<typeof insertCartSettingSchema>;
export type CartSetting = typeof cartSettings.$inferSelect;

export const insertDeliveryPersonnelSchema = createInsertSchema(deliveryPersonnel, {
  name: z.string().min(1, { message: "Name is required" }),
  phone: z.string().min(10, { message: "Phone number must be at least 10 digits long" }),
  status: z.enum(["available", "busy", "offline"]).default("available"),
  isActive: z.boolean().default(true),
  totalDeliveries: z.number().int().default(0),
  rating: z.number().min(0).max(5).default(5.0),
}).omit({
  id: true,
  createdAt: true,
  lastLoginAt: true,
  passwordHash: true,
}).extend({
  password: z.string().min(8, { message: "Password must be at least 8 characters long" }),
});

export const deliveryPersonnelLoginSchema = z.object({
  phone: z.string(),
  password: z.string(),
});

export type InsertDeliveryPersonnel = z.infer<typeof insertDeliveryPersonnelSchema>;
export type DeliveryPersonnel = typeof deliveryPersonnel.$inferSelect;
export type DeliveryPersonnelLogin = z.infer<typeof deliveryPersonnelLoginSchema>;

export const insertCouponSchema = createInsertSchema(coupons, {
  code: z.string().min(1, { message: "Coupon code is required" }),
  description: z.string().min(1, { message: "Description is required" }),
  discountType: z.enum(["percentage", "fixed"]),
  discountValue: z.number().int().min(0, { message: "Discount value must be a non-negative integer" }),
  minOrderAmount: z.number().int().default(0),
  maxDiscount: z.number().int().optional(),
  usageLimit: z.number().int().optional(),
  validFrom: z.preprocess(arg=>couponTimestamp(arg,false), z.date()),
  validUntil: z.preprocess(arg=>couponTimestamp(arg,true), z.date()),
  isActive: z.boolean().default(true),
}).omit({
  id: true,
  usedCount: true,
  createdAt: true,
});

export type InsertCoupon = z.infer<typeof insertCouponSchema>;
export type Coupon = typeof coupons.$inferSelect;

export const insertReferralSchema = createInsertSchema(referrals, {
  referrerId: z.string().min(1, { message: "Referrer ID is required" }),
  referredId: z.string().min(1, { message: "Referred ID is required" }),
  referralCode: z.string().min(1, { message: "Referral code is required" }),
  status: z.enum(["pending", "completed", "expired"]).default("pending"),
  referrerBonus: z.number().int().default(0),
  referredBonus: z.number().int().default(0),
  referredOrderCompleted: z.boolean().default(false),
}).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});

export type InsertReferral = z.infer<typeof insertReferralSchema>;
export type Referral = typeof referrals.$inferSelect;

export const insertWalletTransactionSchema = createInsertSchema(walletTransactions, {
  userId: z.string().min(1, { message: "User ID is required" }),
  amount: z.number({ message: "Amount is required" }),
  type: z.enum(["credit", "debit", "referral_bonus", "referral_bonus_claimed", "order_discount"]),
  description: z.string().min(1, { message: "Description is required" }),
  referenceId: z.string().optional(),
  referenceType: z.string().optional(),
  balanceBefore: z.number({ message: "Balance before is required" }),
  balanceAfter: z.number({ message: "Balance after is required" }),
}).omit({
  id: true,
  createdAt: true,
});

export type InsertWalletTransaction = z.infer<typeof insertWalletTransactionSchema>;
export type WalletTransaction = typeof walletTransactions.$inferSelect;

export const insertReferralRewardSchema = createInsertSchema(referralRewards, {
  name: z.string().min(1, { message: "Reward name is required" }),
  referrerBonus: z.number().int().default(50),
  referredBonus: z.number().int().default(50),
  minOrderAmount: z.number().int().default(0),
  maxReferralsPerMonth: z.number().int().default(10),
  maxEarningsPerMonth: z.number().int().default(500),
  expiryDays: z.number().int().default(30),
  maxBonusUsagePerOrder: z.number().int().default(10), // ✅ FIX: Per-order limit default
  isActive: z.boolean().default(true),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertReferralReward = z.infer<typeof insertReferralRewardSchema>;
export type ReferralReward = typeof referralRewards.$inferSelect;

// Delivery Time Slots for Subscriptions
export const deliveryTimeSlots = pgTable("delivery_time_slots", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  startTime: varchar("start_time", { length: 5 }).notNull(),
  endTime: varchar("end_time", { length: 5 }).notNull(),
  label: varchar("label", { length: 100 }).notNull(),
  capacity: integer("capacity").notNull().default(50),
  currentOrders: integer("current_orders").notNull().default(0),
  // Optional per-slot cutoff in hours before the slot start when ordering must be placed
  cutoffHoursBefore: integer("cutoff_hours_before"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at").notNull().default(sql`now()`),
});

export const insertDeliveryTimeSlotsSchema = createInsertSchema(deliveryTimeSlots, {
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a valid start time"),
  endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a valid end time"),
  label: z.string().trim().min(1, "Label is required").max(100),
  capacity: z.number().int().min(1, "Capacity must be at least 1"),
  isActive: z.boolean().default(true),
  cutoffHoursBefore: z.number().int().min(0, "Cutoff hours must be a whole number (0, 1, 2, etc.)").nullable().optional(),
}).omit({
  id: true,
  currentOrders: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertDeliveryTimeSlot = z.infer<typeof insertDeliveryTimeSlotsSchema>;
export type DeliveryTimeSlot = typeof deliveryTimeSlots.$inferSelect;

// Roti Order Settings - Admin-configurable time restrictions
export const rotiSettings = pgTable("roti_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  morningBlockStartTime: varchar("morning_block_start_time", { length: 5 }).notNull().default("08:00"),
  morningBlockEndTime: varchar("morning_block_end_time", { length: 5 }).notNull().default("11:00"),
  lastOrderTime: varchar("last_order_time", { length: 5 }).notNull().default("23:00"),
  blockMessage: text("block_message").notNull().default("Roti orders are not available from 8 AM to 11 AM. Please order before 11 PM for next morning delivery."),
  prepareWindowHours: integer("prepare_window_hours").notNull().default(2),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at").notNull().default(sql`now()`),
});

export const insertRotiSettingsSchema = createInsertSchema(rotiSettings, {
  morningBlockStartTime: z.string().regex(/^\d{2}:\d{2}$/, "Invalid time format (HH:mm)"),
  morningBlockEndTime: z.string().regex(/^\d{2}:\d{2}$/, "Invalid time format (HH:mm)"),
  lastOrderTime: z.string().regex(/^\d{2}:\d{2}$/, "Invalid time format (HH:mm)"),
  blockMessage: z.string().min(1, "Block message is required"),
  prepareWindowHours: z.number().int().min(1, "Prepare window must be at least 1 hour").max(24, "Prepare window cannot exceed 24 hours"),
  isActive: z.boolean().default(true),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertRotiSettings = z.infer<typeof insertRotiSettingsSchema>;
export type RotiSettings = typeof rotiSettings.$inferSelect;

// Visitor tracking table - tracks app visits for analytics
export const visitors = pgTable("visitors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"), // null if not logged in
  sessionId: varchar("session_id"), // unique session identifier
  page: text("page"), // e.g., "/", "/subscriptions", "/orders"
  userAgent: text("user_agent"),
  ipAddress: text("ip_address"),
  referrer: text("referrer"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertVisitorSchema = createInsertSchema(visitors).omit({
  id: true,
  createdAt: true,
});

export type InsertVisitor = z.infer<typeof insertVisitorSchema>;
export type Visitor = typeof visitors.$inferSelect;

// Delivery Areas table - stores configurable delivery areas
export const deliveryAreas = pgTable("delivery_areas", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  pincodes: text("pincodes").array().default(sql`ARRAY[]::text[]`),
  latitude: real("latitude"),
  longitude: real("longitude"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertDeliveryAreasSchema = createInsertSchema(deliveryAreas).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertDeliveryArea = z.infer<typeof insertDeliveryAreasSchema>;
export type DeliveryArea = typeof deliveryAreas.$inferSelect;

// Admin-only commercial configuration history. Existing order flows do not query this table.
export const hybridDeliveryPolicyRevisions = pgTable("hybrid_delivery_policy_revisions", {
  policyId: uuid("policy_id").notNull(),
  kind: text("kind").$type<HybridPolicy["kind"]>().notNull(),
  key: varchar("policy_key", { length: 150 }).notNull(),
  version: integer("version").notNull(),
  status: text("status").$type<HybridPolicy["status"]>().notNull(),
  effectiveAt: timestamp("effective_at", { withTimezone: true }),
  reason: text("reason").notNull(),
  config: jsonb("config").$type<HybridPolicy["config"]>().notNull(),
  updatedBy: varchar("updated_by").notNull(),
  approvedBy: varchar("approved_by"),
  references: jsonb("policy_references").$type<HybridPolicyReferences>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: "hybrid_policy_revision_pk", columns: [table.kind, table.key, table.version] }),
  uniqueIndex("hybrid_policy_identity_version_uq").on(table.policyId, table.version),
  check("hybrid_policy_kind_chk", sql`${table.kind} in ('businessType', 'customerPricing', 'hotelPayout', 'riderFunding', 'vendor')`),
  check("hybrid_policy_status_chk", sql`${table.status} in ('draft', 'approved', 'disabled')`),
  check("hybrid_policy_version_chk", sql`${table.version} > 0`),
  check("hybrid_policy_approver_chk", sql`(${table.status} = 'approved' and ${table.approvedBy} is not null and ${table.effectiveAt} is not null) or (${table.status} <> 'approved' and ${table.approvedBy} is null)`),
  check("hybrid_policy_config_chk", sql`jsonb_typeof(${table.config}) = 'object' and (${table.references} is null or jsonb_typeof(${table.references}) = 'object')`),
  check("hybrid_policy_reason_chk", sql`length(btrim(${table.reason})) between 1 and 500`),
  check("hybrid_policy_key_chk", sql`length(btrim(${table.key})) > 0 and (${table.kind} not in ('customerPricing', 'riderFunding') or ${table.key} = 'default')`),
]);

// Admin Settings table - stores key-value admin configurations
export const adminSettings = pgTable("admin_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: varchar("key", { length: 255 }).notNull().unique(),
  value: text("value").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertAdminSettingsSchema = createInsertSchema(adminSettings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertAdminSettings = z.infer<typeof insertAdminSettingsSchema>;
export type AdminSettings = typeof adminSettings.$inferSelect;

// Push Subscriptions table - stores browser push notification endpoints for offline delivery
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    userId: varchar("user_id").notNull(),
    userType: varchar("user_type", { length: 50 }).notNull(), // 'admin' | 'chef' | 'delivery' | 'customer'
    deviceType: varchar("device_type", { length: 50 }).default("web"),
    endpoint: text("endpoint"), // Push endpoint URL — unique per browser/device
    subscription: jsonb("subscription").notNull(), // Contains: { endpoint, keys: { p256dh, auth } }
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastActivatedAt: timestamp("last_activated_at").notNull().defaultNow(),
  },
  (table) => [
    index("idx_push_subscriptions_user").on(table.userId, table.userType),
    index("idx_push_subscriptions_active").on(table.isActive),
    index("idx_push_subscriptions_endpoint").on(table.endpoint),
  ]
);

export const insertPushSubscriptionSchema = createInsertSchema(pushSubscriptions).omit({
  id: true,
  createdAt: true,
  lastActivatedAt: true,
});

export type InsertPushSubscription = z.infer<typeof insertPushSubscriptionSchema>;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;

// Newsletter email subscribers
export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email", { length: 255 }).notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  subscribedAt: timestamp("subscribed_at").notNull().defaultNow(),
  unsubscribedAt: timestamp("unsubscribed_at"),
});

// Pending Broadcasts for offline chefs and delivery personnel
export const pendingBroadcasts = pgTable("pending_broadcasts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  recipientId: varchar("recipient_id").notNull(), // chefId or deliveryPersonId
  recipientType: varchar("recipient_type", { length: 20 }).notNull(), // "chef" or "delivery"
  eventType: varchar("event_type", { length: 50 }).notNull(), // "new_order", "order_update", "new_prepared_order", etc.
  payload: jsonb("payload").notNull(), // The broadcast message JSON string or object
  isDelivered: boolean("is_delivered").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("IDX_pending_broadcasts_recipient").on(table.recipientId, table.recipientType, table.isDelivered)
]);

export const insertPendingBroadcastSchema = createInsertSchema(pendingBroadcasts).omit({
  id: true,
  createdAt: true,
});

export type InsertPendingBroadcast = z.infer<typeof insertPendingBroadcastSchema>;
export type PendingBroadcast = typeof pendingBroadcasts.$inferSelect;

// Pending Checkouts - Save user info when they click "Pay & Confirm" (before payment confirmation)
export const pendingCheckouts = pgTable("pending_checkouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id"), // FK to users — set after silent login, used for fast lookup
  phone: varchar("phone", { length: 20 }).notNull(),
  customerName: varchar("customer_name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }),
  address: text("address"),
  addressBuilding: varchar("address_building", { length: 255 }),
  addressStreet: varchar("address_street", { length: 255 }),
  addressArea: varchar("address_area", { length: 255 }),
  addressCity: varchar("address_city", { length: 100 }).default("Mumbai"),
  addressPincode: varchar("address_pincode", { length: 10 }),
  items: jsonb("items").notNull(), // Array of {id, name, price, quantity, categoryId, chefId, ...}
  subtotal: decimal("subtotal", { precision: 10, scale: 2 }).notNull(),
  deliveryFee: decimal("delivery_fee", { precision: 10, scale: 2 }).notNull(),
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0"),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  chefId: varchar("chef_id"),
  categoryId: varchar("category_id"),
  categoryName: varchar("category_name", { length: 255 }),
  customerLatitude: decimal("customer_latitude", { precision: 10, scale: 6 }),
  customerLongitude: decimal("customer_longitude", { precision: 10, scale: 6 }),
  couponCode: varchar("coupon_code", { length: 50 }),
  referralCode: varchar("referral_code", { length: 50 }),
  walletAmountUsed: decimal("wallet_amount_used", { precision: 10, scale: 2 }).default("0"),
  bonusUsedAtCheckout: decimal("bonus_used_at_checkout", { precision: 10, scale: 2 }).default("0"),
  deliverySlotId: varchar("delivery_slot_id"),
  deliveryTime: varchar("delivery_time", { length: 100 }),
  deliveryDate: varchar("delivery_date", { length: 10 }),
  expiresAt: timestamp("expires_at").notNull().default(sql`now() + interval '15 minutes'`), // Auto-expires after 15 min
  status: varchar("status", { length: 20 }).notNull().default("pending"), // "pending", "confirmed", "cancelled", "abandoned"
  isDeleted: boolean("is_deleted").notNull().default(false), // Soft delete: true when payment completed
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  orderId: varchar("order_id"), // Links to actual order once created
}, (table) => [
  index("IDX_pending_checkouts_phone").on(table.phone),
  index("IDX_pending_checkouts_user").on(table.userId),
  index("IDX_pending_checkouts_status").on(table.status),
  index("IDX_pending_checkouts_created").on(table.createdAt),
  index("IDX_pending_checkouts_order").on(table.orderId),
  index("IDX_pending_checkouts_deleted").on(table.isDeleted),
  index("IDX_pending_checkouts_expires").on(table.expiresAt),
]);

export const insertPendingCheckoutSchema = createInsertSchema(pendingCheckouts).extend({
  id: z.string().optional(),
  userId: z.string().nullable().optional(),
  createdAt: z.date().optional(),
  updatedAt: z.date().optional(),
  orderId: z.string().nullable().optional(),
  status: z.string().optional(),
  expiresAt: z.date().optional(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  orderId: true,
  status: true,
  expiresAt: true,
});

export type InsertPendingCheckout = z.infer<typeof insertPendingCheckoutSchema>;
export type PendingCheckout = typeof pendingCheckouts.$inferSelect;

// Custom Subscription Requests table
export const customSubscriptionRequests = pgTable("custom_subscription_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  address: text("address").notNull(),
  addressBuilding: text("address_building"),
  addressStreet: text("address_street"),
  addressArea: text("address_area"),
  addressCity: text("address_city").default("Mumbai"),
  addressPincode: text("address_pincode"),
  rotiPerDay: integer("roti_per_day").notNull(),
  daysPerWeek: integer("days_per_week").notNull().default(7),
  deliveryDays: jsonb("delivery_days").notNull(), // Array of days: ["monday", "tuesday", etc]
  duration: text("duration").notNull(), // "weekly" | "monthly"
  deliverySlotId: varchar("delivery_slot_id"),
  pricePerRoti: integer("price_per_roti").notNull(),
  calculatedPrice: integer("calculated_price").notNull(),
  assignedChefId: varchar("assigned_chef_id"),
  status: text("status").notNull().default("pending_chef_assignment"), // pending_chef_assignment, approved, rejected, awaiting_payment, paid, converted
  rejectionReason: text("rejection_reason"),
  approvedBy: text("approved_by"),
  approvedAt: timestamp("approved_at"),
  subscriptionId: varchar("subscription_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertCustomSubscriptionRequestSchema = createInsertSchema(customSubscriptionRequests, {
  userId: z.string().min(1),
  customerName: z.string().min(1),
  phone: z.string().min(10),
  address: z.string().min(1),
  rotiPerDay: z.number().int().min(1),
  daysPerWeek: z.number().int().min(1).max(7).default(7),
  deliveryDays: z.array(z.string()),
  duration: z.string(),
  deliverySlotId: z.string().optional(),
  pricePerRoti: z.number().int().min(1),
  calculatedPrice: z.number().int().min(1),
}).omit({
  id: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  subscriptionId: true,
  approvedBy: true,
  approvedAt: true,
  rejectionReason: true,
});

export type CustomSubscriptionRequest = typeof customSubscriptionRequests.$inferSelect;
export type InsertCustomSubscriptionRequest = z.infer<typeof insertCustomSubscriptionRequestSchema>;


/** Native customer push is isolated from browser push_subscriptions. */
export const mobilePushDevices = pgTable("mobile_push_devices", {
 token:text("token").primaryKey(),userId:varchar("user_id").notNull(),platform:text("platform").notNull(),
 active:boolean("active").notNull().default(true),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
},table=>[index("mobile_push_devices_owner").on(table.userId,table.active)]);
export const mobilePushDeliveries = pgTable("mobile_push_deliveries", {
 id:bigserial("id",{mode:"number"}).primaryKey(),token:text("token").notNull(),userId:varchar("user_id").notNull(),
 orderId:varchar("order_id").notNull(),status:text("status").notNull(),payload:jsonb("payload").notNull(),
 attempts:integer("attempts").notNull().default(0),state:text("state").notNull().default("queued"),
 nextAttempt:timestamp("next_attempt",{withTimezone:true}).notNull().defaultNow(),ticket:text("ticket"),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},table=>[uniqueIndex("mobile_push_deliveries_device_order_status").on(table.token,table.userId,table.orderId,table.status)]);

// ═══════════════════════════════════════════════════════════════════════════════
// 🎁 DYNAMIC PRODUCT OFFERS - Phase 2 Implementation
// ════════════════════════════════════════════════════════════════════════════════

/**
 * Product Offers Table
 * 
 * Stores quantity-based promotional offers for products.
 * 
 * Business Model:
 * - Admin creates offer: promotional price + max discounted quantity
 * - Example: Butter Roti ₹10 → ₹5 for first 5 units
 * - Applies to ALL chefs selling that product (unless chef-specific overrides added in future)
 * - One active offer per product at a time (enforced by unique constraint)
 * - Platform funds the discount (not deducted from chef payout)
 * 
 * Pricing Rules:
 * - First maxDiscountedQuantity units: use promotionalPrice
 * - Additional units: use product's regular effective selling price (with existing discount applied)
 * - No double-discounting: promotional price is absolute
 * 
 * Validation:
 * - promotionalPrice < original product price (enforced at application level)
 * - maxDiscountedQuantity >= 1
 * - validFrom <= validUntil
 * - Only one ACTIVE offer per product (enforced by unique constraint)
 */
export const productOffers = pgTable("product_offers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  
  // Offer Identity
  productId: text("product_id").notNull(),              // FK to products.id
  name: text("name").notNull(),                         // Offer name: "Weekend Special", "Flash Sale", etc.
  description: text("description"),                     // Optional: Offer description for admin
  
  // Promotional Pricing
  promotionalPrice: integer("promotional_price").notNull(),      // Rupees: ₹5 = 5
  maxDiscountedQuantity: integer("max_discounted_quantity").notNull(), // How many units at promo price
  maxOrderQuantity: integer("max_order_quantity"),               // Optional: Max qty per order (enforced at checkout)
  
  // Timeline
  validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  
  // Status
  isActive: boolean("is_active").notNull().default(false),      // Admin must explicitly activate
  
  // Redemption Limits (Platform-funded discount tracking)
  maxRedemptions: integer("max_redemptions"),                    // Optional: How many times offer can be used (e.g., 100 redemptions max)
  redemptionCount: integer("redemption_count").notNull().default(0), // Current redemption count
  
  // Audit & Tracking
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  activatedAt: timestamp("activated_at"),               // When offer was activated
  deactivatedAt: timestamp("deactivated_at"),           // When offer was deactivated/expired
  
  // Admin Context
  createdByAdminId: varchar("created_by_admin_id"),    // Admin who created offer
  notes: text("notes"),                                 // Internal admin notes
  
}, (table) => [
  // Unique constraint: only ONE ACTIVE offer per product (Phase 1 requirement)
  // Allows multiple inactive/expired offers for historical tracking
  uniqueIndex("UQ_product_offers_active_product")
    .on(table.productId, table.isActive)
    .where(sql`${table.isActive} = true`),
  
  // Indexes for common queries
  index("IDX_product_offers_product_id").on(table.productId),
  index("IDX_product_offers_active").on(table.isActive),
  index("IDX_product_offers_validity").on(table.validFrom, table.validUntil),
  index("IDX_product_offers_created").on(table.createdAt),
]);

/**
 * Offer Usages Table
 * 
 * Tracks every redemption of an offer (when order is created using offer pricing).
 * 
 * Used for:
 * - Redemption limit enforcement (maxRedemptions)
 * - Platform cost reporting (how much discount was given)
 * - Order-to-offer linkage (which offer applied to which order?)
 * - Historical audit trail
 * 
 * Note: Snapshot of offer data stored in order.items JSONB for historical accuracy
 * This table tracks the relationship for analytics/reporting
 */
export const offerUsages = pgTable("offer_usages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  
  // Relationship
  offerId: varchar("offer_id").notNull(),              // FK to productOffers.id
  orderId: varchar("order_id").notNull(),              // FK to orders.id
  productId: text("product_id").notNull(),             // Denormalized for easier querying
  
  // Offer Application Details
  orderedQuantity: integer("ordered_quantity").notNull(),        // How many units customer ordered
  discountedQuantity: integer("discounted_quantity").notNull(),  // How many at promo price (min(orderQty, maxDiscountedQty))
  regularQuantity: integer("regular_quantity").notNull(),        // How many at regular price
  
  // Pricing Snapshot (for historical accuracy)
  promotionalPrice: integer("promotional_price").notNull(),      // Snapshot of offer promo price at time of order (Rupees)
  regularPrice: integer("regular_price"),              // Snapshot of product regular price at time of order (Rupees)
  lineDiscount: integer("line_discount").notNull(),              // Platform cost: (regularPrice × regularQty) - (promoPrice × discountedQty + regularPrice × regularQty)
  lineTotal: integer("line_total").notNull(),                    // Final line total: (promoPrice × discountedQty) + (regularPrice × regularQty)
  
  // Audit
  usedAt: timestamp("used_at").notNull().defaultNow(),
}, (table) => [
  // Indexes for queries
  index("IDX_offer_usages_offer_id").on(table.offerId),
  index("IDX_offer_usages_order_id").on(table.orderId),
  index("IDX_offer_usages_product_id").on(table.productId),
  index("IDX_offer_usages_created").on(table.usedAt),
  
  // Unique: one offer per order (one product can't have two offers applied)
  uniqueIndex("UQ_offer_usages_offer_order").on(table.offerId, table.orderId),
]);

// Type exports for TypeScript
export type ProductOffer = typeof productOffers.$inferSelect;
export type InsertProductOffer = typeof productOffers.$inferInsert;

export type OfferUsage = typeof offerUsages.$inferSelect;
export type InsertOfferUsage = typeof offerUsages.$inferInsert;

// Zod validation schemas
export const insertProductOfferSchema = createInsertSchema(productOffers, {
  productId: z.string().min(1),
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  promotionalPrice: z.number().int().min(1),
  maxDiscountedQuantity: z.number().int().min(1),
  maxOrderQuantity: z.number().int().min(1).optional(),
  validFrom: z.date().or(z.string().datetime()),
  validUntil: z.date().or(z.string().datetime()),
  isActive: z.boolean().default(false),
  maxRedemptions: z.number().int().positive().optional(),
}).omit({
  id: true,
  redemptionCount: true,
  createdAt: true,
  updatedAt: true,
  activatedAt: true,
  deactivatedAt: true,
  createdByAdminId: true,
  notes: true,
});

export const updateProductOfferSchema = createInsertSchema(productOffers, {
  promotionalPrice: z.number().int().min(1),
  maxDiscountedQuantity: z.number().int().min(1),
  maxOrderQuantity: z.number().int().min(1).optional(),
  validUntil: z.date().or(z.string().datetime()),
  isActive: z.boolean(),
}).omit({
  id: true,
  productId: true,  // Cannot change product
  createdAt: true,
  updatedAt: true,
  activatedAt: true,
  deactivatedAt: true,
  createdByAdminId: true,
}).partial();

export type InsertProductOfferSchema = z.infer<typeof insertProductOfferSchema>;
export type UpdateProductOfferSchema = z.infer<typeof updateProductOfferSchema>;
