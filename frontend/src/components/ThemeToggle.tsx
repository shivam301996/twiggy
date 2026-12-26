"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const THEME_KEY = "twiggy_theme";

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [dark, setDark] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // ignore storage failures
    }
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Switch to Day (Light) mode" : "Switch to Night (Dark) mode"}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition ${
        compact ? "p-2" : "px-2.5 py-2 text-xs font-medium"
      }`}
    >
      {mounted && dark ? (
        <>
          <Sun className="w-4 h-4 text-amber-400" />
          {!compact && <span className="hidden sm:inline">Day</span>}
        </>
      ) : (
        <>
          <Moon className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
          {!compact && <span className="hidden sm:inline">Night</span>}
        </>
      )}
    </button>
  );
}
