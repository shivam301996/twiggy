"use client";

import { AlertTriangle, CreditCard, MapPin, Minus, Plus, ShoppingBag, Trash2, Users } from "lucide-react";
import { formatEta, formatInr, splitGst } from "@/lib/format";
import type { CartData, FeedbackItem, OrderData } from "@/lib/types";
import { OrderTracker } from "./OrderTracker";

export function CartPanel({
  cart,
  activeOrder,
  activeOrderFeedback = null,
  onFeedbackSubmitted,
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
  activeOrderFeedback?: FeedbackItem | null;
  onFeedbackSubmitted?: (orderId: string, fb: FeedbackItem) => void;
  onUpdateQty: (dishId: string, qty: number) => void;
  updatingDishId?: string | null;
  onClear: () => void;
  onCreateGroup: (restaurantId: string) => void;
  onCancelOrder: (orderId: string, reason?: string) => void | Promise<unknown>;
  onProceedToPayment: () => void;
  onReconsider: (restaurantName: string, distanceKm: number) => void;
  onDeliverAnywayAndPay?: (restaurantId: string) => void;
  onIncreaseBudget?: (newBudget: number) => void;
  distanceAcknowledged?: boolean;
  preparingPayment?: boolean;
  cancellingOrder: boolean;
}) {
  const hasItems = Boolean(cart && cart.items.length > 0);
  const restaurants =
    cart?.restaurants && cart.restaurants.length > 0
      ? cart.restaurants
      : cart?.restaurant
      ? [cart.restaurant]
      : [];
  const isMulti = Boolean(cart?.is_multi_restaurant || restaurants.length > 1);
  const restaurantTitle = restaurants.map((r) => r.name).join(" + ");
  const isFar = Boolean(cart?.restaurant && (cart.restaurant.is_far || cart.restaurant.distance_km > 10));
  const showDistancePrompt = isFar && !distanceAcknowledged;
  const { cgst, sgst } = splitGst(cart?.taxes || 0);
  const budgetPct =
    cart && cart.default_budget > 0
      ? Math.min(100, Math.round((cart.total / cart.default_budget) * 100))
      : 0;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-twiggy-500" />
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Live Cart &amp; Tracker</h2>
        </div>
        {hasItems && (
          <button
            type="button"
            onClick={onClear}
            className="text-[11px] font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 border border-red-200 dark:border-red-800/70 px-2.5 py-1 rounded-lg flex items-center gap-1 transition"
          >
            <Trash2 className="w-3 h-3" /> Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {hasItems && cart ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                  {restaurantTitle}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 flex-wrap">
                  <span>ETA ~{formatEta(cart.estimated_eta_mins)}</span>
                  <span>·</span>
                  <span
                    className={`inline-flex items-center gap-0.5 ${
                      isFar ? "text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded font-semibold" : ""
                    }`}
                  >
                    <MapPin className={`w-3 h-3 ${isFar ? "text-amber-700 dark:text-amber-400" : "text-zinc-400"}`} />
                    {cart.restaurant?.distance_km} km{isFar ? (distanceAcknowledged ? " · confirmed" : " (>10 km)") : ""}
                  </span>
                </p>
              </div>
              {cart.restaurant && !isMulti && (
                <button
                  type="button"
                  onClick={() => onCreateGroup(cart.restaurant!.id)}
                  className="text-[11px] font-medium text-twiggy-600 dark:text-twiggy-500 bg-twiggy-50 dark:bg-twiggy-700/20 hover:bg-twiggy-100 dark:hover:bg-twiggy-700/30 px-2.5 py-1.5 rounded-lg flex items-center gap-1 shrink-0"
                >
                  <Users className="w-3 h-3" /> Group Link
                </button>
              )}
            </div>

            <div className="divide-y divide-zinc-100 dark:divide-zinc-700 border border-zinc-100 dark:border-zinc-700 rounded-xl overflow-hidden">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="p-2.5 flex items-center justify-between gap-2 bg-white dark:bg-zinc-800/60">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">{item.name}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      ₹{item.unit_price} ·{" "}
                      <span className={item.veg_type === "veg" ? "text-emerald-600 dark:text-emerald-400" : item.veg_type === "egg" ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400"}>
                        {item.jain_friendly ? "Jain" : item.veg_type}
                      </span>
                      {isMulti && item.restaurant_name && (
                        <span className="text-zinc-400 dark:text-zinc-500"> · {item.restaurant_name}</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label={`Quantity for ${item.name}`}>
                    <button
                      type="button"
                      aria-label={`Remove one ${item.name}`}
                      disabled={updatingDishId === item.dish_id}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                      className="w-6 h-6 rounded-lg border border-zinc-200 dark:border-zinc-600 flex items-center justify-center hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-50"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-xs font-semibold min-w-[1.25rem] text-center tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Add one ${item.name}`}
                      disabled={updatingDishId === item.dish_id}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                      className="w-6 h-6 rounded-lg border border-zinc-200 dark:border-zinc-600 flex items-center justify-center hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-50"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Budget Meter */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 gap-2">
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
                      className="text-[10px] font-semibold text-twiggy-600 dark:text-twiggy-500 hover:text-twiggy-700 hover:underline"
                    >
                      + Increase
                    </button>
                  )}
                </span>
                <span className={cart.budget_exceeded ? "text-amber-700 dark:text-amber-400 font-semibold" : "text-emerald-700 dark:text-emerald-400"}>
                  ₹{cart.total} ({budgetPct}%)
                </span>
              </div>
              <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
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
                <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700 rounded-lg px-2 py-1.5">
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
                    className="font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-600 hover:bg-amber-100 dark:hover:bg-amber-950 px-2 py-0.5 rounded-md shrink-0"
                  >
                    Raise to ₹{Math.min(50000, Math.max(cart.default_budget + 500, Math.ceil((cart.total + 200) / 100) * 100))}
                  </button>
                </div>
              )}
            </div>

            {showDistancePrompt && cart.restaurant && (
              <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl p-2.5">
                <div className="flex items-start gap-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
                  <span>
                    <strong>Above 10 km ({cart.restaurant.distance_km} km):</strong> Order it anyway or
                    reconsider your choice.
                  </span>
                </div>
              </div>
            )}

            {cart.items.some((i) => i.safe_for_user === false) && (
              <div className="flex items-start gap-1.5 text-[11px] text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl p-2">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
                <span>Some items in your cart don&apos;t match your current diet or allergen settings. Remove them before checkout.</span>
              </div>
            )}

            {cart.requires_high_value_ack && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700 rounded-xl p-2">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>Total exceeds ₹2,000 — explicit re-confirmation required before ordering.</span>
              </div>
            )}

            <div className="text-xs space-y-1 pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
              <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                <span>Taxes &amp; GST (5%)</span>
                <span>₹{cart.taxes}</span>
              </div>
              <div className="flex justify-between pl-2.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                <span>CGST (2.5%)</span>
                <span>{formatInr(cgst)}</span>
              </div>
              <div className="flex justify-between pl-2.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                <span>SGST (2.5%)</span>
                <span>{formatInr(sgst)}</span>
              </div>
              <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                <span>Delivery &amp; Handling Fee</span>
                <span>₹{cart.delivery_fee}</span>
              </div>
              <div className="flex justify-between font-bold text-zinc-900 dark:text-zinc-100 text-sm pt-1 border-t border-zinc-100 dark:border-zinc-800">
                <span>Total</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            {showDistancePrompt && cart.restaurant ? (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={preparingPayment}
                  onClick={() => {
                    if (onDeliverAnywayAndPay && cart.restaurant) {
                      onDeliverAnywayAndPay(cart.restaurant.id);
                    } else {
                      onProceedToPayment();
                    }
                  }}
                  className="flex-1 min-w-[140px] bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold py-2.5 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  {preparingPayment ? "Preparing payment..." : `Order it anyway (₹${cart.total})`}
                </button>
                <button
                  type="button"
                  disabled={preparingPayment}
                  onClick={() => onReconsider(cart.restaurant!.name, cart.restaurant!.distance_km)}
                  className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-zinc-900 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-400 dark:border-amber-600 py-2.5 px-3 rounded-xl transition disabled:opacity-50"
                >
                  Reconsider choice
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={preparingPayment}
                onClick={onProceedToPayment}
                className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold py-2.5 px-4 rounded-xl inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                <CreditCard className="w-3.5 h-3.5" />
                {preparingPayment ? "Preparing payment..." : `Proceed to Payment · ₹${cart.total}`}
              </button>
            )}
          </div>
        ) : (
          <div className="text-center py-6 text-xs text-zinc-400 dark:text-zinc-500">
            Your cart is empty. Ask Genie for something tasty!
          </div>
        )}

        {activeOrder && (
          <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
              Active Order (Live SSE)
            </div>
            <OrderTracker
              order={activeOrder}
              onCancel={onCancelOrder}
              cancelling={cancellingOrder}
              existingFeedback={activeOrderFeedback}
              onFeedbackSubmitted={onFeedbackSubmitted}
            />
          </div>
        )}
      </div>
    </div>
  );
}
