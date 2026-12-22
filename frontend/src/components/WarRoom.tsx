"use client";

import { useCallback, useEffect, useState } from "react";
import CommandBar from "@/components/CommandBar";
import IntelSidebar from "@/components/IntelSidebar";
import TacticalCanvas from "@/components/TacticalCanvas";
import {
  getCoachBrief,
  getMaps,
  getOperatorProfile,
  getRoundReplay,
  getSeries,
  getTeams,
  getUtilityProfile,
  type ClockBucket,
  type CoachBrief,
  type EconomyTier,
  type MapInfo,
  type OperatorProfile,
  type RoundEvidence,
  type RoundReplay,
  type SeriesRecord,
  type SideFilter,
  type UtilityProfile,
} from "@/lib/api";

export default function WarRoom() {
  const [teams, setTeams] = useState<string[]>([]);
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [series, setSeries] = useState<SeriesRecord[]>([]);
  const [ingestedMapRounds, setIngestedMapRounds] = useState<Record<string, number>>({});
  const [selectedTeam, setSelectedTeam] = useState("");
  const [selectedMap, setSelectedMap] = useState("");
  const [side, setSide] = useState<SideFilter>("all");
  const [economyTier, setEconomyTier] = useState<EconomyTier>("all");
  const [clockBucket, setClockBucket] = useState<ClockBucket>("all");
  const [operatorData, setOperatorData] = useState<OperatorProfile | null>(null);
  const [utilityData, setUtilityData] = useState<UtilityProfile | null>(null);
  const [briefData, setBriefData] = useState<CoachBrief | null>(null);
  const [replay, setReplay] = useState<RoundReplay | null>(null);
  const [theaterMode, setTheaterMode] = useState(false);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [analyticsLoadedKey, setAnalyticsLoadedKey] = useState("");
  const [apiConnected, setApiConnected] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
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

  useEffect(() => {
    let active = true;
    Promise.all([getTeams(), getMaps(), getSeries()])
      .then(([teamResponse, mapResponse, seriesResponse]) => {
        if (!active) return;
        setTeams(teamResponse.teams);
        setMaps(mapResponse.maps);
        setSeries(seriesResponse.series);
        const cloud9 = teamResponse.teams.find((team) => team.toLowerCase() === "cloud9");
        setSelectedTeam(cloud9 ?? teamResponse.teams[0] ?? "");
        const preferredMap = mapResponse.maps.find((map) => map.name === "Ascent");
        setSelectedMap(preferredMap?.name ?? mapResponse.maps[0]?.name ?? "");
        setApiConnected(true);
        setApiError(null);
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

  const selectedMapInfo = maps.find((map) => map.name === selectedMap) ?? null;
  return (
    <div className="war-room">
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
          <span className="protocol-label">VALORANT · ANALYTICS v2</span>
          <span className="masthead-time">60 FPS / UV</span>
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
              <h1>Opponent <em>readout</em></h1>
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
          onSideChange={setSide}
          onTeamChange={(team) => {
            setReplay(null);
            setSelectedTeam(team);
          }}
          selectedMap={selectedMap}
          selectedTeam={selectedTeam}
          side={side}
          teams={teams}
        />

        {!theaterMode && (
          <>
            <div className="filter-scope-note">
              <span className="scope-indicator" />
              Operator analytics use side, economy, and clock filters; utility accepts side/map; the coach brief is team/map scoped by the FastAPI contract.
              {apiError && <strong>{apiError}</strong>}
            </div>

            <section className="metric-strip" aria-label="Current sample overview">
              <div className="metric-tile primary-metric">
                <span>OPERATOR SAMPLE</span>
                <strong>{operatorData?.sample_rounds ?? "—"}<small> ROUNDS</small></strong>
                <i>{operatorData?.sample_matches ?? "—"} MATCHES · {operatorData?.confidence_label.replace("_", " ") ?? "NO SAMPLE"}</i>
              </div>
              <div className="metric-tile">
                <span>SNIPER KILL / DEATH</span>
                <strong>{operatorData?.sniper_rates.kill_death_ratio == null ? "—" : operatorData.sniper_rates.kill_death_ratio.toFixed(2)}</strong>
                <i>{operatorData?.sniper_rates.kill_rounds ?? "—"}/{operatorData?.sample_rounds ?? "—"} KILL ROUNDS · {operatorData?.sample_matches ?? "—"} MATCHES</i>
              </div>
              <div className="metric-tile">
                <span>UTILITY CASTS</span>
                <strong>{utilityData?.cast_count ?? "—"}</strong>
                <i>{utilityData?.sample_rounds ?? "—"} ROUNDS · {utilityData?.sample_matches ?? "—"} MATCHES</i>
              </div>
              <div className="metric-tile">
                <span>COACH BRIEF</span>
                <strong>{briefData?.counter_strats.length ?? "—"}<small> CALLS</small></strong>
                <i>{briefData?.sample_rounds ?? "—"} ROUNDS · {briefData?.sample_matches ?? "—"} MATCHES</i>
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
              loading={bootstrapLoading || analyticsLoading}
              mapInfo={selectedMapInfo}
              onClearReplay={clearReplay}
              onEvidenceSelect={openEvidence}
              onSelectMap={handleSelectMap}
              onToggleTheater={() => setTheaterMode((value) => !value)}
              operatorData={operatorData}
              replay={replay}
              theaterMode={theaterMode}
              utilityData={utilityData}
            />
            {replayError && <div className="replay-error" role="alert">ROUND EVIDENCE: {replayError}</div>}
          </div>
          <IntelSidebar
            briefData={briefData}
            error={analyticsError}
            loading={analyticsLoading}
            onEvidenceSelect={openEvidence}
            operatorData={operatorData}
            utilityData={utilityData}
          />
        </div>

        {!theaterMode && (
          <footer className="data-integrity-footer">
            <span>DATA INTEGRITY</span>
            <p>Every call is grounded in ingested GRID telemetry and can be verified by round. No synthetic match data.</p>
            <span className="footer-coordinate">OFFICIAL MINIMAP TRANSFORMS · CALIBRATED UV</span>
          </footer>
        )}
      </main>
    </div>
  );
}