/**
 * Voice Ordering API Routes - Phase 1 Scaffolds
 * 
 * Endpoints:
 * - POST /api/ai/transcribe          → Audio file → Text (Deepgram)
 * - POST /api/ai/extract-intent      → Text → VoiceSearchIntent (Claude)
 * - POST /api/products/search-by-intent → Intent → Products array
 * - GET  /api/products/search-multilingual → Keyword → Products (fuzzy + aliases)
 * 
 * Rate Limiting:
 * - 100 transcriptions/user/day
 * - 50 intent extractions/user/day
 * - 500 product searches/user/day
 */

import type { Express, Request, Response, NextFunction } from "express";
import { db, users, voiceApiCalls } from "@shared/db";
import { insertVoiceApiCallSchema, type VoiceSearchIntent, type VoiceSearchResult } from "@shared/schema";
import { requireUser, type AuthenticatedUserRequest } from "../userAuth";
import { eq, and, gte } from "drizzle-orm";
import multer from "multer";
import { ZodError } from "zod";
import { transcribeAudio } from "../services/voice-transcription";
import { extractIntentFromText } from "../services/voice-intent-extraction";
import { searchProductsByIntent, searchProductsMultilingual } from "../services/voice-product-search";

// Initialize multer for audio file uploads (temp storage)
const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    if (!["audio/mpeg", "audio/wav", "audio/ogg", "audio/webm"].includes(file.mimetype)) {
      cb(new Error("Unsupported audio format. Use MP3, WAV, OGG, or WebM."));
    } else {
      cb(null, true);
    }
  },
});

/**
 * Rate limiting middleware - checks daily quota for a user
 * @param callType - 'transcribe' | 'extract_intent' | 'product_search'
 */
async function checkRateLimit(
  req: AuthenticatedUserRequest,
  callType: string,
  dailyLimit: number
): Promise<boolean> {
  const userId = req.user?.id;
  if (!userId) return false;

  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todaysCallCount = await db.query.voiceApiCalls.findMany({
      where: and(
        eq(voiceApiCalls.userId, userId),
        eq(voiceApiCalls.callType, callType),
        gte(voiceApiCalls.createdAt, today)
      ),
    });

    return (todaysCallCount?.length || 0) < dailyLimit;
  } catch (err) {
    console.error(`[RATE-LIMIT] Error checking rate limit for user ${userId}:`, err);
    return false;
  }
}

/**
 * Log API call for rate limiting & cost tracking
 */
async function logApiCall(
  userId: string,
  endpoint: string,
  callType: string,
  costTokens?: number,
  responseTimeMs?: number
): Promise<void> {
  try {
    await db.insert(voiceApiCalls).values({
      userId,
      endpoint,
      callType,
      costTokens,
      responseTimeMs,
    });
  } catch (err) {
    console.error(`[API-LOG] Failed to log API call for user ${userId}:`, err);
  }
}

/**
 * POST /api/ai/transcribe
 * Convert audio file to text using Deepgram
 * 
 * Request:
 *   - Form data with audio file
 *   - Optional: language (default: en)
 * 
 * Response:
 *   - { text: string; language: string; confidence: number }
 *   - Errors: 429 (rate limit), 400 (invalid audio), 500 (Deepgram error)
 */
