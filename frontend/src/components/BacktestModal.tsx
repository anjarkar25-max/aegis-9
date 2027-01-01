"use client";

import { useEffect, useRef, useState } from "react";
import {
  fetchBacktest,
  type BacktestMetric,
  type BacktestOption,
  type BacktestResponse,
} from "@/lib/api";

const HALF_LIVES = [14, 30, 45, 90] as const;
const PREFERRED_MAPS = ["haven", "lotus", "ascent"];

function optionKey(option: Pick<BacktestOption, "team" | "map_name">): string {
  return `${option.team.toLocaleLowerCase()}::${option.map_name.toLocaleLowerCase()}`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "DATE UNAVAILABLE";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "DATE UNAVAILABLE"
    : parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function percent(value: number | null): string {
  return value == null ? "—" : `${value.toFixed(2)}%`;
}

function MetricComparison({ label, metric }: { label: string; metric: BacktestMetric }) {
  const recency = metric.recency_model.accuracy_pct;
  const naive = metric.naive_baseline.accuracy_pct;
  const lift = metric.recency_model.lift_pct;

  return (
    <article className="backtest-metric-card">
      <div className="backtest-metric-head">
        <strong>{label}</strong>
        <span className={`backtest-lift${lift != null && lift < 0 ? " negative" : ""}`}>
          {lift == null ? "LIFT N/A" : `${lift > 0 ? "+" : ""}${lift.toFixed(2)}% LIFT`}
        </span>
      </div>
      <div className="backtest-model-lines">
        <div>
          <span>AEGIS-9 RECENCY</span>
          <strong>{percent(recency)}</strong>
          <i><b style={{ width: `${Math.max(0, Math.min(100, recency ?? 0))}%` }} /></i>
        </div>
        <div>
          <span>NAIVE ALL-TIME</span>
          <strong>{percent(naive)}</strong>
          <i><b className="naive" style={{ width: `${Math.max(0, Math.min(100, naive ?? 0))}%` }} /></i>
        </div>
      </div>
      <small>
        RECENCY {metric.recency_model.hits}/{metric.recency_model.total} · NAIVE {metric.naive_baseline.hits}/{metric.naive_baseline.total}
        {metric.recency_model.small_sample_warning ? " · SMALL SAMPLE" : ""}
      </small>
    </article>
  );
}

export default function BacktestModal(props: {
  open: boolean;
  onClose: () => void;
  team: string;
  mapName: string;
}) {
  if (!props.open) return null;
  return <BacktestModalContent key={`${props.team}:${props.mapName}`} onClose={props.onClose} team={props.team} mapName={props.mapName} />;
}

function BacktestModalContent({
  onClose,
  team,
  mapName,
}: {
  onClose: () => void;
  team: string;
  mapName: string;
}) {
  const [selection, setSelection] = useState({ team, mapName });
  const [halfLifeDays, setHalfLifeDays] = useState<number>(45);
  const [resultRecord, setResultRecord] = useState<{ requestKey: string; value: BacktestResponse } | null>(null);
  const [options, setOptions] = useState<BacktestOption[]>([]);
  const [requestResult, setRequestResult] = useState<{ requestKey: string; error: string | null } | null>(null);
  const fallbackAttempted = useRef(false);

  const requestKey = `${optionKey({ team: selection.team, map_name: selection.mapName })}::${halfLifeDays}`;
  const result = resultRecord?.requestKey === requestKey ? resultRecord.value : null;
  const loading = Boolean(selection.team && selection.mapName) && requestResult?.requestKey !== requestKey;
  const error = requestResult?.requestKey === requestKey ? requestResult.error : null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!selection.team || !selection.mapName) return;
    let active = true;
    fetchBacktest(selection.team, selection.mapName, halfLifeDays)
      .then((payload) => {
        if (!active) return;
        setOptions(payload.available_backtests);
        if (payload.status === "insufficient_history" && !fallbackAttempted.current) {
          const currentKey = optionKey({ team: selection.team, map_name: selection.mapName });
          const currentHasRepeatedHistory = payload.available_backtests.some((option) => optionKey(option) === currentKey);
          if (!currentHasRepeatedHistory) {
            const preferredOptions = payload.available_backtests.filter(
              (option) => option.team.toLocaleLowerCase().includes("cloud9")
                && PREFERRED_MAPS.includes(option.map_name.toLocaleLowerCase()),
            );
            const bestOption = preferredOptions[0]
              ?? [...payload.available_backtests].sort((a, b) => b.games_count - a.games_count)[0];
            if (bestOption) {
              fallbackAttempted.current = true;
              setSelection({ team: bestOption.team, mapName: bestOption.map_name });
              return;
            }
          }
        }
        setResultRecord({ requestKey, value: payload });
        setRequestResult({ requestKey, error: null });
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setRequestResult({
          requestKey,
          error: requestError instanceof Error ? requestError.message : "Backtest request failed.",
        });
      });
    return () => { active = false; };
  }, [selection.team, selection.mapName, halfLifeDays, requestKey]);

  const match = result?.held_out_match;
  const date = formatDate(match?.scheduled_start);
  const selectedKey = optionKey({ team: selection.team, map_name: selection.mapName });
  const selectorOptions = options.some((option) => optionKey(option) === selectedKey)
    ? options
    : [{ team: selection.team, map_name: selection.mapName, games_count: 0 }, ...options];
  const halfLifeIndex = HALF_LIVES.indexOf(halfLifeDays as (typeof HALF_LIVES)[number]);

  return (
    <div
      aria-label="Held-out match backtest proof"
      aria-modal="true"
      className="backtest-modal-backdrop"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      role="dialog"
    >
      <section className="backtest-modal">
        <header className="backtest-modal-head">
          <div>
            <span className="backtest-eyebrow">AEGIS-9 // ZERO-LEAKAGE VALIDATION</span>
            <h2>HELD-OUT MATCH BACKTEST</h2>
            <p>Chronological round proofs · observed telemetry only</p>
          </div>
          <button aria-label="Close backtest proof" className="backtest-close" onClick={onClose} type="button">CLOSE [ESC]</button>
        </header>

        <div className="backtest-controls">
          <label>
            <span>REPEATED TEAM / MAP</span>
            <select
              onChange={(event) => {
                const selected = selectorOptions.find((option) => optionKey(option) === event.target.value);
                if (!selected) return;
                fallbackAttempted.current = false;
                setSelection({ team: selected.team, mapName: selected.map_name });
              }}
              value={selectedKey}
            >
              {selectorOptions.map((option) => (
                <option key={optionKey(option)} value={optionKey(option)}>
                  {option.team} · {option.map_name.toUpperCase()} · {option.games_count || "NO"} MATCHES
                </option>
              ))}
            </select>
          </label>
          <label className="backtest-half-life">
            <span>RECENCY HALF-LIFE <b>{halfLifeDays}D</b></span>
            <input
              aria-label="Recency half-life in days"
              max={HALF_LIVES.length - 1}
              min="0"
              onChange={(event) => setHalfLifeDays(HALF_LIVES[Number(event.target.value)] ?? 45)}
              step="1"
              type="range"
              value={Math.max(0, halfLifeIndex)}
            />
            <i>{HALF_LIVES.map((days) => <b key={days}>{days}d</b>)}</i>
          </label>
        </div>

        {loading ? (
          <div className="backtest-state" role="status">REPLAYING CHRONOLOGICAL SQLITE EVIDENCE…</div>
        ) : error ? (
          <div className="backtest-state error" role="alert">BACKTEST UNAVAILABLE · {error}</div>
        ) : result?.status === "insufficient_history" ? (
          <div className="backtest-state warning">
            INSUFFICIENT DATED HISTORY · {result.reason ?? "At least one strictly earlier match is required."}
            {result.available_backtests.length === 0 && <small>NO REPEATED TEAM / MAP PAIRS FOUND IN THE INDEX.</small>}
          </div>
        ) : result && match ? (
          <>
            <section className="backtest-proof-banner">
              <span>HELD-OUT MATCH · 0% DATA LEAKAGE</span>
              <strong>{result.team} vs {match.opponent ?? "Opponent unavailable"} · {result.map_name.toUpperCase()}</strong>
              <small>{date} · {match.event ?? "EVENT UNAVAILABLE"} · {match.training_games_count} TRAINING MATCHES · {match.held_out_rounds_count} HELD-OUT ROUNDS</small>
            </section>

            <section aria-label="Recency and baseline metric comparison" className="backtest-comparison-grid">
              <MetricComparison label="MACRO SECTOR · TOP 2" metric={result.metrics.macro_sector} />
              <MetricComparison label="EARLY UTILITY · TOP 3" metric={result.metrics.early_utility_zones} />
              <MetricComparison label="KILL ZONES · TOP 3" metric={result.metrics.kill_zones} />
            </section>

            <section className="backtest-habits">
              <div className="backtest-section-title"><span>DETECTED HABIT SHIFTS</span><small>TRAINING GAMES ONLY</small></div>
              <div className="backtest-habit-grid">
                <div className="rising">
                  <strong>RISING HABITS</strong>
                  {result.habit_shifts.rising.length ? result.habit_shifts.rising.map((habit) => (
                    <p key={`rise-${habit.kind}-${habit.habit}`}>
                      <span>{habit.habit}</span><b>{habit.older_share_pct.toFixed(2)}% → {habit.recent_share_pct.toFixed(2)}%</b>
                    </p>
                  )) : <small>NO SHIFT ≥ 1.5 PERCENTAGE POINTS</small>}
                </div>
                <div className="dropped">
                  <strong>DROPPED HABITS</strong>
                  {result.habit_shifts.dropped.length ? result.habit_shifts.dropped.map((habit) => (
                    <p key={`drop-${habit.kind}-${habit.habit}`}>
                      <span>{habit.habit}</span><b>{habit.older_share_pct.toFixed(2)}% → {habit.recent_share_pct.toFixed(2)}%</b>
                    </p>
                  )) : <small>NO SHIFT ≥ 1.5 PERCENTAGE POINTS</small>}
                </div>
              </div>
            </section>

            <section className="backtest-ledger-section">
              <div className="backtest-section-title">
                <span>ROUND-BY-ROUND VERDICT LEDGER</span>
                <small>{result.round_verdicts.length} EVIDENCE ROWS</small>
              </div>
              <div className="backtest-ledger" role="table" aria-label="Round verdict ledger">
                <div className="backtest-ledger-row header" role="row">
                  <span>ROUND / TASK</span><span>SIDE</span><span>PREDICTION → ACTUAL</span><span>RECENCY</span><span>NAIVE</span>
                </div>
                {result.round_verdicts.map((verdict, index) => (
                  <div className="backtest-ledger-row" key={`${verdict.round_number}-${verdict.task}-${index}`} role="row">
                    <strong>R{String(verdict.round_number).padStart(2, "0")} <small>{verdict.task === "kill_zones" ? "KILL" : "UTILITY"}</small></strong>
                    <span className={`backtest-side ${verdict.side}`}>{verdict.side.toUpperCase()}</span>
                    <div className="backtest-verdict-evidence">
                      <span><b>R:</b> {verdict.predicted_zones.recency_model.join(" / ") || "—"}</span>
                      <span><b>N:</b> {verdict.predicted_zones.naive_baseline.join(" / ") || "—"}</span>
                      <strong>{verdict.actual_zone} · {verdict.actual_player ?? "PLAYER N/A"} · {verdict.actual_weapon ?? verdict.actual_ability ?? "WEAPON N/A"}</strong>
                      {verdict.actual_macro_sector && <small>SECTOR {verdict.actual_macro_sector}</small>}
                    </div>
                    <span className={`backtest-hit${verdict.recency_hit ? " hit" : " miss"}`}>{verdict.recency_hit ? "✓ HIT" : "✕ MISS"}</span>
                    <span className={`backtest-hit${verdict.naive_hit ? " hit" : " miss"}`}>{verdict.naive_hit ? "✓ HIT" : "✕ MISS"}</span>
                  </div>
                ))}
                {result.round_verdicts.length === 0 && <div className="backtest-ledger-empty">NO LOCATED ROUND EVENTS QUALIFIED FOR SCORING.</div>}
              </div>
            </section>
          </>
        ) : null}
      </section>
    </div>
  );
}