"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Plus, Users, CheckCircle2 } from "lucide-react";
import { API_BASE, apiFetch, getStoredToken, markPreserveCartOnce } from "@/lib/api";
import { ThemeToggle } from "@/components/ThemeToggle";

interface GroupItem {
  id: number;
  participant_name: string;
  dish_id: string;
  dish_name: string;
  quantity: number;
  line_total: number;
  allergens: string[];
  veg_type: string;
}

interface MenuDish {
  id: string;
  name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
}

interface GroupData {
  code: string;
  title: string;
  restaurant: { id: string; name: string; city: string; cuisine: string; is_open: boolean } | null;
  is_locked: boolean;
  items: GroupItem[];
  subtotal: number;
  participant_count: number;
  menu: MenuDish[];
}

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = (params?.code || "").toUpperCase();
  const [group, setGroup] = useState<GroupData | null>(null);
  const [name, setName] = useState("");
  const [mergeMsg, setMergeMsg] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    const resp = await fetch(`${API_BASE}/api/groups/${code}`);
    if (!resp.ok) {
      setError("Group order not found");
      return;
    }
    setGroup(await resp.json());
  }

  useEffect(() => {
    if (code) refresh();
  }, [code]);

  async function handleAddDish(dishId: string) {
    if (!name.trim()) {
      alert("Enter your name first!");
      return;
    }
    const resp = await fetch(`${API_BASE}/api/groups/${code}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participant_name: name.trim(), dish_id: dishId, quantity: 1 }),
    });
    if (!resp.ok) {
      const d = await resp.json();
      alert(d.detail || "Could not add dish");
      return;
    }
    await refresh();
  }

  async function handleMerge() {
    try {
      const res = await apiFetch<{ added: unknown[]; skipped: Array<{ dish_id: string; participant: string }> }>(
        `/api/groups/${code}/merge`,
        { method: "POST" }
      );
      setMergeMsg(
        `Merged ${res.added.length} safe item(s) into your cart` +
          (res.skipped.length > 0 ? ` · Skipped ${res.skipped.length} item(s) blocked by your diet/allergens.` : "!")
      );
      await refresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Only the host can merge");
    }
  }

  if (error) return <div className="p-8 text-sm text-red-600 dark:text-red-400">{error}</div>;
  if (!group) return <div className="p-8 text-sm text-zinc-500 dark:text-zinc-400">Loading group order...</div>;

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0F1115] p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            onClick={() => {
              if (mergeMsg) markPreserveCartOnce();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Genie
          </Link>
          <ThemeToggle />
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-twiggy-500" />
              <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">{group.title}</h1>
              <code className="text-xs bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded-lg">{group.code}</code>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {group.restaurant?.name} ({group.restaurant?.city}) · {group.participant_count} friend(s) · Subtotal ₹{group.subtotal}
            </p>
          </div>
          {!group.is_locked && getStoredToken() && (
            <button
              type="button"
              onClick={handleMerge}
              className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold px-4 py-2 rounded-xl"
            >
              Merge into Host Cart
            </button>
          )}
        </div>

        {mergeMsg && (
          <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs p-3 rounded-xl flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{mergeMsg}</span>
            <button
              onClick={() => {
                markPreserveCartOnce();
                router.push("/");
              }}
              className="ml-auto font-bold underline"
            >
              Go to Cart
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Items added so far</h2>
          {group.items.length === 0 ? (
            <p className="text-xs text-zinc-400 dark:text-zinc-500">No items yet. Enter your name below and add a dish!</p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {group.items.map((gi) => (
                <div key={gi.id} className="py-2 flex justify-between text-xs">
                  <span>
                    <strong className="text-zinc-900 dark:text-zinc-100">{gi.participant_name}</strong>: {gi.quantity}× {gi.dish_name}
                    {gi.allergens.length > 0 && (
                      <span className="ml-2 text-[10px] text-red-600 dark:text-red-400">({gi.allergens.join(", ")})</span>
                    )}
                  </span>
                  <span className="font-semibold">₹{gi.line_total}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {!group.is_locked && (
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-4 space-y-3">
            <input
              type="text"
              placeholder="Your name (e.g. Rohan)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full sm:w-64 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-xl px-3 py-2 text-sm"
            />
            <div className="grid sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
              {group.menu.map((d) => (
                <div key={d.id} className="border border-zinc-200 dark:border-zinc-700 rounded-xl p-3 flex items-center justify-between gap-2 bg-white dark:bg-zinc-800/50">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">{d.name}</p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      ₹{d.price} · {d.jain_friendly ? "Jain" : d.veg_type} · Spice {d.spice_level}/5
                    </p>
                    {d.allergens.length > 0 && (
                      <p className="text-[10px] text-red-600 dark:text-red-400">Allergens: {d.allergens.join(", ")}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddDish(d.id)}
                    className="p-2 rounded-lg bg-twiggy-50 dark:bg-twiggy-700/20 text-twiggy-600 dark:text-twiggy-500 hover:bg-twiggy-100 dark:hover:bg-twiggy-700/30 shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
