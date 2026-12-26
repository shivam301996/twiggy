"use client";

import Link from "next/link";
import { AlertTriangle, CreditCard, History, MapPin, Minus, Plus, ShoppingBag, Trash2, Users } from "lucide-react";
import { formatEta } from "@/lib/format";
import type { CartData, OrderData } from "@/lib/types";
import { OrderTracker } from "./OrderTracker";

export function CartPanel({
  cart,
  activeOrder,
  recentOrders = [],
  onUpdateQty,
  updatingDishId = null,
  onClear,
  onCreateGroup,
  onCancelOrder,
  onProceedToPayment,
  onReconsider,
  onDeliverAnywayAndPay,
  onIncreaseBudget,
  distanceAcknowledged = false,
  preparingPayment,
  cancellingOrder,
}: {
  cart: CartData | null;
  activeOrder: OrderData | null;
  recentOrders?: OrderData[];
  onUpdateQty: (dishId: string, qty: number) => void;
  updatingDishId?: string | null;
  onClear: () => void;
  onCreateGroup: (restaurantId: string) => void;
  onCancelOrder: (orderId: string) => void;
  onProceedToPayment: () => void;
  onReconsider: (restaurantName: string, distanceKm: number) => void;
  onDeliverAnywayAndPay?: (restaurantId: string) => void;
  onIncreaseBudget?: (newBudget: number) => void;
  distanceAcknowledged?: boolean;
  preparingPayment?: boolean;
  cancellingOrder: boolean;
}) {
  const hasItems = Boolean(cart && cart.items.length > 0);
  const isFar = Boolean(cart?.restaurant && (cart.restaurant.is_far || cart.restaurant.distance_km > 10));
  const showDistancePrompt = isFar && !distanceAcknowledged;
  const budgetPct =
    cart && cart.default_budget > 0
      ? Math.min(100, Math.round((cart.total / cart.default_budget) * 100))
      : 0;

  return (
    <div className="flex flex-col h-full bg-white border border-zinc-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 bg-zinc-50/70">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-twiggy-500" />
          <h2 className="text-sm font-semibold text-zinc-900">Live Cart &amp; Tracker</h2>
        </div>
        {hasItems && (
          <button
            type="button"
            onClick={onClear}
            className="text-[11px] text-zinc-500 hover:text-red-600 flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" /> Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {hasItems && cart ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-zinc-900">{cart.restaurant?.name}</p>
                <p className="text-[11px] text-zinc-500 flex items-center gap-1.5 flex-wrap">
                  <span>ETA ~{formatEta(cart.estimated_eta_mins)}</span>
                  <span>·</span>
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      isFar ? "text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded font-semibold" : ""
                    }`}
                  >
                    <MapPin className={`w-3 h-3 ${isFar ? "text-amber-700" : "text-zinc-400"}`} />
                    {cart.restaurant?.distance_km} km{isFar ? (distanceAcknowledged ? " · confirmed" : " (>10 km)") : ""}
                  </span>
                </p>
              </div>
              {cart.restaurant && (
                <button
                  type="button"
                  onClick={() => onCreateGroup(cart.restaurant!.id)}
                  className="text-[11px] font-medium text-twiggy-600 bg-twiggy-50 hover:bg-twiggy-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1"
                >
                  <Users className="w-3 h-3" /> Group Link
                </button>
              )}
            </div>

            <div className="divide-y divide-zinc-100 border border-zinc-100 rounded-xl overflow-hidden">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="p-2.5 flex items-center justify-between gap-2 bg-white">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 truncate">{item.name}</p>
                    <p className="text-[11px] text-zinc-500">
                      ₹{item.unit_price} ·{" "}
                      <span className={item.veg_type === "veg" ? "text-emerald-600" : item.veg_type === "egg" ? "text-amber-600" : "text-red-600"}>
                        {item.jain_friendly ? "Jain" : item.veg_type}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label={`Quantity for ${item.name}`}>
                    <button
                      type="button"
                      aria-label={`Remove one ${item.name}`}
                      disabled={updatingDishId === item.dish_id}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                      className="w-6 h-6 rounded-lg border border-zinc-200 flex items-center justify-center hover:bg-zinc-50 disabled:opacity-50"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-xs font-semibold min-w-[1.25rem] text-center tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Add one ${item.name}`}
                      disabled={updatingDishId === item.dish_id}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                      className="w-6 h-6 rounded-lg border border-zinc-200 flex items-center justify-center hover:bg-zinc-50 disabled:opacity-50"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Budget Meter */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <span>Budget: ₹{cart.default_budget}</span>
                  {onIncreaseBudget && (
                    <button
                      type="button"
                      onClick={() => {
                        const suggested = Math.min(
                          50000,
                          Math.max(cart.default_budget + 500, Math.ceil((cart.total + 100) / 100) * 100)
                        );
                        onIncreaseBudget(suggested);
                      }}
                      className="text-[10px] font-semibold text-twiggy-600 hover:text-twiggy-700 hover:underline"
                    >
                      + Increase
                    </button>
                  )}
                </span>
                <span className={cart.budget_exceeded ? "text-amber-700 font-semibold" : "text-emerald-700"}>
                  ₹{cart.total} ({budgetPct}%)
                </span>
              </div>
              <div className="h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    cart.requires_high_value_ack
                      ? "bg-red-500"
                      : cart.budget_exceeded
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
              {cart.budget_exceeded && onIncreaseBudget && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                  <span>Over budget by ₹{cart.total - cart.default_budget}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(
                        50000,
                        Math.max(cart.default_budget + 500, Math.ceil((cart.total + 200) / 100) * 100)
                      );
                      onIncreaseBudget(next);
                    }}
                    className="font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 px-2 py-0.5 rounded-md shrink-0"
                  >
                    Raise to ₹{Math.min(50000, Math.max(cart.default_budget + 500, Math.ceil((cart.total + 200) / 100) * 100))}
                  </button>
                </div>
              )}
            </div>

            {showDistancePrompt && cart.restaurant && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-2.5 space-y-2">
                <div className="flex items-start gap-1.5 text-[11px] text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" />
                  <span>
                    <strong>Above 10 km ({cart.restaurant.distance_km} km):</strong> Reconsider your choice or
                    order it anyway.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onReconsider(cart.restaurant!.name, cart.restaurant!.distance_km)}
                  className="text-[11px] font-semibold text-amber-900 bg-white hover:bg-amber-100 border border-amber-400 px-2.5 py-1 rounded-lg transition"
                >
                  Reconsider choice
                </button>
              </div>
            )}

            {cart.items.some((i) => i.safe_for_user === false) && (
              <div className="flex items-start gap-1.5 text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-xl p-2">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-red-600" />
                <span>Some items in your cart don&apos;t match your current diet or allergen settings. Remove them before checkout.</span>
              </div>
            )}

            {cart.requires_high_value_ack && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>Total exceeds ₹2,000 — explicit re-confirmation required before ordering.</span>
              </div>
            )}

            <div className="text-xs space-y-1 pt-1 border-t border-zinc-100">
              <div className="flex justify-between text-zinc-500">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-zinc-500">
                <span>GST &amp; Delivery</span>
                <span>₹{cart.taxes + cart.delivery_fee}</span>
              </div>
              <div className="flex justify-between font-bold text-zinc-900 text-sm">
                <span>Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={preparingPayment}
              onClick={() => {
                if (showDistancePrompt && onDeliverAnywayAndPay && cart.restaurant) {
                  onDeliverAnywayAndPay(cart.restaurant.id);
                } else {
                  onProceedToPayment();
                }
              }}
              className={`w-full text-white text-xs font-semibold py-2.5 px-4 rounded-xl inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 ${
                showDistancePrompt ? "bg-amber-600 hover:bg-amber-700" : "bg-twiggy-500 hover:bg-twiggy-600"
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              {preparingPayment
                ? "Preparing payment..."
                : showDistancePrompt
                ? `Order it anyway · Payment (₹${cart.total})`
                : `Proceed to Payment · ₹${cart.total}`}
            </button>
          </div>
        ) : (
          <div className="text-center py-6 text-xs text-zinc-400">
            Your cart is empty. Ask Genie for something tasty!
          </div>
        )}

        {activeOrder && (
          <div className="pt-2 border-t border-zinc-100 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
              Active Order (Live SSE)
            </div>
            <OrderTracker
              order={activeOrder}
              onCancel={onCancelOrder}
              cancelling={cancellingOrder}
            />
          </div>
        )}

        {recentOrders.length > 0 && (
          <div className="pt-2 border-t border-zinc-100 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wide text-zinc-400 inline-flex items-center gap-1">
                <History className="w-3 h-3" />
                Order History ({recentOrders.length})
              </span>
              <Link href="/orders" className="font-semibold text-twiggy-600 hover:underline">
                View all →
              </Link>
            </div>
            <div className="space-y-1.5">
              {recentOrders.slice(0, 3).map((ord) => (
                <Link
                  key={ord.order_id}
                  href="/orders"
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-zinc-100 bg-zinc-50/70 hover:bg-zinc-100/70 transition text-[11px]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-zinc-800 truncate">{ord.restaurant_name}</p>
                    <p className="text-[10px] text-zinc-500">
                      {ord.order_id} · ₹{ord.total}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                      ord.status === "CANCELLED"
                        ? "bg-red-100 text-red-700"
                        : ord.status === "DELIVERED"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-twiggy-100 text-twiggy-700"
                    }`}
                  >
                    {ord.status.replaceAll("_", " ")}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
