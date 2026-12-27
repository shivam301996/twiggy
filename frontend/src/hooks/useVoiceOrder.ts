"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function collapseDuplicatePhrase(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const words = cleaned.split(" ");
  // Chromium Web Speech API occasionally duplicates the full phrase (e.g. "veg biryani veg biryani")
  if (words.length >= 2 && words.length % 2 === 0) {
    const half = words.length / 2;
    const first = words.slice(0, half).join(" ").toLowerCase();
    const second = words.slice(half).join(" ").toLowerCase();
    if (first === second) {
      return words.slice(0, half).join(" ");
    }
  }
  // Collapse immediate repeated multi-word chunks (2..4 words) emitted across segments
  const deduped: string[] = [];
  for (let i = 0; i < words.length; i++) {
    deduped.push(words[i]);
    for (let k = Math.min(4, Math.floor(deduped.length / 2)); k >= 1; k--) {
      const prevChunk = deduped.slice(deduped.length - 2 * k, deduped.length - k).join(" ").toLowerCase();
      const currChunk = deduped.slice(deduped.length - k).join(" ").toLowerCase();
      if (prevChunk === currChunk && (k >= 2 || words.length === 2)) {
        deduped.splice(deduped.length - k, k);
        break;
      }
    }
  }
  return deduped.join(" ");
}

export function useVoiceOrder(onTranscript: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const deliveredRef = useRef(false);
  const lastSpokenRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const [isSupported, setIsSupported] = useState(false);

  useEffect(() => {
    setIsSupported(
      Boolean(
        (window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition
      )
    );
  }, []);

  const stopListening = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        if (rec.abort) rec.abort();
        else rec.stop();
      } catch {
        // Ignore already-stopped recognition errors
      }
    }
    setListening(false);
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [stopListening]);

  const toggleListening = useCallback(() => {
    if (typeof window === "undefined") return;
    if (listening || recRef.current) {
      stopListening();
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    // Cancel any active TTS so the mic never picks up Genie's own speaker output
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    deliveredRef.current = false;

    rec.onresult = (ev) => {
      if (deliveredRef.current) return;
      const startIdx = typeof ev.resultIndex === "number" ? ev.resultIndex : 0;
      const finalParts: string[] = [];
      for (let i = startIdx; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (!res || res.isFinal === false) continue;
        const alt = res[0]?.transcript?.trim();
        if (alt) finalParts.push(alt);
      }
      if (!finalParts.length) return;
      const transcript = collapseDuplicatePhrase(finalParts.join(" "));
      if (!transcript) return;
      deliveredRef.current = true;
      stopListening();
      onTranscriptRef.current(transcript);
    };
    rec.onerror = () => {
      stopListening();
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
    };

    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      stopListening();
    }
  }, [listening, stopListening]);

  const speak = useCallback(
    (text: string) => {
      if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const cleaned = text.replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim().slice(0, 350);
      if (!cleaned) return;
      const now = Date.now();
      if (lastSpokenRef.current.text === cleaned && now - lastSpokenRef.current.at < 2000) {
        return;
      }
      // Ensure mic stops before TTS plays to avoid echo feedback loops
      if (recRef.current) stopListening();
      try {
        lastSpokenRef.current = { text: cleaned, at: now };
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(cleaned);
        utter.lang = "en-IN";
        utter.rate = 1.05;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS playback failures
      }
    },
    [ttsEnabled, stopListening]
  );

  return { isSupported, listening, toggleListening, stopListening, ttsEnabled, setTtsEnabled, speak };
}
