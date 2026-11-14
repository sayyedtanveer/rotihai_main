/**
 * Migration Script: Populate adjustedDistance for existing orders
 * 
 * This script calculates adjustedDistance (distance after multiplier) for all existing orders
 * that have a distance but no adjustedDistance (NULL).
 * 
 * Usage:
 *   npx ts-node scripts/populate-adjusted-distances.ts
 * 
 * What it does:
 *   1. Fetches all orders with a distance value
 *   2. For orders with NULL adjustedDistance:
 *      - Applies the current road distance multiplier
 *      - Calculates adjustedDistance
 *      - Updates the database
 *   3. Reports statistics on updated orders
 */

import { db, orders } from "@shared/db";
import { eq, isNull, isNotNull } from "drizzle-orm";
import { getRoadAdjustedDistance } from "@shared/deliveryUtils";

async function populateAdjustedDistances() {
  console.log("🔄 Starting migration: Populate adjustedDistance for existing orders");
  console.log("━".repeat(60));

  try {
    // Default multiplier (should match admin settings)
    const DEFAULT_MULTIPLIER = 1.5;
    console.log(`📊 Using road distance multiplier: ${DEFAULT_MULTIPLIER}x`);
    console.log("");

    // Step 1: Find all orders with distance but no adjustedDistance
    console.log("📖 Fetching orders with distance but NULL adjustedDistance...");
    
    const ordersToUpdate = await db.query.orders.findMany({
      where: (orders, { and, isNotNull, isNull }) =>
        and(isNotNull(orders.distance), isNull(orders.adjustedDistance)),
    });

    console.log(`✅ Found ${ordersToUpdate.length} orders to update`);
    console.log("");

    if (ordersToUpdate.length === 0) {
      console.log("✨ All orders already have adjustedDistance populated!");
      console.log("━".repeat(60));
      return;
    }

    // Step 2: Calculate and update adjusted distances
    console.log("📝 Calculating and updating adjusted distances...");
    console.log("");

    let successCount = 0;
    let errorCount = 0;

    for (const order of ordersToUpdate) {
      try {
        const rawDistance = parseFloat(order.distance as any);
        
        if (!Number.isFinite(rawDistance)) {
          console.warn(`⚠️  Order ${order.id}: Invalid distance value "${order.distance}"`);
          errorCount++;
          continue;
        }

        const adjustedDist = getRoadAdjustedDistance(rawDistance, DEFAULT_MULTIPLIER);

        // Update the order
        await db.update(orders)
          .set({ adjustedDistance: adjustedDist.toString() })
          .where(eq(orders.id, order.id));

        successCount++;
        
        // Log progress
        if (successCount % 10 === 0) {
          console.log(`  ✅ Updated ${successCount}/${ordersToUpdate.length} orders...`);
        }
      } catch (error: any) {
        console.error(`❌ Error updating order ${order.id}:`, error.message);
        errorCount++;
      }
    }

    console.log("");
    console.log("📊 Migration Results:");
    console.log(`  ✅ Successfully updated: ${successCount} orders`);
    console.log(`  ❌ Errors: ${errorCount} orders`);
    console.log(`  📈 Total: ${successCount + errorCount} orders processed`);

    if (successCount > 0) {
      console.log("");
      console.log("✨ Sample Updated Orders:");
      const sampleOrders = ordersToUpdate.slice(0, 3);
      for (const order of sampleOrders) {
        const rawDist = parseFloat(order.distance as any);
        const adjDist = getRoadAdjustedDistance(rawDist, DEFAULT_MULTIPLIER);
        console.log(`   Order ${order.id}:`);
        console.log(`     Raw distance: ${rawDist.toFixed(2)} km`);
        console.log(`     Adjusted distance: ${adjDist.toFixed(2)} km (${DEFAULT_MULTIPLIER}x)`);
      }
    }

    console.log("");
    console.log("━".repeat(60));
    if (errorCount === 0) {
      console.log("✅ Migration completed successfully!");
    } else {
      console.log("⚠️  Migration completed with some errors. Check log above.");
    }
    console.log("━".repeat(60));

  } catch (error: any) {
    console.error("❌ Fatal error during migration:", error.message);
    console.error("Stack trace:", error.stack);
    process.exit(1);
  }
}

// Run the migration
populateAdjustedDistances().then(() => {
  process.exit(0);
}).catch(error => {
  console.error("Fatal error:", error);
  process.exit(1);
});
