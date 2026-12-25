"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { playSfx } from "@/lib/sfx";

interface BrowserSpeechRecognitionEvent {
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

interface AegisVoiceOrbProps {
  onExecuteCommand: (spokenText: string) => string;
}

const QUICK_COMMANDS = [
  "Build Lotus anti-Op strat in 3D",
  "Open Pearl in 3D",
  "Switch to Players",
  "Switch to Playbook",
  "Open Veto Lab",
  "Open Clips",
  "Toggle 4K Cast",
  "Open Provenance",
];

function speakTacticalMale(message: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(message);
    utter.rate = 1.04;
    utter.pitch = 0.88;
    const voices = window.speechSynthesis.getVoices();
    const pref =
      voices.find((v) => /en/i.test(v.lang) && /(david|mark|george|daniel|guy|ryan|male)/i.test(v.name)) ||
      voices.find((v) => /en/i.test(v.lang));
    if (pref) utter.voice = pref;
    window.speechSynthesis.speak(utter);
  } catch {
    // Silent fallback if browser blocks autoplay speech
  }
}

export default function AegisVoiceOrb({ onExecuteCommand }: AegisVoiceOrbProps) {
  const [status, setStatus] = useState<"idle" | "listening" | "speaking">("idle");
  const [toast, setToast] = useState<string>("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [typedCmd, setTypedCmd] = useState("");
  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string, ms = 4200) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), ms);
  }, []);

  const runCommand = useCallback(
    (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      const reply = onExecuteCommand(cleaned);
      setStatus("speaking");
      showToast(`AEGIS-9 // ${reply}`);
      playSfx("ai");
      speakTacticalMale(reply);
      window.setTimeout(() => setStatus("idle"), 2400);
    },
    [onExecuteCommand, showToast],
  );

  const handleOrbClick = useCallback(() => {
    if (status === "listening") {
      recRef.current?.stop();
      setStatus("idle");
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!Ctor) {
      setPaletteOpen((v) => !v);
      playSfx("radar");
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || "";
        setStatus("idle");
        if (transcript) runCommand(transcript);
      };
      rec.onerror = () => {
        setStatus("idle");
        setPaletteOpen(true);
        showToast("MIC UNAVAILABLE // USE QUICK VOICE CONSOLE");
      };
      rec.onend = () => {
        setStatus((cur) => (cur === "listening" ? "idle" : cur));
      };
      recRef.current = rec;
      setStatus("listening");
      playSfx("sonar");
      showToast("LISTENING // SAY 'OPEN PEARL IN 3D' OR 'SWITCH TO PLAYERS'...", 6000);
      rec.start();
    } catch {
      setStatus("idle");
      setPaletteOpen(true);
    }
  }, [status, runCommand, showToast]);

  // Auto-close Quick Voice Console on outside click or Escape
  useEffect(() => {
    if (!paletteOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPaletteOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPaletteOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onEsc);
    };
  }, [paletteOpen]);

  // Hotkey: V triggers Voice Orb
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key.toLowerCase() === "v" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleOrbClick();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleOrbClick]);

  return (
    <div className="aegis-voice-wrap" ref={wrapRef}>
      <button
        aria-label="AEGIS-9 Voice Command Orb"
        className={`aegis-voice-orb state-${status}`}
        onClick={handleOrbClick}
        onContextMenu={(e) => {
          e.preventDefault();
          setPaletteOpen((v) => !v);
        }}
        title="Click or press [V] to speak to AEGIS-9 (Right-click for Quick Voice Console)"
        type="button"
      >
        <span className="orb-core" />
        <span className="orb-label">
          {status === "listening" ? "LISTENING..." : status === "speaking" ? "AEGIS-9" : "VOICE OS"}
        </span>
      </button>

      <button
        aria-label="Toggle AEGIS-9 Quick Command Console"
        className="aegis-cmd-trigger"
        onClick={() => {
          playSfx("tick");
          setPaletteOpen((v) => !v);
        }}
        title="Open AEGIS-9 Quick Voice & Command Console"
        type="button"
      >
        &#8984;
      </button>

      {toast && (
        <div className="aegis-voice-toast" role="status">
          <span className="toast-dot" />
          <span>{toast}</span>
        </div>
      )}

      {paletteOpen && (
        <div className="aegis-voice-popover">
          <div className="aegis-pop-head">
            <span>AEGIS-9 // VOICE &amp; TACTICAL COMMANDS</span>
            <button onClick={() => setPaletteOpen(false)} type="button">
              &#10005;
            </button>
          </div>
          <form
            className="aegis-pop-form"
            onSubmit={(e) => {
              e.preventDefault();
              runCommand(typedCmd);
              setTypedCmd("");
              setPaletteOpen(false);
            }}
          >
            <input
              autoFocus
              onChange={(e) => setTypedCmd(e.target.value)}
              placeholder="e.g. Open Lotus in 3D, Switch to Players..."
              value={typedCmd}
            />
            <button type="submit">RUN</button>
          </form>
          <div className="aegis-pop-chips">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                onClick={() => {
                  runCommand(cmd);
                  setPaletteOpen(false);
                }}
                type="button"
              >
                &#9656; {cmd}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}