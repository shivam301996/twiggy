import type { CartData, OrderData, PreviewData, SuggestionsData, UserProfile } from "./types";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

const TOKEN_KEY = "twiggy_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearStoredToken(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!resp.ok) {
    let msg = `Request failed (${resp.status})`;
    try {
      const err = await resp.json();
      msg =
        (typeof err.detail === "string" ? err.detail : err.detail?.message) ||
        err.message ||
        msg;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return resp.json() as Promise<T>;
}

export const getProfile = () => apiFetch<UserProfile>("/api/profile");
export const updateProfile = (data: Partial<UserProfile>) =>
  apiFetch<UserProfile>("/api/profile", { method: "PATCH", body: JSON.stringify(data) });
export const getCart = () => apiFetch<CartData>("/api/cart");
export const addToCart = (dishId: string, quantity = 1, replaceCart = false) =>
  apiFetch<CartData>("/api/cart/items", {
    method: "POST",
    body: JSON.stringify({ dish_id: dishId, quantity, replace_cart: replaceCart }),
  });
export const updateCartQty = (dishId: string, quantity: number) =>
  apiFetch<CartData>(`/api/cart/items/${dishId}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  });
export const clearCart = () => apiFetch<CartData>("/api/cart", { method: "DELETE" });
export const previewOrderDirect = () =>
  apiFetch<PreviewData>("/api/orders/preview", { method: "POST" });
export const getOrders = () =>
  apiFetch<{ orders: OrderData[] }>("/api/orders", { cache: "no-store" });
export const placeOrderDirect = (confirmationId: string, highValueConfirmed = false) =>
  apiFetch<OrderData>("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      confirmation_id: confirmationId,
      high_value_confirmed: highValueConfirmed,
    }),
  });
export const cancelOrder = (orderId: string, reason = "Cancelled from Genie UI") =>
  apiFetch<OrderData>(`/api/orders/${orderId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
export const getSuggestions = () => apiFetch<SuggestionsData>("/api/suggestions");

export interface SSEHandlers {
  onEvent: (event: string, data: unknown) => void;
  onError?: (err: Error) => void;
  signal?: AbortSignal;
}

export async function streamSSEPost(
  path: string,
  body: Record<string, unknown>,
  { onEvent, onError, signal }: SSEHandlers
): Promise<void> {
  const token = getStoredToken();
  const resp = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!resp.ok || !resp.body) {
    const err = new Error(`Chat stream failed (${resp.status})`);
    onError?.(err);
    throw err;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop() || "";

    for (const chunk of chunks) {
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of chunk.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (!dataLines.length) continue;
      const raw = dataLines.join("\n");
      try {
        onEvent(eventName, JSON.parse(raw));
      } catch {
        onEvent(eventName, raw);
      }
    }
  }
}
