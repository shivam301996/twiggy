"use client";

import { AlertTriangle, Clock, Flame, MapPin, ShoppingCart, Star } from "lucide-react";
import { formatEta } from "@/lib/format";
import type { DishChoice } from "@/lib/types";

export function DishChoicesCard({
  choices,
  addingDishId,
  addedDishIds,
  onAddToCart,
  onReconsider,
  disabled,
}: {
  choices: DishChoice[];
  addingDishId: string | null;
  addedDishIds: Record<string, boolean>;
  onAddToCart: (choice: DishChoice, deliverAnyway?: boolean) => void;
  onReconsider: (restaurantName: string, distanceKm: number) => void;
  disabled?: boolean;
}) {
  if (!choices.length) return null;

  return (
    <div className="mt-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3.5 shadow-sm space-y-3">
      {/* Step indicator */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-twiggy-500 text-white font-bold text-[10px]">
            1
          </span>
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">Choose your dish</span>
        </div>
        <span className="text-zinc-400 dark:text-zinc-500">Step 1 of 3 · Add to cart next</span>
      </div>

      <div className="space-y-2.5">
        {choices.map((c) => {
          const isFar = Boolean(c.is_far || c.distance_km > 10);
          const isAdding = addingDishId === c.dish_id;
          const isAdded = Boolean(addedDishIds[c.dish_id]);
          const vegBadge = c.jain_friendly
            ? { label: "Jain", cls: "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800" }
            : c.veg_type === "veg"
            ? { label: "Veg", cls: "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800" }
            : c.veg_type === "egg"
            ? { label: "Egg", cls: "text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800" }
            : { label: "Non-veg", cls: "text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800" };

          return (
            <div
              key={`${c.restaurant_id}_${c.dish_id}`}
              className={`rounded-xl border p-3 space-y-2 transition ${
                isFar
                  ? "border-amber-400 dark:border-amber-500/70 bg-amber-50/70 dark:bg-amber-950/30 ring-1 ring-amber-200 dark:ring-amber-700/40"
                  : "border-zinc-200 dark:border-zinc-700 bg-zinc-50/40 dark:bg-zinc-800/50 hover:bg-white dark:hover:bg-zinc-800"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{c.dish_name}</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${vegBadge.cls}`}>
                      {vegBadge.label}
                    </span>
                    {c.spice_level > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[10px] text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/50 px-1.5 py-0.5 rounded"
                        title={`Spice level ${c.spice_level}/5`}
                      >
                        <Flame className="w-2.5 h-2.5" />
                        {c.spice_level}/5
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 flex-wrap text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">{c.restaurant_name}</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Star className="w-3 h-3 text-amber-500 fill-amber-400" /> {c.rating}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="w-3 h-3 text-zinc-400" /> ~{formatEta(c.eta_mins)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 font-medium ${
                        isFar ? "text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded-md font-semibold" : ""
                      }`}
                    >
                      <MapPin className={`w-3 h-3 ${isFar ? "text-amber-700 dark:text-amber-400" : "text-zinc-400"}`} />
                      {c.distance_km} km{isFar ? " (>10 km)" : ""}
                    </span>
                  </div>
                </div>
                <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 shrink-0">₹{c.price}</div>
              </div>

              {isFar && (
                <div className="flex items-start gap-1.5 text-[11px] text-amber-900 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 rounded-lg p-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
                  <span>
                    <strong>Far restaurant ({c.distance_km} km):</strong> This is above 10 km from you.
                    Would you like to order it anyway or reconsider your choice?
                  </span>
                </div>
              )}

              {isFar ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={disabled || isAdding}
                    onClick={() => onAddToCart(c, true)}
                    className="text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    {isAdding ? "Adding..." : isAdded ? "Add 1 more anyway" : "Order it anyway"}
                  </button>
                  <button
                    type="button"
                    disabled={disabled || isAdding}
                    onClick={() => onReconsider(c.restaurant_name, c.distance_km)}
                    className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-zinc-900 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-400 dark:border-amber-600 px-3 py-1.5 rounded-lg transition disabled:opacity-50"
                  >
                    Reconsider choice
                  </button>
                </div>
              ) : (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={disabled || isAdding}
                    onClick={() => onAddToCart(c, false)}
                    className="text-xs font-semibold text-white bg-twiggy-500 hover:bg-twiggy-600 px-3.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    {isAdding ? "Adding..." : isAdded ? "Add another (+1)" : "Add to Cart"}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
