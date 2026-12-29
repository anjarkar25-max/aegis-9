"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
  deletePlaybook,
  getPlaybooks,
  postAutoBuildPlaybook,
  savePlaybook,
  type MapInfo,
  type OperatorProfile,
  type PlaybookRecord,
  type PlaybookToken,
  type PlaybookUtilityTrigger,
  type RiotAssetBundle,
} from "@/lib/api";
import { resolveAbilityCatalog, resolveAgentCatalog } from "@/lib/valorantCatalog";
import { findAgentAsset } from "@/lib/assets";
import { exportStageBinderPdf } from "@/lib/pdfExport";
import { playSfx } from "@/lib/sfx";
import HoloArena3D from "@/components/HoloArena3D";
import {
  buildWalkableGridFromImage,
  computeCounterfactualSurvival,
  findCorridorPath,
  routeTokensThroughCorridors,
  snapUvToWalkable,
  type WalkableGrid,
} from "@/lib/pathfinding";

interface PlaybookStudioProps {
  maps: MapInfo[];
  teams: string[];
  selectedMap: string;
  selectedTeam: string;
  opponentTeam?: string;
  operatorData: OperatorProfile | null;
  riotAssets: RiotAssetBundle | null;
  onSelectMap: (mapName: string) => void;
}

type SimTool = "move" | "waypoint" | "smoke" | "flash" | "recon";

const UTILITY_ABILITY: Record<PlaybookUtilityTrigger["kind"], { icon: string; glyph: string; color: string }> = {
  smoke: { icon: resolveAbilityCatalog("Dark Cover", "Omen").abilityIcon, glyph: "◉", color: "#c084fc" },
  flash: { icon: resolveAbilityCatalog("FLASH/drive", "KAY/O").abilityIcon, glyph: "✦", color: "#fbbf24" },
  recon: { icon: resolveAbilityCatalog("Recon Bolt", "Sova").abilityIcon, glyph: "⌖", color: "#38bdf8" },
};

const AGENT_POOL = [
  "Jett",
  "Neon",
  "Raze",
  "Omen",
  "Astra",
  "Viper",
  "Sova",
  "Breach",
  "Fade",
  "Tejo",
  "KAY/O",
  "Killjoy",
  "Cypher",
  "Vyse",
];

const SIM_DURATION = 16.0;
const SMOKE_RADIUS_UV = 0.052;
const VISION_RANGE_UV = 0.21;

function createDefaultTokens(): PlaybookToken[] {
  return [
    { id: "a1", team: "attack", agent: "Jett", label: "ENTRY", u: 0.28, v: 0.78, waypoints: [{ t: 4.0, u: 0.29, v: 0.50 }, { t: 7.8, u: 0.34, v: 0.30 }] },
    { id: "a2", team: "attack", agent: "Omen", label: "SMOKE", u: 0.34, v: 0.82, waypoints: [{ t: 5.0, u: 0.35, v: 0.56 }, { t: 9.2, u: 0.40, v: 0.38 }] },
    { id: "a3", team: "attack", agent: "Sova", label: "RECON", u: 0.23, v: 0.83, waypoints: [{ t: 5.5, u: 0.25, v: 0.60 }, { t: 9.8, u: 0.27, v: 0.42 }] },
    { id: "a4", team: "attack", agent: "Breach", label: "FLASH", u: 0.44, v: 0.74, waypoints: [{ t: 4.8, u: 0.44, v: 0.48 }, { t: 8.8, u: 0.42, v: 0.33 }] },
    { id: "a5", team: "attack", agent: "Killjoy", label: "LURK", u: 0.66, v: 0.76, waypoints: [{ t: 6.2, u: 0.58, v: 0.56 }, { t: 11.0, u: 0.50, v: 0.42 }] },
    { id: "d1", team: "defense", agent: "Jett", label: "OP", u: 0.38, v: 0.24, waypoints: [{ t: 6.8, u: 0.46, v: 0.22 }] },
    { id: "d2", team: "defense", agent: "Omen", label: "MID", u: 0.48, v: 0.36, waypoints: [{ t: 5.4, u: 0.44, v: 0.29 }] },
    { id: "d3", team: "defense", agent: "Sova", label: "SITE A", u: 0.26, v: 0.30, waypoints: [{ t: 7.4, u: 0.33, v: 0.24 }] },
    { id: "d4", team: "defense", agent: "Cypher", label: "SITE B", u: 0.74, v: 0.32, waypoints: [{ t: 9.2, u: 0.58, v: 0.26 }] },
    { id: "d5", team: "defense", agent: "Vyse", label: "ANCHOR", u: 0.62, v: 0.40, waypoints: [{ t: 8.2, u: 0.50, v: 0.33 }] },
  ] as PlaybookToken[];
}

function createDefaultTriggers(): PlaybookUtilityTrigger[] {
  return [
    { id: "u1", kind: "smoke", u: 0.40, v: 0.26, time: 2.2, label: "Heaven Smoke" },
    { id: "u2", kind: "smoke", u: 0.44, v: 0.36, time: 2.8, label: "Connector Smoke" },
    { id: "u3", kind: "flash", u: 0.31, v: 0.34, time: 4.5, label: "Entry Pop-Flash" },
  ];
}

function evalTokenPosition(token: PlaybookToken, t: number): { u: number; v: number; angle: number } {
  const pts = [{ t: 0, u: token.u, v: token.v }, ...[...token.waypoints].sort((a, b) => a.t - b.t)];
  const defaultAngle = token.team === "attack" ? -Math.PI / 2 : Math.PI / 2;

  if (pts.length === 1 || t <= 0) {
    const next = pts[1];
    const angle = next ? Math.atan2(next.v - pts[0].v, next.u - pts[0].u) : defaultAngle;
    return { u: pts[0].u, v: pts[0].v, angle };
  }

  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (t <= curr.t) {
      const span = Math.max(0.05, curr.t - prev.t);
      const frac = Math.max(0, Math.min(1, (t - prev.t) / span));
      const u = prev.u + (curr.u - prev.u) * frac;
      const v = prev.v + (curr.v - prev.v) * frac;
      const angle = Math.atan2(curr.v - prev.v, curr.u - prev.u);
      return { u, v, angle };
    }
  }

  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  return { u: last.u, v: last.v, angle: Math.atan2(last.v - prev.v, last.u - prev.u) };
}

