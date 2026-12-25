"use client";

/**
 * Voice ordering with what the browser already has: speech recognition to hear
 * you (Chrome, Edge and Safari ship it; Firefox doesn't, so the mic stays hidden
 * there) and speech synthesis to read Genie's reply back. What you say is sent as
 * an ordinary chat message, so the same diet, allergen and "wait for yes" rules apply.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { hasDevanagari } from "@/lib/genie/language";

/** The mic listens in Indian English or Hindi; replies are spoken in their own language. */
export type VoiceLang = "en-IN" | "hi-IN";
export const VOICE_LANG: VoiceLang = "en-IN";
const LANG_KEY = "twiggy.voice-lang";

/** The voice to read a reply with: Hindi for Devanagari, Indian English otherwise. */
export const speechLang = (text: string): VoiceLang => (hasDevanagari(text) ? "hi-IN" : "en-IN");

/** The mic language chosen in this browser, if it can be read. */
function savedLang(): VoiceLang {
  try {
    return localStorage.getItem(LANG_KEY) === "hi-IN" ? "hi-IN" : "en-IN";
  } catch {
    return VOICE_LANG;
  }
}

// The Web Speech API isn't in TypeScript's DOM types yet; this is the part we use.
type RecognitionAlternative = { transcript: string };
type RecognitionResult = ArrayLike<RecognitionAlternative> & { isFinal: boolean };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const synth = () => (typeof window !== "undefined" ? window.speechSynthesis : undefined);

/** What to tell you when listening fails, by the browser's error code; null when you stopped it. */
export function voiceErrorText(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Genie can't use your microphone. Allow it for this site in your browser, then tap the mic again.";
    case "no-speech":
      return "Genie didn't hear anything. Tap the mic and try again.";
    case "audio-capture":
      return "No microphone found. Connect one, or type your order instead.";
    case "network":
      return "Voice needs an internet connection. Try again, or type your order instead.";
    default:
      return "Voice didn't work this time. Tap the mic to try again, or type your order instead.";
  }
}

/**
 * Genie's reply as words to read aloud: markdown marks dropped, links read as their
 * text, "₹544" as "544 rupees" (or "544 रुपये" in Hindi) and "2 × Dosa" as "2 Dosa".
 */
export function speakableText(markdown: string): string {
  const rupees = hasDevanagari(markdown) ? "रुपये" : "rupees";
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|[-*+]|\d+\.)\s+/gm, "")
    .replace(/(\*\*|__|~~|\*|_)(.+?)\1/g, "$2")
    .replace(/₹\s?(\d[\d,]*(?:\.\d+)?)/g, `$1 ${rupees}`)
    .replace(/\s×\s/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const noSubscribe = () => () => {};

/**
 * The mic and the voice: `start` listens once and hands what it heard to `onHeard`
 * when you stop talking (or tap the mic again); `speak` reads a reply aloud.
 */
export function useVoice(onHeard: (text: string) => void) {
  // Known only in the browser; the server renders no mic, the browser adds it.
  const canListen = useSyncExternalStore(
    noSubscribe,
    () => recognitionConstructor() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [heardSoFar, setHeardSoFar] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  // Read in the browser only; the switch isn't rendered on the server, so there's nothing to mismatch.
  const [lang, setLangState] = useState<VoiceLang>(() => (typeof window === "undefined" ? VOICE_LANG : savedLang()));
  const recognition = useRef<Recognition | null>(null);
  const onHeardRef = useRef(onHeard);
  useEffect(() => {
    onHeardRef.current = onHeard;
  });

  const stopSpeaking = useCallback(() => {
    synth()?.cancel();
    setSpeaking(false);
  }, []);

  const start = useCallback(() => {
    const Recognition = recognitionConstructor();
    if (!Recognition || recognition.current) return;
    stopSpeaking(); // Genie stops talking when you start
    const r = new Recognition();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let final = "";
    r.onresult = (event) => {
      let pending = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) final += result[0].transcript;
        else pending += result[0].transcript;
      }
      setHeardSoFar(`${final}${pending}`.trim());
    };
    r.onerror = (event) => setError(voiceErrorText(event.error));
    r.onend = () => {
      recognition.current = null;
      setListening(false);
      setHeardSoFar("");
      if (final.trim()) onHeardRef.current(final.trim());
    };
    recognition.current = r;
    setError(null);
    setHeardSoFar("");
    try {
      r.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setError(voiceErrorText("start-failed"));
    }
  }, [lang, stopSpeaking]);

  /** Switches the mic between English and Hindi, and remembers it in this browser. */
  const toggleLang = useCallback(() => {
    setLangState((current) => {
      const next: VoiceLang = current === "hi-IN" ? "en-IN" : "hi-IN";
      try {
        localStorage.setItem(LANG_KEY, next);
      } catch {
        // Storage can be off (private mode); the choice then lasts until the page closes.
      }
      return next;
    });
  }, []);

  /** Stops listening; what was heard so far is still sent. */
  const stop = useCallback(() => recognition.current?.stop(), []);

  const speak = useCallback((reply: string) => {
    const s = synth();
    const words = speakableText(reply);
    if (!s || !words) return;
    s.cancel();
    const utterance = new SpeechSynthesisUtterance(words);
    const replyLang = speechLang(words);
    utterance.lang = replyLang;
    const voices = s.getVoices();
    const voice =
      voices.find((v) => v.lang.replace("_", "-") === replyLang) ??
      voices.find((v) => v.lang.startsWith(replyLang.slice(0, 2)));
    if (voice) utterance.voice = voice;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    s.speak(utterance);
  }, []);

  // Leaving the page stops both.
  useEffect(
    () => () => {
      recognition.current?.abort();
      synth()?.cancel();
    },
    [],
  );

  return {
    canListen,
    lang,
    toggleLang,
    listening,
    heardSoFar,
    error,
    clearError: () => setError(null),
    start,
    stop,
    speaking,
    speak,
    stopSpeaking,
  };
}
