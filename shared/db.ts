// Determine database type from connection string
export const dbType = (() => {
  const connStr = process.env.DATABASE_URL || '';
  if (connStr.includes('mysql') || connStr.includes(':3306')) return 'mysql';
  if (connStr.includes('mongodb') || connStr.includes(':27017')) return 'mongodb';
  return 'postgresql'; // default
})();

// shared/db.ts (or wherever this file exists)

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { hostedQaPoolConfig } from '../server/hostedQaReadiness';
import { sql } from 'drizzle-orm';
import * as schema from './schema';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is not set');
}

// Create a PostgreSQL connection pool
const isHostedQa = process.env.RENDER === "true" || Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA");
import {attest,readRun} from "../server/direct/localProfile";
import type {PoolClient} from "pg";
const localRun=readRun();
const pinned=localRun && {connectionString,onConnect:(client:PoolClient)=>attest(client,localRun)};
export const pool = new Pool(pinned || (isHostedQa ? hostedQaPoolConfig() : { connectionString }));
if (isHostedQa) pool.on("error", () => console.error("Hosted QA: idle database connection failed"));

export const db = drizzle(pool, { schema });

export { sql };
export const {
  users,
  sessions,
  categories,
  products,
  productVariants,
  orders,
  chefs,
  adminUsers,
  partnerUsers,
  subscriptions,
  subscriptionPlans,
  subscriptionDeliveryLogs,
  deliverySettings,
  deliveryPartnerPayouts,
  cartSettings,
  deliveryPersonnel,
  coupons,
  couponUsages,
  referrals,
  walletTransactions,
  walletSettings,
  referralRewards,
  promotionalBanners,
  deliveryTimeSlots,
  rotiSettings,
  visitors,
  deliveryAreas,
  adminSettings,
  newsletterSubscribers,
  pendingBroadcasts,
  pendingCheckouts,
  payoutTransactions,
  paymentVerificationLog,
  paymentSettings,
  customSubscriptionRequests,
  chefUnavailability,
  chefPreorderSettings
} = schema;

export type { ChefUnavailability, InsertChefUnavailability, ProductVariant, InsertProductVariant, ProductWithVariants } from './schema';
