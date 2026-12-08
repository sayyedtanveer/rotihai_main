-- Plain PostgreSQL. Run this entire file through the SQL editor on a NEW, EMPTY database.
-- Replace REPLACE_WITH_DATABASE_NAME in the guard with that database's exact name.
BEGIN;
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';

DO $install_guard$
DECLARE expected_database constant text := 'REPLACE_WITH_DATABASE_NAME';
BEGIN
  IF expected_database='REPLACE_WITH_' || 'DATABASE_NAME' OR current_database()<>expected_database THEN
    RAISE EXCEPTION 'Set the exact database name in the guard. Connected database is %.',current_database();
  END IF;
  IF current_setting('server_version_num')::integer<150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S'))
    OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname='public' AND t.typtype IN ('e','d','r','m','c'))
    OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public') THEN
    RAISE EXCEPTION 'The public schema is in use. Run 00_CHECK_TARGET.sql and review outstanding migration files.';
  END IF;
END $install_guard$;

-- Source: BASE_SCHEMA.sql
SET LOCAL search_path=public,pg_catalog;
-- Generated from shared/schema.ts with drizzle-kit export. Schema only.
CREATE TYPE "public"."admin_role" AS ENUM('super_admin', 'manager', 'viewer');
CREATE TYPE "public"."delivery_log_status" AS ENUM('scheduled', 'preparing', 'prepared', 'accepted_by_delivery', 'out_for_delivery', 'delivered', 'missed', 'skipped');
CREATE TYPE "public"."delivery_personnel_status" AS ENUM('available', 'busy', 'offline');
CREATE TYPE "public"."discount_type" AS ENUM('percentage', 'fixed');
CREATE TYPE "public"."fulfillment_mode" AS ENUM('instant', 'preorder', 'both');
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'pending_verification', 'paid', 'confirmed');
CREATE TYPE "public"."product_fulfillment_mode" AS ENUM('inherit', 'instant', 'preorder');
CREATE TYPE "public"."subscription_frequency" AS ENUM('daily', 'weekly', 'monthly');
CREATE TYPE "public"."subscription_status" AS ENUM('pending', 'active', 'paused', 'cancelled', 'expired');
CREATE TYPE "public"."transaction_type" AS ENUM('credit', 'debit', 'referral_bonus', 'referral_bonus_claimed', 'order_discount', 'referral_reversal');
CREATE TABLE "admin_settings" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(255) NOT NULL,
	"value" text NOT NULL,
	"description" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "admin_settings_key_unique" UNIQUE("key")
);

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

CREATE TABLE "checkout_quotes" (
	"id" varchar PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"input_hash" text NOT NULL,
	"data" jsonb NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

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

CREATE TABLE "chef_unavailability" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"chef_id" text NOT NULL,
	"unavailability_type" text NOT NULL,
	"leave_start_date" date,
	"leave_end_date" date,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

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

CREATE TABLE "coupon_usages" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" varchar NOT NULL,
	"user_id" varchar NOT NULL,
	"order_id" varchar,
	"used_at" timestamp DEFAULT now() NOT NULL
);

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

CREATE TABLE "mobile_push_devices" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" varchar NOT NULL,
	"platform" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "newsletter_subscribers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"subscribed_at" timestamp DEFAULT now() NOT NULL,
	"unsubscribed_at" timestamp,
	CONSTRAINT "newsletter_subscribers_email_unique" UNIQUE("email")
);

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

CREATE TABLE "pending_broadcasts" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" varchar NOT NULL,
	"recipient_type" varchar(20) NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"payload" jsonb NOT NULL,
	"is_delivered" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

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

CREATE TABLE "sessions" (
	"sid" varchar PRIMARY KEY NOT NULL,
	"sess" jsonb NOT NULL,
	"expire" timestamp NOT NULL
);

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

ALTER TABLE "chef_preorder_settings" ADD CONSTRAINT "chef_preorder_settings_chef_id_chefs_id_fk" FOREIGN KEY ("chef_id") REFERENCES "public"."chefs"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "chef_unavailability" ADD CONSTRAINT "chef_unavailability_chef_id_chefs_id_fk" FOREIGN KEY ("chef_id") REFERENCES "public"."chefs"("id") ON DELETE no action ON UPDATE no action;
CREATE INDEX "idx_chef_unavailability_chef_id" ON "chef_unavailability" USING btree ("chef_id");
CREATE INDEX "idx_chef_unavailability_created" ON "chef_unavailability" USING btree ("created_at");
CREATE INDEX "IDX_coupon_usages_coupon_user" ON "coupon_usages" USING btree ("coupon_id","user_id");
CREATE UNIQUE INDEX "hybrid_policy_identity_version_uq" ON "hybrid_delivery_policy_revisions" USING btree ("policy_id","version");
CREATE UNIQUE INDEX "mobile_push_deliveries_device_order_status" ON "mobile_push_deliveries" USING btree ("token","user_id","order_id","status");
CREATE INDEX "mobile_push_devices_owner" ON "mobile_push_devices" USING btree ("user_id","active");
CREATE INDEX "IDX_offer_usages_offer_id" ON "offer_usages" USING btree ("offer_id");
CREATE INDEX "IDX_offer_usages_order_id" ON "offer_usages" USING btree ("order_id");
CREATE INDEX "IDX_offer_usages_product_id" ON "offer_usages" USING btree ("product_id");
CREATE INDEX "IDX_offer_usages_created" ON "offer_usages" USING btree ("used_at");
CREATE UNIQUE INDEX "UQ_offer_usages_offer_order" ON "offer_usages" USING btree ("offer_id","order_id");
CREATE INDEX "IDX_payout_chef" ON "payout_transactions" USING btree ("chef_id");
CREATE INDEX "IDX_payout_order" ON "payout_transactions" USING btree ("order_id");
CREATE INDEX "IDX_payout_status" ON "payout_transactions" USING btree ("status");
CREATE INDEX "IDX_payout_created" ON "payout_transactions" USING btree ("created_at");
CREATE INDEX "IDX_pending_broadcasts_recipient" ON "pending_broadcasts" USING btree ("recipient_id","recipient_type","is_delivered");
CREATE INDEX "IDX_pending_checkouts_phone" ON "pending_checkouts" USING btree ("phone");
CREATE INDEX "IDX_pending_checkouts_user" ON "pending_checkouts" USING btree ("user_id");
CREATE INDEX "IDX_pending_checkouts_status" ON "pending_checkouts" USING btree ("status");
CREATE INDEX "IDX_pending_checkouts_created" ON "pending_checkouts" USING btree ("created_at");
CREATE INDEX "IDX_pending_checkouts_order" ON "pending_checkouts" USING btree ("order_id");
CREATE INDEX "IDX_pending_checkouts_deleted" ON "pending_checkouts" USING btree ("is_deleted");
CREATE INDEX "IDX_pending_checkouts_expires" ON "pending_checkouts" USING btree ("expires_at");
CREATE UNIQUE INDEX "UQ_product_offers_active_product" ON "product_offers" USING btree ("product_id","is_active") WHERE "product_offers"."is_active" = true;
CREATE INDEX "IDX_product_offers_product_id" ON "product_offers" USING btree ("product_id");
CREATE INDEX "IDX_product_offers_active" ON "product_offers" USING btree ("is_active");
CREATE INDEX "IDX_product_offers_validity" ON "product_offers" USING btree ("valid_from","valid_until");
CREATE INDEX "IDX_product_offers_created" ON "product_offers" USING btree ("created_at");
CREATE UNIQUE INDEX "unique_variant_name_per_product" ON "product_variants" USING btree ("product_id","name");
CREATE INDEX "idx_product_variants_product_id" ON "product_variants" USING btree ("product_id");
CREATE INDEX "idx_product_variants_active" ON "product_variants" USING btree ("product_id","is_active");
CREATE INDEX "idx_product_variants_created" ON "product_variants" USING btree ("created_at");
CREATE INDEX "idx_push_subscriptions_user" ON "push_subscriptions" USING btree ("user_id","user_type");
CREATE INDEX "idx_push_subscriptions_active" ON "push_subscriptions" USING btree ("is_active");
CREATE INDEX "idx_push_subscriptions_endpoint" ON "push_subscriptions" USING btree ("endpoint");
CREATE INDEX "IDX_referrals_referrer" ON "referrals" USING btree ("referrer_id","status");
CREATE INDEX "IDX_referrals_referred" ON "referrals" USING btree ("referred_id");
CREATE INDEX "IDX_referrals_expires" ON "referrals" USING btree ("expires_at");
CREATE INDEX "IDX_session_expire" ON "sessions" USING btree ("expire");
CREATE INDEX "IDX_wallet_user_created" ON "wallet_transactions" USING btree ("user_id","created_at");
CREATE UNIQUE INDEX "UQ_wallet_user_reference_type" ON "wallet_transactions" USING btree ("user_id","reference_id","type");

-- Source: 20261124_01_chef_preparation.sql
SET LOCAL search_path=public,pg_catalog;
-- Review-only. The existing domain stores one occurrence per subscription/day.

-- Abort if historical duplicates exist. Resolve each conflicting row with operations first.
CREATE UNIQUE INDEX subscription_delivery_one_per_service_day
  ON subscription_delivery_logs (subscription_id, (date::date));
CREATE TABLE chef_preparation_outbox (
  occurrence_id varchar NOT NULL,
  status text NOT NULL CHECK (status IN ('preparing','prepared')),
  chef_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  PRIMARY KEY (occurrence_id,status)
);
CREATE INDEX chef_preparation_pending ON chef_preparation_outbox(created_at) WHERE delivered_at IS NULL;

-- Source: 20261124_02_chef_push.sql
SET LOCAL search_path=public,pg_catalog;
-- Review-only. Run after 20261124_01_chef_preparation.sql.

CREATE TABLE chef_push_devices (
  id uuid PRIMARY KEY,
  partner_id varchar NOT NULL,
  chef_id text NOT NULL,
  project_id uuid NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','ios')),
  token_ciphertext text NOT NULL,
  token_fingerprint text NOT NULL,
  revocation_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  active_until timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX chef_push_token_active ON chef_push_devices(project_id,token_fingerprint) WHERE revoked_at IS NULL;
CREATE INDEX chef_push_device_owner ON chef_push_devices(project_id,chef_id,active_until) WHERE revoked_at IS NULL;
CREATE TABLE chef_push_events (
  id bigserial PRIMARY KEY,
  source_id varchar NOT NULL,
  revision bigint NOT NULL,
  chef_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('new','cancelled','assigned','refresh','subscription_assigned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source_id,revision,chef_id,kind)
);
CREATE INDEX chef_push_recent_events ON chef_push_events(created_at);
CREATE TABLE chef_push_deliveries (
  event_id bigint NOT NULL REFERENCES chef_push_events(id),
  device_id uuid NOT NULL REFERENCES chef_push_devices(id),
  state text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt timestamptz NOT NULL DEFAULT now(),
  ticket text,
  last_error text,
  PRIMARY KEY(event_id,device_id)
);
CREATE INDEX chef_push_due ON chef_push_deliveries(next_attempt) WHERE state IN ('queued','receipt');
ALTER TABLE orders ADD COLUMN chef_push_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE subscription_delivery_logs ADD COLUMN chef_push_revision bigint NOT NULL DEFAULT 0;

-- Capture from the authoritative write. Failed business transactions leave no events.
CREATE FUNCTION capture_chef_order_push() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_actionable boolean := false; moved boolean := false; new_actionable boolean;
BEGIN
  new_actionable:=NEW.status='confirmed' AND NEW.payment_status='confirmed' AND NEW.chef_id IS NOT NULL;
  IF TG_OP='UPDATE' THEN
    IF ROW(NEW.status,NEW.payment_status,NEW.chef_id) IS NOT DISTINCT FROM ROW(OLD.status,OLD.payment_status,OLD.chef_id) THEN RETURN NEW; END IF;
    NEW.chef_push_revision:=OLD.chef_push_revision+1;
    old_actionable:=OLD.status='confirmed' AND OLD.payment_status='confirmed' AND OLD.chef_id IS NOT NULL;
    moved:=NEW.chef_id IS DISTINCT FROM OLD.chef_id;
    IF moved AND OLD.chef_id IS NOT NULL THEN
      INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,OLD.chef_id,'refresh');
    END IF;
  END IF;
  IF new_actionable AND (NOT old_actionable OR moved) THEN
    INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,NEW.chef_id,CASE WHEN moved THEN 'assigned' ELSE 'new' END);
  ELSIF TG_OP='UPDATE' AND NEW.status='cancelled' AND NEW.chef_id IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,NEW.chef_id,'cancelled');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER chef_order_push_capture BEFORE INSERT OR UPDATE OF status,payment_status,chef_id
ON orders FOR EACH ROW EXECUTE FUNCTION capture_chef_order_push();

-- Existing admin action establishes the reassigned occurrence. No scheduled-event inference.
CREATE FUNCTION capture_chef_subscription_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.chef_override_id,NEW.status,NEW.skip_reason) IS NOT DISTINCT FROM ROW(OLD.chef_override_id,OLD.status,OLD.skip_reason) THEN RETURN NEW; END IF;
  NEW.chef_push_revision:=OLD.chef_push_revision+1;
  IF NEW.chef_override_id IS NOT NULL AND NEW.chef_override_id IS DISTINCT FROM OLD.chef_override_id
    AND NEW.status='scheduled' AND NEW.skip_reason IS NULL THEN
    INSERT INTO chef_push_events(source_id,revision,chef_id,kind) VALUES(NEW.id,NEW.chef_push_revision,NEW.chef_override_id,'subscription_assigned');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER chef_subscription_push_capture BEFORE UPDATE OF chef_override_id,status,skip_reason
ON subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION capture_chef_subscription_push();

-- Source: 00_CURRENT_SCHEMA_INSPECTION.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name, current_user AS review_role,
  current_setting('server_version') AS postgres_version, 'public' AS schema_name;
SELECT t.name AS relation, r.relkind, pg_get_userbyid(r.relowner) AS owner, r.relrowsecurity AS has_rls
FROM unnest(ARRAY['admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts']) AS t(name)
LEFT JOIN pg_class r ON r.oid=to_regclass(format('public.%I',t.name)) ORDER BY t.name;

SELECT r.relname AS table_name, a.attname AS column_name, format_type(a.atttypid,a.atttypmod) AS type,
  a.attnotnull, pg_get_expr(d.adbin,d.adrelid) AS column_default
FROM pg_class r JOIN pg_attribute a ON a.attrelid=r.oid
LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
  AND a.attnum>0 AND NOT a.attisdropped ORDER BY r.relname,a.attnum;

SELECT r.relname AS table_name, c.conname, c.contype, c.convalidated, c.condeferrable,
  c.condeferred, pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') ORDER BY r.relname,c.conname;

SELECT r.relname AS table_name, x.relname AS index_name, i.indisready, i.indisvalid, pg_get_indexdef(x.oid) AS definition
FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') ORDER BY r.relname,x.relname;

SELECT r.relname AS table_name,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t JOIN pg_class r ON r.oid=t.tgrelid
WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('admin_users', 'categories', 'chefs', 'products', 'product_variants', 'orders', 'delivery_personnel', 'delivery_settings', 'delivery_partner_payouts', 'payout_transactions', 'subscriptions', 'subscription_plans', 'subscription_delivery_logs', 'pending_broadcasts', 'push_subscriptions', 'payment_settings', 'payment_verification_log', 'users', 'wallet_transactions', 'checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') AND NOT t.tgisinternal ORDER BY r.relname,t.tgname;

SELECT p.proname,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
WHERE p.pronamespace='public'::regnamespace AND p.pronargs=0 AND p.prokind='f' AND p.proname IN ('protect_order_bill', 'reject_hybrid_delivery_policy_revision_changes', 'protect_hybrid_delivery_execution', 'protect_hybrid_delivery_event', 'reject_hybrid_delivery_truncate', 'protect_hybrid_delivery_order', 'require_hybrid_delivery_execution', 'protect_managed_legacy_chef_payout', 'protect_subscription_rider_history', 'guard_subscription_rider_completion', 'verify_subscription_rider_event') ORDER BY p.proname;

SELECT t.typname,e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
WHERE t.typnamespace='public'::regnamespace AND t.typname IN ('payment_status','delivery_personnel_status','delivery_log_status','fulfillment_mode','subscription_status')
ORDER BY t.typname,e.enumsortorder;

SELECT table_schema,table_name FROM information_schema.tables WHERE table_name IN ('__drizzle_migrations','schema_migrations')
ORDER BY table_schema,table_name;
DO $journal$
DECLARE item record; amount bigint;
BEGIN
  FOR item IN SELECT table_schema,table_name FROM information_schema.tables
      WHERE table_type='BASE TABLE' AND table_name IN ('__drizzle_migrations','schema_migrations') LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I',item.table_schema,item.table_name) INTO amount;
    RAISE NOTICE 'Migration journal %.% contains % rows. Manually applied DDL may be absent.',item.table_schema,item.table_name,amount;
  END LOOP;
END;
$journal$;
-- The Drizzle journal uses id/hash/created_at. Execute the applicable read-only query separately if the table exists.
-- SELECT id,hash,created_at FROM drizzle.__drizzle_migrations ORDER BY id;
-- SELECT id,hash,created_at FROM public.__drizzle_migrations ORDER BY id;

-- Source: 01_PRE_MIGRATION_CHECKS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name, current_user AS review_role,
  current_setting('server_version') AS postgres_version, 'public' AS schema_name;
-- Check types of existing application objects which these migrations reuse.
DO $baseline$
DECLARE missing text;
BEGIN
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required by the migration checks';
  END IF;
  WITH expected(relation_name, column_name, type_name) AS (VALUES
    ('admin_users', 'id', 'varchar'),
    ('categories', 'id', 'varchar'),
    ('chefs', 'id', 'text'),
    ('chefs', 'chef_type', 'text'),
    ('chefs', 'category_id', 'text'),
    ('chefs', 'free_delivery_threshold', 'integer'),
    ('chefs', 'max_delivery_distance_km', 'integer'),
    ('chefs', 'fulfillment_mode', 'public.fulfillment_mode'),
    ('products', 'id', 'text'),
    ('products', 'hotel_price', 'integer'),
    ('product_variants', 'id', 'text'),
    ('product_variants', 'hotel_price', 'integer'),
    ('orders', 'id', 'varchar'),
    ('orders', 'items', 'jsonb'),
    ('orders', 'status', 'text'),
    ('orders', 'payment_status', 'public.payment_status'),
    ('orders', 'chef_id', 'text'),
    ('orders', 'chef_name', 'text'),
    ('orders', 'is_reassigned', 'boolean'),
    ('orders', 'assigned_to', 'text'),
    ('orders', 'assigned_at', 'timestamp'),
    ('orders', 'delivery_person_name', 'text'),
    ('orders', 'delivery_person_phone', 'text'),
    ('orders', 'delivery_accepted_at', 'timestamptz'),
    ('orders', 'prepared_at', 'timestamptz'),
    ('orders', 'picked_up_at', 'timestamp'),
    ('orders', 'delivered_at', 'timestamp'),
    ('orders', 'delivery_partner_payout', 'integer'),
    ('delivery_personnel', 'id', 'varchar'),
    ('delivery_personnel', 'is_active', 'boolean'),
    ('delivery_personnel', 'status', 'public.delivery_personnel_status'),
    ('delivery_settings', 'id', 'varchar'),
    ('delivery_settings', 'name', 'text'),
    ('delivery_settings', 'pincode', 'varchar'),
    ('delivery_settings', 'price', 'integer'),
    ('delivery_settings', 'min_distance', 'numeric'),
    ('delivery_settings', 'max_distance', 'numeric'),
    ('delivery_settings', 'is_active', 'boolean'),
    ('delivery_settings', 'min_order_amount', 'integer'),
    ('delivery_partner_payouts', 'id', 'varchar'),
    ('delivery_partner_payouts', 'pincode', 'varchar'),
    ('delivery_partner_payouts', 'min_distance', 'numeric'),
    ('delivery_partner_payouts', 'max_distance', 'numeric'),
    ('delivery_partner_payouts', 'payout_amount', 'integer'),
    ('delivery_partner_payouts', 'is_active', 'boolean'),
    ('payout_transactions', 'id', 'varchar'),
    ('payout_transactions', 'order_id', 'varchar'),
    ('subscriptions', 'id', 'varchar'),
    ('subscriptions', 'is_paid', 'boolean'),
    ('subscriptions', 'final_amount', 'integer'),
    ('subscriptions', 'remaining_deliveries', 'integer'),
    ('subscriptions', 'next_delivery_date', 'timestamp'),
    ('subscriptions', 'last_delivery_date', 'timestamp'),
    ('subscriptions', 'delivery_history', 'jsonb'),
    ('subscriptions', 'updated_at', 'timestamp'),
    ('subscriptions', 'status', 'public.subscription_status'),
    ('subscription_plans', 'id', 'varchar'),
    ('subscription_plans', 'category_id', 'varchar'),
    ('subscription_plans', 'price', 'integer'),
    ('subscription_delivery_logs', 'id', 'varchar'),
    ('subscription_delivery_logs', 'subscription_id', 'varchar'),
    ('subscription_delivery_logs', 'delivery_person_id', 'varchar'),
    ('subscription_delivery_logs', 'date', 'timestamp'),
    ('subscription_delivery_logs', 'time', 'text'),
    ('subscription_delivery_logs', 'status', 'public.delivery_log_status'),
    ('subscription_delivery_logs', 'updated_at', 'timestamp'),
    ('pending_broadcasts', 'id', 'varchar'),
    ('pending_broadcasts', 'recipient_id', 'varchar'),
    ('pending_broadcasts', 'recipient_type', 'varchar'),
    ('pending_broadcasts', 'event_type', 'varchar'),
    ('pending_broadcasts', 'payload', 'jsonb'),
    ('pending_broadcasts', 'is_delivered', 'boolean'),
    ('push_subscriptions', 'id', 'varchar'),
    ('push_subscriptions', 'user_id', 'varchar'),
    ('push_subscriptions', 'user_type', 'varchar'),
    ('push_subscriptions', 'is_active', 'boolean'),
    ('payment_settings', 'id', 'varchar'),
    ('payment_verification_log', 'id', 'varchar'),
    ('users', 'id', 'varchar'),
    ('wallet_transactions', 'id', 'varchar')
  ), actual AS (
    SELECT e.*, r.oid AS relation_oid, r.relkind, a.atttypid, a.atttypmod, t.typtype
    FROM expected e
    LEFT JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_type t ON t.oid=a.atttypid
  ), checks AS (
    SELECT a.*, CASE
      WHEN relation_oid IS NULL THEN 'missing public table'
      WHEN relkind <> 'r' THEN format('relation kind %s',relkind)
      WHEN atttypid IS NULL THEN 'missing column'
      WHEN atttypid=to_regtype(type_name)::oid THEN NULL
      -- The existing string IDs use compatible equality, including foreign keys and varchar[] queries.
      WHEN type_name IN ('text','varchar') AND atttypid IN ('text'::regtype,'varchar'::regtype) THEN NULL
      -- The existing browser push ID is opaque and has no Hybrid Delivery foreign key.
      WHEN relation_name='push_subscriptions' AND column_name='id' AND atttypid='uuid'::regtype THEN NULL
      -- Older subscription schemas use string statuses and store plan prices as decimal rupees.
      WHEN type_name IN ('public.subscription_status','public.delivery_log_status')
        AND (atttypid IN ('text'::regtype,'varchar'::regtype) OR typtype='e') THEN NULL
      WHEN relation_name='subscription_plans' AND column_name='price' AND atttypid='numeric'::regtype THEN NULL
      ELSE format_type(atttypid,atttypmod)
    END AS issue
    FROM actual a
  ) SELECT string_agg(format('%I.%I: found %s, expected %s',relation_name,column_name,issue,type_name),
      E'\n' ORDER BY relation_name,column_name)
    INTO missing FROM checks WHERE issue IS NOT NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing or incompatible application prerequisites'
      USING DETAIL=missing, HINT='Resolve the listed schema differences before running 02. The inspection file is read-only.';
  END IF;
  SELECT string_agg(t.name, ', ') INTO missing FROM unnest(ARRAY['orders', 'admin_users', 'delivery_personnel', 'subscriptions', 'subscription_delivery_logs', 'pending_broadcasts']) t(name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
      WHERE c.conrelid=to_regclass(format('public.%I',t.name)) AND c.contype='p' AND c.convalidated
        AND cardinality(c.conkey)=1 AND a.attname='id'
    );
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing id primary key on: %', missing; END IF;
  SELECT string_agg(format('%I.%I (%s) lacks %L',l.relation_name,l.column_name,format_type(a.atttypid,a.atttypmod),l.label),
      E'\n' ORDER BY l.relation_name,l.column_name,l.label) INTO missing
  FROM (VALUES
    ('orders','payment_status','pending'),('orders','payment_status','pending_verification'),
    ('orders','payment_status','paid'),('orders','payment_status','confirmed'),
    ('delivery_personnel','status','available'),('delivery_personnel','status','busy'),('delivery_personnel','status','offline'),
    ('subscription_delivery_logs','status','scheduled'),('subscription_delivery_logs','status','preparing'),
    ('subscription_delivery_logs','status','prepared'),('subscription_delivery_logs','status','accepted_by_delivery'),
    ('subscription_delivery_logs','status','out_for_delivery'),('subscription_delivery_logs','status','delivered'),
    ('subscription_delivery_logs','status','missed'),('subscription_delivery_logs','status','skipped'),
    ('subscriptions','status','active'),('subscriptions','status','paused'),('subscriptions','status','cancelled'),
    ('subscriptions','status','expired')
  ) AS l(relation_name,column_name,label)
  JOIN pg_attribute a ON a.attrelid=to_regclass(format('public.%I',l.relation_name))
    AND a.attname=l.column_name AND a.attnum>0 AND NOT a.attisdropped
  JOIN pg_type t ON t.oid=a.atttypid AND t.typtype='e'
  WHERE NOT EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid=a.atttypid AND e.enumlabel=l.label);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'An existing lifecycle enum is missing required values' USING DETAIL=missing;
  END IF;
END;
$baseline$;

