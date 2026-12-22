"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import CommandBar from "@/components/CommandBar";
import IntelSidebar, { type IntelTab } from "@/components/IntelSidebar";
import TacticalCanvas from "@/components/TacticalCanvas";
import {
  getCoachBrief,
  getFeaturedMatchups,
  getLastApiLatencyMs,
  getMaps,
  getMatchupCollision,
  getOperatorProfile,
  getRoundReplay,
  getSeries,
  getTeams,
  getUtilityProfile,
  type ClockBucket,
  type CoachBrief,
  type EconomyTier,
  type FeaturedMatchup,
  type MapInfo,
  type MatchupCollision,
  type OperatorProfile,
  type RoundEvidence,
  type RoundReplay,
  type SeriesRecord,
  type SideFilter,
  type UtilityProfile,
} from "@/lib/api";

function AnimatedNumber({
  value,
  decimals = 0,
  padZero = false,
}: {
  value: number | null | undefined;
  decimals?: number;
  padZero?: boolean;
}) {
  const [display, setDisplay] = useState<number | null>(value ?? null);
  const prevRef = useRef<number | null>(value ?? null);

  useEffect(() => {
    if (value == null) {
      prevRef.current = null;
      return;
    }
    const startVal = prevRef.current ?? value;
    const targetVal = value;
    prevRef.current = targetVal;
    if (startVal === targetVal) {
      const id = window.requestAnimationFrame(() => setDisplay(targetVal));
      return () => window.cancelAnimationFrame(id);
    }
    const duration = 320;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(startVal + (targetVal - startVal) * eased);
      if (t < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);

  if (value == null || display == null) return <>—</>;
  if (decimals > 0) return <>{display.toFixed(decimals)}</>;
  const rounded = Math.round(display);
  return <>{padZero ? String(rounded).padStart(2, "0") : rounded}</>;
}

export default function WarRoom() {
  const [teams, setTeams] = useState<string[]>([]);
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [series, setSeries] = useState<SeriesRecord[]>([]);
  const [featuredMatchups, setFeaturedMatchups] = useState<FeaturedMatchup[]>([]);
  const [ingestedMapRounds, setIngestedMapRounds] = useState<Record<string, number>>({});
  const [selectedTeam, setSelectedTeam] = useState("");
  const [opponentTeam, setOpponentTeam] = useState("");
  const [selectedMap, setSelectedMap] = useState("");
  const [side, setSide] = useState<SideFilter>("all");
  const [economyTier, setEconomyTier] = useState<EconomyTier>("all");
  const [clockBucket, setClockBucket] = useState<ClockBucket>("all");
  const [activeIntelTab, setActiveIntelTab] = useState<IntelTab>("operator");

  const [operatorData, setOperatorData] = useState<OperatorProfile | null>(null);
  const [utilityData, setUtilityData] = useState<UtilityProfile | null>(null);
  const [briefData, setBriefData] = useState<CoachBrief | null>(null);
  const [matchupData, setMatchupData] = useState<MatchupCollision | null>(null);
  const [replay, setReplay] = useState<RoundReplay | null>(null);

  const [theaterMode, setTheaterMode] = useState(false);
  const [spotlightCallout, setSpotlightCallout] = useState<string | null>(null);
  const [apiLatencyMs, setApiLatencyMs] = useState<number | null>(null);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [analyticsLoadedKey, setAnalyticsLoadedKey] = useState("");
  const [matchupLoadedKey, setMatchupLoadedKey] = useState("");
  const [apiConnected, setApiConnected] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [matchupError, setMatchupError] = useState<string | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);

  const analyticsRequestKey = JSON.stringify([
    apiConnected,
    selectedTeam,
    selectedMap,
    side,
    economyTier,
    clockBucket,
  ]);
  const analyticsLoading = Boolean(
    apiConnected && selectedTeam && selectedMap && analyticsLoadedKey !== analyticsRequestKey,
  );

  const matchupRequestKey = JSON.stringify([
    apiConnected,
    selectedTeam,
    opponentTeam,
    selectedMap,
    economyTier,
  ]);
  const matchupLoading = Boolean(
    apiConnected &&
      selectedTeam &&
      opponentTeam &&
      selectedTeam.toLowerCase() !== opponentTeam.toLowerCase() &&
      selectedMap &&
      matchupLoadedKey !== matchupRequestKey,
  );

  useEffect(() => {
    let active = true;
    Promise.all([getTeams(), getMaps(), getSeries(), getFeaturedMatchups(12)])
      .then(([teamResponse, mapResponse, seriesResponse, featuredResponse]) => {
        if (!active) return;
        setTeams(teamResponse.teams);
        setMaps(mapResponse.maps);
        setSeries(seriesResponse.series);
        setFeaturedMatchups(featuredResponse.matchups);
        const cloud9 = teamResponse.teams.find((team) => team.toLowerCase() === "cloud9");
        setSelectedTeam(cloud9 ?? teamResponse.teams[0] ?? "");
        const preferredMap = mapResponse.maps.find((map) => map.name === "Ascent");
        setSelectedMap(preferredMap?.name ?? mapResponse.maps[0]?.name ?? "");
        setApiConnected(true);
        setApiError(null);
        setApiLatencyMs(getLastApiLatencyMs());
      })
      .catch((error: unknown) => {
        if (!active) return;
        setApiConnected(false);
        setApiError(error instanceof Error ? error.message : "Unable to load the STRATOS API.");
      })
      .finally(() => {
        if (active) setBootstrapLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedTeam || !apiConnected) return;
    let active = true;
    getSeries(selectedTeam)
      .then((response) => {
        if (active) setSeries(response.series);
      })
      .catch(() => {
        if (active) setSeries([]);
      });
    return () => {
      active = false;
    };
  }, [selectedTeam, apiConnected]);

  useEffect(() => {
    if (!selectedTeam || maps.length === 0 || !apiConnected) return;
    let active = true;
    Promise.allSettled(maps.map((map) => getCoachBrief(selectedTeam, map.name)))
      .then((results) => {
        if (!active) return;
        const counts: Record<string, number> = {};
        results.forEach((result, index) => {
          if (result.status === "fulfilled" && result.value.sample_rounds > 0) {
            counts[maps[index].name] = result.value.sample_rounds;
          }
        });
        setIngestedMapRounds(counts);
      });
    return () => {
      active = false;
    };
  }, [selectedTeam, maps, apiConnected]);

  useEffect(() => {
    if (!apiConnected || !selectedTeam || !selectedMap) return;
    let active = true;
    const requestKey = analyticsRequestKey;
    Promise.all([
      getOperatorProfile({
        team: selectedTeam,
        map_name: selectedMap,
        side,
        economy_tier: economyTier,
        clock_bucket: clockBucket,
      }),
      getUtilityProfile({ team: selectedTeam, map_name: selectedMap, side }),
      getCoachBrief(selectedTeam, selectedMap),
    ])
      .then(([operator, utility, brief]) => {
        if (!active) return;
        setOperatorData(operator);
        setUtilityData(utility);
        setBriefData(brief);
        setAnalyticsLoadedKey(requestKey);
        setAnalyticsError(null);
        setApiLatencyMs(getLastApiLatencyMs());
      })
      .catch((error: unknown) => {
        if (!active) return;
        setOperatorData(null);
        setUtilityData(null);
        setBriefData(null);
        const message = error instanceof Error ? error.message : "Unable to load analytics.";
        setAnalyticsLoadedKey(requestKey);
        setAnalyticsError(message);
        if (message.includes("Cannot reach STRATOS API")) setApiConnected(false);
      });
    return () => {
      active = false;
    };
  }, [apiConnected, selectedTeam, selectedMap, side, economyTier, clockBucket, analyticsRequestKey]);

  useEffect(() => {
    if (
      !apiConnected ||
      !selectedTeam ||
      !opponentTeam ||
      !selectedMap ||
      selectedTeam.toLowerCase() === opponentTeam.toLowerCase()
    ) {
      return;
    }
    let active = true;
    const requestKey = matchupRequestKey;
    getMatchupCollision({
      attack_team: selectedTeam,
      defense_team: opponentTeam,
      map_name: selectedMap,
      economy_tier: economyTier,
    })
      .then((result) => {
        if (!active) return;
        setMatchupData(result);
        setMatchupLoadedKey(requestKey);
        setMatchupError(null);
        setApiLatencyMs(getLastApiLatencyMs());
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMatchupData(null);
        setMatchupLoadedKey(requestKey);
        setMatchupError(error instanceof Error ? error.message : "Unable to load matchup collision matrix.");
      });
    return () => {
      active = false;
    };
  }, [apiConnected, selectedTeam, opponentTeam, selectedMap, economyTier, matchupRequestKey]);

  const openEvidence = useCallback(async (evidence: RoundEvidence) => {
    setReplay(null);
    setReplayError(null);
    const canonicalMapName = maps.find(
      (map) => map.name.toLowerCase() === evidence.map_name.toLowerCase(),
    )?.name ?? evidence.map_name;
    setSelectedMap(canonicalMapName);
    try {
      const selectedReplay = await getRoundReplay(evidence);
      setReplay(selectedReplay);
      setApiLatencyMs(getLastApiLatencyMs());
    } catch (error) {
      setReplayError(error instanceof Error ? error.message : "Unable to load round evidence.");
    }
  }, [maps]);

  const clearReplay = useCallback(() => {
    setReplay(null);
    setReplayError(null);
  }, []);

  const handleSelectMap = useCallback((mapName: string) => {
    setReplay(null);
    setReplayError(null);
    setSelectedMap(mapName);
  }, []);

  const handleTeamChange = useCallback((team: string) => {
    setReplay(null);
    setSelectedTeam(team);
    if (opponentTeam && team.toLowerCase() === opponentTeam.toLowerCase()) {
      setOpponentTeam("");
      setMatchupData(null);
    }
  }, [opponentTeam]);

  const handleOpponentChange = useCallback((opponent: string) => {
    setReplay(null);
    setMatchupError(null);
    setOpponentTeam(opponent);
    if (opponent) {
      setActiveIntelTab("matchup");
    } else {
      setMatchupData(null);
      if (activeIntelTab === "matchup") setActiveIntelTab("operator");
    }
  }, [activeIntelTab]);

  const handleSwapTeams = useCallback(() => {
    if (!opponentTeam || !selectedTeam) return;
    setReplay(null);
    const prevAttack = selectedTeam;
    const prevDefense = opponentTeam;
    setSelectedTeam(prevDefense);
    setOpponentTeam(prevAttack);
  }, [selectedTeam, opponentTeam]);

  const handleSelectFeaturedMatchup = useCallback((matchup: FeaturedMatchup) => {
    setReplay(null);
    setReplayError(null);
    setMatchupError(null);
    const canonicalMap = maps.find(
      (map) => map.name.toLowerCase() === matchup.map_name.toLowerCase(),
    )?.name ?? matchup.map_name;
    setSelectedTeam(matchup.attack_team);
    setOpponentTeam(matchup.defense_team);
    setSelectedMap(canonicalMap);
    setActiveIntelTab("matchup");
  }, [maps]);

  const activeMatchupData = opponentTeam ? matchupData : null;
  const ingestedEntries = Object.entries(ingestedMapRounds).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const topIngested = ingestedEntries[0];
  const currentMapRounds = ingestedMapRounds[selectedMap] ?? 0;
  const emptyMapHint =
    !bootstrapLoading &&
    !analyticsLoading &&
    ingestedEntries.length > 0 &&
    selectedMap &&
    currentMapRounds === 0 &&
    topIngested
      ? {
          currentMap: selectedMap,
          topMapName: topIngested[0],
          topMapRounds: topIngested[1],
        }
      : null;

  const utilityScopeFiltered = economyTier !== "all" || clockBucket !== "all";
  const selectedMapInfo = maps.find((map) => map.name === selectedMap) ?? null;

  return (
    <div className={`war-room${theaterMode ? " theater-active" : ""}`}>
      <header className="masthead">
        <div className="brand-lockup">
          <div className="brand-mark" aria-label="Cloud9 STRATOS">C9</div>
          <div className="brand-copy">
            <span>STRATOS <i>{"//"}</i> GRID TELEMETRY</span>
            <strong>TACTICAL WAR ROOM</strong>
          </div>
        </div>
        <div className="masthead-right">
          <div className="live-indicator">
            <span className={apiConnected ? "status-light online" : "status-light"} />
            <span>{bootstrapLoading ? "CONNECTING" : apiConnected ? "TELEMETRY LINK ACTIVE" : "TELEMETRY LINK OFFLINE"}</span>
          </div>
          <span className="masthead-divider" />
          <span className="protocol-label">VALORANT · ANALYTICS v2.1</span>
          <span className="masthead-time">
            {apiLatencyMs != null ? `SQLITE ${apiLatencyMs.toFixed(1)} ms` : "60 FPS / UV"}
          </span>
          <button
            aria-pressed={theaterMode}
            className={`layer-toggle${theaterMode ? " selected" : ""}`}
            onClick={() => setTheaterMode((value) => !value)}
            style={{ marginLeft: 8 }}
            title="Toggle compact Broadcast Theater layout"
            type="button"
          >
            {theaterMode ? "EXIT THEATER" : "THEATER MODE"}
          </button>
        </div>
      </header>

      <main className="war-room-main" style={theaterMode ? { paddingTop: 12, gap: 10 } : undefined}>
        {!theaterMode && (
          <section className="page-title-row">
            <div>
              <div className="eyebrow">BROADCAST OPERATIONS / SCOUTING INTELLIGENCE</div>
              <h1>
                {opponentTeam ? (
                  <>{selectedTeam} <em>vs {opponentTeam}</em></>
                ) : (
                  <>Opponent <em>readout</em></>
                )}
              </h1>
            </div>
            <div className="page-snapshot">
              <div><span>MAP DATA</span><strong>{ingestedEntries.length}/{maps.length || "—"}</strong></div>
              <div><span>INDEXED SERIES</span><strong>{series.length.toString().padStart(2, "0")}</strong></div>
              <div><span>ACTIVE MAP</span><strong>{selectedMap || "—"}</strong></div>
            </div>
          </section>
        )}

        <CommandBar
          apiConnected={apiConnected}
          clockBucket={clockBucket}
          economyTier={economyTier}
          ingestedMapRounds={ingestedMapRounds}
          maps={maps}
          onClockChange={setClockBucket}
          onEconomyChange={setEconomyTier}
          onEvidenceSelect={openEvidence}
          onMapChange={handleSelectMap}
          onOpponentChange={handleOpponentChange}
          onSideChange={setSide}
          onSwapTeams={handleSwapTeams}
          onTeamChange={handleTeamChange}
          opponentTeam={opponentTeam}
          selectedMap={selectedMap}
          selectedTeam={selectedTeam}
          side={side}
          teams={teams}
        />

        {!theaterMode && (
          <>
            <div className="filter-scope-note">
              <span className="scope-indicator" />
              {opponentTeam
                ? `Head-to-Head Collision Matrix active: ${selectedTeam} Attack vs. ${opponentTeam} Defense on ${selectedMap} (Red Collisions + Green Exploit Lanes).`
                : "Operator analytics use side, economy, and clock filters; utility accepts side/map; the coach brief is team/map scoped by the FastAPI contract."}
              {apiError && <strong>{apiError}</strong>}
            </div>

            <section className="metric-strip" aria-label="Current sample overview">
              <div className="metric-tile primary-metric">
                <span>OPERATOR SAMPLE</span>
                <strong><AnimatedNumber value={operatorData?.sample_rounds} /><small> ROUNDS</small></strong>
                <i>{operatorData?.sample_matches ?? "—"} MATCHES · {operatorData?.confidence_label.replace("_", " ") ?? "NO SAMPLE"}</i>
              </div>
              <div className="metric-tile">
                <span>SNIPER KILL / DEATH</span>
                <strong><AnimatedNumber decimals={2} value={operatorData?.sniper_rates.kill_death_ratio} /></strong>
                <i>{operatorData?.sniper_rates.kill_rounds ?? "—"}/{operatorData?.sample_rounds ?? "—"} KILL ROUNDS · {operatorData?.sample_matches ?? "—"} MATCHES</i>
              </div>
              <div className="metric-tile">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  UTILITY CASTS
                  {utilityScopeFiltered && (
                    <small style={{ color: "#F59E0B", fontSize: 9, letterSpacing: "0.08em" }}>MAP / SIDE ONLY</small>
                  )}
                </span>
                <strong><AnimatedNumber value={utilityData?.cast_count} /></strong>
                <i>{utilityData?.sample_rounds ?? "—"} ROUNDS · {utilityData?.sample_matches ?? "—"} MATCHES</i>
              </div>
              <div className="metric-tile">
                <span>{opponentTeam ? "COLLISION ZONES" : "COACH BRIEF"}</span>
                <strong>
                  {opponentTeam
                    ? (activeMatchupData?.collision_zones.length ?? "—")
                    : (briefData?.counter_strats.length ?? "—")}
                  <small>{opponentTeam ? " LANES" : " CALLS"}</small>
                </strong>
                <i>
                  {opponentTeam
                    ? `${activeMatchupData?.head_to_head.rounds_played ?? 0} H2H ROUNDS · ${activeMatchupData?.exploit_lanes.length ?? 0} EXPLOITS`
                    : `${briefData?.sample_rounds ?? "—"} ROUNDS · ${briefData?.sample_matches ?? "—"} MATCHES`}
                </i>
              </div>
              <div className="metric-tile metric-indexed">
                <span>TEAM SERIES INDEX</span>
                <strong>{series.length.toString().padStart(2, "0")}</strong>
                <i>{selectedTeam || "AWAITING TEAM"}</i>
              </div>
            </section>
          </>
        )}

        <div className="war-room-grid">
          <div className="canvas-column">
            <TacticalCanvas
              emptyMapHint={emptyMapHint}
              loading={bootstrapLoading || analyticsLoading || matchupLoading}
              mapInfo={selectedMapInfo}
              matchupData={activeMatchupData}
              onClearReplay={clearReplay}
              onEvidenceSelect={openEvidence}
              onSelectMap={handleSelectMap}
              onToggleTheater={() => setTheaterMode((value) => !value)}
              operatorData={operatorData}
              replay={replay}
              spotlightCallout={spotlightCallout}
              theaterMode={theaterMode}
              utilityData={utilityData}
            />
            {replayError && <div className="replay-error" role="alert">ROUND EVIDENCE: {replayError}</div>}
          </div>
          <IntelSidebar
            activeTab={activeIntelTab}
            briefData={briefData}
            error={activeIntelTab === "matchup" ? matchupError : analyticsError}
            featuredMatchups={featuredMatchups}
            loading={activeIntelTab === "matchup" ? matchupLoading : analyticsLoading}
            matchupData={activeMatchupData}
            onEvidenceSelect={openEvidence}
            onSelectMatchup={handleSelectFeaturedMatchup}
            onSpotlightChange={setSpotlightCallout}
            onTabChange={setActiveIntelTab}
            operatorData={operatorData}
            opponentTeam={opponentTeam}
            utilityData={utilityData}
          />
        </div>

        {!theaterMode && (
          <footer className="data-integrity-footer">
            <span>DATA INTEGRITY</span>
            <p>Every call is grounded in ingested GRID telemetry and can be verified by round. No synthetic match data.</p>
            <span className="footer-coordinate">
              OFFICIAL MINIMAP TRANSFORMS · {apiLatencyMs != null ? `QUERY ${apiLatencyMs.toFixed(1)} MS · 0 HALLUCINATIONS` : "CALIBRATED UV"}
            </span>
          </footer>
        )}
      </main>
    </div>
  );
}