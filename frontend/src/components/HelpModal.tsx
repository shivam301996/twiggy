"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Grid,
  HelpCircle,
  Mail,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  getGuestSupportEmails,
  getMySupportEmails,
  sendGuestSupportEmail,
  sendSupportEmail,
} from "@/lib/api";
import type { OrderData, SupportEmailItem, UserProfile } from "@/lib/types";

type HelpTab = "home" | "call" | "email";

const HELPDESK_EMAIL = "helpdesk@twiggy.example";
const SUPPORT_PHONE = "1800-123-8944";
const EMAIL_TEMPLATES = [
  { label: "Order status", subject: "Inquiry about my recent order status", body: "Hi Helpdesk team,\n\nCould you please share an update on my recent order?\n\nThanks!" },
  { label: "Missing item", subject: "Missing item in my delivered order", body: "Hi Helpdesk team,\n\nOne or more items were missing from my recent order. Please look into this and help with a resolution.\n\nThanks!" },
  { label: "Refund request", subject: "Refund request for my order", body: "Hi Helpdesk team,\n\nI would like to request a refund for my order due to an issue with the delivery.\n\nThanks!" },
  { label: "Delivery issue", subject: "Issue with order delivery", body: "Hi Helpdesk team,\n\nI experienced an issue with the delivery of my order. Kindly assist.\n\nThanks!" },
];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function HelpModal({
  profile,
  recentOrders,
  defaultEmail = "",
  onClose,
}: {
  profile: UserProfile | null;
  recentOrders: OrderData[];
  defaultEmail?: string;
  onClose: () => void;
}) {
  const isLoggedIn = Boolean(profile);
  const [tab, setTab] = useState<HelpTab>("home");

  // Dummy call state
  const [callState, setCallState] = useState<"idle" | "connecting" | "connected" | "ended">("idle");
  const [callSeconds, setCallSeconds] = useState(0);
  const [lastDuration, setLastDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [keypadInput, setKeypadInput] = useState("");
  const [keypadHint, setKeypadHint] = useState("");

  // Email mailbox state
  const [mailView, setMailView] = useState<"compose" | "sent">("compose");
  const [fromEmail, setFromEmail] = useState<string>(defaultEmail);
  const [selectedOrderId, setSelectedOrderId] = useState<string>(recentOrders[0]?.order_id || "");
  const [mailSubject, setMailSubject] = useState("");
  const [mailBody, setMailBody] = useState("");
  const [sendingMail, setSendingMail] = useState(false);
  const [mailError, setMailError] = useState("");
  const [sentConfirm, setSentConfirm] = useState<SupportEmailItem | null>(null);
  const [sentEmails, setSentEmails] = useState<SupportEmailItem[]>([]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (tab === "email") {
      const load = isLoggedIn ? getMySupportEmails : getGuestSupportEmails;
      load()
        .then((res) => setSentEmails(res.items || []))
        .catch(() => {});
    }
  }, [tab, isLoggedIn]);

  // Connecting -> Connected dummy call transition
  useEffect(() => {
    if (callState !== "connecting") return;
    const timer = setTimeout(() => {
      setCallState("connected");
      setCallSeconds(0);
    }, 1200);
    return () => clearTimeout(timer);
  }, [callState]);

  // Live call duration counter
  useEffect(() => {
    if (callState !== "connected") return;
    const iv = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(iv);
  }, [callState]);

  function startCall() {
    setCallState("connecting");
    setCallSeconds(0);
    setMuted(false);
    setSpeaker(false);
    setShowKeypad(false);
    setKeypadInput("");
    setKeypadHint("");
  }

  function endCall() {
    setLastDuration(callSeconds);
    setCallState("ended");
    setShowKeypad(false);
  }

  function pressDigit(d: string) {
    setKeypadInput((prev) => (prev + d).slice(-12));
    if (d === "1") setKeypadHint("IVR: Latest order status selected.");
    else if (d === "2") setKeypadHint("IVR: Billing & refund queue selected.");
    else if (d === "3") setKeypadHint("IVR: Connecting to delivery support desk.");
    else setKeypadHint(`Pressed ${d}`);
  }

  async function handleSendEmail(e: React.FormEvent) {
    e.preventDefault();
    setMailError("");
    const guestEmail = fromEmail.trim();
    if (!isLoggedIn && (!guestEmail || !guestEmail.includes("@") || !guestEmail.split("@")[1]?.includes("."))) {
      setMailError("Please enter a valid email address so our helpdesk can reply.");
      return;
    }
    if (mailSubject.trim().length < 2) {
      setMailError("Please enter a subject for your email.");
      return;
    }
    if (mailBody.trim().length < 5) {
      setMailError("Please write a short message (at least 5 characters).");
      return;
    }
    setSendingMail(true);
    try {
      const saved = isLoggedIn
        ? await sendSupportEmail({
            subject: mailSubject.trim(),
            body: mailBody.trim(),
            order_id: selectedOrderId || null,
          })
        : await sendGuestSupportEmail({
            from_email: guestEmail,
            subject: mailSubject.trim(),
            body: mailBody.trim(),
            order_id: selectedOrderId.trim() || null,
          });
      setSentConfirm(saved);
      setSentEmails((prev) => [saved, ...prev]);
      setMailSubject("");
      setMailBody("");
    } catch (err) {
      setMailError(err instanceof Error ? err.message : "Could not send email.");
    } finally {
      setSendingMail(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 id="help-modal-title" className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Help &amp; Support
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Choose how you&apos;d like to reach us
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help modal"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 overflow-x-auto">
          {(
            [
              { id: "home", label: "All Options", icon: HelpCircle },
              { id: "call", label: "Call Support", icon: Phone },
              { id: "email", label: "Email Helpdesk", icon: Mail },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition ${
                  active
                    ? "border-twiggy-500 text-twiggy-600 dark:text-twiggy-500"
                    : "border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 min-h-[340px]">
          {tab === "home" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => setTab("call")}
                className="text-left p-4 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/40 hover:border-emerald-400 dark:hover:border-emerald-500 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition space-y-2.5"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Call Customer Support
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                    Instant demo helpline call with live timer, mute, speaker &amp; keypad.
                  </p>
                </div>
                <span className="inline-block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {SUPPORT_PHONE} →
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab("email")}
                className="text-left p-4 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-800/40 hover:border-twiggy-400 dark:hover:border-twiggy-500 hover:bg-twiggy-50/40 dark:hover:bg-twiggy-700/10 transition space-y-2.5"
              >
                <div className="w-10 h-10 rounded-xl bg-twiggy-100 dark:bg-twiggy-700/25 text-twiggy-600 dark:text-twiggy-500 flex items-center justify-center">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Write Mail to Helpdesk
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                    Compose a structured support email linked to your order and track sent mail.
                  </p>
                </div>
                <span className="inline-block text-[11px] font-semibold text-twiggy-600 dark:text-twiggy-500">
                  Open Mailbox →
                </span>
              </button>
            </div>
          )}

          {/* DUMMY CALLING TAB */}
          {tab === "call" && (
            <div className="flex flex-col items-center justify-center text-center py-4 space-y-5">
              <div
                className={`w-20 h-20 rounded-full flex items-center justify-center transition ${
                  callState === "connecting"
                    ? "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 animate-pulse"
                    : callState === "connected"
                    ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 ring-8 ring-emerald-50 dark:ring-emerald-950/60"
                    : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                }`}
              >
                <PhoneCall className="w-9 h-9" />
              </div>

              <div className="space-y-1">
                <p className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Twiggy Customer Support
                </p>
                <p className="text-sm font-mono text-zinc-600 dark:text-zinc-300">
                  Toll-Free: {SUPPORT_PHONE}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {callState === "idle" && "24×7 Support · Demo Call (no real call will be placed)"}
                  {callState === "connecting" && "Connecting to an available agent..."}
                  {callState === "connected" && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      Connected (Demo) · {formatDuration(callSeconds)}
                    </span>
                  )}
                  {callState === "ended" && `Call ended · Duration ${formatDuration(lastDuration)}`}
                </p>
              </div>

              {callState === "connected" && showKeypad && (
                <div className="w-60 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 space-y-2">
                  <div className="text-xs font-mono h-5 text-zinc-700 dark:text-zinc-200">
                    {keypadInput || "Press 1: Status · 2: Refund · 3: Agent"}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => pressDigit(d)}
                        className="py-2 rounded-xl bg-white dark:bg-zinc-700 border border-zinc-200 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-600"
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                  {keypadHint && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                      {keypadHint}
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3 flex-wrap justify-center">
                {callState === "idle" || callState === "ended" ? (
                  <button
                    type="button"
                    onClick={startCall}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-6 py-3 rounded-full inline-flex items-center gap-2 shadow-sm transition"
                  >
                    <Phone className="w-4 h-4" />
                    {callState === "ended" ? "Call Again (Demo)" : "Call Now (Demo)"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      className={`p-3 rounded-full border transition ${
                        muted
                          ? "bg-amber-100 dark:bg-amber-900/40 border-amber-300 text-amber-800 dark:text-amber-300"
                          : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                      }`}
                      title={muted ? "Unmute" : "Mute"}
                      aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                    >
                      {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowKeypad((k) => !k)}
                      className={`p-3 rounded-full border transition ${
                        showKeypad
                          ? "bg-twiggy-50 dark:bg-twiggy-700/20 border-twiggy-300 text-twiggy-600"
                          : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                      }`}
                      title="Keypad"
                      aria-label="Toggle dial keypad"
                    >
                      <Grid className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpeaker((s) => !s)}
                      className={`p-3 rounded-full border transition ${
                        speaker
                          ? "bg-indigo-100 dark:bg-indigo-900/40 border-indigo-300 text-indigo-800 dark:text-indigo-300"
                          : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                      }`}
                      title={speaker ? "Speaker off" : "Speaker on"}
                      aria-label={speaker ? "Turn speaker off" : "Turn speaker on"}
                    >
                      {speaker ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                    </button>
                    <button
                      type="button"
                      onClick={endCall}
                      className="bg-red-600 hover:bg-red-700 text-white px-5 py-3 rounded-full inline-flex items-center gap-2 text-xs font-semibold transition"
                    >
                      <PhoneOff className="w-4 h-4" /> End Call
                    </button>
                  </>
                )}
              </div>

              <p className="text-[11px] text-zinc-400 max-w-sm">
                This is a simulated dummy call for preview purposes. No cellular or VoIP charges apply.
              </p>
            </div>
          )}

          {/* EMAIL HELPDESK MAILBOX TAB */}
          {tab === "email" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-zinc-200 dark:border-zinc-700 overflow-hidden text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setMailView("compose")}
                    className={`px-3.5 py-1.5 transition ${
                      mailView === "compose"
                        ? "bg-twiggy-500 text-white"
                        : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                    }`}
                  >
                    Compose Mail
                  </button>
                  <button
                    type="button"
                    onClick={() => setMailView("sent")}
                    className={`px-3.5 py-1.5 transition ${
                      mailView === "sent"
                        ? "bg-twiggy-500 text-white"
                        : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                    }`}
                  >
                    Sent ({sentEmails.length})
                  </button>
                </div>
                <span className="text-[11px] text-zinc-400">Helpdesk Mailbox</span>
              </div>

              {mailView === "sent" ? (
                sentEmails.length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-8">No emails sent yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {sentEmails.map((em) => (
                      <div
                        key={em.id}
                        className="border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3.5 bg-zinc-50/50 dark:bg-zinc-800/40 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-zinc-900 dark:text-zinc-100">
                            {em.subject}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400">
                            {em.status} · {em.id}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          To: {em.to_email} {em.order_id ? `· Order: ${em.order_id}` : ""}
                        </p>
                        <p className="text-xs text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap">
                          {em.body}
                        </p>
                        <p className="text-[10px] text-zinc-400">
                          {new Date(em.created_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <form onSubmit={handleSendEmail} className="space-y-3">
                  {sentConfirm && (
                    <div className="flex items-start gap-2 text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 p-3 rounded-xl">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Email sent to <strong>{sentConfirm.to_email}</strong>! Ticket ID:{" "}
                        <code>{sentConfirm.id}</code>
                      </span>
                    </div>
                  )}

                  <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 overflow-hidden bg-white dark:bg-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-700 text-xs">
                    <div className="flex items-center gap-2 px-3.5 py-2">
                      <span className="w-16 font-semibold text-zinc-500 dark:text-zinc-400 shrink-0">To:</span>
                      <span className="px-2 py-0.5 rounded-md bg-twiggy-50 dark:bg-twiggy-700/20 text-twiggy-700 dark:text-twiggy-500 font-mono text-[11px]">
                        {HELPDESK_EMAIL}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 px-3.5 py-2">
                      {isLoggedIn ? (
                        <>
                          <span className="w-16 font-semibold text-zinc-500 dark:text-zinc-400 shrink-0">From:</span>
                          <span className="text-zinc-800 dark:text-zinc-200 font-mono text-[11px] truncate">
                            {profile?.email}
                          </span>
                        </>
                      ) : (
                        <>
                          <label htmlFor="mail-from-input" className="w-16 font-semibold text-zinc-500 dark:text-zinc-400 shrink-0">
                            From:
                          </label>
                          <input
                            id="mail-from-input"
                            type="email"
                            required
                            maxLength={255}
                            value={fromEmail}
                            onChange={(e) => setFromEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="flex-1 bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 font-mono text-[11px] focus:outline-none"
                          />
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 px-3.5 py-2">
                      <label
                        htmlFor={isLoggedIn ? "mail-order-select" : "mail-order-input"}
                        className="w-16 font-semibold text-zinc-500 dark:text-zinc-400 shrink-0"
                      >
                        Order:
                      </label>
                      {isLoggedIn ? (
                        <select
                          id="mail-order-select"
                          value={selectedOrderId}
                          onChange={(e) => setSelectedOrderId(e.target.value)}
                          className="flex-1 bg-transparent text-zinc-900 dark:text-zinc-100 text-xs focus:outline-none"
                        >
                          <option value="" className="dark:bg-zinc-800">None / General inquiry</option>
                          {recentOrders.map((o) => (
                            <option key={o.order_id} value={o.order_id} className="dark:bg-zinc-800">
                              {o.order_id} — {o.restaurant_name} (₹{o.total}, {o.status})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="mail-order-input"
                          type="text"
                          maxLength={64}
                          value={selectedOrderId}
                          onChange={(e) => setSelectedOrderId(e.target.value)}
                          placeholder="Optional (e.g. ord_...)"
                          className="flex-1 bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 text-xs focus:outline-none"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-2 px-3.5 py-2">
                      <label htmlFor="mail-subject-input" className="w-16 font-semibold text-zinc-500 dark:text-zinc-400 shrink-0">
                        Subject:
                      </label>
                      <input
                        id="mail-subject-input"
                        type="text"
                        required
                        maxLength={200}
                        value={mailSubject}
                        onChange={(e) => setMailSubject(e.target.value)}
                        placeholder="Summarize your issue..."
                        className="flex-1 bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 text-xs focus:outline-none"
                      />
                    </div>
                    <textarea
                      rows={6}
                      required
                      maxLength={8000}
                      value={mailBody}
                      onChange={(e) => setMailBody(e.target.value)}
                      placeholder="Write your message to the Twiggy helpdesk team..."
                      className="w-full px-3.5 py-3 text-sm bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 resize-y min-h-[130px] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-zinc-400 mr-1">Templates:</span>
                    {EMAIL_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.label}
                        type="button"
                        onClick={() => {
                          setMailSubject(tpl.subject);
                          setMailBody(tpl.body);
                        }}
                        className="text-[11px] px-2.5 py-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-twiggy-50 dark:hover:bg-twiggy-700/20 hover:text-twiggy-600 transition"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>

                  {mailError && (
                    <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-2 rounded-xl">
                      {mailError}
                    </p>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        sendingMail ||
                        (!isLoggedIn && !fromEmail.trim()) ||
                        !mailSubject.trim() ||
                        !mailBody.trim()
                      }
                      className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold px-5 py-2.5 rounded-xl inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sendingMail ? "Sending..." : "Send Mail"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
