/**
 * Product Voice Attributes Routes
 * Endpoints for managing product-attribute relationships (cuisines, spice levels, etc.)
 */

import type { Express, Response } from "express";
import {
  db,
  products,
  productCuisines,
  productDietaryClassifications,
  productSpiceLevels,
  productIngredients,
  productAliases,
} from "@shared/db";
import { requireAdmin, type AuthenticatedAdminRequest } from "../adminAuth";
import { eq, and } from "drizzle-orm";

interface VoiceAttributes {
  cuisines: string[];
  spiceLevels: string[];
  dietaryClassifications: string[];
  ingredients: string[];
  preparationMethods: string[];
  mealContexts: string[];
  aliases: { name: string; language: string }[];
}

/**
 * GET /api/admin/products/:productId/voice-attributes
 * Get all voice ordering attributes for a product
 */
async function getProductVoiceAttributes(
  req: AuthenticatedAdminRequest,
  res: Response
): Promise<void> {
  try {
    const { productId } = req.params;

    // Fetch all attribute relationships for this product
    const cuisineRecords = await db.query.productCuisines.findMany({
      where: eq(productCuisines.productId, productId),
      with: { cuisine: true },
    });

    const spiceRecords = await db.query.productSpiceLevels.findMany({
      where: eq(productSpiceLevels.productId, productId),
      with: { spiceLevel: true },
    });

    const dietaryRecords = await db.query.productDietaryClassifications.findMany({
      where: eq(productDietaryClassifications.productId, productId),
      with: { dietaryClassification: true },
    });

    const ingredientRecords = await db.query.productIngredients.findMany({
      where: eq(productIngredients.productId, productId),
      with: { ingredient: true },
    });

    const aliasRecords = await db.query.productAliases.findMany({
      where: eq(productAliases.productId, productId),
    });

    res.status(200).json({
      cuisines: cuisineRecords.map((r: any) => r.cuisine?.name || ""),
      spiceLevels: spiceRecords.map((r: any) => r.spiceLevel?.name || ""),
      dietaryClassifications: dietaryRecords.map((r: any) => r.dietaryClassification?.name || ""),
      ingredients: ingredientRecords.map((r: any) => r.ingredient?.name || ""),
      preparationMethods: [],
      mealContexts: [],
      aliases: aliasRecords.map((r: any) => ({
        name: r.aliasName,
        language: r.language,
      })),
    });
  } catch (error) {
    console.error("[GET-VOICE-ATTRIBUTES] Error:", error);
    res.status(500).json({ error: "Failed to fetch voice attributes" });
  }
}

/**
 * POST /api/admin/products/:productId/voice-attributes
 * Save voice ordering attributes for a product
 */