function getSeparatedTokenPositions(
  tokens: PlaybookToken[],
  time: number,
  rect: { x: number; y: number; width: number; height: number },
) {
  const points = tokens.map((token, index) => {
    const position = evalTokenPosition(token, time);
    return {
      id: token.id,
      index,
      angle: position.angle,
      x: rect.x + position.u * rect.width,
      y: rect.y + position.v * rect.height,
    };
  });
  const minDistance = 28;
  const clamp = (point: typeof points[number]) => {
    point.x = Math.max(rect.x + 15, Math.min(rect.x + rect.width - 15, point.x));
    point.y = Math.max(rect.y + 15, Math.min(rect.y + rect.height - 15, point.y));
  };

  for (let pass = 0; pass < 8; pass += 1) {
    let moved = false;
    for (let first = 0; first < points.length; first += 1) {
      for (let second = first + 1; second < points.length; second += 1) {
        const a = points[first];
        const b = points[second];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= minDistance) continue;
        const angle = distance > 0.001 ? Math.atan2(dy, dx) : (a.index + b.index + 1) * 0.73;
        const push = (minDistance - distance) * 0.5;
        const offsetX = Math.cos(angle) * push;
        const offsetY = Math.sin(angle) * push;
        a.x -= offsetX;
        a.y -= offsetY;
        b.x += offsetX;
        b.y += offsetY;
        clamp(a);
        clamp(b);
        moved = true;
      }
    }
    if (!moved) break;
  }

  return new Map(points.map(({ id, x, y, angle }) => [id, { x, y, angle }]));
}

function rayCircleDist(ox: number, oy: number, dx: number, dy: number, cx: number, cy: number, r: number): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / 2;
  const t2 = (-b + sq) / 2;
  if (t1 >= 0) return t1;
  if (t2 >= 0) return 0;
  return null;
}


const PLAYBOOK_FACE_CACHE = new Map<string, HTMLImageElement>();
function getPlaybookFaceImg(agentName: string, onLoadRedraw?: () => void): HTMLImageElement | null {
  const cat = resolveAgentCatalog(agentName);
  const existing = PLAYBOOK_FACE_CACHE.get(cat.key);
  if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;
  if (typeof window === "undefined") return null;
  const img = new window.Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  img.onload = () => onLoadRedraw?.();
  img.src = cat.faceCard;
  PLAYBOOK_FACE_CACHE.set(cat.key, img);
  return null;
}

