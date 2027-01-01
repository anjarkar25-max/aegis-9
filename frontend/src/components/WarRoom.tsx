"use client";
import VctTimeoutRoom from "@/components/VctTimeoutRoom";
import BacktestModal from "@/components/BacktestModal";
import { exportStageCoachingPdf } from "@/lib/stagePdfExport";

import { useCallback, useEffect, useRef, useState } from "react";
import CommandBar, { teamMonogram } from "@/components/CommandBar";
import IntelSidebar, { type IntelLayoutMode, type IntelTab } from "@/components/IntelSidebar";
import TacticalCanvas from "@/components/TacticalCanvas";
import PlayerDossierLab from "@/components/PlayerDossierLab";
import VetoLab from "@/components/VetoLab";
import HighlightsVault from "@/components/HighlightsVault";
import PlaybookStudio from "@/components/PlaybookStudio";
import {
  getCoachBrief,
  getFeaturedMatchups,
  getLastApiLatencyMs,
  API_BASE_URL,
  getMaps,
  getMatchupCollision,
  getOperatorProfile,
  getPlayersProfile,
  getRiotAssets,
  getRoundReplay,
  getSeries,
  getTeams,
  getUtilityProfile,
  type ClockBucket,
  type CoachBrief,
  type EconomyTier,
  type FeaturedMatchup,
  type KillReplayEvent,
  type MapInfo,
  type MatchupCollision,
  type OperatorProfile,
  type PlayerDossier,
  type RiotAssetBundle,
  type RoundEvidence,
  type RoundReplay,
  type SeriesRecord,
  type SideFilter,
  type UtilityProfile,
} from "@/lib/api";
import { findMapAsset } from "@/lib/assets";
import AegisBootIntro from "@/components/AegisBootIntro";
import AegisVoiceOrb from "@/components/AegisVoiceOrb";
import ProvenanceModal from "@/components/ProvenanceModal";
import { playSfx, setSfxEnabled } from "@/lib/sfx";
import { applyTeamAtmosphere } from "@/lib/teamTheme";

const MAP_ACCENTS: Record<string, string> = {
  ascent: "#00aeef",
  lotus: "#10b981",
  fracture: "#f59e0b",
  haven: "#ff4655",
  pearl: "#38bdf8",
  icebox: "#67e8f9",
  abyss: "#a855f7",
  bind: "#fb923c",
  sunset: "#f43f5e",
};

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
  const [timeoutRoomOpen, setTimeoutRoomOpen] = useState(false);
  const [backtestOpen, setBacktestOpen] = useState(false);
  const [studioMenuOpen, setStudioMenuOpen] = useState(false);
  const studioMenuRef = useRef<HTMLDivElement>(null);
  const studioMenuButtonRef = useRef<HTMLButtonElement>(null);
  const [teams, setTeams] = useState<string[]>([]);
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [series, setSeries] = useState<SeriesRecord[]>([]);
  const [riotAssets, setRiotAssets] = useState<RiotAssetBundle | null>(null);
  const [featuredMatchups, setFeaturedMatchups] = useState<FeaturedMatchup[]>([]);
  const [ingestedMapRounds, setIngestedMapRounds] = useState<Record<string, number>>({});
  const [selectedTeam, setSelectedTeam] = useState("");
  const [opponentTeam, setOpponentTeam] = useState("");
  const [selectedMap, setSelectedMap] = useState("");
  const [inspectedPlayer, setInspectedPlayer] = useState<{ player: string; team: string } | null>(null);

  const handleInspectPlayer = useCallback((player: string, team: string) => {
    setInspectedPlayer((current) =>
      current?.player === player && current.team === team ? current : { player, team },
    );
  }, []);

  useEffect(() => {
    if (!studioMenuOpen) return;
    const onOutsidePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && studioMenuRef.current?.contains(event.target))) setStudioMenuOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setStudioMenuOpen(false);
      studioMenuButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onOutsidePointerDown);
    window.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", onOutsidePointerDown);
      window.removeEventListener("keydown", onEscape);
    };
  }, [studioMenuOpen]);

