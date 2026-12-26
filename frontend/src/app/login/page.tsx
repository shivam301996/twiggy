"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Copy, KeyRound } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { API_BASE, forgotPassword, resetPassword, setStoredToken } from "@/lib/api";
import type { DietType } from "@/lib/types";

const FOOD_HIGHLIGHTS = [
  { src: "/images/biryani.jpg", alt: "Hyderabadi Biryani", label: "Hyderabadi Biryani" },
  { src: "/images/dosa.jpg", alt: "Masala Dosa", label: "Masala Dosa" },
  { src: "/images/paneer.jpg", alt: "Paneer Tikka", label: "Paneer Tikka" },
  { src: "/images/noodles.jpg", alt: "Hakka Noodles", label: "Hakka Noodles" },
];

type AuthMode = "login" | "signup" | "forgot_request" | "forgot_reset";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");

  // Forgot / reset password state
  const [resetCode, setResetCode] = useState("");
  const [demoResetCode, setDemoResetCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function switchMode(next: AuthMode) {
    setMode(next);
    setError("");
    if (next === "login" || next === "signup") {
      setDemoResetCode(null);
      setCopiedCode(false);
      setResetCode("");
      setNewPassword("");
      setConfirmPassword("");
      if (next === "signup") setInfoMessage("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfoMessage("");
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

  async function handleForgotRequest(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfoMessage("");
    setDemoResetCode(null);
    setCopiedCode(false);
    setLoading(true);
    try {
      const res = await forgotPassword(email.trim());
      setInfoMessage(res.message);
      if (res.demo_reset_code) {
        setDemoResetCode(res.demo_reset_code);
        setResetCode(res.demo_reset_code);
      } else {
        setResetCode("");
      }
      setMode("forgot_reset");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset code");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await resetPassword({
        email: email.trim(),
        token: resetCode.trim(),
        new_password: newPassword,
      });
      setPassword("");
      setResetCode("");
      setDemoResetCode(null);
      setNewPassword("");
      setConfirmPassword("");
      setInfoMessage(res.message || "Password reset successfully. Please log in with your new password.");
      setMode("login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset password");
    } finally {
      setLoading(false);
    }
  }

  const isForgot = mode === "forgot_request" || mode === "forgot_reset";

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 sm:p-6 bg-gradient-to-br from-twiggy-50 via-[#FAF9F6] to-amber-50/40 dark:from-[#0F1115] dark:via-[#14171D] dark:to-[#1C1613]">
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
        {/* Desktop Food Photo Collage */}
        <div className="hidden lg:grid lg:col-span-7 grid-cols-2 gap-4">
          {FOOD_HIGHLIGHTS.map((item, idx) => (
            <div
              key={item.src}
              className={`group relative overflow-hidden rounded-3xl shadow-md border border-white/80 dark:border-zinc-700/70 aspect-square ${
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
        <div className="w-full max-w-md mx-auto lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700 rounded-3xl shadow-xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-1.5">
            <h1 className="font-brand italic font-black text-4xl sm:text-[2.75rem] leading-tight tracking-[-0.03em] bg-gradient-to-r from-twiggy-700 via-twiggy-500 to-amber-500 bg-clip-text text-transparent pr-1">
              Twiggy
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Powered by <span className="font-bold text-zinc-900 dark:text-zinc-100">Genie</span> — food ordering made simple
            </p>
          </div>

          {/* Mobile Food Photo Strip */}
          <div className="grid grid-cols-4 gap-2 lg:hidden">
            {FOOD_HIGHLIGHTS.map((item) => (
              <div
                key={item.src}
                className="overflow-hidden rounded-2xl aspect-square shadow-sm border border-zinc-100 dark:border-zinc-700"
              >
                <img
                  src={item.src}
                  alt={item.alt}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>

          {!isForgot ? (
            <>
              <div className="grid grid-cols-2 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  className={`py-2 rounded-lg transition ${mode === "login" ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm" : "text-zinc-500 dark:text-zinc-400"}`}
                >
                  Log In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode("signup")}
                  className={`py-2 rounded-lg transition ${mode === "signup" ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm" : "text-zinc-500 dark:text-zinc-400"}`}
                >
                  Sign Up
                </button>
              </div>

              {infoMessage && (
                <div className="flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-2.5 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === "signup" && (
                  <input
                    type="text"
                    placeholder="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />
                )}
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                />
                <div className="space-y-1.5">
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Password (min 6 chars)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />
                  {mode === "login" && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setInfoMessage("");
                          switchMode("forgot_request");
                        }}
                        className="text-xs font-semibold text-twiggy-600 dark:text-twiggy-400 hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                </div>

                {mode === "signup" && (
                  <div className="space-y-3 pt-1">
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as DietType)}
                      className="w-full px-3.5 py-2.5 text-xs border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                    >
                      <option value="general">General (All — Veg, Non-Veg, Jain, Egg)</option>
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
                      className="w-full px-3.5 py-2 text-xs border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
                    />
                  </div>
                )}

                {error && <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-xl">{error}</p>}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
                >
                  {loading ? "Please wait..." : mode === "signup" ? "Create Account & Start" : "Log In"}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-twiggy-50 dark:bg-twiggy-700/20 text-twiggy-500 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {mode === "forgot_request" ? "Forgot Password" : "Set New Password"}
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {mode === "forgot_request"
                      ? "Enter your account email to receive a reset code."
                      : "Enter your reset code and choose a new password."}
                  </p>
                </div>
              </div>

              {mode === "forgot_request" ? (
                <form onSubmit={handleForgotRequest} className="space-y-3.5">
                  <input
                    type="email"
                    required
                    placeholder="Registered email address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />

                  {error && <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-xl">{error}</p>}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? "Generating code..." : "Send Reset Code"}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetSubmit} className="space-y-3">
                  {infoMessage && (
                    <div className="text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700 p-2.5 rounded-xl space-y-2">
                      <p>{infoMessage}</p>
                      {demoResetCode && (
                        <div className="flex items-center gap-2">
                          <code className="flex-1 text-[11px] bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-600 px-2.5 py-1.5 rounded-lg font-mono select-all">
                            {demoResetCode}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(demoResetCode);
                              setCopiedCode(true);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 rounded-lg shrink-0"
                          >
                            {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedCode ? "Copied" : "Copy"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <input
                    type="email"
                    required
                    placeholder="Email address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Reset code (e.g. twgr_...)"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="New password (min 6 chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-zinc-200 dark:border-zinc-700 rounded-xl bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  />

                  {error && <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-xl">{error}</p>}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-twiggy-500 hover:bg-twiggy-600 text-white font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    {loading ? "Updating password..." : "Reset Password"}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setInfoMessage("");
                  switchMode("login");
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Log In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
