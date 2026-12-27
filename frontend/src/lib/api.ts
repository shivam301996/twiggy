import type {
  CartData,
  FeedbackCategory,
  FeedbackItem,
  ForgotPasswordResponse,
  OrderData,
  PaymentMethod,
  PreviewData,
  SuggestionsData,
  SupportAssistantResponse,
  SupportEmailItem,
  UserProfile,
} from "./types";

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
export const addToCart = (
  dishId: string,
  quantity = 1,
  replaceCart = false,
  allowMultiRestaurant = false
) =>
  apiFetch<CartData>("/api/cart/items", {
    method: "POST",
    body: JSON.stringify({
      dish_id: dishId,
      quantity,
      replace_cart: replaceCart,
      allow_multi_restaurant: allowMultiRestaurant,
    }),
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
export const placeOrderDirect = (
  confirmationId: string,
  highValueConfirmed = false,
  paymentMethod?: PaymentMethod
) =>
  apiFetch<OrderData>("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      confirmation_id: confirmationId,
      high_value_confirmed: highValueConfirmed,
      ...(paymentMethod ? { payment_method: paymentMethod } : {}),
    }),
  });
export const cancelOrder = (orderId: string, reason = "Cancelled from Genie UI") =>
  apiFetch<OrderData>(`/api/orders/${orderId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
export const forgotPassword = (email: string) =>
  apiFetch<ForgotPasswordResponse>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
export const resetPassword = (payload: {
  email: string;
  token: string;
  new_password: string;
}) =>
  apiFetch<{ ok: boolean; message: string }>("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
export const changePassword = (payload: {
  current_password: string;
  new_password: string;
}) =>
  apiFetch<{ ok: boolean; message: string }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
export const getSuggestions = () => apiFetch<SuggestionsData>("/api/suggestions");

export const submitFeedback = (payload: {
  category: FeedbackCategory;
  rating: number | null;
  subject: string;
  message: string;
  order_id?: string | null;
}) =>
  apiFetch<FeedbackItem>("/api/feedback", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const getMyFeedback = () => apiFetch<{ items: FeedbackItem[] }>("/api/feedback", { cache: "no-store" });

export const sendSupportEmail = (payload: {
  subject: string;
  body: string;
  order_id?: string | null;
}) =>
  apiFetch<SupportEmailItem>("/api/support/email", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const getMySupportEmails = () =>
  apiFetch<{ items: SupportEmailItem[] }>("/api/support/emails", { cache: "no-store" });

const GUEST_SUPPORT_KEY = "twiggy_guest_support_session";
const PRESERVE_CART_ONCE_KEY = "twiggy_preserve_cart_once";

export function markPreserveCartOnce(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(PRESERVE_CART_ONCE_KEY, "1");
  } catch {
    // ignore storage failures
  }
}

export function consumePreserveCartOnce(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const preserved = sessionStorage.getItem(PRESERVE_CART_ONCE_KEY) === "1";
    if (preserved) sessionStorage.removeItem(PRESERVE_CART_ONCE_KEY);
    return preserved;
  } catch {
    return false;
  }
}

function readGuestSupportSession(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = localStorage.getItem(GUEST_SUPPORT_KEY);
    return existing && existing.length >= 16 ? existing : null;
  } catch {
    return null;
  }
}

function getOrCreateGuestSupportSession(): string {
  const existing = readGuestSupportSession();
  if (existing) return existing;
  if (typeof window === "undefined") return "";
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const created = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  try {
    localStorage.setItem(GUEST_SUPPORT_KEY, created);
  } catch {
    // ignore storage failures
  }
  return created;
}

export const sendGuestSupportEmail = (payload: {
  from_email: string;
  subject: string;
  body: string;
  order_id?: string | null;
}) => {
  const sessionToken = getOrCreateGuestSupportSession();
  return apiFetch<SupportEmailItem>("/api/support/public/email", {
    method: "POST",
    headers: sessionToken ? { "X-Support-Session": sessionToken } : undefined,
    body: JSON.stringify(payload),
  });
};

export const getGuestSupportEmails = () => {
  const sessionToken = readGuestSupportSession();
  if (!sessionToken) return Promise.resolve({ items: [] as SupportEmailItem[] });
  return apiFetch<{ items: SupportEmailItem[] }>("/api/support/public/emails", {
    cache: "no-store",
    headers: { "X-Support-Session": sessionToken },
  });
};

export const askSupportAssistant = (payload: {
  message: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}) =>
  apiFetch<SupportAssistantResponse>("/api/support/assistant", {
    method: "POST",
    body: JSON.stringify(payload),
  });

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
