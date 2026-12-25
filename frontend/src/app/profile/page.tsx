"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Copy, Save, Terminal } from "lucide-react";
import { API_BASE, getProfile, getStoredToken, updateProfile } from "@/lib/api";
import { ALLERGEN_OPTIONS, CITIES, type DietType, type UserProfile } from "@/lib/types";

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [saved, setSaved] = useState(false);
  const [copiedCfg, setCopiedCfg] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    const t = getStoredToken();
    if (!t) {
      router.replace("/login");
      return;
    }
    setToken(t);
    getProfile().then(setProfile).catch(() => router.replace("/login"));
  }, [router]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    const updated = await updateProfile({
      name: profile.name,
      city: profile.city,
      address: profile.address,
      diet: profile.diet,
      allergens: profile.allergens,
      default_budget: profile.default_budget,
    });
    setProfile(updated);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function toggleAllergen(a: string) {
    if (!profile) return;
    const next = profile.allergens.includes(a)
      ? profile.allergens.filter((x) => x !== a)
      : [...profile.allergens, a];
    setProfile({ ...profile, allergens: next });
  }

  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: `${API_BASE}/mcp`,
          headers: {
            Authorization: `Bearer ${token || "<your-token>"}`,
          },
        },
      },
    },
    null,
    2
  );

  if (!profile) return <div className="p-8 text-sm text-zinc-500">Loading profile...</div>;

  return (
    <div className="min-h-screen bg-[#FAF9F6] p-4 sm:p-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Genie
        </Link>

        <form onSubmit={handleSave} className="bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm space-y-4">
          <h1 className="text-lg font-bold text-zinc-900">Profile &amp; Safety Guardrails</h1>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 font-medium">Name</span>
              <input
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                className="w-full border border-zinc-200 rounded-xl px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 font-medium">City</span>
              <select
                value={profile.city}
                onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                className="w-full border border-zinc-200 rounded-xl px-3 py-2 text-sm bg-white"
              >
                {CITIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 font-medium">Diet (hard-enforced in code)</span>
              <select
                value={profile.diet}
                onChange={(e) => setProfile({ ...profile, diet: e.target.value as DietType })}
                className="w-full border border-zinc-200 rounded-xl px-3 py-2 text-sm bg-white"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-zinc-500 font-medium">Default Budget (₹)</span>
              <input
                type="number"
                min={50}
                max={50000}
                value={profile.default_budget}
                onChange={(e) => setProfile({ ...profile, default_budget: Number(e.target.value) })}
                className="w-full border border-zinc-200 rounded-xl px-3 py-2 text-sm"
              />
            </label>
          </div>

          <label className="block text-xs space-y-1">
            <span className="text-zinc-500 font-medium">Delivery Address</span>
            <input
              value={profile.address}
              onChange={(e) => setProfile({ ...profile, address: e.target.value })}
              className="w-full border border-zinc-200 rounded-xl px-3 py-2 text-sm"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs text-zinc-500 font-medium">Forbidden Allergens</span>
            <div className="flex flex-wrap gap-2">
              {ALLERGEN_OPTIONS.map((a) => (
                <button
                  type="button"
                  key={a}
                  onClick={() => toggleAllergen(a)}
                  className={`text-xs px-3 py-1.5 rounded-full border transition ${
                    profile.allergens.includes(a)
                      ? "bg-red-50 border-red-300 text-red-700 font-semibold"
                      : "bg-zinc-50 border-zinc-200 text-zinc-600"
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
            {saved ? "Saved!" : "Save Guardrails"}
          </button>
        </form>

        {/* External MCP Client Config */}
        <div className="bg-zinc-900 text-zinc-100 rounded-2xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-twiggy-500" />
              <h2 className="text-sm font-bold">Connect Claude Desktop / Cursor / MCP Inspector</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(mcpConfig);
                setCopiedCfg(true);
                setTimeout(() => setCopiedCfg(false), 1800);
              }}
              className="text-xs bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 rounded-lg flex items-center gap-1"
            >
              {copiedCfg ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCfg ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="text-xs font-mono overflow-x-auto bg-black/40 p-3 rounded-xl text-emerald-300">
            {mcpConfig}
          </pre>
        </div>
      </div>
    </div>
  );
}
