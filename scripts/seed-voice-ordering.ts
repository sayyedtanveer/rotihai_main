/**
 * Seed Script for Voice Ordering MVP - Phase 1
 * 
 * This script populates all AI reference tables with initial data:
 * - Cuisines (5 main types)
 * - Spice Levels (4 levels)
 * - Dietary Classifications (6 types)
 * - Ingredients (20 common)
 * - Flavor Profiles (8 types)
 * - Meal Contexts (4 types)
 * - Preparation Methods (6 types)
 * 
 * Run with: npx tsx scripts/seed-voice-ordering.ts
 */

import { db, cuisines, spiceLevels, dietaryClassifications, ingredients, flavorProfiles, mealContexts, preparationMethods } from "@shared/db";

async function seedVoiceOrderingData() {
  try {
    console.log("🌱 Starting Voice Ordering MVP seed...\n");

    // ═════════════════════════════════════════════════════════════════════
    // 1. Cuisines
    // ═════════════════════════════════════════════════════════════════════
    console.log("📍 Seeding cuisines...");
    const cuisinesData = [
      { name: "Indian", description: "Traditional Indian cuisine with spices and tandoori", displayOrder: 1 },
      { name: "Chinese", description: "Chinese cuisine with stir-fries and noodles", displayOrder: 2 },
      { name: "Continental", description: "Western continental dishes", displayOrder: 3 },
      { name: "North Indian", description: "North Indian specialties including breads", displayOrder: 4 },
      { name: "South Indian", description: "South Indian specialties including dosas and idlis", displayOrder: 5 },
    ];

    for (const cuisine of cuisinesData) {
      try {
        await db.insert(cuisines).values(cuisine);
      } catch (err: any) {
        if (err.code !== "23505") throw err; // Ignore unique constraint violations
      }
    }
    console.log("✅ Cuisines seeded (or already exist)\n");

    // ═════════════════════════════════════════════════════════════════════
    // 2. Spice Levels
    // ═════════════════════════════════════════════════════════════════════
    console.log("🌶️ Seeding spice levels...");
    const spiceLevelsData = [
      { name: "Mild", level: 1, description: "No spice or very light", iconName: "leaf" },
      { name: "Medium", level: 2, description: "Moderate spice", iconName: "flame" },
      { name: "Hot", level: 3, description: "Spicy", iconName: "flame-fill" },
      { name: "Extra Hot", level: 4, description: "Very spicy", iconName: "fire" },
    ];

    for (const spice of spiceLevelsData) {
      try {
        await db.insert(spiceLevels).values(spice);
      } catch (err: any) {
        if (err.code !== "23505") throw err;
      }
    }
    console.log("✅ Spice levels seeded\n");

    // ═════════════════════════════════════════════════════════════════════
    // 3. Dietary Classifications
    // ═════════════════════════════════════════════════════════════════════
    console.log("🥗 Seeding dietary classifications...");
    const dietaryData = [
      { name: "Vegan", description: "No animal products", iconName: "leaf", displayOrder: 1 },
      { name: "Vegetarian", description: "No meat or fish", iconName: "carrot", displayOrder: 2 },
      { name: "Gluten-Free", description: "No gluten", iconName: "wheat-off", displayOrder: 3 },
      { name: "Dairy-Free", description: "No dairy products", iconName: "milk-off", displayOrder: 4 },
      { name: "High-Protein", description: "High protein content", iconName: "muscle", displayOrder: 5 },
      { name: "Low-Calorie", description: "Lower calorie option", iconName: "heart", displayOrder: 6 },
    ];

    for (const dietary of dietaryData) {
      try {
        await db.insert(dietaryClassifications).values(dietary);
      } catch (err: any) {
        if (err.code !== "23505") throw err;
      }
    }
    console.log("✅ Dietary classifications seeded\n");

    // ═════════════════════════════════════════════════════════════════════
    // 4. Ingredients
    // ═════════════════════════════════════════════════════════════════════
    console.log("🧄 Seeding ingredients...");
    const ingredientsData = [
      { name: "Paneer", category: "protein", allergenInfo: "Dairy" },
      { name: "Chicken", category: "protein", allergenInfo: "None" },
      { name: "Mutton", category: "protein", allergenInfo: "None" },
      { name: "Fish", category: "protein", allergenInfo: "Seafood" },
      { name: "Mushroom", category: "vegetable", allergenInfo: "None" },
      { name: "Onion", category: "vegetable", allergenInfo: "None" },
      { name: "Tomato", category: "vegetable", allergenInfo: "None" },
      { name: "Garlic", category: "spice", allergenInfo: "None" },
      { name: "Ginger", category: "spice", allergenInfo: "None" },
      { name: "Turmeric", category: "spice", allergenInfo: "None" },
      { name: "Cinnamon", category: "spice", allergenInfo: "None" },
      { name: "Cardamom", category: "spice", allergenInfo: "None" },
      { name: "Cumin", category: "spice", allergenInfo: "None" },
      { name: "Coriander", category: "spice", allergenInfo: "None" },
      { name: "Chili", category: "spice", allergenInfo: "None" },
      { name: "Cream", category: "dairy", allergenInfo: "Dairy" },
      { name: "Ghee", category: "dairy", allergenInfo: "Dairy" },
      { name: "Butter", category: "dairy", allergenInfo: "Dairy" },
      { name: "Coconut Milk", category: "dairy", allergenInfo: "Coconut" },
      { name: "Lentils", category: "protein", allergenInfo: "Legume" },
    ];

    for (const ingredient of ingredientsData) {
      try {
        await db.insert(ingredients).values(ingredient);
      } catch (err: any) {
        if (err.code !== "23505") throw err;
      }
    }
    console.log("✅ Ingredients seeded\n");

    // ═════════════════════════════════════════════════════════════════════
    // 5. Flavor Profiles
    // ═════════════════════════════════════════════════════════════════════
    console.log("👅 Seeding flavor profiles...");
    const flavorsData = [
      { name: "Tangy", description: "Sour or acidic taste" },
      { name: "Creamy", description: "Rich and creamy texture" },
      { name: "Spicy", description: "Hot and peppery" },
      { name: "Sweet", description: "Sweetness dominant" },
      { name: "Savory", description: "Umami and savory notes" },
      { name: "Bitter", description: "Bitter taste elements" },
      { name: "Smoky", description: "Smoked or BBQ flavor" },
      { name: "Fresh", description: "Light and fresh taste" },
    ];

    for (const flavor of flavorsData) {
      try {
        await db.insert(flavorProfiles).values(flavor);
      } catch (err: any) {
        if (err.code !== "23505") throw err;
      }
    }
    console.log("✅ Flavor profiles seeded\n");

    // ═════════════════════════════════════════════════════════════════════
    // 6. Meal Contexts
    // ═════════════════════════════════════════════════════════════════════
    console.log("🍽️ Seeding meal contexts...");
    const mealsData = [
      { name: "Breakfast", description: "Morning meal" },
      { name: "Lunch", description: "Midday meal" },
      { name: "Dinner", description: "Evening meal" },
      { name: "Snack", description: "Light snack or appetizer" },
    ];

    for (const meal of mealsData) {
      try {
        await db.insert(mealContexts).values(meal);
      } catch (err: any) {
        if (err.code !== "23505") throw err;
      }
    }
    console.log("✅ Meal contexts seeded\n");

    // ═════════════════════════════════════════════════════════════════════
    // 7. Preparation Methods
    // ═════════════════════════════════════════════════════════════════════
    console.log("🔥 Seeding preparation methods...");
    const prepData = [
      { name: "Tandoori", description: "Cooked in tandoor clay oven" },
      { name: "Fried", description: "Deep fried" },
      { name: "Grilled", description: "Cooked on grill" },
      { name: "Steamed", description: "Steamed cooking" },
      { name: "Baked", description: "Baked in oven" },
      { name: "Slow-Cooked", description: "Slow cooked or braised" },
    ];

    for (const prep of prepData) {
      try {
        await db.insert(preparationMethods).values(prep);
      } catch (err: any) {
        if (err.code !== "23505") throw err;
      }
    }
    console.log("✅ Preparation methods seeded\n");

    console.log("✨ All seed data successfully populated!");
    console.log("\n📊 Summary:");
    console.log("   ✓ Cuisines: 5");
    console.log("   ✓ Spice Levels: 4");
    console.log("   ✓ Dietary Classifications: 6");
    console.log("   ✓ Ingredients: 20");
    console.log("   ✓ Flavor Profiles: 8");
    console.log("   ✓ Meal Contexts: 4");
    console.log("   ✓ Preparation Methods: 6");
    console.log("\n🚀 Ready for Phase 2 Backend Implementation!");

    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding data:", error);
    process.exit(1);
  }
}

seedVoiceOrderingData();
