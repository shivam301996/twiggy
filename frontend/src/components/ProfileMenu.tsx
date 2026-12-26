"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HelpCircle, KeyRound, MessageSquareText, User, UserCog } from "lucide-react";
import type { UserProfile } from "@/lib/types";

export function ProfileMenu({
  profile,
  onOpenChangePassword,
  onOpenFeedback,
  onOpenHelp,
}: {
  profile: UserProfile | null;
  onOpenChangePassword: () => void;
  onOpenFeedback: () => void;
  onOpenHelp: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open profile menu"
        title="Profile, Feedback & Help"
        className={`p-2 rounded-lg border text-xs transition ${
          open
            ? "bg-twiggy-50 dark:bg-twiggy-700/20 border-twiggy-200 dark:border-twiggy-700/50 text-twiggy-600 dark:text-twiggy-500"
            : "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
        }`}
      >
        <User className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account options"
          className="absolute right-0 mt-2 w-60 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-xl overflow-hidden z-50"
        >
          {profile && (
            <div className="px-3.5 py-3 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/60">
              <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {profile.name}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {profile.email}
              </p>
            </div>
          )}

          <div className="p-1.5 space-y-0.5 text-xs">
            <Link
              href="/profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
            >
              <UserCog className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
              <div>
                <p className="font-semibold leading-tight">Profile</p>
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500">Diet, allergens &amp; address</p>
              </div>
            </Link>

            {!profile?.is_eval && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenChangePassword();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
              >
                <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold leading-tight">Change Password</p>
                  <p className="text-[10px] text-zinc-400 dark:text-zinc-500">Update your account password</p>
                </div>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenFeedback();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
            >
              <MessageSquareText className="w-4 h-4 text-twiggy-500" />
              <div>
                <p className="font-semibold leading-tight">Feedback</p>
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500">Share ideas or report an issue</p>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenHelp();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
            >
              <HelpCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-semibold leading-tight">Help &amp; Support</p>
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500">Call or email helpdesk</p>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
