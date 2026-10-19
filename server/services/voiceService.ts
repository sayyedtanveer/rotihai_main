let Deepgram: any = null;
let deepgram: any = null;
const deepgramApiKey = process.env.DEEPGRAM_API_KEY;

// Dynamically import Deepgram only if needed
async function initializeDeepgram() {
  if (!deepgramApiKey || deepgram) return;
  
  try {
    const module = await import("@deepgram/sdk");
    Deepgram = module.Deepgram;
    deepgram = new Deepgram({ apiKey: deepgramApiKey });
    console.log("[VOICE] Deepgram initialized successfully");
  } catch (err) {
    console.warn("[VOICE] Deepgram SDK not available - voice transcription disabled");
  }
}

/**
 * Transcribe audio using Deepgram speech-to-text API
 * Supports base64-encoded audio in multiple formats
 */
export async function transcribeAudio(
  audioData: Buffer | string,
  mimeType: string = "audio/webm"
): Promise<{
  success: boolean;
  transcript: string;
  confidence?: number;
  error?: string;
}> {
  // Initialize Deepgram if not already done
  await initializeDeepgram();

  if (!deepgramApiKey) {
    return {
      success: false,
      transcript: "",
      error: "Deepgram API key not configured",
    };
  }

  if (!deepgram) {
    return {
      success: false,
      transcript: "",
      error: "Deepgram SDK not available - install with: npm install @deepgram/sdk",
    };
  }

  try {
    console.log("[VOICE] Transcribing audio via Deepgram...");

    // Convert string to Buffer if needed
    const buffer = typeof audioData === "string" ? Buffer.from(audioData, "base64") : audioData;

    // Call Deepgram API with streaming transcription
    const response = await deepgram.transcription.preRecorded(
      {
        buffer,
        mimetype: mimeType,
      },
      {
        model: "nova-2",
        language: "hi", // Hindi - primary language for India
        smart_format: true,
        utterance_end_ms: 1000,
      }
    );

    // Extract transcript from response
    const results = response?.results?.channels?.[0]?.alternatives?.[0];
    const transcript = results?.transcript || "";
    const confidence = results?.confidence || 0;

    if (!transcript) {
      console.log("[VOICE] ⚠️ No transcript detected in audio");
      return {
        success: false,
        transcript: "",
        error: "No speech detected in audio",
      };
    }

    console.log(`[VOICE] ✅ Transcription successful: "${transcript}" (confidence: ${confidence})`);

    return {
      success: true,
      transcript: transcript.trim(),
      confidence,
    };
  } catch (error: any) {
    console.error("[VOICE] ❌ Transcription error:", error?.message || error);
    return {
      success: false,
      transcript: "",
      error: error?.message || "Transcription failed",
    };
  }
}

/**
 * Batch transcribe multiple audio files
 */
export async function transcribeAudioBatch(
  audioDataList: Array<{
    data: Buffer | string;
    mimeType?: string;
  }>
): Promise<Array<{ transcript: string; confidence?: number; error?: string }>> {
  return Promise.all(
    audioDataList.map((item) =>
      transcribeAudio(item.data, item.mimeType || "audio/webm").then((result) => ({
        transcript: result.transcript,
        confidence: result.confidence,
        error: result.error,
      }))
    )
  );
}

/**
 * Check if Deepgram is configured and ready
 */
export function isDeepgramConfigured(): boolean {
  return !!deepgramApiKey && !!deepgram;
}

export default {
  transcribeAudio,
  transcribeAudioBatch,
  isDeepgramConfigured,
};
