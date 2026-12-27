"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, HelpCircle, MessageSquareText, Save } from "lucide-react";
import { getOrders, getProfile, getStoredToken, updateProfile } from "@/lib/api";
import { ALLERGEN_OPTIONS, CITIES, type DietType, type OrderData, type UserProfile } from "@/lib/types";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FeedbackModal } from "@/components/FeedbackModal";
import { HelpModal } from "@/components/HelpModal";

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [showFeedback, setShowFeedback] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    getProfile().then(setProfile).catch(() => router.replace("/login"));
    getOrders()
      .then((res) => setOrders(res.orders || []))
      .catch(() => {});
  }, [router]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError("");
    const trimmedAddress = profile.address.trim();
    if (trimmedAddress.length < 2) {
      setError("Please enter your delivery address.");
      return;
    }
    const trimmedPhone = (profile.phone || "").trim();
    const digits = trimmedPhone.replace(/\D/g, "");
    if (!/^\+?[0-9\s\-()]+$/.test(trimmedPhone) || digits.length < 10 || digits.length > 15) {
      setError("Please enter a valid phone number (10–15 digits).");
      return;
    }
    try {
      const updated = await updateProfile({
        name: profile.name,
        city: profile.city,
        address: trimmedAddress,
        phone: trimmedPhone,
        diet: profile.diet,
        allergens: profile.allergens,
        default_budget: profile.default_budget,
      });
      setProfile(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save preferences.");
    }
  }

  function toggleAllergen(a: string) {
    if (!profile) return;
    const next = profile.allergens.includes(a)
      ? profile.allergens.filter((x) => x !== a)
      : [...profile.allergens, a];
    setProfile({ ...profile, allergens: next });
  }

  if (!profile) return <div className="p-8 text-sm text-zinc-500 dark:text-zinc-400">Loading profile...</div>;

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0F1115] p-4 sm:p-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Genie
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFeedback(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <MessageSquareText className="w-3.5 h-3.5 text-twiggy-500" /> Feedback
            </button>
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <HelpCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Help
            </button>
            <ThemeToggle />
          </div>
        </div>

        <form onSubmit={handleSave} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-6 shadow-sm space-y-4">
          <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">Profile &amp; Preferences</h1>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 dark:text-zinc-400 font-medium">Name</span>
              <input
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                className="w-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-xl px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 dark:text-zinc-400 font-medium">City</span>
              <select
                value={profile.city}
                onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
              >
                {CITIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 dark:text-zinc-400 font-medium">Diet</span>
              <select
                value={profile.diet}
                onChange={(e) => setProfile({ ...profile, diet: e.target.value as DietType })}
                className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
              >
                <option value="general">General (All — Veg, Non-Veg, Jain, Egg)</option>
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 dark:text-zinc-400 font-medium">Default Budget (₹)</span>
              <input
                type="number"
                min={50}
                max={50000}
                value={profile.default_budget}
                onChange={(e) => setProfile({ ...profile, default_budget: Number(e.target.value) })}
                className="w-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-xl px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 dark:text-zinc-400 font-medium">
                Phone Number <span className="text-red-500">*</span>
              </span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                maxLength={32}
                placeholder="e.g. +91 98765 43210"
                value={profile.phone || ""}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                className="w-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-xl px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 dark:text-zinc-400 font-medium">
                Delivery Address <span className="text-red-500">*</span>
              </span>
              <input
                required
                minLength={2}
                maxLength={255}
                autoComplete="street-address"
                placeholder="House/flat no., street, landmark"
                value={profile.address}
                onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                className="w-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-xl px-3 py-2 text-sm"
              />
            </label>
          </div>

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-xl">{error}</p>
          )}

          <div className="space-y-1.5">
            <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">Forbidden Allergens</span>
            <div className="flex flex-wrap gap-2">
              {ALLERGEN_OPTIONS.map((a) => (
                <button
                  type="button"
                  key={a}
                  onClick={() => toggleAllergen(a)}
                  className={`text-xs px-3 py-1.5 rounded-full border transition ${
                    profile.allergens.includes(a)
                      ? "bg-red-50 dark:bg-red-950/50 border-red-300 dark:border-red-700 text-red-700 dark:text-red-300 font-semibold"
                      : "bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                  }`}
                >
                  {a.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center gap-2"
          >
            {saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {saved ? "Saved!" : "Save Preferences"}
          </button>
        </form>
      </div>

      {showFeedback && <FeedbackModal onClose={() => setShowFeedback(false)} />}
      {showHelp && (
        <HelpModal
          profile={profile}
          recentOrders={orders}
          onClose={() => setShowHelp(false)}
        />
      )}
    </div>
  );
}
