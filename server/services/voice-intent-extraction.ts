/**
 * Intent Extraction Service - Anthropic Claude Integration
 * Extracts structured intent from natural language voice input
 */

import { VoiceSearchIntent } from "@shared/schema";

/**
 * Extract structured intent from transcribed text using Claude
 * Falls back to mock implementation if API key not configured
 */
export async function extractIntentFromText(text: string): Promise<VoiceSearchIntent> {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey || apiKey.trim() === "") {
    console.warn("[INTENT-EXTRACTION] No Anthropic API key configured - using mock implementation");
    return getMockIntent(text);
  }

  try {
    // TODO: Phase 2 Implementation
    // import Anthropic from "@anthropic-ai/sdk";
    // const client = new Anthropic({ apiKey });
    // 
    // const systemPrompt = `You are an AI that extracts structured intent from food ordering voice input.
    // Extract and return a JSON object with these fields:
    // - cuisine: string | null (Indian, Chinese, Continental, etc.)
    // - spiceLevel: string | null (Mild, Medium, Hot, Extra Hot)
    // - dietaryRequirement: string | null (Vegetarian, Vegan, Gluten-Free, etc.)
    // - ingredients: string[] (list of ingredients mentioned)
    // - mealType: string | null (Breakfast, Lunch, Dinner, Snack)
    // - priceRange: { min?: number, max?: number } | null
    // - quantity: number (default 1)
    // - keywords: string[] (raw keywords)
    // - confidence: number (0-1)
    // `;
    //
    // const response = await client.messages.create({
    //   model: "claude-3-5-haiku-20241022",
    //   max_tokens: 500,
    //   system: systemPrompt,
    //   messages: [
    //     {
    //       role: "user",
    //       content: `Extract intent from this voice order: "${text}"`,
    //     },
    //   ],
    // });
    //
    // const content = response.content[0]?.type === "text" ? response.content[0].text : "";
    // const intent = JSON.parse(content);
    // return { ...intent, rawText: text };

    console.warn("[INTENT-EXTRACTION] Claude implementation pending Phase 2 - using mock");
    return getMockIntent(text);
  } catch (error) {
    console.error("[INTENT-EXTRACTION] Error:", error);
    throw new Error("Intent extraction failed: " + (error instanceof Error ? error.message : "Unknown error"));
  }
}

/**
 * Mock intent extraction for development/testing
 */
function getMockIntent(text: string): VoiceSearchIntent {
  // Simple keyword matching for demo
  const textLower = text.toLowerCase();

  return {
    cuisine: textLower.includes("indian") ? "Indian" : textLower.includes("chinese") ? "Chinese" : undefined,
    spiceLevel: textLower.includes("mild") ? "Mild" : textLower.includes("hot") ? "Hot" : "Medium",
    dietaryRequirement: textLower.includes("vegetarian") ? "Vegetarian" : textLower.includes("vegan") ? "Vegan" : undefined,
    ingredients: ["paneer", "butter"],
    mealType: textLower.includes("lunch") ? "Lunch" : textLower.includes("dinner") ? "Dinner" : "Lunch",
    priceRange: undefined,
    quantity: 1,
    keywords: text.split(" ").filter((w) => w.length > 2),
    confidence: 0.85,
    rawText: text,
  };
}
