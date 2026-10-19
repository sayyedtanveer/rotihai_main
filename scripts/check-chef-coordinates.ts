/**
 * Debug script: Check if all chefs have latitude/longitude coordinates
 */

import { db } from "@shared/db";
import { chefs } from "@shared/schema";

async function checkChefCoordinates() {
  console.log("🔍 Checking chef coordinates...\n");

  const allChefs = await db.select().from(chefs);

  console.log(`Total chefs in database: ${allChefs.length}\n`);
  console.log("Chef Coordinates Summary:");
  console.log("═".repeat(80));

  let missingCoords = 0;
  let hasCoords = 0;

  allChefs.forEach((chef, idx) => {
    const hasLat = chef.latitude !== null && chef.latitude !== undefined;
    const hasLon = chef.longitude !== null && chef.longitude !== undefined;
    const status = hasLat && hasLon ? "✅" : "❌";

    console.log(
      `${idx + 1}. ${status} ${(chef as any).name}`
    );
    console.log(
      `   Latitude:  ${hasLat ? chef.latitude : "MISSING"}`
    );
    console.log(
      `   Longitude: ${hasLon ? chef.longitude : "MISSING"}`
    );

    if (hasLat && hasLon) {
      hasCoords++;
    } else {
      missingCoords++;
    }

    console.log("");
  });

  console.log("═".repeat(80));
  console.log(`\n📊 Summary:`);
  console.log(`   ✅ Chefs WITH coordinates: ${hasCoords}/${allChefs.length}`);
  console.log(`   ❌ Chefs WITHOUT coordinates: ${missingCoords}/${allChefs.length}`);

  if (missingCoords > 0) {
    console.log(`\n⚠️  WARNING: ${missingCoords} chefs are missing coordinates!`);
    console.log("   This will cause incorrect distance calculations.");
    console.log("   Fallback coordinates (Kurla: 19.0728, 72.8826) will be used.\n");

    console.log("🔧 FIX: Update missing chef coordinates:");
    console.log("   Run: npm run seed:data:neon");
    console.log("   Or manually update each chef with GPS coordinates.\n");
  } else {
    console.log(`\n✅ All chefs have coordinates!\n`);
  }
}

checkChefCoordinates().catch(console.error);
