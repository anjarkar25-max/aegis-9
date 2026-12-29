"use client";

import { useEffect, useState } from "react";
import { exportStageCoachingPdf } from "@/lib/stagePdfExport";
import { playSfx } from "@/lib/sfx";
import { API_BASE_URL } from "@/lib/api";

interface TimeoutBriefResponse {
  team: string;
  opponent: string;
  map_name: string;
  op_carrier: string | null;
  top_weapon: string | null;
  op_kills: number;
  is_op_threat: boolean;
  opp_rounds: number;
  smoke_u: number | null;
  smoke_v: number | null;
  smoke_coordinate_source: string | null;
  lull_window: string | null;
  lull_duration: number | null;
  indexed_utility_corpus: number;
  timed_utility_casts: number;
  gap_exceeded_utility_casts: number;
  evidence_rounds: Array<{ series_id: string; game_id: string; map_name: string; round_number: number }>;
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
  const [briefError, setBriefError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (!open) return;
    const resetTimer = window.setTimeout(() => {
      setSecondsLeft(60);
      setRunning(true);
      setLoading(true);
      setBrief(null);
      setBriefError(false);
    }, 0);
    playSfx("ai");

    let cancelled = false;
    const controller = new AbortController();
    fetch(`${API_BASE_URL}/api/timeout/brief`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        team,
        opponent,
        map_name: mapName,
      }),
    })
      .then(async (r) => {
        const data = (await r.json().catch(() => null)) as Partial<TimeoutBriefResponse> | null;
        if (!r.ok || !data || typeof data.igl_script !== "string" || !Array.isArray(data.steps)) {
          throw new Error("Timeout brief request failed");
        }
        return {
          ...data,
        } as TimeoutBriefResponse;
      })
      .then((validBrief) => {
        if (!cancelled) {
          setBrief(validBrief);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled && !(err instanceof DOMException && err.name === "AbortError")) {
          setBriefError(true);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(resetTimer);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [open, team, opponent, mapName, retryNonce]);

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

  const opCarrier = brief?.op_carrier || "No matched player";
  const topWeapon = brief?.top_weapon || "No weapon data";
  const smokeU = brief?.smoke_u ?? null;
  const smokeV = brief?.smoke_v ?? null;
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
    if (!brief || smokeU == null || smokeV == null) return;
    playSfx("radar");
    onClose();
    window.dispatchEvent(
      new CustomEvent("aegis-drop-antiop-smoke", {
        detail: { u: smokeU, v: smokeV, carrier: opCarrier, mapName: brief.map_name || mapName || "" },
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
    const safeMap = String(brief.map_name || mapName || "MAP UNSET");
    exportStageCoachingPdf({
      team: String(brief.team || team || "TEAM UNSET"),
      opponent: String(brief.opponent || opponent || "OPPONENT UNSET"),
      mapName: safeMap,
      stratTitle: `60-SECOND VCT TIMEOUT COUNTER // ${safeMap.toUpperCase()}`,
      opCarrier: `${opCarrier} (${topWeapon})`,
      opKills: Number(brief.op_kills ?? 0),
      smokeCoord: smokeU != null && smokeV != null ? `${Math.round(smokeU * 100)},${Math.round(smokeV * 100)}` : "No calibrated position",
      lullWindow: brief.lull_window ? `${brief.lull_window}${brief.lull_duration != null ? ` (${brief.lull_duration}s)` : ""}` : "No eligible timed cast gap",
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
                {String(brief?.team || team || "TEAM UNSET").toUpperCase()} vs{" "}
                {String(brief?.opponent || opponent || "OPPONENT UNSET").toUpperCase()} &middot;{" "}
                {String(brief?.map_name || mapName || "MAP UNSET").toUpperCase()}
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

        {loading || (!brief && !briefError) ? (
          <div className="vct-timeout-loading">
            QUERYING STRATOS.SQLITE &amp; SYNTHESIZING 60-SECOND COUNTER-STRAT...
          </div>
        ) : briefError || !brief ? (
          <div className="vct-timeout-loading" role="alert">
            TIMEOUT BRIEF UNAVAILABLE // VERIFY THE API CONNECTION AND RETRY.
            <button className="vct-timeout-mini" onClick={() => setRetryNonce((value) => value + 1)} type="button">
              RETRY
            </button>
          </div>
        ) : (
          <div className="vct-timeout-body">
            <div className="vct-timeout-intel-row">
              <div className="vct-timeout-card danger">
                <span>
                  {brief.op_carrier
                    ? brief.is_op_threat ? "#1 ENEMY SNIPER THREAT" : "TOP RECORDED WEAPON THREAT"
                    : "OPPONENT THREAT · NO MATCHED DATA"}
                </span>
                <strong>
                  {opCarrier.toUpperCase()} &middot; {topWeapon.toUpperCase()}
                </strong>
                <small>
                  {brief.op_kills} recorded {brief.is_op_threat ? "sniper" : "weapon"} kills across {brief.opp_rounds} indexed rounds &middot;{" "}
                  {smokeU != null && smokeV != null
                    ? <>Observed kill origin: <b>{Math.round(smokeU * 100)},{Math.round(smokeV * 100)}</b></>
                    : "No calibrated kill-origin coordinate"}
                </small>
              </div>

              <div className="vct-timeout-card emerald">
                <span>{brief.lull_window ? "OBSERVED INTER-CAST GAP" : "UTILITY TIMING SAMPLE"}</span>
                <strong>
                  {brief.lull_window || "NO ELIGIBLE TIMED GAP"}
                  {brief.lull_duration != null ? ` (${brief.lull_duration}s)` : ""}
                </strong>
                <small>
                  {brief.indexed_utility_corpus.toLocaleString()} scoped casts ({brief.timed_utility_casts} timed, {brief.gap_exceeded_utility_casts} gap-exceeded) &middot;{" "}
                  <b>{brief.engine || "SQLITE ZERO-HALLUCINATION ENGINE"}</b>
                </small>
              </div>
            </div>

            <div className="vct-timeout-script-box">
              <div className="vct-timeout-script-head">
                <span>12-SECOND SPOKEN IGL TIMEOUT CALLOUT</span>
                <button className="vct-timeout-speak-btn" onClick={handleSpeakScript} type="button">
                  {speaking ? "\u25a0 STOP VOICE" : "\ud83d\udd0a SPEAK IGL CALL"}
                  {speaking && (
                    <span aria-label="IGL call speaking" className="vct-timeout-waveform" role="img">
                      <i /><i /><i /><i /><i />
                    </span>
                  )}
                </button>
              </div>
              <p>&ldquo;{brief.igl_script}&rdquo;</p>
              <small className="vct-timeout-provenance">
                VERIFIED AGAINST {brief.opp_rounds.toLocaleString()} INDEXED SQLITE ROUNDS
              </small>
            </div>

            <ol className="vct-timeout-steps">
              {briefSteps.map((st, idx) => (
                <li key={`${st}-${idx}`}>{st}</li>
              ))}
            </ol>

            <footer className="vct-timeout-actions">
              <button className="vct-cta-primary" onClick={handleLaunch3DCounter} type="button">
                &#9889; LAUNCH 3D COUNTER-STRAT
              </button>
              <button className="vct-cta-smoke" disabled={smokeU == null || smokeV == null} onClick={handleDropAntiOpSmoke} type="button">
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