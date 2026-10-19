/**
 * Voice Ordering Admin Routes
 * Endpoints for managing AI attributes, monitoring usage, and controlling settings
 */

import type { Express, Response } from "express";
import { db, cuisines, dietaryClassifications, spiceLevels, voiceApiCalls, products } from "@shared/db";
import { requireAdmin, type AuthenticatedAdminRequest } from "../adminAuth";
import { eq, and, gte, sql } from "drizzle-orm";

/**
 * GET /api/admin/voice-ordering/stats
 * Get voice ordering usage statistics and API costs
 */
async function getVoiceOrderingStats(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const allCalls = await db.query.voiceApiCalls.findMany({
      where: gte(voiceApiCalls.createdAt, thirtyDaysAgo),
    });

    const transcriptions = allCalls.filter((c: any) => c.callType === "transcribe").length;
    const intents = allCalls.filter((c: any) => c.callType === "extract_intent").length;
    const searches = allCalls.filter((c: any) => c.callType === "product_search").length;

    const transcriptionCost = transcriptions * 0.0043 * 1.5;
    const intentCost = intents * 0.80 / 1000000 * 250;
    const totalCost = transcriptionCost + intentCost;

    const avgConfidence = allCalls.length > 0
      ? allCalls.reduce((sum: number, c: any) => sum + (c.confidence || 0.85), 0) / allCalls.length
      : 0.85;

    res.status(200).json({
      totalTranscriptions: transcriptions,
      totalIntentExtractions: intents,
      totalProductSearches: searches,
      monthlyApiCost: Math.round(totalCost * 100) / 100,
      averageConfidence: avgConfidence,
      period: "30 days",
    });
  } catch (error) {
    console.error("[ADMIN-STATS] Error:", error);
    res.status(500).json({ error: "Failed to fetch statistics" });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// CUISINES CRUD
// ═════════════════════════════════════════════════════════════════════════════

async function getCuisines(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const allCuisines = await db.query.cuisines.findMany();
    res.status(200).json(allCuisines);
  } catch (error) {
    console.error("[GET-CUISINES] Error:", error);
    res.status(500).json({ error: "Failed to fetch cuisines" });
  }
}

async function createCuisine(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { name, description, displayOrder = 999 } = req.body;

    if (!name || typeof name !== "string") {
      res.status(400).json({ error: "Cuisine name is required" });
      return;
    }

    const newCuisine = await db.insert(cuisines).values({ name, description: description || "", displayOrder });
    res.status(201).json({ message: "Cuisine created", id: newCuisine.toString() });
  } catch (error) {
    console.error("[CREATE-CUISINE] Error:", error);
    res.status(500).json({ error: "Failed to create cuisine" });
  }
}

async function updateCuisine(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { name, description, displayOrder } = req.body;

    await db.update(cuisines).set({ name, description, displayOrder }).where(eq(cuisines.id, id));
    res.status(200).json({ message: "Cuisine updated" });
  } catch (error) {
    console.error("[UPDATE-CUISINE] Error:", error);
    res.status(500).json({ error: "Failed to update cuisine" });
  }
}

async function deleteCuisine(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    await db.delete(cuisines).where(eq(cuisines.id, id));
    res.status(200).json({ message: "Cuisine deleted" });
  } catch (error) {
    console.error("[DELETE-CUISINE] Error:", error);
    res.status(500).json({ error: "Failed to delete cuisine" });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// SPICE LEVELS CRUD
// ═════════════════════════════════════════════════════════════════════════════

async function getSpiceLevels(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const allSpiceLevels = await db.query.spiceLevels.findMany();
    res.status(200).json(allSpiceLevels);
  } catch (error) {
    console.error("[GET-SPICE-LEVELS] Error:", error);
    res.status(500).json({ error: "Failed to fetch spice levels" });
  }
}

async function createSpiceLevel(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { name, level, description, iconName } = req.body;

    if (!name || !level) {
      res.status(400).json({ error: "Name and level are required" });
      return;
    }

    await db.insert(spiceLevels).values({ name, level, description, iconName });
    res.status(201).json({ message: "Spice level created" });
  } catch (error) {
    console.error("[CREATE-SPICE] Error:", error);
    res.status(500).json({ error: "Failed to create spice level" });
  }
}

async function deleteSpiceLevel(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    await db.delete(spiceLevels).where(eq(spiceLevels.id, id));
    res.status(200).json({ message: "Spice level deleted" });
  } catch (error) {
    console.error("[DELETE-SPICE] Error:", error);
    res.status(500).json({ error: "Failed to delete spice level" });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// DIETARY CLASSIFICATIONS CRUD
// ═════════════════════════════════════════════════════════════════════════════

async function getDietaryClassifications(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const allDietary = await db.query.dietaryClassifications.findMany();
    res.status(200).json(allDietary);
  } catch (error) {
    console.error("[GET-DIETARY] Error:", error);
    res.status(500).json({ error: "Failed to fetch dietary" });
  }
}

