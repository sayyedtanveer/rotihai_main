/**
 * Voice Transcription Service - Deepgram Integration
 * Converts audio files to text with confidence scoring
 */

interface TranscriptionResult {
  text: string;
  language: string;
  confidence: number;
  duration: number; // seconds
  costTokens: number;
}

/**
 * Transcribe audio to text using Deepgram
 * Falls back to mock implementation if API key not configured
 */
export async function transcribeAudio(
  audioBuffer: Buffer,
  mimeType: string = "audio/mpeg"
): Promise<TranscriptionResult> {
  const apiKey = process.env.DEEPGRAM_API_KEY;

  if (!apiKey || apiKey.trim() === "") {
    console.warn("[TRANSCRIPTION] No Deepgram API key configured - using mock implementation");
    return getMockTranscription(audioBuffer);
  }

  try {
    // TODO: Phase 2 Implementation
    // import { Deepgram } from "@deepgram/sdk";
    // const deepgram = new Deepgram(apiKey);
    // const response = await deepgram.listen.prerecorded(
    //   { buffer: audioBuffer, mimetype: mimeType },
    //   { language: "en-IN", model: "nova-2" }
    // );
    // return {
    //   text: response.results?.channels[0]?.alternatives[0]?.transcript || "",
    //   language: "en",
    //   confidence: response.results?.channels[0]?.alternatives[0]?.confidence || 0,
    //   duration: response.metadata?.duration || 0,
    //   costTokens: Math.ceil((response.metadata?.duration || 0) / 60 * 100), // ~$0.0043/min
    // };

    console.warn("[TRANSCRIPTION] Deepgram implementation pending Phase 2 - using mock");
    return getMockTranscription(audioBuffer);
  } catch (error) {
    console.error("[TRANSCRIPTION] Error:", error);
    throw new Error("Transcription failed: " + (error instanceof Error ? error.message : "Unknown error"));
  }
}

/**
 * Mock transcription for development/testing
 */
function getMockTranscription(audioBuffer: Buffer): TranscriptionResult {
  // Simulate confidence based on buffer size (larger = more confident)
  const confidence = Math.min(0.95, 0.7 + (audioBuffer.length / (10 * 1024 * 1024)) * 0.25);
  const duration = Math.ceil(audioBuffer.length / 16000); // Rough estimate

  return {
    text: "[MOCK] I would like paneer butter masala with mild spice level for lunch today",
    language: "en",
    confidence,
    duration,
    costTokens: 0, // Mock has no cost
  };
}
