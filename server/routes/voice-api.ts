import { Router, Request, Response } from "express";
import { transcribeAudio, isDeepgramConfigured } from "../services/voiceService";
import {
  extractVoiceIntent,
  searchProductsByVoiceIntent,
  isAnthropicConfigured,
} from "../services/voiceIntentExtractor";
import { storage } from "../storage";

const router = Router();

/**
 * POST /api/voice/transcribe
 * Transcribe audio from client to text
 * Request body: { audio: base64-encoded audio, mimeType: "audio/webm" }
 */
router.post("/transcribe", async (req: Request, res: Response) => {
  try {
    const { audio, mimeType } = req.body;

    if (!audio) {
      res.status(400).json({ error: "Audio data is required" });
      return;
    }

    if (!isDeepgramConfigured()) {
      res.status(503).json({
        error: "Deepgram not configured",
        message: "Voice transcription service is not available",
      });
      return;
    }

    console.log("[API] POST /api/voice/transcribe - Processing audio...");

    // Transcribe audio
    const transcriptionResult = await transcribeAudio(audio, mimeType || "audio/webm");

    if (!transcriptionResult.success) {
      res.status(400).json({
        error: "Transcription failed",
        message: transcriptionResult.error,
      });
      return;
    }

    console.log(`[API] ✅ Transcription complete: "${transcriptionResult.transcript}"`);

    res.json({
      success: true,
      transcript: transcriptionResult.transcript,
      confidence: transcriptionResult.confidence,
    });
  } catch (error: any) {
    console.error("[API] Transcription error:", error);
    res.status(500).json({
      error: "Transcription error",
      message: error?.message || "Unknown error",
    });
  }
});

/**
 * POST /api/voice/search
 * Process voice query: transcribe → extract intent → search products
 * Request body: { audio: base64, mimeType: "audio/webm" }
 */
router.post("/search", async (req: Request, res: Response) => {
  try {
    const { audio, mimeType } = req.body;

    if (!audio) {
      res.status(400).json({ error: "Audio data is required" });
      return;
    }

    if (!isDeepgramConfigured() || !isAnthropicConfigured()) {
      res.status(503).json({
        error: "Voice assistant not configured",
        message: "Required AI services (Deepgram/Anthropic) are not available",
      });
      return;
    }

    console.log("[API] POST /api/voice/search - Processing voice query...");

    // Step 1: Transcribe audio
    const transcriptionResult = await transcribeAudio(audio, mimeType || "audio/webm");

    if (!transcriptionResult.success) {
      res.status(400).json({
        error: "Transcription failed",
        message: transcriptionResult.error,
      });
      return;
    }

    const transcript = transcriptionResult.transcript;
    console.log(`[API] ✅ Transcription: "${transcript}"`);

    // Step 2: Extract intent using Claude
    const intentResult = await extractVoiceIntent(transcript);

    if (!intentResult.success) {
      res.status(400).json({
        error: "Intent extraction failed",
        message: intentResult.error,
      });
      return;
    }

    const intent = intentResult.intent!;
    console.log(`[API] ✅ Intent: ${intent.intent}, Query: "${intent.query}"`);

    // Step 3: Search products based on intent
    const searchResult = await searchProductsByVoiceIntent(intent);

    res.json({
      success: true,
      transcript,
      transcriptConfidence: transcriptionResult.confidence,
      intent: {
        type: intent.intent,
        query: intent.query,
        cuisines: intent.cuisines,
        dietaryPreferences: intent.dietaryPreferences,
        spiceLevel: intent.spiceLevel,
        priceRange: intent.priceRange,
        confidence: intent.confidence,
      },
      products: searchResult.products,
      message: `Found ${searchResult.products.length} products matching your query`,
    });
  } catch (error: any) {
    console.error("[API] Voice search error:", error);
    res.status(500).json({
      error: "Voice search error",
      message: error?.message || "Unknown error",
    });
  }
});

/**
 * POST /api/voice/intent
 * Extract intent from text (without transcription)
 * Useful for testing or when user types instead of speaks
 * Request body: { text: "butter chicken" }
 */
router.post("/intent", async (req: Request, res: Response) => {
  try {
    const { text } = req.body;

    if (!text) {
      res.status(400).json({ error: "Text input is required" });
      return;
    }

    if (!isAnthropicConfigured()) {
      res.status(503).json({
        error: "Intent extraction not available",
        message: "Anthropic API is not configured",
      });
      return;
    }

    console.log(`[API] POST /api/voice/intent - Processing: "${text}"`);

    const intentResult = await extractVoiceIntent(text);

    if (!intentResult.success) {
      res.status(400).json({
        error: "Intent extraction failed",
        message: intentResult.error,
      });
      return;
    }

    const intent = intentResult.intent!;

    res.json({
      success: true,
      intent: {
        type: intent.intent,
        query: intent.query,
        cuisines: intent.cuisines,
        dietaryPreferences: intent.dietaryPreferences,
        spiceLevel: intent.spiceLevel,
        priceRange: intent.priceRange,
        confidence: intent.confidence,
      },
    });
  } catch (error: any) {
    console.error("[API] Intent extraction error:", error);
    res.status(500).json({
      error: "Intent extraction error",
      message: error?.message || "Unknown error",
    });
  }
});

/**
 * GET /api/voice/status
 * Check voice assistant configuration status
 */
router.get("/status", async (req: Request, res: Response) => {
  try {
    const deepgramConfigured = isDeepgramConfigured();
    const anthropicConfigured = isAnthropicConfigured();

    res.json({
      voiceAssistantReady: deepgramConfigured && anthropicConfigured,
      services: {
        deepgram: {
          configured: deepgramConfigured,
          status: deepgramConfigured ? "ready" : "not_configured",
        },
        anthropic: {
          configured: anthropicConfigured,
          status: anthropicConfigured ? "ready" : "not_configured",
        },
      },
      message: deepgramConfigured && anthropicConfigured
        ? "Voice assistant is fully configured and ready"
        : "One or more AI services are not configured",
    });
  } catch (error: any) {
    console.error("[API] Status check error:", error);
    res.status(500).json({
      error: "Status check error",
      message: error?.message || "Unknown error",
    });
  }
});

/**
 * POST /api/voice/product-search
 * Search products with multiple filters
 * Request body: { query, cuisines, spiceLevel, dietaryPreferences, maxPrice }
 */
router.post("/product-search", async (req: Request, res: Response) => {
  try {
    const { query, cuisines, spiceLevel, dietaryPreferences, maxPrice } = req.body;

    if (!query) {
      res.status(400).json({ error: "Query is required" });
      return;
    }

    console.log(`[API] POST /api/voice/product-search - Query: "${query}"`);

    // TODO: Implement product search with filters
    // For now, returning empty results
    const products = [];

    res.json({
      success: true,
      query,
      filters: {
        cuisines,
        spiceLevel,
        dietaryPreferences,
        maxPrice,
      },
      products,
      count: products.length,
    });
  } catch (error: any) {
    console.error("[API] Product search error:", error);
    res.status(500).json({
      error: "Product search error",
      message: error?.message || "Unknown error",
    });
  }
});

export default router;