useEffect(() => {
    const onExportPdf = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail || {};
      exportStageCoachingPdf({
        team: String(detail.team || selectedTeam || "Cloud9"),
        opponent: String(detail.opponent || opponentTeam || "G2 Esports"),
        mapName: String(detail.mapName || selectedMap || "Ascent"),
        stratTitle: detail.stratTitle ? String(detail.stratTitle) : undefined,
        survivalNote: detail.survivalNote ? String(detail.survivalNote) : undefined,
      });
    };
    window.addEventListener("aegis-export-stage-pdf", onExportPdf);
    return () => window.removeEventListener("aegis-export-stage-pdf", onExportPdf);
  }, [selectedTeam, opponentTeam, selectedMap]);
  const [side, setSide] = useState<SideFilter>("all");
  const [economyTier, setEconomyTier] = useState<EconomyTier>("all");
  const [clockBucket, setClockBucket] = useState<ClockBucket>("all");
  const [activeIntelTab, setActiveIntelTab] = useState<IntelTab>("operator");
  const [intelLayoutMode, setIntelLayoutMode] = useState<IntelLayoutMode>("split");
  const [studioMode, setStudioMode] = useState<"war_room" | "players" | "veto" | "highlights" | "playbook">("war_room");
  const [playersList, setPlayersList] = useState<PlayerDossier[]>([]);
  const [playersLoaded, setPlayersLoaded] = useState(false);

  const [operatorData, setOperatorData] = useState<OperatorProfile | null>(null);
  const [utilityData, setUtilityData] = useState<UtilityProfile | null>(null);
  const [briefData, setBriefData] = useState<CoachBrief | null>(null);
  const [matchupData, setMatchupData] = useState<MatchupCollision | null>(null);
  const [replay, setReplay] = useState<RoundReplay | null>(null);

  const [theaterMode, setTheaterMode] = useState(false);
  const [castMode, setCastMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [compactHud, setCompactHud] = useState(false);

  function toggleBrowserFullscreen() {
    if (typeof document === "undefined") return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
    playSfx("radar");
  }

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onFsKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleBrowserFullscreen();
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    const onSwitchMap = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (detail) {
        setSelectedMap(detail);
        playSfx("radar");
      }
    };
    window.addEventListener("aegis-switch-map", onSwitchMap);
    const onLaunch3DCounter = () => {
      clickLeftRailStudio(/^playbook$/i);
      playSfx("ai");
      window.setTimeout(() => {
        const btnAuto = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) =>
          /auto-build/i.test(b.textContent || ""),
        );
        btnAuto?.click();
      }, 420);
      window.setTimeout(() => {
        const btn3d = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) =>
          /3d execute/i.test(b.textContent || ""),
        );
        if (btn3d && btn3d.getAttribute("aria-pressed") !== "true" && !/on/i.test(btn3d.textContent || "")) {
          btn3d.click();
        }
      }, 980);
      window.setTimeout(() => {
        const playBtn = Array.from(document.querySelectorAll<HTMLElement>(".playbook-studio button")).find(
          (b) => /^▶$|^play$/i.test((b.textContent || "").trim()) || /play/i.test(b.getAttribute("aria-label") || ""),
        );
        playBtn?.click();
      }, 1480);
    };
    window.addEventListener("aegis-launch-3d-counter", onLaunch3DCounter);
    window.addEventListener("keydown", onFsKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("aegis-switch-map", onSwitchMap);
      window.removeEventListener("aegis-launch-3d-counter", onLaunch3DCounter);
      window.removeEventListener("keydown", onFsKey);
    };
  }, []);
  const [drawerCollapsed, setDrawerCollapsed] = useState(false);
  useEffect(() => {
    const payload = { mapName: selectedMap || "ASCENT", teamName: selectedTeam || "Cloud9" };
    document.body.dataset.aegisContextSync = "1";
    window.dispatchEvent(new CustomEvent("aegis-context-sync", { detail: payload }));
  }, [selectedMap, selectedTeam]);

  const [slashNonce, setSlashNonce] = useState(0);

  function triggerStudioSlash() {
    setSlashNonce((n) => n + 1);
  }

  function clickLeftRailStudio(labelMatch: RegExp) {
    const railBtns = Array.from(document.querySelectorAll<HTMLElement>("aside button, nav button, .rail button, .nav-rail button, .sidebar-rail button"));
    const pool = railBtns.length > 0 ? railBtns : Array.from(document.querySelectorAll<HTMLElement>("button"));
    const target = pool.find((b) => labelMatch.test((b.textContent || b.getAttribute("aria-label") || b.getAttribute("title") || "").trim()));
    if (target) {
      (target as HTMLElement).click();
      triggerStudioSlash();
      return true;
    }
    return false;
  }

  const [autoDirector, setAutoDirector] = useState<{ active: boolean; step: string }>({ active: false, step: "" });
  const directorTimersRef = useRef<number[]>([]);

  function stopAutoDirector() {
    directorTimersRef.current.forEach((id) => window.clearTimeout(id));
    directorTimersRef.current = [];
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setAutoDirector({ active: false, step: "" });
  }

  function speakDirectorLine(line: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(line);
      u.rate = 1.04;
      u.pitch = 0.88;
      const voices = window.speechSynthesis.getVoices();
      const pref =
        voices.find((v) => /en/i.test(v.lang) && /(david|mark|george|daniel|guy|ryan|male)/i.test(v.name)) ||
        voices.find((v) => /en/i.test(v.lang));
      if (pref) u.voice = pref;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore speech block
    }
  }

  function startAutoDirector() {
    if (autoDirector.active) {
      stopAutoDirector();
      playSfx("tick");
      return;
    }
    stopAutoDirector();
    setCastMode(true);
    playSfx("ai");

    const schedule = (ms: number, fn: () => void) => {
      const id = window.setTimeout(fn, ms);
      directorTimersRef.current.push(id);
    };

    // ACT 1 (0s): Full-Bleed PBR 3D Architectural War Room
    setAutoDirector({ active: true, step: "ACT 1 / 5 // FULL-BLEED 3D ARCHITECTURAL WAR TABLE" });
    clickLeftRailStudio(/^sniper$|war room/i);
    setDrawerCollapsed(true);
    speakDirectorLine("Ay-jis Nine online. Entering the full-bleed physically based rendered three-D architectural war table.");
    schedule(550, () => {
      const btn3d = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => /3d holo/i.test(b.textContent || ""));
      if (btn3d && btn3d.getAttribute("aria-pressed") !== "true" && !/on|2d/i.test(btn3d.textContent || "")) (btn3d as HTMLElement).click();
    });

    // ACT 2 (6.5s): Champions 3D Players Walkout Stage + Q/E Ability VFX
    schedule(6500, () => {
      setDrawerCollapsed(false);
      clickLeftRailStudio(/^players$/i);
      setAutoDirector({ active: true, step: "ACT 2 / 5 // CHAMPIONS 3D WALKOUT & ELEMENTAL VFX" });
      playSfx("radar");
      speakDirectorLine("Entering the Champions three-D walkout stage with live elemental particles and agent ability choreography.");
    });
    schedule(8800, () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "q" }));
    });
    schedule(10800, () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "e" }));
    });

    // ACT 3 (13.2s): Playbook Studio + Auto-Build Counter-Strat + Live 3D Execute + Auto-Play!
    schedule(13200, () => {
      clickLeftRailStudio(/^playbook$/i);
      setAutoDirector({ active: true, step: "ACT 3 / 5 // A* PLAYBOOK 3D EXECUTE ENGINE" });
      playSfx("radar");
      speakDirectorLine("Switching to Play-book Studio. Computing A-star corridor paths and launching three-D spatial execution.");
    });
    schedule(14400, () => {
      const btnAuto = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => /auto-build/i.test(b.textContent || ""));
      (btnAuto as HTMLElement | undefined)?.click();
    });
    schedule(15600, () => {
      const btn3dExec = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => /3d execute/i.test(b.textContent || ""));
      if (btn3dExec && btn3dExec.getAttribute("aria-pressed") !== "true" && !/on/i.test(btn3dExec.textContent || "")) {
        (btn3dExec as HTMLElement).click();
      }
    });
    schedule(16600, () => {
      const playBtn = Array.from(document.querySelectorAll<HTMLElement>(".playbook-studio button")).find((b) =>
        /^▶$|^play$/i.test((b.textContent || "").trim()) || /play/i.test(b.getAttribute("aria-label") || ""),
      );
      (playBtn as HTMLElement | undefined)?.click();
    });

    // ACT 4 (21.5s): VCT Map Veto Draft Simulator
    schedule(21500, () => {
      // mirrorGuardAct4: guarantee distinct VCT opponent before launching Veto Lab
      setOpponentTeam((prev: string) => {
        const curTeam = (selectedTeam || "Cloud9").trim().toLowerCase();
        if (!prev || prev.trim().toLowerCase() === curTeam || prev.trim().toLowerCase() === "solo") {
          return curTeam === "nrg" ? "G2 Esports" : "NRG";
        }
        return prev;
      });
      clickLeftRailStudio(/^veto$/i);
      setAutoDirector({ active: true, step: "ACT 4 / 5 // VCT MAP VETO SIMULATOR" });
      playSfx("ban");
      speakDirectorLine("Simulating V C T championship map veto drafts backed by historical grid win rates.");
      schedule(22600, () => {
        const draftBtn = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) =>
          /auto-draft/i.test(b.textContent || ""),
        );
        (draftBtn as HTMLElement | undefined)?.click();
      });
    });

    // ACT 5 (26s): Zero-Hallucination Provenance Audit Seal
    schedule(26000, () => {
      setProvenanceOpen(true);
      setAutoDirector({ active: true, step: "ACT 5 / 5 // ZERO-HALLUCINATION PROVENANCE SEAL" });
      playSfx("ai");
      const kills = indexedTelemetry?.kills.toLocaleString("en-US");
      const casts = indexedTelemetry?.abilityCasts.toLocaleString("en-US");
      const responseTime = indexedTelemetry?.responseMs;
      speakDirectorLine(
        `Verified SQLite telemetry: ${kills ?? "indexed"} kill vectors and ${casts ?? "indexed"} ability casts. ` +
        `${responseTime != null ? `Latest SQLite response, ${responseTime} milliseconds. ` : ""}` +
        "Three-D spatial execution. Ay-jis Nine showcase complete.",
      );
    });

    schedule(32000, () => {
      setProvenanceOpen(false);
      stopAutoDirector();
    });
  }

  useEffect(() => {
    const onDrawerAndEsc = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.target instanceof Node && studioMenuRef.current?.contains(e.target)) return;
      if (e.key === "Tab") {
        e.preventDefault();
        setDrawerCollapsed((v) => !v);
        playSfx("tick");
      } else if (e.key === "Escape" && autoDirector.active) {
        stopAutoDirector();
      }
    };
    window.addEventListener("keydown", onDrawerAndEsc);
    return () => window.removeEventListener("keydown", onDrawerAndEsc);
  }, [autoDirector.active]);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [latencyHistory, setLatencyHistory] = useState<number[]>([]);


  function handleVoiceCommand(spoken: string): string {
    const q = spoken.toLowerCase();
    // Voice-to-3D-Strat: One spoken sentence builds + executes a 3D counter-strat live!
    if (/(build|create|generate|counter|anti-op|strat)/.test(q) && /(3d|strat|playbook|execute|counter|op)/.test(q)) {
      const mapsList = ["Ascent", "Abyss", "Bind", "Haven", "Icebox", "Lotus", "Pearl", "Split", "Sunset", "Breeze", "Fracture"];
      const hitMap = mapsList.find((m) => q.includes(m.toLowerCase()));
      if (hitMap) setSelectedMap(hitMap);
      clickLeftRailStudio(/^playbook$/i);
      window.setTimeout(() => {
        const btnAuto = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => /auto-build/i.test(b.textContent || ""));
        (btnAuto as HTMLElement | undefined)?.click();
      }, 420);
      window.setTimeout(() => {
        const btn3dExec = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => /3d execute/i.test(b.textContent || ""));
        if (btn3dExec && btn3dExec.getAttribute("aria-pressed") !== "true") (btn3dExec as HTMLElement).click();
      }, 980);
      window.setTimeout(() => {
        const playBtn = Array.from(document.querySelectorAll<HTMLElement>(".playbook-studio button")).find((b) =>
          /^▶$|^play$/i.test((b.textContent || "").trim()) || /play/i.test(b.getAttribute("aria-label") || ""),
        );
        (playBtn as HTMLElement | undefined)?.click();
      }, 1450);
      return `Synthesizing anti-Operator counter-strat${hitMap ? ` on ${hitMap}` : ""} and launching live 3D Playbook Execution.`;
    }
    if (/provenance|sqlite|latency|audit|proof/.test(q)) {
      setProvenanceOpen(true);
      return "Opening AEGIS-9 Engineering Provenance and SQLite verification seal.";
    }
    if (/4k|cast|present|broadcast/.test(q)) {
      setCastMode((v) => !v);
      return "Toggling 4K Cast esports presentation mode.";
    }
    if (/3d|holo|arena/.test(q) && !/(ascent|abyss|bind|haven|icebox|lotus|pearl|split|sunset)/.test(q)) {
      const btn = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) =>
        /3d holo/i.test(b.textContent || ""),
      );
      (btn as HTMLElement | undefined)?.click();
      return "Toggling 3D Architectural Hologram Arena.";
    }
    
    const mapHits = ["Ascent", "Abyss", "Bind", "Haven", "Icebox", "Lotus", "Pearl", "Split", "Sunset", "Breeze", "Fracture"];
    const matchedMap = mapHits.find((m) => q.includes(m.toLowerCase()));
    if (matchedMap) {
      setSelectedMap(matchedMap);
      
      if (/3d|holo|arena/.test(q)) {
        window.setTimeout(() => {
          const btn = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) =>
            /3d holo/i.test(b.textContent || ""),
          );
          if (btn && !btn.classList.contains("selected")) (btn as HTMLElement).click();
        }, 260);
        return `Loading ${matchedMap} in 3D Architectural Hologram Arena.`;
      }
      return `Switching tactical telemetry to ${matchedMap}.`;
    }
    
    return `Command received: ${spoken}. AEGIS-9 systems standing by.`;
  }

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "c") {
        setCastMode((v) => !v);
        playSfx("radar");
        return;
      }
      if (e.key.toLowerCase() === "p") {
        setProvenanceOpen((v) => !v);
        playSfx("tick");
        return;
      }
      
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);
  const [sfxOn, setSfxOn] = useState(true);
  const [view25D, setView25D] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [spotlightCallout, setSpotlightCallout] = useState<string | null>(null);
  const [apiLatencyMs, setApiLatencyMs] = useState<number | null>(null);
  const [sqliteSizeMb, setSqliteSizeMb] = useState<number | null>(null);
  const [indexedTelemetry, setIndexedTelemetry] = useState<{
    series: number;
    rounds: number;
    kills: number;
    abilityCasts: number;
    responseMs: number;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE_URL}/api/provenance`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: {
        db_size_mb?: unknown;
        counts?: { series?: unknown; rounds?: unknown; kills?: unknown; ability_casts?: unknown };
        response_ms?: unknown;
      } | null) => {
        const responseMs = typeof payload?.response_ms === "number" ? payload.response_ms : 0;
        if (typeof payload?.db_size_mb === "number" && Number.isFinite(payload.db_size_mb)) {
          setSqliteSizeMb(payload.db_size_mb);
        }
        const counts = payload?.counts;
        if (
          typeof counts?.series === "number" && typeof counts.rounds === "number" &&
          typeof counts.kills === "number" && typeof counts.ability_casts === "number"
        ) {
          setIndexedTelemetry({
            series: counts.series,
            rounds: counts.rounds,
            kills: counts.kills,
            abilityCasts: counts.ability_casts,
            responseMs,
          });
        }
        if (typeof payload?.response_ms === "number" && Number.isFinite(payload.response_ms)) {
          setApiLatencyMs(payload.response_ms);
        }
      })
      .catch(() => {
        // Keep the live indicator usable when provenance is unavailable.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (typeof apiLatencyMs === "number" && Number.isFinite(apiLatencyMs)) {
      const id = window.requestAnimationFrame(() => {
        setLatencyHistory((prev) => [...prev.slice(-17), apiLatencyMs]);
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [apiLatencyMs]);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [analyticsLoadedKey, setAnalyticsLoadedKey] = useState("");
  const [matchupLoadedKey, setMatchupLoadedKey] = useState("");
  const [apiConnected, setApiConnected] = useState(false);
  const playersLoading = studioMode === "players" && apiConnected && !playersLoaded;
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
    Promise.all([
      getTeams(),
      getMaps(),
      getSeries(),
      getFeaturedMatchups(12),
      getRiotAssets().catch(() => null),
    ])
      .then(([teamResponse, mapResponse, seriesResponse, featuredResponse, assetsResponse]) => {
        if (!active) return;
        setTeams(teamResponse.teams);
        setMaps(mapResponse.maps);
        setSeries(seriesResponse.series);
        setFeaturedMatchups(featuredResponse.matchups);
        if (assetsResponse) setRiotAssets(assetsResponse);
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
        setApiError(error instanceof Error ? error.message : "Unable to load the AEGIS-9 API.");
      })
      .finally(() => {
        if (active) setBootstrapLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getPlayersProfile({ limit: 50 })
      .then((res) => {
        if (active) {
          setPlayersList(res.players);
          setPlayersLoaded(true);
        }
      })
      .catch(() => {
        if (active) setPlayersLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    applyTeamAtmosphere(selectedTeam);
  }, [selectedTeam]);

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
        if (message.includes("Cannot reach AEGIS-9 API")) setApiConnected(false);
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
      return selectedReplay;
    } catch (error) {
      setReplayError(error instanceof Error ? error.message : "Unable to load round evidence.");
      return null;
    }
  }, [maps]);

  const openCoachEvidence = useCallback(async (evidence: RoundEvidence) => {
    setStudioMode("war_room");
    setView25D(true);
    await openEvidence(evidence);
  }, [openEvidence]);

  const dropCoachCounterSmoke = useCallback(async (evidence: RoundEvidence) => {
    setStudioMode("war_room");
    setView25D(true);
    const selectedReplay = await openEvidence(evidence);
    if (!selectedReplay) return;
    const kills = selectedReplay.timeline.filter(
      (event): event is KillReplayEvent => event.type === "kill",
    );
    const hasKillOrigin = (event: KillReplayEvent) =>
      event.sightline.killer_u != null && event.sightline.killer_v != null;
    const target = kills.find((event) => event.is_sniper && hasKillOrigin(event))
      ?? kills.find(hasKillOrigin);
    if (!target || target.sightline.killer_u == null || target.sightline.killer_v == null) {
      setReplayError("3D ROUND OPENED · THIS ROUND HAS NO RECORDED KILL ORIGIN FOR A SMOKE MARKER.");
      return;
    }
    window.dispatchEvent(new CustomEvent("aegis-drop-antiop-smoke", {
      detail: { u: target.sightline.killer_u, v: target.sightline.killer_v },
    }));
  }, [openEvidence]);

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
      if ((activeIntelTab as string) === "matchup") setActiveIntelTab("operator");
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
  const activeMapAsset = findMapAsset(riotAssets, selectedMap);

  return (
    <div className={`war-room${theaterMode ? " theater-active" : ""}`} style={{ ["--map-accent" as string]: MAP_ACCENTS[selectedMap.toLowerCase()] ?? "#00aeef" }}>
      {activeMapAsset?.splash && (
        <div
          aria-hidden="true"
          className="map-splash-backdrop"
          style={{ backgroundImage: `url("${activeMapAsset.splash}")` }}
        />
      )}
      <div aria-hidden="true" className="map-splash-vignette" />

      <nav className="nav-rail" aria-label="AEGIS-9 primary navigation">
        <div className="rail-logo" title="Cloud9 AEGIS-9">C9</div>

<button
          className={`rail-btn${studioMode === "war_room" && activeIntelTab === "operator" ? " active" : ""}`}
          onClick={() => { playSfx("tick"); setStudioMode("war_room"); setActiveIntelTab("operator"); }}
          title="Operator & Sniper Profiler"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <circle cx="12" cy="12" r="7" />
            <line x1="12" y1="2" x2="12" y2="7" />
            <line x1="12" y1="17" x2="12" y2="22" />
            <line x1="2" y1="12" x2="7" y2="12" />
            <line x1="17" y1="12" x2="22" y2="12" />
          </svg>
          <span>SNIPER</span>
        </button>

        <button
          className={`rail-btn${studioMode === "war_room" && (activeIntelTab as string) === "utility" ? " active" : ""}`}
          onClick={() => { playSfx("tick"); setStudioMode("war_room"); setActiveIntelTab("utility"); }}
          title="3D Utility Intelligence"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
            <line x1="12" y1="22" x2="12" y2="12" />
            <polyline points="21 7 12 12 3 7" />
          </svg>
          <span>UTILITY</span>
        </button>

        <button
          className={`rail-btn${studioMode === "war_room" && (activeIntelTab as string) === "matchup" ? " active" : ""}${opponentTeam && (studioMode !== "war_room" || activeIntelTab !== "matchup") ? " matchup-live" : ""}`}
          onClick={() => { playSfx("tick"); setStudioMode("war_room"); setActiveIntelTab("matchup"); }}
          title="Head-to-Head Collision Matrix"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M14.5 17.5L3 6V3h3l11.5 11.5" />
            <path d="M13 19l6-6" />
            <path d="M16 16l4 4" />
            <path d="M19 21l2-2" />
          </svg>
          <span>VS</span>
        </button>

        <button
          className={`rail-btn${studioMode === "war_room" && (activeIntelTab as string) === "brief" ? " active" : ""}`}
          onClick={() => { playSfx("tick"); setStudioMode("war_room"); setActiveIntelTab("brief"); }}
          title="Stage Coach Brief"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="8" y1="13" x2="16" y2="13" />
            <line x1="8" y1="17" x2="13" y2="17" />
          </svg>
          <span>BRIEF</span>
        </button>

        <button
          className={`rail-btn${studioMode === "players" ? " active" : ""}`}
          onClick={() => { playSfx("radar"); setStudioMode("players"); }}
          title="VCT Player Dossiers & 1v1 Duel Arena"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
          <span>PLAYERS</span>
        </button>

        <button
          className={`rail-btn${studioMode === "veto" ? " active" : ""}`}
          onClick={() => { playSfx("radar"); setStudioMode("veto"); }}
          title="VCT Stage Map Pick/Ban Simulator"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <line x1="3" y1="10" x2="21" y2="10" />
            <line x1="9" y1="20" x2="9" y2="10" />
          </svg>
          <span>VETO</span>
        </button>

        <button
          className={`rail-btn${studioMode === "highlights" ? " active" : ""}`}
          onClick={() => { playSfx("radar"); setStudioMode("highlights"); }}
          title="Auto-Mined 4K / Operator / Eco Upset Cinema Vault"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <polygon points="5 3 19 12 5 21 5 3" />
          </svg>
          <span>CLIPS</span>
        </button>

        <button
          className={`rail-btn${studioMode === "playbook" ? " active" : ""}`}
          onClick={() => { playSfx("radar"); setStudioMode("playbook"); }}
          title="Interactive 5v5 Playbook Strat Simulator & Stage PDF Studio"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <span>PLAYBOOK</span>
        </button>

        <div className="rail-spacer" />

        <button
          className={`rail-btn${theaterMode ? " active" : ""}`}
          onClick={() => setTheaterMode((v) => !v)}
          title="Toggle Broadcast Theater Mode"
          type="button"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
          </svg>
          <span>CAST</span>
        </button>
      </nav>

      <div className="cockpit-shell">
        <header className="masthead masthead-grid">
          <div className="masthead-brand-zone">
            <div className="brand-copy">
              <span>AEGIS-9 <i>{"//"}</i> GRID TELEMETRY</span>
              <strong>
                {studioMode === "players" ? "CHAMPIONS PLAYERS" : studioMode === "playbook" ? `${(selectedMap || "VCT").toUpperCase()} PLAYBOOK` : studioMode === "veto" ? "MAP VETO LAB" : studioMode === "highlights" ? "HIGHLIGHTS" : (studioMode as string) === "brief" ? "COACHING MATCH BRIEF" : (studioMode as string) === "utility" ? `${(selectedMap || "VCT").toUpperCase()} UTILITY ENGINE` : (studioMode as string) === "matchup" ? `${(selectedMap || "VCT").toUpperCase()} MATCHUP RADAR` : `${(selectedMap || "VCT").toUpperCase()} WAR ROOM`}
              </strong>
            </div>
            {studioMode === "players" && inspectedPlayer && (
              <div aria-live="polite" className="masthead-player-context">
                <span>SCOUTING</span>
                <strong>{inspectedPlayer.player.toUpperCase()}</strong>
                <small>{inspectedPlayer.team.toUpperCase()}</small>
              </div>
            )}
          </div>

          <div className="masthead-matchup-zone">
            <div
              aria-label={opponentTeam ? `${selectedTeam} versus ${opponentTeam}` : `${selectedTeam || "VCT"} solo view`}
              className="masthead-matchup-tag"
              title={opponentTeam ? `${selectedTeam} vs ${opponentTeam}` : `${selectedTeam || "VCT"} · solo`}
            >
              <span style={{ color: "#38bdf8" }}>{teamMonogram(selectedTeam || "VCT")}</span>
              {opponentTeam ? (
                <>
                  <span className="masthead-matchup-vs">vs</span>
                  <span style={{ color: "#ff707d" }}>{teamMonogram(opponentTeam)}</span>
                </>
              ) : (
                <span className="masthead-matchup-solo">· SOLO</span>
              )}
            </div>
          </div>

          <div className="masthead-right">
            <button
              aria-label={apiConnected ? "API live; open SQLite provenance" : bootstrapLoading ? "API linking" : "API offline"}
              className="masthead-live-button live-indicator"
              onClick={() => { playSfx("radar"); setProvenanceOpen(true); }}
              title={`SQLITE ${sqliteSizeMb !== null ? `${sqliteSizeMb.toFixed(1)} MB` : "SIZE UNAVAILABLE"} · ${riotAssets?.counts.agents ?? "—"}A · ${riotAssets?.counts.weapons ?? "—"}W${apiLatencyMs !== null ? ` · API ${apiLatencyMs.toFixed(1)} ms` : ""} · Open provenance`}
              type="button"
            >
              <span className={apiConnected ? "status-light online" : "status-light"} />
              <span>{apiConnected ? "LIVE" : bootstrapLoading ? "LINKING" : "OFFLINE"}</span>
            </button>
            <button
              className="aegis-timeout-trigger-btn"
              onClick={() => setTimeoutRoomOpen(true)}
              title="Open 60-Second VCT Tactical Timeout Room (SQLite + Gemini 2.5 Flash)"
              type="button"
            >
              &#9201; 60s TIMEOUT
            </button>
            <button
              className="aegis-backtest-trigger-btn"
              onClick={() => setBacktestOpen(true)}
              title="Open leakage-free held-out match backtest proof"
              type="button"
            >
              ✓ BACKTEST PROOF
            </button>
            <button
              aria-pressed={autoDirector.active}
              className={`aegis-director-btn${autoDirector.active ? " active" : ""}`}
              onClick={startAutoDirector}
              title="Run 1-Click Choreographed VCT Broadcast Showcase (Press ESC to stop)"
              type="button"
            >
              {autoDirector.active ? "■ STOP TOUR" : "▶ AUTO-DIRECTOR"}
            </button>
            <div className="masthead-studio" ref={studioMenuRef}>
              <button
                aria-controls="masthead-studio-menu"
                aria-expanded={studioMenuOpen}
                aria-haspopup="true"
                className={`masthead-studio-trigger${studioMenuOpen ? " active" : ""}`}
                onClick={() => setStudioMenuOpen((open) => !open)}
                ref={studioMenuButtonRef}
                type="button"
              >
                <span>⚙ STUDIO</span><span aria-hidden="true">▾</span>
              </button>
              {studioMenuOpen && (
                <div aria-label="Studio controls" className="masthead-studio-menu" id="masthead-studio-menu">
                  <button
                    aria-pressed={sfxOn}
                    className="masthead-studio-toggle"
                    onClick={() => {
                      const next = !sfxOn;
                      setSfxOn(next);
                      setSfxEnabled(next);
                      if (next) playSfx("tick");
                    }}
                    title="Toggle subtle Web Audio broadcast micro-SFX"
                    type="button"
                  >
                    <span>SFX</span><span>{sfxOn ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    aria-pressed={castMode}
                    className="masthead-studio-toggle"
                    onClick={() => { playSfx("radar"); setCastMode((value) => !value); }}
                    title="Toggle 4K Cast Esports Presentation Mode [Hotkey: C]"
                    type="button"
                  >
                    <span>4K CAST</span><span>{castMode ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    aria-pressed={drawerCollapsed}
                    className="masthead-studio-toggle"
                    onClick={() => { playSfx("tick"); setDrawerCollapsed((value) => !value); }}
                    title="Expand the 3D War Room to full width or restore the intel drawer [Hotkey: TAB]"
                    type="button"
                  >
                    <span>FULL 3D</span><span>{drawerCollapsed ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    aria-pressed={isFullscreen}
                    className="masthead-studio-toggle"
                    onClick={toggleBrowserFullscreen}
                    title="Toggle true edge-to-edge stage fullscreen [Hotkey: F]"
                    type="button"
                  >
                    <span>STAGE HD</span><span>{isFullscreen ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    aria-pressed={theaterMode}
                    className="masthead-studio-toggle"
                    onClick={() => setTheaterMode((value) => !value)}
                    title="Toggle Broadcast Theater Mode"
                    type="button"
                  >
                    <span>THEATER</span><span>{theaterMode ? "ON" : "OFF"}</span>
                  </button>
                  <button
                    aria-pressed={compactHud}
                    className="masthead-studio-toggle"
                    onClick={() => { playSfx("tick"); setCompactHud((value) => !value); }}
                    title={compactHud ? "Show the metric ribbon" : "Hide the metric ribbon"}
                    type="button"
                  >
                    <span>HIDE</span><span>{compactHud ? "ON" : "OFF"}</span>
                  </button>
                  <div className="masthead-studio-voice">
                    <AegisVoiceOrb onExecuteCommand={handleVoiceCommand} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="war-room-main">
          {studioMode === "players" ? (
            <PlayerDossierLab
              activeTeam={selectedTeam}
              activeOpponentTeam={opponentTeam}
              loading={playersLoading}
              onDeployToWarRoom={(teamName, mapName) => {
                setSelectedTeam(teamName);
                setReplay(null);
                setOpponentTeam("");
                if (mapName) setSelectedMap(mapName);
                setStudioMode("war_room");
              }}
              onInspectPlayer={handleInspectPlayer}
              onWatchHighlight={(ev) => {
                setStudioMode("war_room");
                void openEvidence(ev);
              }}
              players={playersList}
              riotAssets={riotAssets}
            />
          ) : studioMode === "veto" ? (
            <VetoLab
              defaultTeamA={selectedTeam}
              defaultTeamB={opponentTeam}
              onScoutMatchup={(tA, tB, mapName) => {
                const canonical = maps.find((m) => m.name.toLowerCase() === mapName.toLowerCase())?.name ?? mapName;
                setSelectedTeam(tA);
                setOpponentTeam(tB);
                setSelectedMap(canonical);
                setReplay(null);
                setActiveIntelTab("matchup");
                setStudioMode("war_room");
              }}
              riotAssets={riotAssets}
              teams={teams}
            />
          ) : studioMode === "highlights" ? (
            <HighlightsVault
              onWatchReplay={(ev, teamHint) => {
                if (teamHint) setSelectedTeam(teamHint);
                setStudioMode("war_room");
                void openEvidence(ev);
              }}
              riotAssets={riotAssets}
              teams={teams}
            />
          ) : studioMode === "playbook" ? (
            <PlaybookStudio
              maps={maps}
              onSelectMap={(mapName) => {
                const canonical = maps.find((m) => m.name.toLowerCase() === mapName.toLowerCase())?.name ?? mapName;
                setSelectedMap(canonical);
              }}
              operatorData={operatorData}
              riotAssets={riotAssets}
              selectedMap={selectedMap}
              opponentTeam={opponentTeam}
              selectedTeam={selectedTeam}
              teams={teams}
            />
          ) : (
            <>
          <CommandBar
            apiConnected={apiConnected}
            clockBucket={clockBucket}
            economyTier={economyTier}
            ingestedMapRounds={ingestedMapRounds}
            maps={maps}
            onClockChange={setClockBucket}
            onEconomyChange={setEconomyTier}
            onEvidenceSelect={openCoachEvidence}
            onCounterSmokeDrop={dropCoachCounterSmoke}
            onMapChange={handleSelectMap}
            onOpponentChange={handleOpponentChange}
            onSideChange={setSide}
            onSwapTeams={handleSwapTeams}
            onTeamChange={handleTeamChange}
            onVoiceAction={(action) => {
              if (action === "toggle_25d") setView25D((v) => !v);
              if (action === "toggle_heatmap") setShowHeatmap((v) => !v);
            }}
            opponentTeam={opponentTeam}
            riotAssets={riotAssets}
            selectedMap={selectedMap}
            selectedTeam={selectedTeam}
            side={side}
            teams={teams}
          />

          {!theaterMode && !compactHud && (
            <section data-aegis-replay-hide="true" className="metric-ticker" aria-label="Current sample telemetry ribbon">
              <div className="ticker-cell accent">
                <div data-aegis-replay-hide="true" className="ticker-left">
                  <span>OPERATOR SAMPLE</span>
                  <i>{operatorData?.sample_matches ?? "—"}M · {operatorData?.confidence_label.replace("_", " ") ?? "NO SAMPLE"}</i>
                </div>
                <strong><AnimatedNumber value={operatorData?.sample_rounds} /></strong>
              </div>
              <div className="ticker-cell hot">
                <div className="ticker-left">
                  <span>SNIPER K/D</span>
                  <i>{operatorData?.sniper_rates.kill_rounds ?? "—"}/{operatorData?.sample_rounds ?? "—"} KILL ROUNDS</i>
                </div>
                <strong><AnimatedNumber decimals={2} value={operatorData?.sniper_rates.kill_death_ratio} /></strong>
              </div>
              <div className="ticker-cell">
                <div className="ticker-left">
                  <span>
                    UTILITY CASTS
                    {utilityScopeFiltered && <small style={{ color: "#f59e0b" }}>MAP/SIDE</small>}
                  </span>
                  <i>{utilityData?.sample_rounds ?? "—"}R · {utilityData?.sample_matches ?? "—"}M</i>
                </div>
                <strong><AnimatedNumber value={utilityData?.cast_count} /></strong>
              </div>
              <div className="ticker-cell">
                <div className="ticker-left">
                  <span>{opponentTeam ? "COLLISION LANES" : "COUNTER CALLS"}</span>
                  <i>
                    {opponentTeam
                      ? `${activeMatchupData?.head_to_head.rounds_played ?? 0} H2H · ${activeMatchupData?.exploit_lanes.length ?? 0} EXPLOITS`
                      : `${ingestedEntries.length}/${maps.length || "—"} MAPS INDEXED`}
                  </i>
                </div>
                <strong>
                  <AnimatedNumber
                    value={opponentTeam ? activeMatchupData?.collision_zones.length : briefData?.counter_strats.length}
                  />
                </strong>
              </div>
              <div className="ticker-cell">
                <div className="ticker-left">
                  <span>SERIES INDEXED</span>
                  <i>{apiError ? apiError : (selectedTeam || "AWAITING TEAM")}</i>
                </div>
                <strong><AnimatedNumber padZero value={series.length} /></strong>
              </div>
            </section>
          )}

          <div
            className={`war-room-grid aegis-main-grid intel-layout-${intelLayoutMode}`}
            data-aegis-workspace="true"
          >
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
                riotAssets={riotAssets}
                spotlightCallout={spotlightCallout}
                showHeatmap={showHeatmap}
                onToggleHeatmap={() => setShowHeatmap((v) => !v)}
                view25D={view25D}
                onToggle25D={() => setView25D((v) => !v)}
                onEnableFog2D={() => setView25D(false)}
                selectedTeam={selectedTeam}
                opponentTeam={opponentTeam}
                scoutingTeam={activeMatchupData ? opponentTeam : selectedTeam}
                side={side}
                theaterMode={theaterMode}
                utilityData={utilityData}
              />
              {replayError && <div className="replay-error" role="alert">ROUND EVIDENCE: {replayError}</div>}
            </div>
            {!drawerCollapsed && (
            <IntelSidebar
              activeTab={activeIntelTab}
              briefData={briefData}
              error={(activeIntelTab as string) === "matchup" ? matchupError : analyticsError}
              featuredMatchups={featuredMatchups}
              loading={(activeIntelTab as string) === "matchup" ? matchupLoading : analyticsLoading}
              matchupData={activeMatchupData}
              onEvidenceSelect={openEvidence}
              onSelectMatchup={handleSelectFeaturedMatchup}
              onSpotlightChange={setSpotlightCallout}
              onTabChange={setActiveIntelTab}
              operatorData={operatorData}
              opponentTeam={opponentTeam}
              riotAssets={riotAssets}
              mapName={selectedMap || "Ascent"}
              teamName={selectedTeam || "Cloud9"}
              layoutMode={intelLayoutMode}
              onLayoutModeChange={setIntelLayoutMode}
              utilityData={utilityData}
            />
          )}
          </div>
            </>
          )}
        </main>
      </div>
    
      {autoDirector.active && (
        <div className="aegis-director-banner" role="status">
          <span className="dir-dot" />
          <strong>AUTO-DIRECTOR LIVE</strong>
          <span>{autoDirector.step}</span>
          <button onClick={stopAutoDirector} type="button">STOP [ESC]</button>
        </div>
      )}
      <AegisBootIntro
        abilityCastCount={indexedTelemetry?.abilityCasts}
        killVectorCount={indexedTelemetry?.kills}
      />
      {slashNonce > 0 && <div aria-hidden="true" className="aegis-studio-slash" key={slashNonce} />}
      <ProvenanceModal
        latencyHistory={latencyHistory}
        latestLatencyMs={apiLatencyMs}
        onClose={() => setProvenanceOpen(false)}
        open={provenanceOpen}
      />
      {castMode && (
        <div aria-label="AEGIS-9 4K Broadcast Lower-Third Ticker" className="aegis-cast-ticker">
          <span className="cast-live-pill">&#9679; AEGIS-9 // 4K CAST</span>
          <div className="cast-marquee-track">
            <div className="cast-marquee-content">
              <span>CLOUD9 VCT TACTICAL OS &middot; OFFICIAL GRID TELEMETRY</span>
              <span>
                {indexedTelemetry
                  ? `${indexedTelemetry.series.toLocaleString("en-US")} VCT SERIES · ${indexedTelemetry.rounds.toLocaleString("en-US")} ROUNDS · ${indexedTelemetry.kills.toLocaleString("en-US")} KILL VECTORS · ${indexedTelemetry.abilityCasts.toLocaleString("en-US")} ABILITY CASTS`
                  : "SQLITE TELEMETRY COUNTS LOADING"}
              </span>
              <span>ZERO-HALLUCINATION SQLITE COMPOSITE ENGINE + GEMINI 2.5 FLASH VISION</span>
              <span>HOTKEYS: [1-8] STUDIOS &middot; [V] VOICE OS &middot; [P] PROVENANCE SEAL &middot; [C] EXIT 4K CAST</span>
            </div>
          </div>
        </div>
      )}
    
      <VctTimeoutRoom
        mapName={String(selectedMap || "Ascent")}
        onClose={() => setTimeoutRoomOpen(false)}
        open={timeoutRoomOpen}
        opponent={String(opponentTeam || "G2 Esports")}
        team={String(selectedTeam || "Cloud9")}
      />
      <BacktestModal
        mapName={String(selectedMap || "Ascent")}
        onClose={() => setBacktestOpen(false)}
        open={backtestOpen}
        team={String(selectedTeam || "Cloud9")}
      />
    </div>
  );
}
