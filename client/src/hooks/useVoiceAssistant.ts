import { useState, useCallback } from "react";

export interface VoiceAssistantConfig {
  language?: "en" | "hi" | "en-IN" | "hi-IN";
  autoStart?: boolean;
}

export interface VoiceAssistantState {
  isOpen: boolean;
  isRecording: boolean;
  isProcessing: boolean;
  transcript: string;
  error: string | null;
}

/**
 * Hook for managing voice assistant state and operations
 */
export function useVoiceAssistant(config?: VoiceAssistantConfig) {
  const [state, setState] = useState<VoiceAssistantState>({
    isOpen: false,
    isRecording: false,
    isProcessing: false,
    transcript: "",
    error: null,
  });

  const open = useCallback(() => {
    setState((prev) => ({ ...prev, isOpen: true }));
  }, []);

  const close = useCallback(() => {
    setState((prev) => ({
      ...prev,
      isOpen: false,
      isRecording: false,
      transcript: "",
      error: null,
    }));
  }, []);

  const setRecording = useCallback((recording: boolean) => {
    setState((prev) => ({ ...prev, isRecording: recording }));
  }, []);

  const setProcessing = useCallback((processing: boolean) => {
    setState((prev) => ({ ...prev, isProcessing: processing }));
  }, []);

  const setTranscript = useCallback((transcript: string) => {
    setState((prev) => ({ ...prev, transcript }));
  }, []);

  const setError = useCallback((error: string | null) => {
    setState((prev) => ({ ...prev, error }));
  }, []);

  const reset = useCallback(() => {
    setState({
      isOpen: false,
      isRecording: false,
      isProcessing: false,
      transcript: "",
      error: null,
    });
  }, []);

  return {
    ...state,
    open,
    close,
    setRecording,
    setProcessing,
    setTranscript,
    setError,
    reset,
  };
}

/**
 * Check if browser supports Web Speech API
 */
export function isWebSpeechAPISupported(): boolean {
  const SpeechRecognition = window.SpeechRecognition || (window as any).webkitSpeechRecognition;
  return !!SpeechRecognition;
}

/**
 * Check if browser supports MediaRecorder API
 */
export function isMediaRecorderSupported(): boolean {
  return !!window.MediaRecorder;
}

/**
 * Check if voice features are available
 */
export function areVoiceFeaturesAvailable(): boolean {
  return (
    !!navigator.mediaDevices?.getUserMedia &&
    isMediaRecorderSupported()
  );
}
