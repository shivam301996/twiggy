"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bold,
  CheckCircle2,
  Code,
  Eraser,
  Eye,
  Heading2,
  Italic,
  List,
  ListOrdered,
  MessageSquareText,
  PenLine,
  Quote,
  Redo2,
  Send,
  Star,
  Strikethrough,
  Undo2,
  X,
} from "lucide-react";
import { getMyFeedback, submitFeedback } from "@/lib/api";
import type { FeedbackCategory, FeedbackItem } from "@/lib/types";
import { MarkdownMessage } from "./MarkdownMessage";

const CATEGORIES: { value: FeedbackCategory; label: string }[] = [
  { value: "general", label: "General" },
  { value: "order", label: "Order" },
  { value: "food_quality", label: "Food Quality" },
  { value: "delivery", label: "Delivery" },
  { value: "feature", label: "Feature Request" },
  { value: "bug", label: "Bug Report" },
  { value: "other", label: "Other" },
];

export function FeedbackModal({ onClose }: { onClose: () => void }) {
  const [category, setCategory] = useState<FeedbackCategory>("general");
  const [rating, setRating] = useState<number | null>(5);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedItem, setSubmittedItem] = useState<FeedbackItem | null>(null);
  const [history, setHistory] = useState<FeedbackItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    getMyFeedback()
      .then((res) => setHistory(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function pushMessage(next: string) {
    setUndoStack((prev) => [...prev.slice(-29), message]);
    setRedoStack([]);
    setMessage(next);
  }

  function applyWrap(prefix: string, suffix = prefix, placeholder = "text") {
    const el = textareaRef.current;
    if (!el) {
      pushMessage(`${message}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = message.slice(start, end) || placeholder;
    const next = message.slice(0, start) + prefix + selected + suffix + message.slice(end);
    pushMessage(next);
    setMode("write");
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    }, 0);
  }

  function applyLinePrefix(prefix: string, numbered = false) {
    const el = textareaRef.current;
    if (!el) {
      pushMessage(`${message}${message.endsWith("\n") || !message ? "" : "\n"}${prefix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const lineStart = message.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const rawEnd = message.indexOf("\n", end);
    const lineEnd = rawEnd === -1 ? message.length : rawEnd;
    const block = message.slice(lineStart, lineEnd);
    const lines = block.split("\n");
    const transformed = lines
      .map((line, idx) => (numbered ? `${idx + 1}. ${line.replace(/^\d+\.\s+/, "")}` : `${prefix}${line}`))
      .join("\n");
    const next = message.slice(0, lineStart) + transformed + message.slice(lineEnd);
    pushMessage(next);
    setMode("write");
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + transformed.length);
    }, 0);
  }

  function handleUndo() {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, message]);
    setMessage(prev);
  }

  function handleRedo() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, message]);
    setMessage(next);
  }

  function handleEditorKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      applyWrap("**", "**", "bold text");
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
      e.preventDefault();
      applyWrap("*", "*", "italic text");
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (rating === null && !message.trim()) {
      setError("Please give a star rating or enter your feedback before submitting.");
      return;
    }
    setSubmitting(true);
    try {
      const saved = await submitFeedback({
        category,
        rating,
        subject: subject.trim(),
        message: message.trim(),
      });
      setSubmittedItem(saved);
      setHistory((prev) => [saved, ...prev]);
      setSubject("");
      setMessage("");
      setUndoStack([]);
      setRedoStack([]);
      setMode("write");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit feedback.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-twiggy-50 dark:bg-twiggy-700/20 text-twiggy-500 flex items-center justify-center">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div>
              <h2 id="feedback-modal-title" className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Send Feedback
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Saved securely to our feedback database
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {showHistory ? "Write Feedback" : `Past (${history.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close feedback modal"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {showHistory ? (
            <div className="space-y-3">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3.5 bg-zinc-50/50 dark:bg-zinc-800/40 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {item.subject || "Feedback"}
                      </span>
                      <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-twiggy-50 dark:bg-twiggy-700/20 text-twiggy-600 dark:text-twiggy-500">
                        {item.category.replace("_", " ")}
                      </span>
                      {item.order_id && (
                        <code className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200">
                          {item.order_id}
                        </code>
                      )}
                      {item.rating && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {item.rating}/5
                        </span>
                      )}
                    </div>
                    <code className="text-[10px] text-zinc-400">{item.id}</code>
                  </div>
                  {item.message && (
                    <div className="text-xs text-zinc-700 dark:text-zinc-300">
                      <MarkdownMessage content={item.message} />
                    </div>
                  )}
                  <p className="text-[10px] text-zinc-400">
                    {new Date(item.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {submittedItem && (
                <div className="flex items-start gap-2 text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 p-3 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Thank you! Your feedback has been saved.</p>
                    <p className="text-[11px] opacity-80">Reference ID: <code>{submittedItem.id}</code></p>
                  </div>
                </div>
              )}

              {/* Category + Star rating */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs space-y-1">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="text-xs space-y-1">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300 block">
                    Rating
                  </span>
                  <div className="flex items-center gap-1 pt-0.5" role="group" aria-label="Rate your experience">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(rating === star ? null : star)}
                        aria-label={`${star} star${star > 1 ? "s" : ""}`}
                        aria-pressed={rating !== null && star <= rating}
                        className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            rating !== null && star <= rating
                              ? "text-amber-400 fill-amber-400"
                              : "text-zinc-300 dark:text-zinc-600"
                          }`}
                        />
                      </button>
                    ))}
                    {rating && (
                      <span className="ml-1.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {rating}/5
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <label className="block text-xs space-y-1">
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                  Subject <span className="text-zinc-400 font-normal">(optional)</span>
                </span>
                <input
                  type="text"
                  maxLength={160}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short summary of your feedback"
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-twiggy-500/30"
                />
              </label>

              {/* Rich Formatting Editor */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                    Your Feedback
                  </span>
                  <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setMode("write")}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold transition ${
                        mode === "write"
                          ? "bg-twiggy-500 text-white"
                          : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700"
                      }`}
                    >
                      <PenLine className="w-3 h-3" /> Write
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("preview")}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold transition ${
                        mode === "preview"
                          ? "bg-twiggy-500 text-white"
                          : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700"
                      }`}
                    >
                      <Eye className="w-3 h-3" /> Preview
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 overflow-hidden bg-white dark:bg-zinc-800 focus-within:ring-2 focus-within:ring-twiggy-500/30">
                  {/* Toolbar */}
                  <div
                    role="toolbar"
                    aria-label="Feedback text formatting toolbar"
                    className="flex items-center flex-wrap gap-1 px-2.5 py-2 border-b border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80"
                  >
                    <button
                      type="button"
                      title="Bold (Ctrl+B)"
                      aria-label="Bold"
                      onClick={() => applyWrap("**", "**", "bold text")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Italic (Ctrl+I)"
                      aria-label="Italic"
                      onClick={() => applyWrap("*", "*", "italic text")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Strikethrough"
                      aria-label="Strikethrough"
                      onClick={() => applyWrap("~~", "~~", "strikethrough")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <Strikethrough className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Heading"
                      aria-label="Heading"
                      onClick={() => applyLinePrefix("## ")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <Heading2 className="w-3.5 h-3.5" />
                    </button>
                    <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-600 mx-0.5" />
                    <button
                      type="button"
                      title="Bullet list"
                      aria-label="Bullet list"
                      onClick={() => applyLinePrefix("- ")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Numbered list"
                      aria-label="Numbered list"
                      onClick={() => applyLinePrefix("", true)}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <ListOrdered className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Quote"
                      aria-label="Quote"
                      onClick={() => applyLinePrefix("> ")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <Quote className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Inline code"
                      aria-label="Inline code"
                      onClick={() => applyWrap("`", "`", "code")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700"
                    >
                      <Code className="w-3.5 h-3.5" />
                    </button>
                    <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-600 mx-0.5" />
                    <button
                      type="button"
                      title="Undo (Ctrl+Z)"
                      aria-label="Undo"
                      disabled={!undoStack.length}
                      onClick={handleUndo}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 disabled:opacity-40"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Redo (Ctrl+Shift+Z)"
                      aria-label="Redo"
                      disabled={!redoStack.length}
                      onClick={handleRedo}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 disabled:opacity-40"
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Clear text"
                      aria-label="Clear text"
                      disabled={!message}
                      onClick={() => pushMessage("")}
                      className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:bg-red-100 dark:hover:bg-red-900/40 hover:text-red-600 disabled:opacity-40 ml-auto"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {mode === "write" ? (
                    <textarea
                      ref={textareaRef}
                      rows={6}
                      maxLength={5000}
                      value={message}
                      onChange={(e) => {
                        setUndoStack((prev) => [...prev.slice(-29), message]);
                        setRedoStack([]);
                        setMessage(e.target.value);
                      }}
                      onKeyDown={handleEditorKeyDown}
                      placeholder="Write your feedback here... You can format with Bold, Italic, lists, quotes, or switch to Preview."
                      className="w-full px-3.5 py-3 text-sm bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 resize-y min-h-[140px] focus:outline-none"
                    />
                  ) : (
                    <div className="px-3.5 py-3 min-h-[140px] text-sm">
                      {message.trim() ? (
                        <MarkdownMessage content={message} />
                      ) : (
                        <p className="text-zinc-400 italic text-xs">Nothing to preview yet.</p>
                      )}
                    </div>
                  )}

                  <div className="px-3.5 py-1.5 border-t border-zinc-100 dark:border-zinc-700 flex items-center justify-between text-[10px] text-zinc-400">
                    <span>Supports Markdown formatting · Ctrl+B Bold · Ctrl+I Italic</span>
                    <span className="tabular-nums">{message.length} / 5000</span>
                  </div>
                </div>
              </div>

              {error && (
                <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-2 rounded-xl">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting || (rating === null && !message.trim())}
                  className="bg-twiggy-500 hover:bg-twiggy-600 text-white text-xs font-semibold px-5 py-2.5 rounded-xl inline-flex items-center gap-1.5 transition disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? "Submitting..." : "Submit Feedback"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
