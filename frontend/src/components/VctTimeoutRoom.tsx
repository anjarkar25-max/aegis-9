"use client";

import { useEffect, useState } from "react";
import { exportStageCoachingPdf } from "@/lib/stagePdfExport";
import { playSfx } from "@/lib/sfx";

interface TimeoutBriefResponse {
  team: string;
  opponent: string;
  map_name: string;
  op_carrier: string;
  top_weapon: string;
  op_kills: number;
  opp_rounds: number;
  smoke_u: number;
  smoke_v: number;
  lull_window: string;
  lull_duration: number;
  indexed_utility_corpus: number;
  igl_script: string;
  steps: string[];
  engine: string;
  gemini_live: boolean;
}

interface VctTimeoutRoomProps {
  open: boolean;
  onClose: () => void;
  team: string;
  opponent: string;
  mapName: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://127.0.0.1:8001";

export default function VctTimeoutRoom({
  open,
  onClose,
  team,
  opponent,
  mapName,
}: VctTimeoutRoomProps) {
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [running, setRunning] = useState(true);
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [brief, setBrief] = useState<TimeoutBriefResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    setSecondsLeft(60);
    setRunning(true);
    setLoading(true);
    playSfx("ai");

    let cancelled = false;
    fetch(`${API_BASE}/api/timeout/brief`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        team: team || "Cloud9",
        opponent: opponent && !opponent.toLowerCase().includes("solo") ? opponent : "G2 Esports",
        map_name: mapName && mapName.toLowerCase() !== "all" ? mapName : "Ascent",
      }),
    })
      .then((r) => r.json())
      .then((data: TimeoutBriefResponse) => {
        if (!cancelled) {
          setBrief(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [open, team, opponent, mapName]);

  useEffect(() => {
    if (!open || !running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, running]);

  if (!open) return null;

  const urgent = secondsLeft <= 15;
  const clockStr = `00:${String(secondsLeft).padStart(2, "0")}`;

  function handleSpeakScript() {
    if (!brief || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    if (speaking) {
      setSpeaking(false);
      return;
    }
    const utt = new SpeechSynthesisUtterance(brief.igl_script);
    utt.rate = 1.06;
    utt.pitch = 0.94;
    const voices = window.speechSynthesis.getVoices();
    const maleVoice = voices.find((v) => /david|guy|mark|daniel|google uk english male/i.test(v.name));
    if (maleVoice) utt.voice = maleVoice;
    utt.onend = () => setSpeaking(false);
    utt.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utt);
  }

  function handleDropAntiOpSmoke() {
    if (!brief) return;
    playSfx("radar");
    onClose();
    window.dispatchEvent(
      new CustomEvent("aegis-drop-antiop-smoke", {
        detail: { u: brief.smoke_u, v: brief.smoke_v, carrier: brief.op_carrier, mapName: brief.map_name },
      }),
    );
  }

  function handleLaunch3DCounter() {
    playSfx("ai");
    onClose();
    window.dispatchEvent(new CustomEvent("aegis-launch-3d-counter"));
  }

  function handleExportPdf() {
    if (!brief) return;
    exportStageCoachingPdf({
      team: brief.team,
      opponent: brief.opponent,
      mapName: brief.map_name,
      stratTitle: `60-SECOND VCT TIMEOUT COUNTER // ${brief.map_name.toUpperCase()}`,
      opCarrier: `${brief.op_carrier} (${brief.top_weapon})`,
      opKills: brief.op_kills,
      smokeCoord: `${Math.round(brief.smoke_u * 100)},${Math.round(brief.smoke_v * 100)}`,
      lullWindow: `${brief.lull_window} (+${brief.lull_duration}s)`,
      iglScript: brief.igl_script,
      steps: brief.steps,
      engineLabel: brief.engine,
    });
  }

  return (
    <div aria-label="60-Second VCT Tactical Timeout Room" className="vct-timeout-backdrop" role="dialog">
      <div className={`vct-timeout-modal${urgent ? " is-urgent" : ""}`}>
        <header className="vct-timeout-head">
          <div className="vct-timeout-title">
            <span className="vct-timeout-live-dot" />
            <div>
              <small>VCT TACTICAL TIMEOUT // LIVE STAGE COMMAND</small>
              <strong>
                {(brief?.team || team || "CLOUD9").toUpperCase()} vs{" "}
                {(brief?.opponent || opponent || "G2 ESPORTS").toUpperCase()} &middot;{" "}
                {(brief?.map_name || mapName || "ASCENT").toUpperCase()}
              </strong>
            </div>
          </div>

          <div className="vct-timeout-clock-wrap">
            <span className={`vct-timeout-clock${urgent ? " urgent" : ""}`}>{clockStr}</span>
            <button className="vct-timeout-mini" onClick={() => setRunning((r) => !r)} type="button">
              {running ? "PAUSE" : "RESUME"}
            </button>
            <button className="vct-timeout-mini" onClick={() => setSecondsLeft(60)} type="button">
              RESET
            </button>
            <button aria-label="Close Timeout Room" className="vct-timeout-close" onClick={onClose} type="button">
              &#10005;
            </button>
          </div>
        </header>

        <div className="vct-timeout-progress">
          <div className="vct-timeout-bar" style={{ width: `${(secondsLeft / 60) * 100}%` }} />
        </div>

        {loading || !brief ? (
          <div className="vct-timeout-loading">
            QUERYING STRATOS.SQLITE &amp; SYNTHESIZING 60-SECOND COUNTER-STRAT...
          </div>
        ) : (
          <div className="vct-timeout-body">
            <div className="vct-timeout-intel-row">
              <div className="vct-timeout-card danger">
                <span>#1 ENEMY OPERATOR THREAT</span>
                <strong>
                  {brief.op_carrier.toUpperCase()} &middot; {brief.top_weapon.toUpperCase()}
                </strong>
                <small>
                  {brief.op_kills} verified picks across {brief.opp_rounds} rounds &middot; Anti-Op smoke at{" "}
                  <b>
                    {Math.round(brief.smoke_u * 100)},{Math.round(brief.smoke_v * 100)}
                  </b>
                </small>
              </div>

              <div className="vct-timeout-card emerald">
                <span>PRIME UTILITY PLACEMENT LULL</span>
                <strong>
                  {brief.lull_window} (+{brief.lull_duration}s)
                </strong>
                <small>
                  Indexed corpus: {brief.indexed_utility_corpus.toLocaleString()} GRID utility casts &middot;{" "}
                  <b>{brief.engine}</b>
                </small>
              </div>
            </div>

            <div className="vct-timeout-script-box">
              <div className="vct-timeout-script-head">
                <span>12-SECOND SPOKEN IGL TIMEOUT CALLOUT</span>
                <button className="vct-timeout-speak-btn" onClick={handleSpeakScript} type="button">
                  {speaking ? "\u25a0 STOP VOICE" : "\ud83d\udd0a SPEAK IGL CALL"}
                </button>
              </div>
              <p>&ldquo;{brief.igl_script}&rdquo;</p>
            </div>

            <ol className="vct-timeout-steps">
              {brief.steps.map((st, idx) => (
                <li key={idx}>{st}</li>
              ))}
            </ol>

            <footer className="vct-timeout-actions">
              <button className="vct-cta-primary" onClick={handleLaunch3DCounter} type="button">
                &#9889; LAUNCH 3D COUNTER-STRAT
              </button>
              <button className="vct-cta-smoke" onClick={handleDropAntiOpSmoke} type="button">
                &#129514; DROP ANTI-OP SMOKE IN 3D
              </button>
              <button className="vct-cta-pdf" onClick={handleExportPdf} type="button">
                &#128424; EXPORT STAGE PDF
              </button>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}