async function saveProductVoiceAttributes(
  req: AuthenticatedAdminRequest,
  res: Response
): Promise<void> {
  try {
    const { productId } = req.params;
    const attributes: VoiceAttributes = req.body;

    // Verify product exists
    const product = await db.query.products.findFirst({
      where: eq(products.id, productId),
    });

    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }

    // Clear existing relationships
    await db.delete(productCuisines).where(eq(productCuisines.productId, productId));
    await db.delete(productSpiceLevels).where(eq(productSpiceLevels.productId, productId));
    await db.delete(productDietaryClassifications).where(eq(productDietaryClassifications.productId, productId));
    await db.delete(productIngredients).where(eq(productIngredients.productId, productId));
    await db.delete(productAliases).where(eq(productAliases.productId, productId));

    // Insert new cuisine relationships
    if (attributes.cuisines.length > 0) {
      for (const cuisineName of attributes.cuisines) {
        const cuisine = await db.query.cuisines.findFirst({
          where: (c: any) => c.name === cuisineName,
        });
        if (cuisine) {
          await db.insert(productCuisines).values({
            productId,
            cuisineId: (cuisine as any).id,
          });
        }
      }
    }

    // Insert spice level relationship (single)
    if (attributes.spiceLevels.length > 0) {
      const spiceLevel = await db.query.spiceLevels.findFirst({
        where: (s: any) => s.name === attributes.spiceLevels[0],
      });
      if (spiceLevel) {
        await db.insert(productSpiceLevels).values({
          productId,
          spiceLevelId: (spiceLevel as any).id,
        });
      }
    }

    // Insert dietary classification relationships
    if (attributes.dietaryClassifications.length > 0) {
      for (const dietaryName of attributes.dietaryClassifications) {
        const dietary = await db.query.dietaryClassifications.findFirst({
          where: (d: any) => d.name === dietaryName,
        });
        if (dietary) {
          await db.insert(productDietaryClassifications).values({
            productId,
            dietaryClassificationId: (dietary as any).id,
          });
        }
      }
    }

    // Insert ingredient relationships
    if (attributes.ingredients.length > 0) {
      for (const ingredientName of attributes.ingredients) {
        const ingredient = await db.query.ingredients.findFirst({
          where: (i: any) => i.name === ingredientName,
        });
        if (ingredient) {
          await db.insert(productIngredients).values({
            productId,
            ingredientId: (ingredient as any).id,
          });
        }
      }
    }

    // Insert product aliases
    if (attributes.aliases.length > 0) {
      for (const alias of attributes.aliases) {
        await db.insert(productAliases).values({
          productId,
          aliasName: alias.name,
          language: alias.language,
          aliasType: "synonym",
        });
      }
    }

    res.status(200).json({
      message: "Voice attributes saved successfully",
      productId,
      attributesCount: {
        cuisines: attributes.cuisines.length,
        spiceLevel: attributes.spiceLevels.length > 0 ? 1 : 0,
        dietary: attributes.dietaryClassifications.length,
        ingredients: attributes.ingredients.length,
        aliases: attributes.aliases.length,
      },
    });
  } catch (error) {
    console.error("[SAVE-VOICE-ATTRIBUTES] Error:", error);
    res.status(500).json({
      error: "Failed to save voice attributes",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

/**
 * GET /api/admin/products
 * Get all products for batch attribute assignment
 */
async function getAdminProducts(
  req: AuthenticatedAdminRequest,
  res: Response
): Promise<void> {
  try {
    const { limit = 50, offset = 0 } = req.query;

    const allProducts = await db.query.products.findMany({
      limit: Math.min(parseInt(String(limit)) || 50, 200),
      offset: parseInt(String(offset)) || 0,
    });

    res.status(200).json(allProducts);
  } catch (error) {
    console.error("[GET-ADMIN-PRODUCTS] Error:", error);
    res.status(500).json({ error: "Failed to fetch products" });
  }
}

/**
 * POST /api/admin/products/batch-assign-attributes
 * Bulk assign attributes to multiple products
 */
async function batchAssignAttributes(
  req: AuthenticatedAdminRequest,
  res: Response
): Promise<void> {
  try {
    const { productIds, cuisineIds, spiceLevelId, dietaryIds } = req.body;

    if (!productIds || productIds.length === 0) {
      res.status(400).json({ error: "No products selected" });
      return;
    }

    let successCount = 0;
    const errors: string[] = [];

    for (const productId of productIds) {
      try {
        // Add cuisines
        if (cuisineIds && cuisineIds.length > 0) {
          for (const cuisineId of cuisineIds) {
            await db.insert(productCuisines).values({
              productId,
              cuisineId,
            });
          }
        }

        // Add spice level
        if (spiceLevelId) {
          await db.insert(productSpiceLevels).values({
            productId,
            spiceLevelId,
          });
        }

        // Add dietary classifications
        if (dietaryIds && dietaryIds.length > 0) {
          for (const dietaryId of dietaryIds) {
            await db.insert(productDietaryClassifications).values({
              productId,
              dietaryClassificationId: dietaryId,
            });
          }
        }

        successCount++;
      } catch (error) {
        errors.push(`Product ${productId}: ${error instanceof Error ? error.message : "Unknown error"}`);
      }
    }

    res.status(200).json({
      message: `Batch assignment completed: ${successCount}/${productIds.length} succeeded`,
      successCount,
      failedCount: productIds.length - successCount,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    console.error("[BATCH-ASSIGN] Error:", error);
    res.status(500).json({ error: "Batch assignment failed" });
  }
}

/**
 * Register product voice attribute routes
 */
export function registerProductVoiceAttributeRoutes(app: Express): void {
  app.get("/api/admin/products", requireAdmin, getAdminProducts);
  app.get("/api/admin/products/:productId/voice-attributes", requireAdmin, getProductVoiceAttributes);
  app.post("/api/admin/products/:productId/voice-attributes", requireAdmin, saveProductVoiceAttributes);
  app.post("/api/admin/products/batch-assign-attributes", requireAdmin, batchAssignAttributes);

  console.log("✅ Product voice attribute routes registered");
}
