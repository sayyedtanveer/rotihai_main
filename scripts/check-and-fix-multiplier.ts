/**
 * Script to check and fix the road distance multiplier
 * 
 * Issue: Distance multiplier is set to 3.05x instead of 1.5x
 * This causes: Checkout shows 0.80 km but Admin shows 2.44 km (0.80 × 3.05)
 * 
 * Usage:
 *   npx tsx scripts/check-and-fix-multiplier.ts
 */

import dotenv from "dotenv";
dotenv.config();

import { db } from "@shared/db";

async function checkAndFixMultiplier() {
  console.log("🔍 Checking road distance multiplier...");
  console.log("━".repeat(60));

  try {
    // Get current payment settings
    const settings = await db.query.paymentSettings.findFirst();

    if (!settings) {
      console.log("⚠️  No payment settings found in database");
      return;
    }

    const enabled = (settings as any).enableRoadDistanceMultiplier;
    const multiplier = (settings as any).roadDistanceMultiplier;

    console.log("📊 Current Payment Settings:");
    console.log(`  Multiplier Enabled: ${enabled}`);
    console.log(`  Multiplier Value: ${multiplier}x`);
    console.log("");

    if (multiplier && parseFloat(multiplier as any) > 1.6) {
      console.log("⚠️  ISSUE DETECTED!");
      console.log(`  Current multiplier is ${multiplier}x (should be ~1.5x)`);
      console.log(`  This causes: 0.80 km checkout → ${(0.80 * parseFloat(multiplier as any)).toFixed(2)} km in admin`);
      console.log("");

      console.log("🔧 Fixing multiplier to 1.50x...");
      
      // Update to correct multiplier
      const { paymentSettings } = await import("@shared/db");
      const { eq } = await import("drizzle-orm");
      
      await db.update(paymentSettings)
        .set({ roadDistanceMultiplier: "1.50" })
        .where(eq(paymentSettings.id, settings.id));

      console.log("✅ Multiplier updated to 1.50x");
      console.log("");
      console.log("📝 Impact:");
      console.log("  ✓ New orders: Will show correct 0.80 km → 1.20 km");
      console.log("  ⚠️  Old orders: May still show old multiplier (2.44 km)");
      console.log("      Run: npx tsx scripts/populate-adjusted-distances.ts");
      console.log("      To recalculate all existing orders");
      
    } else {
      console.log("✅ Multiplier is correct!");
      console.log(`  Value: ${multiplier}x is within expected range (1.0 - 1.6)`);
    }

  } catch (error: any) {
    console.error("❌ Error checking multiplier:", error.message);
    process.exit(1);
  }

  console.log("");
  console.log("━".repeat(60));
}

checkAndFixMultiplier().then(() => {
  process.exit(0);
}).catch(error => {
  console.error("Fatal error:", error);
  process.exit(1);
});
