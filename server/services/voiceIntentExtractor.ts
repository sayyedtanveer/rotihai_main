let Anthropic: any = null;
let client: any = null;
const anthropicApiKey = process.env.ANTHROPIC_API_KEY;
import { storage } from "../storage";

// Dynamically import Anthropic only if needed
async function initializeAnthropicClient() {
  if (!anthropicApiKey || client) return;
  
  try {
    const module = await import("@anthropic-ai/sdk");
    Anthropic = module.Anthropic;
    client = new Anthropic({ apiKey: anthropicApiKey });
    console.log("[INTENT] Anthropic Claude client initialized successfully");
  } catch (err) {
    console.warn("[INTENT] Anthropic SDK not available - intent extraction disabled");
  }
}

export interface VoiceIntent {
  intent: "search" | "order" | "filter" | "info" | "unclear";
  query: string;
  cuisines?: string[];
  dietaryPreferences?: string[];
  spiceLevel?: string;
  priceRange?: { min: number; max: number };
  confidence: number;
  rawTranscript: string;
}

/**
 * Extract intent and entities from voice transcript using Claude LLM
 * Supports: search, order, filter, info queries
 */
export async function extractVoiceIntent(transcript: string): Promise<{
  success: boolean;
  intent: VoiceIntent | null;
  error?: string;
}> {
  // Initialize Anthropic if not already done
  await initializeAnthropicClient();

  if (!anthropicApiKey) {
    return {
      success: false,
      intent: null,
      error: "Anthropic API key not configured",
    };
  }

  if (!client) {
    return {
      success: false,
      intent: null,
      error: "Anthropic SDK not available - install with: npm install @anthropic-ai/sdk",
    };
  }

  try {
    console.log(`[INTENT] Extracting intent from: "${transcript}"`);

    // Get available cuisines from database for context
    const cuisinesData = await storage.getAllCuisines();
    const availableCuisines = cuisinesData.map((c) => c.name).join(", ");

    const prompt = `You are a voice order assistant for RotiHai, an Indian food delivery app. Analyze this voice command and extract the user's intent.

Available cuisines: ${availableCuisines || "North Indian, South Indian, Chinese, Continental"}

Voice transcript: "${transcript}"

Respond with ONLY valid JSON (no markdown, no code blocks). Example:
{
  "intent": "search",
  "query": "butter chicken",
  "cuisines": ["North Indian"],
  "dietaryPreferences": ["vegetarian"],
  "spiceLevel": "medium",
  "priceRange": { "min": 100, "max": 500 },
  "confidence": 0.95
}

Intent types:
- "search": User wants to find/search for food items
- "order": User wants to place an order (mentions quantity or "add to cart")
- "filter": User wants to filter by cuisine/diet/price
- "info": User asks about restaurant/items info
- "unclear": Could not determine intent

Return JSON with these fields:
- intent: required, one of the above
- query: the main search query (if search intent)
- cuisines: array of cuisine types mentioned
- dietaryPreferences: "vegetarian", "vegan", "non-vegetarian", etc
- spiceLevel: "mild", "medium", "hot", "very spicy" or null
- priceRange: { min, max } or null
- confidence: 0-1 confidence score

IMPORTANT: Return ONLY JSON, no other text.`;

    const response = await client.messages.create({
      model: "claude-3-5-haiku-20241022",
      max_tokens: 500,
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
    });

    // Extract text from response
    const responseText = response.content?.[0]?.type === "text" ? response.content[0].text : "";

    if (!responseText) {
      console.log("[INTENT] ⚠️ No response from Claude");
      return {
        success: false,
        intent: null,
        error: "No response from LLM",
      };
    }

    // Parse JSON response
    let parsedIntent: Omit<VoiceIntent, "rawTranscript">;
    try {
      parsedIntent = JSON.parse(responseText);
    } catch (parseError) {
      console.error("[INTENT] JSON parse error:", parseError);
      // Try to extract JSON from response if it contains extra text
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsedIntent = JSON.parse(jsonMatch[0]);
      } else {
        throw parseError;
      }
    }

    const intent: VoiceIntent = {
      ...parsedIntent,
      rawTranscript: transcript,
      confidence: parsedIntent.confidence || 0.7,
    };

    console.log(
      `[INTENT] ✅ Intent extracted: ${intent.intent} (confidence: ${intent.confidence})`
    );

    return {
      success: true,
      intent,
    };
  } catch (error: any) {
    console.error("[INTENT] ❌ Intent extraction error:", error?.message || error);
    return {
      success: false,
      intent: null,
      error: error?.message || "Intent extraction failed",
    };
  }
}

/**
 * Search products based on voice intent
 */
export async function searchProductsByVoiceIntent(intent: VoiceIntent): Promise<{
  success: boolean;
  products: any[];
  query: string;
  error?: string;
}> {
  try {
    console.log(
      `[VOICE-SEARCH] Searching for: "${intent.query}" with cuisines: ${intent.cuisines?.join(", ") || "any"}`
    );

    // Build query
    let query = intent.query || "";

    // Get products from storage (you'll need to add this method)
    // For now, returning empty - we'll integrate with actual product search
    const products = []; // TODO: Implement product search with filters

    return {
      success: true,
      products,
      query,
    };
  } catch (error: any) {
    console.error("[VOICE-SEARCH] ❌ Search error:", error?.message || error);
    return {
      success: false,
      products: [],
      query: intent.query,
      error: error?.message || "Search failed",
    };
  }
}

/**
 * Check if Anthropic is configured and ready
 */
export function isAnthropicConfigured(): boolean {
  return !!anthropicApiKey && !!client;
}

export default {
  extractVoiceIntent,
  searchProductsByVoiceIntent,
  isAnthropicConfigured,
};
