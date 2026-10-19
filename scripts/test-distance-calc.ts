/**
 * Test script: Verify distance calculation API
 */

import { db } from "@shared/db";
import { chefs } from "@shared/schema";

// Haversine formula (same as backend)
function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
    Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);

  const c = 2 * Math.asin(Math.sqrt(a));
  const distance = R * c;

  return parseFloat(distance.toFixed(2));
}

async function testDistanceCalculation() {
  console.log("🔍 Testing Distance Calculation\n");

  // User location (Kurla West center)
  const userLat = 19.0728;
  const userLon = 72.8826;

  console.log(`User location: (${userLat}, ${userLon}) - Kurla West\n`);
  console.log("Distance from each chef:");
  console.log("═".repeat(80));

  const allChefs = await db.select().from(chefs);

  allChefs.forEach((chef, idx) => {
    const chefLat = chef.latitude;
    const chefLon = chef.longitude;

    if (!chefLat || !chefLon) {
      console.log(`${idx + 1}. ❌ ${(chef as any).name} - Missing coordinates!`);
      return;
    }

    const distance = calculateDistance(userLat, userLon, chefLat, chefLon);
    const maxDelivery = (chef as any).maxDeliveryDistanceKm || 5;
    const isInZone = distance <= maxDelivery;

    console.log(
      `${idx + 1}. ${isInZone ? "✅" : "❌"} ${(chef as any).name}`
    );
    console.log(
      `   Location: (${chefLat}, ${chefLon})`
    );
    console.log(
      `   Distance: ${distance.toFixed(2)} km (Max allowed: ${maxDelivery} km)`
    );
    console.log("");
  });

  console.log("═".repeat(80));
  console.log(
    "\nℹ️  All distances calculated using Haversine formula (same as backend)"
  );
}

testDistanceCalculation().catch(console.error);
