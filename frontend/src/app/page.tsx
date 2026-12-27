"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CloudSun,
  History,
  Leaf,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  Volume2,
  VolumeX,
  Wrench,
  Copy,
  Check,
  X,
} from "lucide-react";
import {
  API_BASE,
  addToCart,
  apiFetch,
  cancelOrder,
  clearCart,
  clearStoredToken,
  consumePreserveCartOnce,
  getCart,
  getMyFeedback,
  getOrders,
  getProfile,
  getStoredToken,
  getSuggestions,
  placeOrderDirect,
  previewOrderDirect,
  streamSSEPost,
  updateCartQty,
  updateProfile,
} from "@/lib/api";
import {
  CITIES,
  type CartData,
  type ChatTurn,
  type DietType,
  type DishChoice,
  type FeedbackItem,
  type OrderData,
  type PaymentMethod,
  type PreviewData,
  type SuggestionsData,
  type ToolTraceEntry,
  type UserProfile,
} from "@/lib/types";
import { useVoiceOrder } from "@/hooks/useVoiceOrder";
import { ToolTracePanel } from "@/components/ToolTracePanel";
import { HealthFactsPanel } from "@/components/HealthFactsPanel";
import { CartPanel } from "@/components/CartPanel";
import { CartStepCard } from "@/components/CartStepCard";
import { DishChoicesCard } from "@/components/DishChoicesCard";
import { PreviewCard } from "@/components/PreviewCard";
import { OrderTracker } from "@/components/OrderTracker";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { DefaultSettingsModal } from "@/components/DefaultSettingsModal";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ProfileMenu } from "@/components/ProfileMenu";
import { ChangePasswordModal } from "@/components/ChangePasswordModal";
import { FeedbackModal } from "@/components/FeedbackModal";
import { HelpModal } from "@/components/HelpModal";
import { ChatBackdrop } from "@/components/ChatBackdrop";

interface PendingMultiRestaurant {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  currentRestaurantName: string;
  isFar: boolean;
  distanceKm: number;
  deliverAnyway: boolean;
  stayInPanel?: boolean;
}

const WELLNESS_QUICK_PROMPTS = [
  "What's good for stomach & gut?",
  "Feeling bloated — what to eat?",
  "Feeling dizzy — what should I eat?",
];

let genieBootstrapped = false;
let pendingInitialCartClear: Promise<CartData> | null = null;

function loadInitialCart(): Promise<CartData> {
  if (typeof window === "undefined") return getCart();
  if (consumePreserveCartOnce()) {
    genieBootstrapped = true;
    return getCart();
  }
  if (!genieBootstrapped) {
    if (!pendingInitialCartClear) {
      pendingInitialCartClear = clearCart()
        .then((cleared) => {
          genieBootstrapped = true;
          return cleared;
        })
        .catch((err) => {
          pendingInitialCartClear = null;
          throw err;
        });
    }
    return pendingInitialCartClear;
  }
  return getCart();
}

