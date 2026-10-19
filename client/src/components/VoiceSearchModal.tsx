/**
 * Voice Search Modal Component
 * Modal for displaying transcription, intent extraction, and product results
 */

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader, ShoppingCart } from "lucide-react";
import { VoiceSearchButton } from "./VoiceSearchButton";

interface VoiceSearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProductSelect: (productId: string) => void;
}

interface SearchState {
  transcription: string | null;
  intent: any | null;
  products: any[];
  loading: boolean;
  error: string | null;
}

export function VoiceSearchModal({ open, onOpenChange, onProductSelect }: VoiceSearchModalProps) {
  const [state, setState] = useState<SearchState>({
    transcription: null,
    intent: null,
    products: [],
    loading: false,
    error: null,
  });

  const handleTranscriptionComplete = async (text: string) => {
    setState((prev) => ({ ...prev, transcription: text, loading: true }));

    try {
      // Extract intent
      const intentResponse = await fetch("/api/ai/extract-intent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({ text }),
      });

      if (!intentResponse.ok) throw new Error("Intent extraction failed");
      const intentData = await intentResponse.json();

      setState((prev) => ({ ...prev, intent: intentData.intent }));

      // Search products by intent
      const searchResponse = await fetch("/api/products/search-by-intent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify(intentData.intent),
      });

      if (!searchResponse.ok) throw new Error("Product search failed");
      const searchData = await searchResponse.json();

      setState((prev) => ({
        ...prev,
        products: searchData.products || [],
        loading: false,
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error processing voice search";
      setState((prev) => ({ ...prev, error: message, loading: false }));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Voice Food Search</DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="voice" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="voice">Record</TabsTrigger>
            <TabsTrigger value="intent" disabled={!state.intent}>
              Intent
            </TabsTrigger>
            <TabsTrigger value="results" disabled={state.products.length === 0}>
              Results ({state.products.length})
            </TabsTrigger>
          </TabsList>

          {/* Voice Recording Tab */}
          <TabsContent value="voice" className="space-y-4">
            <div className="flex flex-col items-center gap-4 py-8">
              <VoiceSearchButton
                onTranscriptionComplete={handleTranscriptionComplete}
                onError={(error) => setState((prev) => ({ ...prev, error }))}
              />

              {state.transcription && (
                <div className="w-full bg-gray-100 p-4 rounded-lg">
                  <p className="text-sm font-semibold mb-2">Transcription:</p>
                  <p className="text-gray-700">{state.transcription}</p>
                </div>
              )}

              {state.loading && (
                <div className="flex items-center gap-2 text-blue-600">
                  <Loader className="h-4 w-4 animate-spin" />
                  Processing your order...
                </div>
              )}

              {state.error && (
                <div className="w-full bg-red-100 p-4 rounded-lg text-red-700">
                  Error: {state.error}
                </div>
              )}
            </div>
          </TabsContent>

          {/* Intent Tab */}
          <TabsContent value="intent" className="space-y-4">
            {state.intent && (
              <div className="space-y-2">
                {state.intent.cuisine && (
                  <p>
                    <strong>Cuisine:</strong> {state.intent.cuisine}
                  </p>
                )}
                {state.intent.spiceLevel && (
                  <p>
                    <strong>Spice Level:</strong> {state.intent.spiceLevel}
                  </p>
                )}
                {state.intent.dietaryRequirement && (
                  <p>
                    <strong>Dietary:</strong> {state.intent.dietaryRequirement}
                  </p>
                )}
                {state.intent.mealType && (
                  <p>
                    <strong>Meal Type:</strong> {state.intent.mealType}
                  </p>
                )}
                {state.intent.ingredients?.length > 0 && (
                  <p>
                    <strong>Ingredients:</strong> {state.intent.ingredients.join(", ")}
                  </p>
                )}
                <p>
                  <strong>Confidence:</strong> {(state.intent.confidence * 100).toFixed(0)}%
                </p>
              </div>
            )}
          </TabsContent>

          {/* Results Tab */}
          <TabsContent value="results" className="space-y-4">
            {state.products.length > 0 ? (
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {state.products.map((product: any) => (
                  <div
                    key={product.id}
                    className="flex items-center justify-between border rounded-lg p-3 hover:bg-gray-50"
                  >
                    <div className="flex-1">
                      <h3 className="font-semibold">{product.name}</h3>
                      <p className="text-sm text-gray-600">{product.description}</p>
                      <p className="text-lg font-bold mt-1">₹{product.price}</p>
                    </div>
                    <Button
                      onClick={() => onProductSelect(product.id)}
                      className="gap-2"
                    >
                      <ShoppingCart className="h-4 w-4" />
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-center text-gray-500 py-8">No products found</p>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
