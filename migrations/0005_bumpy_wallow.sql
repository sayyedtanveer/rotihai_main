ALTER TABLE "chefs" ALTER COLUMN "fulfillment_mode" SET DEFAULT 'instant';--> statement-breakpoint
ALTER TABLE "chef_preorder_settings" ADD COLUMN "next_day_preorder_opens_at" varchar(5) DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "chefs" ADD COLUMN "allow_manual_order_assignment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "requires_chef_confirmation" boolean DEFAULT false NOT NULL;