export default function HomePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartData | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderData | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionsData | null>(null);
  const [pastOrders, setPastOrders] = useState<OrderData[]>([]);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [traces, setTraces] = useState<ToolTraceEntry[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [updatingDishId, setUpdatingDishId] = useState<string | null>(null);
  const [addedDishIds, setAddedDishIds] = useState<Record<string, boolean>>({});
  const [preparingPayment, setPreparingPayment] = useState(false);
  const [farAcknowledgedRestIds, setFarAcknowledgedRestIds] = useState<Record<string, boolean>>({});
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<string>("");
  const [confirmedPreviews, setConfirmedPreviews] = useState<Record<string, boolean>>({});
  const [handledUnavailableIds, setHandledUnavailableIds] = useState<Record<string, boolean>>({});
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [groupLink, setGroupLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showToolTraceDrawer, setShowToolTraceDrawer] = useState(false);
  const [feedbackByOrderId, setFeedbackByOrderId] = useState<Record<string, FeedbackItem>>({});
  const [multiRestaurantConfirmed, setMultiRestaurantConfirmed] = useState(false);
  const [pendingMultiRestaurant, setPendingMultiRestaurant] = useState<PendingMultiRestaurant | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  const handleVoiceTranscript = useCallback((transcript: string) => {
    const clean = transcript.trim();
    if (!clean) return;
    setInput((prev) => {
      const existing = prev.trim();
      if (!existing) return clean;
      const existingLow = existing.toLowerCase();
      const cleanLow = clean.toLowerCase();
      if (existingLow === cleanLow || existingLow.endsWith(cleanLow)) return existing;
      return `${existing} ${clean}`;
    });
    setTimeout(() => chatInputRef.current?.focus(), 0);
  }, []);
  const voice = useVoiceOrder(handleVoiceTranscript);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [p, c, o, s, fb] = await Promise.all([
          getProfile(),
          loadInitialCart(),
          getOrders(),
          getSuggestions().catch(() => null),
          getMyFeedback().catch(() => null),
        ]);
        if (cancelled) return;
        setProfile(p);
        setCart(c);
        setPastOrders(o.orders || []);
        if (fb?.items) {
          const map: Record<string, FeedbackItem> = {};
          for (const item of fb.items) {
            if (item.order_id && !map[item.order_id]) {
              map[item.order_id] = item;
            }
          }
          setFeedbackByOrderId(map);
        }
        if (s) setSuggestions(s);
      } catch {
        if (cancelled) return;
        clearStoredToken();
        router.replace("/login");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const handleFeedbackSubmitted = useCallback((orderId: string, fb: FeedbackItem) => {
    setFeedbackByOrderId((prev) => ({ ...prev, [orderId]: fb }));
  }, []);

  const upsertOrderHistory = useCallback((order: OrderData) => {
    setPastOrders((prev) => {
      const idx = prev.findIndex((o) => o.order_id === order.order_id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = order;
        return copy;
      }
      return [order, ...prev];
    });
  }, []);

  // Live SSE order tracking subscription (G3)
  useEffect(() => {
    if (!activeOrder || activeOrder.status === "DELIVERED" || activeOrder.status === "CANCELLED") return;
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(
      `${API_BASE}/api/orders/${activeOrder.order_id}/stream?token=${encodeURIComponent(token)}`
    );
    es.addEventListener("order_update", (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as OrderData;
        upsertOrderHistory(updated);
        setMessages((prev) =>
          prev.map((m) =>
            m.order && m.order.order_id === updated.order_id ? { ...m, order: updated } : m
          )
        );
        if (updated.status === "DELIVERED") {
          setActiveOrder(null);
          es.close();
          return;
        }
        setActiveOrder(updated);
        if (updated.status === "CANCELLED") {
          es.close();
        }
      } catch {
        // ignore malformed event
      }
    });
    es.onerror = () => es.close();
    return () => es.close();
  }, [activeOrder?.order_id, activeOrder?.status, upsertOrderHistory]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!showToolTraceDrawer) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setShowToolTraceDrawer(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showToolTraceDrawer]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending) return;
      setInput("");
      setSending(true);

      const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: "user", content: text };
      const assistantId = `a_${Date.now()}`;
      const historyPayload = messages.map((m) => ({ role: m.role, content: m.content }));
      let recentChoicesPayload: Array<{ dish_id: string; restaurant_id: string }> = [];
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m.role !== "assistant") continue;
        if (m.choices?.length) {
          recentChoicesPayload = m.choices.map((c) => ({
            dish_id: c.dish_id,
            restaurant_id: c.restaurant_id,
          }));
          break;
        }
        if (m.step === "cart_ready") continue;
        break;
      }
      let turnCart: CartData | null = null;
      let turnHasPreview = false;
      let turnHasOrder = false;

      setMessages((prev) => [...prev, userTurn, { id: assistantId, role: "assistant", content: "" }]);

      try {
        await streamSSEPost(
          "/api/chat/stream",
          {
            message: text,
            history: historyPayload,
            allow_multi_restaurant: multiRestaurantConfirmed,
            recent_choices: recentChoicesPayload,
          },
          {
            onEvent: (eventName, data) => {
              if (eventName === "tool_start") {
                const d = data as { tool: string; args: Record<string, unknown> };
                setTraces((prev) => [
                  {
                    id: `t_${Date.now()}_${Math.random()}`,
                    tool: d.tool,
                    args: d.args,
                    status: "running",
                  },
                  ...prev,
                ]);
              } else if (eventName === "tool_end") {
                const d = data as {
                  tool: string;
                  args: Record<string, unknown>;
                  ok: boolean;
                  duration_ms: number;
                  summary: string;
                  error?: { code: string; message: string } | null;
                };
                setTraces((prev) => {
                  const idx = prev.findIndex((x) => x.tool === d.tool && x.status === "running");
                  const updated: ToolTraceEntry = {
                    id: idx >= 0 ? prev[idx].id : `t_${Date.now()}`,
                    tool: d.tool,
                    args: d.args,
                    status: d.ok ? "ok" : "blocked",
                    duration_ms: d.duration_ms,
                    summary: d.summary,
                    error: d.error,
                  };
                  if (idx >= 0) {
                    const copy = [...prev];
                    copy[idx] = updated;
                    return copy;
                  }
                  return [updated, ...prev];
                });
              } else if (eventName === "token") {
                const d = data as { text: string };
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + d.text } : m))
                );
              } else if (eventName === "cart_update") {
                const c = data as CartData;
                turnCart = c;
                setCart(c);
                if (!c.items.length) setMultiRestaurantConfirmed(false);
              } else if (eventName === "multi_restaurant_prompt") {
                const d = data as {
                  current_restaurant_name?: string;
                  new_restaurant_id?: string;
                  new_restaurant_name?: string;
                  new_dish_id?: string;
                  new_dish_name?: string;
                };
                if (!multiRestaurantConfirmed && d.new_dish_id && d.new_restaurant_id) {
                  setPendingMultiRestaurant({
                    dishId: d.new_dish_id,
                    dishName: d.new_dish_name || d.new_dish_id,
                    restaurantId: d.new_restaurant_id,
                    restaurantName: d.new_restaurant_name || d.new_restaurant_id,
                    currentRestaurantName: d.current_restaurant_name || cart?.restaurant?.name || "your current restaurant",
                    isFar: false,
                    distanceKm: 0,
                    deliverAnyway: false,
                  });
                }
              } else if (eventName === "choices") {
                const d = data as { choices: DishChoice[]; inline_cart?: boolean };
                if (d.choices?.length) {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId
                        ? { ...m, choices: d.choices, inlineCart: Boolean(d.inline_cart), step: "choose_dish" }
                        : m
                    )
                  );
                }
              } else if (eventName === "unavailable") {
                const d = data as { message?: string; detail?: string | null };
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          step: "unavailable",
                          unavailableMessage: d.detail || d.message || "Not Available Right Now.",
                        }
                      : m
                  )
                );
              } else if (eventName === "preview") {
                const prevData = data as PreviewData;
                turnHasPreview = true;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, preview: prevData, step: "payment_preview" } : m
                  )
                );
              } else if (eventName === "order_update") {
                const ord = data as OrderData;
                turnHasOrder = true;
                setActiveOrder(ord.status === "DELIVERED" ? null : ord);
                upsertOrderHistory(ord);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, order: ord, step: "order_placed" } : m
                  )
                );
                getCart().then(setCart).catch(() => {});
                getOrders()
                  .then((res) => setPastOrders(res.orders || []))
                  .catch(() => {});
              } else if (eventName === "done") {
                const d = data as {
                  text: string;
                  step?: ChatTurn["step"];
                  choices?: DishChoice[];
                };
                if (d.step === "cart_ready" && turnCart && !turnHasPreview && !turnHasOrder) {
                  const snapshot = turnCart;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId ? { ...m, cartStep: snapshot, step: "cart_ready" } : m
                    )
                  );
                }
                if (d.text) voice.speak(d.text);
                // Avoid wasted /api/cart round-trips on casual chat or discovery turns
                if (d.step === "cart_ready" && !turnCart) {
                  getCart().then(setCart).catch(() => {});
                }
              } else if (eventName === "error") {
                const d = data as { message: string };
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, content: `⚠️ ${d.message}` } : m
                  )
                );
              }
            },
          }
        );
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `⚠️ ${err instanceof Error ? err.message : "Stream error"}` }
              : m
          )
        );
      } finally {
        setSending(false);
      }
    },
    [messages, sending, voice, upsertOrderHistory, multiRestaurantConfirmed, cart?.restaurant?.name]
  );

  const commitAddDishToCart = useCallback(
    async ({
      dishId,
      dishName,
      restaurantId,
      restaurantName,
      isFar,
      distanceKm,
      deliverAnyway,
      allowMulti,
      stayInPanel = false,
    }: {
      dishId: string;
      dishName: string;
      restaurantId: string;
      restaurantName: string;
      isFar: boolean;
      distanceKm: number;
      deliverAnyway: boolean;
      allowMulti: boolean;
      stayInPanel?: boolean;
    }) => {
      setAddingDishId(dishId);
      try {
        const updated = await addToCart(dishId, 1, false, allowMulti);
        setCart(updated);
        setAddedDishIds((prev) => ({ ...prev, [dishId]: true }));
        if (deliverAnyway) {
          setFarAcknowledgedRestIds((prev) => ({ ...prev, [restaurantId]: true }));
        }
        if (stayInPanel) {
          return;
        }
        const multiTag = updated.is_multi_restaurant
          ? ` (combined order from ${updated.restaurants?.map((r) => r.name).join(" + ")})`
          : "";
        setMessages((prev) => [
          ...prev,
          {
            id: `u_add_${Date.now()}`,
            role: "user",
            content: isFar
              ? `Order it anyway — add ${dishName} from ${restaurantName}`
              : `Add ${dishName} to cart`,
          },
          {
            id: `a_add_${Date.now()}`,
            role: "assistant",
            content: isFar
              ? `Added **${dishName}** from **${restaurantName}** (${distanceKm} km away — over 10 km)${multiTag} to your cart. Ready to proceed to payment, or would you like to reconsider?`
              : `Added **${dishName}** from **${restaurantName}**${multiTag} to your cart (total ₹${updated.total}). Ready to proceed to payment?`,
            cartStep: updated,
            step: "cart_ready",
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not add item to cart";
        const lowMsg = msg.toLowerCase();
        if (lowMsg.includes("currently has items from") && !allowMulti) {
          setPendingMultiRestaurant({
            dishId,
            dishName,
            restaurantId,
            restaurantName,
            currentRestaurantName: cart?.restaurant?.name || "your current restaurant",
            isFar,
            distanceKm,
            deliverAnyway,
            stayInPanel,
          });
          return;
        }
        if (lowMsg.includes("closed") || lowMsg.includes("not found") || lowMsg.includes("unavailable")) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a_unavail_${Date.now()}`,
              role: "assistant",
              content: "Not Available Right Now.",
              step: "unavailable",
              unavailableMessage: msg,
            },
          ]);
        } else {
          alert(msg);
        }
      } finally {
        setAddingDishId(null);
      }
    },
    [cart?.restaurant?.name]
  );

  async function handleAddChoiceToCart(
    choice: DishChoice,
    deliverAnyway = false,
    opts?: { stayInPanel?: boolean }
  ) {
    const stayInPanel = Boolean(opts?.stayInPanel);
    const isFar = Boolean(choice.is_far || choice.distance_km > 10);
    const existingRestIds = new Set<string>();
    if (cart?.items?.length) {
      if (cart.restaurants?.length) {
        for (const r of cart.restaurants) existingRestIds.add(r.id);
      } else if (cart.restaurant?.id) {
        existingRestIds.add(cart.restaurant.id);
      }
      for (const item of cart.items) {
        if (item.restaurant_id) existingRestIds.add(item.restaurant_id);
      }
    }
    const isDifferentRestaurant =
      Boolean(cart?.items?.length) && existingRestIds.size > 0 && !existingRestIds.has(choice.restaurant_id);

    if (isDifferentRestaurant && !multiRestaurantConfirmed) {
      const currentNames =
        cart?.restaurants && cart.restaurants.length > 0
          ? cart.restaurants.map((r) => r.name).join(" + ")
          : cart?.restaurant?.name || "your current restaurant";
      setPendingMultiRestaurant({
        dishId: choice.dish_id,
        dishName: choice.dish_name,
        restaurantId: choice.restaurant_id,
        restaurantName: choice.restaurant_name,
        currentRestaurantName: currentNames,
        isFar,
        distanceKm: choice.distance_km,
        deliverAnyway,
        stayInPanel,
      });
      return;
    }

    await commitAddDishToCart({
      dishId: choice.dish_id,
      dishName: choice.dish_name,
      restaurantId: choice.restaurant_id,
      restaurantName: choice.restaurant_name,
      isFar,
      distanceKm: choice.distance_km,
      deliverAnyway,
      allowMulti: isDifferentRestaurant && multiRestaurantConfirmed,
      stayInPanel,
    });
  }

  async function handleConfirmMultiRestaurantYes() {
    if (!pendingMultiRestaurant) return;
    const pending = pendingMultiRestaurant;
    setPendingMultiRestaurant(null);
    setMultiRestaurantConfirmed(true);
    await commitAddDishToCart({
      ...pending,
      allowMulti: true,
    });
  }

  async function handleConfirmMultiRestaurantNo() {
    setPendingMultiRestaurant(null);
    if (cart?.items?.length) {
      await handleProceedToPayment();
    }
  }

  async function handleProceedToPayment() {
    if (preparingPayment) return;
    setPreparingPayment(true);
    try {
      const preview = await previewOrderDirect();
      const restName =
        preview.restaurants && preview.restaurants.length > 1
          ? preview.restaurants.map((r) => r.name).join(" + ")
          : preview.restaurant?.name || "restaurant";
      setMessages((prev) => [
        ...prev,
        {
          id: `u_pay_${Date.now()}`,
          role: "user",
          content: "Proceed to payment",
        },
        {
          id: `a_pay_${Date.now()}`,
          role: "assistant",
          content: `Here's your final bill from **${restName}** (₹${preview.total}, Confirmation ID: \`${preview.confirmation_id}\`). Review and confirm payment below to place your order.`,
          preview,
          step: "payment_preview",
        },
      ]);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not prepare payment preview");
    } finally {
      setPreparingPayment(false);
    }
  }

  function handleReconsiderChoice(restaurantName: string, distanceKm: number) {
    sendMessage(
      `${restaurantName} is ${distanceKm} km away (over 10 km). Please show me closer options within 10 km instead.`
    );
  }

  function handleOrderAgain(messageId: string) {
    const promptMsg = "Please enter your choice again — what would you like to order?";
    setHandledUnavailableIds((prev) => ({ ...prev, [messageId]: true }));
    setMessages((prev) => [
      ...prev,
      { id: `u_again_${Date.now()}`, role: "user", content: "New Order" },
      { id: `a_again_${Date.now()}`, role: "assistant", content: promptMsg },
    ]);
    voice.speak(promptMsg);
    setInput("");
    setTimeout(() => chatInputRef.current?.focus(), 0);
  }

  function handleTryAgainLater(messageId: string) {
    const byeMsg = "Thank you for your time, visit again!";
    setHandledUnavailableIds((prev) => ({ ...prev, [messageId]: true }));
    setMessages((prev) => [
      ...prev,
      { id: `u_later_${Date.now()}`, role: "user", content: "Try Again Later" },
      { id: `a_later_${Date.now()}`, role: "assistant", content: byeMsg },
    ]);
    voice.speak(byeMsg);
    setInput("");
  }

  async function handleConfirmPreview(
    preview: PreviewData,
    highValueAck: boolean,
    paymentMethod: PaymentMethod
  ) {
    setPlacingOrder(true);
    try {
      const order = await placeOrderDirect(preview.confirmation_id, highValueAck, paymentMethod);
      setConfirmedPreviews((prev) => ({ ...prev, [preview.confirmation_id]: true }));
      setAddedDishIds({});
      setFarAcknowledgedRestIds({});
      setMultiRestaurantConfirmed(false);
      setActiveOrder(order.status === "DELIVERED" ? null : order);
      upsertOrderHistory(order);
      const [freshCart, freshOrders] = await Promise.all([
        getCart(),
        getOrders().catch(() => null),
      ]);
      setCart(freshCart);
      if (freshOrders) setPastOrders(freshOrders.orders || []);
      const methodText = order.payment_method_label || paymentMethod;
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: "assistant",
          content: `Order **${order.order_id}** placed with ${order.restaurant_name} for ₹${order.total} via **${methodText}**! Tracking live updates below.`,
          order,
        },
      ]);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not place order");
    } finally {
      setPlacingOrder(false);
    }
  }

  async function handleUpdateQty(dishId: string, qty: number) {
    setUpdatingDishId(dishId);
    try {
      const updated = await updateCartQty(dishId, qty);
      setCart(updated);
      if (!updated.items.length) {
        setMultiRestaurantConfirmed(false);
      }
      if (qty <= 0) {
        setAddedDishIds((prev) => {
          const next = { ...prev };
          delete next[dishId];
          return next;
        });
      }
      setMessages((prev) => {
        let lastIdx = -1;
        for (let i = prev.length - 1; i >= 0; i--) {
          if (prev[i].cartStep && !prev[i].preview && !prev[i].order) {
            lastIdx = i;
            break;
          }
        }
        if (lastIdx < 0) return prev;
        const copy = [...prev];
        copy[lastIdx] = { ...copy[lastIdx], cartStep: updated };
        return copy;
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Update failed");
    } finally {
      setUpdatingDishId(null);
    }
  }

  async function handleClearCart() {
    const cleared = await clearCart();
    setCart(cleared);
    setAddedDishIds({});
    setMultiRestaurantConfirmed(false);
    setMessages((prev) => {
      let lastIdx = -1;
      for (let i = prev.length - 1; i >= 0; i--) {
        if (prev[i].cartStep && !prev[i].preview && !prev[i].order) {
          lastIdx = i;
          break;
        }
      }
      if (lastIdx < 0) return prev;
      const copy = [...prev];
      copy[lastIdx] = { ...copy[lastIdx], cartStep: cleared };
      return copy;
    });
  }

  async function handleCancelOrder(orderId: string, reason = "Cancelled from Genie UI") {
    setCancellingOrder(true);
    try {
      const updated = await cancelOrder(orderId, reason);
      setActiveOrder(updated);
      upsertOrderHistory(updated);
      setMessages((prev) =>
        prev.map((m) =>
          m.order && m.order.order_id === updated.order_id ? { ...m, order: updated } : m
        )
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : "Cannot cancel order");
    } finally {
      setCancellingOrder(false);
    }
  }

  async function handleCreateGroup(restaurantId: string) {
    try {
      const grp = await apiFetch<{ code: string }>("/api/groups", {
        method: "POST",
        body: JSON.stringify({ restaurant_id: restaurantId, title: `${profile?.name || "My"} Group Order` }),
      });
      setGroupLink(`${window.location.origin}/group/${grp.code}`);
      setCopiedLink(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to create group link");
    }
  }

  async function handleDietChange(nextDiet: DietType) {
    if (!profile || nextDiet === profile.diet) return;
    try {
      const updated = await updateProfile({ diet: nextDiet });
      setProfile(updated);
      const [freshSuggestions, freshCart] = await Promise.all([
        getSuggestions().catch(() => null),
        getCart().catch(() => null),
      ]);
      if (freshSuggestions) setSuggestions(freshSuggestions);
      if (freshCart) setCart(freshCart);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not update diet preference");
    }
  }

  async function handleBudgetUpdate(nextBudget: number) {
    if (!profile) return;
    const clamped = Math.min(50000, Math.max(50, Math.round(nextBudget)));
    try {
      const updated = await updateProfile({ default_budget: clamped });
      setProfile(updated);
      setEditingBudget(false);
      const freshCart = await getCart().catch(() => null);
      if (freshCart) setCart(freshCart);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not update budget");
    }
  }

  async function handleDeliverAnywayAndPay(restaurantId: string) {
    setFarAcknowledgedRestIds((prev) => {
      const next = { ...prev, [restaurantId]: true };
      for (const r of cart?.restaurants || []) {
        if (r.is_far) next[r.id] = true;
      }
      return next;
    });
    await handleProceedToPayment();
  }

  async function handleCityChange(nextCity: string) {
    if (!profile || nextCity === profile.city) return;
    try {
      const updated = await updateProfile({ city: nextCity });
      setProfile(updated);
      const freshSuggestions = await getSuggestions().catch(() => null);
      if (freshSuggestions) setSuggestions(freshSuggestions);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not update city");
    }
  }

  function handleLogout() {
    clearStoredToken();
    router.push("/login");
  }

  const rawFirstName = profile?.name?.trim().split(/\s+/)[0] || "";
  const firstName =
    rawFirstName && profile?.name?.trim().toLowerCase() !== "twiggy user"
      ? rawFirstName.charAt(0).toUpperCase() + rawFirstName.slice(1)
      : "";
  const heroGreeting = firstName
    ? profile?.onboarding_completed === false
      ? `Welcome, ${firstName}!`
      : `Welcome back, ${firstName}!`
    : suggestions?.greeting || "What are you craving today?";

  return (
    <div className="h-screen flex flex-col bg-gradient-to-br from-[#FFF6EE] via-[#FAF9F6] to-[#F1F8F4] dark:from-[#0E1014] dark:via-[#0F1115] dark:to-[#0D1412] overflow-hidden">
      {/* Header */}
      <header className="relative min-h-[4rem] py-2 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="leading-none flex items-baseline gap-1.5">
                <span className="font-brand italic font-black text-xl sm:text-2xl tracking-[-0.02em] bg-gradient-to-r from-twiggy-700 via-twiggy-500 to-amber-500 bg-clip-text text-transparent pr-0.5">
                  Genie
                </span>
                <span className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400">
                  by <span className="font-bold text-zinc-900 dark:text-zinc-100">Twiggy</span>
                </span>
              </h1>
            </div>
            <p className="flex items-center gap-2 -mt-0.5 mb-0.5 leading-tight">
              <span className="h-[1px] w-4 bg-gradient-to-r from-twiggy-500/70 to-transparent rounded-full" />
              <span className="font-brand italic font-medium text-xs tracking-[0.04em] bg-gradient-to-r from-twiggy-600 to-amber-600 dark:from-twiggy-500 dark:to-amber-400 bg-clip-text text-transparent pb-0.5 pr-0.5">
                Your personal health companion
              </span>
              <span className="h-[1px] w-4 bg-gradient-to-l from-amber-500/70 to-transparent rounded-full" />
            </p>
            {profile && (
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 dark:text-zinc-400 flex-wrap mt-0.5">
                <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <select
                  aria-label="Select diet preference"
                  value={profile.diet}
                  onChange={(e) => handleDietChange(e.target.value as DietType)}
                  className={`bg-transparent text-[10px] font-semibold uppercase focus:outline-none cursor-pointer ${
                    profile.diet === "general"
                      ? "text-sky-700 dark:text-sky-400"
                      : profile.diet === "nonveg"
                      ? "text-red-700 dark:text-red-400"
                      : profile.diet === "eggetarian"
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  <option value="general" className="text-zinc-900 dark:text-zinc-100 dark:bg-zinc-900">General</option>
                  <option value="veg" className="text-zinc-900 dark:text-zinc-100 dark:bg-zinc-900">Veg</option>
                  <option value="nonveg" className="text-zinc-900 dark:text-zinc-100 dark:bg-zinc-900">Non-Veg</option>
                  <option value="jain" className="text-zinc-900 dark:text-zinc-100 dark:bg-zinc-900">Jain</option>
                  <option value="eggetarian" className="text-zinc-900 dark:text-zinc-100 dark:bg-zinc-900">Eggetarian</option>
                </select>
                <span>·</span>
                <label className="inline-flex items-center gap-0.5 text-zinc-700 dark:text-zinc-300 font-medium">
                  <MapPin className="w-3 h-3 text-twiggy-500 shrink-0" />
                  <select
                    aria-label="Select delivery city"
                    value={profile.city}
                    onChange={(e) => handleCityChange(e.target.value)}
                    className="bg-transparent text-[10px] font-medium text-zinc-700 dark:text-zinc-300 focus:outline-none cursor-pointer hover:text-twiggy-600"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c} className="text-zinc-900 dark:text-zinc-100 dark:bg-zinc-900">{c}</option>
                    ))}
                  </select>
                </label>
                <span>·</span>
                <div className="relative inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetDraft(String(profile.default_budget));
                      setEditingBudget((v) => !v);
                    }}
                    title="Click to increase or change your budget"
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-zinc-700 dark:text-zinc-300 hover:text-twiggy-600 cursor-pointer"
                  >
                    ₹{profile.default_budget}
                    <span className="text-twiggy-500 ml-0.5">+</span>
                  </button>
                  {editingBudget && (
                    <div className="fixed left-4 sm:left-44 top-[4.5rem] z-50 w-60 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-xl p-3 space-y-2.5 text-xs whitespace-normal">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">Adjust budget (₹)</span>
                        <button
                          type="button"
                          onClick={() => setEditingBudget(false)}
                          className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[250, 500, 1000].map((inc) => (
                          <button
                            key={inc}
                            type="button"
                            onClick={() => handleBudgetUpdate(profile.default_budget + inc)}
                            className="text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 px-2 py-1 rounded-lg"
                          >
                            +₹{inc}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const val = Number(budgetDraft);
                          if (Number.isFinite(val) && val >= 50) {
                            handleBudgetUpdate(val);
                          }
                        }}
                        className="flex gap-1.5"
                      >
                        <input
                          type="number"
                          min={50}
                          max={50000}
                          value={budgetDraft}
                          onChange={(e) => setBudgetDraft(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                        />
                        <button
                          type="submit"
                          className="bg-twiggy-500 hover:bg-twiggy-600 text-white font-semibold px-3 py-1.5 rounded-lg text-xs shrink-0"
                        >
                          Set
                        </button>
                      </form>
                    </div>
                  )}
                </div>
                {profile.allergens.length > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-red-600 dark:text-red-400 font-medium">No {profile.allergens.join(", ")}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {suggestions && (
          <div className="hidden md:flex flex-1 items-center justify-center lg:absolute lg:left-1/2 lg:-translate-x-1/2 lg:flex-none pointer-events-none">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 px-2.5 py-1 rounded-full whitespace-nowrap">
              <CloudSun className="w-3.5 h-3.5" /> {suggestions.weather.temperature_c}°C · {suggestions.time_period}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          <ThemeToggle compact />
          <button
            type="button"
            onClick={() => setShowToolTraceDrawer((v) => !v)}
            aria-label="Open MCP Tool Trace menu"
            aria-expanded={showToolTraceDrawer}
            title="MCP Tool Trace"
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition ${
              showToolTraceDrawer
                ? "bg-twiggy-50 dark:bg-twiggy-700/20 border-twiggy-200 dark:border-twiggy-700/50 text-twiggy-600 dark:text-twiggy-500"
                : "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
          >
            <Wrench className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">MCP Trace</span>
            {traces.length > 0 && (
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                  traces.some((t) => t.status === "blocked")
                    ? "bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300"
                    : traces.some((t) => t.status === "running")
                    ? "bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300"
                    : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                }`}
              >
                {traces.length}
              </span>
            )}
          </button>
          <button
            type="button"
            title={voice.ttsEnabled ? "Mute Genie voice" : "Enable Genie voice replies"}
            onClick={() => voice.setTtsEnabled(!voice.ttsEnabled)}
            className={`p-2 rounded-lg border text-xs transition ${
              voice.ttsEnabled
                ? "bg-twiggy-50 dark:bg-twiggy-700/20 border-twiggy-200 dark:border-twiggy-700/50 text-twiggy-600 dark:text-twiggy-500"
                : "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            }`}
          >
            {voice.ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <Link
            href="/orders"
            className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            title="Order history"
            aria-label="Order history"
          >
            <History className="w-4 h-4" />
          </Link>
          <ProfileMenu
            profile={profile}
            onOpenChangePassword={() => setShowChangePasswordModal(true)}
            onOpenFeedback={() => setShowFeedbackModal(true)}
            onOpenHelp={() => setShowHelpModal(true)}
          />
          <button
            onClick={handleLogout}
            className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"
            title="Log out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Panel Grid */}
      <main className="flex-1 min-h-0 p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1600px] w-full mx-auto">
        {/* Chat Column */}
        <section className="lg:col-span-7 relative flex flex-col min-h-0 border border-zinc-200/90 dark:border-zinc-700/80 rounded-2xl shadow-sm overflow-hidden">
          <ChatBackdrop />

          <div className="relative z-10 flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="min-h-full py-2 flex flex-col items-center justify-center text-center px-4 space-y-4">
                <div className="relative flex items-center justify-center genie-float">
                  <div className="genie-halo-pulse absolute -inset-3 rounded-3xl blur-xl bg-gradient-to-tr from-twiggy-500/45 via-amber-400/40 to-emerald-400/30" />
                  <div className="relative w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg border border-white/60 dark:border-zinc-700/60 bg-gradient-to-br from-twiggy-500 via-twiggy-600 to-amber-500 text-white">
                    <Sparkles className="w-7 h-7" />
                  </div>
                </div>
                <div className="space-y-1 max-w-md">
                  <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                    {heroGreeting}
                  </h2>
                  {firstName && suggestions?.greeting && (
                    <p className="text-xs font-medium text-twiggy-600 dark:text-twiggy-400">
                      {suggestions.greeting}
                    </p>
                  )}
                </div>

                <div className="w-full max-w-lg text-left flex items-start gap-3 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-twiggy-50/90 via-amber-50/70 to-orange-50/60 dark:from-orange-950/40 dark:via-zinc-900/90 dark:to-amber-950/30 border border-orange-200/70 dark:border-orange-500/25 shadow-sm backdrop-blur-sm">
                  <div className="w-8 h-8 rounded-xl bg-twiggy-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="space-y-0.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                    <p className="font-semibold text-zinc-900 dark:text-zinc-100">Meet Genie — your AI food assistant</p>
                    <p>
                      Tell Genie what you crave in English or Hinglish, tap the mic, or ask what&apos;s gentle for your stomach, gut, bloating, or dizziness. It finds safe dishes, respects your diet &amp; budget, blocks allergens, and always asks before placing an order.
                    </p>
                  </div>
                </div>

                {profile && (
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      Search only from:
                    </span>
                    <div className="inline-flex flex-wrap justify-center gap-1.5" role="group" aria-label="Diet search filter">
                      {(
                        [
                          { value: "general", label: "General", active: "bg-sky-600 text-white border-sky-600" },
                          { value: "veg", label: "Veg", active: "bg-emerald-600 text-white border-emerald-600" },
                          { value: "nonveg", label: "Non-Veg", active: "bg-red-600 text-white border-red-600" },
                          { value: "jain", label: "Jain", active: "bg-teal-600 text-white border-teal-600" },
                          { value: "eggetarian", label: "Eggetarian", active: "bg-amber-600 text-white border-amber-600" },
                        ] as const
                      ).map((opt) => {
                        const selected = profile.diet === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleDietChange(opt.value)}
                            aria-pressed={selected}
                            className={`text-xs font-semibold px-3.5 py-1.5 rounded-full border backdrop-blur-sm transition ${
                              selected
                                ? `${opt.active} shadow-sm`
                                : "bg-white/85 dark:bg-zinc-800/80 border-zinc-200/90 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-700"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {pastOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      sendMessage(
                        `Reorder my usual from ${pastOrders[0].restaurant_name} (${pastOrders[0].restaurant_id})`
                      )
                    }
                    className="text-xs bg-emerald-50/90 dark:bg-emerald-950/60 backdrop-blur-sm border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 px-3.5 py-2 rounded-full font-medium hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition shadow-sm"
                  >
                    Your usual from {pastOrders[0].restaurant_name}?
                  </button>
                )}

                <div className="space-y-2.5 max-w-lg w-full">
                  <div className="flex flex-wrap justify-center gap-2">
                    {(
                      suggestions?.quick_prompts || [
                        "Order something spicy under ₹300 arriving fast",
                        "Kuch light veg lunch suggest karo",
                        "A dessert under ₹150",
                        "Something nice",
                      ]
                    ).map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="text-xs bg-white/85 dark:bg-zinc-800/80 backdrop-blur-sm hover:bg-twiggy-50 dark:hover:bg-twiggy-700/20 hover:text-twiggy-700 dark:hover:text-twiggy-500 hover:border-twiggy-200 dark:hover:border-twiggy-700/50 border border-zinc-200/90 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 px-3 py-2 rounded-xl shadow-sm transition"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col items-center gap-1.5 pt-1">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700/90 dark:text-emerald-400/90">
                      <Leaf className="w-3 h-3" /> Feel Better · Everyday Care
                    </span>
                    <div className="flex flex-wrap justify-center gap-2">
                      {WELLNESS_QUICK_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => sendMessage(prompt)}
                          className="text-xs bg-emerald-50/85 dark:bg-emerald-950/55 backdrop-blur-sm hover:bg-emerald-100/90 dark:hover:bg-emerald-900/50 border border-emerald-200/90 dark:border-emerald-800/75 text-emerald-800 dark:text-emerald-200 px-3 py-1.5 rounded-full shadow-sm transition"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] space-y-2 ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                        m.role === "user"
                          ? "bg-gradient-to-br from-twiggy-500 to-twiggy-600 text-white rounded-br-md whitespace-pre-wrap shadow-sm shadow-twiggy-500/20"
                          : "bg-white/90 dark:bg-zinc-800/85 backdrop-blur-md border border-zinc-200/75 dark:border-zinc-700/70 text-zinc-900 dark:text-zinc-100 rounded-bl-md shadow-sm"
                      }`}
                    >
                      {m.role === "assistant" ? (
                        m.content ? (
                          <MarkdownMessage content={m.content} />
                        ) : sending ? (
                          <span
                            className="inline-flex items-center text-xl leading-none select-none animate-yummy-blink"
                            role="status"
                            aria-label="Preparing tasty options"
                          >
                            😋
                          </span>
                        ) : null
                      ) : (
                        m.content
                      )}
                    </div>
                    {m.step === "unavailable" && (
                      <div className="mt-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
                        <div className="space-y-0.5">
                          <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                            Not Available Right Now
                          </p>
                          {m.unavailableMessage && (
                            <p className="text-[11px] text-amber-800 dark:text-amber-300">{m.unavailableMessage}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={sending || Boolean(handledUnavailableIds[m.id])}
                            onClick={() => handleOrderAgain(m.id)}
                            className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition disabled:opacity-50"
                          >
                            New Order
                          </button>
                          <button
                            type="button"
                            disabled={sending || Boolean(handledUnavailableIds[m.id])}
                            onClick={() => handleTryAgainLater(m.id)}
                            className="bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 border border-zinc-300 dark:border-zinc-600 text-zinc-700 dark:text-zinc-200 text-xs font-semibold px-3.5 py-2 rounded-xl transition disabled:opacity-50"
                          >
                            Try Again Later
                          </button>
                        </div>
                      </div>
                    )}
                    {m.choices && m.choices.length > 0 && (
                      <DishChoicesCard
                        choices={m.choices}
                        cart={cart}
                        inlineCart={Boolean(m.inlineCart)}
                        addingDishId={addingDishId}
                        updatingDishId={updatingDishId}
                        addedDishIds={addedDishIds}
                        onAddToCart={handleAddChoiceToCart}
                        onUpdateQty={handleUpdateQty}
                        onProceedToPayment={handleProceedToPayment}
                        onReconsider={handleReconsiderChoice}
                        disabled={sending || preparingPayment}
                      />
                    )}
                    {m.cartStep && !m.preview && !m.order && (
                      <CartStepCard
                        cart={m.cartStep}
                        loadingPreview={preparingPayment}
                        distanceAcknowledged={Boolean(
                          m.cartStep.restaurants?.length
                            ? m.cartStep.restaurants.every((r) => !r.is_far || farAcknowledgedRestIds[r.id])
                            : m.cartStep.restaurant?.id && farAcknowledgedRestIds[m.cartStep.restaurant.id]
                        )}
                        onProceedToPayment={handleProceedToPayment}
                        onDeliverAnywayAndPay={handleDeliverAnywayAndPay}
                        onReconsider={handleReconsiderChoice}
                        onUpdateQty={handleUpdateQty}
                        updatingDishId={updatingDishId}
                        disabled={sending}
                      />
                    )}
                    {m.preview && (
                      <PreviewCard
                        preview={m.preview}
                        placing={placingOrder}
                        confirmed={Boolean(confirmedPreviews[m.preview.confirmation_id])}
                        initialDistanceAck={Boolean(
                          m.preview.restaurants?.length
                            ? m.preview.restaurants.every((r) => !r.is_far || farAcknowledgedRestIds[r.id])
                            : m.preview.restaurant?.id && farAcknowledgedRestIds[m.preview.restaurant.id]
                        )}
                        onConfirm={handleConfirmPreview}
                        onReconsider={handleReconsiderChoice}
                        onIncreaseBudget={handleBudgetUpdate}
                        onEdit={() => setInput("Swap the item or make it two")}
                      />
                    )}
                    {m.order && (
                      <OrderTracker
                        order={m.order}
                        onCancel={handleCancelOrder}
                        cancelling={cancellingOrder}
                        existingFeedback={feedbackByOrderId[m.order.order_id] || null}
                        onFeedbackSubmitted={handleFeedbackSubmitted}
                      />
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (voice.listening) voice.stopListening();
              sendMessage(input);
            }}
            className="relative z-20 border-t border-zinc-200/70 dark:border-zinc-800/80 p-3 flex items-center gap-2 bg-white/75 dark:bg-zinc-900/75 backdrop-blur-md"
          >
            {voice.isSupported && (
              <button
                type="button"
                onClick={voice.toggleListening}
                className={`p-2.5 rounded-xl border transition shrink-0 ${
                  voice.listening
                    ? "bg-red-500 border-red-500 text-white animate-pulse"
                    : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                }`}
                title="Voice order (English/Hinglish)"
              >
                {voice.listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
            <input
              ref={chatInputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder={
                voice.listening
                  ? "Listening... speak now, then review and click Send"
                  : 'Try: "feeling bloated, what to eat?" or "spicy veg under ₹300"...'
              }
              className="flex-1 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send response"
              title="Send response"
              className="bg-twiggy-500 hover:bg-twiggy-600 text-white px-4 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-semibold transition disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>

        {/* Right Side Panels */}
        <aside className="lg:col-span-5 flex flex-col gap-4 min-h-0">
          <div className="h-[46%] min-h-[200px]">
            <HealthFactsPanel onAskGenie={(prompt) => sendMessage(prompt)} />
          </div>
          <div className="flex-1 min-h-[220px]">
            <CartPanel
              cart={cart}
              activeOrder={activeOrder}
              activeOrderFeedback={
                activeOrder ? feedbackByOrderId[activeOrder.order_id] || null : null
              }
              onFeedbackSubmitted={handleFeedbackSubmitted}
              onUpdateQty={handleUpdateQty}
              updatingDishId={updatingDishId}
              onClear={handleClearCart}
              onCreateGroup={handleCreateGroup}
              onCancelOrder={handleCancelOrder}
              onProceedToPayment={handleProceedToPayment}
              onDeliverAnywayAndPay={handleDeliverAnywayAndPay}
              onReconsider={handleReconsiderChoice}
              onIncreaseBudget={handleBudgetUpdate}
              distanceAcknowledged={Boolean(
                cart?.restaurants?.length
                  ? cart.restaurants.every((r) => !r.is_far || farAcknowledgedRestIds[r.id])
                  : cart?.restaurant?.id && farAcknowledgedRestIds[cart.restaurant.id]
              )}
              preparingPayment={preparingPayment}
              cancellingOrder={cancellingOrder}
            />
          </div>
        </aside>
      </main>

      {/* First-time login default settings modal */}
      {profile && profile.onboarding_completed === false && (
        <DefaultSettingsModal
          profile={profile}
          onComplete={(updated) => {
            setProfile(updated);
            getCart().then(setCart).catch(() => {});
            getSuggestions().then((s) => s && setSuggestions(s)).catch(() => {});
          }}
        />
      )}

      {/* Group Order Link Modal */}
      {groupLink && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-5 max-w-md w-full space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-zinc-900 dark:text-zinc-100">Share Group Order Link</h3>
              <button onClick={() => setGroupLink(null)} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Send this link to friends so they can add dishes from the same restaurant. Unsafe items for your profile are flagged when merging!
            </p>
            <div className="flex gap-2">
              <input
                readOnly
                value={groupLink}
                className="flex-1 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 rounded-xl px-3 py-2 font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(groupLink);
                  setCopiedLink(true);
                }}
                className="bg-twiggy-500 text-white px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? "Copied" : "Copy"}
              </button>
            </div>
            <Link
              href={groupLink.replace(typeof window !== "undefined" ? window.location.origin : "", "")}
              className="block text-center text-xs font-semibold text-twiggy-600 dark:text-twiggy-500 hover:underline pt-1"
            >
              Open Group Room →
            </Link>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showChangePasswordModal && (
        <ChangePasswordModal onClose={() => setShowChangePasswordModal(false)} />
      )}

      {/* Feedback Modal */}
      {showFeedbackModal && <FeedbackModal onClose={() => setShowFeedbackModal(false)} />}

      {/* Different Restaurant Confirmation Modal */}
      {pendingMultiRestaurant && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="multi-restaurant-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3
                  id="multi-restaurant-title"
                  className="text-sm font-bold text-zinc-900 dark:text-zinc-100"
                >
                  Order from different restaurants?
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  <strong>{pendingMultiRestaurant.dishName}</strong> is from{" "}
                  <strong>{pendingMultiRestaurant.restaurantName}</strong>, which is a different
                  restaurant from <strong>{pendingMultiRestaurant.currentRestaurantName}</strong> in
                  your cart. Are you sure you want to order from different restaurants at once?
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 justify-end">
              <button
                type="button"
                onClick={handleConfirmMultiRestaurantNo}
                className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition"
              >
                No
              </button>
              <button
                type="button"
                onClick={handleConfirmMultiRestaurantYes}
                className="px-5 py-2 rounded-xl bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold transition"
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MCP Tool Trace Slide-Over Menu */}
      {showToolTraceDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          onClick={() => setShowToolTraceDrawer(false)}
          role="dialog"
          aria-modal="true"
          aria-label="MCP Tool Trace"
        >
          <div
            className="w-full max-w-md h-full p-3 sm:p-4 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <ToolTracePanel
              traces={traces}
              onClose={() => setShowToolTraceDrawer(false)}
            />
          </div>
        </div>
      )}

      {/* Help & Support Modal */}
      {showHelpModal && (
        <HelpModal
          profile={profile}
          recentOrders={pastOrders}
          onClose={() => setShowHelpModal(false)}
        />
      )}
    </div>
  );
}
