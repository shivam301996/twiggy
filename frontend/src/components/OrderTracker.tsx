"use client";

import { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  Clock,
  CookingPot,
  Home,
  MessageSquareHeart,
  RotateCcw,
  Send,
  Star,
  XCircle,
} from "lucide-react";
import { submitFeedback } from "@/lib/api";
import { formatEta, formatInr, splitGst } from "@/lib/format";
import type { FeedbackCategory, FeedbackItem, OrderData } from "@/lib/types";

const STEPS = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: CookingPot },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: Home },
] as const;

const DELIVERY_FEEDBACK_CATEGORIES: Array<{ value: FeedbackCategory; label: string }> = [
  { value: "delivery", label: "Delivery" },
  { value: "food_quality", label: "Food Quality" },
  { value: "order", label: "Overall" },
];

export function OrderTracker({
  order,
  onCancel,
  cancelling,
  existingFeedback = null,
  onFeedbackSubmitted,
}: {
  order: OrderData;
  onCancel?: (orderId: string, reason?: string) => void | Promise<unknown>;
  cancelling?: boolean;
  existingFeedback?: FeedbackItem | null;
  onFeedbackSubmitted?: (orderId: string, fb: FeedbackItem) => void;
}) {
  const isCancelled = order.status === "CANCELLED";
  const isDelivered = order.status === "DELIVERED";
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";
  const activeIndex = STEPS.findIndex((s) => s.key === order.status);

  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Post-delivery feedback state
  const [fbCategory, setFbCategory] = useState<FeedbackCategory>("delivery");
  const [fbRating, setFbRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [fbMessage, setFbMessage] = useState("");
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbError, setFbError] = useState("");
  const [submittedFb, setSubmittedFb] = useState<FeedbackItem | null>(existingFeedback);

  useEffect(() => {
    if (existingFeedback) setSubmittedFb(existingFeedback);
  }, [existingFeedback]);

  useEffect(() => {
    if (!canCancel) setShowCancelConfirm(false);
  }, [canCancel]);

  const isCOD = order.payment_method === "COD";
  const rb = order.refund_breakdown;
  const amountDebited = isCOD ? 0 : rb?.amount_debited ?? order.total;
  const gstDeducted = isCOD ? 0 : rb?.gst_deducted ?? order.taxes;
  const feeDeducted = isCOD ? 0 : rb?.delivery_handling_fee_deducted ?? order.delivery_fee;
  const amountReturned = isCOD
    ? 0
    : order.refund_amount ?? rb?.amount_returned ?? Math.max(0, order.total - order.taxes - order.delivery_fee);
  const refundChannel =
    order.refund_channel || rb?.refund_channel || (isCOD ? "Cash on Delivery (no amount debited)" : "Original payment method");
  const refundEta = order.refund_eta || rb?.refund_eta || (isCOD ? "no refund required" : "3–5 business days");
  const paymentLabel = order.payment_method_label || order.payment_method || null;
  const isMulti = Boolean(
    order.is_multi_restaurant || (order.restaurant_names && order.restaurant_names.length > 1)
  );
  const { cgst, sgst } = splitGst(order.taxes);

  async function handleConfirmCancel() {
    if (!onCancel) return;
    await onCancel(order.order_id, cancelReason.trim() || "Cancelled by customer");
    setShowCancelConfirm(false);
    setCancelReason("");
  }

  async function handleSubmitOrderFeedback(e: React.FormEvent) {
    e.preventDefault();
    setFbError("");
    if (fbRating === null && !fbMessage.trim()) {
      setFbError("Please give a star rating or write a brief comment.");
      return;
    }
    setFbSubmitting(true);
    try {
      const saved = await submitFeedback({
        category: fbCategory,
        rating: fbRating,
        subject: `Order ${order.order_id} · ${order.restaurant_name}`,
        message: fbMessage.trim(),
        order_id: order.order_id,
      });
      setSubmittedFb(saved);
      setFbMessage("");
      onFeedbackSubmitted?.(order.order_id, saved);
    } catch (err) {
      setFbError(err instanceof Error ? err.message : "Could not save feedback.");
    } finally {
      setFbSubmitting(false);
    }
  }

  const displayStar = hoverRating ?? fbRating ?? 0;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl p-3.5 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">{order.restaurant_name}</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                isCancelled
                  ? "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400"
                  : isDelivered
                  ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400"
                  : "bg-twiggy-100 dark:bg-twiggy-700/25 text-twiggy-700 dark:text-twiggy-500"
              }`}
            >
              {order.status.replaceAll("_", " ")}
            </span>
            {paymentLabel && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                {paymentLabel}
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            {order.order_id} · ₹{order.total} · ETA ~{formatEta(order.delivery_eta_mins)}
          </p>
        </div>
        {canCancel && onCancel && !showCancelConfirm && (
          <button
            type="button"
            disabled={cancelling}
            onClick={() => setShowCancelConfirm(true)}
            className="shrink-0 text-[11px] font-semibold text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-800 transition disabled:opacity-50"
          >
            {cancelling ? "Cancelling..." : "Cancel Order"}
          </button>
        )}
      </div>

      {/* Inline cancellation preview & refund breakdown */}
      {canCancel && onCancel && showCancelConfirm && (
        <div className="bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-800/80 rounded-xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-red-800 dark:text-red-300">
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Cancel order &amp; refund details</span>
          </div>

          {isCOD ? (
            <div className="space-y-1 text-[11px] text-zinc-700 dark:text-zinc-300">
              <p>
                This order uses <strong>Cash on Delivery</strong>, so <strong>₹0 was debited</strong>. No refund is needed.
              </p>
              <div className="bg-white/70 dark:bg-zinc-900/60 rounded-lg p-2 space-y-1 border border-red-100 dark:border-red-900/50">
                <div className="flex justify-between">
                  <span>Order total cancelled</span>
                  <span>₹{order.total}</span>
                </div>
                <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                  <span>Items subtotal</span>
                  <span>₹{order.subtotal}</span>
                </div>
                <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                  <span>GST (5%)</span>
                  <span>₹{order.taxes}</span>
                </div>
                <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                  <span>Delivery &amp; handling fee</span>
                  <span>₹{order.delivery_fee}</span>
                </div>
                <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-zinc-200 dark:border-zinc-700">
                  <span>Amount returned</span>
                  <span>₹0</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 text-[11px] text-zinc-700 dark:text-zinc-300">
              <p>
                Amount debited will be returned to <strong>{refundChannel}</strong> ({refundEta}), excluding GST and delivery/handling fees.
              </p>
              <div className="bg-white/80 dark:bg-zinc-900/60 rounded-lg p-2 space-y-1 border border-red-100 dark:border-red-900/50">
                <div className="flex justify-between">
                  <span>Amount debited</span>
                  <span className="font-medium">₹{amountDebited}</span>
                </div>
                <div className="flex justify-between text-red-700 dark:text-red-400">
                  <span>Less GST (5%, non-refundable)</span>
                  <span>−₹{gstDeducted}</span>
                </div>
                <div className="flex justify-between text-red-700 dark:text-red-400">
                  <span>Less Delivery &amp; handling fee</span>
                  <span>−₹{feeDeducted}</span>
                </div>
                <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-zinc-200 dark:border-zinc-700 text-xs">
                  <span>Amount returned (excl. GST &amp; fees)</span>
                  <span>₹{amountReturned}</span>
                </div>
              </div>
            </div>
          )}

          <input
            type="text"
            maxLength={255}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for cancelling (optional)"
            className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-red-400/30"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={cancelling}
              onClick={handleConfirmCancel}
              className="flex-1 bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold py-2 px-3 rounded-lg transition disabled:opacity-50"
            >
              {cancelling ? "Cancelling..." : "Confirm Cancellation"}
            </button>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => setShowCancelConfirm(false)}
              className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 py-2 px-3 rounded-lg transition"
            >
              Keep Order
            </button>
          </div>
        </div>
      )}

      {isCancelled ? (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 rounded-xl p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-300">
            <XCircle className="w-4 h-4 shrink-0" />
            <span>
              Order cancelled{order.cancel_reason ? ` — ${order.cancel_reason}` : "."}
            </span>
          </div>

          {isCOD ? (
            <div className="text-[11px] text-zinc-700 dark:text-zinc-300 bg-white/75 dark:bg-zinc-900/60 rounded-lg p-2.5 space-y-1">
              <p>
                Payment mode: <strong>Cash on Delivery (COD)</strong> — no amount was debited online.
              </p>
              <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-zinc-200 dark:border-zinc-700">
                <span>Amount returned</span>
                <span>₹0</span>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-zinc-700 dark:text-zinc-300 bg-white/80 dark:bg-zinc-900/60 rounded-lg p-2.5 space-y-1">
              <p className="font-medium text-zinc-800 dark:text-zinc-200">
                Refund initiated — amount debited will be returned to{" "}
                <strong>{refundChannel}</strong> ({refundEta}).
              </p>
              <div className="flex justify-between pt-1">
                <span className="text-zinc-500 dark:text-zinc-400">Amount debited</span>
                <span>₹{amountDebited}</span>
              </div>
              <div className="flex justify-between text-red-700 dark:text-red-400">
                <span>GST (5%, excluded)</span>
                <span>−₹{gstDeducted}</span>
              </div>
              <div className="flex justify-between text-red-700 dark:text-red-400">
                <span>Delivery &amp; handling fee (excluded)</span>
                <span>−₹{feeDeducted}</span>
              </div>
              <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-zinc-200 dark:border-zinc-700 text-xs">
                <span>Amount Returned</span>
                <span>₹{amountReturned}</span>
              </div>
            </div>
          )}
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
                      ? "bg-twiggy-500 border-twiggy-500 text-white ring-4 ring-twiggy-100 dark:ring-twiggy-700/30"
                      : done
                      ? "bg-emerald-500 border-emerald-500 text-white"
                      : "bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-400"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <span className={`text-[10px] mt-1 font-medium ${done ? "text-zinc-800 dark:text-zinc-200" : "text-zinc-400 dark:text-zinc-500"}`}>
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {order.events?.length > 0 && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800 pt-2">
          {order.events[order.events.length - 1].message}
        </p>
      )}

      {/* Bill, Tax & GST bifurcation */}
      {!isCancelled && (
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-2.5 space-y-1.5 text-[11px]">
          {order.items?.length > 0 && (
            <div className="space-y-0.5 pb-1.5 border-b border-zinc-100 dark:border-zinc-800">
              {order.items.map((item) => (
                <div key={`${item.dish_id}_${item.restaurant_id || ""}`} className="flex justify-between gap-2 text-zinc-600 dark:text-zinc-300">
                  <span className="truncate">
                    {item.quantity}× {item.name}
                    {isMulti && item.restaurant_name ? (
                      <span className="text-zinc-400 dark:text-zinc-500"> · {item.restaurant_name}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 tabular-nums">₹{item.line_total}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
            <span>Subtotal</span>
            <span className="tabular-nums">₹{order.subtotal}</span>
          </div>
          <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
            <span>Taxes &amp; GST (5%)</span>
            <span className="tabular-nums">₹{order.taxes}</span>
          </div>
          <div className="flex justify-between pl-2.5 text-[10px] text-zinc-400 dark:text-zinc-500">
            <span>CGST (2.5%)</span>
            <span className="tabular-nums">{formatInr(cgst)}</span>
          </div>
          <div className="flex justify-between pl-2.5 text-[10px] text-zinc-400 dark:text-zinc-500">
            <span>SGST (2.5%)</span>
            <span className="tabular-nums">{formatInr(sgst)}</span>
          </div>
          <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
            <span>Delivery &amp; Handling Fee</span>
            <span className="tabular-nums">₹{order.delivery_fee}</span>
          </div>
          <div className="flex justify-between font-bold text-zinc-900 dark:text-zinc-100 text-xs pt-1 border-t border-zinc-100 dark:border-zinc-800">
            <span>Total</span>
            <span className="tabular-nums">₹{order.total}</span>
          </div>
        </div>
      )}

      {/* Post-delivery Customer Feedback */}
      {isDelivered && (
        <div className="border-t border-zinc-100 dark:border-zinc-800 pt-3">
          {submittedFb ? (
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Thank you for your feedback!
                </span>
                <code className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80">{submittedFb.id}</code>
              </div>
              {submittedFb.rating !== null && (
                <div className="flex items-center gap-0.5" aria-label={`Rated ${submittedFb.rating} out of 5 stars`}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`w-3.5 h-3.5 ${
                        star <= (submittedFb.rating || 0)
                          ? "text-amber-400 fill-amber-400"
                          : "text-zinc-300 dark:text-zinc-600"
                      }`}
                    />
                  ))}
                  <span className="ml-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    {submittedFb.rating}/5
                  </span>
                </div>
              )}
              {submittedFb.message && (
                <p className="text-[11px] text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">
                  &ldquo;{submittedFb.message}&rdquo;
                </p>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleSubmitOrderFeedback}
              className="bg-amber-50/60 dark:bg-zinc-800/70 border border-amber-200 dark:border-zinc-700 rounded-xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5">
                  <MessageSquareHeart className="w-4 h-4 text-twiggy-500" />
                  Rate your delivery &amp; meal
                </span>
                <span className="text-[10px] text-zinc-500 dark:text-zinc-400">Stars or text</span>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div
                  className="flex items-center gap-0.5"
                  role="group"
                  aria-label="Rate this delivered order"
                  onMouseLeave={() => setHoverRating(null)}
                >
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onMouseEnter={() => setHoverRating(star)}
                      onClick={() => setFbRating(fbRating === star ? null : star)}
                      aria-label={`${star} star${star > 1 ? "s" : ""}`}
                      aria-pressed={fbRating !== null && star <= fbRating}
                      className="p-0.5 rounded hover:scale-110 transition"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          star <= displayStar
                            ? "text-amber-400 fill-amber-400"
                            : "text-zinc-300 dark:text-zinc-600"
                        }`}
                      />
                    </button>
                  ))}
                  {fbRating !== null && (
                    <span className="ml-1.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                      {fbRating}/5
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {DELIVERY_FEEDBACK_CATEGORIES.map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => setFbCategory(cat.value)}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border transition ${
                        fbCategory === cat.value
                          ? "bg-twiggy-500 border-twiggy-500 text-white"
                          : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={2}
                maxLength={5000}
                value={fbMessage}
                onChange={(e) => setFbMessage(e.target.value)}
                placeholder="Write feedback about your order or delivery (optional if you rated with stars)..."
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 resize-y focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
              />

              {fbError && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{fbError}</p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={fbSubmitting || (fbRating === null && !fbMessage.trim())}
                  className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-[11px] font-semibold px-3.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition disabled:opacity-50"
                >
                  <Send className="w-3 h-3" />
                  {fbSubmitting ? "Submitting..." : "Submit Feedback"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
