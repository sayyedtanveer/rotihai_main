CREATE TYPE "public"."admin_role" AS ENUM('super_admin', 'manager', 'viewer', 'managed');--> statement-breakpoint
CREATE TYPE "public"."delivery_log_status" AS ENUM('scheduled', 'preparing', 'prepared', 'accepted_by_delivery', 'out_for_delivery', 'delivered', 'missed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."delivery_personnel_status" AS ENUM('available', 'busy', 'offline');--> statement-breakpoint
CREATE TYPE "public"."discount_type" AS ENUM('percentage', 'fixed');--> statement-breakpoint
CREATE TYPE "public"."fulfillment_mode" AS ENUM('instant', 'preorder', 'both');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'pending_verification', 'paid', 'confirmed');--> statement-breakpoint
CREATE TYPE "public"."product_fulfillment_mode" AS ENUM('inherit', 'instant', 'preorder');--> statement-breakpoint
CREATE TYPE "public"."subscription_frequency" AS ENUM('daily', 'weekly', 'monthly');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('pending', 'active', 'paused', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "public"."transaction_type" AS ENUM('credit', 'debit', 'referral_bonus', 'referral_bonus_claimed', 'order_discount', 'referral_reversal');--> statement-breakpoint
CREATE TABLE "admin_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(255) NOT NULL,
	"value" text NOT NULL,
	"description" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "admin_settings_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" varchar(50) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" text,
	"password_hash" text NOT NULL,
	"role" "admin_role" DEFAULT 'viewer' NOT NULL,
	"last_login_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_username_unique" UNIQUE("username"),
	CONSTRAINT "admin_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "cart_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" varchar NOT NULL,
	"category_name" text NOT NULL,
	"min_order_amount" integer DEFAULT 100 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "cart_settings_category_id_unique" UNIQUE("category_id")
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"image" text NOT NULL,
	"icon_name" text NOT NULL,
	"item_count" text NOT NULL,
	"requires_delivery_slot" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 999 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checkout_quotes" (
	"id" varchar PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"input_hash" text NOT NULL,
	"data" jsonb NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chef_preorder_settings" (
	"chef_id" text PRIMARY KEY NOT NULL,
	"lunch_enabled" boolean DEFAULT false NOT NULL,
	"lunch_min_notice_hours" integer DEFAULT 24 NOT NULL,
	"dinner_enabled" boolean DEFAULT false NOT NULL,
	"dinner_min_notice_hours" integer DEFAULT 12 NOT NULL,
	"next_day_preorder_opens_at" varchar(5) DEFAULT '22:00' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chef_unavailability" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"chef_id" text NOT NULL,
	"unavailability_type" text NOT NULL,
	"leave_start_date" date,
	"leave_end_date" date,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chefs" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"description" text NOT NULL,
	"image" text NOT NULL,
	"rating" text NOT NULL,
	"review_count" integer NOT NULL,
	"category_id" text NOT NULL,
	"address" text,
	"address_building" text,
	"address_street" text,
	"address_area" text,
	"address_city" text,
	"address_pincode" text,
	"latitude" real DEFAULT 19.0728 NOT NULL,
	"longitude" real DEFAULT 72.8826 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"default_delivery_fee" integer DEFAULT 20 NOT NULL,
	"delivery_fee_per_km" integer DEFAULT 5 NOT NULL,
	"free_delivery_threshold" integer DEFAULT 200 NOT NULL,
	"max_delivery_distance_km" integer DEFAULT 5 NOT NULL,
	"service_pincodes" text[],
	"is_verified" boolean DEFAULT false NOT NULL,
	"fssai_number" text,
	"fssai_verified" boolean DEFAULT false NOT NULL,
	"chef_type" text,
	"compliance_status" text DEFAULT 'pending' NOT NULL,
	"auto_schedule_enabled" boolean DEFAULT false NOT NULL,
	"opening_time" varchar(5),
	"closing_time" varchar(5),
	"subscription_availability_status" text DEFAULT 'available' NOT NULL,
	"leave_start_date" date,
	"leave_end_date" date,
	"fulfillment_mode" "fulfillment_mode" DEFAULT 'instant' NOT NULL,
	"allow_manual_order_assignment" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupon_usages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"order_id" varchar,
	"used_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(50) NOT NULL,
	"description" text NOT NULL,
	"discount_type" "discount_type" NOT NULL,
	"discount_value" integer NOT NULL,
	"min_order_amount" integer DEFAULT 0 NOT NULL,
	"max_discount" integer,
	"usage_limit" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"per_user_limit" integer DEFAULT 1,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "custom_subscription_requests" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"customer_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"address" text NOT NULL,
	"address_building" text,
	"address_street" text,
	"address_area" text,
	"address_city" text DEFAULT 'Mumbai',
	"address_pincode" text,
	"roti_per_day" integer NOT NULL,
	"days_per_week" integer DEFAULT 7 NOT NULL,
	"delivery_days" jsonb NOT NULL,
	"duration" text NOT NULL,
	"delivery_slot_id" varchar,
	"price_per_roti" integer NOT NULL,
	"calculated_price" integer NOT NULL,
	"assigned_chef_id" varchar,
	"status" text DEFAULT 'pending_chef_assignment' NOT NULL,
	"rejection_reason" text,
	"approved_by" text,
	"approved_at" timestamp,
	"subscription_id" varchar,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_areas" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"pincodes" text[] DEFAULT ARRAY[]::text[],
	"latitude" real,
	"longitude" real,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_areas_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "delivery_partner_payouts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"min_distance" numeric(5, 2) NOT NULL,
	"max_distance" numeric(5, 2) NOT NULL,
	"payout_amount" integer NOT NULL,
	"pincode" varchar(6),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_personnel" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"password_hash" text NOT NULL,
	"status" "delivery_personnel_status" DEFAULT 'available' NOT NULL,
	"current_location" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"total_deliveries" integer DEFAULT 0 NOT NULL,
	"rating" numeric(2, 1) DEFAULT '5.0',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_login_at" timestamp,
	CONSTRAINT "delivery_personnel_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "delivery_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"min_distance" numeric(5, 2) NOT NULL,
	"max_distance" numeric(5, 2) NOT NULL,
	"price" integer NOT NULL,
	"min_order_amount" integer DEFAULT 0,
	"pincode" varchar(6),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_time_slots" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"start_time" varchar(5) NOT NULL,
	"end_time" varchar(5) NOT NULL,
	"label" varchar(100) NOT NULL,
	"capacity" integer DEFAULT 50 NOT NULL,
	"current_orders" integer DEFAULT 0 NOT NULL,
	"cutoff_hours_before" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hybrid_delivery_policy_revisions" (
	"policy_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"policy_key" varchar(150) NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"effective_at" timestamp with time zone,
	"reason" text NOT NULL,
	"config" jsonb NOT NULL,
	"updated_by" varchar NOT NULL,
	"approved_by" varchar,
	"policy_references" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hybrid_policy_revision_pk" PRIMARY KEY("kind","policy_key","version"),
	CONSTRAINT "hybrid_policy_kind_chk" CHECK ("hybrid_delivery_policy_revisions"."kind" in ('businessType', 'customerPricing', 'hotelPayout', 'riderFunding', 'vendor')),
	CONSTRAINT "hybrid_policy_status_chk" CHECK ("hybrid_delivery_policy_revisions"."status" in ('draft', 'approved', 'disabled')),
	CONSTRAINT "hybrid_policy_version_chk" CHECK ("hybrid_delivery_policy_revisions"."version" > 0),
	CONSTRAINT "hybrid_policy_approver_chk" CHECK (("hybrid_delivery_policy_revisions"."status" = 'approved' and "hybrid_delivery_policy_revisions"."approved_by" is not null and "hybrid_delivery_policy_revisions"."effective_at" is not null) or ("hybrid_delivery_policy_revisions"."status" <> 'approved' and "hybrid_delivery_policy_revisions"."approved_by" is null)),
	CONSTRAINT "hybrid_policy_config_chk" CHECK (jsonb_typeof("hybrid_delivery_policy_revisions"."config") = 'object' and ("hybrid_delivery_policy_revisions"."policy_references" is null or jsonb_typeof("hybrid_delivery_policy_revisions"."policy_references") = 'object')),
	CONSTRAINT "hybrid_policy_reason_chk" CHECK (length(btrim("hybrid_delivery_policy_revisions"."reason")) between 1 and 500),
	CONSTRAINT "hybrid_policy_key_chk" CHECK (length(btrim("hybrid_delivery_policy_revisions"."policy_key")) > 0 and ("hybrid_delivery_policy_revisions"."kind" not in ('customerPricing', 'riderFunding') or "hybrid_delivery_policy_revisions"."policy_key" = 'default'))
);
--> statement-breakpoint
CREATE TABLE "mobile_push_deliveries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"user_id" varchar NOT NULL,
	"order_id" varchar NOT NULL,
	"status" text NOT NULL,
	"payload" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"next_attempt" timestamp with time zone DEFAULT now() NOT NULL,
	"ticket" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mobile_push_devices" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" varchar NOT NULL,
	"platform" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_subscribers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"subscribed_at" timestamp DEFAULT now() NOT NULL,
	"unsubscribed_at" timestamp,
	CONSTRAINT "newsletter_subscribers_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "offer_usages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" varchar NOT NULL,
	"order_id" varchar NOT NULL,
	"product_id" text NOT NULL,
	"ordered_quantity" integer NOT NULL,
	"discounted_quantity" integer NOT NULL,
	"regular_quantity" integer NOT NULL,
	"promotional_price" integer NOT NULL,
	"regular_price" integer,
	"line_discount" integer NOT NULL,
	"line_total" integer NOT NULL,
	"used_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"billing_snapshot" jsonb,
	"billing_quote_id" varchar,
	"billing_idempotency_key" text,
	"billing_request_hash" text,
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar,
	"customer_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"address" text NOT NULL,
	"address_building" text,
	"address_street" text,
	"address_area" text,
	"address_city" text,
	"address_pincode" text,
	"items" jsonb NOT NULL,
	"subtotal" numeric(14, 2) NOT NULL,
	"delivery_fee" numeric(14, 2) NOT NULL,
	"discount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"platform_fee" numeric(14, 2) DEFAULT 0 NOT NULL,
	"coupon_code" varchar(50),
	"referral_code" varchar(20),
	"wallet_amount_used" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requires_chef_confirmation" boolean DEFAULT false NOT NULL,
	"payment_status" "payment_status" DEFAULT 'pending' NOT NULL,
	"payment_qr_shown" boolean DEFAULT false NOT NULL,
	"chef_id" text,
	"chef_name" text,
	"is_reassigned" boolean DEFAULT false NOT NULL,
	"category_id" varchar,
	"category_name" text,
	"delivery_time" text,
	"delivery_date" text,
	"delivery_slot_id" varchar,
	"approved_by" text,
	"rejected_at" timestamp,
	"approved_at" timestamp,
	"rejected_by" text,
	"rejection_reason" text,
	"assigned_to" text,
	"delivery_person_name" text,
	"delivery_person_phone" text,
	"assigned_at" timestamp,
	"prepared_at" timestamp with time zone,
	"delivery_accepted_at" timestamp with time zone,
	"delivery_instructions" text,
	"picked_up_at" timestamp,
	"delivered_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp DEFAULT now() + interval '30 minutes' NOT NULL,
	"pending_checkout_id" varchar,
	"payment_verification_key" varchar(100),
	"expected_payer_phone" varchar(20),
	"payment_source" varchar(50),
	"gpay_transaction_id" varchar(100),
	"phone_match" boolean,
	"amount_match" boolean,
	"reference_match" boolean,
	"payment_verified_by" varchar(50),
	"verification_attempts" integer DEFAULT 0 NOT NULL,
	"distance" numeric(5, 2),
	"delivery_partner_payout" integer,
	CONSTRAINT "orders_billing_quote_id_unique" UNIQUE("billing_quote_id"),
	CONSTRAINT "orders_billing_idempotency_key_unique" UNIQUE("billing_idempotency_key"),
	CONSTRAINT "orders_pending_checkout_id_unique" UNIQUE("pending_checkout_id"),
	CONSTRAINT "orders_gpay_transaction_id_unique" UNIQUE("gpay_transaction_id")
);
--> statement-breakpoint
CREATE TABLE "partner_users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chef_id" text NOT NULL,
	"username" varchar(50) NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"profile_picture_url" text,
	"last_login_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "partner_users_chef_id_unique" UNIQUE("chef_id"),
	CONSTRAINT "partner_users_username_unique" UNIQUE("username"),
	CONSTRAINT "partner_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "payment_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"merchant_phone" varchar(20) NOT NULL,
	"merchant_name" varchar(255) NOT NULL,
	"upi_id" varchar(100),
	"support_phone" varchar(20),
	"platform_fee_enabled" boolean DEFAULT false NOT NULL,
	"platform_fee_below_100" integer DEFAULT 0 NOT NULL,
	"platform_fee_below_200" integer DEFAULT 0 NOT NULL,
	"platform_fee_above_200" integer DEFAULT 0 NOT NULL,
	"platform_fee_waiver_threshold" integer DEFAULT 200 NOT NULL,
	"enable_road_distance_multiplier" boolean DEFAULT true NOT NULL,
	"road_distance_multiplier" numeric(3, 2) DEFAULT '1.50' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_verification_log" (
	"id" varchar(100) PRIMARY KEY NOT NULL,
	"order_id" varchar NOT NULL,
	"check_attempt_number" integer NOT NULL,
	"expected_phone" varchar(20),
	"actual_phone" varchar(20),
	"phone_match" boolean,
	"expected_amount" numeric(14, 2),
	"actual_amount" numeric(14, 2),
	"amount_match" boolean,
	"expected_reference" varchar(100),
	"actual_reference" varchar(100),
	"reference_match" boolean,
	"verification_status" varchar(50),
	"failure_reason" varchar(500),
	"gpay_transaction_id" varchar(100),
	"checked_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_transactions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chef_id" text NOT NULL,
	"order_id" varchar NOT NULL,
	"amount" integer NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"payment_method" varchar(50),
	"transaction_id" varchar,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"paid_at" timestamp,
	"failed_at" timestamp,
	"failure_reason" text
);
--> statement-breakpoint
CREATE TABLE "pending_broadcasts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" varchar NOT NULL,
	"recipient_type" varchar(20) NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"payload" jsonb NOT NULL,
	"is_delivered" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pending_checkouts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar,
	"phone" varchar(20) NOT NULL,
	"customer_name" varchar(255) NOT NULL,
	"email" varchar(255),
	"address" text,
	"address_building" varchar(255),
	"address_street" varchar(255),
	"address_area" varchar(255),
	"address_city" varchar(100) DEFAULT 'Mumbai',
	"address_pincode" varchar(10),
	"items" jsonb NOT NULL,
	"subtotal" numeric(10, 2) NOT NULL,
	"delivery_fee" numeric(10, 2) NOT NULL,
	"discount" numeric(10, 2) DEFAULT '0',
	"total" numeric(10, 2) NOT NULL,
	"chef_id" varchar,
	"category_id" varchar,
	"category_name" varchar(255),
	"customer_latitude" numeric(10, 6),
	"customer_longitude" numeric(10, 6),
	"coupon_code" varchar(50),
	"referral_code" varchar(50),
	"wallet_amount_used" numeric(10, 2) DEFAULT '0',
	"bonus_used_at_checkout" numeric(10, 2) DEFAULT '0',
	"delivery_slot_id" varchar,
	"delivery_time" varchar(100),
	"delivery_date" varchar(10),
	"expires_at" timestamp DEFAULT now() + interval '15 minutes' NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"order_id" varchar
);
--> statement-breakpoint
CREATE TABLE "product_offers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"promotional_price" integer NOT NULL,
	"max_discounted_quantity" integer NOT NULL,
	"max_order_quantity" integer,
	"valid_from" timestamp with time zone NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"max_redemptions" integer,
	"redemption_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"activated_at" timestamp,
	"deactivated_at" timestamp,
	"created_by_admin_id" varchar,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"product_id" text NOT NULL,
	"name" varchar(100) NOT NULL,
	"display_name" varchar(100),
	"description" text,
	"hotel_price" integer,
	"price" integer NOT NULL,
	"margin_percent" numeric(5, 2),
	"is_available" boolean DEFAULT true NOT NULL,
	"stock_quantity" integer DEFAULT 100 NOT NULL,
	"low_stock_threshold" integer DEFAULT 20 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"hotel_price" integer DEFAULT 0 NOT NULL,
	"price" integer NOT NULL,
	"image" text,
	"rating" numeric(2, 1) DEFAULT '4.5' NOT NULL,
	"review_count" integer DEFAULT 0 NOT NULL,
	"is_veg" boolean DEFAULT true NOT NULL,
	"is_customizable" boolean DEFAULT false NOT NULL,
	"stock_quantity" integer DEFAULT 100 NOT NULL,
	"low_stock_threshold" integer DEFAULT 20 NOT NULL,
	"is_available" boolean DEFAULT true NOT NULL,
	"category_id" varchar NOT NULL,
	"chef_id" text,
	"offer_percentage" integer DEFAULT 0 NOT NULL,
	"margin_percent" numeric(5, 2) DEFAULT '0',
	"section" text,
	"section_order" integer DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"fulfillment_mode" "product_fulfillment_mode" DEFAULT 'inherit' NOT NULL,
	"catalog_metadata" jsonb,
	"has_variants" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "promotional_banners" (
	"id" varchar PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"subtitle" text NOT NULL,
	"button_text" text NOT NULL,
	"gradient_from" varchar(50) DEFAULT 'orange-600' NOT NULL,
	"gradient_via" varchar(50) DEFAULT 'amber-600' NOT NULL,
	"gradient_to" varchar(50) DEFAULT 'yellow-600' NOT NULL,
	"emoji_1" varchar(10) DEFAULT '🍽️' NOT NULL,
	"emoji_2" varchar(10) DEFAULT '🥘' NOT NULL,
	"emoji_3" varchar(10) DEFAULT '🍛' NOT NULL,
	"action_type" varchar(50) DEFAULT 'subscription' NOT NULL,
	"action_value" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"user_type" varchar(50) NOT NULL,
	"device_type" varchar(50) DEFAULT 'web',
	"endpoint" text,
	"subscription" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_activated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_rewards" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"referrer_bonus" integer DEFAULT 50 NOT NULL,
	"referred_bonus" integer DEFAULT 50 NOT NULL,
	"min_order_amount" integer DEFAULT 0 NOT NULL,
	"max_bonus_usage_per_order" integer DEFAULT 10,
	"max_referrals_per_month" integer DEFAULT 10,
	"max_earnings_per_month" integer DEFAULT 500,
	"expiry_days" integer DEFAULT 30,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"referrer_id" varchar NOT NULL,
	"referred_id" varchar NOT NULL,
	"referral_code" varchar(20) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"referrer_bonus" integer DEFAULT 0 NOT NULL,
	"referred_bonus" integer DEFAULT 0 NOT NULL,
	"referred_order_completed" boolean DEFAULT false NOT NULL,
	"first_order_id" varchar,
	"expires_at" timestamp,
	"admin_note" text,
	"fraud_flag" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "roti_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"morning_block_start_time" varchar(5) DEFAULT '08:00' NOT NULL,
	"morning_block_end_time" varchar(5) DEFAULT '11:00' NOT NULL,
	"last_order_time" varchar(5) DEFAULT '23:00' NOT NULL,
	"block_message" text DEFAULT 'Roti orders are not available from 8 AM to 11 AM. Please order before 11 PM for next morning delivery.' NOT NULL,
	"prepare_window_hours" integer DEFAULT 2 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"sid" varchar PRIMARY KEY NOT NULL,
	"sess" jsonb NOT NULL,
	"expire" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_delivery_logs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" varchar NOT NULL,
	"date" timestamp NOT NULL,
	"time" text DEFAULT '09:00' NOT NULL,
	"status" "delivery_log_status" DEFAULT 'scheduled' NOT NULL,
	"delivery_person_id" varchar,
	"notes" text,
	"skip_reason" text,
	"chef_override_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_plans" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"category_id" varchar NOT NULL,
	"section_name" text DEFAULT 'General' NOT NULL,
	"section_order" integer DEFAULT 0 NOT NULL,
	"frequency" "subscription_frequency" NOT NULL,
	"price" integer NOT NULL,
	"delivery_days" jsonb NOT NULL,
	"items" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"plan_id" varchar NOT NULL,
	"chef_id" text,
	"chef_assigned_at" timestamp DEFAULT null,
	"delivery_slot_id" varchar,
	"customer_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"address" text NOT NULL,
	"status" "subscription_status" DEFAULT 'active' NOT NULL,
	"start_date" timestamp NOT NULL,
	"end_date" timestamp,
	"next_delivery_date" timestamp NOT NULL,
	"next_delivery_time" text DEFAULT '09:00',
	"custom_items" jsonb,
	"remaining_deliveries" integer DEFAULT 30 NOT NULL,
	"total_deliveries" integer DEFAULT 30 NOT NULL,
	"is_paid" boolean DEFAULT false NOT NULL,
	"payment_transaction_id" text,
	"original_price" integer,
	"discount_amount" integer DEFAULT 0,
	"wallet_amount_used" integer DEFAULT 0,
	"coupon_code" text,
	"coupon_discount" integer DEFAULT 0,
	"final_amount" integer,
	"payment_notes" text,
	"last_delivery_date" timestamp,
	"delivery_history" jsonb DEFAULT '[]'::jsonb,
	"pause_start_date" timestamp,
	"pause_resume_date" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"phone" varchar(20) NOT NULL,
	"email" varchar(255),
	"address" text,
	"address_building" text,
	"address_street" text,
	"address_area" text,
	"address_city" text,
	"address_pincode" text,
	"address_landmark" text,
	"location_source" text,
	"location_precision" text,
	"location_confirmed" boolean DEFAULT false NOT NULL,
	"location_confirmed_at" timestamp with time zone,
	"password_hash" text NOT NULL,
	"referral_code" varchar(20),
	"wallet_balance" numeric(14, 2) DEFAULT 0 NOT NULL,
	"last_login_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"latitude" real,
	"longitude" real,
	CONSTRAINT "users_referral_code_unique" UNIQUE("referral_code")
);
--> statement-breakpoint
CREATE TABLE "visitors" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar,
	"session_id" varchar,
	"page" text,
	"user_agent" text,
	"ip_address" text,
	"referrer" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"max_usage_per_order" integer DEFAULT 10 NOT NULL,
	"min_order_amount" integer DEFAULT 0 NOT NULL,
	"referrer_bonus" integer DEFAULT 100 NOT NULL,
	"referred_bonus" integer DEFAULT 50 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_transactions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"type" "transaction_type" NOT NULL,
	"description" text NOT NULL,
	"reference_id" varchar,
	"reference_type" varchar(50),
	"balance_before" numeric(14, 2) NOT NULL,
	"balance_after" numeric(14, 2) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chef_preorder_settings" ADD CONSTRAINT "chef_preorder_settings_chef_id_chefs_id_fk" FOREIGN KEY ("chef_id") REFERENCES "public"."chefs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chef_unavailability" ADD CONSTRAINT "chef_unavailability_chef_id_chefs_id_fk" FOREIGN KEY ("chef_id") REFERENCES "public"."chefs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_chef_unavailability_chef_id" ON "chef_unavailability" USING btree ("chef_id");--> statement-breakpoint
