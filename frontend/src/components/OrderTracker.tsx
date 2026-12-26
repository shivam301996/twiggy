"use client";

import { CheckCircle2, Clock, CookingPot, Bike, Home, XCircle } from "lucide-react";
import { formatEta } from "@/lib/format";
import type { OrderData } from "@/lib/types";

const STEPS = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: CookingPot },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: Home },
] as const;

export function OrderTracker({
  order,
  onCancel,
  cancelling,
}: {
  order: OrderData;
  onCancel?: (orderId: string) => void;
  cancelling?: boolean;
}) {
  const isCancelled = order.status === "CANCELLED";
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
  const activeIndex = STEPS.findIndex((s) => s.key === order.status);

  return (
    <div className="bg-white border border-zinc-200 rounded-xl p-3.5 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-zinc-900">{order.restaurant_name}</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                isCancelled
                  ? "bg-red-100 text-red-700"
                  : order.status === "DELIVERED"
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-twiggy-100 text-twiggy-700"
              }`}
            >
              {order.status.replaceAll("_", " ")}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {order.order_id} · ₹{order.total} · ETA ~{formatEta(order.delivery_eta_mins)}
          </p>
        </div>
        {canCancel && onCancel && (
          <button
            type="button"
            disabled={cancelling}
            onClick={() => onCancel(order.order_id)}
            className="text-[11px] font-medium text-red-600 hover:bg-red-50 px-2 py-1 rounded-lg border border-red-200 disabled:opacity-50"
          >
            {cancelling ? "Cancelling..." : "Cancel"}
          </button>
        )}
      </div>

      {isCancelled ? (
        <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 px-3 py-2 rounded-lg">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>Order cancelled.</span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-1 pt-1">
          {STEPS.map((step, i) => {
            const Icon = step.icon;
            const done = i <= activeIndex;
            const current = i === activeIndex;
            return (
              <div key={step.key} className="flex-1 flex flex-col items-center text-center">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all ${
                    current
                      ? "bg-twiggy-500 border-twiggy-500 text-white ring-4 ring-twiggy-100"
                      : done
                      ? "bg-emerald-500 border-emerald-500 text-white"
                      : "bg-zinc-50 border-zinc-200 text-zinc-400"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <span className={`text-[10px] mt-1 font-medium ${done ? "text-zinc-800" : "text-zinc-400"}`}>
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {order.events?.length > 0 && (
        <p className="text-[11px] text-zinc-500 border-t border-zinc-100 pt-2">
          {order.events[order.events.length - 1].message}
        </p>
      )}
    </div>
  );
}
