"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CloudSun,
  History,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  Volume2,
  VolumeX,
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
  getCart,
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
  type OrderData,
  type PreviewData,
  type SuggestionsData,
  type ToolTraceEntry,
  type UserProfile,
} from "@/lib/types";
import { useVoiceOrder } from "@/hooks/useVoiceOrder";
import { ToolTracePanel } from "@/components/ToolTracePanel";
import { CartPanel } from "@/components/CartPanel";
import { CartStepCard } from "@/components/CartStepCard";
import { DishChoicesCard } from "@/components/DishChoicesCard";
import { PreviewCard } from "@/components/PreviewCard";
import { OrderTracker } from "@/components/OrderTracker";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { DefaultSettingsModal } from "@/components/DefaultSettingsModal";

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
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  const sendMessageRef = useRef<(text: string) => void>(() => {});
  const voice = useVoiceOrder((transcript) => {
    setInput(transcript);
    sendMessageRef.current(transcript);
  });

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    (async () => {
      try {
        const [p, c, o, s] = await Promise.all([
          getProfile(),
          getCart(),
          getOrders(),
          getSuggestions().catch(() => null),
        ]);
        setProfile(p);
        setCart(c);
        setPastOrders(o.orders || []);
        const latestActive = (o.orders || []).find(
          (x) => x.status !== "DELIVERED" && x.status !== "CANCELLED"
        );
        if (latestActive) setActiveOrder(latestActive);
        if (s) setSuggestions(s);
      } catch {
        clearStoredToken();
        router.replace("/login");
      }
    })();
  }, [router]);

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
        setActiveOrder(updated);
        upsertOrderHistory(updated);
        setMessages((prev) =>
          prev.map((m) =>
            m.order && m.order.order_id === updated.order_id ? { ...m, order: updated } : m
          )
        );
        if (updated.status === "DELIVERED" || updated.status === "CANCELLED") {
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

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending) return;
      setInput("");
      setSending(true);

      const userTurn: ChatTurn = { id: `u_${Date.now()}`, role: "user", content: text };
      const assistantId = `a_${Date.now()}`;
      const historyPayload = messages.map((m) => ({ role: m.role, content: m.content }));
      let turnCart: CartData | null = null;
      let turnHasPreview = false;
      let turnHasOrder = false;

      setMessages((prev) => [...prev, userTurn, { id: assistantId, role: "assistant", content: "" }]);

      try {
        await streamSSEPost(
          "/api/chat/stream",
          { message: text, history: historyPayload },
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
              } else if (eventName === "choices") {
                const d = data as { choices: DishChoice[] };
                if (d.choices?.length) {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId ? { ...m, choices: d.choices, step: "choose_dish" } : m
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
                          unavailableMessage: d.detail || d.message || "Not available now — try again later.",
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
                setActiveOrder(ord);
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
    [messages, sending, voice]
  );

  sendMessageRef.current = sendMessage;

  async function handleAddChoiceToCart(choice: DishChoice, deliverAnyway = false) {
    setAddingDishId(choice.dish_id);
    try {
      let updated: CartData;
      try {
        updated = await addToCart(choice.dish_id, 1, false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not add item to cart";
        if (msg.toLowerCase().includes("currently has items from")) {
          const ok = window.confirm(`${msg}\n\nReplace your current cart with ${choice.restaurant_name}?`);
          if (!ok) return;
          updated = await addToCart(choice.dish_id, 1, true);
          setAddedDishIds({});
        } else {
          throw err;
        }
      }

      setCart(updated);
      setAddedDishIds((prev) => ({ ...prev, [choice.dish_id]: true }));
      if (deliverAnyway) {
        setFarAcknowledgedRestIds((prev) => ({ ...prev, [choice.restaurant_id]: true }));
      }
      const isFar = Boolean(choice.is_far || choice.distance_km > 10);
      setMessages((prev) => [
        ...prev,
        {
          id: `u_add_${Date.now()}`,
          role: "user",
          content: isFar
            ? `Order it anyway — add ${choice.dish_name} from ${choice.restaurant_name}`
            : `Add ${choice.dish_name} to cart`,
        },
        {
          id: `a_add_${Date.now()}`,
          role: "assistant",
          content: isFar
            ? `Added **${choice.dish_name}** from **${choice.restaurant_name}** (${choice.distance_km} km away — over 10 km) to your cart. Ready to proceed to payment, or would you like to reconsider?`
            : `Added **${choice.dish_name}** from **${choice.restaurant_name}** to your cart (total ₹${updated.total}). Ready to proceed to payment?`,
          cartStep: updated,
          step: "cart_ready",
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not add item to cart";
      const lowMsg = msg.toLowerCase();
      if (lowMsg.includes("closed") || lowMsg.includes("not found") || lowMsg.includes("unavailable")) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_unavail_${Date.now()}`,
            role: "assistant",
            content: "Not available now — try again later.",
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
  }

  async function handleProceedToPayment() {
    if (preparingPayment) return;
    setPreparingPayment(true);
    try {
      const preview = await previewOrderDirect();
      const restName = preview.restaurant?.name || "restaurant";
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
          content: `Here's your final bill from **${restName}** (₹${preview.total}). Review and confirm payment below to place your order.`,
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
      { id: `u_again_${Date.now()}`, role: "user", content: "Order Again" },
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

  async function handleConfirmPreview(preview: PreviewData, highValueAck: boolean) {
    setPlacingOrder(true);
    try {
      const order = await placeOrderDirect(preview.confirmation_id, highValueAck);
      setConfirmedPreviews((prev) => ({ ...prev, [preview.confirmation_id]: true }));
      setAddedDishIds({});
      setFarAcknowledgedRestIds({});
      setActiveOrder(order);
      upsertOrderHistory(order);
      const [freshCart, freshOrders] = await Promise.all([
        getCart(),
        getOrders().catch(() => null),
      ]);
      setCart(freshCart);
      if (freshOrders) setPastOrders(freshOrders.orders || []);
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: "assistant",
          content: `Order **${order.order_id}** placed with ${order.restaurant_name} for ₹${order.total}! Tracking live updates below.`,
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

  async function handleCancelOrder(orderId: string) {
    setCancellingOrder(true);
    try {
      const updated = await cancelOrder(orderId);
      setActiveOrder(updated);
      upsertOrderHistory(updated);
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
    setFarAcknowledgedRestIds((prev) => ({ ...prev, [restaurantId]: true }));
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

  return (
    <div className="h-screen flex flex-col bg-[#FAF9F6] overflow-hidden">
      {/* Header */}
      <header className="min-h-[4rem] py-2 bg-white border-b border-zinc-200 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="leading-none flex items-baseline gap-1.5">
                <span className="font-brand italic font-black text-xl sm:text-2xl tracking-[-0.02em] bg-gradient-to-r from-twiggy-700 via-twiggy-500 to-amber-500 bg-clip-text text-transparent pr-0.5">
                  Genie
                </span>
                <span className="text-xs sm:text-sm font-medium text-zinc-500">
                  by <span className="font-bold text-zinc-900">Twiggy</span>
                </span>
              </h1>
              {suggestions && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 px-2 py-0.5 rounded-full">
                  <CloudSun className="w-3 h-3" /> {suggestions.weather.temperature_c}°C · {suggestions.time_period}
                </span>
              )}
            </div>
            <p className="inline-flex items-center gap-2 mt-1">
              <span className="h-[1px] w-4 bg-gradient-to-r from-twiggy-500/70 to-transparent rounded-full" />
              <span className="font-brand italic font-medium text-xs tracking-[0.04em] bg-gradient-to-r from-twiggy-600 to-amber-600 bg-clip-text text-transparent">
                Your own food companion
              </span>
              <span className="h-[1px] w-4 bg-gradient-to-l from-amber-500/70 to-transparent rounded-full" />
            </p>
            {profile && (
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 flex-wrap mt-0.5">
                <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                <select
                  aria-label="Select diet preference"
                  value={profile.diet}
                  onChange={(e) => handleDietChange(e.target.value as DietType)}
                  className={`bg-transparent text-[10px] font-semibold uppercase focus:outline-none cursor-pointer ${
                    profile.diet === "nonveg"
                      ? "text-red-700"
                      : profile.diet === "eggetarian"
                      ? "text-amber-700"
                      : "text-emerald-700"
                  }`}
                >
                  <option value="veg" className="text-zinc-900">Veg</option>
                  <option value="nonveg" className="text-zinc-900">Non-Veg</option>
                  <option value="jain" className="text-zinc-900">Jain</option>
                  <option value="eggetarian" className="text-zinc-900">Eggetarian</option>
                </select>
                <span>·</span>
                <label className="inline-flex items-center gap-0.5 text-zinc-700 font-medium">
                  <MapPin className="w-3 h-3 text-twiggy-500 shrink-0" />
                  <select
                    aria-label="Select delivery city"
                    value={profile.city}
                    onChange={(e) => handleCityChange(e.target.value)}
                    className="bg-transparent text-[10px] font-medium text-zinc-700 focus:outline-none cursor-pointer hover:text-twiggy-600"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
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
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-zinc-700 hover:text-twiggy-600 cursor-pointer"
                  >
                    ₹{profile.default_budget}
                    <span className="text-twiggy-500 ml-0.5">+</span>
                  </button>
                  {editingBudget && (
                    <div className="fixed left-4 sm:left-44 top-[4.5rem] z-50 w-60 bg-white border border-zinc-200 rounded-2xl shadow-xl p-3 space-y-2.5 text-xs whitespace-normal">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-900">Adjust budget (₹)</span>
                        <button
                          type="button"
                          onClick={() => setEditingBudget(false)}
                          className="text-zinc-400 hover:text-zinc-700"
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
                            className="text-[11px] font-semibold bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 px-2 py-1 rounded-lg"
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
                          className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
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
                    <span className="text-red-600 font-medium">No {profile.allergens.join(", ")}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title={voice.ttsEnabled ? "Mute Genie voice" : "Enable Genie voice replies"}
            onClick={() => voice.setTtsEnabled(!voice.ttsEnabled)}
            className={`p-2 rounded-lg border text-xs transition ${
              voice.ttsEnabled ? "bg-twiggy-50 border-twiggy-200 text-twiggy-600" : "border-zinc-200 text-zinc-500 hover:bg-zinc-50"
            }`}
          >
            {voice.ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <Link
            href="/orders"
            className="relative p-2 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
            title={`Order history (${pastOrders.length})`}
          >
            <History className="w-4 h-4" />
            {pastOrders.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-twiggy-500 text-white text-[9px] font-bold flex items-center justify-center">
                {pastOrders.length}
              </span>
            )}
          </Link>
          <Link href="/profile" className="p-2 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50" title="Profile & MCP Token">
            <User className="w-4 h-4" />
          </Link>
          <button onClick={handleLogout} className="p-2 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-red-50 hover:text-red-600" title="Log out">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Panel Grid */}
      <main className="flex-1 min-h-0 p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1600px] w-full mx-auto">
        {/* Chat Column */}
        <section className="lg:col-span-7 flex flex-col min-h-0 bg-white border border-zinc-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-5">
                <div className="w-12 h-12 rounded-2xl bg-twiggy-50 text-twiggy-500 flex items-center justify-center">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h2 className="text-lg font-bold text-zinc-900">
                    {suggestions?.greeting || "What are you craving today?"}
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Say hi, chat about your day, or ask for food in English or Hinglish (or tap the mic).
                  </p>
                </div>

                {profile && (
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="text-[11px] font-medium text-zinc-500">
                      Search only from:
                    </span>
                    <div className="inline-flex flex-wrap justify-center gap-1.5" role="group" aria-label="Diet search filter">
                      {(
                        [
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
                            className={`text-xs font-semibold px-3.5 py-1.5 rounded-full border transition ${
                              selected
                                ? `${opt.active} shadow-sm`
                                : "bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50"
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
                    className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2 rounded-full font-medium hover:bg-emerald-100 transition"
                  >
                    Your usual from {pastOrders[0].restaurant_name}?
                  </button>
                )}

                <div className="flex flex-wrap justify-center gap-2 max-w-lg">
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
                      className="text-xs bg-zinc-50 hover:bg-twiggy-50 hover:text-twiggy-700 hover:border-twiggy-200 border border-zinc-200 text-zinc-700 px-3 py-2 rounded-xl transition"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] space-y-2 ${m.role === "user" ? "items-end" : "items-start"}`}>
                    <div
                      className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                        m.role === "user"
                          ? "bg-twiggy-500 text-white rounded-br-md whitespace-pre-wrap"
                          : "bg-zinc-100 text-zinc-900 rounded-bl-md"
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
                      <div className="mt-2 bg-amber-50 border border-amber-300 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
                        <div className="space-y-0.5">
                          <p className="text-xs font-bold text-amber-900">
                            Not available now — try again later
                          </p>
                          {m.unavailableMessage && (
                            <p className="text-[11px] text-amber-800">{m.unavailableMessage}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={sending || Boolean(handledUnavailableIds[m.id])}
                            onClick={() => handleOrderAgain(m.id)}
                            className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold px-3.5 py-2 rounded-xl transition disabled:opacity-50"
                          >
                            Order Again
                          </button>
                          <button
                            type="button"
                            disabled={sending || Boolean(handledUnavailableIds[m.id])}
                            onClick={() => handleTryAgainLater(m.id)}
                            className="bg-white hover:bg-zinc-50 border border-zinc-300 text-zinc-700 text-xs font-semibold px-3.5 py-2 rounded-xl transition disabled:opacity-50"
                          >
                            Try Again Later
                          </button>
                        </div>
                      </div>
                    )}
                    {m.choices && m.choices.length > 0 && (
                      <DishChoicesCard
                        choices={m.choices}
                        addingDishId={addingDishId}
                        addedDishIds={addedDishIds}
                        onAddToCart={handleAddChoiceToCart}
                        onReconsider={handleReconsiderChoice}
                        disabled={sending || preparingPayment}
                      />
                    )}
                    {m.cartStep && !m.preview && !m.order && (
                      <CartStepCard
                        cart={m.cartStep}
                        loadingPreview={preparingPayment}
                        distanceAcknowledged={Boolean(
                          m.cartStep.restaurant?.id && farAcknowledgedRestIds[m.cartStep.restaurant.id]
                        )}
                        onProceedToPayment={handleProceedToPayment}
                        onDeliverAnywayAndPay={handleDeliverAnywayAndPay}
                        onReconsider={handleReconsiderChoice}
                        onAddMore={() => setInput("Add one more item or change quantity")}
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
                          m.preview.restaurant?.id && farAcknowledgedRestIds[m.preview.restaurant.id]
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
              sendMessage(input);
            }}
            className="border-t border-zinc-100 p-3 flex items-center gap-2 bg-zinc-50/50"
          >
            {voice.isSupported && (
              <button
                type="button"
                onClick={voice.toggleListening}
                className={`p-2.5 rounded-xl border transition shrink-0 ${
                  voice.listening
                    ? "bg-red-500 border-red-500 text-white animate-pulse"
                    : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-100"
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
              placeholder='Try: "spicy veg under ₹300" or "make it two" or "kuch teekha bhejo"...'
              className="flex-1 bg-white border border-zinc-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-twiggy-500/30 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="bg-twiggy-500 hover:bg-twiggy-600 text-white px-4 py-2.5 rounded-xl flex items-center gap-1.5 text-sm font-semibold transition disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>

        {/* Right Side Panels */}
        <aside className="lg:col-span-5 flex flex-col gap-4 min-h-0">
          <div className="h-[46%] min-h-[200px]">
            <ToolTracePanel traces={traces} />
          </div>
          <div className="flex-1 min-h-[220px]">
            <CartPanel
              cart={cart}
              activeOrder={activeOrder}
              recentOrders={pastOrders}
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
                cart?.restaurant?.id && farAcknowledgedRestIds[cart.restaurant.id]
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
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-zinc-900">Share Group Order Link</h3>
              <button onClick={() => setGroupLink(null)} className="text-zinc-400 hover:text-zinc-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              Send this link to friends so they can add dishes from the same restaurant. Unsafe items for your profile are flagged when merging!
            </p>
            <div className="flex gap-2">
              <input
                readOnly
                value={groupLink}
                className="flex-1 text-xs bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 font-mono"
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
              className="block text-center text-xs font-semibold text-twiggy-600 hover:underline pt-1"
            >
              Open Group Room →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
