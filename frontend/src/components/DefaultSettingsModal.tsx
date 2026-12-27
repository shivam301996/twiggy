"use client";

import { useState } from "react";
import { MapPin, Phone, ShieldCheck, SlidersHorizontal, Sparkles } from "lucide-react";
import { updateProfile } from "@/lib/api";
import { ALLERGEN_OPTIONS, CITIES, type DietType, type UserProfile } from "@/lib/types";

const BUDGET_PRESETS = [300, 500, 800, 1200] as const;
const PHONE_ALLOWED_RE = /^\+?[0-9\s\-()]+$/;
const DIET_OPTIONS: { value: DietType; label: string; activeCls: string }[] = [
  { value: "general", label: "General", activeCls: "bg-sky-50 border-sky-400 text-sky-800 font-semibold" },
  { value: "veg", label: "Veg", activeCls: "bg-emerald-50 border-emerald-400 text-emerald-800 font-semibold" },
  { value: "nonveg", label: "Non-Veg", activeCls: "bg-red-50 border-red-400 text-red-800 font-semibold" },
  { value: "jain", label: "Jain", activeCls: "bg-teal-50 border-teal-400 text-teal-800 font-semibold" },
  { value: "eggetarian", label: "Eggetarian", activeCls: "bg-amber-50 border-amber-400 text-amber-800 font-semibold" },
];

export function DefaultSettingsModal({
  profile,
  onComplete,
}: {
  profile: UserProfile;
  onComplete: (updated: UserProfile) => void;
}) {
  const [city, setCity] = useState<string>(profile.city || "Bengaluru");
  const [address, setAddress] = useState<string>("");
  const [phone, setPhone] = useState<string>(profile.phone || "");
  const [diet, setDiet] = useState<DietType>(profile.diet || "veg");
  const [allergens, setAllergens] = useState<string[]>(profile.allergens || []);
  const [budget, setBudget] = useState<number>(profile.default_budget || 500);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rawFirstName = profile.name?.trim().split(/\s+/)[0] || "";
  const firstName =
    rawFirstName && profile.name?.trim().toLowerCase() !== "twiggy user"
      ? rawFirstName.charAt(0).toUpperCase() + rawFirstName.slice(1)
      : "";

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const clampedBudget = Number.isFinite(budget) ? budget : 500;
    if (clampedBudget < 50 || clampedBudget > 50000) {
      setError("Default budget must be between ₹50 and ₹50,000.");
      return;
    }
    const trimmedAddress = address.trim();
    if (trimmedAddress.length < 2) {
      setError("Please enter your delivery address.");
      return;
    }
    const trimmedPhone = phone.trim();
    const phoneDigits = trimmedPhone.replace(/\D/g, "");
    if (!PHONE_ALLOWED_RE.test(trimmedPhone) || phoneDigits.length < 10 || phoneDigits.length > 15) {
      setError("Please enter a valid phone number (10–15 digits).");
      return;
    }
    setSaving(true);
    try {
      const updated = await updateProfile({
        city,
        address: trimmedAddress,
        phone: trimmedPhone,
        diet,
        allergens,
        default_budget: clampedBudget,
        onboarding_completed: true,
      });
      onComplete(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="default-settings-title"
    >
      <form
        onSubmit={handleSave}
        className="w-full max-w-lg my-auto bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-3xl shadow-2xl p-6 sm:p-7 space-y-4"
      >
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 bg-twiggy-50 dark:bg-twiggy-700/20 text-twiggy-600 dark:text-twiggy-500 px-2.5 py-1 rounded-full text-[11px] font-semibold">
            <Sparkles className="w-3.5 h-3.5" /> {firstName ? `Welcome, ${firstName}! · First-time setup` : "First-time setup"}
          </div>
          <h2 id="default-settings-title" className="text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-twiggy-500" />
            Set your default preferences
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Tell Genie your delivery details, phone number, diet, allergens to block, and usual meal budget. You can change these anytime in Profile.
          </p>
        </div>

        <div className="flex items-start gap-3 p-3 rounded-2xl bg-gradient-to-r from-twiggy-50/90 via-amber-50/70 to-orange-50/60 dark:from-twiggy-950/30 dark:via-zinc-800/80 dark:to-amber-950/20 border border-twiggy-200/70 dark:border-twiggy-700/40">
          <div className="w-8 h-8 rounded-xl bg-twiggy-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="space-y-0.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-300">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">Meet Genie — your AI food assistant</p>
            <p>
              Just tell Genie what you crave in English or Hinglish. It finds safe dishes, respects your diet &amp; budget, blocks allergens, and always asks before placing an order.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-2">
            <label htmlFor="default-city-select" className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-twiggy-500" />
              Delivery city <span className="text-red-500">*</span>
            </label>
            <select
              id="default-city-select"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full px-3.5 py-2 text-xs border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="default-phone-input" className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-twiggy-500" />
              Phone number <span className="text-red-500">*</span>
            </label>
            <input
              id="default-phone-input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              maxLength={32}
              placeholder="e.g. +91 98765 43210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2 text-xs border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="default-address-input" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Delivery address <span className="text-red-500">*</span>
          </label>
          <input
            id="default-address-input"
            type="text"
            required
            minLength={2}
            maxLength={255}
            autoComplete="street-address"
            placeholder="House/flat no., street, landmark"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-3.5 py-2 text-xs border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Diet preference (General includes all categories)
          </label>
          <div className="flex flex-wrap gap-2">
            {DIET_OPTIONS.map((opt) => {
              const active = diet === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDiet(opt.value)}
                  aria-pressed={active}
                  className={`text-xs py-2 px-2.5 rounded-xl border transition ${
                    active
                      ? opt.activeCls
                      : "bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Allergens to block
            </label>
            <span className="text-[11px] text-zinc-400">
              {allergens.length === 0 ? "None selected" : `${allergens.length} selected`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {ALLERGEN_OPTIONS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  type="button"
                  key={a}
                  onClick={() => toggleAllergen(a)}
                  aria-pressed={active}
                  className={`text-xs px-3 py-1.5 rounded-full border transition ${
                    active
                      ? "bg-red-50 dark:bg-red-950/50 border-red-300 dark:border-red-700 text-red-700 dark:text-red-300 font-semibold"
                      : "bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                  }`}
                >
                  {a.replace("_", " ")}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="default-budget-input" className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Default budget (₹)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="default-budget-input"
              type="number"
              min={50}
              max={50000}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-28 px-3 py-2 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
            />
            <div className="flex flex-wrap gap-1.5">
              {BUDGET_PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset}
                  onClick={() => setBudget(preset)}
                  className={`text-xs px-2.5 py-1.5 rounded-lg border transition ${
                    budget === preset
                      ? "bg-twiggy-50 dark:bg-twiggy-700/20 border-twiggy-300 dark:border-twiggy-600 text-twiggy-700 dark:text-twiggy-500 font-semibold"
                      : "bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                  }`}
                >
                  ₹{preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-xl">{error}</p>
        )}

        <div className="pt-1">
          <button
            type="submit"
            disabled={saving}
            className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold py-2.5 rounded-xl transition disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save & Continue"}
          </button>
        </div>
      </form>
    </div>
  );
}