export default function PlaybookStudio({
  maps,
  teams,
  selectedMap,
  selectedTeam,
  opponentTeam = "",
  operatorData,
  riotAssets,
  onSelectMap,
}: PlaybookStudioProps) {
  const [vaultState, setVaultState] = useState<{ loaded: boolean; items: PlaybookRecord[] }>({
    loaded: false,
    items: [],
  });
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const [playName, setPlayName] = useState("");
  const [playNameEdited, setPlayNameEdited] = useState(false);
  const [playTeam, setPlayTeam] = useState(selectedTeam || teams[0] || "Cloud9");
  const [playOpp, setPlayOpp] = useState(opponentTeam || "");
  const [autoBuilding, setAutoBuilding] = useState(false);
  const [playSide, setPlaySide] = useState<"attack" | "defense">("attack");
  const [notes, setNotes] = useState(
    "Smoke Op holds at 02.2s, pop-flash entry choke at 04.5s, double-swing site with trade spacing.",
  );
  const [tokens, setTokens] = useState<PlaybookToken[]>(() => createDefaultTokens());
  const [triggers, setTriggers] = useState<PlaybookUtilityTrigger[]>(() => createDefaultTriggers());
  const [selectedTokenId, setSelectedTokenId] = useState<string>("a1");
  const [tool, setTool] = useState<SimTool>("move");
  const [showDangerZones, setShowDangerZones] = useState(true);
  const [showVisionCones, setShowVisionCones] = useState(true);
  const [showRoleLabels, setShowRoleLabels] = useState(false);
  const [hoveredTokenId, setHoveredTokenId] = useState<string | null>(null);
  const [wallFogEnabled, setWallFogEnabled] = useState(true);
  const [execute3D, setExecute3D] = useState(false);
  const [faceTick, setFaceTick] = useState(0);
  const [simTime, setSimTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapImgRef = useRef<HTMLImageElement | null>(null);
  const wallMaskRef = useRef<Uint8Array | null>(null);
  const walkableGridRef = useRef<WalkableGrid | null>(null);
  const iconCacheRef = useRef<Record<string, HTMLImageElement>>({});
  const rectRef = useRef({ x: 16, y: 16, width: 100, height: 100 });
  const dragTokenRef = useRef<string | null>(null);
  const simTimeRef = useRef(0);

  const activeMapInfo = useMemo(
    () => maps.find((m) => m.name.toLowerCase() === selectedMap.toLowerCase()) ?? maps[0] ?? null,
    [maps, selectedMap],
  );
  const generatedPlayName = useMemo(() => {
    const mapLabel = (activeMapInfo?.name || selectedMap || "VCT").toUpperCase();
    const opponentLabel = playOpp
      .replace(/\b(ESPORTS|GAMING|TEAM|CLUB)\b/gi, "")
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, 8)
      .toUpperCase();
    const structure = triggers.length >= 2 ? "UTILITY EXECUTE" : "COUNTER SETUP";
    return `${mapLabel} // ${opponentLabel ? `ANTI-${opponentLabel}` : "COUNTER"} ${structure}`;
  }, [activeMapInfo?.name, playOpp, selectedMap, triggers.length]);
  const displayedPlayName = !playNameEdited && !activeId ? generatedPlayName : playName;

  // Sync playbooks list from SQLite on mount
  useEffect(() => {
    let active = true;
    getPlaybooks()
      .then((res) => {
        if (!active) return;
        setVaultState({ loaded: true, items: res.playbooks });
      })
      .catch(() => {
        if (active) setVaultState((prev) => ({ ...prev, loaded: true }));
      });
    return () => {
      active = false;
    };
  }, []);

  // Load official map minimap image
  useEffect(() => {
    mapImgRef.current = null;
    const url = activeMapInfo?.display_image_url;
    if (!url) return;
    let active = true;
    const loadImg = (cors: boolean) => {
      const img = new window.Image();
      if (cors) img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!active) return;
        mapImgRef.current = img;
        try {
          const size = 160;
          const off = document.createElement("canvas");
          off.width = size;
          off.height = size;
          const octx = off.getContext("2d");
          if (octx) {
            octx.drawImage(img, 0, 0, size, size);
            const data = octx.getImageData(0, 0, size, size).data;
            const mask = new Uint8Array(size * size);
            for (let i = 0; i < size * size; i += 1) {
              const r = data[i * 4];
              const g = data[i * 4 + 1];
              const b = data[i * 4 + 2];
              const a = data[i * 4 + 3];
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              // Transparent void or high-contrast white wall border lines occlude vision rays
              mask[i] = a < 45 || lum > 192 ? 1 : 0;
            }
            wallMaskRef.current = mask;
          }
          const grid = buildWalkableGridFromImage(img, 72);
          walkableGridRef.current = grid;
          if (grid) {
            setTokens((prev) => routeTokensThroughCorridors(prev, grid));
          }
        } catch {
          wallMaskRef.current = null;
        }
      };
      img.onerror = () => {
        if (active && cors) loadImg(false);
      };
      img.src = url;
    };
    loadImg(true);
    return () => {
      active = false;
    };
  }, [activeMapInfo?.display_image_url]);

  // 60fps simulation clock driver
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prevTs = 0;
    let lastUi = 0;
    const tick = (ts: number) => {
      if (prevTs === 0) prevTs = ts;
      const dt = ((ts - prevTs) / 1000) * speed;
      prevTs = ts;
      const next = Math.min(SIM_DURATION, simTimeRef.current + dt);
      simTimeRef.current = next;
      if (ts - lastUi > 40 || next >= SIM_DURATION) {
        setSimTime(next);
        lastUi = ts;
      }
      if (next >= SIM_DURATION) {
        setPlaying(false);
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, speed]);

  const renderStateRef = useRef({
    tokens,
    triggers,
    selectedTokenId,
    hoveredTokenId,
    showRoleLabels,
    showDangerZones,
    showVisionCones,
    wallFogEnabled,
    operatorData,
    activeMapName: activeMapInfo?.name ?? "",
    riotAssets,
  });

  useEffect(() => {
    renderStateRef.current = {
      tokens,
      triggers,
      selectedTokenId,
      hoveredTokenId,
      showRoleLabels,
      showDangerZones,
      showVisionCones,
      wallFogEnabled,
      operatorData,
      activeMapName: activeMapInfo?.name ?? "",
      riotAssets,
    };
  }, [tokens, triggers, selectedTokenId, hoveredTokenId, showRoleLabels, showDangerZones, showVisionCones, wallFogEnabled, operatorData, activeMapInfo?.name, riotAssets]);

  // 60fps Simulator Canvas Renderer (with Raycast Smoke-Occluded Vision Cones!)
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let raf = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;

    const getAgentIcon = (url: string): HTMLImageElement | null => {
      const existing = iconCacheRef.current[url];
      if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.src = url;
      iconCacheRef.current[url] = img;
      return null;
    };

    const drawUtilityIcon = (kind: PlaybookUtilityTrigger["kind"], x: number, y: number) => {
      const utility = UTILITY_ABILITY[kind];
      const icon = getAgentIcon(utility.icon);
      ctx.save();
      ctx.fillStyle = "rgba(4, 9, 18, 0.94)";
      ctx.strokeStyle = utility.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (icon) {
        ctx.beginPath();
        ctx.arc(x, y, 8.5, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(icon, x - 8.5, y - 8.5, 17, 17);
      } else {
        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold 14px ui-sans-serif, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(utility.glyph, x, y + 0.5);
      }
      ctx.restore();
    };

    const drawUtilityClock = (clock: string, x: number, y: number) => {
      ctx.save();
      ctx.font = "bold 7px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const width = ctx.measureText(clock).width + 8;
      ctx.fillStyle = "rgba(4, 9, 18, 0.82)";
      ctx.fillRect(x - width / 2, y - 5, width, 10);
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(clock, x, y);
      ctx.restore();
    };

    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      dpr = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#080d17";
      ctx.fillRect(0, 0, w, h);

      const st = renderStateRef.current;
      const t = simTimeRef.current;
      const pad = 16;
      const maxW = Math.max(0, w - pad * 2);
      const maxH = Math.max(0, h - pad * 2);
      const rect = { x: pad, y: pad, width: maxW, height: maxH };

      const img = mapImgRef.current;
      if (img && img.naturalWidth > 0) {
        const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
        rect.width = img.naturalWidth * scale;
        rect.height = img.naturalHeight * scale;
        rect.x = (w - rect.width) / 2;
        rect.y = (h - rect.height) / 2;
        ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height);
        ctx.fillStyle = "rgba(7, 10, 18, 0.36)";
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
      }
      rectRef.current = rect;
      const separatedTokenPositions = getSeparatedTokenPositions(st.tokens, t, rect);

      // Subtle tactical grid
      ctx.strokeStyle = "rgba(148,163,184,0.1)";
      ctx.lineWidth = 1;
      for (let i = 0; i <= 10; i += 1) {
        const gx = rect.x + (rect.width * i) / 10;
        const gy = rect.y + (rect.height * i) / 10;
        ctx.beginPath();
        ctx.moveTo(gx, rect.y);
        ctx.lineTo(gx, rect.y + rect.height);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(rect.x, gy);
        ctx.lineTo(rect.x + rect.width, gy);
        ctx.stroke();
      }

      // Optional Real SQLite Opponent Danger Zones
      if (st.showDangerZones && st.operatorData && st.activeMapName) {
        const mapLow = st.activeMapName.toLowerCase();
        for (const zone of st.operatorData.danger_zones) {
          if (zone.map_name.toLowerCase() !== mapLow) continue;
          const zx = rect.x + zone.center.u * rect.width;
          const zy = rect.y + zone.center.v * rect.height;
          const zr = Math.max(20, Math.min(54, (zone.radius_uv || 0.05) * Math.min(rect.width, rect.height)));
          const grad = ctx.createRadialGradient(zx, zy, 2, zx, zy, zr);
          grad.addColorStop(0, "rgba(255, 70, 85, 0.38)");
          grad.addColorStop(1, "rgba(255, 70, 85, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(255, 70, 85, 0.7)";
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(zx, zy, zr * 0.72, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Active smokes, flashes & recon sonar scans at simulation clock t
      const activeSmokes = st.triggers.filter(
        (tr) => tr.kind === "smoke" && (t === 0 || (t >= tr.time && t <= tr.time + 14.0)),
      );
      const activeFlashes = st.triggers.filter(
        (tr) => tr.kind === "flash" && t >= tr.time && t <= tr.time + 1.8,
      );
      const activeRecons = st.triggers.filter(
        (tr) => tr.kind === "recon" && (t === 0 || (t >= tr.time && t <= tr.time + 3.4)),
      );

      // Draw planned waypoint tracks
      for (const tok of st.tokens) {
        const isSel = tok.id === st.selectedTokenId;
        const color = tok.team === "attack" ? "#00AEEF" : "#FF4655";
        if (tok.waypoints.length > 0) {
          const pts = [{ u: tok.u, v: tok.v }, ...[...tok.waypoints].sort((a, b) => a.t - b.t)];
          ctx.save();
          ctx.strokeStyle = color;
          ctx.globalAlpha = isSel ? 0.92 : 0.36;
          ctx.lineWidth = isSel ? 2.4 : 1.5;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = -(now * 0.02);
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const px = rect.x + pt.u * rect.width;
            const py = rect.y + pt.v * rect.height;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          ctx.setLineDash([]);

          pts.slice(1).forEach((pt, idx) => {
            const px = rect.x + pt.u * rect.width;
            const py = rect.y + pt.v * rect.height;
            ctx.fillStyle = "#070b14";
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(px, py, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.font = "bold 7.5px ui-monospace, monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(idx + 1), px, py + 0.5);
          });
          ctx.restore();
        }
      }

      // Real Map-Wall Shadowcasting + Smoke-Occluded Vision Cones (Sprint I)
      if (st.showVisionCones) {
        const mask = st.wallFogEnabled ? wallMaskRef.current : null;
        const maskSize = 160;
        for (const tok of st.tokens) {
          const pos = evalTokenPosition(tok, t);
          const blinded = activeFlashes.some(
            (fl) => Math.hypot(pos.u - fl.u, pos.v - fl.v) < 0.24 && tok.team === "defense",
          );
          if (blinded) continue;

          const halfFov = 0.46;
          const rays = 36;
          const ox = rect.x + pos.u * rect.width;
          const oy = rect.y + pos.v * rect.height;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          for (let r = 0; r <= rays; r += 1) {
            const ang = pos.angle - halfFov + (r / rays) * (halfFov * 2);
            const dx = Math.cos(ang);
            const dy = Math.sin(ang);
            let maxDist = VISION_RANGE_UV;

            for (const sm of activeSmokes) {
              const hit = rayCircleDist(pos.u, pos.v, dx, dy, sm.u, sm.v, SMOKE_RADIUS_UV);
              if (hit !== null && hit < maxDist) maxDist = hit;
            }

            if (mask) {
              const step = 0.0045;
              let seenFloor = false;
              for (let d = 0.018; d < maxDist; d += step) {
                const su = pos.u + dx * d;
                const sv = pos.v + dy * d;
                if (su <= 0.01 || su >= 0.99 || sv <= 0.01 || sv >= 0.99) {
                  maxDist = d;
                  break;
                }
                const gx = Math.min(maskSize - 1, Math.max(0, Math.floor(su * maskSize)));
                const gy = Math.min(maskSize - 1, Math.max(0, Math.floor(sv * maskSize)));
                const isWall = mask[gy * maskSize + gx] === 1;
                if (!isWall) {
                  seenFloor = true;
                } else if (seenFloor && d > 0.032) {
                  maxDist = d;
                  break;
                }
              }
            }

            const ex = rect.x + (pos.u + dx * maxDist) * rect.width;
            const ey = rect.y + (pos.v + dy * maxDist) * rect.height;
            ctx.lineTo(ex, ey);
          }
          ctx.closePath();
          const coneGrad = ctx.createRadialGradient(ox, oy, 4, ox, oy, VISION_RANGE_UV * Math.min(rect.width, rect.height));
          if (tok.team === "attack") {
            coneGrad.addColorStop(0, "rgba(0, 174, 239, 0.28)");
            coneGrad.addColorStop(1, "rgba(0, 174, 239, 0.03)");
          } else {
            coneGrad.addColorStop(0, "rgba(255, 70, 85, 0.26)");
            coneGrad.addColorStop(1, "rgba(255, 70, 85, 0.03)");
          }
          ctx.fillStyle = coneGrad;
          ctx.fill();
          ctx.restore();
        }
      }

      // Signature VALORANT Ability VFX (Swirling Void Smokes, Starburst Flashes, Sonar Recon Waves)
      for (const tr of st.triggers) {
        const ux = rect.x + tr.u * rect.width;
        const uy = rect.y + tr.v * rect.height;
        const isLive =
          t === 0 ||
          (tr.kind === "smoke"
            ? t >= tr.time && t <= tr.time + 14
            : tr.kind === "recon"
              ? t >= tr.time && t <= tr.time + 3.4
              : t >= tr.time && t <= tr.time + 1.8);

        ctx.save();
        if (tr.kind === "smoke") {
          const rPx = SMOKE_RADIUS_UV * Math.min(rect.width, rect.height);
          const spin = now * 0.0016;
          ctx.globalAlpha = isLive ? 1 : 0.24;
          const grad = ctx.createRadialGradient(ux, uy, 3, ux, uy, rPx);
          grad.addColorStop(0, "rgba(88, 28, 135, 0.52)");
          grad.addColorStop(0.55, "rgba(15, 23, 42, 0.72)");
          grad.addColorStop(0.88, "rgba(56, 189, 248, 0.34)");
          grad.addColorStop(1, "rgba(56, 189, 248, 0.02)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(ux, uy, rPx, 0, Math.PI * 2);
          ctx.fill();

          // Orbiting void vortex arcs
          ctx.strokeStyle = "rgba(192, 132, 252, 0.72)";
          ctx.lineWidth = 1.6;
          for (let k = 0; k < 3; k += 1) {
            const a0 = spin + (k * Math.PI * 2) / 3;
            ctx.beginPath();
            ctx.arc(ux, uy, rPx * 0.72, a0, a0 + 1.15);
            ctx.stroke();
          }
          ctx.strokeStyle = "#38BDF8";
          ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.arc(ux, uy, rPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          drawUtilityIcon(tr.kind, ux, uy);
          drawUtilityClock(`${tr.time.toFixed(1)}s`, ux, uy + 20);
        } else if (tr.kind === "recon") {
          ctx.globalAlpha = isLive ? 1 : 0.26;
          const rawPulse = t === 0 ? ((now * 0.00055) % 1) : t >= tr.time ? (((t - tr.time) % 1.1) / 1.1) : 0;
          const pulse = Math.max(0, Math.min(1, rawPulse));
          const maxR = 0.22 * Math.min(rect.width, rect.height);
          ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - pulse) * 0.9})`;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(ux, uy, Math.max(2, 8 + pulse * maxR), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "rgba(14, 165, 233, 0.25)";
          ctx.beginPath();
          ctx.arc(ux, uy, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#7EE0FF";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          drawUtilityIcon(tr.kind, ux, uy);
          drawUtilityClock(`${tr.time.toFixed(1)}s`, ux, uy + 19);
        } else {
          const flashPop = t >= tr.time && t <= tr.time + 1.3;
          ctx.globalAlpha = isLive ? 1 : 0.28;
          if (flashPop) {
            const p = (t - tr.time) / 1.3;
            const rays = 8;
            ctx.save();
            ctx.translate(ux, uy);
            ctx.rotate(now * 0.004);
            ctx.strokeStyle = `rgba(253, 224, 71, ${(1 - p) * 0.95})`;
            ctx.lineWidth = 2.2;
            for (let i = 0; i < rays; i += 1) {
              const a = (i * Math.PI * 2) / rays;
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
              ctx.lineTo(Math.cos(a) * (16 + p * 54), Math.sin(a) * (16 + p * 54));
              ctx.stroke();
            }
            ctx.restore();
            ctx.strokeStyle = `rgba(251, 191, 36, ${(1 - p) * 0.8})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(ux, uy, Math.max(2, 12 + Math.max(0, p) * 68), 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = "rgba(251, 191, 36, 0.38)";
          ctx.strokeStyle = "#FBBF24";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(ux, uy, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          drawUtilityIcon(tr.kind, ux, uy);
          drawUtilityClock(`${tr.time.toFixed(1)}s`, ux, uy + 19);
        }
        ctx.restore();
      }

      // Highlight Defenders caught inside active Recon Sonar Scan radius
      if (activeRecons.length > 0 && t > 0) {
        for (const tok of st.tokens) {
          if (tok.team !== "defense") continue;
          const pos = evalTokenPosition(tok, t);
          const pinged = activeRecons.some((rc) => Math.hypot(pos.u - rc.u, pos.v - rc.v) < 0.22);
          if (!pinged) continue;
          const px = rect.x + pos.u * rect.width;
          const py = rect.y + pos.v * rect.height;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(Math.PI / 4);
          ctx.strokeStyle = "#38BDF8";
          ctx.lineWidth = 2;
          ctx.strokeRect(-14, -14, 28, 28);
          ctx.restore();
        }
      }

      // Draw 10 Gliding Agent Tokens
      for (const tok of st.tokens) {
        const pos = evalTokenPosition(tok, t);
        const visualPos = separatedTokenPositions.get(tok.id);
        const px = visualPos?.x ?? rect.x + pos.u * rect.width;
        const py = visualPos?.y ?? rect.y + pos.v * rect.height;
        const isSel = tok.id === st.selectedTokenId;
        const isHovered = tok.id === st.hoveredTokenId;
        const color = tok.team === "attack" ? "#00AEEF" : "#FF4655";
        const blinded = activeFlashes.some(
          (fl) => Math.hypot(pos.u - fl.u, pos.v - fl.v) < 0.24 && tok.team === "defense",
        );

        const iconImg = getPlaybookFaceImg(tok.agent);

        ctx.save();
        if (isSel) {
          ctx.strokeStyle = "#34d399";
          ctx.lineWidth = 2.2;
          ctx.shadowColor = "#fbbf24";
          ctx.shadowBlur = 12;
          ctx.beginPath();
          ctx.arc(px, py, 17, 0, Math.PI * 2);
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
        ctx.beginPath();
        ctx.arc(px, py, 12.75, 0, Math.PI * 2);
        ctx.fillStyle = "#070b14";
        ctx.fill();

        if (iconImg) {
          ctx.beginPath();
          ctx.arc(px, py, 11.2, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(iconImg, px - 11.2, py - 11.2, 22.4, 22.4);
        } else {
          ctx.fillStyle = "#F8FAFC";
          ctx.font = "bold 8px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(tok.agent.slice(0, 2).toUpperCase(), px, py + 0.5);
        }
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, 11.65, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(3, 7, 14, 0.98)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, py, 12.75, 0, Math.PI * 2);
        ctx.strokeStyle = blinded ? "#FBBF24" : tok.team === "attack" ? "#00d8ff" : "#ff4655";
        ctx.lineWidth = 2.5;
        ctx.shadowColor = blinded ? "#FBBF24" : color;
        ctx.shadowBlur = isSel || isHovered ? 10 : 4;
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.translate(px, py);
        ctx.rotate(visualPos?.angle ?? pos.angle);
        ctx.beginPath();
        ctx.moveTo(11.5, -3.1);
        ctx.lineTo(19, 0);
        ctx.lineTo(11.5, 3.1);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.strokeStyle = "#07101c";
        ctx.lineWidth = 1;
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        if (st.showRoleLabels || isSel || isHovered) {
          ctx.save();
          ctx.font = "bold 7.5px ui-monospace, monospace";
          const tag = `${tok.agent.toUpperCase()} · ${tok.label.toUpperCase()}${blinded ? " · BLINDED" : ""}`;
          const tw = ctx.measureText(tag).width;
          ctx.fillStyle = blinded ? "rgba(120, 53, 15, 0.96)" : "rgba(4, 9, 18, 0.94)";
          ctx.strokeStyle = isSel ? "rgba(52, 211, 153, 0.78)" : "rgba(148, 163, 184, 0.48)";
          ctx.lineWidth = 1;
          ctx.fillRect(px - tw / 2 - 5, py + 17, tw + 10, 13);
          ctx.strokeRect(px - tw / 2 - 5, py + 17, tw + 10, 13);
          ctx.fillStyle = blinded ? "#FEF3C7" : "#E2E8F0";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(tag, px, py + 23.5);
          ctx.restore();
        }
      }

      raf = window.requestAnimationFrame(draw);
    };

    const obs = new ResizeObserver(resize);
    obs.observe(canvas);
    resize();
    raf = window.requestAnimationFrame(draw);
    return () => {
      obs.disconnect();
      window.cancelAnimationFrame(raf);
    };
  }, []);

  function pointerToUv(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const r = rectRef.current;
    const u = Math.max(0.02, Math.min(0.98, (x - r.x) / Math.max(1, r.width)));
    const v = Math.max(0.02, Math.min(0.98, (y - r.y) / Math.max(1, r.height)));
    return { x, y, u, v };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const { x, y, u, v } = pointerToUv(event);
    const r = rectRef.current;

    if (tool === "smoke" || tool === "flash" || tool === "recon") {
      const dropTime = simTime > 0.2 ? Number(simTime.toFixed(1)) : tool === "recon" ? 1.6 : tool === "smoke" ? 2.5 : 4.5;
      setTriggers((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          kind: tool,
          u,
          v,
          time: dropTime,
          label: tool === "smoke" ? "Tactical Smoke" : tool === "recon" ? "Recon Sonar" : "Pop-Flash",
        },
      ]);
      playSfx(tool === "smoke" ? "smoke" : tool === "recon" ? "sonar" : "tick");
      return;
    }

    if (tool === "waypoint") {
      const grid = walkableGridRef.current;
      setTokens((prev) =>
        prev.map((tok) => {
          if (tok.id !== selectedTokenId) return tok;
          const lastPt = tok.waypoints.length > 0
            ? tok.waypoints[tok.waypoints.length - 1]
            : { t: 0, u: tok.u, v: tok.v };
          const seg = findCorridorPath(lastPt.u, lastPt.v, u, v, grid);
          const span = Math.min(3.4, Math.max(0.8, SIM_DURATION - 0.5 - lastPt.t));
          const added = seg.map((pt, idx) => ({
            t: Math.min(SIM_DURATION - 0.4, Number((lastPt.t + span * ((idx + 1) / seg.length)).toFixed(2))),
            u: pt.u,
            v: pt.v,
          }));
          return { ...tok, waypoints: [...tok.waypoints, ...added] };
        }),
      );
      playSfx("tick");
      return;
    }

    // Move tool: hit-test tokens at current simTime
    let hitId: string | null = null;
    const separatedPositions = getSeparatedTokenPositions(tokens, simTimeRef.current, r);
    for (const tok of tokens) {
      const pos = separatedPositions.get(tok.id);
      const px = pos?.x ?? r.x + evalTokenPosition(tok, simTime).u * r.width;
      const py = pos?.y ?? r.y + evalTokenPosition(tok, simTime).v * r.height;
      if (Math.hypot(x - px, y - py) <= 18) {
        hitId = tok.id;
        break;
      }
    }
    if (hitId) {
      setSelectedTokenId(hitId);
      setPlaying(false);
      simTimeRef.current = 0;
      setSimTime(0);
      dragTokenRef.current = hitId;
      event.currentTarget.setPointerCapture(event.pointerId);
      playSfx("tick");
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const dragId = dragTokenRef.current;
    if (!dragId) {
      const { x, y } = pointerToUv(event);
      const r = rectRef.current;
      const separatedPositions = getSeparatedTokenPositions(tokens, simTimeRef.current, r);
      const nextHoveredId = [...tokens].reverse().find((tok) => {
        const pos = separatedPositions.get(tok.id);
        if (!pos) return false;
        return Math.hypot(x - pos.x, y - pos.y) <= 18;
      })?.id ?? null;
      setHoveredTokenId((current) => current === nextHoveredId ? current : nextHoveredId);
      return;
    }
    const { u, v } = pointerToUv(event);
    const snapped = snapUvToWalkable(u, v, walkableGridRef.current);
    setTokens((prev) => prev.map((tok) => (tok.id === dragId ? { ...tok, u: snapped.u, v: snapped.v } : tok)));
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    if (dragTokenRef.current) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      dragTokenRef.current = null;
    }
  }

  function loadRecord(rec: PlaybookRecord) {
    setActiveId(rec.id);
    setPlayName(rec.name);
    setPlayNameEdited(true);
    setPlayTeam(rec.team);
    setPlaySide(rec.side === "defense" ? "defense" : "attack");
    setNotes(rec.notes || "");
    setTokens(rec.payload.tokens?.length ? rec.payload.tokens : createDefaultTokens());
    setTriggers(rec.payload.triggers ?? []);
    setPlaying(false);
    simTimeRef.current = 0;
    setSimTime(0);
    onSelectMap(rec.map_name);
    playSfx("radar");
  }

  async function handleAutoBuildCounterStrat() {
    setAutoBuilding(true);
    try {
      const built = await postAutoBuildPlaybook({
        team: playTeam,
        opponent_team: playOpp || null,
        map_name: activeMapInfo?.name || selectedMap || "Ascent",
        side: playSide,
      });
      setActiveId(undefined);
      setPlayName(built.name);
      setPlayNameEdited(true);
      setNotes(built.notes);
      setTokens(routeTokensThroughCorridors(built.payload.tokens, walkableGridRef.current));
      setTriggers(built.payload.triggers);
      if (built.payload.tokens[0]) setSelectedTokenId(built.payload.tokens[0].id);
      simTimeRef.current = 0;
      setSimTime(0);
      setPlaying(true);
      playSfx("ai");
      setStatusMsg(`BUILT FROM ${built.telemetry_summary.sample_rounds}R`);
      window.setTimeout(() => setStatusMsg(null), 2800);
    } catch {
      setStatusMsg("AUTO-BUILD FAILED");
      window.setTimeout(() => setStatusMsg(null), 2200);
    } finally {
      setAutoBuilding(false);
    }
  }

  async function handleSave() {
    try {
      const saved = await savePlaybook({
        id: activeId,
        name: displayedPlayName.trim() || "Untitled Strat",
        map_name: activeMapInfo?.name || selectedMap || "Ascent",
        team: playTeam,
        side: playSide,
        notes,
        payload: { tokens, triggers },
      });
      setActiveId(saved.id);
      setVaultState((prev) => ({
        loaded: true,
        items: [saved, ...prev.items.filter((i) => i.id !== saved.id)],
      }));
      playSfx("ai");
      setStatusMsg("SAVED TO SQLITE");
      window.setTimeout(() => setStatusMsg(null), 2200);
    } catch {
      setStatusMsg("SAVE FAILED");
      window.setTimeout(() => setStatusMsg(null), 2200);
    }
  }

  async function handleDelete(id: string) {
    try {
      await deletePlaybook(id);
      setVaultState((prev) => ({ ...prev, items: prev.items.filter((i) => i.id !== id) }));
      if (activeId === id) setActiveId(undefined);
      playSfx("tick");
    } catch {
      // ignore
    }
  }

  function handleExportBinder() {
    let snapshot: string | null = null;
    try {
      snapshot = canvasRef.current?.toDataURL("image/png") ?? null;
    } catch {
      snapshot = null;
    }
    const sortedTriggers = [...triggers].sort((a, b) => a.time - b.time);
    const stepLines = sortedTriggers.map(
      (tr) => `[${tr.time.toFixed(1)}s] ${tr.kind.toUpperCase()} - ${tr.label} (UV ${tr.u.toFixed(2)}, ${tr.v.toFixed(2)})`,
    );
    const rosterLines = tokens
      .filter((tok) => tok.team === playSide)
      .map((tok) => `${tok.agent.toUpperCase()} (${tok.label}): ${tok.waypoints.length} waypoint(s)`);

    exportStageBinderPdf({
      title: displayedPlayName,
      subtitle: `${playSide.toUpperCase()} PLAYBOOK EXECUTE`,
      team: playTeam,
      mapName: activeMapInfo?.name || selectedMap,
      canvasDataUrl: snapshot,
      kpis: [
        { label: "MAP", value: (activeMapInfo?.name || selectedMap).toUpperCase() },
        { label: "SIDE", value: playSide.toUpperCase(), accent: playSide === "attack" ? "#38bdf8" : "#ff707d" },
        { label: "SMOKES", value: String(triggers.filter((t) => t.kind === "smoke").length), accent: "#34d399" },
        { label: "FLASHES", value: String(triggers.filter((t) => t.kind === "flash").length), accent: "#fbbf24" },
      ],
      sections: [
        { heading: "TIMED UTILITY SEQUENCE", items: stepLines.length ? stepLines : ["No utility triggers plotted."] },
        { heading: "5-AGENT ROLE ASSIGNMENTS", items: rosterLines },
      ],
      coachNotes: notes,
    });
    playSfx("ai");
  }

  const survivalStats = useMemo(
    () => computeCounterfactualSurvival(triggers, operatorData, activeMapInfo?.name ?? selectedMap),
    [triggers, operatorData, activeMapInfo?.name, selectedMap],
  );

  const selectedToken = tokens.find((t) => t.id === selectedTokenId) ?? tokens[0];
  const selectedAgentCatalog = resolveAgentCatalog(selectedToken?.agent);
  const selectedAgentAsset = selectedToken ? findAgentAsset(riotAssets, selectedToken.agent) : null;
  const activeTriggerCount = triggers.filter((trigger) =>
    simTime === 0 || (simTime >= trigger.time && simTime <= trigger.time + (trigger.kind === "smoke" ? 14 : trigger.kind === "recon" ? 3.4 : 1.8)),
  ).length;

  return (
    <section className="playbook-studio" aria-label="Interactive 5v5 Playbook Strat Simulator">
      {/* Left Column: Persistent SQLite Stratbook Vault */}
      <aside className="playbook-sidebar">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">PERSISTENT SQLITE VAULT</div>
            <h2>Stratbook ({vaultState.items.length})</h2>
          </div>
          <button
            className="layer-toggle"
            onClick={() => {
              setActiveId(undefined);
              setPlayNameEdited(false);
              setTokens(createDefaultTokens());
              setTriggers(createDefaultTriggers());
              setPlaying(false);
              simTimeRef.current = 0;
              setSimTime(0);
              playSfx("tick");
            }}
            type="button"
          >
            + NEW
          </button>
        </div>

        <div style={{ padding: "8px 10px", display: "grid", gap: 6, borderBottom: "1px solid var(--border)" }}>
          <input
            aria-label="Playbook name"
            className="roster-search"
            onChange={(e) => {
              setPlayNameEdited(true);
              setPlayName(e.target.value);
            }}
            placeholder="Strat name..."
            value={displayedPlayName}
          />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
            <select
              aria-label="Playbook map"
              className="speed-select"
              onChange={(e) => onSelectMap(e.target.value)}
              value={activeMapInfo?.name ?? selectedMap}
            >
              {maps.map((m) => (
                <option key={m.name} value={m.name}>{m.name}</option>
              ))}
            </select>
            <select
              aria-label="Playbook team"
              className="speed-select"
              onChange={(e) => setPlayTeam(e.target.value)}
              value={playTeam}
            >
              {teams.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <select
            aria-label="Counter opponent team"
            className="speed-select"
            onChange={(e) => setPlayOpp(e.target.value)}
            style={{ borderColor: "rgba(255,70,85,0.45)", color: playOpp ? "#ff99a2" : "#94a3b8" }}
            value={playOpp}
          >
            <option value="">COUNTER: ANY OPPONENT (SOLO)</option>
            {teams
              .filter((t) => t.toLowerCase() !== playTeam.toLowerCase())
              .map((t) => (
                <option key={`opp-${t}`} value={t}>COUNTER VS {t.toUpperCase()}</option>
              ))}
          </select>
          <button
            className="auto-build-btn"
            disabled={autoBuilding}
            onClick={() => void handleAutoBuildCounterStrat()}
            title="Generate a 5v5 counter-execute from live SQLite sniper lanes, collisions, and real pro rosters"
            type="button"
          >
            {autoBuilding ? "SYNTHESIZING 5V5 COUNTER..." : "✦ AUTO-BUILD COUNTER-STRAT"}
          </button>
          <div style={{ display: "flex", gap: 5 }}>
            <button
              className="holo-toggle-btn active"
              onClick={() => void handleSave()}
              style={{ flex: 1 }}
              type="button"
            >
              {statusMsg ?? "SAVE TO SQLITE"}
            </button>
            <button
              className="holo-toggle-btn"
              onClick={() => window.dispatchEvent(new CustomEvent("aegis-export-stage-pdf"))}
              style={{ flex: 1 }}
              title="Export dark-mode 1-Page VCT Stage Coach PDF with live map embedded"
              type="button"
            >
              STAGE PDF &#8594;
            </button>
          </div>
        </div>

        <div className="player-roster-list">
          {vaultState.items.map((rec) => (
            <div
              className={`roster-row${activeId === rec.id ? " active" : ""}`}
              key={rec.id}
              onClick={() => loadRecord(rec)}
              role="button"
              tabIndex={0}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong style={{ display: "block", fontSize: 12, color: "#f8fafc" }}>{rec.name}</strong>
                <span style={{ fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#7ee0ff" }}>
                  {rec.map_name.toUpperCase()} &middot; {rec.team.toUpperCase()} &middot; {rec.side.toUpperCase()}
                </span>
              </div>
              <button
                className="layer-toggle"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDelete(rec.id);
                }}
                title="Delete saved play"
                type="button"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Stage: Live 60fps 5v5 Sandbox Canvas */}
      <section className="playbook-canvas-panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">60FPS TACTICAL SANDBOX &middot; RAYCAST SMOKE OCCLUSION</div>
            <h2>{activeMapInfo?.name ?? selectedMap} &middot; {displayedPlayName}</h2>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              className={`layer-toggle${showVisionCones ? " selected" : ""}`}
              onClick={() => setShowVisionCones((v) => !v)}
              type="button"
            >
              VISION CONES
            </button>
            <button
              className={`layer-toggle${wallFogEnabled ? " selected" : ""}`}
              onClick={() => { playSfx("tick"); setWallFogEnabled((v) => !v); }}
              title="Raycast vision cones against real Riot minimap walls"
              type="button"
            >
              WALL FOG
            </button>
            <button
              aria-pressed={execute3D}
              className={`layer-toggle${execute3D ? " selected" : ""}`}
              onClick={() => { playSfx("radar"); setExecute3D((v) => !v); }}
              title="Run your A* Playbook Execute live inside the PBR 3D Architectural Arena"
              type="button"
            >
              {execute3D ? "✦ 3D EXECUTE ON" : "✦ 3D EXECUTE"}
            </button>
            <button
              className={`layer-toggle${showDangerZones ? " selected" : ""}`}
              onClick={() => setShowDangerZones((v) => !v)}
              type="button"
            >
              SQLITE DANGER ZONES
            </button>
          </div>
        </div>

        <div className="canvas-toolbar">
          <span className="layer-caption">SIM TOOLS</span>
          {(
            [
              ["move", "DRAG AGENTS"],
              ["waypoint", "+ WAYPOINT"],
              ["smoke", "+ SMOKE DOME"],
              ["flash", "+ POP-FLASH"],
              ["recon", "+ RECON SONAR"],
            ] as Array<[SimTool, string]>
          ).map(([id, label]) => (
            <button
              aria-pressed={tool === id}
              className={`layer-toggle${tool === id ? " selected" : ""}`}
              key={id}
              onClick={() => {
                playSfx("tick");
                setTool(id);
              }}
              type="button"
            >
              {label}
            </button>
          ))}
          <button
            aria-pressed={showRoleLabels}
            className={`layer-toggle playbook-label-toggle${showRoleLabels ? " selected" : ""}`}
            onClick={() => setShowRoleLabels((visible) => !visible)}
            title="Show role and agent labels for every token"
            type="button"
          >
            LABELS {showRoleLabels ? "ON" : "OFF"}
          </button>
        </div>

        <div className="survival-gauge-bar" title="Counterfactual Execute Survival computed live against SQLite opponent sightlines & danger zones">
          <span className="survival-label">A* CORRIDOR ENGINE // EXECUTE SURVIVAL</span>
          <div className="survival-track">
            <div className="survival-base" style={{ width: `${survivalStats.baselinePct}%` }} />
            <div className="survival-proj" style={{ width: `${survivalStats.projectedPct}%` }} />
          </div>
          <strong className="survival-readout">
            {survivalStats.baselinePct}% &#8594; {survivalStats.projectedPct}%
            {survivalStats.deltaPct > 0 ? ` (+${survivalStats.deltaPct}%)` : ""}
          </strong>
          <span className="survival-meta">
            {survivalStats.blockedLanes}/{Math.max(1, survivalStats.totalLanes)} LANES SMOKED &middot; {survivalStats.displacedZones} ZONES DISPLACED
          </span>
        </div>

        <div className="canvas-wrap" style={{ position: "relative" }}>
          {execute3D && (
            <HoloArena3D
              activeKillFocus={null}
              mapInfo={activeMapInfo}
              matchupData={null}
              operatorData={showDangerZones ? operatorData : null}
              playbookSim={{ time: simTime, tokens, triggers }}
              playhead={simTime}
              replay={null}
              replayTrails={[]}
              stamps={[]}
            />
          )}
          <canvas
            aria-label="5v5 Playbook tactical simulator"
            className="tactical-canvas"
            onPointerDown={handlePointerDown}
            onPointerLeave={() => setHoveredTokenId(null)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            ref={canvasRef}
            style={{ cursor: tool === "move" ? "grab" : "crosshair", touchAction: "none" }}
          />

          {selectedToken && (
            <div className={`playbook-face-hud ${selectedToken.team}`}>
              <span className="playbook-face-hud-portrait">
                <span aria-hidden="true">{selectedToken.agent.slice(0, 1).toUpperCase()}</span>
                <img
                  alt=""
                  onError={(event) => { event.currentTarget.style.display = "none"; }}
                  src={selectedAgentAsset?.display_icon || selectedAgentCatalog.faceCard}
                />
              </span>
              <span className="playbook-face-hud-copy">
                <strong>{selectedToken.agent.toUpperCase()}</strong>
                <small>{selectedAgentCatalog.role.toUpperCase()} <i>{selectedToken.team === "attack" ? "ATK" : "DEF"}</i></small>
              </span>
              <span className="playbook-face-hud-counts">
                <b>{String(selectedToken.waypoints.length).padStart(2, "0")}</b> WPT
                <i />
                <b>{String(activeTriggerCount).padStart(2, "0")}</b> UTIL
              </span>
            </div>
          )}

          <div className="replay-floating-dock">
            <button
              className="play-button"
              onClick={() => {
                if (!playing && simTime >= SIM_DURATION) {
                  simTimeRef.current = 0;
                  setSimTime(0);
                }
                playSfx("radar");
                setPlaying((p) => !p);
              }}
              type="button"
            >
              {playing ? (<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>) : (<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>)}
            </button>
            <button
              className="layer-toggle"
              onClick={() => {
                setPlaying(false);
                simTimeRef.current = 0;
                setSimTime(0);
              }}
              type="button"
            >
              00:00
            </button>
            <input
              aria-label="Simulation timeline"
              className="replay-scrubber"
              max={SIM_DURATION}
              min={0}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPlaying(false);
                simTimeRef.current = v;
                setSimTime(v);
              }}
              step={0.1}
              style={{ flex: 1 }}
              type="range"
              value={simTime}
            />
            <span className="clock-readout">{simTime.toFixed(1)}s / {SIM_DURATION.toFixed(0)}s</span>
            <select
              aria-label="Simulation speed"
              className="speed-select"
              onChange={(e) => setSpeed(Number(e.target.value))}
              value={speed}
            >
              <option value={0.5}>0.5x</option>
              <option value={1}>1x</option>
              <option value={1.5}>1.5x</option>
            </select>
          </div>
        </div>
      </section>

      {/* Right Column: Selected Agent + Utility Timings + Stage Notes */}
      <aside className="playbook-inspector">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">EXECUTE INSPECTOR</div>
            <h2>Agents &amp; Utility</h2>
          </div>
        </div>

        <div style={{ padding: 10, display: "grid", gap: 10, overflowY: "auto", flex: 1 }}>
          <div>
            <span className="control-label">SELECT AGENT TOKEN</span>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, marginTop: 5 }}>
              {tokens.map((tok) => {
                const ag = findAgentAsset(riotAssets, tok.agent);
                return (
                  <button
                    className={`pb-agent-chip${tok.id === selectedTokenId ? " active" : ""} ${tok.team}`}
                    key={tok.id}
                    onClick={() => {
                      setSelectedTokenId(tok.id);
                      playSfx("tick");
                    }}
                    type="button"
                  >
                    {ag?.display_icon && (
                      <img alt={tok.agent} src={ag.display_icon} style={{ width: 16, height: 16, borderRadius: 2 }} />
                    )}
                    <span>{tok.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedToken && (
            <div className="radar-panel" style={{ padding: 9, gap: 6 }}>
              <span className="control-label">ACTIVE TOKEN: {selectedToken.label}</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
                <select
                  aria-label="Swap Agent"
                  className="speed-select"
                  onChange={(e) =>
                    setTokens((prev) =>
                      prev.map((t) => (t.id === selectedToken.id ? { ...t, agent: e.target.value } : t)),
                    )
                  }
                  value={selectedToken.agent}
                >
                  {AGENT_POOL.map((ag) => (
                    <option key={ag} value={ag}>{ag}</option>
                  ))}
                </select>
                <input
                  aria-label="Role label"
                  className="roster-search"
                  onChange={(e) =>
                    setTokens((prev) =>
                      prev.map((t) => (t.id === selectedToken.id ? { ...t, label: e.target.value } : t)),
                    )
                  }
                  value={selectedToken.label}
                />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: "var(--font-mono)", fontSize: 9, color: "#94a3b8" }}>
                <span>{selectedToken.waypoints.length} WAYPOINT(S)</span>
                {selectedToken.waypoints.length > 0 && (
                  <button
                    className="layer-toggle"
                    onClick={() =>
                      setTokens((prev) =>
                        prev.map((t) => (t.id === selectedToken.id ? { ...t, waypoints: [] } : t)),
                      )
                    }
                    type="button"
                  >
                    CLEAR PATH
                  </button>
                )}
              </div>
            </div>
          )}

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
              <span className="control-label">UTILITY TRIGGERS ({triggers.length})</span>
              {triggers.length > 0 && (
                <button className="layer-toggle" onClick={() => setTriggers([])} type="button">
                  CLEAR
                </button>
              )}
            </div>
            <div style={{ display: "grid", gap: 5 }}>
              {triggers.map((tr) => (
                <div
                  key={tr.id}
                  style={{
                    border: "1px solid var(--border)",
                    background: "rgba(7,10,18,0.8)",
                    padding: "5px 7px",
                    display: "grid",
                    gap: 4,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: "var(--font-mono)", fontSize: 9 }}>
                    <strong style={{ color: tr.kind === "smoke" ? "#38bdf8" : "#fbbf24" }}>
                      {tr.kind.toUpperCase()} &middot; {tr.time.toFixed(1)}s
                    </strong>
                    <button
                      className="layer-toggle"
                      onClick={() => setTriggers((prev) => prev.filter((item) => item.id !== tr.id))}
                      type="button"
                    >
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                  </div>
                  <input
                    aria-label="Trigger time"
                    max={14}
                    min={0.5}
                    onChange={(e) => {
                      const nextT = Number(e.target.value);
                      setTriggers((prev) =>
                        prev.map((item) => (item.id === tr.id ? { ...item, time: nextT } : item)),
                      );
                    }}
                    step={0.2}
                    type="range"
                    value={tr.time}
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <span className="control-label">STAGE TIMEOUT SCRIPT / COACH NOTES</span>
            <textarea
              aria-label="Stage coach notes"
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              style={{
                width: "100%",
                marginTop: 5,
                border: "1px solid var(--border-bright)",
                background: "#070b14",
                color: "#e2e8f0",
                padding: 8,
                fontFamily: "var(--font-mono)",
                fontSize: 10,
                resize: "vertical",
              }}
              value={notes}
            />
          </div>
        </div>
      </aside>
    </section>
  );
}
