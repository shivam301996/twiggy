"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { API_BASE, setStoredToken } from "@/lib/api";
import type { DietType } from "@/lib/types";

const FOOD_HIGHLIGHTS = [
  { src: "/images/biryani.jpg", alt: "Hyderabadi Biryani", label: "Hyderabadi Biryani" },
  { src: "/images/dosa.jpg", alt: "Masala Dosa", label: "Masala Dosa" },
  { src: "/images/paneer.jpg", alt: "Paneer Tikka", label: "Paneer Tikka" },
  { src: "/images/noodles.jpg", alt: "Hakka Noodles", label: "Hakka Noodles" },
];

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const path = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        mode === "signup"
          ? { email, password, name: name || "Twiggy User", address: address || undefined, diet }
          : { email, password };
      const resp = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Authentication failed");
      setStoredToken(data.token);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-gradient-to-br from-twiggy-50 via-[#FAF9F6] to-amber-50/40">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
        {/* Desktop Food Photo Collage */}
        <div className="hidden lg:grid lg:col-span-7 grid-cols-2 gap-4">
          {FOOD_HIGHLIGHTS.map((item, idx) => (
            <div
              key={item.src}
              className={`group relative overflow-hidden rounded-3xl shadow-md border border-white/80 aspect-square ${
                idx === 1 || idx === 3 ? "translate-y-5" : ""
              }`}
            >
              <img
                src={item.src}
                alt={item.alt}
                className="w-full h-full object-cover transition duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent p-3.5">
                <span className="text-xs font-medium text-white tracking-wide drop-shadow-sm">
                  {item.label}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Auth Card */}
        <div className="w-full max-w-md mx-auto lg:col-span-5 bg-white border border-zinc-200/90 rounded-3xl shadow-xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-1.5">
            <h1 className="font-brand italic font-black text-4xl sm:text-[2.75rem] leading-tight tracking-[-0.03em] bg-gradient-to-r from-twiggy-700 via-twiggy-500 to-amber-500 bg-clip-text text-transparent pr-1">
              Twiggy
            </h1>
            <p className="text-xs text-zinc-500">
              Powered by <span className="font-bold text-zinc-900">Genie</span> — food ordering made simple
            </p>
          </div>

          {/* Mobile Food Photo Strip */}
          <div className="grid grid-cols-4 gap-2 lg:hidden">
            {FOOD_HIGHLIGHTS.map((item) => (
              <div
                key={item.src}
                className="overflow-hidden rounded-2xl aspect-square shadow-sm border border-zinc-100"
              >
                <img
                  src={item.src}
                  alt={item.alt}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 bg-zinc-100 p-1 rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`py-2 rounded-lg transition ${mode === "login" ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500"}`}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`py-2 rounded-lg transition ${mode === "signup" ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500"}`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <input
              type="text"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
            />
          )}
          <input
            type="email"
            required
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Password (min 6 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
          />

          {mode === "signup" && (
            <div className="space-y-3 pt-1">
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full px-3.5 py-2.5 text-xs border border-zinc-200 rounded-xl bg-white"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
              <input
                type="text"
                placeholder="Delivery address (optional)"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2 text-xs border border-zinc-200 rounded-xl"
              />
            </div>
          )}

          {error && <p className="text-xs text-red-600 bg-red-50 p-2.5 rounded-xl">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
          >
            {loading ? "Please wait..." : mode === "signup" ? "Create Account & Start" : "Log In"}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}