CREATE INDEX "idx_chef_unavailability_created" ON "chef_unavailability" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "IDX_coupon_usages_coupon_user" ON "coupon_usages" USING btree ("coupon_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hybrid_policy_identity_version_uq" ON "hybrid_delivery_policy_revisions" USING btree ("policy_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_push_deliveries_device_order_status" ON "mobile_push_deliveries" USING btree ("token","user_id","order_id","status");--> statement-breakpoint
CREATE INDEX "mobile_push_devices_owner" ON "mobile_push_devices" USING btree ("user_id","active");--> statement-breakpoint
CREATE INDEX "IDX_offer_usages_offer_id" ON "offer_usages" USING btree ("offer_id");--> statement-breakpoint
CREATE INDEX "IDX_offer_usages_order_id" ON "offer_usages" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "IDX_offer_usages_product_id" ON "offer_usages" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "IDX_offer_usages_created" ON "offer_usages" USING btree ("used_at");--> statement-breakpoint
CREATE UNIQUE INDEX "UQ_offer_usages_offer_order" ON "offer_usages" USING btree ("offer_id","order_id");--> statement-breakpoint
CREATE INDEX "IDX_payout_chef" ON "payout_transactions" USING btree ("chef_id");--> statement-breakpoint
CREATE INDEX "IDX_payout_order" ON "payout_transactions" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "IDX_payout_status" ON "payout_transactions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "IDX_payout_created" ON "payout_transactions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "IDX_pending_broadcasts_recipient" ON "pending_broadcasts" USING btree ("recipient_id","recipient_type","is_delivered");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_phone" ON "pending_checkouts" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_user" ON "pending_checkouts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_status" ON "pending_checkouts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_created" ON "pending_checkouts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_order" ON "pending_checkouts" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_deleted" ON "pending_checkouts" USING btree ("is_deleted");--> statement-breakpoint
CREATE INDEX "IDX_pending_checkouts_expires" ON "pending_checkouts" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "UQ_product_offers_active_product" ON "product_offers" USING btree ("product_id","is_active") WHERE "product_offers"."is_active" = true;--> statement-breakpoint
CREATE INDEX "IDX_product_offers_product_id" ON "product_offers" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "IDX_product_offers_active" ON "product_offers" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "IDX_product_offers_validity" ON "product_offers" USING btree ("valid_from","valid_until");--> statement-breakpoint
CREATE INDEX "IDX_product_offers_created" ON "product_offers" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "unique_variant_name_per_product" ON "product_variants" USING btree ("product_id","name");--> statement-breakpoint
CREATE INDEX "idx_product_variants_product_id" ON "product_variants" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "idx_product_variants_active" ON "product_variants" USING btree ("product_id","is_active");--> statement-breakpoint
CREATE INDEX "idx_product_variants_created" ON "product_variants" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_push_subscriptions_user" ON "push_subscriptions" USING btree ("user_id","user_type");--> statement-breakpoint
CREATE INDEX "idx_push_subscriptions_active" ON "push_subscriptions" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "idx_push_subscriptions_endpoint" ON "push_subscriptions" USING btree ("endpoint");--> statement-breakpoint
CREATE INDEX "IDX_referrals_referrer" ON "referrals" USING btree ("referrer_id","status");--> statement-breakpoint
CREATE INDEX "IDX_referrals_referred" ON "referrals" USING btree ("referred_id");--> statement-breakpoint
CREATE INDEX "IDX_referrals_expires" ON "referrals" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "IDX_session_expire" ON "sessions" USING btree ("expire");--> statement-breakpoint
CREATE INDEX "IDX_wallet_user_created" ON "wallet_transactions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "UQ_wallet_user_reference_type" ON "wallet_transactions" USING btree ("user_id","reference_id","type");