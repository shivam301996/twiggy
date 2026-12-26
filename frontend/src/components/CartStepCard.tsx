"use client";

import { AlertTriangle, CreditCard, MapPin, Minus, Plus, ShoppingBag } from "lucide-react";
import { formatInr, splitGst } from "@/lib/format";
import type { CartData } from "@/lib/types";

export function CartStepCard({
  cart,
  loadingPreview,
  distanceAcknowledged = false,
  onProceedToPayment,
  onReconsider,
  onDeliverAnywayAndPay,
  onUpdateQty,
  updatingDishId = null,
  disabled,
}: {
  cart: CartData;
  loadingPreview: boolean;
  distanceAcknowledged?: boolean;
  onProceedToPayment: () => void;
  onReconsider: (restaurantName: string, distanceKm: number) => void;
  onDeliverAnywayAndPay?: (restaurantId: string) => void;
  onUpdateQty?: (dishId: string, qty: number) => void;
  updatingDishId?: string | null;
  disabled?: boolean;
}) {
  if (!cart.items.length || !cart.restaurant) {
    return (
      <div className="mt-2.5 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl px-3.5 py-2.5 text-xs text-zinc-500 dark:text-zinc-400">
        Your cart is empty.
      </div>
    );
  }

  const restaurants = cart.restaurants && cart.restaurants.length > 0 ? cart.restaurants : [cart.restaurant];
  const isMulti = Boolean(cart.is_multi_restaurant || restaurants.length > 1);
  const restHeader = restaurants.map((r) => r.name).join(" + ");
  const isFar = Boolean(cart.restaurant.is_far || cart.restaurant.distance_km > 10);
  const showDistancePrompt = isFar && !distanceAcknowledged;
  const { cgst, sgst } = splitGst(cart.taxes);

  return (
    <div
      className={`mt-2.5 bg-white dark:bg-zinc-900 rounded-2xl p-3.5 shadow-sm space-y-3 border-2 ${
        showDistancePrompt ? "border-amber-400 dark:border-amber-500/80" : "border-emerald-200 dark:border-emerald-700/60"
      }`}
    >
      {/* Step indicator */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
            2
          </span>
          <span className="font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1">
            <ShoppingBag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Added to Cart
          </span>
        </div>
        <span className="text-zinc-400 dark:text-zinc-500">Step 2 of 3 · Payment next</span>
      </div>

      <div className="text-xs text-zinc-700 dark:text-zinc-300 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{restHeader}</span>
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${
              isFar ? "text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded-md font-semibold" : "text-zinc-500 dark:text-zinc-400"
            }`}
          >
            <MapPin className={`w-3 h-3 ${isFar ? "text-amber-700 dark:text-amber-400" : "text-zinc-400"}`} />
            {cart.restaurant.distance_km} km{isFar ? (distanceAcknowledged ? " · confirmed" : " (>10 km)") : ""}
          </span>
        </div>
        <div className="divide-y divide-zinc-100 dark:divide-zinc-700 border border-zinc-100 dark:border-zinc-700 rounded-xl overflow-hidden text-[11px] text-zinc-700 dark:text-zinc-300">
          {cart.items.map((item) => {
            const isUpdating = updatingDishId === item.dish_id;
            return (
              <div key={item.dish_id} className="px-2.5 py-2 flex items-center justify-between gap-2 bg-white dark:bg-zinc-800/60">
                <div className="min-w-0">
                  <p className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{item.name}</p>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    ₹{item.unit_price} each{isMulti && item.restaurant_name ? ` · ${item.restaurant_name}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  {onUpdateQty ? (
                    <div className="flex items-center gap-1.5" role="group" aria-label={`Quantity for ${item.name}`}>
                      <button
                        type="button"
                        aria-label={`Remove one ${item.name}`}
                        disabled={disabled || loadingPreview || isUpdating}
                        onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                        className="w-6 h-6 rounded-lg border border-zinc-200 dark:border-zinc-600 flex items-center justify-center hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-50"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-semibold min-w-[1.25rem] text-center tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Add one ${item.name}`}
                        disabled={disabled || loadingPreview || isUpdating}
                        onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                        className="w-6 h-6 rounded-lg border border-zinc-200 dark:border-zinc-600 flex items-center justify-center hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-50"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">{item.quantity}×</span>
                  )}
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 min-w-[3rem] text-right">
                    ₹{item.line_total}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="pt-1.5 mt-1 border-t border-zinc-100 dark:border-zinc-700 space-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>₹{cart.subtotal}</span>
          </div>
          <div className="flex justify-between">
            <span>GST (5%)</span>
            <span>₹{cart.taxes}</span>
          </div>
          <div className="flex justify-between pl-2.5 text-[10px] text-zinc-400 dark:text-zinc-500">
            <span>CGST (2.5%)</span>
            <span>{formatInr(cgst)}</span>
          </div>
          <div className="flex justify-between pl-2.5 text-[10px] text-zinc-400 dark:text-zinc-500">
            <span>SGST (2.5%)</span>
            <span>{formatInr(sgst)}</span>
          </div>
          <div className="flex justify-between">
            <span>Delivery &amp; Handling Fee</span>
            <span>₹{cart.delivery_fee}</span>
          </div>
          <div className="flex justify-between pt-1 border-t border-zinc-100 dark:border-zinc-700 font-bold text-zinc-900 dark:text-zinc-100 text-xs">
            <span>Estimated Total</span>
            <span>₹{cart.total}</span>
          </div>
        </div>
      </div>

      {showDistancePrompt && (
        <div className="flex items-start gap-1.5 text-[11px] text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl p-2">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <span>
            <strong>Above 10 km ({cart.restaurant.distance_km} km):</strong> Order it anyway and proceed to
            payment, or reconsider your choice for a closer restaurant.
          </span>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          disabled={disabled || loadingPreview}
          onClick={() => {
            if (showDistancePrompt && onDeliverAnywayAndPay && cart.restaurant) {
              onDeliverAnywayAndPay(cart.restaurant.id);
            } else {
              onProceedToPayment();
            }
          }}
          className={`flex-1 min-w-[160px] text-white text-xs font-semibold py-2.5 px-4 rounded-xl inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 ${
            showDistancePrompt ? "bg-amber-600 hover:bg-amber-700" : "bg-twiggy-500 hover:bg-twiggy-600"
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          {loadingPreview
            ? "Preparing payment..."
            : showDistancePrompt
            ? `Order it anyway · Proceed to Payment (₹${cart.total})`
            : `Proceed to Payment · ₹${cart.total}`}
        </button>
        {showDistancePrompt && (
          <button
            type="button"
            disabled={disabled || loadingPreview}
            onClick={() => onReconsider(cart.restaurant!.name, cart.restaurant!.distance_km)}
            className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-zinc-900 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-400 dark:border-amber-600 py-2.5 px-3 rounded-xl transition disabled:opacity-50"
          >
            Reconsider choice
          </button>
        )}
      </div>
    </div>
  );
}
