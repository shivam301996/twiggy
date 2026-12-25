"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, ShieldCheck, ArrowRight } from "lucide-react";
import { API_BASE, setStoredToken } from "@/lib/api";
import { ALLERGEN_OPTIONS, CITIES, type DietType } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function toggleAllergen(a: string) {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const path = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        mode === "signup"
          ? { email, password, name: name || "Twiggy User", city, address: address || undefined, diet, allergens, default_budget: budget }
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

  async function handleDemoUser() {
    setError("");
    setLoading(true);
    try {
      const resp = await fetch(`${API_BASE}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet, allergens, city, budget }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error("Failed to create demo session");
      setStoredToken(data.token);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-twiggy-50 via-[#FAF9F6] to-amber-50/40">
      <div className="w-full max-w-md bg-white border border-zinc-200 rounded-3xl shadow-xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 bg-twiggy-50 text-twiggy-600 px-3 py-1 rounded-full text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" /> Powered by Twiggy MCP
          </div>
          <h1 className="text-2xl font-bold text-zinc-900">Twiggy &amp; Genie</h1>
          <p className="text-xs text-zinc-500">
            AI ordering with deterministic diet, allergen &amp; ₹2,000 safety guardrails.
          </p>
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
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="px-3 py-2 text-xs border border-zinc-200 rounded-xl bg-white"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as DietType)}
                  className="px-3 py-2 text-xs border border-zinc-200 rounded-xl bg-white"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="Delivery address (optional)"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2 text-xs border border-zinc-200 rounded-xl"
              />
              <div>
                <p className="text-[11px] font-medium text-zinc-500 mb-1.5">Allergens (hard-blocked in code)</p>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_OPTIONS.map((a) => (
                    <button
                      type="button"
                      key={a}
                      onClick={() => toggleAllergen(a)}
                      className={`text-[11px] px-2.5 py-1 rounded-full border transition ${
                        allergens.includes(a)
                          ? "bg-red-50 border-red-300 text-red-700 font-semibold"
                          : "bg-zinc-50 border-zinc-200 text-zinc-600"
                      }`}
                    >
                      {a.replace("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between text-xs text-zinc-600">
                <span>Default budget</span>
                <input
                  type="number"
                  min={100}
                  max={10000}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="w-24 px-2.5 py-1 border border-zinc-200 rounded-lg text-right"
                />
              </div>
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

        <div className="pt-3 border-t border-zinc-100 space-y-2">
          <button
            type="button"
            disabled={loading}
            onClick={handleDemoUser}
            className="w-full border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition"
          >
            <ShieldCheck className="w-4 h-4" />
            Quick Demo ({diet} · {city} · ₹{budget})
          </button>
          <p className="text-[10px] text-center text-zinc-400">
            Uses <code className="bg-zinc-100 px-1 rounded">POST /api/eval/token</code> — same contract used by automated tests.
          </p>
        </div>
      </div>
    </div>
  );
}
