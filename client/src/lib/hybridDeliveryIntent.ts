export type HybridActionError = {
  status?: number;
  message: string;
  ambiguous: boolean;
};

export function hybridActionError(error: unknown): HybridActionError {
  const input = error as { status?: unknown; message?: unknown; response?: { status?: unknown; data?: { message?: unknown } } } | null;
  const statusValue = input?.response?.status ?? input?.status;
  const status = typeof statusValue === "number" ? statusValue : undefined;
  const message = input?.response?.data?.message ?? input?.message;
  return {
    status,
    message: typeof message === "string" && message.trim() ? message : "Delivery update unavailable. Refresh the order and try again.",
    ambiguous: status === undefined || status >= 500 || status === 408,
  };
}

export function createHybridIntentStore() {
  const intents = new Map<string, object>();
  return {
    begin<T extends object>(key: string, body: T): T & { operationId: string } {
      const previous = intents.get(key);
      if (previous) return previous as T & { operationId: string };
      const operationId = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
        (value) => value.toString(16).padStart(2, "0")).join("");
      const intent = { ...body, operationId };
      intents.set(key, intent);
      return intent;
    },
    clear(key: string) { intents.delete(key); },
    clearAll() { intents.clear(); },
  };
}
