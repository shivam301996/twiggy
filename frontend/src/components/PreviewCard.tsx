"use client";

import { useState } from "react";
import { AlertTriangle, Check, Clock, MapPin, ShieldCheck } from "lucide-react";
import type { PreviewData } from "@/lib/types";

export function PreviewCard({
  preview,
  onConfirm,
  onEdit,
  placing,
  confirmed,
}: {
  preview: PreviewData;
  onConfirm: (preview: PreviewData, highValueAck: boolean) => void;
  onEdit: () => void;
  placing: boolean;
  confirmed?: boolean;
}) {
  const [highValueAck, setHighValueAck] = useState(false);
  const needsAck = preview.requires_high_value_ack;

  return (
    <div className="mt-3 bg-white border-2 border-twiggy-200 rounded-2xl p-4 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span className="text-sm font-bold text-zinc-900">Order Preview</span>
        </div>
        <code className="text-[10px] bg-zinc-100 text-zinc-600 px-2 py-0.5 rounded-md">
          {preview.confirmation_id}
        </code>
      </div>

      <div className="text-xs text-zinc-600 space-y-1">
        <div className="font-semibold text-zinc-900">{preview.restaurant?.name}</div>
        <div className="flex items-center gap-3 text-[11px] text-zinc-500">
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3" /> ~{preview.estimated_eta_mins} mins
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

      {preview.warnings?.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 space-y-1">
          {preview.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[11px] text-amber-800">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {confirmed ? (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-2 rounded-xl">
          <Check className="w-4 h-4" /> Order confirmed &amp; sent to restaurant
        </div>
      ) : (
        <div className="space-y-2">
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={placing || (needsAck && !highValueAck)}
              onClick={() => onConfirm(preview, needsAck ? highValueAck : false)}
              className="flex-1 bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold py-2.5 px-4 rounded-xl transition disabled:opacity-50"
            >
              {placing ? "Placing Order..." : `Yes, Place Order · ₹${preview.total}`}
            </button>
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