-- Reject incompatible pre-existing definitions before attempting DDL.
-- Absent package tables and package-added columns on baseline tables are expected on first application.
DO $existing_shape$
DECLARE drift text;
BEGIN
  WITH expected(kind,relation_name,name,definition) AS (VALUES
    ('column', 'checkout_quotes', 'created_at', 'timestamp without time zone/true/now()'),
    ('column', 'checkout_quotes', 'data', 'jsonb/true/-'),
    ('column', 'checkout_quotes', 'expires_at', 'timestamp without time zone/true/-'),
    ('column', 'checkout_quotes', 'id', 'character varying/true/-'),
    ('column', 'checkout_quotes', 'input_hash', 'text/true/-'),
    ('column', 'checkout_quotes', 'owner', 'text/true/-'),
    ('column', 'delivery_claim_push_jobs', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_jobs', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'delivery_claim_push_jobs', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'retry_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_jobs', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'token', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_receipts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_receipts', 'error_code', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'offer_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_receipts', 'project_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'registration_hash', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'retry_at', 'timestamp with time zone/true/(now() + ''00:15:00''::interval)'),
    ('column', 'delivery_claim_push_receipts', 'state', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'ticket_id', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'token_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'active_until', 'timestamp with time zone/true/-'),
    ('column', 'delivery_push_devices', 'project_id', 'text/true/-'),
    ('column', 'delivery_push_devices', 'revoke_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_push_devices', 'token', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'actor', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'command', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_events', 'financial_reference', 'text/false/-'),
    ('column', 'hybrid_delivery_events', 'fingerprint', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'hybrid_delivery_events', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_events', 'publish_offer', 'boolean/true/false'),
    ('column', 'hybrid_delivery_events', 'published_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_events', 'revision', 'integer/true/-'),
    ('column', 'hybrid_delivery_events', 'state_after', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_executions', 'deadline_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_executions', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_executions', 'revision', 'integer/true/0'),
    ('column', 'hybrid_delivery_executions', 'snapshot', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'state', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'approved_by', 'character varying/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'config', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_policy_revisions', 'effective_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'kind', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_id', 'uuid/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_key', 'character varying(150)/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_references', 'jsonb/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'reason', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'status', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'updated_by', 'character varying/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'version', 'integer/true/-'),
    ('column', 'order_gateway_attempts', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_attempts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_attempts', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'order_gateway_attempts', 'last_event_at', 'timestamp with time zone/false/-'),
    ('column', 'order_gateway_attempts', 'last_payment_state', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'merchant_order_id', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_attempts', 'payment_session_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'provider', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'provider_order_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'request_key', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_refunds', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_refunds', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_refunds', 'provider_refund_id', 'text/false/-'),
    ('column', 'order_gateway_refunds', 'refund_id', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'state', 'text/true/''created''::text'),
    ('column', 'payment_receipts', 'amount_paise', 'bigint/true/-'),
    ('column', 'payment_receipts', 'currency', 'text/true/-'),
    ('column', 'payment_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'payment_receipts', 'outcome', 'text/true/''received''::text'),
    ('column', 'payment_receipts', 'provider', 'text/true/-'),
    ('column', 'payment_receipts', 'reason', 'text/false/-'),
    ('column', 'payment_receipts', 'recorded_at', 'timestamp with time zone/true/now()'),
    ('column', 'payment_receipts', 'resolved_at', 'timestamp with time zone/false/-'),
    ('column', 'payment_receipts', 'settled_at', 'timestamp with time zone/true/-'),
    ('column', 'payment_receipts', 'transaction_id', 'text/true/-'),
    ('column', 'payment_receipts', 'verified_by', 'character varying/false/-'),
    ('column', 'subscription_rider_agreements', 'approval_reference', 'text/true/-'),
    ('column', 'subscription_rider_agreements', 'approved_by', 'character varying/true/-'),
    ('column', 'subscription_rider_agreements', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_agreements', 'effective_date', 'date/true/-'),
    ('column', 'subscription_rider_agreements', 'funded_drops', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'funding_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'payout_paise', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'plan_paid_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'subscription_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'actor_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'amount_paise', 'integer/true/-'),
    ('column', 'subscription_rider_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_events', 'drop_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'kind', 'text/true/-'),
    ('column', 'subscription_rider_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'subscription_rider_events', 'reason', 'text/false/-'),
    ('column', 'subscription_rider_events', 'reference', 'text/false/-'),
    ('column', 'subscription_rider_events', 'rider_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'subscription_id', 'character varying/true/-'),
    ('table', 'checkout_quotes', '-', 'r/p'),
    ('table', 'delivery_claim_push_jobs', '-', 'r/p'),
    ('table', 'delivery_claim_push_receipts', '-', 'r/p'),
    ('table', 'delivery_push_devices', '-', 'r/p'),
    ('table', 'hybrid_delivery_events', '-', 'r/p'),
    ('table', 'hybrid_delivery_executions', '-', 'r/p'),
    ('table', 'hybrid_delivery_policy_revisions', '-', 'r/p'),
    ('table', 'order_gateway_attempts', '-', 'r/p'),
    ('table', 'order_gateway_refunds', '-', 'r/p'),
    ('table', 'payment_receipts', '-', 'r/p'),
    ('table', 'subscription_rider_agreements', '-', 'r/p'),
    ('table', 'subscription_rider_events', '-', 'r/p')
  ) SELECT string_agg(format('%s %I.%I',e.kind,e.relation_name,e.name), ', ' ORDER BY e.kind,e.relation_name,e.name) INTO drift
    FROM expected e JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
    WHERE (e.kind='table' AND (r.relkind::text || '/' || r.relpersistence::text) IS DISTINCT FROM e.definition)
       OR (e.kind='column' AND (format_type(a.atttypid,a.atttypmod) || '/' || a.attnotnull || '/' || COALESCE(pg_get_expr(d.adbin,d.adrelid),'-')) IS DISTINCT FROM e.definition);
  IF drift IS NOT NULL THEN RAISE EXCEPTION 'Existing Hybrid Delivery table or column must be reconciled: %', drift; END IF;
END;
$existing_shape$;

-- Check every amount for exact, lossless conversion, including negative balances.
DO $paise$
DECLARE
  relation_name text;
  columns_to_check text[];
  column_name text;
  current_type oid;
  type_label text;
  conditions text[];
  transformations text[];
  bad boolean;
BEGIN
  FOR relation_name, columns_to_check IN SELECT m.relation_name,array_agg(m.column_name ORDER BY m.column_name) FROM (VALUES
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
  ) AS m(relation_name,column_name) GROUP BY m.relation_name ORDER BY m.relation_name LOOP
    conditions := ARRAY[]::text[];
    transformations := ARRAY[]::text[];
    FOREACH column_name IN ARRAY columns_to_check LOOP
      SELECT a.atttypid, format_type(a.atttypid,a.atttypmod) INTO current_type,type_label
      FROM pg_attribute a WHERE a.attrelid=to_regclass(format('public.%I',relation_name))
        AND a.attname=column_name AND a.attnum>0 AND NOT a.attisdropped;
      IF NOT FOUND OR current_type NOT IN ('smallint'::regtype,'integer'::regtype,'bigint'::regtype,'numeric'::regtype) THEN
        RAISE EXCEPTION 'Unexpected money column type for %.% (%). Review the original amount representation.',relation_name,column_name,type_label;
      END IF;
      IF type_label='numeric(14,2)' THEN CONTINUE; END IF;
      conditions := array_append(conditions,format($condition$(%1$I::text IN ('NaN','Infinity','-Infinity')
        OR abs(%1$I::numeric)>999999999999.99 OR %1$I::numeric<>round(%1$I::numeric,2))$condition$,column_name));
    END LOOP;
    IF cardinality(conditions)=0 THEN CONTINUE; END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE %s)',relation_name,array_to_string(conditions,' OR ')) INTO bad;
    IF bad THEN RAISE EXCEPTION 'Converting money columns on % would lose financial precision or overflow',relation_name; END IF;
  END LOOP;
END;
$paise$;

-- Evaluate key conflicts only for columns/tables already present. Report counts without disclosing references.
DO $duplicates$
DECLARE rule record; collisions bigint; problems text := '';
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    ('orders','billing_quote_id','billing_quote_id', 'billing_quote_id IS NOT NULL'),
    ('orders','billing_idempotency_key','billing_idempotency_key','billing_idempotency_key IS NOT NULL'),
    ('hybrid_delivery_events','financial_reference','lower(financial_reference)','financial_reference IS NOT NULL'),
    ('hybrid_delivery_events','operation_id','order_id, operation_id','true'),
    ('hybrid_delivery_events','revision','order_id, revision','true'),
    ('hybrid_delivery_policy_revisions','version','kind, policy_key, version','true'),
    ('hybrid_delivery_policy_revisions','policy_id','policy_id, version','true'),
    ('payment_receipts','outcome','order_id','outcome = ''confirmed'''),
    ('subscription_rider_agreements','approval_reference','approval_reference','true'),
    ('subscription_rider_events','operation_id','drop_id, operation_id','true'),
    ('subscription_rider_events','kind','drop_id','kind = ''earned'''),
    ('subscription_rider_events','reference','lower(reference)','reference IS NOT NULL'),
    ('delivery_claim_push_receipts','ticket_id','project_id, ticket_id','ticket_id IS NOT NULL'),
    ('delivery_claim_push_receipts','offer_id','project_id, offer_id, token_hash','true')
  ) r(relation_name, marker, group_by, predicate) LOOP
    IF to_regclass(format('public.%I',rule.relation_name)) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',rule.relation_name))
      AND attname=rule.marker AND attnum>0 AND NOT attisdropped) THEN CONTINUE; END IF;
    EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I WHERE %s GROUP BY %s HAVING count(*)>1) d',
      rule.relation_name,rule.predicate,rule.group_by) INTO collisions;
    IF collisions>0 THEN problems := problems || format('%s [%s] = %s group(s); ',rule.relation_name,rule.group_by,collisions); END IF;
  END LOOP;
  IF to_regclass('public.subscription_rider_events') IS NOT NULL AND to_regclass('public.hybrid_delivery_events') IS NOT NULL THEN
    SELECT count(*) INTO collisions FROM public.subscription_rider_events s JOIN public.hybrid_delivery_events e
      ON lower(e.financial_reference)=CASE s.kind WHEN 'paid' THEN 'record_paid:'||lower(s.reference)
        WHEN 'reversed' THEN 'record_refund:'||lower(s.reference) END;
    IF collisions>0 THEN problems := problems || format('order and subscription settlement share %s reference(s); ',collisions); END IF;
  END IF;
  IF problems<>'' THEN RAISE EXCEPTION 'Duplicate groups require a reviewed correction: %', problems; END IF;
END;
$duplicates$;

DO $coverage_check$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.delivery_personnel'::regclass
      AND attname='hybrid_service_pincodes' AND attnum>0 AND NOT attisdropped) THEN
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.delivery_personnel'::regclass
      AND attname='hybrid_service_pincodes' AND atttypid<>'text[]'::regtype AND attnum>0 AND NOT attisdropped) THEN
      RAISE EXCEPTION 'delivery_personnel.hybrid_service_pincodes must be text[]';
    END IF;
    IF EXISTS (SELECT 1 FROM public.delivery_personnel WHERE CASE
      WHEN array_ndims(hybrid_service_pincodes)>1 THEN true
      ELSE (hybrid_service_pincodes IS NULL OR (
      array_ndims(hybrid_service_pincodes) <= 1
      AND cardinality(hybrid_service_pincodes) <= 1000
      AND array_position(hybrid_service_pincodes, NULL) IS NULL
      AND array_to_string(hybrid_service_pincodes, '|') ~ '^([0-9]{6}([|][0-9]{6})*)?$'
    )) IS FALSE END) THEN
      RAISE EXCEPTION 'Invalid Rider coverage arrays require manual reconciliation';
    END IF;
  END IF;
END;
$coverage_check$;

-- Optional Stage 3 V2 policy review. A zero is a business decision, never a seed or automatic rewrite.
WITH slabs AS (
  SELECT id,NULLIF(btrim(pincode),'') AS pincode,min_distance,max_distance,price FROM public.delivery_settings WHERE is_active
) SELECT count(*) AS active_slabs, count(*) FILTER (WHERE price>0) AS positive_slabs,
    count(*) FILTER (WHERE pincode IS NULL AND price>0) AS positive_global_slabs,
    count(*) FILTER (WHERE price=0) AS zero_slabs, count(*) FILTER (WHERE price<0 OR min_distance<0 OR max_distance<min_distance
      OR min_distance::text IN ('NaN','Infinity','-Infinity') OR max_distance::text IN ('NaN','Infinity','-Infinity')
      OR pincode !~ '^[0-9]{6}$') AS invalid_slabs FROM slabs;
WITH active AS (
  SELECT id,NULLIF(btrim(pincode),'') AS pincode,min_distance,max_distance FROM public.delivery_settings WHERE is_active
) SELECT count(*) AS overlap_pairs FROM active a JOIN active b ON a.id<b.id AND a.pincode IS NOT DISTINCT FROM b.pincode
  WHERE a.min_distance<=b.max_distance AND b.min_distance<=a.max_distance AND NOT (
    a.min_distance<a.max_distance AND b.min_distance<b.max_distance AND (a.max_distance=b.min_distance OR b.max_distance=a.min_distance)
  );

-- Preserve the original evidence for already marked orders.
DO $enrollment$
DECLARE marked bigint; drift bigint; orphaned bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attname='billing_snapshot' AND attnum>0 AND NOT attisdropped) THEN
    SELECT count(*) INTO marked FROM public.orders WHERE billing_snapshot->'hybridDeliveryVersion'='1'::jsonb;
    IF marked>0 AND (to_regclass('public.hybrid_delivery_executions') IS NULL OR to_regclass('public.hybrid_delivery_events') IS NULL) THEN
      RAISE EXCEPTION '% marked orders exist without their Hybrid Delivery tables. Recover the original audit records.',marked;
    END IF;
    IF marked>0 THEN
      SELECT count(*) INTO drift FROM public.orders o LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id
        WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb AND e.order_id IS NULL;
      IF drift>0 THEN RAISE EXCEPTION '% marked orders lack their original executions',drift; END IF;
    END IF;
  END IF;
  IF to_regclass('public.checkout_quotes') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.orders'::regclass AND attname='billing_quote_id' AND attnum>0 AND NOT attisdropped) THEN
    SELECT count(*) INTO orphaned FROM public.orders o LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
      WHERE o.billing_quote_id IS NOT NULL AND q.id IS NULL;
    RAISE NOTICE 'Quote links without stored quote: %. Reconcile before using affected orders for settlement.',orphaned;
  END IF;
END;
$enrollment$;

-- Source: 02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql
SET LOCAL search_path=public,pg_catalog;
-- Manually apply as one transaction after 00/01 and a reviewed backup. Stop on the first error.

SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(21708, hashtext('rotihai-hybrid-delivery-schema-v1'));

-- Check types of existing application objects which these migrations reuse.
DO $baseline$
DECLARE missing text;
BEGIN
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required by the migration checks';
  END IF;
  WITH expected(relation_name, column_name, type_name) AS (VALUES
    ('admin_users', 'id', 'varchar'),
    ('categories', 'id', 'varchar'),
    ('chefs', 'id', 'text'),
    ('chefs', 'chef_type', 'text'),
    ('chefs', 'category_id', 'text'),
    ('chefs', 'free_delivery_threshold', 'integer'),
    ('chefs', 'max_delivery_distance_km', 'integer'),
    ('chefs', 'fulfillment_mode', 'public.fulfillment_mode'),
    ('products', 'id', 'text'),
    ('products', 'hotel_price', 'integer'),
    ('product_variants', 'id', 'text'),
    ('product_variants', 'hotel_price', 'integer'),
    ('orders', 'id', 'varchar'),
    ('orders', 'items', 'jsonb'),
    ('orders', 'status', 'text'),
    ('orders', 'payment_status', 'public.payment_status'),
    ('orders', 'chef_id', 'text'),
    ('orders', 'chef_name', 'text'),
    ('orders', 'is_reassigned', 'boolean'),
    ('orders', 'assigned_to', 'text'),
    ('orders', 'assigned_at', 'timestamp'),
    ('orders', 'delivery_person_name', 'text'),
    ('orders', 'delivery_person_phone', 'text'),
    ('orders', 'delivery_accepted_at', 'timestamptz'),
    ('orders', 'prepared_at', 'timestamptz'),
    ('orders', 'picked_up_at', 'timestamp'),
    ('orders', 'delivered_at', 'timestamp'),
    ('orders', 'delivery_partner_payout', 'integer'),
    ('delivery_personnel', 'id', 'varchar'),
    ('delivery_personnel', 'is_active', 'boolean'),
    ('delivery_personnel', 'status', 'public.delivery_personnel_status'),
    ('delivery_settings', 'id', 'varchar'),
    ('delivery_settings', 'name', 'text'),
    ('delivery_settings', 'pincode', 'varchar'),
    ('delivery_settings', 'price', 'integer'),
    ('delivery_settings', 'min_distance', 'numeric'),
    ('delivery_settings', 'max_distance', 'numeric'),
    ('delivery_settings', 'is_active', 'boolean'),
    ('delivery_settings', 'min_order_amount', 'integer'),
    ('delivery_partner_payouts', 'id', 'varchar'),
    ('delivery_partner_payouts', 'pincode', 'varchar'),
    ('delivery_partner_payouts', 'min_distance', 'numeric'),
    ('delivery_partner_payouts', 'max_distance', 'numeric'),
    ('delivery_partner_payouts', 'payout_amount', 'integer'),
    ('delivery_partner_payouts', 'is_active', 'boolean'),
    ('payout_transactions', 'id', 'varchar'),
    ('payout_transactions', 'order_id', 'varchar'),
    ('subscriptions', 'id', 'varchar'),
    ('subscriptions', 'is_paid', 'boolean'),
    ('subscriptions', 'final_amount', 'integer'),
    ('subscriptions', 'remaining_deliveries', 'integer'),
    ('subscriptions', 'next_delivery_date', 'timestamp'),
    ('subscriptions', 'last_delivery_date', 'timestamp'),
    ('subscriptions', 'delivery_history', 'jsonb'),
    ('subscriptions', 'updated_at', 'timestamp'),
    ('subscriptions', 'status', 'public.subscription_status'),
    ('subscription_plans', 'id', 'varchar'),
    ('subscription_plans', 'category_id', 'varchar'),
    ('subscription_plans', 'price', 'integer'),
    ('subscription_delivery_logs', 'id', 'varchar'),
    ('subscription_delivery_logs', 'subscription_id', 'varchar'),
    ('subscription_delivery_logs', 'delivery_person_id', 'varchar'),
    ('subscription_delivery_logs', 'date', 'timestamp'),
    ('subscription_delivery_logs', 'time', 'text'),
    ('subscription_delivery_logs', 'status', 'public.delivery_log_status'),
    ('subscription_delivery_logs', 'updated_at', 'timestamp'),
    ('pending_broadcasts', 'id', 'varchar'),
    ('pending_broadcasts', 'recipient_id', 'varchar'),
    ('pending_broadcasts', 'recipient_type', 'varchar'),
    ('pending_broadcasts', 'event_type', 'varchar'),
    ('pending_broadcasts', 'payload', 'jsonb'),
    ('pending_broadcasts', 'is_delivered', 'boolean'),
    ('push_subscriptions', 'id', 'varchar'),
    ('push_subscriptions', 'user_id', 'varchar'),
    ('push_subscriptions', 'user_type', 'varchar'),
    ('push_subscriptions', 'is_active', 'boolean'),
    ('payment_settings', 'id', 'varchar'),
    ('payment_verification_log', 'id', 'varchar'),
    ('users', 'id', 'varchar'),
    ('wallet_transactions', 'id', 'varchar')
  ), actual AS (
    SELECT e.*, r.oid AS relation_oid, r.relkind, a.atttypid, a.atttypmod, t.typtype
    FROM expected e
    LEFT JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_type t ON t.oid=a.atttypid
  ), checks AS (
    SELECT a.*, CASE
      WHEN relation_oid IS NULL THEN 'missing public table'
      WHEN relkind <> 'r' THEN format('relation kind %s',relkind)
      WHEN atttypid IS NULL THEN 'missing column'
      WHEN atttypid=to_regtype(type_name)::oid THEN NULL
      -- The existing string IDs use compatible equality, including foreign keys and varchar[] queries.
      WHEN type_name IN ('text','varchar') AND atttypid IN ('text'::regtype,'varchar'::regtype) THEN NULL
      -- The existing browser push ID is opaque and has no Hybrid Delivery foreign key.
      WHEN relation_name='push_subscriptions' AND column_name='id' AND atttypid='uuid'::regtype THEN NULL
      -- Older subscription schemas use string statuses and store plan prices as decimal rupees.
      WHEN type_name IN ('public.subscription_status','public.delivery_log_status')
        AND (atttypid IN ('text'::regtype,'varchar'::regtype) OR typtype='e') THEN NULL
      WHEN relation_name='subscription_plans' AND column_name='price' AND atttypid='numeric'::regtype THEN NULL
      ELSE format_type(atttypid,atttypmod)
    END AS issue
    FROM actual a
  ) SELECT string_agg(format('%I.%I: found %s, expected %s',relation_name,column_name,issue,type_name),
      E'\n' ORDER BY relation_name,column_name)
    INTO missing FROM checks WHERE issue IS NOT NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing or incompatible application prerequisites'
      USING DETAIL=missing, HINT='Resolve the listed schema differences before running 02. The inspection file is read-only.';
  END IF;
  SELECT string_agg(t.name, ', ') INTO missing FROM unnest(ARRAY['orders', 'admin_users', 'delivery_personnel', 'subscriptions', 'subscription_delivery_logs', 'pending_broadcasts']) t(name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
      WHERE c.conrelid=to_regclass(format('public.%I',t.name)) AND c.contype='p' AND c.convalidated
        AND cardinality(c.conkey)=1 AND a.attname='id'
    );
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing id primary key on: %', missing; END IF;
  SELECT string_agg(format('%I.%I (%s) lacks %L',l.relation_name,l.column_name,format_type(a.atttypid,a.atttypmod),l.label),
      E'\n' ORDER BY l.relation_name,l.column_name,l.label) INTO missing
  FROM (VALUES
    ('orders','payment_status','pending'),('orders','payment_status','pending_verification'),
    ('orders','payment_status','paid'),('orders','payment_status','confirmed'),
    ('delivery_personnel','status','available'),('delivery_personnel','status','busy'),('delivery_personnel','status','offline'),
    ('subscription_delivery_logs','status','scheduled'),('subscription_delivery_logs','status','preparing'),
    ('subscription_delivery_logs','status','prepared'),('subscription_delivery_logs','status','accepted_by_delivery'),
    ('subscription_delivery_logs','status','out_for_delivery'),('subscription_delivery_logs','status','delivered'),
    ('subscription_delivery_logs','status','missed'),('subscription_delivery_logs','status','skipped'),
    ('subscriptions','status','active'),('subscriptions','status','paused'),('subscriptions','status','cancelled'),
    ('subscriptions','status','expired')
  ) AS l(relation_name,column_name,label)
  JOIN pg_attribute a ON a.attrelid=to_regclass(format('public.%I',l.relation_name))
    AND a.attname=l.column_name AND a.attnum>0 AND NOT a.attisdropped
  JOIN pg_type t ON t.oid=a.atttypid AND t.typtype='e'
  WHERE NOT EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid=a.atttypid AND e.enumlabel=l.label);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'An existing lifecycle enum is missing required values' USING DETAIL=missing;
  END IF;
END;
$baseline$;

-- Reject incompatible pre-existing definitions before attempting DDL.
-- Absent package tables and package-added columns on baseline tables are expected on first application.
DO $existing_shape$
DECLARE drift text;
BEGIN
  WITH expected(kind,relation_name,name,definition) AS (VALUES
    ('column', 'checkout_quotes', 'created_at', 'timestamp without time zone/true/now()'),
    ('column', 'checkout_quotes', 'data', 'jsonb/true/-'),
    ('column', 'checkout_quotes', 'expires_at', 'timestamp without time zone/true/-'),
    ('column', 'checkout_quotes', 'id', 'character varying/true/-'),
    ('column', 'checkout_quotes', 'input_hash', 'text/true/-'),
    ('column', 'checkout_quotes', 'owner', 'text/true/-'),
    ('column', 'delivery_claim_push_jobs', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_jobs', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'delivery_claim_push_jobs', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'retry_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_jobs', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'token', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_receipts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_receipts', 'error_code', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'offer_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_receipts', 'project_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'registration_hash', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'retry_at', 'timestamp with time zone/true/(now() + ''00:15:00''::interval)'),
    ('column', 'delivery_claim_push_receipts', 'state', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'ticket_id', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'token_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'active_until', 'timestamp with time zone/true/-'),
    ('column', 'delivery_push_devices', 'project_id', 'text/true/-'),
    ('column', 'delivery_push_devices', 'revoke_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_push_devices', 'token', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'actor', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'command', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_events', 'financial_reference', 'text/false/-'),
    ('column', 'hybrid_delivery_events', 'fingerprint', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'hybrid_delivery_events', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_events', 'publish_offer', 'boolean/true/false'),
    ('column', 'hybrid_delivery_events', 'published_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_events', 'revision', 'integer/true/-'),
    ('column', 'hybrid_delivery_events', 'state_after', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_executions', 'deadline_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_executions', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_executions', 'revision', 'integer/true/0'),
    ('column', 'hybrid_delivery_executions', 'snapshot', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'state', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'approved_by', 'character varying/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'config', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_policy_revisions', 'effective_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'kind', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_id', 'uuid/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_key', 'character varying(150)/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_references', 'jsonb/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'reason', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'status', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'updated_by', 'character varying/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'version', 'integer/true/-'),
    ('column', 'order_gateway_attempts', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_attempts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_attempts', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'order_gateway_attempts', 'last_event_at', 'timestamp with time zone/false/-'),
    ('column', 'order_gateway_attempts', 'last_payment_state', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'merchant_order_id', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_attempts', 'payment_session_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'provider', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'provider_order_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'request_key', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_refunds', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_refunds', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_refunds', 'provider_refund_id', 'text/false/-'),
    ('column', 'order_gateway_refunds', 'refund_id', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'state', 'text/true/''created''::text'),
    ('column', 'payment_receipts', 'amount_paise', 'bigint/true/-'),
    ('column', 'payment_receipts', 'currency', 'text/true/-'),
    ('column', 'payment_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'payment_receipts', 'outcome', 'text/true/''received''::text'),
    ('column', 'payment_receipts', 'provider', 'text/true/-'),
    ('column', 'payment_receipts', 'reason', 'text/false/-'),
    ('column', 'payment_receipts', 'recorded_at', 'timestamp with time zone/true/now()'),
    ('column', 'payment_receipts', 'resolved_at', 'timestamp with time zone/false/-'),
    ('column', 'payment_receipts', 'settled_at', 'timestamp with time zone/true/-'),
    ('column', 'payment_receipts', 'transaction_id', 'text/true/-'),
    ('column', 'payment_receipts', 'verified_by', 'character varying/false/-'),
    ('column', 'subscription_rider_agreements', 'approval_reference', 'text/true/-'),
    ('column', 'subscription_rider_agreements', 'approved_by', 'character varying/true/-'),
    ('column', 'subscription_rider_agreements', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_agreements', 'effective_date', 'date/true/-'),
    ('column', 'subscription_rider_agreements', 'funded_drops', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'funding_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'payout_paise', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'plan_paid_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'subscription_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'actor_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'amount_paise', 'integer/true/-'),
    ('column', 'subscription_rider_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_events', 'drop_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'kind', 'text/true/-'),
    ('column', 'subscription_rider_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'subscription_rider_events', 'reason', 'text/false/-'),
    ('column', 'subscription_rider_events', 'reference', 'text/false/-'),
    ('column', 'subscription_rider_events', 'rider_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'subscription_id', 'character varying/true/-'),
    ('table', 'checkout_quotes', '-', 'r/p'),
    ('table', 'delivery_claim_push_jobs', '-', 'r/p'),
    ('table', 'delivery_claim_push_receipts', '-', 'r/p'),
    ('table', 'delivery_push_devices', '-', 'r/p'),
    ('table', 'hybrid_delivery_events', '-', 'r/p'),
    ('table', 'hybrid_delivery_executions', '-', 'r/p'),
    ('table', 'hybrid_delivery_policy_revisions', '-', 'r/p'),
    ('table', 'order_gateway_attempts', '-', 'r/p'),
    ('table', 'order_gateway_refunds', '-', 'r/p'),
    ('table', 'payment_receipts', '-', 'r/p'),
    ('table', 'subscription_rider_agreements', '-', 'r/p'),
    ('table', 'subscription_rider_events', '-', 'r/p')
  ) SELECT string_agg(format('%s %I.%I',e.kind,e.relation_name,e.name), ', ' ORDER BY e.kind,e.relation_name,e.name) INTO drift
    FROM expected e JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
    WHERE (e.kind='table' AND (r.relkind::text || '/' || r.relpersistence::text) IS DISTINCT FROM e.definition)
       OR (e.kind='column' AND (format_type(a.atttypid,a.atttypmod) || '/' || a.attnotnull || '/' || COALESCE(pg_get_expr(d.adbin,d.adrelid),'-')) IS DISTINCT FROM e.definition);
  IF drift IS NOT NULL THEN RAISE EXCEPTION 'Existing Hybrid Delivery table or column must be reconciled: %', drift; END IF;
END;
$existing_shape$;

-- Evaluate key conflicts only for columns/tables already present. Report counts without disclosing references.
DO $duplicates$
DECLARE rule record; collisions bigint; problems text := '';
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    ('orders','billing_quote_id','billing_quote_id', 'billing_quote_id IS NOT NULL'),
    ('orders','billing_idempotency_key','billing_idempotency_key','billing_idempotency_key IS NOT NULL'),
    ('hybrid_delivery_events','financial_reference','lower(financial_reference)','financial_reference IS NOT NULL'),
    ('hybrid_delivery_events','operation_id','order_id, operation_id','true'),
    ('hybrid_delivery_events','revision','order_id, revision','true'),
    ('hybrid_delivery_policy_revisions','version','kind, policy_key, version','true'),
    ('hybrid_delivery_policy_revisions','policy_id','policy_id, version','true'),
    ('payment_receipts','outcome','order_id','outcome = ''confirmed'''),
    ('subscription_rider_agreements','approval_reference','approval_reference','true'),
    ('subscription_rider_events','operation_id','drop_id, operation_id','true'),
    ('subscription_rider_events','kind','drop_id','kind = ''earned'''),
    ('subscription_rider_events','reference','lower(reference)','reference IS NOT NULL'),
    ('delivery_claim_push_receipts','ticket_id','project_id, ticket_id','ticket_id IS NOT NULL'),
    ('delivery_claim_push_receipts','offer_id','project_id, offer_id, token_hash','true')
  ) r(relation_name, marker, group_by, predicate) LOOP
    IF to_regclass(format('public.%I',rule.relation_name)) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass(format('public.%I',rule.relation_name))
      AND attname=rule.marker AND attnum>0 AND NOT attisdropped) THEN CONTINUE; END IF;
    EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I WHERE %s GROUP BY %s HAVING count(*)>1) d',
      rule.relation_name,rule.predicate,rule.group_by) INTO collisions;
    IF collisions>0 THEN problems := problems || format('%s [%s] = %s group(s); ',rule.relation_name,rule.group_by,collisions); END IF;
  END LOOP;
  IF to_regclass('public.subscription_rider_events') IS NOT NULL AND to_regclass('public.hybrid_delivery_events') IS NOT NULL THEN
    SELECT count(*) INTO collisions FROM public.subscription_rider_events s JOIN public.hybrid_delivery_events e
      ON lower(e.financial_reference)=CASE s.kind WHEN 'paid' THEN 'record_paid:'||lower(s.reference)
        WHEN 'reversed' THEN 'record_refund:'||lower(s.reference) END;
    IF collisions>0 THEN problems := problems || format('order and subscription settlement share %s reference(s); ',collisions); END IF;
  END IF;
  IF problems<>'' THEN RAISE EXCEPTION 'Duplicate groups require a reviewed correction: %', problems; END IF;
END;
$duplicates$;

DO $coverage_check$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.delivery_personnel'::regclass
      AND attname='hybrid_service_pincodes' AND attnum>0 AND NOT attisdropped) THEN
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.delivery_personnel'::regclass
      AND attname='hybrid_service_pincodes' AND atttypid<>'text[]'::regtype AND attnum>0 AND NOT attisdropped) THEN
      RAISE EXCEPTION 'delivery_personnel.hybrid_service_pincodes must be text[]';
    END IF;
    IF EXISTS (SELECT 1 FROM public.delivery_personnel WHERE CASE
      WHEN array_ndims(hybrid_service_pincodes)>1 THEN true
      ELSE (hybrid_service_pincodes IS NULL OR (
      array_ndims(hybrid_service_pincodes) <= 1
      AND cardinality(hybrid_service_pincodes) <= 1000
      AND array_position(hybrid_service_pincodes, NULL) IS NULL
      AND array_to_string(hybrid_service_pincodes, '|') ~ '^([0-9]{6}([|][0-9]{6})*)?$'
    )) IS FALSE END) THEN
      RAISE EXCEPTION 'Invalid Rider coverage arrays require manual reconciliation';
    END IF;
  END IF;
END;
$coverage_check$;

-- Preserve the original evidence for already marked orders.
DO $enrollment$
DECLARE marked bigint; drift bigint; orphaned bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attname='billing_snapshot' AND attnum>0 AND NOT attisdropped) THEN
    SELECT count(*) INTO marked FROM public.orders WHERE billing_snapshot->'hybridDeliveryVersion'='1'::jsonb;
    IF marked>0 AND (to_regclass('public.hybrid_delivery_executions') IS NULL OR to_regclass('public.hybrid_delivery_events') IS NULL) THEN
      RAISE EXCEPTION '% marked orders exist without their Hybrid Delivery tables. Recover the original audit records.',marked;
    END IF;
    IF marked>0 THEN
      SELECT count(*) INTO drift FROM public.orders o LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id
        WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb AND e.order_id IS NULL;
      IF drift>0 THEN RAISE EXCEPTION '% marked orders lack their original executions',drift; END IF;
    END IF;
  END IF;
  IF to_regclass('public.checkout_quotes') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.orders'::regclass AND attname='billing_quote_id' AND attnum>0 AND NOT attisdropped) THEN
    SELECT count(*) INTO orphaned FROM public.orders o LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
      WHERE o.billing_quote_id IS NOT NULL AND q.id IS NULL;
    RAISE NOTICE 'Quote links without stored quote: %. Reconcile before using affected orders for settlement.',orphaned;
  END IF;
END;
$enrollment$;

-- Check every amount for exact, lossless conversion, including negative balances.
DO $paise$
DECLARE
  relation_name text;
  columns_to_check text[];
  column_name text;
  current_type oid;
  type_label text;
  conditions text[];
  transformations text[];
  bad boolean;
BEGIN
  FOR relation_name, columns_to_check IN SELECT m.relation_name,array_agg(m.column_name ORDER BY m.column_name) FROM (VALUES
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
  ) AS m(relation_name,column_name) GROUP BY m.relation_name ORDER BY m.relation_name LOOP
    conditions := ARRAY[]::text[];
    transformations := ARRAY[]::text[];
    FOREACH column_name IN ARRAY columns_to_check LOOP
      SELECT a.atttypid, format_type(a.atttypid,a.atttypmod) INTO current_type,type_label
      FROM pg_attribute a WHERE a.attrelid=to_regclass(format('public.%I',relation_name))
        AND a.attname=column_name AND a.attnum>0 AND NOT a.attisdropped;
      IF NOT FOUND OR current_type NOT IN ('smallint'::regtype,'integer'::regtype,'bigint'::regtype,'numeric'::regtype) THEN
        RAISE EXCEPTION 'Unexpected money column type for %.% (%). Review the original amount representation.',relation_name,column_name,type_label;
      END IF;
      IF type_label='numeric(14,2)' THEN CONTINUE; END IF;
      conditions := array_append(conditions,format($condition$(%1$I::text IN ('NaN','Infinity','-Infinity')
        OR abs(%1$I::numeric)>999999999999.99 OR %1$I::numeric<>round(%1$I::numeric,2))$condition$,column_name));
      transformations := array_append(transformations,format('ALTER COLUMN %1$I TYPE numeric(14,2) USING %1$I::numeric(14,2)',column_name));
    END LOOP;
    IF cardinality(conditions)=0 THEN CONTINUE; END IF;
    -- Prevent an intervening write from introducing values that would be rounded by the cast.
    EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE',relation_name);
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE %s)',relation_name,array_to_string(conditions,' OR ')) INTO bad;
    IF bad THEN RAISE EXCEPTION 'Converting money columns on % would lose financial precision or overflow',relation_name; END IF;
    -- One ALTER per table keeps multiple amount changes in a single rewrite.
    EXECUTE format('ALTER TABLE public.%I %s',relation_name,array_to_string(transformations,', '));
  END LOOP;
END;
$paise$;

-- Reviewed quotes, bill snapshots and paise precision
-- Source: migrations/20261115_billing_quotes.sql

ALTER TABLE public.payment_settings ADD COLUMN IF NOT EXISTS platform_fee_waiver_threshold integer NOT NULL DEFAULT 200;
CREATE TABLE IF NOT EXISTS public.checkout_quotes (id varchar PRIMARY KEY, owner text NOT NULL, input_hash text NOT NULL, data jsonb NOT NULL, expires_at timestamp NOT NULL, created_at timestamp NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS checkout_quotes_expiry_idx ON public.checkout_quotes(expires_at);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS billing_snapshot jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS billing_quote_id varchar;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS billing_idempotency_key text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS billing_request_hash text;
DO $install_function$
BEGIN
  IF to_regprocedure('public.protect_order_bill()') IS NULL THEN
    CREATE FUNCTION public.protect_order_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.billing_snapshot IS NOT NULL AND OLD.payment_status IN ('paid','confirmed') AND NEW.payment_status='pending' THEN
 RAISE EXCEPTION 'Recorded payment cannot be reset to pending';
 END IF;
 IF OLD.billing_snapshot IS NOT NULL AND (NEW.billing_snapshot IS DISTINCT FROM OLD.billing_snapshot OR NEW.subtotal IS DISTINCT FROM OLD.subtotal OR NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee OR NEW.platform_fee IS DISTINCT FROM OLD.platform_fee OR NEW.discount IS DISTINCT FROM OLD.discount OR NEW.wallet_amount_used IS DISTINCT FROM OLD.wallet_amount_used OR NEW.total IS DISTINCT FROM OLD.total OR NEW.billing_quote_id IS DISTINCT FROM OLD.billing_quote_id) THEN
 RAISE EXCEPTION 'Reviewed order billing is immutable';
 END IF;
 RETURN NEW;
END; $$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='protect_order_bill_trigger') THEN
    CREATE TRIGGER protect_order_bill_trigger BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.protect_order_bill();
  END IF;
END;
$install_trigger$;

-- Reuse a semantically identical order unique constraint or index, including the ORM names.
DO $billing_keys$
DECLARE key record; present boolean;
BEGIN
  FOR key IN SELECT * FROM (VALUES ('billing_quote_id','orders_billing_quote_unique'), ('billing_idempotency_key','orders_billing_idempotency_unique')) k(column_name,index_name) LOOP
    SELECT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid
      WHERE a.attname=key.column_name AND i.indrelid='public.orders'::regclass AND i.indnkeyatts=1 AND i.indnatts=1
      AND i.indkey[0]=a.attnum AND i.indisunique AND i.indimmediate AND i.indisvalid AND i.indisready AND i.indislive
      AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL
      AND i.indcollation[0]=a.attcollation AND EXISTS (SELECT 1 FROM pg_opclass op WHERE op.oid=i.indclass[0] AND op.opcdefault)) INTO present;
    IF NOT present THEN
      EXECUTE format('CREATE UNIQUE INDEX %I ON public.orders(%I)',key.index_name,key.column_name);
    END IF;
  END LOOP;
END;
$billing_keys$;

-- Verified payment evidence
-- Source: migrations/20261124_payment_receipts.sql
CREATE TABLE IF NOT EXISTS public.payment_receipts (
  provider text NOT NULL,
  transaction_id text NOT NULL,
  order_id varchar NOT NULL REFERENCES public.orders(id),
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  currency text NOT NULL,
  verified_by varchar REFERENCES public.admin_users(id),
  settled_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL DEFAULT 'received' CHECK (outcome IN ('received','confirmed','review_required','suspicious')),
  reason text,
  resolved_at timestamptz,
  PRIMARY KEY (provider, transaction_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_receipts_one_confirmation ON public.payment_receipts(order_id) WHERE outcome='confirmed';
CREATE INDEX IF NOT EXISTS payment_receipts_review_queue ON public.payment_receipts(outcome,recorded_at);

-- Existing sandbox gateway and refund evidence storage
-- Source: migrations/20261201_sandbox_gateway.sql
CREATE TABLE IF NOT EXISTS public.order_gateway_attempts (
  order_id varchar PRIMARY KEY REFERENCES public.orders(id),
  provider text NOT NULL CHECK (provider IN ('cashfree_sandbox', 'mock')),
  merchant_order_id text NOT NULL UNIQUE,
  request_key uuid NOT NULL UNIQUE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  expires_at timestamptz NOT NULL,
  provider_order_id text UNIQUE,
  payment_session_id text,
  last_payment_state text CHECK (last_payment_state IN ('pending', 'failed', 'abandoned')),
  last_event_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.order_gateway_refunds (
  refund_id uuid PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES public.order_gateway_attempts(order_id),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  state text NOT NULL DEFAULT 'created' CHECK (state IN ('created', 'pending', 'success', 'failed')),
  provider_refund_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_gateway_refunds_order_idx ON public.order_gateway_refunds(order_id);

-- Phase 2 approval history
-- Source: migrations/20261203_admin_hybrid_delivery.sql
CREATE TABLE IF NOT EXISTS public.hybrid_delivery_policy_revisions (
  policy_id uuid NOT NULL,
  kind text NOT NULL,
  policy_key varchar(150) NOT NULL,
  version integer NOT NULL,
  status text NOT NULL,
  effective_at timestamptz,
  reason text NOT NULL,
  config jsonb NOT NULL,
  updated_by varchar NOT NULL,
  approved_by varchar,
  policy_references jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hybrid_policy_revision_pk PRIMARY KEY (kind, policy_key, version),
  CONSTRAINT hybrid_policy_kind_chk CHECK (kind IN ('businessType', 'customerPricing', 'hotelPayout', 'riderFunding', 'vendor')),
  CONSTRAINT hybrid_policy_status_chk CHECK (status IN ('draft', 'approved', 'disabled')),
  CONSTRAINT hybrid_policy_version_chk CHECK (version > 0),
  CONSTRAINT hybrid_policy_approver_chk CHECK (
    (status = 'approved' AND approved_by IS NOT NULL AND effective_at IS NOT NULL)
    OR (status <> 'approved' AND approved_by IS NULL)
  ),
  CONSTRAINT hybrid_policy_config_chk CHECK (
    jsonb_typeof(config) = 'object' AND (policy_references IS NULL OR jsonb_typeof(policy_references) = 'object')
  ),
  CONSTRAINT hybrid_policy_reason_chk CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  CONSTRAINT hybrid_policy_key_chk CHECK (
    length(btrim(policy_key)) > 0 AND (kind NOT IN ('customerPricing', 'riderFunding') OR policy_key = 'default')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS hybrid_policy_identity_version_uq
  ON public.hybrid_delivery_policy_revisions (policy_id, version);

DO $install_function$
BEGIN
  IF to_regprocedure('public.reject_hybrid_delivery_policy_revision_changes()') IS NULL THEN
    CREATE FUNCTION public.reject_hybrid_delivery_policy_revision_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Hybrid delivery policy history is append-only';
END;
$$;
  END IF;
END;
$install_function$;

DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.hybrid_delivery_policy_revisions'::regclass AND tgname='hybrid_policy_revisions_append_only') THEN
    CREATE TRIGGER hybrid_policy_revisions_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON public.hybrid_delivery_policy_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_hybrid_delivery_policy_revision_changes();
  END IF;
END;
$install_trigger$;

-- Phase 4 execution, assignment, claims and offer outbox
-- Source: migrations/20261203_hybrid_delivery_runtime.sql
ALTER TABLE public.delivery_personnel ADD COLUMN IF NOT EXISTS hybrid_service_pincodes text[];
DO $install_coverage_check$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.delivery_personnel'::regclass AND conname='hybrid_rider_coverage_chk') THEN
    ALTER TABLE public.delivery_personnel ADD CONSTRAINT hybrid_rider_coverage_chk CHECK (hybrid_service_pincodes IS NULL OR (
      array_ndims(hybrid_service_pincodes) <= 1
      AND cardinality(hybrid_service_pincodes) <= 1000
      AND array_position(hybrid_service_pincodes, NULL) IS NULL
      AND array_to_string(hybrid_service_pincodes, '|') ~ '^([0-9]{6}([|][0-9]{6})*)?$'
    )) NOT VALID;
  END IF;
  ALTER TABLE public.delivery_personnel VALIDATE CONSTRAINT hybrid_rider_coverage_chk;
END;
$install_coverage_check$;
CREATE INDEX IF NOT EXISTS hybrid_rider_coverage_idx ON public.delivery_personnel USING gin (hybrid_service_pincodes)
  WHERE is_active;

CREATE TABLE IF NOT EXISTS public.hybrid_delivery_executions (
  order_id varchar PRIMARY KEY REFERENCES public.orders(id) ON DELETE RESTRICT,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'
    AND state->>'route' IS NOT NULL AND state->>'route' IN ('pending','hotel_pending','hotel_confirmed','platform_offer','platform_assigned','exception','completed','cancelled')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  deadline_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state->>'route' IN ('hotel_pending','platform_offer')) = (deadline_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS hybrid_delivery_due_idx ON public.hybrid_delivery_executions(deadline_at, order_id)
  WHERE deadline_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.hybrid_delivery_events (
  order_id varchar NOT NULL REFERENCES public.hybrid_delivery_executions(order_id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  operation_id varchar(160) NOT NULL CHECK (length(operation_id) >= 8),
  fingerprint text NOT NULL,
  actor jsonb NOT NULL CHECK (jsonb_typeof(actor) = 'object'),
  command jsonb NOT NULL CHECK (jsonb_typeof(command) = 'object'),
  state_after jsonb NOT NULL CHECK (jsonb_typeof(state_after) = 'object'),
  publish_offer boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  financial_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(order_id, revision),
  CONSTRAINT hybrid_delivery_event_operation_uq UNIQUE(order_id, operation_id),
  CHECK (published_at IS NULL OR publish_offer)
);
CREATE UNIQUE INDEX IF NOT EXISTS hybrid_delivery_financial_reference_uq
  ON public.hybrid_delivery_events(financial_reference) WHERE financial_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS hybrid_delivery_offer_outbox_idx ON public.hybrid_delivery_events(created_at, order_id)
  WHERE publish_offer AND published_at IS NULL;

DO $install_function$
BEGIN
  IF to_regprocedure('public.protect_hybrid_delivery_execution()') IS NULL THEN
    CREATE FUNCTION public.protect_hybrid_delivery_execution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Hybrid execution cannot be removed' USING ERRCODE = '23514';
  END IF;
  IF NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.snapshot IS DISTINCT FROM OLD.snapshot
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.revision <> OLD.revision + 1 THEN
    RAISE EXCEPTION 'Hybrid execution snapshot is immutable and revision must advance once' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.hybrid_delivery_executions'::regclass AND tgname='hybrid_delivery_execution_immutable') THEN
    CREATE TRIGGER hybrid_delivery_execution_immutable BEFORE UPDATE OR DELETE ON public.hybrid_delivery_executions
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_delivery_execution();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.protect_hybrid_delivery_event()') IS NULL THEN
    CREATE FUNCTION public.protect_hybrid_delivery_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Hybrid event is append-only' USING ERRCODE = '23514';
  END IF;
  IF NOT OLD.publish_offer OR OLD.published_at IS NOT NULL OR NEW.published_at IS NULL
     OR (to_jsonb(NEW) - 'published_at') IS DISTINCT FROM (to_jsonb(OLD) - 'published_at') THEN
    RAISE EXCEPTION 'Only confirming offer publication is allowed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.hybrid_delivery_events'::regclass AND tgname='hybrid_delivery_event_immutable') THEN
    CREATE TRIGGER hybrid_delivery_event_immutable BEFORE UPDATE OR DELETE ON public.hybrid_delivery_events
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_delivery_event();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.reject_hybrid_delivery_truncate()') IS NULL THEN
    CREATE FUNCTION public.reject_hybrid_delivery_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Hybrid delivery history cannot be truncated' USING ERRCODE = '23514';
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.hybrid_delivery_executions'::regclass AND tgname='hybrid_delivery_execution_no_truncate') THEN
    CREATE TRIGGER hybrid_delivery_execution_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_executions
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_hybrid_delivery_truncate();
  END IF;
END;
$install_trigger$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.hybrid_delivery_events'::regclass AND tgname='hybrid_delivery_event_no_truncate') THEN
    CREATE TRIGGER hybrid_delivery_event_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_hybrid_delivery_truncate();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.protect_hybrid_delivery_order()') IS NULL THEN
    CREATE FUNCTION public.protect_hybrid_delivery_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE next_revision integer; next_state jsonb;
BEGIN
  IF OLD.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Managed delivery orders must retain their audit history' USING ERRCODE = '23514';
  END IF;
  IF (NEW.chef_id, NEW.chef_name, NEW.is_reassigned, NEW.assigned_to, NEW.assigned_at,
      NEW.delivery_person_name, NEW.delivery_person_phone, NEW.delivery_accepted_at,
      NEW.prepared_at, NEW.picked_up_at, NEW.delivered_at, NEW.delivery_partner_payout, NEW.items)
     IS DISTINCT FROM
     (OLD.chef_id, OLD.chef_name, OLD.is_reassigned, OLD.assigned_to, OLD.assigned_at,
      OLD.delivery_person_name, OLD.delivery_person_phone, OLD.delivery_accepted_at,
      OLD.prepared_at, OLD.picked_up_at, OLD.delivered_at, OLD.delivery_partner_payout, OLD.items)
     OR (
       NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'pending' AND OLD.assigned_to IS NULL
         AND (NEW.status = 'confirmed' AND NEW.payment_status IN ('paid','confirmed')
           OR NEW.status IN ('cancelled','expired') AND NEW.payment_status IN ('pending','pending_verification')))
     ) THEN
    IF current_setting('rotihai.managed_delivery_order', true) IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Use the managed delivery workflow for this order' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF OLD.status = 'pending' AND NEW.status IN ('cancelled','expired')
     AND NEW.payment_status IN ('pending','pending_verification')
     AND current_setting('rotihai.managed_delivery_order', true) IS DISTINCT FROM OLD.id THEN
    -- The existing unpaid expiry path must close the connected execution too.
    UPDATE public.hybrid_delivery_executions
    SET revision = revision + 1,
        state = state || jsonb_build_object('route', 'cancelled',
          'cancellation', jsonb_build_object('reason', 'Unpaid order closed', 'afterPickup', false))
    WHERE order_id = OLD.id AND state->>'route' = 'pending'
    RETURNING revision, state INTO next_revision, next_state;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unpaid managed order has no pending execution' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.hybrid_delivery_events
      (order_id, revision, operation_id, fingerprint, actor, command, state_after)
    VALUES (OLD.id, next_revision, 'unpaid-close:' || next_revision, 'unpaid-close',
      '{"role":"system","id":"unpaid-order-expiry"}'::jsonb,
      '{"type":"cancel","reason":"Unpaid order closed"}'::jsonb, next_state);
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='hybrid_delivery_order_guard') THEN
    CREATE TRIGGER hybrid_delivery_order_guard BEFORE UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.protect_hybrid_delivery_order();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.require_hybrid_delivery_execution()') IS NULL THEN
    CREATE FUNCTION public.require_hybrid_delivery_execution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.hybrid_delivery_executions e
    WHERE e.order_id = NEW.id
      AND e.snapshot->>'chefId' = NEW.chef_id
      AND e.snapshot->>'quoteId' = NEW.billing_quote_id
      AND (e.snapshot->>'customerFeePaise')::numeric = NEW.delivery_fee * 100
      AND (e.snapshot->>'customerPayablePaise')::numeric = NEW.total * 100
  ) THEN
    RAISE EXCEPTION 'Managed order must have a matching durable delivery snapshot' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='hybrid_delivery_enrollment_guard') THEN
    CREATE CONSTRAINT TRIGGER hybrid_delivery_enrollment_guard AFTER INSERT ON public.orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.billing_snapshot->'hybridDeliveryVersion' = '1'::jsonb)
  EXECUTE FUNCTION public.require_hybrid_delivery_execution();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.protect_managed_legacy_chef_payout()') IS NULL THEN
    CREATE FUNCTION public.protect_managed_legacy_chef_payout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE id = NEW.order_id
    AND billing_snapshot->'hybridDeliveryVersion' = '1'::jsonb) THEN
    RAISE EXCEPTION 'Use managed financial reconciliation for this order' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.payout_transactions'::regclass AND tgname='hybrid_delivery_legacy_payout_guard') THEN
    CREATE TRIGGER hybrid_delivery_legacy_payout_guard BEFORE INSERT OR UPDATE ON public.payout_transactions
  FOR EACH ROW EXECUTE FUNCTION public.protect_managed_legacy_chef_payout();
  END IF;
END;
$install_trigger$;

-- Phase 5 Rider registration and legacy claim queue
-- Source: migrations/20261202_delivery_claim_push.sql
CREATE TABLE IF NOT EXISTS public.delivery_push_devices (
  token text PRIMARY KEY,
  rider_id varchar NOT NULL REFERENCES public.delivery_personnel(id) ON DELETE CASCADE,
  project_id text NOT NULL,
  revoke_hash text NOT NULL,
  active_until timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS public.delivery_claim_push_jobs (
  order_id varchar NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  token text NOT NULL REFERENCES public.delivery_push_devices(token) ON DELETE CASCADE,
  rider_id varchar NOT NULL,
  expires_at timestamptz NOT NULL,
  retry_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY(order_id,token)
);
CREATE INDEX IF NOT EXISTS delivery_claim_push_retry ON public.delivery_claim_push_jobs(retry_at);

-- Phase 7 funded subscriptions and normalized references
-- Source: migrations/20261203_phase7_subscription_rider_settlement.sql
-- PostgreSQL fix: parenthesize the CASE expression inside the subscription payout IF.
CREATE TABLE IF NOT EXISTS public.subscription_rider_agreements (
  subscription_id varchar PRIMARY KEY REFERENCES public.subscriptions(id) ON DELETE RESTRICT,
  effective_date date NOT NULL,
  payout_paise integer NOT NULL CHECK (payout_paise > 0),
  funded_drops integer NOT NULL CHECK (funded_drops > 0),
  funding_paise bigint NOT NULL CHECK (funding_paise > 0),
  plan_paid_paise bigint NOT NULL CHECK (plan_paid_paise > 0),
  approval_reference text NOT NULL UNIQUE CHECK (length(approval_reference) BETWEEN 8 AND 120),
  approved_by varchar NOT NULL CHECK (length(approved_by) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (payout_paise::bigint * funded_drops <= funding_paise AND funding_paise <= plan_paid_paise)
);

CREATE TABLE IF NOT EXISTS public.subscription_rider_events (
  drop_id varchar NOT NULL REFERENCES public.subscription_delivery_logs(id) ON DELETE RESTRICT,
  subscription_id varchar NOT NULL REFERENCES public.subscription_rider_agreements(subscription_id) ON DELETE RESTRICT,
  rider_id varchar NOT NULL,
  operation_id varchar(160) NOT NULL CHECK (length(operation_id) >= 8),
  kind text NOT NULL CHECK (kind IN ('earned', 'paid', 'reversed')),
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  reference text,
  actor_id varchar NOT NULL CHECK (length(actor_id) > 0),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (drop_id, operation_id),
  CHECK ((kind = 'earned' AND reference IS NULL) OR (kind <> 'earned' AND reference IS NOT NULL)),
  CHECK (kind <> 'reversed' OR NULLIF(trim(reason), '') IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS subscription_rider_one_earning ON public.subscription_rider_events(drop_id) WHERE kind = 'earned';
CREATE UNIQUE INDEX IF NOT EXISTS subscription_rider_reference_uq ON public.subscription_rider_events(lower(reference)) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS subscription_rider_account_history ON public.subscription_rider_events(rider_id, created_at);
CREATE INDEX IF NOT EXISTS subscription_rider_agreement_history ON public.subscription_rider_events(subscription_id, drop_id);
CREATE UNIQUE INDEX IF NOT EXISTS hybrid_delivery_normalized_financial_reference_uq
  ON public.hybrid_delivery_events(lower(financial_reference)) WHERE financial_reference IS NOT NULL;

DO $install_function$
BEGIN
  IF to_regprocedure('public.protect_subscription_rider_history()') IS NULL THEN
    CREATE FUNCTION public.protect_subscription_rider_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Subscription rider financial history is append-only' USING ERRCODE = '23514';
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.subscription_rider_agreements'::regclass AND tgname='subscription_rider_agreement_immutable') THEN
    CREATE TRIGGER subscription_rider_agreement_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.subscription_rider_agreements FOR EACH STATEMENT EXECUTE FUNCTION public.protect_subscription_rider_history();
  END IF;
END;
$install_trigger$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.subscription_rider_events'::regclass AND tgname='subscription_rider_event_immutable') THEN
    CREATE TRIGGER subscription_rider_event_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
  ON public.subscription_rider_events FOR EACH STATEMENT EXECUTE FUNCTION public.protect_subscription_rider_history();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.guard_subscription_rider_completion()') IS NULL THEN
    CREATE FUNCTION public.guard_subscription_rider_completion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE covered boolean;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.subscription_rider_events WHERE drop_id = OLD.id AND kind = 'earned') THEN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'An earned subscription delivery is immutable' USING ERRCODE = '23514';
      END IF;
      IF (NEW.status, NEW.delivery_person_id, NEW.date, NEW.time, NEW.subscription_id) IS DISTINCT FROM
         (OLD.status, OLD.delivery_person_id, OLD.date, OLD.time, OLD.subscription_id) THEN
        RAISE EXCEPTION 'Use subscription rider reconciliation to correct an earned delivery' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.subscription_rider_agreements
    WHERE subscription_id = NEW.subscription_id AND effective_date <= NEW.date::date) INTO covered;
  IF covered AND TG_OP = 'UPDATE' THEN
    IF OLD.status = 'out_for_delivery' AND
       (NEW.delivery_person_id, NEW.date, NEW.time, NEW.subscription_id) IS DISTINCT FROM
       (OLD.delivery_person_id, OLD.date, OLD.time, OLD.subscription_id) THEN
      RAISE EXCEPTION 'Resolve the in-progress subscription assignment before changing its rider or schedule' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.status <> 'delivered' THEN RETURN NEW; END IF;
  IF covered THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'Complete an assigned subscription delivery through the rider workflow' USING ERRCODE = '23514';
    END IF;
    IF OLD.status <> 'delivered' AND (
      OLD.status <> 'out_for_delivery' OR NEW.delivery_person_id IS NULL
      OR NEW.delivery_person_id IS DISTINCT FROM OLD.delivery_person_id
      OR current_setting('rotihai.subscription_rider_completion', true) IS DISTINCT FROM NEW.id
    ) THEN
      RAISE EXCEPTION 'Complete an assigned subscription delivery through the rider workflow' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.subscription_delivery_logs'::regclass AND tgname='subscription_rider_completion_guard') THEN
    CREATE TRIGGER subscription_rider_completion_guard BEFORE INSERT OR UPDATE OR DELETE
  ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION public.guard_subscription_rider_completion();
  END IF;
END;
$install_trigger$;

DO $install_function$
BEGIN
  IF to_regprocedure('public.verify_subscription_rider_event()') IS NULL THEN
    CREATE FUNCTION public.verify_subscription_rider_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  approved public.subscription_rider_agreements%ROWTYPE;
  delivered public.subscription_delivery_logs%ROWTYPE;
  earned bigint;
  paid bigint;
  reversed bigint;
BEGIN
  PERFORM 1 FROM public.subscriptions WHERE id = NEW.subscription_id FOR UPDATE;
  SELECT * INTO approved FROM public.subscription_rider_agreements WHERE subscription_id = NEW.subscription_id;
  SELECT * INTO delivered FROM public.subscription_delivery_logs WHERE id = NEW.drop_id FOR UPDATE;
  IF approved.subscription_id IS NULL OR delivered.id IS NULL OR delivered.subscription_id <> NEW.subscription_id
     OR delivered.delivery_person_id IS DISTINCT FROM NEW.rider_id OR delivered.status <> 'delivered'
     OR delivered.date::date < approved.effective_date THEN
    RAISE EXCEPTION 'Subscription rider event does not match a covered delivered assignment' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'earned' THEN
    IF NEW.amount_paise <> approved.payout_paise
       OR current_setting('rotihai.subscription_rider_completion', true) IS DISTINCT FROM NEW.drop_id
       OR (SELECT count(*) FROM public.subscription_rider_events
           WHERE subscription_id = NEW.subscription_id AND kind = 'earned') >= approved.funded_drops THEN
      RAISE EXCEPTION 'Subscription rider earning exceeds its approved funding or completion scope' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT COALESCE(sum(amount_paise) FILTER (WHERE kind = 'earned'), 0),
           COALESCE(sum(amount_paise) FILTER (WHERE kind = 'paid'), 0),
           COALESCE(sum(amount_paise) FILTER (WHERE kind = 'reversed'), 0)
    INTO earned, paid, reversed FROM public.subscription_rider_events WHERE drop_id = NEW.drop_id;
    IF NEW.amount_paise > earned - reversed - (CASE WHEN NEW.kind = 'paid' THEN paid ELSE 0 END) THEN
      RAISE EXCEPTION 'Subscription rider entry exceeds its remaining liability' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
  END IF;
END;
$install_function$;
DO $install_trigger$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.subscription_rider_events'::regclass AND tgname='subscription_rider_event_guard') THEN
    CREATE TRIGGER subscription_rider_event_guard BEFORE INSERT ON public.subscription_rider_events
  FOR EACH ROW EXECUTE FUNCTION public.verify_subscription_rider_event();
  END IF;
END;
$install_trigger$;

REVOKE ALL ON public.subscription_rider_agreements, public.subscription_rider_events FROM PUBLIC;

-- Phase 8 closure for Expo tickets and receipts
-- Source: migrations/20261204_delivery_claim_push_receipts.sql
CREATE TABLE IF NOT EXISTS public.delivery_claim_push_receipts (
  project_id text NOT NULL,
  order_id varchar NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  offer_id text NOT NULL,
  token_hash text NOT NULL,
  registration_hash text NOT NULL,
  ticket_id text,
  state text NOT NULL CHECK (state IN ('pending', 'provider_accepted', 'failed')),
  error_code text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  retry_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, offer_id, token_hash),
  UNIQUE (project_id, ticket_id),
  CHECK (state = 'failed' OR ticket_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS delivery_claim_push_receipts_due
  ON public.delivery_claim_push_receipts(project_id, retry_at) WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS delivery_claim_push_receipts_retention
  ON public.delivery_claim_push_receipts(project_id, created_at) WHERE state <> 'pending';
CREATE INDEX IF NOT EXISTS delivery_claim_push_receipts_order
  ON public.delivery_claim_push_receipts(order_id);

-- Catalog expectations deparsed from the reviewed PostgreSQL 17 reference.
-- Order money defaults are retained from the target. Only their types are migrated.
DO $catalog_validation$
DECLARE drift text;
BEGIN
  WITH expected(kind,relation_name,name,definition) AS (VALUES
    ('column', 'checkout_quotes', 'created_at', 'timestamp without time zone/true/now()'),
    ('column', 'checkout_quotes', 'data', 'jsonb/true/-'),
    ('column', 'checkout_quotes', 'expires_at', 'timestamp without time zone/true/-'),
    ('column', 'checkout_quotes', 'id', 'character varying/true/-'),
    ('column', 'checkout_quotes', 'input_hash', 'text/true/-'),
    ('column', 'checkout_quotes', 'owner', 'text/true/-'),
    ('column', 'delivery_claim_push_jobs', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_jobs', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'delivery_claim_push_jobs', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'retry_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_jobs', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'token', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_receipts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_receipts', 'error_code', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'offer_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_receipts', 'project_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'registration_hash', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'retry_at', 'timestamp with time zone/true/(now() + ''00:15:00''::interval)'),
    ('column', 'delivery_claim_push_receipts', 'state', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'ticket_id', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'token_hash', 'text/true/-'),
    ('column', 'delivery_personnel', 'hybrid_service_pincodes', 'text[]/false/-'),
    ('column', 'delivery_push_devices', 'active_until', 'timestamp with time zone/true/-'),
    ('column', 'delivery_push_devices', 'project_id', 'text/true/-'),
    ('column', 'delivery_push_devices', 'revoke_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_push_devices', 'token', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'actor', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'command', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_events', 'financial_reference', 'text/false/-'),
    ('column', 'hybrid_delivery_events', 'fingerprint', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'hybrid_delivery_events', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_events', 'publish_offer', 'boolean/true/false'),
    ('column', 'hybrid_delivery_events', 'published_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_events', 'revision', 'integer/true/-'),
    ('column', 'hybrid_delivery_events', 'state_after', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_executions', 'deadline_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_executions', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_executions', 'revision', 'integer/true/0'),
    ('column', 'hybrid_delivery_executions', 'snapshot', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'state', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'approved_by', 'character varying/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'config', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_policy_revisions', 'effective_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'kind', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_id', 'uuid/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_key', 'character varying(150)/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_references', 'jsonb/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'reason', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'status', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'updated_by', 'character varying/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'version', 'integer/true/-'),
    ('column', 'order_gateway_attempts', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_attempts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_attempts', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'order_gateway_attempts', 'last_event_at', 'timestamp with time zone/false/-'),
    ('column', 'order_gateway_attempts', 'last_payment_state', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'merchant_order_id', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_attempts', 'payment_session_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'provider', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'provider_order_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'request_key', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_refunds', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_refunds', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_refunds', 'provider_refund_id', 'text/false/-'),
    ('column', 'order_gateway_refunds', 'refund_id', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'state', 'text/true/''created''::text'),
    ('column', 'orders', 'billing_idempotency_key', 'text/false/-'),
    ('column', 'orders', 'billing_quote_id', 'character varying/false/-'),
    ('column', 'orders', 'billing_request_hash', 'text/false/-'),
    ('column', 'orders', 'billing_snapshot', 'jsonb/false/-'),
    ('column', 'orders', 'delivery_fee', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'discount', 'numeric(14,2)/true/0'),
    ('column', 'orders', 'platform_fee', 'numeric(14,2)/true/0'),
    ('column', 'orders', 'subtotal', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'total', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'wallet_amount_used', 'numeric(14,2)/true/0'),
    ('column', 'payment_receipts', 'amount_paise', 'bigint/true/-'),
    ('column', 'payment_receipts', 'currency', 'text/true/-'),
    ('column', 'payment_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'payment_receipts', 'outcome', 'text/true/''received''::text'),
    ('column', 'payment_receipts', 'provider', 'text/true/-'),
    ('column', 'payment_receipts', 'reason', 'text/false/-'),
    ('column', 'payment_receipts', 'recorded_at', 'timestamp with time zone/true/now()'),
    ('column', 'payment_receipts', 'resolved_at', 'timestamp with time zone/false/-'),
    ('column', 'payment_receipts', 'settled_at', 'timestamp with time zone/true/-'),
    ('column', 'payment_receipts', 'transaction_id', 'text/true/-'),
    ('column', 'payment_receipts', 'verified_by', 'character varying/false/-'),
    ('column', 'payment_settings', 'platform_fee_waiver_threshold', 'integer/true/200'),
    ('column', 'payment_verification_log', 'actual_amount', 'numeric(14,2)/false/-'),
    ('column', 'payment_verification_log', 'expected_amount', 'numeric(14,2)/false/-'),
    ('column', 'subscription_rider_agreements', 'approval_reference', 'text/true/-'),
    ('column', 'subscription_rider_agreements', 'approved_by', 'character varying/true/-'),
    ('column', 'subscription_rider_agreements', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_agreements', 'effective_date', 'date/true/-'),
    ('column', 'subscription_rider_agreements', 'funded_drops', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'funding_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'payout_paise', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'plan_paid_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'subscription_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'actor_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'amount_paise', 'integer/true/-'),
    ('column', 'subscription_rider_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_events', 'drop_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'kind', 'text/true/-'),
    ('column', 'subscription_rider_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'subscription_rider_events', 'reason', 'text/false/-'),
    ('column', 'subscription_rider_events', 'reference', 'text/false/-'),
    ('column', 'subscription_rider_events', 'rider_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'subscription_id', 'character varying/true/-'),
    ('column', 'users', 'wallet_balance', 'numeric(14,2)/true/0'),
    ('column', 'wallet_transactions', 'amount', 'numeric(14,2)/true/-'),
    ('column', 'wallet_transactions', 'balance_after', 'numeric(14,2)/true/-'),
    ('column', 'wallet_transactions', 'balance_before', 'numeric(14,2)/true/-'),
    ('constraint', 'checkout_quotes', 'p', 'PRIMARY KEY (id)/true'),
    ('constraint', 'delivery_claim_push_jobs', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_jobs', 'f', 'FOREIGN KEY (token) REFERENCES delivery_push_devices(token) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_jobs', 'p', 'PRIMARY KEY (order_id, token)/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK (((attempts >= 0) AND (attempts <= 8)))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK (((state = ''failed''::text) OR (ticket_id IS NOT NULL)))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK ((state = ANY (ARRAY[''pending''::text, ''provider_accepted''::text, ''failed''::text])))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_receipts', 'p', 'PRIMARY KEY (project_id, offer_id, token_hash)/true'),
    ('constraint', 'delivery_claim_push_receipts', 'u', 'UNIQUE (project_id, ticket_id)/true'),
    ('constraint', 'delivery_personnel', 'hybrid_rider_coverage_chk', 'CHECK (((hybrid_service_pincodes IS NULL) OR ((array_ndims(hybrid_service_pincodes) <= 1) AND (cardinality(hybrid_service_pincodes) <= 1000) AND (array_position(hybrid_service_pincodes, NULL::text) IS NULL) AND (array_to_string(hybrid_service_pincodes, ''|''::text) ~ ''^([0-9]{6}([|][0-9]{6})*)?$''::text))))/true'),
    ('constraint', 'delivery_push_devices', 'f', 'FOREIGN KEY (rider_id) REFERENCES delivery_personnel(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_push_devices', 'p', 'PRIMARY KEY (token)/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK (((published_at IS NULL) OR publish_offer))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(actor) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(command) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(state_after) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((length((operation_id)::text) >= 8))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((revision > 0))/true'),
    ('constraint', 'hybrid_delivery_events', 'f', 'FOREIGN KEY (order_id) REFERENCES hybrid_delivery_executions(order_id) ON DELETE RESTRICT/true'),
    ('constraint', 'hybrid_delivery_events', 'hybrid_delivery_event_operation_uq', 'UNIQUE (order_id, operation_id)/true'),
    ('constraint', 'hybrid_delivery_events', 'p', 'PRIMARY KEY (order_id, revision)/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((((state ->> ''route''::text) = ANY (ARRAY[''hotel_pending''::text, ''platform_offer''::text])) = (deadline_at IS NOT NULL)))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK (((jsonb_typeof(state) = ''object''::text) AND ((state ->> ''route''::text) IS NOT NULL) AND ((state ->> ''route''::text) = ANY (ARRAY[''pending''::text, ''hotel_pending''::text, ''hotel_confirmed''::text, ''platform_offer''::text, ''platform_assigned''::text, ''exception''::text, ''completed''::text, ''cancelled''::text]))))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((jsonb_typeof(snapshot) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((revision >= 0))/true'),
    ('constraint', 'hybrid_delivery_executions', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT/true'),
    ('constraint', 'hybrid_delivery_executions', 'p', 'PRIMARY KEY (order_id)/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((((status = ''approved''::text) AND (approved_by IS NOT NULL) AND (effective_at IS NOT NULL)) OR ((status <> ''approved''::text) AND (approved_by IS NULL))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((jsonb_typeof(config) = ''object''::text) AND ((policy_references IS NULL) OR (jsonb_typeof(policy_references) = ''object''::text))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((length(btrim((policy_key)::text)) > 0) AND ((kind <> ALL (ARRAY[''customerPricing''::text, ''riderFunding''::text])) OR ((policy_key)::text = ''default''::text))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((kind = ANY (ARRAY[''businessType''::text, ''customerPricing''::text, ''hotelPayout''::text, ''riderFunding''::text, ''vendor''::text])))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((status = ANY (ARRAY[''draft''::text, ''approved''::text, ''disabled''::text])))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((version > 0))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'p', 'PRIMARY KEY (kind, policy_key, version)/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((last_payment_state = ANY (ARRAY[''pending''::text, ''failed''::text, ''abandoned''::text])))/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((provider = ANY (ARRAY[''cashfree_sandbox''::text, ''mock''::text])))/true'),
    ('constraint', 'order_gateway_attempts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id)/true'),
    ('constraint', 'order_gateway_attempts', 'p', 'PRIMARY KEY (order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (merchant_order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (provider_order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (request_key)/true'),
    ('constraint', 'order_gateway_refunds', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'order_gateway_refunds', 'c', 'CHECK ((state = ANY (ARRAY[''created''::text, ''pending''::text, ''success''::text, ''failed''::text])))/true'),
    ('constraint', 'order_gateway_refunds', 'f', 'FOREIGN KEY (order_id) REFERENCES order_gateway_attempts(order_id)/true'),
    ('constraint', 'order_gateway_refunds', 'p', 'PRIMARY KEY (refund_id)/true'),
    ('constraint', 'order_gateway_refunds', 'u', 'UNIQUE (provider_refund_id)/true'),
    ('constraint', 'payment_receipts', 'c', 'CHECK ((amount_paise >= 0))/true'),
    ('constraint', 'payment_receipts', 'c', 'CHECK ((outcome = ANY (ARRAY[''received''::text, ''confirmed''::text, ''review_required''::text, ''suspicious''::text])))/true'),
    ('constraint', 'payment_receipts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id)/true'),
    ('constraint', 'payment_receipts', 'f', 'FOREIGN KEY (verified_by) REFERENCES admin_users(id)/true'),
    ('constraint', 'payment_receipts', 'p', 'PRIMARY KEY (provider, transaction_id)/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK (((((payout_paise)::bigint * funded_drops) <= funding_paise) AND (funding_paise <= plan_paid_paise)))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK (((length(approval_reference) >= 8) AND (length(approval_reference) <= 120)))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((funded_drops > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((funding_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((length((approved_by)::text) > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((payout_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((plan_paid_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'f', 'FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_agreements', 'p', 'PRIMARY KEY (subscription_id)/true'),
    ('constraint', 'subscription_rider_agreements', 'u', 'UNIQUE (approval_reference)/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((((kind = ''earned''::text) AND (reference IS NULL)) OR ((kind <> ''earned''::text) AND (reference IS NOT NULL))))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK (((kind <> ''reversed''::text) OR (NULLIF(TRIM(BOTH FROM reason), ''''::text) IS NOT NULL)))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((kind = ANY (ARRAY[''earned''::text, ''paid''::text, ''reversed''::text])))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((length((actor_id)::text) > 0))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((length((operation_id)::text) >= 8))/true'),
    ('constraint', 'subscription_rider_events', 'f', 'FOREIGN KEY (drop_id) REFERENCES subscription_delivery_logs(id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_events', 'f', 'FOREIGN KEY (subscription_id) REFERENCES subscription_rider_agreements(subscription_id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_events', 'p', 'PRIMARY KEY (drop_id, operation_id)/true'),
    ('function', 'public', 'guard_subscription_rider_completion', '6828706e6703f06556bff5eb1a21c7e8'),
    ('function', 'public', 'protect_hybrid_delivery_event', '3e416113d9926d4cf02bc7345955f1f5'),
    ('function', 'public', 'protect_hybrid_delivery_execution', 'd92b9a93f2a212bd95b7849f64a797e8'),
    ('function', 'public', 'protect_hybrid_delivery_order', 'e06fbda363bf238f03f3e5cf1b85b6b7'),
    ('function', 'public', 'protect_managed_legacy_chef_payout', '0dd58e1bc1630ee14c65f52979aa5b3d'),
    ('function', 'public', 'protect_order_bill', '58368a03d60b30b13692b87f1d34ba5d'),
    ('function', 'public', 'protect_subscription_rider_history', '7ead076bd20ab3eda6bba6d23597ac95'),
    ('function', 'public', 'reject_hybrid_delivery_policy_revision_changes', 'cc198e15afd43cdab91283de60cecbe3'),
    ('function', 'public', 'reject_hybrid_delivery_truncate', '55cb2cd8a6259d249d1405db4f20e2d1'),
    ('function', 'public', 'require_hybrid_delivery_execution', '6cdb24820c824bb9a82d0da77ad8d67e'),
    ('function', 'public', 'verify_subscription_rider_event', '1bc324d22bde6f1682a7a21121256fe4'),
    ('index', 'checkout_quotes', 'checkout_quotes_expiry_idx', 'CREATE INDEX checkout_quotes_expiry_idx ON public.checkout_quotes USING btree (expires_at)/true'),
    ('index', 'delivery_claim_push_jobs', 'delivery_claim_push_retry', 'CREATE INDEX delivery_claim_push_retry ON public.delivery_claim_push_jobs USING btree (retry_at)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_due', 'CREATE INDEX delivery_claim_push_receipts_due ON public.delivery_claim_push_receipts USING btree (project_id, retry_at) WHERE (state = ''pending''::text)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_order', 'CREATE INDEX delivery_claim_push_receipts_order ON public.delivery_claim_push_receipts USING btree (order_id)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_retention', 'CREATE INDEX delivery_claim_push_receipts_retention ON public.delivery_claim_push_receipts USING btree (project_id, created_at) WHERE (state <> ''pending''::text)/true'),
    ('index', 'delivery_personnel', 'hybrid_rider_coverage_idx', 'CREATE INDEX hybrid_rider_coverage_idx ON public.delivery_personnel USING gin (hybrid_service_pincodes) WHERE is_active/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_financial_reference_uq', 'CREATE UNIQUE INDEX hybrid_delivery_financial_reference_uq ON public.hybrid_delivery_events USING btree (financial_reference) WHERE (financial_reference IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_normalized_financial_reference_uq', 'CREATE UNIQUE INDEX hybrid_delivery_normalized_financial_reference_uq ON public.hybrid_delivery_events USING btree (lower(financial_reference)) WHERE (financial_reference IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_offer_outbox_idx', 'CREATE INDEX hybrid_delivery_offer_outbox_idx ON public.hybrid_delivery_events USING btree (created_at, order_id) WHERE (publish_offer AND (published_at IS NULL))/true'),
    ('index', 'hybrid_delivery_executions', 'hybrid_delivery_due_idx', 'CREATE INDEX hybrid_delivery_due_idx ON public.hybrid_delivery_executions USING btree (deadline_at, order_id) WHERE (deadline_at IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_policy_revisions', 'hybrid_policy_identity_version_uq', 'CREATE UNIQUE INDEX hybrid_policy_identity_version_uq ON public.hybrid_delivery_policy_revisions USING btree (policy_id, version)/true'),
    ('index', 'order_gateway_refunds', 'order_gateway_refunds_order_idx', 'CREATE INDEX order_gateway_refunds_order_idx ON public.order_gateway_refunds USING btree (order_id)/true'),
    ('index', 'payment_receipts', 'payment_receipts_one_confirmation', 'CREATE UNIQUE INDEX payment_receipts_one_confirmation ON public.payment_receipts USING btree (order_id) WHERE (outcome = ''confirmed''::text)/true'),
    ('index', 'payment_receipts', 'payment_receipts_review_queue', 'CREATE INDEX payment_receipts_review_queue ON public.payment_receipts USING btree (outcome, recorded_at)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_account_history', 'CREATE INDEX subscription_rider_account_history ON public.subscription_rider_events USING btree (rider_id, created_at)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_agreement_history', 'CREATE INDEX subscription_rider_agreement_history ON public.subscription_rider_events USING btree (subscription_id, drop_id)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_one_earning', 'CREATE UNIQUE INDEX subscription_rider_one_earning ON public.subscription_rider_events USING btree (drop_id) WHERE (kind = ''earned''::text)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_reference_uq', 'CREATE UNIQUE INDEX subscription_rider_reference_uq ON public.subscription_rider_events USING btree (lower(reference)) WHERE (reference IS NOT NULL)/true'),
    ('table', 'checkout_quotes', '-', 'r/p'),
    ('table', 'delivery_claim_push_jobs', '-', 'r/p'),
    ('table', 'delivery_claim_push_receipts', '-', 'r/p'),
    ('table', 'delivery_push_devices', '-', 'r/p'),
    ('table', 'hybrid_delivery_events', '-', 'r/p'),
    ('table', 'hybrid_delivery_executions', '-', 'r/p'),
    ('table', 'hybrid_delivery_policy_revisions', '-', 'r/p'),
    ('table', 'order_gateway_attempts', '-', 'r/p'),
    ('table', 'order_gateway_refunds', '-', 'r/p'),
    ('table', 'payment_receipts', '-', 'r/p'),
    ('table', 'subscription_rider_agreements', '-', 'r/p'),
    ('table', 'subscription_rider_events', '-', 'r/p'),
    ('trigger', 'hybrid_delivery_events', 'hybrid_delivery_event_immutable', 'CREATE TRIGGER hybrid_delivery_event_immutable BEFORE DELETE OR UPDATE ON public.hybrid_delivery_events FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_event()/true'),
    ('trigger', 'hybrid_delivery_events', 'hybrid_delivery_event_no_truncate', 'CREATE TRIGGER hybrid_delivery_event_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_events FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()/true'),
    ('trigger', 'hybrid_delivery_executions', 'hybrid_delivery_execution_immutable', 'CREATE TRIGGER hybrid_delivery_execution_immutable BEFORE DELETE OR UPDATE ON public.hybrid_delivery_executions FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_execution()/true'),
    ('trigger', 'hybrid_delivery_executions', 'hybrid_delivery_execution_no_truncate', 'CREATE TRIGGER hybrid_delivery_execution_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_executions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()/true'),
    ('trigger', 'hybrid_delivery_policy_revisions', 'hybrid_policy_revisions_append_only', 'CREATE TRIGGER hybrid_policy_revisions_append_only BEFORE DELETE OR UPDATE OR TRUNCATE ON public.hybrid_delivery_policy_revisions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_policy_revision_changes()/true'),
    ('trigger', 'orders', 'hybrid_delivery_enrollment_guard', 'CREATE CONSTRAINT TRIGGER hybrid_delivery_enrollment_guard AFTER INSERT ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.billing_snapshot -> ''hybridDeliveryVersion''::text) = ''1''::jsonb)) EXECUTE FUNCTION require_hybrid_delivery_execution()/true'),
    ('trigger', 'orders', 'hybrid_delivery_order_guard', 'CREATE TRIGGER hybrid_delivery_order_guard BEFORE DELETE OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_order()/true'),
    ('trigger', 'orders', 'protect_order_bill_trigger', 'CREATE TRIGGER protect_order_bill_trigger BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_order_bill()/true'),
    ('trigger', 'payout_transactions', 'hybrid_delivery_legacy_payout_guard', 'CREATE TRIGGER hybrid_delivery_legacy_payout_guard BEFORE INSERT OR UPDATE ON public.payout_transactions FOR EACH ROW EXECUTE FUNCTION protect_managed_legacy_chef_payout()/true'),
    ('trigger', 'subscription_delivery_logs', 'subscription_rider_completion_guard', 'CREATE TRIGGER subscription_rider_completion_guard BEFORE INSERT OR DELETE OR UPDATE ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION guard_subscription_rider_completion()/true'),
    ('trigger', 'subscription_rider_agreements', 'subscription_rider_agreement_immutable', 'CREATE TRIGGER subscription_rider_agreement_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_agreements FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()/true'),
    ('trigger', 'subscription_rider_events', 'subscription_rider_event_guard', 'CREATE TRIGGER subscription_rider_event_guard BEFORE INSERT ON public.subscription_rider_events FOR EACH ROW EXECUTE FUNCTION verify_subscription_rider_event()/true'),
    ('trigger', 'subscription_rider_events', 'subscription_rider_event_immutable', 'CREATE TRIGGER subscription_rider_event_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_events FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()/true')
  ), observed AS (
SELECT 'table' AS kind, r.relname::text AS relation_name, '-'::text AS name, r.relkind::text || '/' || r.relpersistence::text AS definition
  FROM pg_class r WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
UNION ALL
SELECT 'column', r.relname, a.attname, format_type(a.atttypid,a.atttypmod) || '/' || a.attnotnull || '/' || COALESCE(pg_get_expr(d.adbin,d.adrelid),'-')
  FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
  WHERE r.relnamespace='public'::regnamespace AND a.attnum>0 AND NOT a.attisdropped
    AND (r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') OR (r.relname,a.attname) IN (
    ('orders', 'billing_snapshot'),
    ('orders', 'billing_quote_id'),
    ('orders', 'billing_idempotency_key'),
    ('orders', 'billing_request_hash'),
    ('payment_settings', 'platform_fee_waiver_threshold'),
    ('delivery_personnel', 'hybrid_service_pincodes'),
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
    ))
UNION ALL
SELECT 'constraint', r.relname,
    CASE WHEN c.conname IN ('hybrid_delivery_event_operation_uq','hybrid_rider_coverage_chk') THEN c.conname::text ELSE c.contype::text END,
    pg_get_constraintdef(c.oid) || '/' || c.convalidated
  FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid WHERE r.relnamespace='public'::regnamespace
    AND (r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') OR (r.relname='delivery_personnel' AND c.conname='hybrid_rider_coverage_chk'))
UNION ALL
SELECT 'index', r.relname, x.relname, pg_get_indexdef(x.oid) || '/' || (i.indisready AND i.indisvalid AND i.indislive)
  FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid
  WHERE r.relnamespace='public'::regnamespace AND x.relname IN ('checkout_quotes_expiry_idx', 'payment_receipts_one_confirmation', 'payment_receipts_review_queue', 'order_gateway_refunds_order_idx', 'hybrid_policy_identity_version_uq', 'hybrid_rider_coverage_idx', 'hybrid_delivery_due_idx', 'hybrid_delivery_financial_reference_uq', 'hybrid_delivery_offer_outbox_idx', 'delivery_claim_push_retry', 'subscription_rider_one_earning', 'subscription_rider_reference_uq', 'subscription_rider_account_history', 'subscription_rider_agreement_history', 'hybrid_delivery_normalized_financial_reference_uq', 'delivery_claim_push_receipts_due', 'delivery_claim_push_receipts_retention', 'delivery_claim_push_receipts_order')
UNION ALL
SELECT 'function', 'public', p.proname, md5(regexp_replace(btrim(pg_get_functiondef(p.oid)), '[[:space:]]+', ' ', 'g'))
  FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.pronargs=0 AND p.prokind='f'
    AND p.proname IN ('protect_order_bill', 'reject_hybrid_delivery_policy_revision_changes', 'protect_hybrid_delivery_execution', 'protect_hybrid_delivery_event', 'reject_hybrid_delivery_truncate', 'protect_hybrid_delivery_order', 'require_hybrid_delivery_execution', 'protect_managed_legacy_chef_payout', 'protect_subscription_rider_history', 'guard_subscription_rider_completion', 'verify_subscription_rider_event')
UNION ALL
SELECT 'trigger', r.relname, t.tgname, pg_get_triggerdef(t.oid) || '/' || (t.tgenabled IN ('O','A'))
  FROM pg_trigger t JOIN pg_class r ON r.oid=t.tgrelid WHERE r.relnamespace='public'::regnamespace AND NOT t.tgisinternal
    AND (r.relname,t.tgname) IN (
    ('orders', 'protect_order_bill_trigger'),
    ('hybrid_delivery_policy_revisions', 'hybrid_policy_revisions_append_only'),
    ('hybrid_delivery_executions', 'hybrid_delivery_execution_immutable'),
    ('hybrid_delivery_events', 'hybrid_delivery_event_immutable'),
    ('hybrid_delivery_executions', 'hybrid_delivery_execution_no_truncate'),
    ('hybrid_delivery_events', 'hybrid_delivery_event_no_truncate'),
    ('orders', 'hybrid_delivery_order_guard'),
    ('orders', 'hybrid_delivery_enrollment_guard'),
    ('payout_transactions', 'hybrid_delivery_legacy_payout_guard'),
    ('subscription_rider_agreements', 'subscription_rider_agreement_immutable'),
    ('subscription_rider_events', 'subscription_rider_event_immutable'),
    ('subscription_delivery_logs', 'subscription_rider_completion_guard'),
    ('subscription_rider_events', 'subscription_rider_event_guard')
    )
  ) SELECT string_agg(format('%s %s.%s',e.kind,e.relation_name,e.name), ', ' ORDER BY e.kind,e.relation_name,e.name) INTO drift
    FROM expected e WHERE NOT EXISTS (
      SELECT 1 FROM observed o WHERE (o.kind,o.relation_name,o.name)=(e.kind,e.relation_name,e.name)
        AND (o.definition=e.definition OR (e.kind='column' AND (e.relation_name,e.name) IN (
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
        ) AND split_part(o.definition,'/',1)='numeric(14,2)'))
    );
  IF drift IS NOT NULL THEN RAISE EXCEPTION 'Migration catalog is missing or incompatible: %', drift; END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('billing_quote_id','orders_billing_quote_unique'), ('billing_idempotency_key','orders_billing_idempotency_unique')) k(column_name,index_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid
      WHERE a.attname=k.column_name AND i.indrelid='public.orders'::regclass AND i.indnkeyatts=1 AND i.indnatts=1
      AND i.indkey[0]=a.attnum AND i.indisunique AND i.indimmediate AND i.indisvalid AND i.indisready AND i.indislive
      AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL
      AND i.indcollation[0]=a.attcollation AND EXISTS (SELECT 1 FROM pg_opclass op WHERE op.oid=i.indclass[0] AND op.opcdefault))
  ) THEN RAISE EXCEPTION 'Missing valid, immediate unique order quote/idempotency key'; END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid
    WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
      AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND NOT a.atthasdef AND a.attidentity=''
      AND (r.relname,a.attname) NOT IN (
    ('checkout_quotes', 'created_at'),
    ('checkout_quotes', 'data'),
    ('checkout_quotes', 'expires_at'),
    ('checkout_quotes', 'id'),
    ('checkout_quotes', 'input_hash'),
    ('checkout_quotes', 'owner'),
    ('delivery_claim_push_jobs', 'attempts'),
    ('delivery_claim_push_jobs', 'expires_at'),
    ('delivery_claim_push_jobs', 'order_id'),
    ('delivery_claim_push_jobs', 'retry_at'),
    ('delivery_claim_push_jobs', 'rider_id'),
    ('delivery_claim_push_jobs', 'token'),
    ('delivery_claim_push_receipts', 'attempts'),
    ('delivery_claim_push_receipts', 'created_at'),
    ('delivery_claim_push_receipts', 'error_code'),
    ('delivery_claim_push_receipts', 'offer_id'),
    ('delivery_claim_push_receipts', 'order_id'),
    ('delivery_claim_push_receipts', 'project_id'),
    ('delivery_claim_push_receipts', 'registration_hash'),
    ('delivery_claim_push_receipts', 'retry_at'),
    ('delivery_claim_push_receipts', 'state'),
    ('delivery_claim_push_receipts', 'ticket_id'),
    ('delivery_claim_push_receipts', 'token_hash'),
    ('delivery_push_devices', 'active_until'),
    ('delivery_push_devices', 'project_id'),
    ('delivery_push_devices', 'revoke_hash'),
    ('delivery_push_devices', 'rider_id'),
    ('delivery_push_devices', 'token'),
    ('hybrid_delivery_events', 'actor'),
    ('hybrid_delivery_events', 'command'),
    ('hybrid_delivery_events', 'created_at'),
    ('hybrid_delivery_events', 'financial_reference'),
    ('hybrid_delivery_events', 'fingerprint'),
    ('hybrid_delivery_events', 'operation_id'),
    ('hybrid_delivery_events', 'order_id'),
    ('hybrid_delivery_events', 'publish_offer'),
    ('hybrid_delivery_events', 'published_at'),
    ('hybrid_delivery_events', 'revision'),
    ('hybrid_delivery_events', 'state_after'),
    ('hybrid_delivery_executions', 'created_at'),
    ('hybrid_delivery_executions', 'deadline_at'),
    ('hybrid_delivery_executions', 'order_id'),
    ('hybrid_delivery_executions', 'revision'),
    ('hybrid_delivery_executions', 'snapshot'),
    ('hybrid_delivery_executions', 'state'),
    ('hybrid_delivery_policy_revisions', 'approved_by'),
    ('hybrid_delivery_policy_revisions', 'config'),
    ('hybrid_delivery_policy_revisions', 'created_at'),
    ('hybrid_delivery_policy_revisions', 'effective_at'),
    ('hybrid_delivery_policy_revisions', 'kind'),
    ('hybrid_delivery_policy_revisions', 'policy_id'),
    ('hybrid_delivery_policy_revisions', 'policy_key'),
    ('hybrid_delivery_policy_revisions', 'policy_references'),
    ('hybrid_delivery_policy_revisions', 'reason'),
    ('hybrid_delivery_policy_revisions', 'status'),
    ('hybrid_delivery_policy_revisions', 'updated_by'),
    ('hybrid_delivery_policy_revisions', 'version'),
    ('order_gateway_attempts', 'amount_paise'),
    ('order_gateway_attempts', 'created_at'),
    ('order_gateway_attempts', 'expires_at'),
    ('order_gateway_attempts', 'last_event_at'),
    ('order_gateway_attempts', 'last_payment_state'),
    ('order_gateway_attempts', 'merchant_order_id'),
    ('order_gateway_attempts', 'order_id'),
    ('order_gateway_attempts', 'payment_session_id'),
    ('order_gateway_attempts', 'provider'),
    ('order_gateway_attempts', 'provider_order_id'),
    ('order_gateway_attempts', 'request_key'),
    ('order_gateway_refunds', 'amount_paise'),
    ('order_gateway_refunds', 'created_at'),
    ('order_gateway_refunds', 'order_id'),
    ('order_gateway_refunds', 'provider_refund_id'),
    ('order_gateway_refunds', 'refund_id'),
    ('order_gateway_refunds', 'state'),
    ('payment_receipts', 'amount_paise'),
    ('payment_receipts', 'currency'),
    ('payment_receipts', 'order_id'),
    ('payment_receipts', 'outcome'),
    ('payment_receipts', 'provider'),
    ('payment_receipts', 'reason'),
    ('payment_receipts', 'recorded_at'),
    ('payment_receipts', 'resolved_at'),
    ('payment_receipts', 'settled_at'),
    ('payment_receipts', 'transaction_id'),
    ('payment_receipts', 'verified_by'),
    ('subscription_rider_agreements', 'approval_reference'),
    ('subscription_rider_agreements', 'approved_by'),
    ('subscription_rider_agreements', 'created_at'),
    ('subscription_rider_agreements', 'effective_date'),
    ('subscription_rider_agreements', 'funded_drops'),
    ('subscription_rider_agreements', 'funding_paise'),
    ('subscription_rider_agreements', 'payout_paise'),
    ('subscription_rider_agreements', 'plan_paid_paise'),
    ('subscription_rider_agreements', 'subscription_id'),
    ('subscription_rider_events', 'actor_id'),
    ('subscription_rider_events', 'amount_paise'),
    ('subscription_rider_events', 'created_at'),
    ('subscription_rider_events', 'drop_id'),
    ('subscription_rider_events', 'kind'),
    ('subscription_rider_events', 'operation_id'),
    ('subscription_rider_events', 'reason'),
    ('subscription_rider_events', 'reference'),
    ('subscription_rider_events', 'rider_id'),
    ('subscription_rider_events', 'subscription_id')
      )
  ) THEN RAISE EXCEPTION 'A package table has an unexpected required column without a default'; END IF;
END;
$catalog_validation$;

-- Source: 03_REQUIRED_SEED_DATA.sql
SET LOCAL search_path=public,pg_catalog;
-- No required seed rows. Legacy defaults remain effective when approved policies are absent.
-- The DDL supplies the existing platform_fee_waiver_threshold default if adding that column.
-- Configure verified policy revisions and funded agreements through existing Admin workflows.

SELECT kind, status, count(*) AS revisions
FROM public.hybrid_delivery_policy_revisions
GROUP BY kind,status ORDER BY kind,status;

SELECT count(*) AS funded_agreements FROM public.subscription_rider_agreements;
SELECT 'No required seed rows. Existing values and policies are preserved.' AS seed_result;

-- Source: 04_DATA_BACKFILL.sql
SET LOCAL search_path=public,pg_catalog;
-- No historical backfill is required. Existing bills, wallet entries, refunds and earnings stay as recorded.
-- The only required monetary transformation is the exact type widening guarded in 02.
-- A missing source quote or execution must be recovered from evidence rather than reconstructed here.

SELECT count(*) FILTER (WHERE o.billing_quote_id IS NOT NULL AND q.id IS NULL) AS order_quote_links_missing,
       count(*) FILTER (WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb
         AND (e.order_id IS NULL OR q.id IS NULL)) AS managed_orders_missing_evidence,
       count(*) FILTER (WHERE o.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb) AS legacy_orders
FROM public.orders o LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id;

SELECT 'No required historical updates. Recover missing records through approved reconciliation.' AS backfill_result;

-- Source: 05_POST_MIGRATION_VALIDATION.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL search_path = pg_catalog, public;
SELECT current_database() AS database_name, current_user AS review_role,
  current_setting('server_version') AS postgres_version, 'public' AS schema_name;
-- Check types of existing application objects which these migrations reuse.
DO $baseline$
DECLARE missing text;
BEGIN
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer is required by the migration checks';
  END IF;
  WITH expected(relation_name, column_name, type_name) AS (VALUES
    ('admin_users', 'id', 'varchar'),
    ('categories', 'id', 'varchar'),
    ('chefs', 'id', 'text'),
    ('chefs', 'chef_type', 'text'),
    ('chefs', 'category_id', 'text'),
    ('chefs', 'free_delivery_threshold', 'integer'),
    ('chefs', 'max_delivery_distance_km', 'integer'),
    ('chefs', 'fulfillment_mode', 'public.fulfillment_mode'),
    ('products', 'id', 'text'),
    ('products', 'hotel_price', 'integer'),
    ('product_variants', 'id', 'text'),
    ('product_variants', 'hotel_price', 'integer'),
    ('orders', 'id', 'varchar'),
    ('orders', 'items', 'jsonb'),
    ('orders', 'status', 'text'),
    ('orders', 'payment_status', 'public.payment_status'),
    ('orders', 'chef_id', 'text'),
    ('orders', 'chef_name', 'text'),
    ('orders', 'is_reassigned', 'boolean'),
    ('orders', 'assigned_to', 'text'),
    ('orders', 'assigned_at', 'timestamp'),
    ('orders', 'delivery_person_name', 'text'),
    ('orders', 'delivery_person_phone', 'text'),
    ('orders', 'delivery_accepted_at', 'timestamptz'),
    ('orders', 'prepared_at', 'timestamptz'),
    ('orders', 'picked_up_at', 'timestamp'),
    ('orders', 'delivered_at', 'timestamp'),
    ('orders', 'delivery_partner_payout', 'integer'),
    ('delivery_personnel', 'id', 'varchar'),
    ('delivery_personnel', 'is_active', 'boolean'),
    ('delivery_personnel', 'status', 'public.delivery_personnel_status'),
    ('delivery_settings', 'id', 'varchar'),
    ('delivery_settings', 'name', 'text'),
    ('delivery_settings', 'pincode', 'varchar'),
    ('delivery_settings', 'price', 'integer'),
    ('delivery_settings', 'min_distance', 'numeric'),
    ('delivery_settings', 'max_distance', 'numeric'),
    ('delivery_settings', 'is_active', 'boolean'),
    ('delivery_settings', 'min_order_amount', 'integer'),
    ('delivery_partner_payouts', 'id', 'varchar'),
    ('delivery_partner_payouts', 'pincode', 'varchar'),
    ('delivery_partner_payouts', 'min_distance', 'numeric'),
    ('delivery_partner_payouts', 'max_distance', 'numeric'),
    ('delivery_partner_payouts', 'payout_amount', 'integer'),
    ('delivery_partner_payouts', 'is_active', 'boolean'),
    ('payout_transactions', 'id', 'varchar'),
    ('payout_transactions', 'order_id', 'varchar'),
    ('subscriptions', 'id', 'varchar'),
    ('subscriptions', 'is_paid', 'boolean'),
    ('subscriptions', 'final_amount', 'integer'),
    ('subscriptions', 'remaining_deliveries', 'integer'),
    ('subscriptions', 'next_delivery_date', 'timestamp'),
    ('subscriptions', 'last_delivery_date', 'timestamp'),
    ('subscriptions', 'delivery_history', 'jsonb'),
    ('subscriptions', 'updated_at', 'timestamp'),
    ('subscriptions', 'status', 'public.subscription_status'),
    ('subscription_plans', 'id', 'varchar'),
    ('subscription_plans', 'category_id', 'varchar'),
    ('subscription_plans', 'price', 'integer'),
    ('subscription_delivery_logs', 'id', 'varchar'),
    ('subscription_delivery_logs', 'subscription_id', 'varchar'),
    ('subscription_delivery_logs', 'delivery_person_id', 'varchar'),
    ('subscription_delivery_logs', 'date', 'timestamp'),
    ('subscription_delivery_logs', 'time', 'text'),
    ('subscription_delivery_logs', 'status', 'public.delivery_log_status'),
    ('subscription_delivery_logs', 'updated_at', 'timestamp'),
    ('pending_broadcasts', 'id', 'varchar'),
    ('pending_broadcasts', 'recipient_id', 'varchar'),
    ('pending_broadcasts', 'recipient_type', 'varchar'),
    ('pending_broadcasts', 'event_type', 'varchar'),
    ('pending_broadcasts', 'payload', 'jsonb'),
    ('pending_broadcasts', 'is_delivered', 'boolean'),
    ('push_subscriptions', 'id', 'varchar'),
    ('push_subscriptions', 'user_id', 'varchar'),
    ('push_subscriptions', 'user_type', 'varchar'),
    ('push_subscriptions', 'is_active', 'boolean'),
    ('payment_settings', 'id', 'varchar'),
    ('payment_verification_log', 'id', 'varchar'),
    ('users', 'id', 'varchar'),
    ('wallet_transactions', 'id', 'varchar')
  ), actual AS (
    SELECT e.*, r.oid AS relation_oid, r.relkind, a.atttypid, a.atttypmod, t.typtype
    FROM expected e
    LEFT JOIN pg_class r ON r.oid=to_regclass(format('public.%I',e.relation_name))
    LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped
    LEFT JOIN pg_type t ON t.oid=a.atttypid
  ), checks AS (
    SELECT a.*, CASE
      WHEN relation_oid IS NULL THEN 'missing public table'
      WHEN relkind <> 'r' THEN format('relation kind %s',relkind)
      WHEN atttypid IS NULL THEN 'missing column'
      WHEN atttypid=to_regtype(type_name)::oid THEN NULL
      -- The existing string IDs use compatible equality, including foreign keys and varchar[] queries.
      WHEN type_name IN ('text','varchar') AND atttypid IN ('text'::regtype,'varchar'::regtype) THEN NULL
      -- The existing browser push ID is opaque and has no Hybrid Delivery foreign key.
      WHEN relation_name='push_subscriptions' AND column_name='id' AND atttypid='uuid'::regtype THEN NULL
      -- Older subscription schemas use string statuses and store plan prices as decimal rupees.
      WHEN type_name IN ('public.subscription_status','public.delivery_log_status')
        AND (atttypid IN ('text'::regtype,'varchar'::regtype) OR typtype='e') THEN NULL
      WHEN relation_name='subscription_plans' AND column_name='price' AND atttypid='numeric'::regtype THEN NULL
      ELSE format_type(atttypid,atttypmod)
    END AS issue
    FROM actual a
  ) SELECT string_agg(format('%I.%I: found %s, expected %s',relation_name,column_name,issue,type_name),
      E'\n' ORDER BY relation_name,column_name)
    INTO missing FROM checks WHERE issue IS NOT NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing or incompatible application prerequisites'
      USING DETAIL=missing, HINT='Resolve the listed schema differences before running 02. The inspection file is read-only.';
  END IF;
  SELECT string_agg(t.name, ', ') INTO missing FROM unnest(ARRAY['orders', 'admin_users', 'delivery_personnel', 'subscriptions', 'subscription_delivery_logs', 'pending_broadcasts']) t(name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
      WHERE c.conrelid=to_regclass(format('public.%I',t.name)) AND c.contype='p' AND c.convalidated
        AND cardinality(c.conkey)=1 AND a.attname='id'
    );
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing id primary key on: %', missing; END IF;
  SELECT string_agg(format('%I.%I (%s) lacks %L',l.relation_name,l.column_name,format_type(a.atttypid,a.atttypmod),l.label),
      E'\n' ORDER BY l.relation_name,l.column_name,l.label) INTO missing
  FROM (VALUES
    ('orders','payment_status','pending'),('orders','payment_status','pending_verification'),
    ('orders','payment_status','paid'),('orders','payment_status','confirmed'),
    ('delivery_personnel','status','available'),('delivery_personnel','status','busy'),('delivery_personnel','status','offline'),
    ('subscription_delivery_logs','status','scheduled'),('subscription_delivery_logs','status','preparing'),
    ('subscription_delivery_logs','status','prepared'),('subscription_delivery_logs','status','accepted_by_delivery'),
    ('subscription_delivery_logs','status','out_for_delivery'),('subscription_delivery_logs','status','delivered'),
    ('subscription_delivery_logs','status','missed'),('subscription_delivery_logs','status','skipped'),
    ('subscriptions','status','active'),('subscriptions','status','paused'),('subscriptions','status','cancelled'),
    ('subscriptions','status','expired')
  ) AS l(relation_name,column_name,label)
  JOIN pg_attribute a ON a.attrelid=to_regclass(format('public.%I',l.relation_name))
    AND a.attname=l.column_name AND a.attnum>0 AND NOT a.attisdropped
  JOIN pg_type t ON t.oid=a.atttypid AND t.typtype='e'
  WHERE NOT EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid=a.atttypid AND e.enumlabel=l.label);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'An existing lifecycle enum is missing required values' USING DETAIL=missing;
  END IF;
END;
$baseline$;

-- Catalog expectations deparsed from the reviewed PostgreSQL 17 reference.
-- Order money defaults are retained from the target. Only their types are migrated.
DO $catalog_validation$
DECLARE drift text;
BEGIN
  WITH expected(kind,relation_name,name,definition) AS (VALUES
    ('column', 'checkout_quotes', 'created_at', 'timestamp without time zone/true/now()'),
    ('column', 'checkout_quotes', 'data', 'jsonb/true/-'),
    ('column', 'checkout_quotes', 'expires_at', 'timestamp without time zone/true/-'),
    ('column', 'checkout_quotes', 'id', 'character varying/true/-'),
    ('column', 'checkout_quotes', 'input_hash', 'text/true/-'),
    ('column', 'checkout_quotes', 'owner', 'text/true/-'),
    ('column', 'delivery_claim_push_jobs', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_jobs', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'delivery_claim_push_jobs', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'retry_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_jobs', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_jobs', 'token', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'attempts', 'integer/true/0'),
    ('column', 'delivery_claim_push_receipts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'delivery_claim_push_receipts', 'error_code', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'offer_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'delivery_claim_push_receipts', 'project_id', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'registration_hash', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'retry_at', 'timestamp with time zone/true/(now() + ''00:15:00''::interval)'),
    ('column', 'delivery_claim_push_receipts', 'state', 'text/true/-'),
    ('column', 'delivery_claim_push_receipts', 'ticket_id', 'text/false/-'),
    ('column', 'delivery_claim_push_receipts', 'token_hash', 'text/true/-'),
    ('column', 'delivery_personnel', 'hybrid_service_pincodes', 'text[]/false/-'),
    ('column', 'delivery_push_devices', 'active_until', 'timestamp with time zone/true/-'),
    ('column', 'delivery_push_devices', 'project_id', 'text/true/-'),
    ('column', 'delivery_push_devices', 'revoke_hash', 'text/true/-'),
    ('column', 'delivery_push_devices', 'rider_id', 'character varying/true/-'),
    ('column', 'delivery_push_devices', 'token', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'actor', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'command', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_events', 'financial_reference', 'text/false/-'),
    ('column', 'hybrid_delivery_events', 'fingerprint', 'text/true/-'),
    ('column', 'hybrid_delivery_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'hybrid_delivery_events', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_events', 'publish_offer', 'boolean/true/false'),
    ('column', 'hybrid_delivery_events', 'published_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_events', 'revision', 'integer/true/-'),
    ('column', 'hybrid_delivery_events', 'state_after', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_executions', 'deadline_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_executions', 'order_id', 'character varying/true/-'),
    ('column', 'hybrid_delivery_executions', 'revision', 'integer/true/0'),
    ('column', 'hybrid_delivery_executions', 'snapshot', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_executions', 'state', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'approved_by', 'character varying/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'config', 'jsonb/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'hybrid_delivery_policy_revisions', 'effective_at', 'timestamp with time zone/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'kind', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_id', 'uuid/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_key', 'character varying(150)/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'policy_references', 'jsonb/false/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'reason', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'status', 'text/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'updated_by', 'character varying/true/-'),
    ('column', 'hybrid_delivery_policy_revisions', 'version', 'integer/true/-'),
    ('column', 'order_gateway_attempts', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_attempts', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_attempts', 'expires_at', 'timestamp with time zone/true/-'),
    ('column', 'order_gateway_attempts', 'last_event_at', 'timestamp with time zone/false/-'),
    ('column', 'order_gateway_attempts', 'last_payment_state', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'merchant_order_id', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_attempts', 'payment_session_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'provider', 'text/true/-'),
    ('column', 'order_gateway_attempts', 'provider_order_id', 'text/false/-'),
    ('column', 'order_gateway_attempts', 'request_key', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'amount_paise', 'bigint/true/-'),
    ('column', 'order_gateway_refunds', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'order_gateway_refunds', 'order_id', 'character varying/true/-'),
    ('column', 'order_gateway_refunds', 'provider_refund_id', 'text/false/-'),
    ('column', 'order_gateway_refunds', 'refund_id', 'uuid/true/-'),
    ('column', 'order_gateway_refunds', 'state', 'text/true/''created''::text'),
    ('column', 'orders', 'billing_idempotency_key', 'text/false/-'),
    ('column', 'orders', 'billing_quote_id', 'character varying/false/-'),
    ('column', 'orders', 'billing_request_hash', 'text/false/-'),
    ('column', 'orders', 'billing_snapshot', 'jsonb/false/-'),
    ('column', 'orders', 'delivery_fee', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'discount', 'numeric(14,2)/true/0'),
    ('column', 'orders', 'platform_fee', 'numeric(14,2)/true/0'),
    ('column', 'orders', 'subtotal', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'total', 'numeric(14,2)/true/-'),
    ('column', 'orders', 'wallet_amount_used', 'numeric(14,2)/true/0'),
    ('column', 'payment_receipts', 'amount_paise', 'bigint/true/-'),
    ('column', 'payment_receipts', 'currency', 'text/true/-'),
    ('column', 'payment_receipts', 'order_id', 'character varying/true/-'),
    ('column', 'payment_receipts', 'outcome', 'text/true/''received''::text'),
    ('column', 'payment_receipts', 'provider', 'text/true/-'),
    ('column', 'payment_receipts', 'reason', 'text/false/-'),
    ('column', 'payment_receipts', 'recorded_at', 'timestamp with time zone/true/now()'),
    ('column', 'payment_receipts', 'resolved_at', 'timestamp with time zone/false/-'),
    ('column', 'payment_receipts', 'settled_at', 'timestamp with time zone/true/-'),
    ('column', 'payment_receipts', 'transaction_id', 'text/true/-'),
    ('column', 'payment_receipts', 'verified_by', 'character varying/false/-'),
    ('column', 'payment_settings', 'platform_fee_waiver_threshold', 'integer/true/200'),
    ('column', 'payment_verification_log', 'actual_amount', 'numeric(14,2)/false/-'),
    ('column', 'payment_verification_log', 'expected_amount', 'numeric(14,2)/false/-'),
    ('column', 'subscription_rider_agreements', 'approval_reference', 'text/true/-'),
    ('column', 'subscription_rider_agreements', 'approved_by', 'character varying/true/-'),
    ('column', 'subscription_rider_agreements', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_agreements', 'effective_date', 'date/true/-'),
    ('column', 'subscription_rider_agreements', 'funded_drops', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'funding_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'payout_paise', 'integer/true/-'),
    ('column', 'subscription_rider_agreements', 'plan_paid_paise', 'bigint/true/-'),
    ('column', 'subscription_rider_agreements', 'subscription_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'actor_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'amount_paise', 'integer/true/-'),
    ('column', 'subscription_rider_events', 'created_at', 'timestamp with time zone/true/now()'),
    ('column', 'subscription_rider_events', 'drop_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'kind', 'text/true/-'),
    ('column', 'subscription_rider_events', 'operation_id', 'character varying(160)/true/-'),
    ('column', 'subscription_rider_events', 'reason', 'text/false/-'),
    ('column', 'subscription_rider_events', 'reference', 'text/false/-'),
    ('column', 'subscription_rider_events', 'rider_id', 'character varying/true/-'),
    ('column', 'subscription_rider_events', 'subscription_id', 'character varying/true/-'),
    ('column', 'users', 'wallet_balance', 'numeric(14,2)/true/0'),
    ('column', 'wallet_transactions', 'amount', 'numeric(14,2)/true/-'),
    ('column', 'wallet_transactions', 'balance_after', 'numeric(14,2)/true/-'),
    ('column', 'wallet_transactions', 'balance_before', 'numeric(14,2)/true/-'),
    ('constraint', 'checkout_quotes', 'p', 'PRIMARY KEY (id)/true'),
    ('constraint', 'delivery_claim_push_jobs', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_jobs', 'f', 'FOREIGN KEY (token) REFERENCES delivery_push_devices(token) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_jobs', 'p', 'PRIMARY KEY (order_id, token)/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK (((attempts >= 0) AND (attempts <= 8)))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK (((state = ''failed''::text) OR (ticket_id IS NOT NULL)))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'c', 'CHECK ((state = ANY (ARRAY[''pending''::text, ''provider_accepted''::text, ''failed''::text])))/true'),
    ('constraint', 'delivery_claim_push_receipts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_claim_push_receipts', 'p', 'PRIMARY KEY (project_id, offer_id, token_hash)/true'),
    ('constraint', 'delivery_claim_push_receipts', 'u', 'UNIQUE (project_id, ticket_id)/true'),
    ('constraint', 'delivery_personnel', 'hybrid_rider_coverage_chk', 'CHECK (((hybrid_service_pincodes IS NULL) OR ((array_ndims(hybrid_service_pincodes) <= 1) AND (cardinality(hybrid_service_pincodes) <= 1000) AND (array_position(hybrid_service_pincodes, NULL::text) IS NULL) AND (array_to_string(hybrid_service_pincodes, ''|''::text) ~ ''^([0-9]{6}([|][0-9]{6})*)?$''::text))))/true'),
    ('constraint', 'delivery_push_devices', 'f', 'FOREIGN KEY (rider_id) REFERENCES delivery_personnel(id) ON DELETE CASCADE/true'),
    ('constraint', 'delivery_push_devices', 'p', 'PRIMARY KEY (token)/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK (((published_at IS NULL) OR publish_offer))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(actor) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(command) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((jsonb_typeof(state_after) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((length((operation_id)::text) >= 8))/true'),
    ('constraint', 'hybrid_delivery_events', 'c', 'CHECK ((revision > 0))/true'),
    ('constraint', 'hybrid_delivery_events', 'f', 'FOREIGN KEY (order_id) REFERENCES hybrid_delivery_executions(order_id) ON DELETE RESTRICT/true'),
    ('constraint', 'hybrid_delivery_events', 'hybrid_delivery_event_operation_uq', 'UNIQUE (order_id, operation_id)/true'),
    ('constraint', 'hybrid_delivery_events', 'p', 'PRIMARY KEY (order_id, revision)/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((((state ->> ''route''::text) = ANY (ARRAY[''hotel_pending''::text, ''platform_offer''::text])) = (deadline_at IS NOT NULL)))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK (((jsonb_typeof(state) = ''object''::text) AND ((state ->> ''route''::text) IS NOT NULL) AND ((state ->> ''route''::text) = ANY (ARRAY[''pending''::text, ''hotel_pending''::text, ''hotel_confirmed''::text, ''platform_offer''::text, ''platform_assigned''::text, ''exception''::text, ''completed''::text, ''cancelled''::text]))))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((jsonb_typeof(snapshot) = ''object''::text))/true'),
    ('constraint', 'hybrid_delivery_executions', 'c', 'CHECK ((revision >= 0))/true'),
    ('constraint', 'hybrid_delivery_executions', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT/true'),
    ('constraint', 'hybrid_delivery_executions', 'p', 'PRIMARY KEY (order_id)/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((((status = ''approved''::text) AND (approved_by IS NOT NULL) AND (effective_at IS NOT NULL)) OR ((status <> ''approved''::text) AND (approved_by IS NULL))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((jsonb_typeof(config) = ''object''::text) AND ((policy_references IS NULL) OR (jsonb_typeof(policy_references) = ''object''::text))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((length(btrim((policy_key)::text)) > 0) AND ((kind <> ALL (ARRAY[''customerPricing''::text, ''riderFunding''::text])) OR ((policy_key)::text = ''default''::text))))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((kind = ANY (ARRAY[''businessType''::text, ''customerPricing''::text, ''hotelPayout''::text, ''riderFunding''::text, ''vendor''::text])))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((status = ANY (ARRAY[''draft''::text, ''approved''::text, ''disabled''::text])))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'c', 'CHECK ((version > 0))/true'),
    ('constraint', 'hybrid_delivery_policy_revisions', 'p', 'PRIMARY KEY (kind, policy_key, version)/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((last_payment_state = ANY (ARRAY[''pending''::text, ''failed''::text, ''abandoned''::text])))/true'),
    ('constraint', 'order_gateway_attempts', 'c', 'CHECK ((provider = ANY (ARRAY[''cashfree_sandbox''::text, ''mock''::text])))/true'),
    ('constraint', 'order_gateway_attempts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id)/true'),
    ('constraint', 'order_gateway_attempts', 'p', 'PRIMARY KEY (order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (merchant_order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (provider_order_id)/true'),
    ('constraint', 'order_gateway_attempts', 'u', 'UNIQUE (request_key)/true'),
    ('constraint', 'order_gateway_refunds', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'order_gateway_refunds', 'c', 'CHECK ((state = ANY (ARRAY[''created''::text, ''pending''::text, ''success''::text, ''failed''::text])))/true'),
    ('constraint', 'order_gateway_refunds', 'f', 'FOREIGN KEY (order_id) REFERENCES order_gateway_attempts(order_id)/true'),
    ('constraint', 'order_gateway_refunds', 'p', 'PRIMARY KEY (refund_id)/true'),
    ('constraint', 'order_gateway_refunds', 'u', 'UNIQUE (provider_refund_id)/true'),
    ('constraint', 'payment_receipts', 'c', 'CHECK ((amount_paise >= 0))/true'),
    ('constraint', 'payment_receipts', 'c', 'CHECK ((outcome = ANY (ARRAY[''received''::text, ''confirmed''::text, ''review_required''::text, ''suspicious''::text])))/true'),
    ('constraint', 'payment_receipts', 'f', 'FOREIGN KEY (order_id) REFERENCES orders(id)/true'),
    ('constraint', 'payment_receipts', 'f', 'FOREIGN KEY (verified_by) REFERENCES admin_users(id)/true'),
    ('constraint', 'payment_receipts', 'p', 'PRIMARY KEY (provider, transaction_id)/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK (((((payout_paise)::bigint * funded_drops) <= funding_paise) AND (funding_paise <= plan_paid_paise)))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK (((length(approval_reference) >= 8) AND (length(approval_reference) <= 120)))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((funded_drops > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((funding_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((length((approved_by)::text) > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((payout_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'c', 'CHECK ((plan_paid_paise > 0))/true'),
    ('constraint', 'subscription_rider_agreements', 'f', 'FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_agreements', 'p', 'PRIMARY KEY (subscription_id)/true'),
    ('constraint', 'subscription_rider_agreements', 'u', 'UNIQUE (approval_reference)/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((((kind = ''earned''::text) AND (reference IS NULL)) OR ((kind <> ''earned''::text) AND (reference IS NOT NULL))))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK (((kind <> ''reversed''::text) OR (NULLIF(TRIM(BOTH FROM reason), ''''::text) IS NOT NULL)))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((amount_paise > 0))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((kind = ANY (ARRAY[''earned''::text, ''paid''::text, ''reversed''::text])))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((length((actor_id)::text) > 0))/true'),
    ('constraint', 'subscription_rider_events', 'c', 'CHECK ((length((operation_id)::text) >= 8))/true'),
    ('constraint', 'subscription_rider_events', 'f', 'FOREIGN KEY (drop_id) REFERENCES subscription_delivery_logs(id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_events', 'f', 'FOREIGN KEY (subscription_id) REFERENCES subscription_rider_agreements(subscription_id) ON DELETE RESTRICT/true'),
    ('constraint', 'subscription_rider_events', 'p', 'PRIMARY KEY (drop_id, operation_id)/true'),
    ('function', 'public', 'guard_subscription_rider_completion', '6828706e6703f06556bff5eb1a21c7e8'),
    ('function', 'public', 'protect_hybrid_delivery_event', '3e416113d9926d4cf02bc7345955f1f5'),
    ('function', 'public', 'protect_hybrid_delivery_execution', 'd92b9a93f2a212bd95b7849f64a797e8'),
    ('function', 'public', 'protect_hybrid_delivery_order', 'e06fbda363bf238f03f3e5cf1b85b6b7'),
    ('function', 'public', 'protect_managed_legacy_chef_payout', '0dd58e1bc1630ee14c65f52979aa5b3d'),
    ('function', 'public', 'protect_order_bill', '58368a03d60b30b13692b87f1d34ba5d'),
    ('function', 'public', 'protect_subscription_rider_history', '7ead076bd20ab3eda6bba6d23597ac95'),
    ('function', 'public', 'reject_hybrid_delivery_policy_revision_changes', 'cc198e15afd43cdab91283de60cecbe3'),
    ('function', 'public', 'reject_hybrid_delivery_truncate', '55cb2cd8a6259d249d1405db4f20e2d1'),
    ('function', 'public', 'require_hybrid_delivery_execution', '6cdb24820c824bb9a82d0da77ad8d67e'),
    ('function', 'public', 'verify_subscription_rider_event', '1bc324d22bde6f1682a7a21121256fe4'),
    ('index', 'checkout_quotes', 'checkout_quotes_expiry_idx', 'CREATE INDEX checkout_quotes_expiry_idx ON public.checkout_quotes USING btree (expires_at)/true'),
    ('index', 'delivery_claim_push_jobs', 'delivery_claim_push_retry', 'CREATE INDEX delivery_claim_push_retry ON public.delivery_claim_push_jobs USING btree (retry_at)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_due', 'CREATE INDEX delivery_claim_push_receipts_due ON public.delivery_claim_push_receipts USING btree (project_id, retry_at) WHERE (state = ''pending''::text)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_order', 'CREATE INDEX delivery_claim_push_receipts_order ON public.delivery_claim_push_receipts USING btree (order_id)/true'),
    ('index', 'delivery_claim_push_receipts', 'delivery_claim_push_receipts_retention', 'CREATE INDEX delivery_claim_push_receipts_retention ON public.delivery_claim_push_receipts USING btree (project_id, created_at) WHERE (state <> ''pending''::text)/true'),
    ('index', 'delivery_personnel', 'hybrid_rider_coverage_idx', 'CREATE INDEX hybrid_rider_coverage_idx ON public.delivery_personnel USING gin (hybrid_service_pincodes) WHERE is_active/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_financial_reference_uq', 'CREATE UNIQUE INDEX hybrid_delivery_financial_reference_uq ON public.hybrid_delivery_events USING btree (financial_reference) WHERE (financial_reference IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_normalized_financial_reference_uq', 'CREATE UNIQUE INDEX hybrid_delivery_normalized_financial_reference_uq ON public.hybrid_delivery_events USING btree (lower(financial_reference)) WHERE (financial_reference IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_events', 'hybrid_delivery_offer_outbox_idx', 'CREATE INDEX hybrid_delivery_offer_outbox_idx ON public.hybrid_delivery_events USING btree (created_at, order_id) WHERE (publish_offer AND (published_at IS NULL))/true'),
    ('index', 'hybrid_delivery_executions', 'hybrid_delivery_due_idx', 'CREATE INDEX hybrid_delivery_due_idx ON public.hybrid_delivery_executions USING btree (deadline_at, order_id) WHERE (deadline_at IS NOT NULL)/true'),
    ('index', 'hybrid_delivery_policy_revisions', 'hybrid_policy_identity_version_uq', 'CREATE UNIQUE INDEX hybrid_policy_identity_version_uq ON public.hybrid_delivery_policy_revisions USING btree (policy_id, version)/true'),
    ('index', 'order_gateway_refunds', 'order_gateway_refunds_order_idx', 'CREATE INDEX order_gateway_refunds_order_idx ON public.order_gateway_refunds USING btree (order_id)/true'),
    ('index', 'payment_receipts', 'payment_receipts_one_confirmation', 'CREATE UNIQUE INDEX payment_receipts_one_confirmation ON public.payment_receipts USING btree (order_id) WHERE (outcome = ''confirmed''::text)/true'),
    ('index', 'payment_receipts', 'payment_receipts_review_queue', 'CREATE INDEX payment_receipts_review_queue ON public.payment_receipts USING btree (outcome, recorded_at)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_account_history', 'CREATE INDEX subscription_rider_account_history ON public.subscription_rider_events USING btree (rider_id, created_at)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_agreement_history', 'CREATE INDEX subscription_rider_agreement_history ON public.subscription_rider_events USING btree (subscription_id, drop_id)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_one_earning', 'CREATE UNIQUE INDEX subscription_rider_one_earning ON public.subscription_rider_events USING btree (drop_id) WHERE (kind = ''earned''::text)/true'),
    ('index', 'subscription_rider_events', 'subscription_rider_reference_uq', 'CREATE UNIQUE INDEX subscription_rider_reference_uq ON public.subscription_rider_events USING btree (lower(reference)) WHERE (reference IS NOT NULL)/true'),
    ('table', 'checkout_quotes', '-', 'r/p'),
    ('table', 'delivery_claim_push_jobs', '-', 'r/p'),
    ('table', 'delivery_claim_push_receipts', '-', 'r/p'),
    ('table', 'delivery_push_devices', '-', 'r/p'),
    ('table', 'hybrid_delivery_events', '-', 'r/p'),
    ('table', 'hybrid_delivery_executions', '-', 'r/p'),
    ('table', 'hybrid_delivery_policy_revisions', '-', 'r/p'),
    ('table', 'order_gateway_attempts', '-', 'r/p'),
    ('table', 'order_gateway_refunds', '-', 'r/p'),
    ('table', 'payment_receipts', '-', 'r/p'),
    ('table', 'subscription_rider_agreements', '-', 'r/p'),
    ('table', 'subscription_rider_events', '-', 'r/p'),
    ('trigger', 'hybrid_delivery_events', 'hybrid_delivery_event_immutable', 'CREATE TRIGGER hybrid_delivery_event_immutable BEFORE DELETE OR UPDATE ON public.hybrid_delivery_events FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_event()/true'),
    ('trigger', 'hybrid_delivery_events', 'hybrid_delivery_event_no_truncate', 'CREATE TRIGGER hybrid_delivery_event_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_events FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()/true'),
    ('trigger', 'hybrid_delivery_executions', 'hybrid_delivery_execution_immutable', 'CREATE TRIGGER hybrid_delivery_execution_immutable BEFORE DELETE OR UPDATE ON public.hybrid_delivery_executions FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_execution()/true'),
    ('trigger', 'hybrid_delivery_executions', 'hybrid_delivery_execution_no_truncate', 'CREATE TRIGGER hybrid_delivery_execution_no_truncate BEFORE TRUNCATE ON public.hybrid_delivery_executions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_truncate()/true'),
    ('trigger', 'hybrid_delivery_policy_revisions', 'hybrid_policy_revisions_append_only', 'CREATE TRIGGER hybrid_policy_revisions_append_only BEFORE DELETE OR UPDATE OR TRUNCATE ON public.hybrid_delivery_policy_revisions FOR EACH STATEMENT EXECUTE FUNCTION reject_hybrid_delivery_policy_revision_changes()/true'),
    ('trigger', 'orders', 'hybrid_delivery_enrollment_guard', 'CREATE CONSTRAINT TRIGGER hybrid_delivery_enrollment_guard AFTER INSERT ON public.orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.billing_snapshot -> ''hybridDeliveryVersion''::text) = ''1''::jsonb)) EXECUTE FUNCTION require_hybrid_delivery_execution()/true'),
    ('trigger', 'orders', 'hybrid_delivery_order_guard', 'CREATE TRIGGER hybrid_delivery_order_guard BEFORE DELETE OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_hybrid_delivery_order()/true'),
    ('trigger', 'orders', 'protect_order_bill_trigger', 'CREATE TRIGGER protect_order_bill_trigger BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION protect_order_bill()/true'),
    ('trigger', 'payout_transactions', 'hybrid_delivery_legacy_payout_guard', 'CREATE TRIGGER hybrid_delivery_legacy_payout_guard BEFORE INSERT OR UPDATE ON public.payout_transactions FOR EACH ROW EXECUTE FUNCTION protect_managed_legacy_chef_payout()/true'),
    ('trigger', 'subscription_delivery_logs', 'subscription_rider_completion_guard', 'CREATE TRIGGER subscription_rider_completion_guard BEFORE INSERT OR DELETE OR UPDATE ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION guard_subscription_rider_completion()/true'),
    ('trigger', 'subscription_rider_agreements', 'subscription_rider_agreement_immutable', 'CREATE TRIGGER subscription_rider_agreement_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_agreements FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()/true'),
    ('trigger', 'subscription_rider_events', 'subscription_rider_event_guard', 'CREATE TRIGGER subscription_rider_event_guard BEFORE INSERT ON public.subscription_rider_events FOR EACH ROW EXECUTE FUNCTION verify_subscription_rider_event()/true'),
    ('trigger', 'subscription_rider_events', 'subscription_rider_event_immutable', 'CREATE TRIGGER subscription_rider_event_immutable BEFORE DELETE OR UPDATE OR TRUNCATE ON public.subscription_rider_events FOR EACH STATEMENT EXECUTE FUNCTION protect_subscription_rider_history()/true')
  ), observed AS (
SELECT 'table' AS kind, r.relname::text AS relation_name, '-'::text AS name, r.relkind::text || '/' || r.relpersistence::text AS definition
  FROM pg_class r WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
UNION ALL
SELECT 'column', r.relname, a.attname, format_type(a.atttypid,a.atttypmod) || '/' || a.attnotnull || '/' || COALESCE(pg_get_expr(d.adbin,d.adrelid),'-')
  FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
  WHERE r.relnamespace='public'::regnamespace AND a.attnum>0 AND NOT a.attisdropped
    AND (r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') OR (r.relname,a.attname) IN (
    ('orders', 'billing_snapshot'),
    ('orders', 'billing_quote_id'),
    ('orders', 'billing_idempotency_key'),
    ('orders', 'billing_request_hash'),
    ('payment_settings', 'platform_fee_waiver_threshold'),
    ('delivery_personnel', 'hybrid_service_pincodes'),
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
    ))
UNION ALL
SELECT 'constraint', r.relname,
    CASE WHEN c.conname IN ('hybrid_delivery_event_operation_uq','hybrid_rider_coverage_chk') THEN c.conname::text ELSE c.contype::text END,
    pg_get_constraintdef(c.oid) || '/' || c.convalidated
  FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid WHERE r.relnamespace='public'::regnamespace
    AND (r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts') OR (r.relname='delivery_personnel' AND c.conname='hybrid_rider_coverage_chk'))
UNION ALL
SELECT 'index', r.relname, x.relname, pg_get_indexdef(x.oid) || '/' || (i.indisready AND i.indisvalid AND i.indislive)
  FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid
  WHERE r.relnamespace='public'::regnamespace AND x.relname IN ('checkout_quotes_expiry_idx', 'payment_receipts_one_confirmation', 'payment_receipts_review_queue', 'order_gateway_refunds_order_idx', 'hybrid_policy_identity_version_uq', 'hybrid_rider_coverage_idx', 'hybrid_delivery_due_idx', 'hybrid_delivery_financial_reference_uq', 'hybrid_delivery_offer_outbox_idx', 'delivery_claim_push_retry', 'subscription_rider_one_earning', 'subscription_rider_reference_uq', 'subscription_rider_account_history', 'subscription_rider_agreement_history', 'hybrid_delivery_normalized_financial_reference_uq', 'delivery_claim_push_receipts_due', 'delivery_claim_push_receipts_retention', 'delivery_claim_push_receipts_order')
UNION ALL
SELECT 'function', 'public', p.proname, md5(regexp_replace(btrim(pg_get_functiondef(p.oid)), '[[:space:]]+', ' ', 'g'))
  FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.pronargs=0 AND p.prokind='f'
    AND p.proname IN ('protect_order_bill', 'reject_hybrid_delivery_policy_revision_changes', 'protect_hybrid_delivery_execution', 'protect_hybrid_delivery_event', 'reject_hybrid_delivery_truncate', 'protect_hybrid_delivery_order', 'require_hybrid_delivery_execution', 'protect_managed_legacy_chef_payout', 'protect_subscription_rider_history', 'guard_subscription_rider_completion', 'verify_subscription_rider_event')
UNION ALL
SELECT 'trigger', r.relname, t.tgname, pg_get_triggerdef(t.oid) || '/' || (t.tgenabled IN ('O','A'))
  FROM pg_trigger t JOIN pg_class r ON r.oid=t.tgrelid WHERE r.relnamespace='public'::regnamespace AND NOT t.tgisinternal
    AND (r.relname,t.tgname) IN (
    ('orders', 'protect_order_bill_trigger'),
    ('hybrid_delivery_policy_revisions', 'hybrid_policy_revisions_append_only'),
    ('hybrid_delivery_executions', 'hybrid_delivery_execution_immutable'),
    ('hybrid_delivery_events', 'hybrid_delivery_event_immutable'),
    ('hybrid_delivery_executions', 'hybrid_delivery_execution_no_truncate'),
    ('hybrid_delivery_events', 'hybrid_delivery_event_no_truncate'),
    ('orders', 'hybrid_delivery_order_guard'),
    ('orders', 'hybrid_delivery_enrollment_guard'),
    ('payout_transactions', 'hybrid_delivery_legacy_payout_guard'),
    ('subscription_rider_agreements', 'subscription_rider_agreement_immutable'),
    ('subscription_rider_events', 'subscription_rider_event_immutable'),
    ('subscription_delivery_logs', 'subscription_rider_completion_guard'),
    ('subscription_rider_events', 'subscription_rider_event_guard')
    )
  ) SELECT string_agg(format('%s %s.%s',e.kind,e.relation_name,e.name), ', ' ORDER BY e.kind,e.relation_name,e.name) INTO drift
    FROM expected e WHERE NOT EXISTS (
      SELECT 1 FROM observed o WHERE (o.kind,o.relation_name,o.name)=(e.kind,e.relation_name,e.name)
        AND (o.definition=e.definition OR (e.kind='column' AND (e.relation_name,e.name) IN (
    ('orders', 'subtotal'),
    ('orders', 'delivery_fee'),
    ('orders', 'discount'),
    ('orders', 'platform_fee'),
    ('orders', 'wallet_amount_used'),
    ('orders', 'total'),
    ('payment_verification_log', 'expected_amount'),
    ('payment_verification_log', 'actual_amount'),
    ('users', 'wallet_balance'),
    ('wallet_transactions', 'amount'),
    ('wallet_transactions', 'balance_before'),
    ('wallet_transactions', 'balance_after')
        ) AND split_part(o.definition,'/',1)='numeric(14,2)'))
    );
  IF drift IS NOT NULL THEN RAISE EXCEPTION 'Migration catalog is missing or incompatible: %', drift; END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ('billing_quote_id','orders_billing_quote_unique'), ('billing_idempotency_key','orders_billing_idempotency_unique')) k(column_name,index_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid
      WHERE a.attname=k.column_name AND i.indrelid='public.orders'::regclass AND i.indnkeyatts=1 AND i.indnatts=1
      AND i.indkey[0]=a.attnum AND i.indisunique AND i.indimmediate AND i.indisvalid AND i.indisready AND i.indislive
      AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL
      AND i.indcollation[0]=a.attcollation AND EXISTS (SELECT 1 FROM pg_opclass op WHERE op.oid=i.indclass[0] AND op.opcdefault))
  ) THEN RAISE EXCEPTION 'Missing valid, immediate unique order quote/idempotency key'; END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class r ON r.oid=a.attrelid
    WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('checkout_quotes', 'payment_receipts', 'order_gateway_attempts', 'order_gateway_refunds', 'hybrid_delivery_policy_revisions', 'hybrid_delivery_executions', 'hybrid_delivery_events', 'delivery_push_devices', 'delivery_claim_push_jobs', 'subscription_rider_agreements', 'subscription_rider_events', 'delivery_claim_push_receipts')
      AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND NOT a.atthasdef AND a.attidentity=''
      AND (r.relname,a.attname) NOT IN (
    ('checkout_quotes', 'created_at'),
    ('checkout_quotes', 'data'),
    ('checkout_quotes', 'expires_at'),
    ('checkout_quotes', 'id'),
    ('checkout_quotes', 'input_hash'),
    ('checkout_quotes', 'owner'),
    ('delivery_claim_push_jobs', 'attempts'),
    ('delivery_claim_push_jobs', 'expires_at'),
    ('delivery_claim_push_jobs', 'order_id'),
    ('delivery_claim_push_jobs', 'retry_at'),
    ('delivery_claim_push_jobs', 'rider_id'),
    ('delivery_claim_push_jobs', 'token'),
    ('delivery_claim_push_receipts', 'attempts'),
    ('delivery_claim_push_receipts', 'created_at'),
    ('delivery_claim_push_receipts', 'error_code'),
    ('delivery_claim_push_receipts', 'offer_id'),
    ('delivery_claim_push_receipts', 'order_id'),
    ('delivery_claim_push_receipts', 'project_id'),
    ('delivery_claim_push_receipts', 'registration_hash'),
    ('delivery_claim_push_receipts', 'retry_at'),
    ('delivery_claim_push_receipts', 'state'),
    ('delivery_claim_push_receipts', 'ticket_id'),
    ('delivery_claim_push_receipts', 'token_hash'),
    ('delivery_push_devices', 'active_until'),
    ('delivery_push_devices', 'project_id'),
    ('delivery_push_devices', 'revoke_hash'),
    ('delivery_push_devices', 'rider_id'),
    ('delivery_push_devices', 'token'),
    ('hybrid_delivery_events', 'actor'),
    ('hybrid_delivery_events', 'command'),
    ('hybrid_delivery_events', 'created_at'),
    ('hybrid_delivery_events', 'financial_reference'),
    ('hybrid_delivery_events', 'fingerprint'),
    ('hybrid_delivery_events', 'operation_id'),
    ('hybrid_delivery_events', 'order_id'),
    ('hybrid_delivery_events', 'publish_offer'),
    ('hybrid_delivery_events', 'published_at'),
    ('hybrid_delivery_events', 'revision'),
    ('hybrid_delivery_events', 'state_after'),
    ('hybrid_delivery_executions', 'created_at'),
    ('hybrid_delivery_executions', 'deadline_at'),
    ('hybrid_delivery_executions', 'order_id'),
    ('hybrid_delivery_executions', 'revision'),
    ('hybrid_delivery_executions', 'snapshot'),
    ('hybrid_delivery_executions', 'state'),
    ('hybrid_delivery_policy_revisions', 'approved_by'),
    ('hybrid_delivery_policy_revisions', 'config'),
    ('hybrid_delivery_policy_revisions', 'created_at'),
    ('hybrid_delivery_policy_revisions', 'effective_at'),
    ('hybrid_delivery_policy_revisions', 'kind'),
    ('hybrid_delivery_policy_revisions', 'policy_id'),
    ('hybrid_delivery_policy_revisions', 'policy_key'),
    ('hybrid_delivery_policy_revisions', 'policy_references'),
    ('hybrid_delivery_policy_revisions', 'reason'),
    ('hybrid_delivery_policy_revisions', 'status'),
    ('hybrid_delivery_policy_revisions', 'updated_by'),
    ('hybrid_delivery_policy_revisions', 'version'),
    ('order_gateway_attempts', 'amount_paise'),
    ('order_gateway_attempts', 'created_at'),
    ('order_gateway_attempts', 'expires_at'),
    ('order_gateway_attempts', 'last_event_at'),
    ('order_gateway_attempts', 'last_payment_state'),
    ('order_gateway_attempts', 'merchant_order_id'),
    ('order_gateway_attempts', 'order_id'),
    ('order_gateway_attempts', 'payment_session_id'),
    ('order_gateway_attempts', 'provider'),
    ('order_gateway_attempts', 'provider_order_id'),
    ('order_gateway_attempts', 'request_key'),
    ('order_gateway_refunds', 'amount_paise'),
    ('order_gateway_refunds', 'created_at'),
    ('order_gateway_refunds', 'order_id'),
    ('order_gateway_refunds', 'provider_refund_id'),
    ('order_gateway_refunds', 'refund_id'),
    ('order_gateway_refunds', 'state'),
    ('payment_receipts', 'amount_paise'),
    ('payment_receipts', 'currency'),
    ('payment_receipts', 'order_id'),
    ('payment_receipts', 'outcome'),
    ('payment_receipts', 'provider'),
    ('payment_receipts', 'reason'),
    ('payment_receipts', 'recorded_at'),
    ('payment_receipts', 'resolved_at'),
    ('payment_receipts', 'settled_at'),
    ('payment_receipts', 'transaction_id'),
    ('payment_receipts', 'verified_by'),
    ('subscription_rider_agreements', 'approval_reference'),
    ('subscription_rider_agreements', 'approved_by'),
    ('subscription_rider_agreements', 'created_at'),
    ('subscription_rider_agreements', 'effective_date'),
    ('subscription_rider_agreements', 'funded_drops'),
    ('subscription_rider_agreements', 'funding_paise'),
    ('subscription_rider_agreements', 'payout_paise'),
    ('subscription_rider_agreements', 'plan_paid_paise'),
    ('subscription_rider_agreements', 'subscription_id'),
    ('subscription_rider_events', 'actor_id'),
    ('subscription_rider_events', 'amount_paise'),
    ('subscription_rider_events', 'created_at'),
    ('subscription_rider_events', 'drop_id'),
    ('subscription_rider_events', 'kind'),
    ('subscription_rider_events', 'operation_id'),
    ('subscription_rider_events', 'reason'),
    ('subscription_rider_events', 'reference'),
    ('subscription_rider_events', 'rider_id'),
    ('subscription_rider_events', 'subscription_id')
      )
  ) THEN RAISE EXCEPTION 'A package table has an unexpected required column without a default'; END IF;
END;
$catalog_validation$;

-- Any rows printed here are reconciliation blockers. There are no repair writes in this package.
WITH refund_components AS (
  SELECT order_id, financial_reference,
    CASE WHEN jsonb_typeof(command->'amountPaise')='number' THEN (command->>'amountPaise')::numeric END AS delivery_paise,
    CASE WHEN NOT (command ? 'foodRefundPaise') THEN 0::numeric
         WHEN jsonb_typeof(command->'foodRefundPaise')='number' THEN (command->>'foodRefundPaise')::numeric END AS food_paise
  FROM public.hybrid_delivery_events WHERE command->>'type'='record_refund'
), refund_totals AS (
  SELECT order_id,sum(delivery_paise) AS delivery_paise,sum(food_paise) AS food_paise,
    bool_or(COALESCE(financial_reference LIKE 'record_refund:gateway:%',false)) AS gateway,
    bool_or(COALESCE(financial_reference LIKE 'record_refund:merchant:%',false)) AS merchant,
    bool_or(delivery_paise IS NULL OR food_paise IS NULL OR delivery_paise<0 OR food_paise<0
      OR delivery_paise<>trunc(delivery_paise) OR food_paise<>trunc(food_paise)) AS malformed
  FROM refund_components GROUP BY order_id
), issues AS (
  SELECT 'managed order missing/mismatched execution or quote' AS issue, count(*) AS violations
  FROM public.orders o LEFT JOIN public.hybrid_delivery_executions e ON e.order_id=o.id
  LEFT JOIN public.checkout_quotes q ON q.id=o.billing_quote_id
  WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb AND (
    e.order_id IS NULL OR q.id IS NULL OR e.snapshot->>'chefId' IS DISTINCT FROM o.chef_id
    OR e.snapshot->>'quoteId' IS DISTINCT FROM o.billing_quote_id
    OR (e.snapshot->'customerFeePaise') IS DISTINCT FROM to_jsonb(o.delivery_fee*100)
    OR (e.snapshot->'customerPayablePaise') IS DISTINCT FROM to_jsonb(o.total*100))
  UNION ALL
  SELECT 'execution without managed marker', count(*) FROM public.hybrid_delivery_executions e
  JOIN public.orders o ON o.id=e.order_id WHERE o.billing_snapshot->'hybridDeliveryVersion' IS DISTINCT FROM '1'::jsonb
  UNION ALL
  SELECT 'execution/event revision disagreement', count(*) FROM public.hybrid_delivery_executions e
  LEFT JOIN (SELECT order_id,count(*) AS event_count,max(revision) AS last_revision FROM public.hybrid_delivery_events GROUP BY order_id) h USING (order_id)
  WHERE e.revision<>COALESCE(h.last_revision,0) OR e.revision<>COALESCE(h.event_count,0)
  UNION ALL
  SELECT 'managed order has a legacy vendor payout', count(*) FROM public.payout_transactions p
  JOIN public.orders o ON o.id=p.order_id WHERE o.billing_snapshot->'hybridDeliveryVersion'='1'::jsonb
  UNION ALL
  SELECT 'policy revision history has gaps or changing ID', count(*) FROM (
    SELECT kind,policy_key FROM public.hybrid_delivery_policy_revisions GROUP BY kind,policy_key
    HAVING max(version)<>count(*) OR count(DISTINCT policy_id)<>1
  ) p
  UNION ALL
  SELECT 'covered rider entries disagree with delivered drop or earned liability', count(*) FROM (
    SELECT e.drop_id FROM public.subscription_rider_events e JOIN public.subscription_delivery_logs d ON d.id=e.drop_id
    JOIN public.subscription_rider_agreements a ON a.subscription_id=e.subscription_id
    GROUP BY e.drop_id
    HAVING count(*) FILTER (WHERE e.kind='earned')<>1
      OR NOT bool_and(d.status='delivered' AND d.subscription_id=a.subscription_id
        AND d.delivery_person_id IS NOT DISTINCT FROM e.rider_id AND d.date::date>=a.effective_date
        AND (e.kind<>'earned' OR e.amount_paise=a.payout_paise))
      OR COALESCE(sum(e.amount_paise) FILTER (WHERE e.kind='reversed'),0) > max(a.payout_paise)
      OR COALESCE(sum(e.amount_paise) FILTER (WHERE e.kind='paid'),0) > max(a.payout_paise)
  ) e
  UNION ALL
  SELECT 'covered Rider funding cap exceeded', count(*) FROM (
    SELECT a.subscription_id FROM public.subscription_rider_agreements a
    LEFT JOIN public.subscription_rider_events e ON e.subscription_id=a.subscription_id AND e.kind='earned'
    GROUP BY a.subscription_id,a.funded_drops,a.funding_paise
    HAVING count(e.drop_id)>a.funded_drops OR COALESCE(sum(e.amount_paise),0)>a.funding_paise
  ) a
  UNION ALL
  SELECT 'covered Delivered drop lacks a Rider earning', count(*)
  FROM public.subscription_delivery_logs d JOIN public.subscription_rider_agreements a ON a.subscription_id=d.subscription_id
  WHERE d.status='delivered' AND d.date::date>=a.effective_date AND NOT EXISTS (
    SELECT 1 FROM public.subscription_rider_events e WHERE e.drop_id=d.id AND e.kind='earned'
  )
  UNION ALL
  SELECT 'external reference reused across order and subscription lanes', count(*) FROM public.subscription_rider_events s
  JOIN public.hybrid_delivery_events e ON lower(e.financial_reference)=
    CASE s.kind WHEN 'paid' THEN 'record_paid:'||lower(s.reference) WHEN 'reversed' THEN 'record_refund:'||lower(s.reference) END
  UNION ALL
  SELECT 'gateway refund reservation exceeds verified capture', count(*) FROM (
    SELECT g.order_id FROM public.order_gateway_refunds g
    LEFT JOIN public.payment_receipts p ON p.order_id=g.order_id AND p.outcome='confirmed'
    WHERE g.state IN ('created','pending','success')
    GROUP BY g.order_id HAVING max(p.amount_paise) IS NULL OR sum(g.amount_paise)>max(p.amount_paise)
  ) g
  UNION ALL
  SELECT 'managed refund allocation or saved tender needs reconciliation', count(*)
  FROM refund_totals r JOIN public.hybrid_delivery_executions e USING (order_id) JOIN public.orders o ON o.id=r.order_id
  CROSS JOIN LATERAL (SELECT
    CASE WHEN jsonb_typeof(o.billing_snapshot#>'{bill,payablePaise}')='number'
      THEN (o.billing_snapshot#>>'{bill,payablePaise}')::numeric END AS external_paise,
    CASE WHEN jsonb_typeof(o.billing_snapshot#>'{bill,walletCreditPaise}')='number'
      THEN (o.billing_snapshot#>>'{bill,walletCreditPaise}')::numeric END AS wallet_paise
  ) tender
  WHERE r.malformed OR (r.gateway AND r.merchant)
     OR to_jsonb(r.delivery_paise) IS DISTINCT FROM e.state->'refundedDeliveryPaise'
     OR to_jsonb(r.food_paise) IS DISTINCT FROM COALESCE(e.state->'refundedFoodPaise','0'::jsonb)
     OR r.delivery_paise>o.delivery_fee*100
     OR (r.food_paise>0 AND (tender.external_paise IS NULL OR tender.wallet_paise IS NULL))
     OR (r.delivery_paise+r.food_paise>0 AND r.delivery_paise+r.food_paise>
       tender.external_paise + CASE WHEN r.gateway THEN 0 ELSE tender.wallet_paise END)
  UNION ALL
  SELECT 'subscription settlement table grants access to PUBLIC', count(*) FROM pg_class r
  CROSS JOIN LATERAL aclexplode(COALESCE(r.relacl,acldefault('r',r.relowner))) a
  WHERE r.relnamespace='public'::regnamespace AND r.relname IN ('subscription_rider_events','subscription_rider_agreements') AND a.grantee=0
)
SELECT issue,violations FROM issues WHERE violations<>0 ORDER BY issue;

SELECT 'Expected indexes, constraints and triggers verified' AS catalog_result;

-- Source: 00_PREFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT current_database(), current_user, current_schema();
SELECT table_name, column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema='public' AND table_name IN
  ('chefs','partner_users','delivery_personnel','orders','subscription_delivery_logs',
   'admin_users','payout_transactions','business_onboarding_cases')
  AND column_name IN ('id','chef_id','is_active','assigned_to','delivery_person_id',
    'onboarding_required','approval_state','amount','status','transaction_id')
ORDER BY table_name,column_name;

SELECT table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema='public'
  AND (table_name LIKE 'business_%' OR table_name IN ('chefs','delivery_personnel','payout_transactions'))
ORDER BY table_name,constraint_name;

SELECT lower(transaction_id) AS normalized_reference, count(*) AS uses
FROM public.payout_transactions
WHERE status='paid' AND transaction_id IS NOT NULL
GROUP BY lower(transaction_id) HAVING count(*) > 1;

SELECT count(*) FILTER (WHERE fssai_verified AND compliance_status='verified') AS flags_requiring_evidence_review,
  count(*) FILTER (WHERE is_active AND NOT (fssai_verified AND compliance_status='verified')) AS active_partner_exceptions
FROM public.chefs;
SELECT count(*) FILTER (WHERE is_active) AS active_riders_for_transition_inventory FROM public.delivery_personnel;

-- Source: 01_SECURITY_AND_PRIVACY_SCHEMA.sql
SET LOCAL search_path=public,pg_catalog;
CREATE TABLE public.business_payout_permissions (
  admin_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('maker','checker','post')),
  PRIMARY KEY (admin_id,permission)
);

CREATE TABLE public.business_payout_evidence (
  reference text PRIMARY KEY CHECK (reference ~ '^bank:[a-z0-9._-]{8,100}$'),
  scope text NOT NULL CHECK (scope IN ('legacy_payout','hybrid_vendor','hybrid_rider','subscription_rider')),
  source_id text NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  settled_at timestamptz NOT NULL,
  statement_digest text NOT NULL CHECK (statement_digest ~ '^[0-9a-f]{64}$'),
  maker_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checker_id text,
  checked_at timestamptz,
  CHECK ((checker_id IS NULL AND checked_at IS NULL)
     OR (checker_id IS NOT NULL AND checker_id <> maker_id AND checked_at IS NOT NULL))
);
CREATE INDEX business_payout_evidence_source_idx
  ON public.business_payout_evidence(scope,source_id) WHERE checker_id IS NOT NULL;

CREATE FUNCTION public.prevent_payout_evidence_overwrite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Bank evidence is retained for audit' USING ERRCODE='23514';
  END IF;
  IF OLD.checker_id IS NOT NULL OR NEW.checker_id IS NULL
     OR (to_jsonb(NEW) - 'checker_id' - 'checked_at') IS DISTINCT FROM
        (to_jsonb(OLD) - 'checker_id' - 'checked_at') THEN
    RAISE EXCEPTION 'Bank evidence and decisions cannot be overwritten' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_payout_evidence_immutable
  BEFORE UPDATE OR DELETE ON public.business_payout_evidence
  FOR EACH ROW EXECUTE FUNCTION public.prevent_payout_evidence_overwrite();

CREATE TABLE public.business_operations_permissions (
  admin_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('invite','scan','read_evidence','review','approve')),
  PRIMARY KEY (admin_id,permission)
);
REVOKE ALL ON public.business_payout_permissions, public.business_payout_evidence,
  public.business_operations_permissions FROM PUBLIC;

-- Source: 02_PARTNER_ONBOARDING.sql
SET LOCAL search_path=public,pg_catalog;
-- Manual, additive schema for the assisted draft phase.
-- Run only after scope and role verification. Contains no legacy-record migration.


CREATE TABLE IF NOT EXISTS public.business_onboarding_cases (
  id uuid PRIMARY KEY,
  chef_id text REFERENCES public.chefs(id),
  rider_id varchar REFERENCES public.delivery_personnel(id),
  rider_mode text,
  requirements jsonb NOT NULL CHECK (jsonb_typeof(requirements) = 'array'),
  state text NOT NULL DEFAULT 'draft' CHECK (
    state IN ('draft', 'submitted', 'under_review', 'needs_correction', 'rejected')
  ),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (chef_id IS NOT NULL AND rider_id IS NULL AND rider_mode IS NULL) OR
    (chef_id IS NULL AND rider_id IS NOT NULL AND rider_mode IS NOT NULL
      AND rider_mode IN ('walking', 'bicycle', 'motor_vehicle'))
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS business_onboarding_open_chef
  ON public.business_onboarding_cases (chef_id)
  WHERE chef_id IS NOT NULL AND state <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS business_onboarding_open_rider
  ON public.business_onboarding_cases (rider_id)
  WHERE rider_id IS NOT NULL AND state <> 'rejected';
CREATE INDEX IF NOT EXISTS business_onboarding_recent
  ON public.business_onboarding_cases (updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.business_onboarding_events (
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases (id),
  revision integer NOT NULL CHECK (revision >= 1),
  action text NOT NULL,
  from_state text,
  to_state text NOT NULL,
  reason text,
  actor_id text NOT NULL CHECK (length(actor_id) > 0),
  operation_id uuid,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (case_id, revision),
  UNIQUE (case_id, operation_id),
  CHECK (
    (action = 'create' AND revision = 1 AND operation_id IS NULL AND
      from_state IS NULL AND to_state = 'draft')
    OR
    (revision > 1 AND operation_id IS NOT NULL AND from_state IS NOT NULL AND (
      (action = 'submit' AND from_state IN ('draft', 'needs_correction') AND to_state = 'submitted')
      OR (action = 'start_review' AND from_state = 'submitted' AND to_state = 'under_review')
      OR (action = 'request_correction' AND from_state = 'under_review' AND to_state = 'needs_correction')
      OR (action = 'reject' AND from_state = 'under_review' AND to_state = 'rejected')
    ))
  ),
  CHECK (
    (action NOT IN ('request_correction','reject') AND reason IS NULL)
    OR (action IN ('request_correction','reject') AND reason IS NOT NULL AND
      reason IN ('identity','business','compliance','banking','agreement','menu','delivery','vehicle','safety','other'))
  )
);

REVOKE ALL ON public.business_onboarding_cases, public.business_onboarding_events FROM PUBLIC;

ALTER TABLE public.chefs ADD COLUMN onboarding_required boolean NOT NULL DEFAULT false;
ALTER TABLE public.chefs ALTER COLUMN onboarding_required SET DEFAULT true;
ALTER TABLE public.chefs ALTER COLUMN is_active SET DEFAULT false;
ALTER TABLE public.business_onboarding_cases ADD COLUMN approval_state text NOT NULL DEFAULT 'pending'
  CHECK (approval_state IN ('pending','approved','active','suspended'));
ALTER TABLE public.business_onboarding_cases ADD COLUMN approved_by text;
ALTER TABLE public.business_onboarding_cases ADD COLUMN approved_at timestamptz;

CREATE TABLE public.business_onboarding_invites (
  token_digest text PRIMARY KEY CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  issued_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX business_onboarding_invite_case_idx ON public.business_onboarding_invites(case_id);

CREATE TABLE public.business_onboarding_submissions (
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  requirement text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  sealed_data jsonb NOT NULL,
  submitted_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,requirement,revision)
);

CREATE TABLE public.business_onboarding_evidence (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL,
  requirement text NOT NULL,
  revision integer NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('application/pdf','image/jpeg','image/png')),
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  sealed_data jsonb,
  state text NOT NULL DEFAULT 'quarantined' CHECK (state IN ('quarantined','clean','rejected','deleted')),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(case_id,requirement,revision)
    REFERENCES public.business_onboarding_submissions(case_id,requirement,revision),
  UNIQUE(case_id,requirement,revision),
  CHECK ((state='deleted') = (sealed_data IS NULL))
);

CREATE TABLE public.business_onboarding_reviews (
  case_id uuid NOT NULL,
  requirement text NOT NULL,
  revision integer NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('verified','correction_required','mismatch','rejected')),
  provenance text NOT NULL CHECK (provenance IN ('official_record','bank_statement','signed_record','operational_review')),
  reference_digest text NOT NULL CHECK (reference_digest ~ '^[0-9a-f]{64}$'),
  reviewer_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,requirement,revision),
  FOREIGN KEY(case_id,requirement,revision)
    REFERENCES public.business_onboarding_submissions(case_id,requirement,revision)
);

CREATE TABLE public.business_onboarding_agreement_versions (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('partner','rider')),
  version integer NOT NULL CHECK (version > 0),
  terms text NOT NULL,
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  effective_from timestamptz NOT NULL,
  approved_by text NOT NULL,
  policy_reference text,
  UNIQUE(kind,version),
  UNIQUE(kind,effective_from)
);
CREATE TABLE public.business_onboarding_acceptances (
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  agreement_id uuid NOT NULL REFERENCES public.business_onboarding_agreement_versions(id),
  content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  signer_invite text NOT NULL REFERENCES public.business_onboarding_invites(token_digest),
  identity_revision integer NOT NULL CHECK (identity_revision > 0),
  identity_requirement text GENERATED ALWAYS AS ('legal_identity'::text) STORED,
  method text NOT NULL CHECK (method = 'invited_electronic_acceptance'),
  accepted_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,agreement_id,identity_revision),
  FOREIGN KEY(case_id,identity_requirement,identity_revision)
    REFERENCES public.business_onboarding_submissions(case_id,requirement,revision)
);
CREATE TABLE public.business_onboarding_security_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES public.business_onboarding_cases(id),
  action text NOT NULL,
  actor_id text NOT NULL,
  object_id text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX business_onboarding_security_timeline
  ON public.business_onboarding_security_events(case_id,id);

CREATE FUNCTION public.reject_business_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Business operations evidence is append-only' USING ERRCODE='23514';
END $$;
CREATE TRIGGER business_submissions_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_submissions
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_reviews_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_reviews
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_agreements_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_agreement_versions
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_acceptances_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_security_events_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_security_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_onboarding_invites, public.business_onboarding_submissions,
  public.business_onboarding_evidence, public.business_onboarding_reviews,
  public.business_onboarding_agreement_versions, public.business_onboarding_acceptances,
  public.business_onboarding_security_events FROM PUBLIC;

-- Source: 03_RIDER_ONBOARDING.sql
SET LOCAL search_path=public,pg_catalog;
ALTER TABLE public.delivery_personnel ADD COLUMN onboarding_required boolean NOT NULL DEFAULT false;
ALTER TABLE public.delivery_personnel ALTER COLUMN onboarding_required SET DEFAULT true;
ALTER TABLE public.delivery_personnel ALTER COLUMN is_active SET DEFAULT false;

CREATE FUNCTION public.guard_business_subject_activation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ready boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.onboarding_required AND NOT NEW.onboarding_required THEN
    RAISE EXCEPTION 'Managed onboarding cannot be removed' USING ERRCODE='23514';
  END IF;
  IF NOT NEW.onboarding_required OR NOT NEW.is_active THEN RETURN NEW; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.business_onboarding_cases
    WHERE approval_state = 'active' AND
      ((TG_TABLE_NAME = 'chefs' AND chef_id = NEW.id) OR
       (TG_TABLE_NAME = 'delivery_personnel' AND rider_id = NEW.id))
  ) INTO ready;
  IF NOT ready THEN
    RAISE EXCEPTION 'Onboarding approval is required before activation' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_chef_guard_activation BEFORE INSERT OR UPDATE OF is_active,onboarding_required
  ON public.chefs FOR EACH ROW EXECUTE FUNCTION public.guard_business_subject_activation();
CREATE TRIGGER business_rider_guard_activation BEFORE INSERT OR UPDATE OF is_active,onboarding_required
  ON public.delivery_personnel FOR EACH ROW EXECUTE FUNCTION public.guard_business_subject_activation();

CREATE FUNCTION public.guard_business_job_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target text;
DECLARE allowed boolean;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    IF TG_OP = 'INSERT' OR OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
      target := NEW.assigned_to;
    END IF;
    IF NEW.status::text = 'accepted_by_chef' AND
       (TG_OP = 'INSERT' OR OLD.status::text IN ('pending','confirmed')) THEN
      PERFORM 1 FROM public.chefs WHERE id = NEW.chef_id AND is_active FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'The kitchen is not eligible to accept orders' USING ERRCODE='23514';
      END IF;
    END IF;
  ELSE
    IF TG_OP = 'INSERT' OR OLD.delivery_person_id IS DISTINCT FROM NEW.delivery_person_id THEN
      target := NEW.delivery_person_id;
    END IF;
  END IF;
  IF target IS NOT NULL THEN
    SELECT is_active INTO allowed FROM public.delivery_personnel WHERE id = target FOR SHARE;
    IF allowed IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'The Rider is not eligible for new work' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_guard_order_dispatch BEFORE INSERT OR UPDATE OF assigned_to,status
  ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_business_job_dispatch();
CREATE TRIGGER business_guard_subscription_dispatch BEFORE INSERT OR UPDATE OF delivery_person_id
  ON public.subscription_delivery_logs FOR EACH ROW EXECUTE FUNCTION public.guard_business_job_dispatch();

-- Source: 04_BACKFILL_AND_LEGACY_TRANSITION.sql
SET LOCAL search_path=public,pg_catalog;
-- Inventory only. No verified or active state is manufactured by this script.

SELECT id, category_id, is_active, compliance_status, fssai_verified
FROM public.chefs WHERE NOT onboarding_required ORDER BY is_active DESC,id;
SELECT id, is_active, status, total_deliveries
FROM public.delivery_personnel WHERE NOT onboarding_required ORDER BY is_active DESC,id;
SELECT id, chef_id, rider_id, state, approval_state
FROM public.business_onboarding_cases ORDER BY updated_at DESC;

-- Source: 05_REQUIRED_SEEDS.sql
SET LOCAL search_path=public,pg_catalog;
-- Intentionally grants no permissions and writes no synthetic verification.
-- Assign named production identities only after recorded Operations and Finance authorization.
-- Grant makers, checkers, and posting rights deliberately; the database enforces a different checker on every payout.

SELECT permission, count(*) AS named_accounts FROM public.business_operations_permissions GROUP BY permission;
SELECT permission, count(*) AS named_accounts FROM public.business_payout_permissions GROUP BY permission;

-- Source: 06_POSTFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT event_object_table, trigger_name, action_timing, event_manipulation
FROM information_schema.triggers WHERE trigger_schema='public' AND trigger_name LIKE 'business_%'
ORDER BY event_object_table,trigger_name,event_manipulation;

SELECT id,'partner' AS kind FROM public.chefs c WHERE onboarding_required AND is_active
  AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_cases a WHERE a.chef_id=c.id AND a.approval_state='active')
UNION ALL
SELECT id,'rider' FROM public.delivery_personnel r WHERE onboarding_required AND is_active
  AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_cases a WHERE a.rider_id=r.id AND a.approval_state='active');

SELECT reference FROM public.business_payout_evidence
WHERE checker_id IS NOT NULL AND (checker_id=maker_id OR checked_at IS NULL);
SELECT table_name,column_name FROM information_schema.columns
WHERE table_schema='public' AND table_name LIKE 'business_%' ORDER BY table_name,ordinal_position;

-- Source: 08_FINANCE_AND_GST.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_finance_permissions (
  admin_id text NOT NULL,
  permission text NOT NULL CHECK (permission IN ('tax_prepare','tax_approve','invoice_prepare','invoice_issue','invoice_read','settlement_prepare','settlement_approve')),
  PRIMARY KEY (admin_id,permission)
);
CREATE TABLE public.business_gst_rules (
  id uuid PRIMARY KEY,
  supply_key text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  valid_from date NOT NULL,
  valid_until date CHECK (valid_until > valid_from),
  facts jsonb NOT NULL CHECK (jsonb_typeof(facts)='object'),
  prepared_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(supply_key,version)
);
CREATE TABLE public.business_gst_approvals (
  rule_id uuid PRIMARY KEY REFERENCES public.business_gst_rules(id),
  approved_by text NOT NULL,
  approval_reference text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX business_gst_effective_idx ON public.business_gst_rules(supply_key,valid_from,valid_until);
CREATE FUNCTION public.guard_business_gst_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate business_gst_rules%ROWTYPE;
BEGIN
  SELECT * INTO STRICT candidate FROM public.business_gst_rules WHERE id=NEW.rule_id;
  IF candidate.prepared_by=NEW.approved_by THEN
    RAISE EXCEPTION 'Tax approval requires a different reviewer' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(52710,hashtext(candidate.supply_key));
  IF EXISTS (
    SELECT 1 FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
    WHERE r.supply_key=candidate.supply_key AND daterange(r.valid_from,r.valid_until,'[)') &&
      daterange(candidate.valid_from,candidate.valid_until,'[)')
  ) THEN RAISE EXCEPTION 'Effective tax periods overlap' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_gst_guard_approval BEFORE INSERT ON public.business_gst_approvals
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_gst_approval();
CREATE TRIGGER business_gst_rules_immutable BEFORE UPDATE OR DELETE ON public.business_gst_rules
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_gst_approvals_immutable BEFORE UPDATE OR DELETE ON public.business_gst_approvals
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_finance_permissions,public.business_gst_rules,public.business_gst_approvals FROM PUBLIC;

-- Source: 09_INVOICES.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_invoice_series_authorizations (
  issuer_gstin text NOT NULL, financial_year integer NOT NULL CHECK (financial_year>=2017),
  series text NOT NULL CHECK (series ~ '^[A-Z0-9]{1,5}$'),
  approval_reference text NOT NULL, PRIMARY KEY(issuer_gstin,financial_year,series)
);
CREATE TABLE public.business_invoice_series (
  issuer_gstin text NOT NULL,
  financial_year integer NOT NULL CHECK (financial_year >= 2017),
  series text NOT NULL CHECK (series ~ '^[A-Z0-9]{1,5}$'),
  last_number integer NOT NULL CHECK (last_number BETWEEN 1 AND 999999),
  PRIMARY KEY (issuer_gstin,financial_year,series),
  FOREIGN KEY(issuer_gstin,financial_year,series) REFERENCES public.business_invoice_series_authorizations(issuer_gstin,financial_year,series)
);
CREATE TABLE public.business_invoices (
  id uuid PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES public.orders(id),
  kind text NOT NULL CHECK (kind IN ('customer','commission','credit','debit')),
  source_key text NOT NULL UNIQUE,
  original_id uuid REFERENCES public.business_invoices(id),
  issuer_gstin text NOT NULL,
  financial_year integer,
  invoice_number text CHECK (invoice_number ~ '^[A-Z0-9/-]{1,16}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  prepared_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  issued_by text,
  issued_at timestamptz,
  CHECK ((kind IN ('credit','debit'))=(original_id IS NOT NULL)),
  CHECK ((issued_at IS NULL AND issued_by IS NULL AND invoice_number IS NULL AND financial_year IS NULL) OR
    (issued_at IS NOT NULL AND issued_by IS NOT NULL AND issued_by<>prepared_by AND invoice_number IS NOT NULL AND financial_year IS NOT NULL)),
  UNIQUE (issuer_gstin, financial_year, invoice_number)
);
CREATE INDEX business_invoice_order_idx ON public.business_invoices(order_id,issued_at);
CREATE TABLE public.business_finance_exceptions (
  area text NOT NULL CHECK (area IN ('invoice','gst','settlement')),
  source_key text NOT NULL,
  code text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(area,source_key,code)
);
CREATE FUNCTION public.guard_business_invoice_issue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invoice history is retained' USING ERRCODE='23514'; END IF;
  IF OLD.issued_at IS NOT NULL OR NEW.issued_at IS NULL OR
    (to_jsonb(NEW)-'issued_at'-'issued_by'-'invoice_number'-'financial_year') IS DISTINCT FROM
    (to_jsonb(OLD)-'issued_at'-'issued_by'-'invoice_number'-'financial_year') THEN
    RAISE EXCEPTION 'Invoice snapshots are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_invoice_immutable BEFORE UPDATE OR DELETE ON public.business_invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_invoice_issue();
REVOKE ALL ON public.business_invoice_series_authorizations,public.business_invoice_series,public.business_invoices,public.business_finance_exceptions FROM PUBLIC;

-- Source: 10_SETTLEMENT_STATEMENTS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_settlement_statements (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('partner','rider')),
  payee_id text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end > period_start),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='array'),
  total_paise bigint NOT NULL CHECK (total_paise > 0),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(kind,payee_id,period_start,period_end)
);
CREATE TABLE public.business_settlement_sources (
  statement_id uuid NOT NULL REFERENCES public.business_settlement_statements(id),
  source_kind text NOT NULL CHECK (source_kind IN ('legacy_payout','hybrid_vendor','hybrid_rider','subscription_rider')),
  source_id text NOT NULL,
  PRIMARY KEY(source_kind,source_id)
);
CREATE INDEX business_settlement_statement_idx ON public.business_settlement_sources(statement_id);
CREATE TABLE public.business_settlement_events (
  statement_id uuid NOT NULL REFERENCES public.business_settlement_statements(id),
  revision integer NOT NULL CHECK (revision > 0),
  state text NOT NULL CHECK (state IN ('frozen','approved','held','failed','paid')),
  actor_id text NOT NULL,
  reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(statement_id,revision)
);
CREATE TRIGGER business_statement_immutable BEFORE UPDATE OR DELETE ON public.business_settlement_statements
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_statement_source_immutable BEFORE UPDATE OR DELETE ON public.business_settlement_sources
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_statement_event_immutable BEFORE UPDATE OR DELETE ON public.business_settlement_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TABLE public.business_payout_runs (
  id uuid PRIMARY KEY,
  run_reference text NOT NULL UNIQUE,
  maker_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.business_payout_run_members (
  run_id uuid NOT NULL REFERENCES public.business_payout_runs(id),
  statement_id uuid PRIMARY KEY REFERENCES public.business_settlement_statements(id)
);
CREATE INDEX business_payout_run_members_idx ON public.business_payout_run_members(run_id);
CREATE TRIGGER business_payout_runs_immutable BEFORE UPDATE OR DELETE ON public.business_payout_runs
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
CREATE TRIGGER business_payout_run_members_immutable BEFORE UPDATE OR DELETE ON public.business_payout_run_members
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_settlement_statements,public.business_settlement_sources,public.business_settlement_events,
  public.business_payout_runs,public.business_payout_run_members FROM PUBLIC;

-- Source: 11_FINANCE_POSTFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT table_name,constraint_name,constraint_type FROM information_schema.table_constraints
WHERE table_schema='public' AND (table_name LIKE 'business_gst_%' OR table_name LIKE 'business_invoice%'
  OR table_name LIKE 'business_settlement_%' OR table_name LIKE 'business_payout_run%' OR table_name IN ('business_finance_exceptions','business_finance_permissions'))
ORDER BY table_name,constraint_name;

SELECT r.id AS conflicting_rule, later.id AS other_rule FROM public.business_gst_rules r
JOIN public.business_gst_approvals a ON a.rule_id=r.id
JOIN public.business_gst_rules later ON later.id>r.id AND later.supply_key=r.supply_key
  AND daterange(r.valid_from,r.valid_until,'[)') && daterange(later.valid_from,later.valid_until,'[)')
JOIN public.business_gst_approvals b ON b.rule_id=later.id;

SELECT id FROM public.business_invoices WHERE issued_at IS NOT NULL
  AND (invoice_number IS NULL OR issued_by=prepared_by);
SELECT id FROM public.business_settlement_statements s
WHERE NOT EXISTS (SELECT 1 FROM public.business_settlement_sources p WHERE p.statement_id=s.id)
  OR NOT EXISTS (SELECT 1 FROM public.business_settlement_events e WHERE e.statement_id=s.id AND revision=1 AND state='frozen');
SELECT id FROM public.business_payout_runs r WHERE NOT EXISTS
  (SELECT 1 FROM public.business_payout_run_members m WHERE m.run_id=r.id);
SELECT permission,count(*) FROM public.business_finance_permissions GROUP BY permission ORDER BY permission;

-- Source: 12_SETTLEMENT_CONTROLS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';

ALTER TABLE public.business_finance_permissions DROP CONSTRAINT business_finance_permissions_permission_check;
ALTER TABLE public.business_finance_permissions ADD CONSTRAINT business_finance_permissions_permission_check
  CHECK (permission IN ('tax_prepare','tax_approve','invoice_prepare','invoice_issue','invoice_read',
    'settlement_prepare','settlement_approve','payout_run_approve'));

ALTER TABLE public.business_settlement_statements
  ADD COLUMN supersedes_id uuid UNIQUE REFERENCES public.business_settlement_statements(id),
  ADD COLUMN source_owner_id uuid REFERENCES public.business_settlement_statements(id),
  ADD CONSTRAINT business_statement_source_lineage CHECK ((supersedes_id IS NULL)=(source_owner_id IS NULL));
DO $$
DECLARE period_constraint name;
BEGIN
  SELECT conname INTO STRICT period_constraint FROM pg_constraint
  WHERE conrelid='public.business_settlement_statements'::regclass
    AND pg_get_constraintdef(oid)='UNIQUE (kind, payee_id, period_start, period_end)';
  EXECUTE format('ALTER TABLE public.business_settlement_statements DROP CONSTRAINT %I', period_constraint);
END $$;
CREATE UNIQUE INDEX business_settlement_initial_period_idx ON public.business_settlement_statements(kind,payee_id,period_start,period_end)
  WHERE supersedes_id IS NULL;
ALTER TABLE public.business_settlement_events DROP CONSTRAINT business_settlement_events_state_check;
ALTER TABLE public.business_settlement_events ADD CONSTRAINT business_settlement_events_state_check
  CHECK (state IN ('frozen','approved','held','failed','paid','superseded'));

CREATE TABLE public.business_payout_run_approvals (
  run_id uuid PRIMARY KEY REFERENCES public.business_payout_runs(id),
  checker_id text NOT NULL,
  reference text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.guard_business_payout_run_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.business_payout_runs WHERE id=NEW.run_id AND maker_id=NEW.checker_id) THEN
    RAISE EXCEPTION 'Payout run must be approved by a different operator' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_payout_run_approval_guard BEFORE INSERT ON public.business_payout_run_approvals
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_payout_run_approval();
CREATE TRIGGER business_payout_run_approval_immutable BEFORE UPDATE OR DELETE ON public.business_payout_run_approvals
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_payout_run_approvals FROM PUBLIC;

-- Source: 13_ONBOARDING_RETENTION.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.business_operations_permissions DROP CONSTRAINT business_operations_permissions_permission_check;
ALTER TABLE public.business_operations_permissions ADD CONSTRAINT business_operations_permissions_permission_check
  CHECK (permission IN ('invite','scan','read_evidence','review','approve','retention'));

ALTER TABLE public.business_onboarding_submissions ALTER COLUMN sealed_data DROP NOT NULL;
ALTER TABLE public.business_onboarding_submissions ADD COLUMN purged_at timestamptz;
ALTER TABLE public.business_onboarding_submissions ADD CONSTRAINT business_onboarding_submission_purge_state
  CHECK ((sealed_data IS NULL)=(purged_at IS NOT NULL));
CREATE TABLE public.business_onboarding_retention_holds (
  case_id uuid PRIMARY KEY REFERENCES public.business_onboarding_cases(id),
  reference text NOT NULL CHECK (length(btrim(reference))>=6),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.business_onboarding_retention_holds FROM PUBLIC;
CREATE FUNCTION public.lock_business_retention_case() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM public.business_onboarding_cases WHERE id=NEW.case_id FOR UPDATE;
  RETURN NEW;
END $$;
CREATE TRIGGER business_retention_case_lock BEFORE INSERT ON public.business_onboarding_retention_holds
  FOR EACH ROW EXECUTE FUNCTION public.lock_business_retention_case();

CREATE FUNCTION public.guard_business_submission_retention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    PERFORM 1 FROM public.business_onboarding_cases WHERE id=OLD.case_id FOR UPDATE;
  END IF;
  IF TG_OP='UPDATE' AND OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL AND NEW.sealed_data IS NULL
    AND (to_jsonb(OLD)-'purged_at'-'sealed_data') = (to_jsonb(NEW)-'purged_at'-'sealed_data')
    AND EXISTS (SELECT 1 FROM public.business_onboarding_cases c WHERE c.id=OLD.case_id
      AND c.state='rejected' AND c.approval_state='pending')
    AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_retention_holds h WHERE h.case_id=OLD.case_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Application submission history can only be purged under its approved retention policy' USING ERRCODE='23514';
END $$;
DROP TRIGGER business_submissions_immutable ON public.business_onboarding_submissions;
CREATE TRIGGER business_submissions_immutable BEFORE UPDATE OR DELETE ON public.business_onboarding_submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_submission_retention();

-- Source: 14_INVOICE_ARTIFACTS.sql
SET LOCAL search_path=public,pg_catalog;
SET LOCAL lock_timeout='5s';
CREATE UNIQUE INDEX business_customer_invoice_order_issuer_idx ON public.business_invoices(order_id,issuer_gstin) WHERE kind='customer';
CREATE TABLE public.business_invoice_artifacts (
  invoice_id uuid PRIMARY KEY REFERENCES public.business_invoices(id),
  pdf_bytes bytea NOT NULL CHECK (octet_length(pdf_bytes) BETWEEN 5 AND 10485760 AND substring(pdf_bytes FROM 1 FOR 5)=decode('255044462d','hex')),
  pdf_sha256 text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER business_invoice_artifact_immutable BEFORE UPDATE OR DELETE ON public.business_invoice_artifacts
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_invoice_artifacts FROM PUBLIC;

-- Source: 15_GAP_CLOSURE_POSTFLIGHT.sql
SET LOCAL search_path=public,pg_catalog;
SELECT s.id AS inconsistent_replacement
FROM public.business_settlement_statements s
JOIN public.business_settlement_statements parent ON parent.id=s.supersedes_id
WHERE s.source_owner_id<>coalesce(parent.source_owner_id,parent.id)
  OR (s.kind,s.payee_id,s.period_start,s.period_end) IS DISTINCT FROM
     (parent.kind,parent.payee_id,parent.period_start,parent.period_end)
  OR NOT EXISTS (SELECT 1 FROM public.business_settlement_events e
    WHERE e.statement_id=parent.id AND e.state='superseded')
  OR EXISTS (SELECT 1 FROM public.business_settlement_sources original
    WHERE original.statement_id=s.source_owner_id AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(s.snapshot) line
      WHERE line->>'id'=original.source_id AND line->>'kind'=original.source_kind))
  OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.snapshot) line WHERE NOT EXISTS (
    SELECT 1 FROM public.business_settlement_sources original WHERE original.statement_id=s.source_owner_id
      AND original.source_id=line->>'id' AND original.source_kind=line->>'kind'));

SELECT a.run_id AS self_approved_payout_run FROM public.business_payout_run_approvals a
JOIN public.business_payout_runs r ON a.run_id=r.id WHERE a.checker_id=r.maker_id;

SELECT order_id,issuer_gstin,count(*) AS duplicate_customer_invoices FROM public.business_invoices
WHERE kind='customer' GROUP BY order_id,issuer_gstin HAVING count(*)>1;

SELECT s.case_id,s.requirement,s.revision AS incorrect_purge FROM public.business_onboarding_submissions s
JOIN public.business_onboarding_cases c ON c.id=s.case_id
WHERE s.purged_at IS NOT NULL AND (s.sealed_data IS NOT NULL OR c.state<>'rejected' OR c.approval_state<>'pending');

SELECT conrelid::regclass AS relation,conname,pg_get_constraintdef(oid)
FROM pg_constraint WHERE conrelid IN ('public.business_settlement_statements'::regclass,
  'public.business_payout_run_approvals'::regclass,'public.business_onboarding_retention_holds'::regclass,
  'public.business_onboarding_submissions'::regclass)
ORDER BY 1,2;

COMMIT;

SELECT current_database() AS installed_database, 'Schema installed' AS result;
