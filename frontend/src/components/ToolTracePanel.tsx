"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, ShieldAlert, Wrench } from "lucide-react";
import type { ToolTraceEntry } from "@/lib/types";

export function ToolTracePanel({ traces }: { traces: ToolTraceEntry[] }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  return (
    <div className="flex flex-col h-full bg-white border border-zinc-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 bg-zinc-50/70">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-twiggy-500" />
          <h2 className="text-sm font-semibold text-zinc-900">MCP Tool Trace</h2>
        </div>
        <span className="text-xs text-zinc-500 font-medium">{traces.length} calls</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {traces.length === 0 ? (
          <div className="text-center py-8 px-4">
            <p className="text-xs text-zinc-400">
              Live calls from Genie to <code className="bg-zinc-100 px-1 rounded">/mcp</code> appear here with latency and guardrail blocks.
            </p>
          </div>
        ) : (
          traces.map((t) => {
            const isOpen = !!expanded[t.id];
            return (
              <div
                key={t.id}
                className={`border rounded-xl text-xs overflow-hidden transition-colors ${
                  t.status === "blocked"
                    ? "border-red-200 bg-red-50/40"
                    : t.status === "running"
                    ? "border-amber-200 bg-amber-50/40"
                    : "border-zinc-200 bg-white"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => ({ ...prev, [t.id]: !isOpen }))}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-zinc-50/80"
                >
                  {t.status === "running" && <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin shrink-0" />}
                  {t.status === "ok" && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                  {t.status === "blocked" && <ShieldAlert className="w-3.5 h-3.5 text-red-500 shrink-0" />}

                  <code className="font-semibold text-zinc-800 truncate">{t.tool}</code>
                  <span className="ml-auto text-[11px] text-zinc-400 shrink-0">
                    {t.duration_ms !== undefined ? `${t.duration_ms}ms` : "..."}
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  )}
                </button>

                {t.summary && (
                  <div className={`px-3 pb-2 text-[11px] ${t.status === "blocked" ? "text-red-700 font-medium" : "text-zinc-600"}`}>
                    {t.summary}
                  </div>
                )}

                {isOpen && (
                  <div className="border-t border-zinc-100 bg-zinc-50 px-3 py-2 space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Arguments</div>
                    <pre className="text-[11px] text-zinc-700 whitespace-pre-wrap break-all font-mono">
                      {JSON.stringify(t.args, null, 2)}
                    </pre>
                    {t.error && (
                      <>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-red-500 pt-1">
                          Guardrail Refusal ({t.error.code})
                        </div>
                        <p className="text-[11px] text-red-700">{t.error.message}</p>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
