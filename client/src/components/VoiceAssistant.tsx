import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Mic, MicOff, Volume2, Copy, AlertCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export interface VoiceAssistantProps {
  open: boolean;
  onClose: () => void;
  onSearchResults?: (results: any) => void;
}

interface TranscriptionResult {
  transcript: string;
  confidence: number;
}

interface SearchResult {
  intent: {
    type: string;
    query: string;
    cuisines?: string[];
    dietaryPreferences?: string[];
    spiceLevel?: string;
    confidence: number;
  };
  products: any[];
  message: string;
}

export default function VoiceAssistant({ open, onClose, onSearchResults }: VoiceAssistantProps) {
  const { toast } = useToast();

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [transcript, setTranscript] = useState<string>("");
  const [transcriptConfidence, setTranscriptConfidence] = useState<number>(0);
  const [searchResults, setSearchResults] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string>("");

  // Refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  /**
   * Start recording audio from microphone
   */
  const startRecording = async () => {
    try {
      setError("");
      setTranscript("");
      setSearchResults(null);

      // Request microphone access
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Create MediaRecorder
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: "audio/webm",
      });

      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstart = () => {
        console.log("[VOICE] Recording started");
      };

      mediaRecorder.onstop = async () => {
        console.log("[VOICE] Recording stopped, processing...");
        await processAudio();
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setIsRecording(true);

      toast({
        title: "Recording started",
        description: "Speak your query now...",
      });
    } catch (err: any) {
      const errorMsg = err?.name === "NotAllowedError"
        ? "Microphone access denied. Please enable microphone permissions."
        : err?.message || "Failed to start recording";
      setError(errorMsg);
      console.error("[VOICE] Recording error:", err);
      toast({
        title: "Error",
        description: errorMsg,
        variant: "destructive",
      });
    }
  };

  /**
   * Stop recording
   */
  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);

      // Stop all audio tracks
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      toast({
        title: "Recording stopped",
        description: "Processing your voice query...",
      });
    }
  };

  /**
   * Process recorded audio: convert to base64 and send to backend
   */
  const processAudio = async () => {
    try {
      setIsProcessing(true);

      // Combine audio chunks into a single Blob
      const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });

      if (audioBlob.size === 0) {
        setError("No audio recorded. Please try again.");
        setIsProcessing(false);
        return;
      }

      console.log(`[VOICE] Audio blob size: ${audioBlob.size} bytes`);

      // Convert blob to base64
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64Audio = (reader.result as string).split(",")[1]; // Remove data:audio/webm;base64, prefix

        try {
          // Send to backend for processing
          console.log("[VOICE] Sending audio to backend for transcription and intent extraction...");

          const response = await fetch("/api/voice/search", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              audio: base64Audio,
              mimeType: "audio/webm",
            }),
          });

          if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.message || `Server error: ${response.status}`);
          }

          const data = await response.json();

          console.log("[VOICE] ✅ Response received:", data);

          // Update UI with results
          setTranscript(data.transcript || "");
          setTranscriptConfidence(data.transcriptConfidence || 0);
          setSearchResults(data);

          if (onSearchResults) {
            onSearchResults(data);
          }

          toast({
            title: "Success",
            description: `Found: ${data.message}`,
          });
        } catch (err: any) {
          const errorMsg = err?.message || "Failed to process audio";
          setError(errorMsg);
          console.error("[VOICE] Processing error:", err);
          toast({
            title: "Error",
            description: errorMsg,
            variant: "destructive",
          });
        } finally {
          setIsProcessing(false);
          audioChunksRef.current = [];
        }
      };

      reader.readAsDataURL(audioBlob);
    } catch (err: any) {
      const errorMsg = err?.message || "Failed to process audio";
      setError(errorMsg);
      setIsProcessing(false);
      console.error("[VOICE] Error:", err);
    }
  };

  /**
   * Copy transcript to clipboard
   */
  const copyTranscript = () => {
    navigator.clipboard.writeText(transcript);
    toast({
      title: "Copied",
      description: "Transcript copied to clipboard",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Volume2 className="h-5 w-5" />
            Voice Assistant
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Recording Controls */}
          <div className="space-y-4">
            <h3 className="font-semibold">Step 1: Record Your Query</h3>

            <div className="flex gap-4 justify-center">
              <Button
                onClick={startRecording}
                disabled={isRecording || isProcessing}
                size="lg"
                className="gap-2"
              >
                <Mic className="h-5 w-5" />
                {isRecording ? "Recording..." : "Start Recording"}
              </Button>

              <Button
                onClick={stopRecording}
                disabled={!isRecording}
                variant="destructive"
                size="lg"
                className="gap-2"
              >
                <MicOff className="h-5 w-5" />
                Stop Recording
              </Button>
            </div>

            {isRecording && (
              <div className="text-center">
                <div className="inline-flex items-center gap-2 px-4 py-2 bg-red-50 border border-red-200 rounded-lg">
                  <div className="h-2 w-2 bg-red-500 rounded-full animate-pulse" />
                  <span className="text-sm text-red-700">Recording in progress...</span>
                </div>
              </div>
            )}
          </div>

          {/* Processing */}
          {isProcessing && (
            <div className="flex items-center justify-center gap-2 p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              <span className="text-sm text-blue-700">Processing your audio...</span>
            </div>
          )}

          {/* Error Display */}
          {error && (
            <div className="flex items-start gap-2 p-4 bg-red-50 border border-red-200 rounded-lg">
              <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-medium text-red-900">Error</p>
                <p className="text-sm text-red-700">{error}</p>
              </div>
            </div>
          )}

          {/* Transcript Results */}
          {transcript && (
            <div className="space-y-3">
              <h3 className="font-semibold">Step 2: Transcription</h3>

              <div className="space-y-2">
                <div className="p-4 bg-gray-50 border border-gray-200 rounded-lg">
                  <p className="text-gray-900">{transcript}</p>
                </div>

                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-600">
                    Confidence: {(transcriptConfidence * 100).toFixed(1)}%
                  </span>
                  <Button
                    onClick={copyTranscript}
                    variant="outline"
                    size="sm"
                    className="gap-2"
                  >
                    <Copy className="h-4 w-4" />
                    Copy
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Search Results */}
          {searchResults && (
            <div className="space-y-3">
              <h3 className="font-semibold">Step 3: Search Results</h3>

              {/* Intent Information */}
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg space-y-2">
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-gray-600">Intent:</span>
                    <p className="font-medium text-gray-900 capitalize">
                      {searchResults.intent.type}
                    </p>
                  </div>
                  <div>
                    <span className="text-gray-600">Confidence:</span>
                    <p className="font-medium text-gray-900">
                      {(searchResults.intent.confidence * 100).toFixed(1)}%
                    </p>
                  </div>
                </div>

                {searchResults.intent.cuisines && searchResults.intent.cuisines.length > 0 && (
                  <div>
                    <span className="text-gray-600">Cuisines:</span>
                    <p className="font-medium text-gray-900">
                      {searchResults.intent.cuisines.join(", ")}
                    </p>
                  </div>
                )}

                {searchResults.intent.dietaryPreferences &&
                  searchResults.intent.dietaryPreferences.length > 0 && (
                    <div>
                      <span className="text-gray-600">Dietary:</span>
                      <p className="font-medium text-gray-900">
                        {searchResults.intent.dietaryPreferences.join(", ")}
                      </p>
                    </div>
                  )}

                {searchResults.intent.spiceLevel && (
                  <div>
                    <span className="text-gray-600">Spice Level:</span>
                    <p className="font-medium text-gray-900 capitalize">
                      {searchResults.intent.spiceLevel}
                    </p>
                  </div>
                )}
              </div>

              {/* Products Found */}
              <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
                <p className="text-sm text-gray-600 mb-2">{searchResults.message}</p>
                {searchResults.products.length > 0 ? (
                  <div className="space-y-2">
                    {searchResults.products.slice(0, 5).map((product: any, idx: number) => (
                      <div key={idx} className="text-sm text-gray-900">
                        • {product.name}
                      </div>
                    ))}
                    {searchResults.products.length > 5 && (
                      <p className="text-sm text-gray-600">
                        +{searchResults.products.length - 5} more items
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-gray-600">No products found matching your query.</p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    // Reset for new recording
                    setTranscript("");
                    setSearchResults(null);
                    setError("");
                  }}
                  variant="outline"
                  className="flex-1"
                >
                  New Search
                </Button>

                <Button onClick={onClose} className="flex-1">
                  Done
                </Button>
              </div>
            </div>
          )}

          {/* Help Text */}
          {!transcript && (
            <div className="p-4 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-600">
              <p className="font-medium mb-2">Tips:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>Speak clearly and naturally</li>
                <li>Say what you're looking for (e.g., "butter chicken")</li>
                <li>Mention preferences (e.g., "vegetarian", "less spicy")</li>
                <li>We support Hindi and English</li>
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
