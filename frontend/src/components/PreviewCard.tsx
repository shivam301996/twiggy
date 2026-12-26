"use client";

import { useState } from "react";
import { AlertTriangle, Check, Clock, CreditCard, MapPin, ShieldCheck } from "lucide-react";
import { formatEta } from "@/lib/format";
import type { PreviewData } from "@/lib/types";

export function PreviewCard({
  preview,
  onConfirm,
  onEdit,
  onReconsider,
  onIncreaseBudget,
  placing,
  confirmed,
  initialDistanceAck = false,
}: {
  preview: PreviewData;
  onConfirm: (preview: PreviewData, highValueAck: boolean) => void;
  onEdit: () => void;
  onReconsider?: (restaurantName: string, distanceKm: number) => void;
  onIncreaseBudget?: (newBudget: number) => void;
  placing: boolean;
  confirmed?: boolean;
  initialDistanceAck?: boolean;
}) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [distanceAck, setDistanceAck] = useState(initialDistanceAck);
  const needsAck = preview.requires_high_value_ack;
  const isFar = Boolean(
    preview.requires_distance_ack ||
      preview.restaurant?.is_far ||
      (preview.restaurant && preview.restaurant.distance_km > 10)
  );
  // Only ask "reconsider or deliver anyway" here if the user did NOT already confirm distance earlier.
  const askDistanceHere = isFar && !initialDistanceAck;
  const blockedByAck = (needsAck && !highValueAck) || (askDistanceHere && !distanceAck);
  const visibleWarnings = (preview.warnings || []).filter((w) =>
    initialDistanceAck ? !w.startsWith("FAR RESTAURANT") : true
  );

  return (
    <div
      className={`mt-3 bg-white border-2 rounded-2xl p-4 shadow-sm space-y-3 ${
        askDistanceHere ? "border-amber-400" : "border-twiggy-200"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-twiggy-500 text-white font-bold text-[10px]">
            3
          </span>
          <CreditCard className="w-4 h-4 text-twiggy-500" />
          <span className="text-sm font-bold text-zinc-900">Payment &amp; Confirmation</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="hidden sm:inline text-[10px] text-zinc-400">Step 3 of 3</span>
          <code className="text-[10px] bg-zinc-100 text-zinc-600 px-2 py-0.5 rounded-md">
            {preview.confirmation_id}
          </code>
        </div>
      </div>

      <div className="text-xs text-zinc-600 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-900">{preview.restaurant?.name}</span>
          {preview.restaurant && (
            <span
              className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${
                isFar ? "text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded-md font-semibold" : "text-zinc-500"
              }`}
            >
              <MapPin className={`w-3 h-3 ${isFar ? "text-amber-700" : "text-zinc-400"}`} />
              {preview.restaurant.distance_km} km
              {isFar ? (initialDistanceAck ? " · confirmed" : " (>10 km)") : ""}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-zinc-500">
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3" /> ~{formatEta(preview.estimated_eta_mins)}
          </span>
          <span className="flex items-center gap-1 truncate">
            <MapPin className="w-3 h-3 shrink-0" /> {preview.delivery_address}
          </span>
        </div>
      </div>

      <div className="border-t border-b border-zinc-100 py-2 space-y-1.5">
        {preview.items.map((item) => (
          <div key={item.dish_id} className="flex justify-between text-xs">
            <span className="text-zinc-800">
              {item.quantity}× {item.name}
            </span>
            <span className="font-medium text-zinc-900">₹{item.line_total}</span>
          </div>
        ))}
      </div>

      <div className="text-xs space-y-1 text-zinc-600">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>₹{preview.subtotal}</span>
        </div>
        <div className="flex justify-between">
          <span>GST (5%) &amp; Delivery</span>
          <span>₹{preview.taxes + preview.delivery_fee}</span>
        </div>
        <div className="flex justify-between text-sm font-bold text-zinc-900 pt-1 border-t border-zinc-100">
          <span>Total</span>
          <span>₹{preview.total}</span>
        </div>
      </div>

      {visibleWarnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 space-y-1.5">
          {visibleWarnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[11px] text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
          {preview.budget_exceeded && onIncreaseBudget && (
            <button
              type="button"
              onClick={() =>
                onIncreaseBudget(Math.min(50000, Math.ceil((preview.total + 200) / 100) * 100))
              }
              className="text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 px-2.5 py-1 rounded-lg"
            >
              Increase budget to ₹{Math.min(50000, Math.ceil((preview.total + 200) / 100) * 100)}
            </button>
          )}
        </div>
      )}

      {confirmed ? (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl">
          <ShieldCheck className="w-4 h-4" />
          <Check className="w-4 h-4 -ml-1" /> Payment confirmed &amp; order sent to restaurant
        </div>
      ) : (
        <div className="space-y-2">
          {askDistanceHere && preview.restaurant && (
            <label className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-300 p-2 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={distanceAck}
                onChange={(e) => setDistanceAck(e.target.checked)}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                <strong>{preview.restaurant.name}</strong> is{" "}
                <strong>{preview.restaurant.distance_km} km away (&gt; 10 km)</strong> — deliver it anyway.
              </span>
            </label>
          )}
          {needsAck && (
            <label className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50/70 p-2 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={highValueAck}
                onChange={(e) => setHighValueAck(e.target.checked)}
                className="mt-0.5 accent-twiggy-500"
              />
              <span>I explicitly confirm placing this high-value order of ₹{preview.total} (&gt; ₹2,000).</span>
            </label>
          )}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={placing || blockedByAck}
              onClick={() => onConfirm(preview, needsAck ? highValueAck : false)}
              className={`flex-1 min-w-[160px] text-white text-xs font-semibold py-2.5 px-4 rounded-xl transition disabled:opacity-50 ${
                askDistanceHere ? "bg-amber-600 hover:bg-amber-700" : "bg-twiggy-500 hover:bg-twiggy-600"
              }`}
            >
              {placing
                ? "Confirming & Paying..."
                : askDistanceHere
                ? `Deliver anyway & Pay · ₹${preview.total}`
                : `Confirm & Pay · ₹${preview.total}`}
            </button>
            {askDistanceHere && preview.restaurant && onReconsider && (
              <button
                type="button"
                disabled={placing}
                onClick={() => onReconsider(preview.restaurant!.name, preview.restaurant!.distance_km)}
                className="text-xs font-semibold text-amber-900 bg-white hover:bg-amber-100 py-2.5 px-3 rounded-xl border border-amber-400"
              >
                Reconsider choice
              </button>
            )}
            <button
              type="button"
              disabled={placing}
              onClick={onEdit}
              className="text-xs font-medium text-zinc-700 hover:bg-zinc-100 py-2.5 px-3 rounded-xl border border-zinc-200"
            >
              Edit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
