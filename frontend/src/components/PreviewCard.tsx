"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Check,
  Clock,
  CreditCard,
  Landmark,
  MapPin,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { formatEta, formatInr, splitGst } from "@/lib/format";
import type { PaymentMethod, PreviewData } from "@/lib/types";

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  subtitle: string;
  icon: typeof Smartphone;
}> = [
  { id: "UPI", label: "UPI", subtitle: "GPay, PhonePe, Paytm", icon: Smartphone },
  { id: "CARD", label: "Card", subtitle: "Credit / Debit Card", icon: CreditCard },
  { id: "COD", label: "COD", subtitle: "Cash on Delivery", icon: Banknote },
  { id: "NETBANKING", label: "Net Banking", subtitle: "All major banks", icon: Landmark },
  { id: "WALLET", label: "Wallet", subtitle: "Twiggy / Paytm Wallet", icon: Wallet },
];

const BANKS = ["HDFC Bank", "ICICI Bank", "State Bank of India", "Axis Bank", "Kotak Mahindra Bank"];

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
  onConfirm: (preview: PreviewData, highValueAck: boolean, paymentMethod: PaymentMethod) => void;
  onEdit: () => void;
  onReconsider?: (restaurantName: string, distanceKm: number) => void;
  onIncreaseBudget?: (newBudget: number) => void;
  placing: boolean;
  confirmed?: boolean;
  initialDistanceAck?: boolean;
}) {
  const [highValueAck, setHighValueAck] = useState(false);
  const [distanceAck, setDistanceAck] = useState(initialDistanceAck);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [upiId, setUpiId] = useState("");
  const [selectedBank, setSelectedBank] = useState(BANKS[0]);
  const [showFinalConfirm, setShowFinalConfirm] = useState(false);
  const [declinedConfirm, setDeclinedConfirm] = useState(false);

  useEffect(() => {
    if (!showFinalConfirm) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowFinalConfirm(false);
        setDeclinedConfirm(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showFinalConfirm]);

  const needsAck = preview.requires_high_value_ack;
  const isFar = Boolean(
    preview.requires_distance_ack ||
      preview.restaurant?.is_far ||
      (preview.restaurant && preview.restaurant.distance_km > 10)
  );
  // Only ask "reconsider or order it anyway" here if the user did NOT already confirm distance earlier.
  const askDistanceHere = isFar && !initialDistanceAck;
  const blockedByAck = (needsAck && !highValueAck) || (askDistanceHere && !distanceAck);
  const visibleWarnings = (preview.warnings || []).filter((w) =>
    initialDistanceAck ? !w.startsWith("FAR RESTAURANT") : true
  );
  const activeOption = PAYMENT_OPTIONS.find((opt) => opt.id === selectedMethod) || null;
  const previewRestaurants =
    preview.restaurants && preview.restaurants.length > 0
      ? preview.restaurants
      : preview.restaurant
      ? [preview.restaurant]
      : [];
  const isMulti = Boolean(preview.is_multi_restaurant || previewRestaurants.length > 1);
  const restHeader = previewRestaurants.map((r) => r.name).join(" + ") || preview.restaurant?.name;
  const { cgst, sgst } = splitGst(preview.taxes);

  return (
    <div
      className={`mt-3 bg-white dark:bg-zinc-900 border-2 rounded-2xl p-4 shadow-sm space-y-3 ${
        askDistanceHere ? "border-amber-400 dark:border-amber-500/80" : "border-twiggy-200 dark:border-twiggy-700/50"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-twiggy-500 text-white font-bold text-[10px]">
            3
          </span>
          <CreditCard className="w-4 h-4 text-twiggy-500" />
          <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Payment &amp; Confirmation</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="hidden sm:inline text-[10px] text-zinc-400">Step 3 of 3</span>
          <code className="text-[10px] bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 px-2 py-0.5 rounded-md">
            {preview.confirmation_id}
          </code>
        </div>
      </div>

      <div className="text-xs text-zinc-600 dark:text-zinc-400 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{restHeader}</span>
          {preview.restaurant && (
            <span
              className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${
                isFar ? "text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 rounded-md font-semibold" : "text-zinc-500 dark:text-zinc-400"
              }`}
            >
              <MapPin className={`w-3 h-3 ${isFar ? "text-amber-700 dark:text-amber-400" : "text-zinc-400"}`} />
              {preview.restaurant.distance_km} km
              {isFar ? (initialDistanceAck ? " · confirmed" : " (>10 km)") : ""}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3" /> ~{formatEta(preview.estimated_eta_mins)}
          </span>
          <span className="flex items-center gap-1 truncate">
            <MapPin className="w-3 h-3 shrink-0" /> {preview.delivery_address}
          </span>
        </div>
      </div>

      <div className="border-t border-b border-zinc-100 dark:border-zinc-800 py-2 space-y-1.5">
        {preview.items.map((item) => (
          <div key={item.dish_id} className="flex justify-between text-xs gap-2">
            <span className="text-zinc-800 dark:text-zinc-200 truncate">
              {item.quantity}× {item.name}
              {isMulti && item.restaurant_name ? (
                <span className="text-zinc-400 dark:text-zinc-500"> · {item.restaurant_name}</span>
              ) : null}
            </span>
            <span className="font-medium text-zinc-900 dark:text-zinc-100 shrink-0">₹{item.line_total}</span>
          </div>
        ))}
      </div>

      <div className="text-xs space-y-1 text-zinc-600 dark:text-zinc-400">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>₹{preview.subtotal}</span>
        </div>
        <div className="flex justify-between">
          <span>Taxes &amp; GST (5%)</span>
          <span>₹{preview.taxes}</span>
        </div>
        <div className="flex justify-between pl-2.5 text-[11px] text-zinc-400 dark:text-zinc-500">
          <span>CGST (2.5%)</span>
          <span>{formatInr(cgst)}</span>
        </div>
        <div className="flex justify-between pl-2.5 text-[11px] text-zinc-400 dark:text-zinc-500">
          <span>SGST (2.5%)</span>
          <span>{formatInr(sgst)}</span>
        </div>
        <div className="flex justify-between">
          <span>Delivery &amp; Handling Fee</span>
          <span>₹{preview.delivery_fee}</span>
        </div>
        <div className="flex justify-between text-sm font-bold text-zinc-900 dark:text-zinc-100 pt-1 border-t border-zinc-100 dark:border-zinc-800">
          <span>Total</span>
          <span>₹{preview.total}</span>
        </div>
      </div>

      {visibleWarnings.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700 rounded-xl p-2.5 space-y-1.5">
          {visibleWarnings.map((w, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-200">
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
              className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-600 hover:bg-amber-100 dark:hover:bg-amber-950 px-2.5 py-1 rounded-lg"
            >
              Increase budget to ₹{Math.min(50000, Math.ceil((preview.total + 200) / 100) * 100)}
            </button>
          )}
        </div>
      )}

      {confirmed ? (
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 rounded-xl">
          <ShieldCheck className="w-4 h-4" />
          <Check className="w-4 h-4 -ml-1" />
          <span>
            Payment confirmed{activeOption ? ` (${activeOption.label})` : ""} &amp; order sent to restaurant
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          {askDistanceHere && preview.restaurant && (
            <label className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 p-2 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={distanceAck}
                onChange={(e) => setDistanceAck(e.target.checked)}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                <strong>{preview.restaurant.name}</strong> is{" "}
                <strong>{preview.restaurant.distance_km} km away (&gt; 10 km)</strong> — order it anyway.
              </span>
            </label>
          )}
          {needsAck && (
            <label className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 bg-amber-50/70 dark:bg-amber-950/40 p-2 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={highValueAck}
                onChange={(e) => setHighValueAck(e.target.checked)}
                className="mt-0.5 accent-twiggy-500"
              />
              <span>I explicitly confirm placing this high-value order of ₹{preview.total} (&gt; ₹2,000).</span>
            </label>
          )}

          {/* Payment Method Selection */}
          <div className="space-y-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                Choose Payment Method
              </p>
              <span className="text-[10px] text-zinc-400">
                {selectedMethod ? `${activeOption?.label} selected` : "Tap an option to proceed"}
              </span>
            </div>
            <div
              className="grid grid-cols-2 sm:grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="Payment method"
            >
              {PAYMENT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isSelected = selectedMethod === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={placing}
                    onClick={() => {
                      setSelectedMethod(opt.id);
                      setDeclinedConfirm(false);
                    }}
                    className={`relative text-left p-2.5 rounded-xl border transition flex items-start gap-2 disabled:opacity-50 ${
                      isSelected
                        ? "border-twiggy-500 bg-twiggy-50 dark:bg-twiggy-700/20 ring-2 ring-twiggy-500/20"
                        : "border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/50 hover:border-twiggy-300 dark:hover:border-twiggy-700/60"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isSelected ? "text-twiggy-600 dark:text-twiggy-400" : "text-zinc-500 dark:text-zinc-400"
                      }`}
                    />
                    <div className="min-w-0 pr-3">
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-tight">
                        {opt.label}
                      </p>
                      <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {opt.subtitle}
                      </p>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-twiggy-600 dark:text-twiggy-400 absolute top-2 right-2" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Method-specific step shown after user clicks a payment method */}
            {selectedMethod === "UPI" && (
              <div className="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 space-y-1.5 text-[11px]">
                <label className="block font-medium text-zinc-700 dark:text-zinc-300">
                  UPI ID <span className="text-zinc-400 font-normal">(optional demo field)</span>
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@upi"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                />
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  Simulated UPI checkout — if cancelled later, eligible refund returns to your original UPI app / linked bank account.
                </p>
              </div>
            )}

            {selectedMethod === "CARD" && (
              <div className="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                Demo card checkout — no real card number, expiry, or CVV required. If cancelled later, eligible refund returns to your original Credit / Debit Card.
              </div>
            )}

            {selectedMethod === "COD" && (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl p-2.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                Pay <strong>₹{preview.total}</strong> in cash upon delivery. No amount is debited online now.
              </div>
            )}

            {selectedMethod === "NETBANKING" && (
              <div className="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 space-y-1.5 text-[11px]">
                <label className="block font-medium text-zinc-700 dark:text-zinc-300">
                  Select Bank <span className="text-zinc-400 font-normal">(demo)</span>
                </label>
                <select
                  value={selectedBank}
                  onChange={(e) => setSelectedBank(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                >
                  {BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  Simulated Net Banking — eligible refunds return to your source bank account.
                </p>
              </div>
            )}

            {selectedMethod === "WALLET" && (
              <div className="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                Simulated Wallet payment — no PIN required. If cancelled later, eligible refund returns to your original Wallet.
              </div>
            )}
          </div>

          {declinedConfirm && (
            <div className="flex items-start gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
              <span>Order not placed — no payment was processed. You can edit your order or try again whenever you&apos;re ready.</span>
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {selectedMethod ? (
              <button
                type="button"
                disabled={placing || blockedByAck}
                onClick={() => {
                  setDeclinedConfirm(false);
                  setShowFinalConfirm(true);
                }}
                className={`flex-1 min-w-[180px] text-white text-xs font-semibold py-2.5 px-4 rounded-xl transition disabled:opacity-50 ${
                  askDistanceHere ? "bg-amber-600 hover:bg-amber-700" : "bg-twiggy-500 hover:bg-twiggy-600"
                }`}
              >
                {placing
                  ? "Processing order..."
                  : selectedMethod === "COD"
                  ? askDistanceHere
                    ? `Order it anyway (COD) · ₹${preview.total}`
                    : `Place Order (COD) · ₹${preview.total}`
                  : askDistanceHere
                  ? `Order it anyway & Pay via ${activeOption?.label} · ₹${preview.total}`
                  : `Proceed & Pay via ${activeOption?.label} · ₹${preview.total}`}
              </button>
            ) : (
              <div className="flex-1 min-w-[180px] text-center text-xs font-medium text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 border border-dashed border-zinc-300 dark:border-zinc-600 py-2.5 px-3 rounded-xl">
                Select a payment method above to proceed
              </div>
            )}
            {askDistanceHere && preview.restaurant && onReconsider && (
              <button
                type="button"
                disabled={placing}
                onClick={() => onReconsider(preview.restaurant!.name, preview.restaurant!.distance_km)}
                className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white dark:bg-zinc-900 hover:bg-amber-100 dark:hover:bg-amber-950/60 py-2.5 px-3 rounded-xl border border-amber-400 dark:border-amber-600"
              >
                Reconsider choice
              </button>
            )}
            <button
              type="button"
              disabled={placing}
              onClick={onEdit}
              className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 py-2.5 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700"
            >
              Edit
            </button>
          </div>

          {/* Mandatory Final Order Confirmation Modal (Yes / No) */}
          {showFinalConfirm && selectedMethod && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby={`final-confirm-title-${preview.confirmation_id}`}
              onClick={() => {
                setShowFinalConfirm(false);
                setDeclinedConfirm(true);
              }}
            >
              <div
                className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-5 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-twiggy-50 dark:bg-orange-950/50 border border-orange-200/70 dark:border-orange-500/30 text-twiggy-600 dark:text-twiggy-500 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h3
                      id={`final-confirm-title-${preview.confirmation_id}`}
                      className="text-sm font-bold text-zinc-900 dark:text-zinc-100"
                    >
                      Confirm Final Order?
                    </h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      {selectedMethod === "COD"
                        ? "Do you want to confirm and place this final order with Cash on Delivery?"
                        : `Do you want to confirm this final order and proceed to payment via ${activeOption?.label}?`}
                    </p>
                  </div>
                </div>

                <div className="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Restaurant</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-right truncate">
                      {restHeader}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Items</span>
                    <span className="text-zinc-800 dark:text-zinc-200 text-right">
                      {preview.items.reduce((sum, i) => sum + i.quantity, 0)} item
                      {preview.items.reduce((sum, i) => sum + i.quantity, 0) === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Payment Method</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {activeOption?.label}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Deliver To</span>
                    <span className="text-zinc-800 dark:text-zinc-200 text-right truncate max-w-[220px]">
                      {preview.delivery_address}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 pt-1.5 border-t border-zinc-200 dark:border-zinc-700 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    <span>Total Amount</span>
                    <span>₹{preview.total}</span>
                  </div>
                </div>

                {(needsAck || isFar) && (
                  <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl p-2.5 space-y-1 text-[11px] text-amber-900 dark:text-amber-200">
                    {needsAck && (
                      <p>• High-value order: exceeds ₹2,000 (exact total ₹{preview.total}).</p>
                    )}
                    {isFar && preview.restaurant && (
                      <p>• Distance alert: {preview.restaurant.distance_km} km away (&gt; 10 km).</p>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2.5 justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFinalConfirm(false);
                      setDeclinedConfirm(true);
                    }}
                    className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    disabled={placing}
                    onClick={() => {
                      setShowFinalConfirm(false);
                      setDeclinedConfirm(false);
                      onConfirm(preview, needsAck ? highValueAck : false, selectedMethod);
                    }}
                    className={`px-5 py-2 rounded-xl text-white text-xs font-semibold transition disabled:opacity-50 ${
                      askDistanceHere ? "bg-amber-600 hover:bg-amber-700" : "bg-twiggy-500 hover:bg-twiggy-600"
                    }`}
                  >
                    {selectedMethod === "COD" ? "Yes, place order" : "Yes, proceed to payment"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
