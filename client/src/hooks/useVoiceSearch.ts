/**
 * useVoiceSearch Hook
 * Manages voice search state and API calls for the frontend
 */

import { useState } from "react";
import { VoiceSearchIntent, VoiceSearchResult } from "@shared/schema";

interface UseVoiceSearchState {
  transcription: string | null;
  intent: VoiceSearchIntent | null;
  results: VoiceSearchResult | null;
  loading: boolean;
  error: string | null;
}

export function useVoiceSearch() {
  const [state, setState] = useState<UseVoiceSearchState>({
    transcription: null,
    intent: null,
    results: null,
    loading: false,
    error: null,
  });

  const transcribeAudio = async (audioBlob: Blob): Promise<string | null> => {
    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const formData = new FormData();
      formData.append("audio", audioBlob, "voice-order.mp3");

      const response = await fetch("/api/ai/transcribe", {
        method: "POST",
        body: formData,
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Transcription failed: ${response.statusText}`);
      }

      const data = await response.json();
      setState((prev) => ({ ...prev, transcription: data.text }));
      return data.text;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transcription error";
      setState((prev) => ({ ...prev, error: message }));
      return null;
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  };

  const extractIntent = async (text: string): Promise<VoiceSearchIntent | null> => {
    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const response = await fetch("/api/ai/extract-intent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({ text }),
      });

      if (!response.ok) {
        throw new Error(`Intent extraction failed: ${response.statusText}`);
      }

      const data = await response.json();
      setState((prev) => ({ ...prev, intent: data.intent }));
      return data.intent;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Intent extraction error";
      setState((prev) => ({ ...prev, error: message }));
      return null;
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  };

  const searchByIntent = async (intent: VoiceSearchIntent): Promise<VoiceSearchResult | null> => {
    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const response = await fetch("/api/products/search-by-intent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify(intent),
      });

      if (!response.ok) {
        throw new Error(`Product search failed: ${response.statusText}`);
      }

      const data = await response.json();
      setState((prev) => ({ ...prev, results: data }));
      return data;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Product search error";
      setState((prev) => ({ ...prev, error: message }));
      return null;
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  };

  const searchMultilingual = async (
    keyword: string,
    chefId?: string
  ): Promise<{ products: any[]; totalCount: number } | null> => {
    setState((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const params = new URLSearchParams({ q: keyword, limit: "20" });
      if (chefId) params.append("chefId", chefId);

      const response = await fetch(`/api/products/search-multilingual?${params}`, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Multilingual search failed: ${response.statusText}`);
      }

      const data = await response.json();
      return data;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Multilingual search error";
      setState((prev) => ({ ...prev, error: message }));
      return null;
    } finally {
      setState((prev) => ({ ...prev, loading: false }));
    }
  };

  const reset = () => {
    setState({
      transcription: null,
      intent: null,
      results: null,
      loading: false,
      error: null,
    });
  };

  return {
    ...state,
    transcribeAudio,
    extractIntent,
    searchByIntent,
    searchMultilingual,
    reset,
  };
}
