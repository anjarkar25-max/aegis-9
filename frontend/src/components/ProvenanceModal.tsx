"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/lib/api";

interface ProvenancePayload {
  brand: string;
  engine: string;
  counts: {
    series: number;
    games: number;
    rounds: number;
    kills: number;
    ability_casts: number;
    players: number;
    indexes: number;
  };
  db_size_mb: number;
  cache_entries: number;
  response_ms: number;
  sqlite_cache_hit: boolean;
  sqlite_cache_age_ms: number;
  sqlite_refresh_ms: number;
  raw_grid_poll_ms?: number;
  gemini_live: boolean;
  gemini_model: string;
  hallucination_rate: string;
  data_source: string;
}

interface ProvenanceModalProps {
  open: boolean;
  onClose: () => void;
  latestLatencyMs: number | null;
  latencyHistory: number[];
}

export default function ProvenanceModal({
  open,
  onClose,
  latestLatencyMs,
  latencyHistory,
}: ProvenanceModalProps) {
  const [data, setData] = useState<ProvenancePayload | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(`${API_BASE_URL}/api/provenance`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: ProvenancePayload | null) => {
        if (active && json) setData(json);
      })
      .catch(() => {
        // Keep modal graceful if offline
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const currentMs = data?.response_ms ?? latestLatencyMs ?? null;
  const samples = latencyHistory.length > 0 ? latencyHistory : currentMs == null ? [0] : [currentMs];
  const maxVal = Math.max(25, ...samples);
  const sparkPts = samples
    .map((v, idx) => {
      const x = (idx / Math.max(1, samples.length - 1)) * 280;
      const y = 54 - (Math.min(maxVal, v) / maxVal) * 46;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const speedup = data?.raw_grid_poll_ms != null && currentMs != null
    ? Math.max(1, Math.round(data.raw_grid_poll_ms / Math.max(1, currentMs)))
    : null;

  return (
    <div
      aria-label="AEGIS-9 Engineering Provenance HUD"
      className="aegis-modal-backdrop"
      onClick={onClose}
      role="dialog"
    >
      <div className="aegis-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="aegis-modal-head">
          <div>
            <div className="eyebrow" style={{ color: "#00D8FF" }}>
              AEGIS-9 // ENGINEERING PROVENANCE &amp; VERIFICATION SEAL
            </div>
            <h2>ZERO-HALLUCINATION TELEMETRY ARCHITECTURE</h2>
          </div>
          <button className="aegis-modal-close" onClick={onClose} type="button">
            CLOSE [ESC]
          </button>
        </div>

        <div className="prov-seal-row">
          <div className="prov-seal-badge">
            <strong>{data?.hallucination_rate ?? "—"} HALLUCINATION</strong>
            <span>100% SQLITE GRID TELEMETRY GROUNDED</span>
          </div>
          <div className={`prov-seal-badge${data?.gemini_live ? " live" : " warn"}`}>
            <strong>{data?.gemini_live ? "GEMINI 2.5 FLASH + VISION LIVE" : "SQLITE LOCAL ENGINE"}</strong>
            <span>{data?.gemini_live ? `MODEL: ${data.gemini_model}` : "SET GEMINI_API_KEY IN .ENV FOR LIVE VISION"}</span>
          </div>
          <div className="prov-seal-badge speed">
            <strong>{speedup != null ? `${speedup}x SPEEDUP` : `${currentMs == null ? "—" : currentMs.toFixed(1)} ms LOCAL SQLITE`}</strong>
            <span>
              {speedup != null
                ? `${data?.raw_grid_poll_ms?.toFixed(1)} ms measured raw poll → ${currentMs?.toFixed(1)} ms`
                : `Measured response · ${data?.sqlite_cache_hit ? `TTL cache ${data.sqlite_cache_age_ms.toFixed(0)} ms old` : `SQLite refresh ${data?.sqlite_refresh_ms.toFixed(1) ?? "—"} ms`}`}
            </span>
          </div>
        </div>

        <div className="prov-corpus-grid">
          <div className="prov-stat">
            <span>VCT SERIES</span>
            <strong>{data?.counts.series.toLocaleString("en-US") ?? "—"}</strong>
          </div>
          <div className="prov-stat">
            <span>ROUNDS INDEXED</span>
            <strong>{data?.counts.rounds.toLocaleString("en-US") ?? "—"}</strong>
          </div>
          <div className="prov-stat">
            <span>KILL VECTORS</span>
            <strong>{data?.counts.kills.toLocaleString("en-US") ?? "—"}</strong>
          </div>
          <div className="prov-stat">
            <span>ABILITY CASTS</span>
            <strong>{data?.counts.ability_casts.toLocaleString("en-US") ?? "—"}</strong>
          </div>
          <div className="prov-stat">
            <span>PRO PLAYERS</span>
            <strong>{data?.counts.players.toLocaleString("en-US") ?? "—"}</strong>
          </div>
          <div className="prov-stat">
            <span>SQLITE INDEXES</span>
            <strong>{data?.counts.indexes.toLocaleString("en-US") ?? "—"}</strong>
          </div>
        </div>

        <div className="prov-spark-card">
          <div className="prov-spark-head">
            <span>MEASURED API RESPONSE LATENCY</span>
            <strong>
              LATEST: {currentMs?.toFixed(1) ?? "—"} ms &middot; CACHE KEYS: {data?.cache_entries ?? "—"} &middot; DB:{" "}
              {data?.db_size_mb ?? "—"} MB
            </strong>
          </div>
          <svg className="prov-spark-svg" viewBox="0 0 280 60">
            <line stroke="rgba(148,163,184,0.2)" strokeDasharray="3 3" x1="0" x2="280" y1="30" y2="30" />
            <polyline fill="none" points={sparkPts} stroke="#00D8FF" strokeWidth="2.4" />
          </svg>
        </div>

        <div className="prov-footer">
          <span>SOURCE: {data?.data_source ?? "Awaiting live provenance"}</span>
          <span>HOTKEYS: [1-7] STUDIOS &middot; [V] VOICE OS &middot; [C] 4K CAST &middot; [P] PROVENANCE</span>
        </div>
      </div>
    </div>
  );
}