async function createDietaryClassification(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { name, description, iconName } = req.body;

    if (!name) {
      res.status(400).json({ error: "Name is required" });
      return;
    }

    await db.insert(dietaryClassifications).values({ name, description, iconName });
    res.status(201).json({ message: "Dietary created" });
  } catch (error) {
    console.error("[CREATE-DIETARY] Error:", error);
    res.status(500).json({ error: "Failed to create dietary" });
  }
}

async function deleteDietaryClassification(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    await db.delete(dietaryClassifications).where(eq(dietaryClassifications.id, id));
    res.status(200).json({ message: "Dietary deleted" });
  } catch (error) {
    console.error("[DELETE-DIETARY] Error:", error);
    res.status(500).json({ error: "Failed to delete dietary" });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// PRODUCTS FOR VOICE
// ═════════════════════════════════════════════════════════════════════════════

async function getProductsForVoice(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const allProducts = await db.query.products.findMany({
      limit: 100,
    });
    res.status(200).json(allProducts);
  } catch (error) {
    console.error("[GET-PRODUCTS-VOICE] Error:", error);
    res.status(500).json({ error: "Failed to fetch products" });
  }
}

async function getProductVoiceAttributes(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { productId } = req.params;
    // Placeholder - would fetch relationships from junction tables
    res.status(200).json({
      cuisines: [],
      spiceLevel: "",
      dietary: [],
    });
  } catch (error) {
    console.error("[GET-PRODUCT-ATTRS] Error:", error);
    res.status(500).json({ error: "Failed to fetch product attributes" });
  }
}

async function saveProductVoiceAttributes(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { productId } = req.params;
    const { cuisines: cuisineIds, spiceLevel, dietary: dietaryIds } = req.body;

    // Placeholder - would save to junction tables
    res.status(200).json({ message: "Product attributes saved" });
  } catch (error) {
    console.error("[SAVE-PRODUCT-ATTRS] Error:", error);
    res.status(500).json({ error: "Failed to save product attributes" });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// SETTINGS
// ═════════════════════════════════════════════════════════════════════════════

async function getVoiceOrderingSettings(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    // Placeholder - would fetch from settings table
    res.status(200).json({
      dailyTranscriptionLimit: 100,
      dailyIntentExtractionLimit: 50,
      dailySearchLimit: 500,
      monthlyApiBudget: 1000,
    });
  } catch (error) {
    console.error("[GET-SETTINGS] Error:", error);
    res.status(500).json({ error: "Failed to fetch settings" });
  }
}

async function saveVoiceOrderingSettings(req: AuthenticatedAdminRequest, res: Response): Promise<void> {
  try {
    const { dailyTranscriptionLimit, dailyIntentExtractionLimit, dailySearchLimit, monthlyApiBudget } = req.body;

    // Placeholder - would save to settings table
    res.status(200).json({ message: "Settings saved" });
  } catch (error) {
    console.error("[SAVE-SETTINGS] Error:", error);
    res.status(500).json({ error: "Failed to save settings" });
  }
}

/**
 * Register admin voice ordering routes
 */
export function registerVoiceAdminRoutes(app: Express): void {
  // Stats
  app.get("/api/admin/voice-ordering/stats", requireAdmin, getVoiceOrderingStats);

  // Cuisines
  app.get("/api/admin/cuisines", requireAdmin, getCuisines);
  app.post("/api/admin/cuisines", requireAdmin, createCuisine);
  app.put("/api/admin/cuisines/:id", requireAdmin, updateCuisine);
  app.delete("/api/admin/cuisines/:id", requireAdmin, deleteCuisine);

  // Spice Levels
  app.get("/api/admin/spice-levels", requireAdmin, getSpiceLevels);
  app.post("/api/admin/spice-levels", requireAdmin, createSpiceLevel);
  app.delete("/api/admin/spice-levels/:id", requireAdmin, deleteSpiceLevel);

  // Dietary Classifications
  app.get("/api/admin/dietary-classifications", requireAdmin, getDietaryClassifications);
  app.post("/api/admin/dietary-classifications", requireAdmin, createDietaryClassification);
  app.delete("/api/admin/dietary-classifications/:id", requireAdmin, deleteDietaryClassification);

  // Products & Voice Attributes
  app.get("/api/admin/products-for-voice", requireAdmin, getProductsForVoice);
  app.get("/api/admin/products/:productId/voice-attributes", requireAdmin, getProductVoiceAttributes);
  app.post("/api/admin/products/:productId/voice-attributes", requireAdmin, saveProductVoiceAttributes);

  // Settings
  app.get("/api/admin/voice-ordering/settings", requireAdmin, getVoiceOrderingSettings);
  app.post("/api/admin/voice-ordering/settings", requireAdmin, saveVoiceOrderingSettings);

  console.log("✅ Voice ordering admin routes registered");
}
