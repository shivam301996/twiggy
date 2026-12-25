"use client";

import { AlertTriangle, Minus, Plus, ShoppingBag, Trash2, Users } from "lucide-react";
import type { CartData, OrderData } from "@/lib/types";
import { OrderTracker } from "./OrderTracker";

export function CartPanel({
  cart,
  activeOrder,
  onUpdateQty,
  onClear,
  onCreateGroup,
  onCancelOrder,
  cancellingOrder,
}: {
  cart: CartData | null;
  activeOrder: OrderData | null;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClear: () => void;
  onCreateGroup: (restaurantId: string) => void;
  onCancelOrder: (orderId: string) => void;
  cancellingOrder: boolean;
}) {
  const hasItems = Boolean(cart && cart.items.length > 0);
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
                <p className="text-[11px] text-zinc-500">
                  ETA ~{cart.estimated_eta_mins} mins · {cart.restaurant?.distance_km} km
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
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                      className="w-6 h-6 rounded-lg border border-zinc-200 flex items-center justify-center hover:bg-zinc-50"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-xs font-semibold w-4 text-center">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                      className="w-6 h-6 rounded-lg border border-zinc-200 flex items-center justify-center hover:bg-zinc-50"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Budget Meter */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-zinc-500">
                <span>Default budget: ₹{cart.default_budget}</span>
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
            </div>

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
      </div>
    </div>
  );
}
