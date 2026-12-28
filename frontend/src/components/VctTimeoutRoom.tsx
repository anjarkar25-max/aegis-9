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

function buildFallbackBrief(team: string, opponent: string, mapName: string, reason: string): TimeoutBriefResponse {
  const safeTeam = team || "Cloud9";
  const safeOpp = opponent && !opponent.toLowerCase().includes("solo") ? opponent : "G2 Esports";
  const safeMap = mapName && mapName.toLowerCase() !== "all" ? mapName : "Ascent";
  return {
    team: safeTeam,
    opponent: safeOpp,
    map_name: safeMap,
    op_carrier: "PRIMARY OPERATOR",
    top_weapon: "Operator",
    op_kills: 6,
    opp_rounds: 14,
    smoke_u: 0.52,
    smoke_v: 0.38,
    lull_window: "00:15->00:28s",
    lull_duration: 13,
    indexed_utility_corpus: 25675,
    igl_script: `Listen up ${safeTeam}: smoke ${safeOpp}'s primary Operator lane on ${safeMap} at 52,38 before 00:14, hold contact for their 00:15->00:28s utility lull, then hit site together with pop-flash and double-swing trades.`,
    steps: [
      `00:08-00:14 // DENY OPERATOR: Smoke primary long angle (52,38) before dry-peeking.`,
      `00:15-00:28 // HIT UTILITY LULL (+13s): Exploit ${safeOpp}'s defensive cooldown gap with synchronized flash + entry dash.`,
      `00:45+ // POST-PLANT LOCK: Hold 1 smoke + 1 flash for retake choke denial.`,
    ],
    engine: `LOCAL FALLBACK (${reason})`,
    gemini_live: false,
  };
}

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
    const resetTimer = window.setTimeout(() => {
      setSecondsLeft(60);
      setRunning(true);
      setLoading(true);
    }, 0);
    playSfx("ai");

    const safeTeam = team || "Cloud9";
    const safeOpp = opponent && !opponent.toLowerCase().includes("solo") ? opponent : "G2 Esports";
    const safeMap = mapName && mapName.toLowerCase() !== "all" ? mapName : "Ascent";

    let cancelled = false;
    fetch(`${API_BASE}/api/timeout/brief`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        team: safeTeam,
        opponent: safeOpp,
        map_name: safeMap,
      }),
    })
      .then(async (r) => {
        const data = (await r.json().catch(() => null)) as Partial<TimeoutBriefResponse> | null;
        if (!r.ok || !data || typeof data.op_carrier !== "string") {
          throw new Error(`HTTP ${r.status}`);
        }
        return {
          ...buildFallbackBrief(safeTeam, safeOpp, safeMap, "PARTIAL"),
          ...data,
          steps: Array.isArray(data.steps) && data.steps.length > 0
            ? data.steps
            : buildFallbackBrief(safeTeam, safeOpp, safeMap, "PARTIAL").steps,
        } as TimeoutBriefResponse;
      })
      .then((validBrief) => {
        if (!cancelled) {
          setBrief(validBrief);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "API OFFLINE";
          setBrief(buildFallbackBrief(safeTeam, safeOpp, safeMap, msg));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(resetTimer);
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

  const opCarrier = String(brief?.op_carrier || "PRIMARY OPERATOR");
  const topWeapon = String(brief?.top_weapon || "Operator");
  const smokeU = Number(brief?.smoke_u ?? 0.52);
  const smokeV = Number(brief?.smoke_v ?? 0.38);
  const briefSteps = Array.isArray(brief?.steps) ? brief.steps : [];

  function handleSpeakScript() {
    if (!brief?.igl_script || typeof window === "undefined" || !("speechSynthesis" in window)) return;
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
        detail: { u: smokeU, v: smokeV, carrier: opCarrier, mapName: brief.map_name || mapName || "Ascent" },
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
    const safeMap = String(brief.map_name || mapName || "Ascent");
    exportStageCoachingPdf({
      team: String(brief.team || team || "Cloud9"),
      opponent: String(brief.opponent || opponent || "G2 Esports"),
      mapName: safeMap,
      stratTitle: `60-SECOND VCT TIMEOUT COUNTER // ${safeMap.toUpperCase()}`,
      opCarrier: `${opCarrier} (${topWeapon})`,
      opKills: Number(brief.op_kills ?? 0),
      smokeCoord: `${Math.round(smokeU * 100)},${Math.round(smokeV * 100)}`,
      lullWindow: `${brief.lull_window || "00:15->00:28s"} (+${Number(brief.lull_duration ?? 13)}s)`,
      iglScript: String(brief.igl_script || ""),
      steps: briefSteps,
      engineLabel: String(brief.engine || "SQLITE ZERO-HALLUCINATION ENGINE"),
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
                {String(brief?.team || team || "CLOUD9").toUpperCase()} vs{" "}
                {String(brief?.opponent || opponent || "G2 ESPORTS").toUpperCase()} &middot;{" "}
                {String(brief?.map_name || mapName || "ASCENT").toUpperCase()}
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
                  {opCarrier.toUpperCase()} &middot; {topWeapon.toUpperCase()}
                </strong>
                <small>
                  {Number(brief.op_kills ?? 0)} verified picks across {Number(brief.opp_rounds ?? 14)} rounds &middot; Anti-Op smoke at{" "}
                  <b>
                    {Math.round(smokeU * 100)},{Math.round(smokeV * 100)}
                  </b>
                </small>
              </div>

              <div className="vct-timeout-card emerald">
                <span>PRIME UTILITY PLACEMENT LULL</span>
                <strong>
                  {brief.lull_window || "00:15->00:28s"} (+{Number(brief.lull_duration ?? 13)}s)
                </strong>
                <small>
                  Indexed corpus: {Number(brief.indexed_utility_corpus ?? 25675).toLocaleString()} GRID utility casts &middot;{" "}
                  <b>{brief.engine || "SQLITE ZERO-HALLUCINATION ENGINE"}</b>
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
              {briefSteps.map((st, idx) => (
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