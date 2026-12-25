"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CloudSun,
  History,
  LogOut,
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
  streamSSEPost,
  updateCartQty,
} from "@/lib/api";
import type {
  CartData,
  ChatTurn,
  OrderData,
  PreviewData,
  SuggestionsData,
  ToolTraceEntry,
  UserProfile,
} from "@/lib/types";
import { useVoiceOrder } from "@/hooks/useVoiceOrder";
import { ToolTracePanel } from "@/components/ToolTracePanel";
import { CartPanel } from "@/components/CartPanel";
import { PreviewCard } from "@/components/PreviewCard";
import { OrderTracker } from "@/components/OrderTracker";
import { MarkdownMessage } from "@/components/MarkdownMessage";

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
  const [confirmedPreviews, setConfirmedPreviews] = useState<Record<string, boolean>>({});
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [groupLink, setGroupLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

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
  }, [activeOrder?.order_id, activeOrder?.status]);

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
                setCart(data as CartData);
              } else if (eventName === "preview") {
                const prevData = data as PreviewData;
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, preview: prevData } : m))
                );
              } else if (eventName === "order_update") {
                const ord = data as OrderData;
                setActiveOrder(ord);
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, order: ord } : m))
                );
                getCart().then(setCart).catch(() => {});
              } else if (eventName === "done") {
                const d = data as { text: string };
                if (d.text) voice.speak(d.text);
                getCart().then(setCart).catch(() => {});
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

  async function handleConfirmPreview(preview: PreviewData, highValueAck: boolean) {
    setPlacingOrder(true);
    try {
      const order = await placeOrderDirect(preview.confirmation_id, highValueAck);
      setConfirmedPreviews((prev) => ({ ...prev, [preview.confirmation_id]: true }));
      setActiveOrder(order);
      setCart(await getCart());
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
    try {
      const updated = await updateCartQty(dishId, qty);
      setCart(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Update failed");
    }
  }

  async function handleClearCart() {
    setCart(await clearCart());
  }

  async function handleCancelOrder(orderId: string) {
    setCancellingOrder(true);
    try {
      const updated = await cancelOrder(orderId);
      setActiveOrder(updated);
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

  function handleLogout() {
    clearStoredToken();
    router.push("/login");
  }

  return (
    <div className="h-screen flex flex-col bg-[#FAF9F6] overflow-hidden">
      {/* Header */}
      <header className="h-14 bg-white border-b border-zinc-200 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-twiggy-500 flex items-center justify-center text-white font-bold text-sm">
            T
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-zinc-900">Twiggy &amp; Genie</span>
              {suggestions && (
                <span className="hidden md:inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 px-2 py-0.5 rounded-full">
                  <CloudSun className="w-3 h-3" /> {suggestions.weather.temperature_c}°C · {suggestions.time_period}
                </span>
              )}
            </div>
            {profile && (
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 truncate">
                <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="uppercase font-semibold text-emerald-700">{profile.diet}</span>
                <span>·</span>
                <span>{profile.city}</span>
                <span>·</span>
                <span>₹{profile.default_budget}</span>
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
          <Link href="/orders" className="p-2 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50" title="Order history">
            <History className="w-4 h-4" />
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
                    Talk in English or Hinglish (or tap the mic). Every action goes through{" "}
                    <code className="bg-zinc-100 px-1 rounded">/mcp</code> with deterministic guardrails.
                  </p>
                </div>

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
                          <span className="text-zinc-500 italic">Thinking...</span>
                        ) : null
                      ) : (
                        m.content
                      )}
                    </div>
                    {m.preview && (
                      <PreviewCard
                        preview={m.preview}
                        placing={placingOrder}
                        confirmed={Boolean(confirmedPreviews[m.preview.confirmation_id])}
                        onConfirm={handleConfirmPreview}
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
              onUpdateQty={handleUpdateQty}
              onClear={handleClearCart}
              onCreateGroup={handleCreateGroup}
              onCancelOrder={handleCancelOrder}
              cancellingOrder={cancellingOrder}
            />
          </div>
        </aside>
      </main>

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