export async function transcribeAudio(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    // Rate limit check: 100 transcriptions/user/day
    const withinLimit = await checkRateLimit(req, "transcribe", 100);
    if (!withinLimit) {
      res.status(429).json({
        error: "Rate limit exceeded",
        message: "You have reached your daily transcription limit (100/day)",
      });
      return;
    }

    // Validate audio file
    const audioFile = (req as any).file;
    if (!audioFile) {
      res.status(400).json({ error: "No audio file provided" });
      return;
    }

    const startTime = Date.now();

    // Call transcription service
    const result = await transcribeAudio(audioFile.buffer, audioFile.mimetype);

    res.status(200).json({
      text: result.text,
      language: result.language,
      confidence: result.confidence,
      duration: result.duration,
    });

    // Log the API call
    const responseTime = Date.now() - startTime;
    await logApiCall(userId, "/api/ai/transcribe", "transcribe", result.costTokens, responseTime);
  } catch (error) {
    console.error("[TRANSCRIBE] Error:", error);
    res.status(500).json({
      error: "Transcription failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

/**
 * POST /api/ai/extract-intent
 * Extract structured intent from transcribed text using Claude
 * 
 * Request:
 *   - { text: string; context?: { chefId?: string; cuisine?: string } }
 * 
 * Response:
 *   - VoiceSearchIntent: { cuisine?, spiceLevel?, dietaryRequirement?, ... }
 *   - Errors: 429 (rate limit), 400 (invalid text), 500 (Claude error)
 */
export async function extractIntent(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const { text, context } = req.body;
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      res.status(400).json({ error: "Invalid request: text is required" });
      return;
    }

    // Rate limit check: 50 intent extractions/user/day
    const withinLimit = await checkRateLimit(req, "extract_intent", 50);
    if (!withinLimit) {
      res.status(429).json({
        error: "Rate limit exceeded",
        message: "You have reached your daily intent extraction limit (50/day)",
      });
      return;
    }

    const startTime = Date.now();

    // Call intent extraction service
    const intent = await extractIntentFromText(text);

    res.status(200).json({
      intent,
    });

    // Log the API call
    const responseTime = Date.now() - startTime;
    await logApiCall(userId, "/api/ai/extract-intent", "extract_intent", 0, responseTime);
  } catch (error) {
    console.error("[EXTRACT-INTENT] Error:", error);
    res.status(500).json({
      error: "Intent extraction failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

/**
 * POST /api/products/search-by-intent
 * Search products using extracted voice intent
 * 
 * Request:
 *   - VoiceSearchIntent object
 * 
 * Response:
 *   - VoiceSearchResult: { status, intent, products[], totalCount, executionTimeMs }
 *   - Products filtered by: cuisine, spiceLevel, dietary, price, availability
 */
export async function searchByIntent(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const intent: VoiceSearchIntent = req.body;
    if (!intent || typeof intent !== "object") {
      res.status(400).json({ error: "Invalid request: intent object is required" });
      return;
    }

    // Rate limit check: 500 product searches/user/day
    const withinLimit = await checkRateLimit(req, "product_search", 500);
    if (!withinLimit) {
      res.status(429).json({
        error: "Rate limit exceeded",
        message: "You have reached your daily product search limit (500/day)",
      });
      return;
    }

    // Call product search service
    const result = await searchProductsByIntent(intent, 20);

    res.status(200).json(result);

    // Log the API call
    await logApiCall(userId, "/api/products/search-by-intent", "product_search", 0, result.executionTimeMs);
  } catch (error) {
    console.error("[SEARCH-BY-INTENT] Error:", error);
    res.status(500).json({
      error: "Product search failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

/**
 * GET /api/products/search-multilingual
 * Fuzzy search products by keyword using aliases and pg_trgm
 * 
 * Query params:
 *   - q: search keyword (required)
 *   - chefId?: filter by chef
 *   - language?: 'en' | 'hi' | 'mr' (default: en)
 *   - limit?: results per page (default: 20, max: 50)
 * 
 * Response:
 *   - { products[], totalCount, executionTimeMs }
 */
export async function searchMultilingual(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const { q, chefId, language = "en", limit = 20 } = req.query;
    if (!q || typeof q !== "string" || q.trim().length === 0) {
      res.status(400).json({ error: "Invalid request: q (query) is required" });
      return;
    }

    const parsedLimit = Math.min(parseInt(String(limit)) || 20, 50);

    // TODO: Phase 2 Implementation
    // 1. Query product_aliases with pg_trgm fuzzy match: alias_name % q
    // 2. Join with products table
    // 3. Optional: filter by chefId
    // 4. Optional: filter by language
    // 5. Sort by similarity score (word_similarity)
    // 6. Limit and return

    const startTime = Date.now();

    const result = await searchProductsMultilingual(
      q,
      chefId as string | undefined,
      language as string,
      parsedLimit
    );

    res.status(200).json(result);

    // Log the API call
    await logApiCall(userId, "/api/products/search-multilingual", "product_search", 0, result.executionTimeMs);
  } catch (error) {
    console.error("[SEARCH-MULTILINGUAL] Error:", error);
    res.status(500).json({
      error: "Multilingual search failed",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

/**
 * Register voice ordering routes
 */
export function registerVoiceOrderingRoutes(app: Express): void {
  // Protect all routes with authentication
  app.post("/api/ai/transcribe", uploadAudio.single("audio"), requireUser, transcribeAudio);
  app.post("/api/ai/extract-intent", requireUser, extractIntent);
  app.post("/api/products/search-by-intent", requireUser, searchByIntent);
  app.get("/api/products/search-multilingual", requireUser, searchMultilingual);

  console.log("✅ Voice ordering routes registered (Phase 0 scaffolds)");
}
