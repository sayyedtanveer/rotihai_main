/**
 * Voice Search Button - "What's Your Craving?"
 * Appears on home page to initiate voice ordering
 */

import { useState } from "react";
import { Mic, X, Volume2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";

interface VoiceSearchButtonProps {
  onSearchIntent?: (intent: string) => void;
}

export function VoiceSearchButton({ onSearchIntent }: VoiceSearchButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");
  const [recognitionSupported, setRecognitionSupported] = useState(
    !!window.webkitSpeechRecognition || !!window.SpeechRecognition
  );

  const startListening = () => {
    if (!recognitionSupported) {
      setError("Voice recognition not supported in your browser");
      return;
    }

    const SpeechRecognition = window.webkitSpeechRecognition || window.SpeechRecognition;
    const recognition = new SpeechRecognition();

    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.language = "en-IN"; // Indian English for food orders

    recognition.onstart = () => {
      setIsListening(true);
      setError("");
      setTranscript("");
    };

    recognition.onresult = (event) => {
      let interimTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          setTranscript((prev) => prev + transcript + " ");
        } else {
          interimTranscript += transcript;
        }
      }
    };

    recognition.onerror = (event) => {
      setError(`Error: ${event.error}`);
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  };

  const stopListening = () => {
    setIsListening(false);
    if (transcript.trim()) {
      onSearchIntent?.(transcript.trim());
      setIsOpen(false);
    }
  };

  const handleClear = () => {
    setTranscript("");
    setError("");
  };

  return (
    <>
      {/* Voice Button - "What's Your Craving?" */}
      <Button
        onClick={() => setIsOpen(true)}
        className="group relative bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-semibold px-6 py-3 rounded-full shadow-lg hover:shadow-xl transition-all duration-300"
      >
        <Mic className="h-5 w-5 mr-2 group-hover:scale-110 transition-transform" />
        <span className="hidden sm:inline">What's Your Craving?</span>
        <span className="sm:hidden">Order by Voice</span>
      </Button>

      {/* Voice Search Dialog */}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mic className="h-5 w-5 text-orange-500" />
              What's Your Craving?
            </DialogTitle>
            <DialogDescription>
              Tell us what food you want. We'll find it for you!
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Status Card */}
            {isListening && (
              <Card className="p-4 bg-blue-50 border-blue-200">
                <div className="flex items-center gap-2 text-blue-900">
                  <Volume2 className="h-5 w-5 animate-pulse" />
                  <span className="font-semibold">Listening...</span>
                </div>
                <p className="text-sm text-blue-700 mt-2">
                  Say what you'd like to eat (e.g., "spicy vegetarian North Indian curry")
                </p>
              </Card>
            )}

            {/* Error Display */}
            {error && (
              <Card className="p-4 bg-red-50 border-red-200">
                <div className="flex items-center gap-2 text-red-900">
                  <AlertCircle className="h-5 w-5" />
                  <span className="font-semibold">{error}</span>
                </div>
              </Card>
            )}

            {/* Browser Support Check */}
            {!recognitionSupported && (
              <Card className="p-4 bg-yellow-50 border-yellow-200">
                <div className="flex items-center gap-2 text-yellow-900">
                  <AlertCircle className="h-5 w-5" />
                  <span className="text-sm">
                    Voice recognition not supported. Please use Chrome, Edge, or Safari.
                  </span>
                </div>
              </Card>
            )}

            {/* Transcript Display */}
            {transcript && (
              <Card className="p-4 bg-gray-50 border-gray-200">
                <p className="text-sm text-gray-600 mb-2">Your request:</p>
                <p className="font-semibold text-gray-900">"{transcript.trim()}"</p>
              </Card>
            )}

            {/* Example Cravings */}
            <Card className="p-4 bg-gradient-to-br from-orange-50 to-red-50 border-orange-200">
              <p className="text-sm font-semibold text-orange-900 mb-2">Example cravings:</p>
              <ul className="text-sm text-orange-800 space-y-1">
                <li>• "I want a spicy vegetarian curry"</li>
                <li>• "Crispy tandoori chicken, no dairy"</li>
                <li>• "Light breakfast, less spice"</li>
                <li>• "Gluten free, high protein options"</li>
              </ul>
            </Card>

            {/* Action Buttons */}
            <div className="flex gap-3 pt-4">
              <Button
                onClick={startListening}
                disabled={isListening || !recognitionSupported}
                className="flex-1 bg-orange-500 hover:bg-orange-600 text-white"
              >
                <Mic className="h-4 w-4 mr-2" />
                {isListening ? "Listening..." : "Start Recording"}
              </Button>

              {isListening && (
                <Button
                  onClick={stopListening}
                  variant="outline"
                  className="flex-1"
                >
                  Stop & Search
                </Button>
              )}

              {transcript && !isListening && (
                <Button
                  onClick={handleClear}
                  variant="outline"
                  className="flex-1"
                >
                  <X className="h-4 w-4 mr-2" />
                  Clear
                </Button>
              )}
            </div>

            {/* Info */}
            <p className="text-xs text-gray-500 text-center">
              🎤 Powered by Web Speech API • Available in most modern browsers
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
