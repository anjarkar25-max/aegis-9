"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import {
  postCritiqueStrat,
  postExplainRound,
  fetchFogOfWar,
  type SideFilter,
  type FogClockWindow,
  type FogOfWarResponse,
  type StratCritiqueResponse,
  type CastToAimVector,
  type MapInfo,
  type MatchupCollision,
  type OperatorProfile,
  type ReplayEvent,
  type RiotAssetBundle,
  type RoundEvidence,
  type RoundExplanation,
  type RoundReplay,
  type SightlineVector,
  type UtilityPoint,
  type UtilityProfile,
} from "@/lib/api";
import { findAbilityAsset, findAgentAsset } from "@/lib/assets";
import { playSfx } from "@/lib/sfx";
import KillBannerOverlay from "@/components/KillBannerOverlay";
import VctReplayHud from "@/components/VctReplayHud";
import MatchupFaceoffStrip from "@/components/MatchupFaceoffStrip";
import HoloArena3D from "@/components/HoloArena3D";

interface EmptyMapHint {
  currentMap: string;
  topMapName: string;
  topMapRounds: number;
}

interface TacticalCanvasProps {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  riotAssets?: RiotAssetBundle | null;
  matchupData?: MatchupCollision | null;
  spotlightCallout?: string | null;
  replay: RoundReplay | null;
  loading: boolean;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onClearReplay?: () => void;
  selectedTeam?: string;
  opponentTeam?: string;
  scoutingTeam?: string;
  side?: SideFilter;
  theaterMode?: boolean;
  onToggleTheater?: () => void;
  view25D?: boolean;
  onToggle25D?: () => void;
  showHeatmap?: boolean;
  onToggleHeatmap?: () => void;
  emptyMapHint?: EmptyMapHint | null;
  onSelectMap?: (mapName: string) => void;
  onEnableFog2D?: () => void;
}

interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CanvasHit {
  kind: "engagement" | "utility" | "danger_zone";
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  radius?: number;
  label: string;
  detail: string;
  evidence: RoundEvidence;
}

interface HoverCard {
  x: number;
  y: number;
  label: string;
  detail: string;
}

type TelestratorTool = "off" | "pen" | "arrow" | "smoke" | "flash" | "spike";

interface TelestratorStroke {
  tool: "pen" | "arrow";
  color: string;
  points: Array<{ u: number; v: number }>;
}

interface TacticalStamp {
  kind: "smoke" | "flash" | "spike";
  u: number;
  v: number;
  color: string;
}

interface ReplayWaypoint {
  t: number;
  u: number;
  v: number;
}

interface ReplayPlayerTrail {
  player: string;
  team: string;
  isAttack: boolean;
  agent: string | null;
  deathTime: number | null;
  waypoints: ReplayWaypoint[];
}

interface CanvasState {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  riotAssets: RiotAssetBundle | null;
  matchupData: MatchupCollision | null;
  spotlightCallout: string | null;
  aimDirectionIndex: Map<string, CastToAimVector>;
  replay: RoundReplay | null;
  replayTrails: ReplayPlayerTrail[];
  view25D: boolean;
  showHeatmap: boolean;
  showOperator: boolean;
  showAllDuels: boolean;
  showConfirmed: boolean;
  showCastOrigin: boolean;
  showAimInferred: boolean;
  showMatchupLayer: boolean;
  showAggregateInReplay: boolean;
  strokes: TelestratorStroke[];
  stamps: TacticalStamp[];
}

const SMOKE_UV_RADIUS = 0.048;

const WEAPON_COLORS: Record<string, string> = {
  operator: "#FF4655",
  marshal: "#F59E0B",
  outlaw: "#FB7185",
  "sniper (mixed)": "#FF4655",
};

const PLACEMENT_COLORS = {
  confirmed_placement: "#10B981",
  cast_origin: "#F59E0B",
  aim_inferred: "#00AEEF",
} as const;

const TELESTRATOR_COLORS = [
  { id: "cyan", label: "Cloud9 Cyan", hex: "#00AEEF" },
  { id: "red", label: "VCT Crimson", hex: "#FF4655" },
  { id: "gold", label: "Callout Gold", hex: "#F59E0B" },
] as const;

function isSniperVector(vector: SightlineVector): boolean {
  if (typeof vector.is_sniper === "boolean") return vector.is_sniper;
  const weapon = (vector.weapon_name ?? "").toLowerCase();
  return weapon === "operator" || weapon === "marshal" || weapon === "outlaw";
}

function weaponColor(weaponName: string | null | undefined) {
  return WEAPON_COLORS[(weaponName ?? "").toLowerCase()] ?? "#FF4655";
}

function shortWeapon(weaponName: string | null | undefined) {
  const lower = (weaponName ?? "").toLowerCase();
  if (lower === "operator") return "OP";
  if (lower === "outlaw") return "OUTLAW";
  if (lower === "marshal") return "MARSHAL";
  return (weaponName ?? "SNIPER").toUpperCase();
}

function matchesSpotlight(spotlight: string | null, ...candidates: Array<string | null | undefined>) {
  if (!spotlight) return false;
  const target = spotlight.trim().toLowerCase();
  return candidates.some((item) => item && item.trim().toLowerCase() === target);
}

/**
 * Exact 2D ray-circle occlusion in UV space.
 * Returns earliest intersection fraction t in [0, 1] along segment A -> B, or null if clear.
 */
function segmentSmokeHitFraction(
  u1: number,
  v1: number,
  u2: number,
  v2: number,
  cx: number,
  cy: number,
  radius: number,
): number | null {
  const dx = u2 - u1;
  const dy = v2 - v1;
  const fx = u1 - cx;
  const fy = v1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) {
    return Math.hypot(fx, fy) <= radius ? 0 : null;
  }
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);
  if (t2 < 0 || t1 > 1) return null;
  return Math.max(0, Math.min(1, t1));
}

function findSmokeOcclusion(vector: SightlineVector, smokeStamps: TacticalStamp[]): number | null {
  let bestT: number | null = null;
  for (const s of smokeStamps) {
    const hitT = segmentSmokeHitFraction(
      vector.killer_u,
      vector.killer_v,
      vector.victim_u,
      vector.victim_v,
      s.u,
      s.v,
      SMOKE_UV_RADIUS,
    );
    if (hitT !== null && (bestT === null || hitT < bestT)) {
      bestT = hitT;
    }
  }
  return bestT;
}

function computeOptimalCounterSmoke(
  vectors: SightlineVector[],
  existingSmokes: TacticalStamp[],
): { u: number; v: number; blocked: number } | null {
  if (vectors.length === 0) return null;
  const remaining = vectors.filter((v) => findSmokeOcclusion(v, existingSmokes) === null);
  const pool = remaining.length > 0 ? remaining : vectors;

  const candidates: Array<{ u: number; v: number }> = [];
  for (const v of pool) {
    candidates.push(
      { u: v.killer_u * 0.72 + v.victim_u * 0.28, v: v.killer_v * 0.72 + v.victim_v * 0.28 },
      { u: (v.killer_u + v.victim_u) / 2, v: (v.killer_v + v.victim_v) / 2 },
      { u: v.killer_u * 0.28 + v.victim_u * 0.72, v: v.killer_v * 0.28 + v.victim_v * 0.72 },
    );
  }

  let best: { u: number; v: number; blocked: number } | null = null;
  for (const cand of candidates) {
    let count = 0;
    for (const v of pool) {
      if (
        segmentSmokeHitFraction(
          v.killer_u,
          v.killer_v,
          v.victim_u,
          v.victim_v,
          cand.u,
          cand.v,
          SMOKE_UV_RADIUS,
        ) !== null
      ) {
        count += 1;
      }
    }
    if (!best || count > best.blocked) {
      best = { u: cand.u, v: cand.v, blocked: count };
    }
  }
  return best;
}

function buildHeatmapCanvas(
  operatorData: OperatorProfile | null,
  utilityData: UtilityProfile | null,
  mapName: string | undefined,
): HTMLCanvasElement | null {
  if (typeof document === "undefined" || !mapName) return null;
  const target = mapName.toLowerCase();
  const points: Array<{ u: number; v: number; weight: number }> = [];

  for (const vec of operatorData?.sightline_vectors ?? []) {
    if (vec.map_name.toLowerCase() !== target) continue;
    const sniperWeight = isSniperVector(vec) ? 0.55 : 0.22;
    points.push({ u: vec.killer_u, v: vec.killer_v, weight: sniperWeight });
    points.push({ u: vec.victim_u, v: vec.victim_v, weight: sniperWeight * 0.75 });
  }
  for (const pt of utilityData?.minimap_points ?? []) {
    if (pt.map_name.toLowerCase() !== target) continue;
    points.push({ u: pt.u, v: pt.v, weight: 0.14 });
  }
  if (points.length === 0) return null;

  const size = 256;
  const raw = document.createElement("canvas");
  raw.width = size;
  raw.height = size;
  const rctx = raw.getContext("2d");
  if (!rctx) return null;

  for (const pt of points) {
    const px = pt.u * size;
    const py = pt.v * size;
    const radius = 18;
    const grad = rctx.createRadialGradient(px, py, 1, px, py, radius);
    grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.65, pt.weight)})`);
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    rctx.fillStyle = grad;
    rctx.beginPath();
    rctx.arc(px, py, radius, 0, Math.PI * 2);
    rctx.fill();
  }

  const img = rctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 8) {
      data[i + 3] = 0;
      continue;
    }
    const t = a / 255;
    let r = 0;
    let g = 0;
    let b = 0;
    if (t < 0.35) {
      const k = t / 0.35;
      r = Math.round(14 * k);
      g = Math.round(90 + 84 * k);
      b = Math.round(180 + 59 * k);
    } else if (t < 0.7) {
      const k = (t - 0.35) / 0.35;
      r = Math.round(14 + 231 * k);
      g = Math.round(174 - 16 * k);
      b = Math.round(239 - 228 * k);
    } else {
      const k = (t - 0.7) / 0.3;
      r = 255;
      g = Math.round(158 - 88 * k);
      b = Math.round(11 + 74 * k);
    }
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = Math.min(205, Math.round(a * 0.92));
  }
  rctx.putImageData(img, 0, 0);
  return raw;
}

function drawHoloPillar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  height: number,
  color: string,
  badgeText: string,
  alpha = 1,
) {
  const topY = y - height;
  context.save();
  context.globalAlpha = alpha;

  context.fillStyle = `${color}44`;
  context.beginPath();
  context.ellipse(x, y, 13, 6, 0, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = color;
  context.lineWidth = 1.4;
  context.stroke();

  const colGrad = context.createLinearGradient(x, y, x, topY);
  colGrad.addColorStop(0, `${color}aa`);
  colGrad.addColorStop(0.55, `${color}55`);
  colGrad.addColorStop(1, `${color}ee`);
  context.fillStyle = colGrad;
  context.fillRect(x - 4.5, topY, 9, height);

  context.strokeStyle = "#FFFFFF";
  context.globalAlpha = alpha * 0.65;
  context.lineWidth = 1.4;
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x, topY);
  context.stroke();

  context.globalAlpha = alpha;
  context.fillStyle = "rgba(7, 10, 18, 0.94)";
  context.strokeStyle = color;
  context.lineWidth = 1.6;
  context.shadowColor = color;
  context.shadowBlur = 12;
  context.beginPath();
  context.arc(x, topY, 11, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.shadowBlur = 0;

  context.fillStyle = "#F8FAFC";
  context.font = "bold 8.5px ui-monospace, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(badgeText, x, topY + 0.5);
  context.restore();
}

function drawTargetReticle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  now: number,
  color = "#00AEEF",
) {
  const spin = (now * 0.0014) % (Math.PI * 2);
  const pulse = 1 + Math.sin(now * 0.006) * 0.08;
  const r = (radius + 9) * pulse;
  context.save();
  context.translate(x, y);
  context.rotate(spin);
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.shadowColor = color;
  context.shadowBlur = 14;
  for (let i = 0; i < 4; i += 1) {
    const start = (i * Math.PI) / 2 + 0.18;
    const end = start + Math.PI / 2 - 0.36;
    context.beginPath();
    context.arc(0, 0, r, start, end);
    context.stroke();
  }
  context.restore();
}

function drawDiamond(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  context.beginPath();
  context.moveTo(x, y - size);
  context.lineTo(x + size, y);
  context.lineTo(x, y + size);
  context.lineTo(x - size, y);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = "rgba(255,255,255,.82)";
  context.lineWidth = 1;
  context.stroke();
}

function drawPlacement(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  confidence: UtilityPoint["placement_confidence"],
  compact = false,
) {
  const color = PLACEMENT_COLORS[confidence];
  if (confidence === "confirmed_placement") {
    drawDiamond(context, x, y, compact ? 4.2 : 5, color);
    return;
  }

  context.beginPath();
  const radius = confidence === "aim_inferred" ? (compact ? 4 : 5) : (compact ? 4 : 5.5);
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = confidence === "aim_inferred" ? `${color}55` : "rgba(245,158,11,.14)";
  context.fill();
  context.strokeStyle = color;
  context.lineWidth = confidence === "aim_inferred" ? 1.4 : 1.6;
  context.stroke();
}

function drawAimRay(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  aimX: number | null | undefined,
  aimY: number | null | undefined,
  mapInfo: MapInfo,
  mapRect: MapRect,
) {
  if (aimX == null || aimY == null) return;

  const projectedU = aimY * mapInfo.xMultiplier;
  const projectedV = aimX * mapInfo.yMultiplier;
  const screenX = projectedU * mapRect.width;
  const screenY = projectedV * mapRect.height;
  const magnitude = Math.hypot(screenX, screenY);
  if (magnitude < 0.00001) return;

  const length = 62;
  const dx = (screenX / magnitude) * length;
  const dy = (screenY / magnitude) * length;
  const endX = x + dx;
  const endY = y + dy;
  const angle = Math.atan2(dy, dx);

  context.save();
  context.fillStyle = "rgba(0,174,239,.16)";
  context.beginPath();
  context.moveTo(x, y);
  context.arc(x, y, length, angle - 0.15, angle + 0.15);
  context.closePath();
  context.fill();
  context.strokeStyle = "#00AEEF";
  context.lineWidth = 1.4;
  context.setLineDash([5, 4]);
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(endX, endY);
  context.stroke();
  context.setLineDash([]);
  context.beginPath();
  context.arc(endX, endY, 2.5, 0, Math.PI * 2);
  context.fillStyle = "#7DD3FC";
  context.fill();
  context.restore();
}

function drawCalloutPill(
  context: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  borderColor: string,
  bgColor = "rgba(7, 11, 20, 0.9)",
  alpha = 1,
) {
  context.save();
  context.globalAlpha = alpha;
  context.font = "bold 9px ui-monospace, monospace";
  const label = text.toUpperCase();
  const textWidth = context.measureText(label).width;
  const padX = 5;
  const boxW = textWidth + padX * 2;
  const boxH = 14;
  const left = centerX - boxW / 2;
  const top = centerY - boxH / 2;

  context.fillStyle = bgColor;
  context.strokeStyle = borderColor;
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(left, top, boxW, boxH, 3);
  context.fill();
  context.stroke();

  context.fillStyle = "#F8FAFC";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, centerX, centerY + 0.5);
  context.restore();
}

function drawTelestratorStroke(
  context: CanvasRenderingContext2D,
  stroke: TelestratorStroke,
  rect: MapRect,
  now: number,
) {
  if (stroke.points.length < 2) return;
  context.save();
  context.strokeStyle = stroke.color;
  context.fillStyle = stroke.color;
  context.lineWidth = 3;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.shadowColor = stroke.color;
  context.shadowBlur = 10;

  if (stroke.tool === "pen") {
    context.beginPath();
    stroke.points.forEach((pt, idx) => {
      const px = rect.x + pt.u * rect.width;
      const py = rect.y + pt.v * rect.height;
      if (idx === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.stroke();
  } else {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    const sx = rect.x + start.u * rect.width;
    const sy = rect.y + start.v * rect.height;
    const ex = rect.x + end.u * rect.width;
    const ey = rect.y + end.v * rect.height;
    const angle = Math.atan2(ey - sy, ex - sx);
    const headLen = 14;

    context.setLineDash([10, 6]);
    context.lineDashOffset = -(now * 0.032);
    context.beginPath();
    context.moveTo(sx, sy);
    context.lineTo(ex, ey);
    context.stroke();
    context.setLineDash([]);

    context.beginPath();
    context.moveTo(ex, ey);
    context.lineTo(ex - headLen * Math.cos(angle - Math.PI / 6), ey - headLen * Math.sin(angle - Math.PI / 6));
    context.lineTo(ex - headLen * Math.cos(angle + Math.PI / 6), ey - headLen * Math.sin(angle + Math.PI / 6));
    context.closePath();
    context.fill();
  }
  context.restore();
}

function drawTacticalStamp(
  context: CanvasRenderingContext2D,
  stamp: TacticalStamp,
  rect: MapRect,
  now: number,
) {
  const x = rect.x + stamp.u * rect.width;
  const y = rect.y + stamp.v * rect.height;
  const pulse = 1 + Math.sin(now * 0.005) * 0.04;

  context.save();
  if (stamp.kind === "smoke") {
    const r = SMOKE_UV_RADIUS * Math.min(rect.width, rect.height) * pulse;
    const grad = context.createRadialGradient(x, y, 4, x, y, r);
    grad.addColorStop(0, "rgba(16, 185, 129, 0.34)");
    grad.addColorStop(0.65, "rgba(0, 174, 239, 0.28)");
    grad.addColorStop(1, "rgba(0, 174, 239, 0.06)");
    context.fillStyle = grad;
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "#38BDF8";
    context.lineWidth = 1.8;
    context.setLineDash([5, 3]);
    context.lineDashOffset = -(now * 0.014);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = "#E0F2FE";
    context.font = "bold 8px ui-monospace, monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("SMOKE", x, y);
  } else if (stamp.kind === "flash") {
    const rays = 8;
    const outer = 15 * pulse;
    const inner = 6;
    context.fillStyle = "rgba(251, 191, 36, 0.32)";
    context.strokeStyle = "#FBBF24";
    context.lineWidth = 1.5;
    context.shadowColor = "#FBBF24";
    context.shadowBlur = 12;
    context.beginPath();
    for (let i = 0; i < rays * 2; i += 1) {
      const rad = i % 2 === 0 ? outer : inner;
      const a = (i * Math.PI) / rays + now * 0.0012;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fill();
    context.stroke();
  } else {
    const r = 13;
    context.strokeStyle = "#FF4655";
    context.lineWidth = 1.8;
    context.shadowColor = "#FF4655";
    context.shadowBlur = 12;
    context.beginPath();
    context.arc(x, y, r * (1 + ((now % 1400) / 1400) * 0.55), 0, Math.PI * 2);
    context.globalAlpha = 1 - ((now % 1400) / 1400);
    context.stroke();

    context.globalAlpha = 1;
    context.fillStyle = "rgba(38, 9, 14, 0.94)";
    context.beginPath();
    context.moveTo(x, y - 10);
    context.lineTo(x + 9, y + 7);
    context.lineTo(x - 9, y + 7);
    context.closePath();
    context.fill();
    context.stroke();
    context.fillStyle = "#FCA5A5";
    context.font = "bold 7.5px ui-monospace, monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("!", x, y + 2);
  }
  context.restore();
}

function eventEvidence(replay: RoundReplay): RoundEvidence {
  return {
    series_id: replay.series_id,
    map_name: replay.map_name,
    round_number: replay.round_number,
  };
}

function pointOnSegmentDistance(x: number, y: number, hit: CanvasHit) {
  if (hit.kind === "danger_zone") {
    const dist = Math.hypot(x - hit.x, y - hit.y);
    return dist <= (hit.radius ?? 24) ? 0 : dist;
  }
  if (hit.x2 === undefined || hit.y2 === undefined) {
    return Math.hypot(x - hit.x, y - hit.y);
  }
  const dx = hit.x2 - hit.x;
  const dy = hit.y2 - hit.y;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((x - hit.x) * dx + (y - hit.y) * dy) / lengthSquared));
  return Math.hypot(x - (hit.x + fraction * dx), y - (hit.y + fraction * dy));
}

function clockLabel(seconds: number) {
  const wholeSeconds = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(wholeSeconds / 60)).padStart(2, "0")}:${String(wholeSeconds % 60).padStart(2, "0")}`;
}

function aimDirectionKey(
  seriesId: string,
  mapName: string,
  roundNumber: number,
  u: number | null,
  v: number | null,
) {
  return `${seriesId}|${mapName.toLowerCase()}|${roundNumber}|${u}|${v}`;
}

function eventClock(event: ReplayEvent) {
  return event.clock_seconds ?? 0;
}

function getVisibleEvents(replay: RoundReplay, playhead: number) {
  return replay.timeline.filter((event) =>
    typeof event.clock_seconds === "number" && Number.isFinite(event.clock_seconds) && event.clock_seconds <= playhead,
  );
}

export default function TacticalCanvas({
  mapInfo,
  operatorData,
  utilityData,
  riotAssets = null,
  matchupData = null,
  spotlightCallout = null,
  replay,
  loading,
  onEvidenceSelect,
  onClearReplay,
  selectedTeam = "",
  opponentTeam = "",
  scoutingTeam,
  side = "all",
  theaterMode = false,
  onToggleTheater,
  view25D: controlled25D,
  onToggle25D,
  showHeatmap: controlledHeatmap,
  onToggleHeatmap,
  emptyMapHint = null,
  onSelectMap,
  onEnableFog2D,
}: TacticalCanvasProps) {
  useEffect(() => {
    document.body.classList.toggle("aegis-replay-live", Boolean(replay));
    return () => {
      document.body.classList.remove("aegis-replay-live");
    };
  }, [replay]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const holoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fogMode, setFogMode] = useState(false);
  const [fogClockWindow, setFogClockWindow] = useState<FogClockWindow>("early");
  const [fogSpotRecord, setFogSpotRecord] = useState<{
    scopeKey: string;
    value: { u: number; v: number; zone?: string };
  } | null>(null);
  const [fogIntelRecord, setFogIntelRecord] = useState<{ requestKey: string; value: FogOfWarResponse } | null>(null);
  const [fogRequestResult, setFogRequestResult] = useState<{ requestKey: string; error: string | null } | null>(null);
  const fogModeRef = useRef(false);
  const fogSpotRef = useRef<{ u: number; v: number; zone?: string } | null>(null);
  const fogIntelRef = useRef<FogOfWarResponse | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [voiceCast, setVoiceCast] = useState(false);
  const lastSpokenKillRef = useRef<string>("");
  const [bulletTime, setBulletTime] = useState(true);
  const [autoCam, setAutoCam] = useState(true);
  const [cameraMode, setCameraMode] = useState<"director" | "tactical" | "orbit">("director");
  const imageRef = useRef<HTMLImageElement | null>(null);
  const heatmapRef = useRef<HTMLCanvasElement | null>(null);
  const abilityImgCacheRef = useRef<Record<string, HTMLImageElement>>({});
  const imageFailedRef = useRef(false);
  const mapRectRef = useRef<MapRect>({ x: 17, y: 17, width: 100, height: 100 });
  const cursorUvRef = useRef<{ u: number; v: number; active: boolean }>({ u: 0, v: 0, active: false });
  const hitsRef = useRef<CanvasHit[]>([]);
  const draftStrokeRef = useRef<TelestratorStroke | null>(null);
  const drawingRef = useRef(false);
  const orbitDragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; baseRx: number; baseRz: number }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    baseRx: 43,
    baseRz: -6,
  });
  const lastKillSfxRef = useRef(0);
  const bulletTimeUntilRef = useRef(0);
  const lastBulletTimeKillRef = useRef("");
  const evidenceCallbackRef = useRef(onEvidenceSelect);
  const playheadRef = useRef(0);

  const replayKey = replay
    ? `${replay.series_id}:${replay.map_name}:${replay.round_number}`
    : "";
  const autoCue = replay?.playback.auto_cue_seconds ?? 0;

  const [localView25D, setLocalView25D] = useState(false);
  const [localShowHeatmap, setLocalShowHeatmap] = useState(false);
  const view25D = controlled25D ?? localView25D;
  const showHeatmap = controlledHeatmap ?? localShowHeatmap;
  const toggle25D = () => {
    playSfx("radar");
    if (onToggle25D) onToggle25D();
    else setLocalView25D((v) => !v);
  };
  const toggleHeatmap = () => {
    playSfx("tick");
    if (onToggleHeatmap) onToggleHeatmap();
    else setLocalShowHeatmap((v) => !v);
  };
  const toggleFogMode = () => {
    if (view25D && fogMode) {
      if (onEnableFog2D) onEnableFog2D();
      else if (onToggle25D) onToggle25D();
      else setLocalView25D(false);
      setTelestratorTool("off");
      setHoverCard(null);
      return;
    }
    const next = !fogMode;
    if (next) {
      if (view25D) {
        if (onEnableFog2D) onEnableFog2D();
        else if (onToggle25D) onToggle25D();
        else setLocalView25D(false);
      }
      setTelestratorTool("off");
      setFogSpot(null);
    } else {
      setFogSpot(null);
      setTelestratorTool("off");
    }
    setFogIntel(null);
    setFogError(null);
    setFogMode(next);
    setHoverCard(null);
    playSfx("radar");
  };

  const [holoAngles, setHoloAngles] = useState({ rx: 43, rz: -6 });
  const [isOrbiting, setIsOrbiting] = useState(false);
  const [critiqueState, setCritiqueState] = useState<{
    data: StratCritiqueResponse | null;
    loading: boolean;
    error: string | null;
  }>({ data: null, loading: false, error: null });
  const [directorState, setDirectorState] = useState<{
    key: string;
    data: RoundExplanation | null;
    loading: boolean;
    error: string | null;
  }>({ key: "", data: null, loading: false, error: null });

  const [showOperator, setShowOperator] = useState(true);
  const [showAllDuels, setShowAllDuels] = useState(false);
  const [showConfirmed, setShowConfirmed] = useState(true);
  const [showCastOrigin, setShowCastOrigin] = useState(false);
  const [showAimInferred, setShowAimInferred] = useState(true);
  const [showMatchupLayer, setShowMatchupLayer] = useState(true);
  const [showAggregateInReplay, setShowAggregateInReplay] = useState(false);

  const [telestratorTool, setTelestratorTool] = useState<TelestratorTool>("off");
  const [telestratorColor, setTelestratorColor] = useState<string>(TELESTRATOR_COLORS[0].hex);
  const [strokes, setStrokes] = useState<TelestratorStroke[]>([]);
  const [stamps, setStamps] = useState<TacticalStamp[]>([]);

  useEffect(() => {
    const onDropAntiOpSmoke = (ev: Event) => {
      const d = (ev as CustomEvent<{ u: number; v: number }>).detail;
      if (!d || typeof d.u !== "number" || typeof d.v !== "number") return;
      const b3d = Array.from(document.querySelectorAll<HTMLElement>("button")).find((b) => /3d holo/i.test(b.textContent || ""));
      if (b3d && !b3d.classList.contains("active") && b3d.getAttribute("aria-pressed") !== "true") b3d.click();
      setStamps((prev) => [
        ...prev.slice(-7),
        { kind: "smoke", u: d.u, v: d.v, color: "#A855F7" },
      ]);
    };
    window.addEventListener("aegis-drop-antiop-smoke", onDropAntiOpSmoke);
    return () => window.removeEventListener("aegis-drop-antiop-smoke", onDropAntiOpSmoke);
  }, []);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [hoverCard, setHoverCard] = useState<HoverCard | null>(null);
  const [playback, setPlayback] = useState({ key: "", seconds: 0, playing: false });
  const [speed, setSpeed] = useState(1);
  const [imageStatus, setImageStatus] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });

  const playhead = playback.key === replayKey ? playback.seconds : autoCue;
  const playing = Boolean(replayKey) && (playback.key === replayKey ? playback.playing : true);
  const imageFailed = !mapInfo?.display_image_url ||
    (imageStatus.url === mapInfo.display_image_url && imageStatus.failed);
  const fogTeam = (scoutingTeam?.trim() || opponentTeam.trim() || selectedTeam.trim()).trim();
  const fogMapName = mapInfo?.name ?? "";
  const fogScopeKey = `${fogTeam.toLocaleLowerCase()}|${fogMapName.toLocaleLowerCase()}|${side}`;
  const fogSpot = fogSpotRecord?.scopeKey === fogScopeKey ? fogSpotRecord.value : null;
  const fogRequestKey = `${fogScopeKey}|${fogClockWindow}|${fogMode ? "on" : "off"}|${fogSpot?.u ?? ""}|${fogSpot?.v ?? ""}|${fogSpot?.zone ?? ""}`;
  const fogIntel = fogIntelRecord?.requestKey === fogRequestKey ? fogIntelRecord.value : null;
  const fogError = fogRequestResult?.requestKey === fogRequestKey ? fogRequestResult.error : null;
  const fogLoading = Boolean(fogMode && fogMapName && fogTeam) && fogRequestResult?.requestKey !== fogRequestKey;
  const setFogSpot = (spot: { u: number; v: number; zone?: string } | null) => {
    setFogSpotRecord(spot ? { scopeKey: fogScopeKey, value: spot } : null);
  };
  const setFogIntel = (intel: FogOfWarResponse | null) => {
    setFogIntelRecord(intel ? { requestKey: fogRequestKey, value: intel } : null);
  };
  const setFogError = (error: string | null) => {
    setFogRequestResult(error == null ? null : { requestKey: fogRequestKey, error });
  };

  useEffect(() => {
    fogModeRef.current = fogMode;
    fogSpotRef.current = fogSpot;
    fogIntelRef.current = fogIntel;
  }, [fogMode, fogSpot, fogIntel]);

  useEffect(() => {
    if (!fogMode || !fogMapName || !fogTeam) return;
    let active = true;
    void fetchFogOfWar({
      team: fogTeam,
      mapName: fogMapName,
      side,
      spottedU: fogSpot?.u,
      spottedV: fogSpot?.v,
      spottedZone: fogSpot?.zone,
      clockWindow: fogClockWindow,
    })
      .then((response) => {
        if (!active) return;
        setFogIntelRecord({ requestKey: fogRequestKey, value: response });
        setFogRequestResult({ requestKey: fogRequestKey, error: null });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setFogIntelRecord(null);
        setFogRequestResult({
          requestKey: fogRequestKey,
          error: error instanceof Error ? error.message : "Unable to load Fog-of-War evidence.",
        });
      });
    return () => {
      active = false;
    };
  }, [fogMode, fogTeam, fogMapName, side, fogClockWindow, fogSpot?.u, fogSpot?.v, fogSpot?.zone, fogRequestKey]);

  const replayTrails = useMemo<ReplayPlayerTrail[]>(() => {
    if (!replay) return [];
    const setup = replay.timeline.find((e) => e.type === "economy_setup");
    const atkLow = (setup?.type === "economy_setup" ? setup.attacking_team ?? "" : "").toLowerCase();
    const map = new Map<string, ReplayPlayerTrail>();

    const ensurePlayer = (name: string, team: string, agent?: string | null) => {
      const key = name.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        const resolvedAgent = agent || replay.player_agents?.[key] || null;
        entry = {
          player: name,
          team,
          isAttack: Boolean(atkLow && team.toLowerCase() === atkLow),
          agent: resolvedAgent,
          deathTime: null,
          waypoints: [],
        };
        map.set(key, entry);
      } else if (!entry.agent && agent) {
        entry.agent = agent;
      }
      return entry;
    };

    for (const ev of replay.timeline) {
      if (typeof ev.clock_seconds !== "number" || !Number.isFinite(ev.clock_seconds)) continue;
      const t = ev.clock_seconds;
      if (ev.type === "ability_cast" && ev.position.u != null && ev.position.v != null) {
        const p = ensurePlayer(ev.player, ev.team ?? "", ev.agent);
        p.waypoints.push({ t, u: ev.position.u, v: ev.position.v });
      } else if (ev.type === "kill") {
        if (ev.sightline.killer_u != null && ev.sightline.killer_v != null) {
          const k = ensurePlayer(ev.killer, ev.killer_team ?? "");
          k.waypoints.push({ t, u: ev.sightline.killer_u, v: ev.sightline.killer_v });
        }
        if (ev.sightline.victim_u != null && ev.sightline.victim_v != null) {
          const v = ensurePlayer(ev.victim, ev.victim_team ?? "");
          v.waypoints.push({ t, u: ev.sightline.victim_u, v: ev.sightline.victim_v });
          v.deathTime = t;
        }
      }
    }

    return Array.from(map.values())
      .map((entry) => ({
        ...entry,
        waypoints: entry.waypoints.sort((a, b) => a.t - b.t),
      }))
      .filter((entry) => entry.waypoints.length > 0);
  }, [replay]);

  const stateRef = useRef<CanvasState>({
    mapInfo,
    operatorData,
    utilityData,
    riotAssets,
    matchupData,
    spotlightCallout,
    aimDirectionIndex: new Map(),
    replay,
    replayTrails,
    view25D,
    showHeatmap,
    showOperator,
    showAllDuels,
    showConfirmed,
    showCastOrigin,
    showAimInferred,
    showMatchupLayer,
    showAggregateInReplay,
    strokes,
    stamps,
  });

  useEffect(() => {
    heatmapRef.current = buildHeatmapCanvas(operatorData, utilityData, mapInfo?.name);
  }, [operatorData, utilityData, mapInfo?.name]);

  useEffect(() => {
    const aimDirectionIndex = new Map<string, CastToAimVector>();
    for (const vector of utilityData?.cast_to_aim_vectors ?? []) {
      aimDirectionIndex.set(
        aimDirectionKey(
          vector.series_id,
          vector.map_name,
          vector.round_number,
          vector.origin.u,
          vector.origin.v,
        ),
        vector,
      );
    }
    stateRef.current = {
      mapInfo,
      operatorData,
      utilityData,
      riotAssets,
      matchupData,
      spotlightCallout,
      aimDirectionIndex,
      replay,
    replayTrails,
      view25D,
      showHeatmap,
      showOperator,
      showAllDuels,
      showConfirmed,
      showCastOrigin,
      showAimInferred,
      showMatchupLayer,
      showAggregateInReplay,
      strokes,
      stamps,
    };
    evidenceCallbackRef.current = onEvidenceSelect;
  }, [
    mapInfo,
    operatorData,
    utilityData,
    riotAssets,
    matchupData,
    spotlightCallout,
    replay,
    replayTrails,
    view25D,
    showHeatmap,
    showOperator,
    showAllDuels,
    showConfirmed,
    showCastOrigin,
    showAimInferred,
    showMatchupLayer,
    showAggregateInReplay,
    strokes,
    stamps,
    onEvidenceSelect,
  ]);

  useEffect(() => {
    imageRef.current = null;
    imageFailedRef.current = false;
    const imageUrl = mapInfo?.display_image_url;
    if (!imageUrl) {
      imageFailedRef.current = true;
      return;
    }

    let active = true;
    const loadImage = (withCors: boolean) => {
      const image = new window.Image();
      if (withCors) image.crossOrigin = "anonymous";
      image.onload = () => {
        if (!active) return;
        imageRef.current = image;
        imageFailedRef.current = false;
        setImageStatus({ url: imageUrl, failed: false });
      };
      image.onerror = () => {
        if (!active) return;
        if (withCors) {
          loadImage(false);
          return;
        }
        imageFailedRef.current = true;
        setImageStatus({ url: imageUrl, failed: true });
      };
      image.src = imageUrl;
    };

    loadImage(true);
    return () => {
      active = false;
    };
  }, [mapInfo?.display_image_url]);

  useEffect(() => {
    playheadRef.current = autoCue;
    lastKillSfxRef.current = 0;
    bulletTimeUntilRef.current = 0;
    lastBulletTimeKillRef.current = "";
  }, [replayKey, autoCue]);

  const maxTime = replay
    ? Math.max(...replay.timeline.map(eventClock), 1)
    : 0;

  useEffect(() => {
    if (!playing || !replay) return;

    let frameId = 0;
    let previousFrame = 0;
    let lastDisplayUpdate = 0;
    const advance = (timestamp: number) => {
      if (previousFrame === 0) previousFrame = timestamp;
      const realElapsed = (timestamp - previousFrame) / 1000;
      previousFrame = timestamp;
      const current = playheadRef.current;
      const fullSpeedNext = current + realElapsed * speed;
      if (bulletTime && autoCam) {
        const crossedKill = replay.timeline.find((event) =>
          event.type === "kill" && typeof event.clock_seconds === "number" && event.clock_seconds > current && event.clock_seconds <= fullSpeedNext,
        );
        if (crossedKill?.type === "kill") {
          const killKey = `${replay.series_id}:${replay.round_number}:${crossedKill.kill_index ?? crossedKill.clock_seconds}:${crossedKill.killer}:${crossedKill.victim}`;
          if (lastBulletTimeKillRef.current !== killKey) {
            lastBulletTimeKillRef.current = killKey;
            bulletTimeUntilRef.current = timestamp + 650;
          }
        }
      }
      const effectiveSpeed = bulletTime && autoCam && timestamp < bulletTimeUntilRef.current ? speed * 0.35 : speed;
      const next = Math.min(maxTime, current + realElapsed * effectiveSpeed);
      playheadRef.current = next;

      // Subtle First Blood / elimination chime as new kills cross the playhead
      const killCount = replay.timeline.filter((e) =>
        e.type === "kill" && typeof e.clock_seconds === "number" && e.clock_seconds <= next,
      ).length;
      if (killCount > lastKillSfxRef.current) {
        lastKillSfxRef.current = killCount;
        playSfx("kill");
      }

      if (timestamp - lastDisplayUpdate > 50 || next >= maxTime) {
        setPlayback({ key: replayKey, seconds: next, playing: next < maxTime });
        lastDisplayUpdate = timestamp;
      }
      if (next >= maxTime) return;
      frameId = window.requestAnimationFrame(advance);
    };
    frameId = window.requestAnimationFrame(advance);
    return () => window.cancelAnimationFrame(frameId);
  }, [playing, replay, replayKey, maxTime, speed, autoCam, bulletTime]);

  // Live Smoke-Blocks-Operator occlusion summary
  const mapSniperVectors = useMemo(() => {
    const targetMap = mapInfo?.name.toLowerCase();
    if (!targetMap || !operatorData) return [];
    return operatorData.sightline_vectors.filter(
      (v) => v.map_name.toLowerCase() === targetMap && isSniperVector(v),
    );
  }, [operatorData, mapInfo?.name]);

  const smokeOcclusion = useMemo(() => {
    const smokes = stamps.filter((s) => s.kind === "smoke");
    if (smokes.length === 0 || mapSniperVectors.length === 0) {
      return { smokeCount: smokes.length, blocked: 0, total: mapSniperVectors.length, pct: 0 };
    }
    let blocked = 0;
    for (const v of mapSniperVectors) {
      if (findSmokeOcclusion(v, smokes) !== null) blocked += 1;
    }
    return {
      smokeCount: smokes.length,
      blocked,
      total: mapSniperVectors.length,
      pct: Math.round((blocked / mapSniperVectors.length) * 100),
    };
  }, [stamps, mapSniperVectors]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let frameId = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;

    const getAbilityIconImage = (url: string): HTMLImageElement | null => {
      const cache = abilityImgCacheRef.current;
      const existing = cache[url];
      if (existing) {
        return existing.complete && existing.naturalWidth > 0 ? existing : null;
      }
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.src = url;
      cache[url] = img;
      return null;
    };

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      pixelRatio = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };

    const drawGrid = (rect: MapRect) => {
      context.save();
      context.strokeStyle = "rgba(148,163,184,.12)";
      context.lineWidth = 1;
      for (let column = 0; column <= 10; column += 1) {
        const x = rect.x + (rect.width * column) / 10;
        context.beginPath();
        context.moveTo(x, rect.y);
        context.lineTo(x, rect.y + rect.height);
        context.stroke();
      }
      for (let row = 0; row <= 10; row += 1) {
        const y = rect.y + (rect.height * row) / 10;
        context.beginPath();
        context.moveTo(rect.x, y);
        context.lineTo(rect.x + rect.width, y);
        context.stroke();
      }
      context.strokeStyle = "rgba(0,174,239,.35)";
      context.setLineDash([4, 8]);
      context.strokeRect(rect.x, rect.y, rect.width, rect.height);
      context.restore();
    };

    const drawSightline = (
      vector: SightlineVector,
      rect: MapRect,
      evidence: RoundEvidence,
      hits: CanvasHit[],
      alpha = 1,
      mode: "sniper" | "duel" | "replay" = "sniper",
      replayAgeSeconds?: number,
      killIndex?: number,
      isOpeningDuel?: boolean,
      smokeHitT: number | null = null,
    ) => {
      const startX = rect.x + vector.killer_u * rect.width;
      const startY = rect.y + vector.killer_v * rect.height;
      const endX = rect.x + vector.victim_u * rect.width;
      const endY = rect.y + vector.victim_v * rect.height;
      const color = mode === "duel" ? "#94A3B8" : isOpeningDuel ? "#F59E0B" : weaponColor(vector.weapon_name);

      // Smoke-Occluded Sniper Sightline Physics (Sprint C)
      if (mode === "sniper" && smokeHitT !== null) {
        const hitX = startX + (endX - startX) * smokeHitT;
        const hitY = startY + (endY - startY) * smokeHitT;

        context.save();
        // Pre-smoke truncated laser segment
        context.globalAlpha = alpha * 0.55;
        context.strokeStyle = "#F59E0B";
        context.lineWidth = 1.6;
        context.beginPath();
        context.moveTo(startX, startY);
        context.lineTo(hitX, hitY);
        context.stroke();

        // Post-smoke severed ghost beam
        context.globalAlpha = alpha * 0.22;
        context.strokeStyle = "#94A3B8";
        context.lineWidth = 1.2;
        context.setLineDash([3, 5]);
        context.beginPath();
        context.moveTo(hitX, hitY);
        context.lineTo(endX, endY);
        context.stroke();
        context.setLineDash([]);

        // Occlusion spark on smoke boundary
        context.globalAlpha = alpha * 0.95;
        context.fillStyle = "#10B981";
        context.shadowColor = "#10B981";
        context.shadowBlur = 10;
        context.beginPath();
        context.arc(hitX, hitY, 3.8, 0, Math.PI * 2);
        context.fill();

        context.shadowBlur = 0;
        context.fillStyle = "#CBD5E1";
        context.beginPath();
        context.arc(startX, startY, 2.5, 0, Math.PI * 2);
        context.fill();
        context.restore();

        const sector = vector.callout ? ` · ${vector.callout}` : "";
        hits.push({
          kind: "engagement",
          x: startX,
          y: startY,
          x2: endX,
          y2: endY,
          label: `☁ SMOKE BLOCKED · ${vector.weapon_name ?? "Sniper"} (${vector.killer} → ${vector.victim})`,
          detail: `${vector.map_name}${sector} · round ${vector.round_number}`,
          evidence,
        });
        return;
      }

      const isTracerAnimating = mode === "replay" && replayAgeSeconds !== undefined && replayAgeSeconds >= 0 && replayAgeSeconds < 0.35;
      const travelT = isTracerAnimating ? Math.max(0.08, Math.min(1, replayAgeSeconds / 0.32)) : 1;
      const curEndX = startX + (endX - startX) * travelT;
      const curEndY = startY + (endY - startY) * travelT;

      context.save();
      context.globalAlpha = alpha;
      context.strokeStyle = color;
      context.lineWidth = mode === "replay" ? 2.6 : mode === "duel" ? 1.2 : 2.1;
      if (mode !== "duel") {
        context.shadowColor = color;
        context.shadowBlur = mode === "replay" ? 16 : 11;
      }
      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(curEndX, curEndY);
      context.stroke();

      if (isTracerAnimating) {
        context.fillStyle = "#FFFFFF";
        context.shadowColor = "#FFFFFF";
        context.shadowBlur = 14;
        context.beginPath();
        context.arc(curEndX, curEndY, 4.5, 0, Math.PI * 2);
        context.fill();
      }

      context.shadowBlur = 0;
      context.fillStyle = mode === "duel" ? "#CBD5E1" : "#F8FAFC";
      context.beginPath();
      context.arc(startX, startY, mode === "replay" ? 3.8 : mode === "duel" ? 2.2 : 3.2, 0, Math.PI * 2);
      context.fill();

      if (!isTracerAnimating) {
        context.fillStyle = color;
        context.beginPath();
        context.arc(endX, endY, mode === "replay" ? 4.8 : mode === "duel" ? 2.8 : 4.2, 0, Math.PI * 2);
        context.fill();
      }

      if (mode === "replay" && replayAgeSeconds !== undefined && replayAgeSeconds >= 0.25 && replayAgeSeconds <= 1.05) {
        const wave = (replayAgeSeconds - 0.25) / 0.8;
        context.strokeStyle = color;
        context.globalAlpha = (1 - wave) * 0.85;
        context.lineWidth = 2;
        context.beginPath();
        context.arc(endX, endY, 6 + wave * 26, 0, Math.PI * 2);
        context.stroke();
      }

      if (mode === "replay" && killIndex && !isTracerAnimating) {
        const midX = (startX + endX) / 2;
        const midY = (startY + endY) / 2;
        context.globalAlpha = Math.max(0.75, alpha);
        context.fillStyle = "rgba(7, 11, 20, 0.94)";
        context.strokeStyle = color;
        context.lineWidth = 1.4;
        context.beginPath();
        context.arc(midX, midY, 8.5, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.fillStyle = "#F8FAFC";
        context.font = "bold 9px ui-monospace, monospace";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(String(killIndex), midX, midY + 0.5);
      }

      context.restore();

      const sector = vector.callout ? ` · ${vector.callout}` : "";
      hits.push({
        kind: "engagement",
        x: startX,
        y: startY,
        x2: endX,
        y2: endY,
        label: `${vector.weapon_name ?? "Engagement"} · ${vector.killer} → ${vector.victim}`,
        detail: `${vector.map_name}${sector} · round ${vector.round_number}`,
        evidence,
      });
    };

    const drawUtilityPoint = (
      point: UtilityPoint,
      rect: MapRect,
      map: MapInfo | null,
      aimDirectionIndex: Map<string, CastToAimVector>,
      riotAssetsBundle: RiotAssetBundle | null,
      evidence: RoundEvidence,
      hits: CanvasHit[],
      alpha = 1,
      compact = false,
      replayAgeSeconds?: number,
    ) => {
      const x = rect.x + point.u * rect.width;
      const y = rect.y + point.v * rect.height;
      context.save();
      context.globalAlpha = alpha;
      if (replayAgeSeconds !== undefined && replayAgeSeconds >= 0 && replayAgeSeconds <= 0.95) {
        const bloom = replayAgeSeconds / 0.95;
        context.strokeStyle = PLACEMENT_COLORS[point.placement_confidence];
        context.globalAlpha = (1 - bloom) * 0.7;
        context.lineWidth = 1.8;
        context.beginPath();
        context.arc(x, y, 7 + bloom * 22, 0, Math.PI * 2);
        context.stroke();
        context.globalAlpha = alpha;
      }
      if (point.placement_confidence === "aim_inferred" && map) {
        const direction = aimDirectionIndex.get(
          aimDirectionKey(
            point.series_id,
            point.map_name,
            point.round_number,
            point.u,
            point.v,
          ),
        );
        if (direction?.aim_vector) {
          drawAimRay(
            context,
            x,
            y,
            direction.aim_vector.x,
            direction.aim_vector.y,
            map,
            rect,
          );
        }
      }

      let drewIcon = false;
      if (replayAgeSeconds !== undefined && riotAssetsBundle) {
        const abilityAsset = findAbilityAsset(riotAssetsBundle, point.agent, point.ability_name);
        if (abilityAsset?.display_icon) {
          const iconImg = getAbilityIconImage(abilityAsset.display_icon);
          if (iconImg) {
            context.fillStyle = "rgba(8, 13, 24, 0.9)";
            context.strokeStyle = PLACEMENT_COLORS[point.placement_confidence];
            context.lineWidth = 1.4;
            context.beginPath();
            context.arc(x, y, 9.5, 0, Math.PI * 2);
            context.fill();
            context.stroke();
            context.drawImage(iconImg, x - 6.5, y - 6.5, 13, 13);
            drewIcon = true;
          }
        }
      }

      if (!drewIcon) {
        drawPlacement(context, x, y, point.placement_confidence, compact);
      }

      context.restore();
      hits.push({
        kind: "utility",
        x,
        y,
        label: `${point.agent ?? "UTILITY"} · ${point.ability_name.replaceAll("-", " ")}`,
        detail: `${point.placement_confidence.replaceAll("_", " ")} · ${point.map_name} R${point.round_number}`,
        evidence,
      });
    };

    const renderFrame = (now: number) => {
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#080D17";
      context.fillRect(0, 0, width, height);
      const state = stateRef.current;
      const image = imageRef.current;
      const padBottom = state.replay ? 68 : 22;
      const maxWidth = Math.max(0, width - 34);
      const maxHeight = Math.max(0, height - 18 - padBottom);
      const rect: MapRect = { x: 17, y: 12, width: maxWidth, height: maxHeight };

      if (image && image.naturalWidth > 0) {
        const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
        rect.width = image.naturalWidth * scale;
        rect.height = image.naturalHeight * scale;
        rect.x = (width - rect.width) / 2;
        rect.y = 12 + (maxHeight - rect.height) / 2;
        context.drawImage(image, rect.x, rect.y, rect.width, rect.height);
        context.fillStyle = state.replay ? "rgba(7,10,18,.52)" : "rgba(7,10,18,.34)";
        context.fillRect(rect.x, rect.y, rect.width, rect.height);
        drawGrid(rect);
      } else {
        drawGrid(rect);
        context.fillStyle = "rgba(148,163,184,.58)";
        context.font = "10px ui-monospace, monospace";
        context.fillText(
          imageFailedRef.current ? "MAP ART UNAVAILABLE · CALIBRATED GRID VIEW" : "LOADING MAP DISPLAY",
          rect.x + 12,
          rect.y + 22,
        );
      }
      mapRectRef.current = rect;

      const hits: CanvasHit[] = [];
      const selectedMap = state.mapInfo?.name.toLowerCase();
      const renderAggregate = !state.replay || state.showAggregateInReplay;
      const aggAlpha = state.replay ? 0.16 : 1;
      const pulsePhase = (now % 2400) / 2400;
      const spotlight = state.replay ? null : state.spotlightCallout;
      const placedLabels: Array<{ x: number; y: number }> = [];
      const smokeStamps = state.stamps.filter((s) => s.kind === "smoke");

      const placeLabelY = (x: number, preferredY: number) => {
        let labelY = preferredY;
        for (const prev of placedLabels) {
          if (Math.abs(x - prev.x) < 74 && Math.abs(labelY - prev.y) < 16) {
            labelY = prev.y + 16;
          }
        }
        placedLabels.push({ x, y: labelY });
        return labelY;
      };

      if (renderAggregate && state.showHeatmap && heatmapRef.current) {
        context.save();
        context.globalAlpha = state.replay ? 0.22 : 0.72;
        context.drawImage(heatmapRef.current, rect.x, rect.y, rect.width, rect.height);
        context.restore();
      }

      if (renderAggregate && state.showAllDuels && state.operatorData) {
        for (const vector of state.operatorData.sightline_vectors) {
          if (vector.map_name.toLowerCase() !== selectedMap) continue;
          if (isSniperVector(vector)) continue;
          const isSpot = matchesSpotlight(spotlight, vector.callout);
          const alpha = spotlight ? (isSpot ? 0.72 : 0.08) : (state.replay ? 0.1 : 0.34);
          drawSightline(
            vector,
            rect,
            { series_id: vector.series_id, map_name: vector.map_name, round_number: vector.round_number },
            hits,
            alpha,
            "duel",
          );
        }
      }

      const mapZones = (renderAggregate && state.showOperator && state.operatorData)
        ? state.operatorData.danger_zones.filter((zone) => zone.map_name.toLowerCase() === selectedMap)
        : [];

      for (const zone of mapZones) {
        const x = rect.x + zone.center.u * rect.width;
        const y = rect.y + zone.center.v * rect.height;
        const rawRadius = zone.radius_uv
          ? zone.radius_uv * Math.min(rect.width, rect.height)
          : 14 + Math.sqrt(zone.sample_count) * 6;
        const radius = Math.max(18, Math.min(62, rawRadius));
        const color = weaponColor(zone.weapon_name);
        const isSpot = matchesSpotlight(spotlight, zone.callout, zone.site ? `Site ${zone.site}` : null);
        const zoneAlpha = spotlight ? (isSpot ? 1 : 0.16) : aggAlpha;

        context.save();
        context.globalAlpha = zoneAlpha;
        const halo = context.createRadialGradient(x, y, 2, x, y, radius);
        halo.addColorStop(0, `${color}66`);
        halo.addColorStop(0.7, `${color}22`);
        halo.addColorStop(1, `${color}00`);
        context.fillStyle = halo;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();

        context.strokeStyle = `${color}cc`;
        context.lineWidth = isSpot ? 2.1 : 1.4;
        context.setLineDash([4, 4]);
        context.beginPath();
        context.arc(x, y, radius * 0.72, 0, Math.PI * 2);
        context.stroke();
        context.setLineDash([]);

        if (!state.replay && ((zone.round_win_rate ?? 0) >= 0.75 || zone.sample_count >= 3 || isSpot)) {
          context.strokeStyle = color;
          context.globalAlpha = zoneAlpha * (1 - pulsePhase) * 0.48;
          context.lineWidth = 1.4;
          context.beginPath();
          context.arc(x, y, radius * (0.65 + pulsePhase * 0.65), 0, Math.PI * 2);
          context.stroke();
        }
        context.restore();

        if (isSpot) {
          drawTargetReticle(context, x, y, radius * 0.78, now, "#00AEEF");
        }
      }

      if (renderAggregate && state.utilityData) {
        const showAnyUtility = state.showConfirmed || state.showCastOrigin || state.showAimInferred;
        if (showAnyUtility) {
          for (const point of state.utilityData.minimap_points) {
            if (point.map_name.toLowerCase() !== selectedMap) continue;
            if (point.placement_confidence === "confirmed_placement" && !state.showConfirmed) continue;
            if (point.placement_confidence === "cast_origin" && !state.showCastOrigin) continue;
            if (point.placement_confidence === "aim_inferred" && !state.showAimInferred) continue;
            const baseAlpha = point.placement_confidence === "cast_origin"
              ? (state.replay ? 0.12 : 0.42)
              : (state.replay ? 0.18 : 0.88);
            drawUtilityPoint(
              point,
              rect,
              state.mapInfo,
              state.aimDirectionIndex,
              state.riotAssets,
              { series_id: point.series_id, map_name: point.map_name, round_number: point.round_number },
              hits,
              spotlight ? baseAlpha * 0.25 : baseAlpha,
              point.placement_confidence === "cast_origin",
            );
          }
        }
      }

      // Sniper sightlines (with real-time Smoke Dome occlusion physics!)
      if (renderAggregate && state.showOperator && state.operatorData) {
        for (const vector of state.operatorData.sightline_vectors) {
          if (vector.map_name.toLowerCase() !== selectedMap) continue;
          if (!isSniperVector(vector)) continue;
          const isSpot = matchesSpotlight(spotlight, vector.callout);
          const alpha = spotlight ? (isSpot ? 1 : 0.16) : (state.replay ? 0.16 : 0.94);
          const smokeHitT = !state.replay && smokeStamps.length > 0
            ? findSmokeOcclusion(vector, smokeStamps)
            : null;
          drawSightline(
            vector,
            rect,
            { series_id: vector.series_id, map_name: vector.map_name, round_number: vector.round_number },
            hits,
            alpha,
            "sniper",
            undefined,
            undefined,
            undefined,
            smokeHitT,
          );
        }
      }

      // Head-to-Head Matchup Collision & Exploit Overlay
      if (
        renderAggregate &&
        state.showMatchupLayer &&
        state.matchupData &&
        state.matchupData.map_name.toLowerCase() === selectedMap
      ) {
        const dashOffset = -(now * 0.025);
        const topExploit = state.matchupData.exploit_lanes[0];
        if (topExploit) {
          const ex = rect.x + topExploit.center.u * rect.width;
          const ey = rect.y + topExploit.center.v * rect.height;
          const sx = rect.x + 0.5 * rect.width;
          const sy = rect.y + 0.88 * rect.height;
          context.save();
          context.globalAlpha = aggAlpha * 0.72;
          context.strokeStyle = "#10B981";
          context.lineWidth = 2.2;
          context.setLineDash([8, 6]);
          context.lineDashOffset = dashOffset;
          context.beginPath();
          context.moveTo(sx, sy);
          context.quadraticCurveTo((sx + ex) / 2, Math.min(sy, ey) + 28, ex, ey);
          context.stroke();
          context.restore();
        }
        for (const col of state.matchupData.collision_zones.slice(0, 2)) {
          const cx = rect.x + col.center.u * rect.width;
          const cy = rect.y + col.center.v * rect.height;
          const sx = rect.x + 0.5 * rect.width;
          const sy = rect.y + 0.88 * rect.height;
          context.save();
          context.globalAlpha = aggAlpha * 0.45;
          context.strokeStyle = "#00AEEF";
          context.lineWidth = 1.6;
          context.setLineDash([6, 6]);
          context.lineDashOffset = dashOffset;
          context.beginPath();
          context.moveTo(sx, sy);
          context.lineTo(cx, cy);
          context.stroke();
          context.restore();
        }

        for (const lane of state.matchupData.exploit_lanes.slice(0, 2)) {
          const x = rect.x + lane.center.u * rect.width;
          const y = rect.y + lane.center.v * rect.height;
          const radius = 32;
          const isSpot = matchesSpotlight(spotlight, lane.label, lane.site);
          const laneAlpha = spotlight ? (isSpot ? 1 : 0.18) : aggAlpha;

          context.save();
          context.globalAlpha = laneAlpha;
          const glow = context.createRadialGradient(x, y, 4, x, y, radius);
          glow.addColorStop(0, "rgba(16, 185, 129, 0.36)");
          glow.addColorStop(1, "rgba(16, 185, 129, 0)");
          context.fillStyle = glow;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.fill();

          context.strokeStyle = "#10B981";
          context.lineWidth = isSpot ? 2.4 : 1.8;
          context.setLineDash([5, 4]);
          context.beginPath();
          context.arc(x, y, radius * 0.78, 0, Math.PI * 2);
          context.stroke();
          context.setLineDash([]);
          context.restore();

          if (state.view25D && !state.replay) {
            drawHoloPillar(context, x, y, Math.max(26, lane.exploit_score * 0.55), "#10B981", `E${lane.exploit_score}`, laneAlpha);
          } else {
            context.save();
            context.globalAlpha = laneAlpha;
            context.fillStyle = "rgba(6, 28, 22, 0.92)";
            context.beginPath();
            context.arc(x, y, 12, 0, Math.PI * 2);
            context.fill();
            context.strokeStyle = "#10B981";
            context.lineWidth = 1.4;
            context.stroke();
            context.fillStyle = "#6EE7B7";
            context.font = "bold 8.5px ui-monospace, monospace";
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText(`E${lane.exploit_score}`, x, y + 0.5);
            context.restore();
          }

          if (isSpot) drawTargetReticle(context, x, y, radius * 0.82, now, "#10B981");

          if (!state.replay) {
            const labelY = placeLabelY(x, y + 20);
            drawCalloutPill(context, `EXPLOIT · ${lane.label}`, x, labelY, "#10B981", "rgba(6, 28, 22, 0.92)", laneAlpha);
            if (lane.evidence_rounds[0]) {
              hits.push({
                kind: "danger_zone",
                x,
                y,
                radius: 26,
                label: `GREEN EXPLOIT · ${lane.label} (Score ${lane.exploit_score})`,
                detail: `${Math.round(lane.defense_utility_share * 100)}% def utility (${lane.defense_utility_casts} casts) · ${lane.defense_sniper_kills} sniper K`,
                evidence: lane.evidence_rounds[0],
              });
            }
          }
        }

        for (const [idx, zone] of state.matchupData.collision_zones.slice(0, 3).entries()) {
          const x = rect.x + zone.center.u * rect.width;
          const y = rect.y + zone.center.v * rect.height;
          const radius = Math.max(24, Math.min(48, zone.radius_uv * Math.min(rect.width, rect.height)));
          const isSpot = matchesSpotlight(spotlight, zone.callout);
          const colAlpha = spotlight ? (isSpot ? 1 : 0.18) : aggAlpha;

          context.save();
          context.globalAlpha = colAlpha;
          const glow = context.createRadialGradient(x, y, 4, x, y, radius);
          glow.addColorStop(0, "rgba(255, 70, 85, 0.44)");
          glow.addColorStop(0.7, "rgba(255, 70, 85, 0.16)");
          glow.addColorStop(1, "rgba(255, 70, 85, 0)");
          context.fillStyle = glow;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.fill();

          context.strokeStyle = "#FF4655";
          context.lineWidth = isSpot ? 2.6 : 2;
          context.beginPath();
          context.arc(x, y, radius * 0.72, 0, Math.PI * 2);
          context.stroke();

          if (!state.replay && (idx < 2 || isSpot)) {
            context.strokeStyle = "#FF4655";
            context.globalAlpha = colAlpha * (1 - pulsePhase) * 0.5;
            context.lineWidth = 1.4;
            context.beginPath();
            context.arc(x, y, radius * (0.7 + pulsePhase * 0.65), 0, Math.PI * 2);
            context.stroke();
          }
          context.restore();

          if (state.view25D && !state.replay) {
            drawHoloPillar(context, x, y, Math.max(30, zone.risk_score * 0.68), "#FF4655", `R${zone.risk_score}`, colAlpha);
          } else {
            context.save();
            context.globalAlpha = colAlpha;
            context.fillStyle = "rgba(38, 9, 14, 0.94)";
            context.beginPath();
            context.arc(x, y, 12.5, 0, Math.PI * 2);
            context.fill();
            context.strokeStyle = "#FF707D";
            context.lineWidth = 1.5;
            context.stroke();
            context.fillStyle = "#FCA5A5";
            context.font = "bold 8.5px ui-monospace, monospace";
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText(`R${zone.risk_score}`, x, y + 0.5);
            context.restore();
          }

          if (isSpot) drawTargetReticle(context, x, y, radius * 0.82, now, "#FF4655");

          if (!state.replay) {
            const labelY = placeLabelY(x, y - (state.view25D ? 72 : 20));
            drawCalloutPill(context, `COLLISION · ${zone.callout}`, x, labelY, "#FF4655", "rgba(38, 9, 14, 0.92)", colAlpha);
            if (zone.evidence_rounds[0]) {
              hits.push({
                kind: "danger_zone",
                x,
                y,
                radius: radius * 0.75,
                label: `RED COLLISION · ${zone.callout} (Risk ${zone.risk_score})`,
                detail: `${zone.defense_kills} def kills (${zone.weapon_name}) vs ${zone.attack_engagements} atk duels`,
                evidence: zone.evidence_rounds[0],
              });
            }
          }
        }
      }

      const calloutPillGroups = new Map<string, { x: number; y: number; weapons: string[]; color: string; alpha: number }>();
      for (const zone of mapZones) {
        const x = rect.x + zone.center.u * rect.width;
        const y = rect.y + zone.center.v * rect.height;
        const rawRadius = zone.radius_uv
          ? zone.radius_uv * Math.min(rect.width, rect.height)
          : 14 + Math.sqrt(zone.sample_count) * 6;
        const radius = Math.max(18, Math.min(62, rawRadius));
        const color = weaponColor(zone.weapon_name);
        const isSpot = matchesSpotlight(spotlight, zone.callout, zone.site ? `Site ${zone.site}` : null);
        const zoneAlpha = spotlight ? (isSpot ? 1 : 0.18) : aggAlpha;

        if (state.view25D && !state.replay) {
          const pillarHeight = Math.min(82, 26 + zone.sample_count * 9 + (zone.round_win_rate ?? 0.5) * 16);
          drawHoloPillar(context, x, y, pillarHeight, color, `${zone.sample_count}K`, zoneAlpha);
        } else {
          context.save();
          context.globalAlpha = zoneAlpha;
          context.fillStyle = "rgba(10,16,32,.9)";
          context.beginPath();
          context.arc(x, y, 10.5, 0, Math.PI * 2);
          context.fill();
          context.strokeStyle = color;
          context.lineWidth = 1.4;
          context.stroke();
          context.fillStyle = "#F8FAFC";
          context.font = "bold 9px ui-monospace, monospace";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(`${zone.sample_count}K`, x, y + 0.5);
          context.restore();
        }

        if (!state.replay && zone.callout) {
          const key = zone.callout.toLowerCase();
          const weaponTag = shortWeapon(zone.weapon_name);
          const existing = calloutPillGroups.get(key);
          if (existing) {
            if (!existing.weapons.includes(weaponTag)) existing.weapons.push(weaponTag);
            existing.x = (existing.x + x) / 2;
            existing.y = Math.max(existing.y, y);
            existing.alpha = Math.max(existing.alpha, zoneAlpha);
          } else {
            calloutPillGroups.set(key, { x, y, weapons: [weaponTag], color, alpha: zoneAlpha });
          }
        }

        if (!state.replay && zone.evidence_rounds[0]) {
          const wrText = zone.round_win_rate != null
            ? ` · ${Math.round(zone.round_win_rate * 100)}% WR`
            : "";
          const zoneTitle = zone.callout
            ? `${zone.callout.toUpperCase()} · ${(zone.weapon_name ?? "SNIPER").toUpperCase()}`
            : `DANGER ZONE · ${(zone.weapon_name ?? "SNIPER").toUpperCase()}`;
          hits.push({
            kind: "danger_zone",
            x,
            y,
            radius: radius * 0.75,
            label: `${zoneTitle} (${zone.sample_count} kills)`,
            detail: `${zone.cluster_rounds}/${zone.sample_rounds} rounds${wrText} · ${zone.confidence_label.replace("_", " ")}`,
            evidence: zone.evidence_rounds[0],
          });
        }
      }

      if (!state.replay) {
        for (const [calloutLower, group] of calloutPillGroups.entries()) {
          const pillText = group.weapons.length > 1
            ? `${calloutLower} · ${group.weapons.join("+")}`
            : calloutLower;
          const labelY = placeLabelY(group.x, group.y + 19);
          drawCalloutPill(context, pillText, group.x, labelY, `${group.color}bb`, "rgba(7, 11, 20, 0.9)", group.alpha);
        }
      }

      if (state.replay) {
        const currentT = playheadRef.current;
        const visibleEvents = getVisibleEvents(state.replay, currentT);
        let fallbackKillIdx = 0;
        for (const event of visibleEvents) {
          const age = currentT - eventClock(event);
          if (event.type === "ability_cast" && event.position.u != null && event.position.v != null) {
            const point: UtilityPoint = {
              u: event.position.u,
              v: event.position.v,
              placement_confidence: event.placement_confidence,
              agent: event.agent,
              ability_name: event.ability_name,
              player: event.player,
              series_id: state.replay.series_id,
              map_name: state.replay.map_name,
              round_number: state.replay.round_number,
              clock_seconds: event.clock_seconds,
            };
            drawUtilityPoint(
              point,
              rect,
              state.mapInfo,
              state.aimDirectionIndex,
              state.riotAssets,
              eventEvidence(state.replay),
              hits,
              age <= 4 ? 1 : Math.max(0.28, 1 - (age - 4) * 0.14),
              false,
              age,
            );
          } else if (
            event.type === "kill" &&
            event.sightline.killer_u != null && event.sightline.killer_v != null &&
            event.sightline.victim_u != null && event.sightline.victim_v != null
          ) {
            fallbackKillIdx += 1;
            const vector: SightlineVector = {
              killer_u: event.sightline.killer_u,
              killer_v: event.sightline.killer_v,
              victim_u: event.sightline.victim_u,
              victim_v: event.sightline.victim_v,
              weapon_name: event.weapon_name,
              callout: event.callout ?? undefined,
              killer: event.killer,
              victim: event.victim,
              series_id: state.replay.series_id,
              map_name: state.replay.map_name,
              round_number: state.replay.round_number,
            };
            drawSightline(
              vector,
              rect,
              eventEvidence(state.replay),
              hits,
              age <= 4.5 ? 1 : Math.max(0.38, 1 - (age - 4.5) * 0.12),
              "replay",
              age,
              event.kill_index ?? fallbackKillIdx,
              event.is_opening_duel,
            );
          }
        }
      }

      // Signature Replay VFX: Sniper Tracer Beams, Impact Shockwaves & Ability Cast Shaders (Sprint I)
      if (state.replay) {
        const curT = playheadRef.current;
        for (const ev of state.replay.timeline) {
          if (typeof ev.clock_seconds !== "number" || !Number.isFinite(ev.clock_seconds)) continue;
          const evT = ev.clock_seconds;
          const age = curT - evT;
          if (age < 0 || age > 2.0) continue;

          if (ev.type === "kill" && age <= 1.0) {
            const s = ev.sightline;
            if (s.killer_u != null && s.killer_v != null && s.victim_u != null && s.victim_v != null) {
              const kx = rect.x + s.killer_u * rect.width;
              const ky = rect.y + s.killer_v * rect.height;
              const vx = rect.x + s.victim_u * rect.width;
              const vy = rect.y + s.victim_v * rect.height;
              const fade = 1 - age;
              const isSniper = Boolean(ev.is_sniper || /operator|marshal|outlaw/i.test(ev.weapon_name || ""));

              context.save();
              // Glowing laser tracer beam
              context.strokeStyle = isSniper ? `rgba(255, 70, 85, ${fade})` : `rgba(56, 189, 248, ${fade * 0.9})`;
              context.lineWidth = isSniper ? 3.2 : 1.8;
              context.shadowColor = isSniper ? "#FF4655" : "#38BDF8";
              context.shadowBlur = isSniper ? 16 : 8;
              context.beginPath();
              context.moveTo(kx, ky);
              context.lineTo(vx, vy);
              context.stroke();
              context.shadowBlur = 0;

              // Expanding kill impact shockwave ring at victim position
              context.strokeStyle = isSniper ? `rgba(251, 191, 36, ${fade})` : `rgba(255, 70, 85, ${fade * 0.85})`;
              context.lineWidth = 2.2;
              context.beginPath();
              context.arc(vx, vy, 6 + age * (isSniper ? 48 : 30), 0, Math.PI * 2);
              context.stroke();

              // Muzzle flash star at killer
              if (age < 0.25) {
                context.fillStyle = `rgba(254, 240, 138, ${1 - age * 4})`;
                context.beginPath();
                context.arc(kx, ky, isSniper ? 9 : 5, 0, Math.PI * 2);
                context.fill();
              }
              context.restore();
            }
          } else if (ev.type === "ability_cast" && ev.position.u != null && ev.position.v != null && age <= 1.8) {
            const ax = rect.x + ev.position.u * rect.width;
            const ay = rect.y + ev.position.v * rect.height;
            const ab = (ev.ability_name || "").toLowerCase();
            const p = age / 1.8;
            context.save();
            if (/recon|haunt|drone|dart|eye|prowler|seeker/.test(ab)) {
              context.strokeStyle = `rgba(56, 189, 248, ${(1 - p) * 0.9})`;
              context.lineWidth = 2;
              context.beginPath();
              context.arc(ax, ay, 8 + p * 64, 0, Math.PI * 2);
              context.stroke();
            } else if (/smoke|cover|ruse|nebula|cloud|orb|screen|cascade|wall/.test(ab)) {
              const r = 14 + p * 22;
              const g = context.createRadialGradient(ax, ay, 2, ax, ay, r);
              g.addColorStop(0, `rgba(168, 85, 247, ${(1 - p) * 0.45})`);
              g.addColorStop(1, "rgba(56, 189, 248, 0)");
              context.fillStyle = g;
              context.beginPath();
              context.arc(ax, ay, r, 0, Math.PI * 2);
              context.fill();
            } else if (/flash|blind|paranoia|curveball|dizzy|fault|stun/.test(ab)) {
              context.strokeStyle = `rgba(253, 224, 71, ${(1 - p) * 0.95})`;
              context.lineWidth = 2;
              context.beginPath();
              context.arc(ax, ay, 6 + p * 34, 0, Math.PI * 2);
              context.stroke();
            }
            context.restore();
          }
        }
      }

      // Animated Broadcast Agent Motion Trails & Gliding Tokens (Sprint F1)
      if (state.replay && state.replayTrails && state.replayTrails.length > 0) {
        const currentT = playheadRef.current;
        for (const trail of state.replayTrails) {
          const pts = trail.waypoints;
          if (pts.length === 0) continue;
          const firstT = pts[0].t;
          if (currentT < Math.max(0, firstT - 4.0)) continue;
          if (trail.deathTime !== null && currentT > trail.deathTime + 1.2) continue;

          let curU = pts[0].u;
          let curV = pts[0].v;
          const visited: Array<{ u: number; v: number }> = [];

          if (currentT <= firstT) {
            curU = pts[0].u;
            curV = pts[0].v;
            visited.push({ u: curU, v: curV });
          } else {
            let found = false;
            for (let i = 0; i < pts.length; i += 1) {
              if (pts[i].t <= currentT) {
                visited.push({ u: pts[i].u, v: pts[i].v });
                curU = pts[i].u;
                curV = pts[i].v;
              } else {
                const prev = pts[Math.max(0, i - 1)];
                const span = Math.max(0.05, pts[i].t - prev.t);
                const frac = Math.max(0, Math.min(1, (currentT - prev.t) / span));
                curU = prev.u + (pts[i].u - prev.u) * frac;
                curV = prev.v + (pts[i].v - prev.v) * frac;
                visited.push({ u: curU, v: curV });
                found = true;
                break;
              }
            }
            if (!found) {
              curU = pts[pts.length - 1].u;
              curV = pts[pts.length - 1].v;
            }
          }

          const teamColor = trail.isAttack ? "#00AEEF" : "#FF4655";
          const isDying = trail.deathTime !== null && currentT >= trail.deathTime;

          // Draw subtle glowing motion ribbon
          if (visited.length >= 2) {
            context.save();
            context.strokeStyle = teamColor;
            context.globalAlpha = isDying ? 0.22 : 0.42;
            context.lineWidth = 2;
            context.setLineDash([4, 4]);
            context.beginPath();
            const recent = visited.slice(-4);
            recent.forEach((pt, idx) => {
              const px = rect.x + pt.u * rect.width;
              const py = rect.y + pt.v * rect.height;
              if (idx === 0) context.moveTo(px, py);
              else context.lineTo(px, py);
            });
            context.stroke();
            context.restore();
          }

          // Draw gliding circular Agent token
          const tx = rect.x + curU * rect.width;
          const ty = rect.y + curV * rect.height;
          const agentAsset = state.riotAssets ? findAgentAsset(state.riotAssets, trail.agent) : null;
          const agentImg = agentAsset?.display_icon ? getAbilityIconImage(agentAsset.display_icon) : null;

          context.save();
          context.globalAlpha = isDying ? 0.35 : 0.96;
          context.beginPath();
          context.arc(tx, ty, 10.5, 0, Math.PI * 2);
          context.fillStyle = "rgba(7, 10, 18, 0.92)";
          context.fill();
          context.strokeStyle = teamColor;
          context.lineWidth = 1.8;
          context.shadowColor = teamColor;
          context.shadowBlur = 8;
          context.stroke();
          context.shadowBlur = 0;

          if (agentImg) {
            context.beginPath();
            context.arc(tx, ty, 9, 0, Math.PI * 2);
            context.clip();
            context.drawImage(agentImg, tx - 9, ty - 9, 18, 18);
          } else {
            context.fillStyle = "#F8FAFC";
            context.font = "bold 7.5px ui-monospace, monospace";
            context.textAlign = "center";
            context.textBaseline = "middle";
            context.fillText(trail.player.slice(0, 2).toUpperCase(), tx, ty + 0.5);
          }
          context.restore();
        }
      }

      for (const stamp of state.stamps) {
        drawTacticalStamp(context, stamp, rect, now);
      }
      for (const stroke of state.strokes) {
        drawTelestratorStroke(context, stroke, rect, now);
      }
      if (draftStrokeRef.current) {
        drawTelestratorStroke(context, draftStrokeRef.current, rect, now);
      }

      const fogSpotPosition = fogSpotRef.current;
      if (fogModeRef.current && fogSpotPosition) {
        const fogData = fogIntelRef.current;
        const spotX = rect.x + fogSpotPosition.u * rect.width;
        const spotY = rect.y + fogSpotPosition.v * rect.height;
        const predictions = fogData?.predicted_teammates.slice(0, 3) ?? [];
        if (fogData?.lurk_alert && !predictions.some((item) => item.zone === fogData.lurk_alert?.zone)) {
          predictions.push(fogData.lurk_alert);
        }
        for (const [index, prediction] of predictions.entries()) {
          const x = rect.x + prediction.u * rect.width;
          const y = rect.y + prediction.v * rect.height;
          const isLurk = fogData?.lurk_alert?.zone === prediction.zone;
          const color = isLurk ? "#F59E0B" : index === 0 ? "#34D399" : "#00D8FF";
          const radius = 15 + Math.min(100, Math.max(0, prediction.probability_pct)) * 0.13;
          context.save();
          context.strokeStyle = `${color}bb`;
          context.lineWidth = 1.4;
          context.setLineDash([5, 5]);
          context.beginPath();
          context.moveTo(spotX, spotY);
          context.lineTo(x, y);
          context.stroke();
          context.setLineDash([]);
          context.shadowColor = color;
          context.shadowBlur = 12;
          context.fillStyle = `${color}22`;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.fill();
          context.strokeStyle = color;
          context.lineWidth = 2;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.stroke();
          const badge = `${isLurk ? "LURK · " : ""}${prediction.zone.toUpperCase()} · ${Math.round(prediction.probability_pct)}%`;
          context.font = "bold 8px ui-monospace, monospace";
          const badgeWidth = Math.min(220, context.measureText(badge).width + 12);
          const badgeX = Math.max(rect.x, Math.min(rect.x + rect.width - badgeWidth, x - badgeWidth / 2));
          const badgeY = Math.max(rect.y + 3, y - radius - 19);
          context.fillStyle = "rgba(5, 9, 18, 0.94)";
          context.strokeStyle = `${color}cc`;
          context.lineWidth = 1;
          context.beginPath();
          context.roundRect(badgeX, badgeY, badgeWidth, 16, 3);
          context.fill();
          context.stroke();
          context.fillStyle = isLurk ? "#FDE68A" : "#E2F8FF";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(badge, badgeX + badgeWidth / 2, badgeY + 8, badgeWidth - 8);
          context.restore();
        }

        const pulse = (now % 1300) / 1300;
        context.save();
        context.strokeStyle = "#FF4655";
        context.lineWidth = 2;
        context.shadowColor = "#FF4655";
        context.shadowBlur = 14;
        context.globalAlpha = 1 - pulse;
        context.beginPath();
        context.arc(spotX, spotY, 8 + pulse * 18, 0, Math.PI * 2);
        context.stroke();
        context.globalAlpha = 1;
        context.fillStyle = "rgba(40, 8, 15, 0.96)";
        context.beginPath();
        context.arc(spotX, spotY, 7, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = "#FF4655";
        context.stroke();
        const spotLabel = `SPOTTED: ${(fogData?.spotted.zone || "ZONE LOCK").toUpperCase()}`;
        context.font = "bold 8px ui-monospace, monospace";
        const labelWidth = Math.min(220, context.measureText(spotLabel).width + 12);
        const labelX = Math.max(rect.x, Math.min(rect.x + rect.width - labelWidth, spotX - labelWidth / 2));
        const labelY = Math.max(rect.y + 3, spotY - 30);
        context.fillStyle = "rgba(34, 7, 13, 0.96)";
        context.strokeStyle = "rgba(255, 70, 85, 0.9)";
        context.beginPath();
        context.roundRect(labelX, labelY, labelWidth, 16, 3);
        context.fill();
        context.stroke();
        context.fillStyle = "#FFE4E6";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(spotLabel, labelX + labelWidth / 2, labelY + 8, labelWidth - 8);
        context.restore();
      }

      const cursor = cursorUvRef.current;
      if (cursor.active && !state.replay) {
        const hudText = `UV ${cursor.u.toFixed(3)} · ${cursor.v.toFixed(3)}${state.view25D ? " · 3D HOLO ARENA" : ""}${spotlight ? ` · LOCK ${spotlight.toUpperCase()}` : ""}`;
        context.save();
        context.font = "bold 9px ui-monospace, monospace";
        const tw = context.measureText(hudText).width;
        const bx = rect.x + 10;
        const by = rect.y + rect.height - 26;
        context.fillStyle = "rgba(7, 11, 20, 0.86)";
        context.strokeStyle = "rgba(0, 174, 239, 0.42)";
        context.lineWidth = 1;
        context.beginPath();
        context.roundRect(bx, by, tw + 14, 18, 3);
        context.fill();
        context.stroke();
        context.fillStyle = "#7DD3FC";
        context.textAlign = "left";
        context.textBaseline = "middle";
        context.fillText(hudText, bx + 7, by + 9.5);
        context.restore();
      }

      hitsRef.current = hits;
      frameId = window.requestAnimationFrame(renderFrame);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    frameId = window.requestAnimationFrame(renderFrame);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  function getLocalCanvasXY(event: {
    currentTarget: HTMLCanvasElement;
    clientX: number;
    clientY: number;
    nativeEvent: { offsetX?: number; offsetY?: number };
  }) {
    if (typeof event.nativeEvent.offsetX === "number" && typeof event.nativeEvent.offsetY === "number") {
      return { x: event.nativeEvent.offsetX, y: event.nativeEvent.offsetY };
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function screenToMapUv(event: PointerEvent<HTMLCanvasElement> | MouseEvent<HTMLCanvasElement>) {
    const { x, y } = getLocalCanvasXY(event);
    const rect = mapRectRef.current;
    const rawU = (x - rect.x) / Math.max(1, rect.width);
    const rawV = (y - rect.y) / Math.max(1, rect.height);
    const inside = rawU >= 0 && rawU <= 1 && rawV >= 0 && rawV <= 1;
    const u = Math.max(0, Math.min(1, rawU));
    const v = Math.max(0, Math.min(1, rawV));
    return { x, y, u, v, inside };
  }

  function locateHit(event: PointerEvent<HTMLCanvasElement> | MouseEvent<HTMLCanvasElement>) {
    const { x, y } = getLocalCanvasXY(event);
    const hit = [...hitsRef.current]
      .reverse()
      .find((candidate) => pointOnSegmentDistance(x, y, candidate) < (candidate.kind === "utility" ? 11 : 8));
    return { x, y, hit };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (fogMode) return;
    if (telestratorTool === "off") {
      if (view25D) {
        event.currentTarget.setPointerCapture(event.pointerId);
        orbitDragRef.current = {
          active: true,
          moved: false,
          startX: event.clientX,
          startY: event.clientY,
          baseRx: holoAngles.rx,
          baseRz: holoAngles.rz,
        };
        setIsOrbiting(true);
      }
      return;
    }
    const { u, v } = screenToMapUv(event);
    if (telestratorTool === "smoke" || telestratorTool === "flash" || telestratorTool === "spike") {
      setStamps((prev) => [...prev, { kind: telestratorTool, u, v, color: telestratorColor }]);
      playSfx(telestratorTool === "smoke" ? "smoke" : "tick");
      setHoverCard(null);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    draftStrokeRef.current = {
      tool: telestratorTool,
      color: telestratorColor,
      points: [{ u, v }, { u, v }],
    };
    setHoverCard(null);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (orbitDragRef.current.active) {
      const dx = event.clientX - orbitDragRef.current.startX;
      const dy = event.clientY - orbitDragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) orbitDragRef.current.moved = true;
      const nextRx = Math.max(14, Math.min(62, Math.round(orbitDragRef.current.baseRx - dy * 0.22)));
      const nextRz = Math.max(-36, Math.min(36, Math.round(orbitDragRef.current.baseRz + dx * 0.24)));
      setHoloAngles({ rx: nextRx, rz: nextRz });
      return;
    }

    const coords = screenToMapUv(event);
    cursorUvRef.current = { u: coords.u, v: coords.v, active: coords.inside };

    if (fogMode) {
      setHoverCard(null);
      return;
    }

    if (drawingRef.current && draftStrokeRef.current) {
      if (draftStrokeRef.current.tool === "arrow") {
        draftStrokeRef.current.points[1] = { u: coords.u, v: coords.v };
      } else {
        const last = draftStrokeRef.current.points[draftStrokeRef.current.points.length - 1];
        if (Math.hypot(coords.u - last.u, coords.v - last.v) > 0.004) {
          draftStrokeRef.current.points.push({ u: coords.u, v: coords.v });
        }
      }
      return;
    }
    if (telestratorTool !== "off") {
      setHoverCard(null);
      return;
    }
    const { x, y, hit } = locateHit(event);
    setHoverCard(hit ? { x, y, label: hit.label, detail: hit.detail } : null);
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    if (orbitDragRef.current.active) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      orbitDragRef.current.active = false;
      setIsOrbiting(false);
      return;
    }
    if (!drawingRef.current || !draftStrokeRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finished = draftStrokeRef.current;
    drawingRef.current = false;
    draftStrokeRef.current = null;
    if (finished.points.length >= 2) {
      setStrokes((prev) => [...prev, finished]);
      playSfx("tick");
    }
  }

  function handleCanvasClick(event: MouseEvent<HTMLCanvasElement>) {
    if (fogMode) {
      const coordinates = screenToMapUv(event);
      if (!coordinates.inside) return;
      setFogSpot({ u: coordinates.u, v: coordinates.v });
      setFogIntel(null);
      setFogError(null);
      setHoverCard(null);
      playSfx("radar");
      return;
    }
    if (telestratorTool !== "off") return;
    if (orbitDragRef.current.moved) {
      orbitDragRef.current.moved = false;
      return;
    }
    const { hit } = locateHit(event);
    if (hit) {
      playSfx("radar");
      evidenceCallbackRef.current(hit.evidence);
    }
  }

  async function handleCritiqueStrat() {
    if (!mapInfo) return;
    if (critiqueState.data && !critiqueState.loading) {
      setCritiqueState({ data: null, loading: false, error: null });
      return;
    }
    let snapshot: string | null = null;
    try {
      snapshot = canvasRef.current?.toDataURL("image/png") ?? null;
    } catch {
      snapshot = null;
    }
    setCritiqueState({ data: null, loading: true, error: null });
    try {
      const data = await postCritiqueStrat({
        team: selectedTeam || "Cloud9",
        opponent_team: opponentTeam || null,
        map_name: mapInfo.name,
        side,
        stamps,
        strokes,
        image_base64: snapshot,
      });
      setCritiqueState({ data, loading: false, error: null });
      playSfx("ai");
    } catch (err) {
      setCritiqueState({
        data: null,
        loading: false,
        error: err instanceof Error ? err.message : "Strat critique failed.",
      });
    }
  }

  function handlePlotRecommendedUtility() {
    const recs = critiqueState.data?.recommended_utility ?? [];
    if (recs.length === 0) return;
    setStamps((prev) => [
      ...prev,
      ...recs.map((r) => ({
        kind: r.kind,
        u: r.u,
        v: r.v,
        color: r.kind === "smoke" ? "#00AEEF" : "#F59E0B",
      })),
    ]);
    playSfx("smoke");
  }

  function handleAutoOptimalSmoke() {
    const existingSmokes = stamps.filter((s) => s.kind === "smoke");
    const best = computeOptimalCounterSmoke(mapSniperVectors, existingSmokes);
    if (!best) return;
    setStamps((prev) => [...prev, { kind: "smoke", u: best.u, v: best.v, color: "#00AEEF" }]);
    playSfx("smoke");
  }

  function changePlayhead(value: number) {
    playheadRef.current = value;
    bulletTimeUntilRef.current = 0;
    lastBulletTimeKillRef.current = "";
    setPlayback({ key: replayKey, seconds: value, playing: false });
  }

  function handleExportPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stamp = replay
      ? `${replay.map_name}-R${replay.round_number}`
      : `${mapInfo?.name ?? "stratos"}-tactical`;
    const filename = `stratos-${stamp.toLowerCase().replace(/\s+/g, "-")}.png`;

    try {
      const dataUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = filename;
      link.href = dataUrl;
      link.click();
      playSfx("tick");
      setExportNotice("PNG SAVED");
      window.setTimeout(() => setExportNotice(null), 2200);
    } catch {
      setExportNotice("MAP CDN BLOCKED PNG");
      window.setTimeout(() => setExportNotice(null), 2800);
    }
  }

  const replaySetup = replay?.timeline.find((event) => event.type === "economy_setup");
  const replayOutcome = replay?.timeline.find(
    (event) => event.type === "round_outcome" && eventClock(event) <= playhead,
  );
  const visibleReplayEvents = replay ? getVisibleEvents(replay, playhead) : [];
  const atkTeamName = replaySetup?.type === "economy_setup" ? (replaySetup.attacking_team ?? "ATK") : "ATK";
  const defTeamName = replaySetup?.type === "economy_setup" ? (replaySetup.defending_team ?? "DEF") : "DEF";
  const atkDeaths = visibleReplayEvents.filter(
    (e) => e.type === "kill" && e.victim_team?.toLowerCase() === atkTeamName.toLowerCase(),
  ).length;
  const defDeaths = visibleReplayEvents.filter(
    (e) => e.type === "kill" && e.victim_team?.toLowerCase() === defTeamName.toLowerCase(),
  ).length;
  const atkAlive = Math.max(0, 5 - atkDeaths);
  const defAlive = Math.max(0, 5 - defDeaths);

  const playerAgentMap = new Map<string, string>();
  if (replay?.player_agents) {
    for (const [k, v] of Object.entries(replay.player_agents)) {
      playerAgentMap.set(k.toLowerCase(), v);
    }
  }
  if (replay) {
    for (const ev of replay.timeline) {
      if (ev.type === "ability_cast" && ev.agent) {
        playerAgentMap.set(ev.player.toLowerCase(), ev.agent);
      }
    }
  }
  const atkRoster = replay
    ? Array.from(
        new Set([
          ...(replay.rosters?.attack ?? []),
          ...replay.timeline
            .flatMap((e) =>
              e.type === "ability_cast" && e.team?.toLowerCase() === atkTeamName.toLowerCase()
                ? [e.player]
                : e.type === "kill"
                  ? [
                      e.killer_team?.toLowerCase() === atkTeamName.toLowerCase() ? e.killer : "",
                      e.victim_team?.toLowerCase() === atkTeamName.toLowerCase() ? e.victim : "",
                    ]
                  : [],
            )
            .filter(Boolean),
        ]),
      ).slice(0, 5)
    : [];
  const defRoster = replay
    ? Array.from(
        new Set([
          ...(replay.rosters?.defense ?? []),
          ...replay.timeline
            .flatMap((e) =>
              e.type === "ability_cast" && e.team?.toLowerCase() === defTeamName.toLowerCase()
                ? [e.player]
                : e.type === "kill"
                  ? [
                      e.killer_team?.toLowerCase() === defTeamName.toLowerCase() ? e.killer : "",
                      e.victim_team?.toLowerCase() === defTeamName.toLowerCase() ? e.victim : "",
                    ]
                  : [],
            )
            .filter(Boolean),
        ]),
      ).slice(0, 5)
    : [];

  const activeDirector = directorState.key === replayKey ? directorState : null;

  async function handleExplainRound() {
    if (!replay) return;
    if (activeDirector?.data) {
      setDirectorState({ key: "", data: null, loading: false, error: null });
      return;
    }
    const targetKey = replayKey;
    setDirectorState({ key: targetKey, data: null, loading: true, error: null });
    try {
      const data = await postExplainRound({
        series_id: replay.series_id,
        map_name: replay.map_name,
        round_number: replay.round_number,
      });
      setDirectorState({ key: targetKey, data, loading: false, error: null });
      playSfx("ai");
    } catch (err) {
      setDirectorState({
        key: targetKey,
        data: null,
        loading: false,
        error: err instanceof Error ? err.message : "Could not explain round.",
      });
    }
  }

  const deadPlayers = new Set(
    visibleReplayEvents.filter((e) => e.type === "kill").map((e) => e.victim.toLowerCase()),
  );
  const firstBloodEvent = replay?.timeline.find((e) => e.type === "kill" && typeof e.clock_seconds === "number");
  const firstBloodClock = firstBloodEvent ? eventClock(firstBloodEvent) : 0;

  const winProbTrack = useMemo(() => {
    if (!replay) return { points: "", atkPct: 50, killMarkers: [] as Array<{ t: number; pct: number; isFb: boolean; killer: string }> };
    const setup = replay.timeline.find((e) => e.type === "economy_setup");
    const atkTeam = (setup?.type === "economy_setup" ? setup.attacking_team ?? "" : "").toLowerCase();
    const dur = Math.max(1, ...replay.timeline.map((e) => typeof e.clock_seconds === "number" ? e.clock_seconds : 0));

    let atkAlive = 5;
    let defAlive = 5;
    const samples: Array<{ t: number; prob: number }> = [{ t: 0, prob: 50 }];
    const killMarkers: Array<{ t: number; pct: number; isFb: boolean; killer: string }> = [];

    for (const ev of replay.timeline) {
      if (ev.type !== "kill" || typeof ev.clock_seconds !== "number") continue;
      const t = ev.clock_seconds;
      const vicLow = (ev.victim_team ?? "").toLowerCase();
      if (atkTeam && vicLow === atkTeam) atkAlive = Math.max(0, atkAlive - 1);
      else defAlive = Math.max(0, defAlive - 1);

      const diff = atkAlive - defAlive;
      const prob = Math.max(4, Math.min(96, Math.round(50 + diff * 14)));
      samples.push({ t, prob });
      killMarkers.push({
        t,
        pct: Math.max(2, Math.min(98, (t / dur) * 100)),
        isFb: Boolean(ev.is_opening_duel || ev.kill_index === 1),
        killer: ev.killer,
      });
    }
    samples.push({ t: dur, prob: samples[samples.length - 1].prob });

    const points = samples
      .map((s) => `${((s.t / dur) * 100).toFixed(1)},${(100 - s.prob).toFixed(1)}`)
      .join(" ");

    let curProb = 50;
    for (const s of samples) {
      if (s.t <= playhead) curProb = s.prob;
    }
    return { points, atkPct: curProb, killMarkers };
  }, [replay, playhead]);

  const activeKillFocus = useMemo(() => {
    if (!replay) return null;
    const liveKill = [...replay.timeline]
      .reverse()
      .find((e) => e.type === "kill" && typeof e.clock_seconds === "number" && playhead >= e.clock_seconds && playhead - e.clock_seconds <= 2.6);
    if (!liveKill || liveKill.type !== "kill") return null;
    const s = liveKill.sightline;
    if (s.killer_u == null || s.killer_v == null || s.victim_u == null || s.victim_v == null) return null;
    return {
      u: (s.killer_u + s.victim_u) / 2,
      v: (s.killer_v + s.victim_v) / 2,
      isSniper: Boolean(liveKill.is_sniper || /operator|marshal|outlaw/i.test(liveKill.weapon_name || "")),
    };
  }, [replay, playhead]);

  const drop1AutoCamStyle = useMemo(() => {
    if (!replay || !autoCam || !activeKillFocus) {
      return { transform: "scale(1) translate(0%, 0%)" };
    }
    const tx = Math.max(-15, Math.min(15, (0.5 - activeKillFocus.u) * 38));
    const ty = Math.max(-15, Math.min(15, (0.5 - activeKillFocus.v) * 38));
    return {
      transform: `scale(1.38) translate(${tx.toFixed(2)}%, ${ty.toFixed(2)}%)`,
    };
  }, [replay, autoCam, activeKillFocus]);

  // Instant First-Blood Auto-Cue (start 3s before First Blood - zero dead air)
  useEffect(() => {
    if (!replay) return;
    const fb = replay.timeline.find((e) => e.type === "kill" && typeof e.clock_seconds === "number");
    if (!fb) return;
    const fbT = eventClock(fb);
    if (fbT <= 5.5) return;
    const cue = Math.max(0, Number((fbT - 3.0).toFixed(1)));
    playheadRef.current = cue;
    const id = window.requestAnimationFrame(() => setPlayback((prev) => ({ ...prev, key: replayKey, seconds: cue })));
    return () => window.cancelAnimationFrame(id);
  }, [replay, replayKey]);

  // Live Web Speech VOICE CAST synced to replay kills
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (!voiceCast || !replay) {
      window.speechSynthesis.cancel();
      lastSpokenKillRef.current = "";
      return;
    }
    const liveKill = [...replay.timeline]
      .reverse()
      .find((e) => e.type === "kill" && typeof e.clock_seconds === "number" && playhead >= e.clock_seconds && playhead - e.clock_seconds <= 2.4);
    if (!liveKill || liveKill.type !== "kill") return;
    const killKey = `${replay.series_id}-${replay.round_number}-${liveKill.kill_index ?? ""}-${liveKill.killer}-${liveKill.victim}`;
    if (lastSpokenKillRef.current === killKey) return;
    lastSpokenKillRef.current = killKey;

    const isFb = Boolean(liveKill.is_opening_duel || liveKill.kill_index === 1);
    const weapon = liveKill.weapon_name || "rifle";
    const callout = liveKill.callout ? ` at ${liveKill.callout}` : "";
    const line = isFb
      ? `First blood! ${liveKill.killer} shuts down ${liveKill.victim} with the ${weapon}${callout}.`
      : `${liveKill.killer} eliminates ${liveKill.victim} with ${weapon}${callout}.`;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(line);
    utter.rate = 1.08;
    utter.pitch = 0.94;
    const voices = window.speechSynthesis.getVoices();
    const pref =
      voices.find((v) => /en/i.test(v.lang) && /(david|mark|george|daniel|guy|male)/i.test(v.name)) ||
      voices.find((v) => /en/i.test(v.lang));
    if (pref) utter.voice = pref;
    window.speechSynthesis.speak(utter);
  }, [voiceCast, replay, playhead]);

  function handleToggleRecordClip() {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      playSfx("tick");
      return;
    }
    const targetCanvas = view25D ? holoCanvasRef.current : canvasRef.current;
    if (!targetCanvas || typeof MediaRecorder === "undefined") return;
    try {
      const stream = targetCanvas.captureStream(60);
      const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `stratos-${(mapInfo?.name || "clip").toLowerCase()}-${Date.now()}.webm`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        setRecording(false);
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
      playSfx("radar");
    } catch {
      setRecording(false);
    }
  }
  const midRoundTime = maxTime > 4 ? maxTime * 0.5 : 0;

  const timelineMarkers = replay
    ? replay.timeline.filter((event) =>
        (event.type === "kill" || event.type === "round_outcome") && typeof event.clock_seconds === "number",
      )
    : [];

  const allVectors = operatorData?.sightline_vectors ?? [];
  const sniperCount = allVectors.filter(isSniperVector).length;
  const duelCount = allVectors.length - sniperCount;
  const confirmedCount = utilityData?.placement_confidence_counts.confirmed_placement ?? 0;
  const originCount = utilityData?.placement_confidence_counts.cast_origin ?? 0;
  const inferredCount = utilityData?.placement_confidence_counts.aim_inferred ?? 0;
  const totalAnnotations = strokes.length + stamps.length;
  const showEmptySniperBridge =
    !replay &&
    !loading &&
    !emptyMapHint &&
    !matchupData &&
    showOperator &&
    !showAllDuels &&
    sniperCount === 0 &&
    duelCount > 0;

  const isCustomAngle = holoAngles.rx !== 43 || holoAngles.rz !== -6;

  return (
    <section className="tactical-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">
            {matchupData ? "HEAD-TO-HEAD COLLISION SURFACE" : "LIVE TACTICAL SURFACE"}
          </div>
          <h2>
            {mapInfo?.name ?? "Map intelligence"}
            {matchupData && (
              <span style={{ fontSize: 12, fontWeight: 500, color: "#38BDF8", marginLeft: 10 }}>
                {matchupData.attack_team} ATK vs {matchupData.defense_team} DEF
              </span>
            )}
          </h2>
        </div>
        <div className="canvas-heading-meta">
          {view25D && (
            <button
              aria-pressed={fogMode}
              className={`layer-toggle${fogMode ? " selected" : ""}`}
              onClick={toggleFogMode}
              title="Switch to the calibrated 2D map and spot an enemy position"
              type="button"
            >
              ◎ FOG-OF-WAR · 2D
            </button>
          )}
          <button
            aria-pressed={view25D}
            className={`holo-toggle-btn${view25D ? " active" : ""}`}
            onClick={toggle25D}
            title="Toggle Interactive Drag-Orbit 2.5D Broadcast Hologram & Vertical Threat Pillars"
            type="button"
          >
            {view25D ? "◆ 3D HOLO ARENA ON" : "◇ 3D HOLO ARENA"}
          </button>
          {replay ? (
            <span className="replay-live-tag"><i /> ROUND {replay.round_number} REPLAY</span>
          ) : (
            <span className="coordinate-badge">CALIBRATED UV</span>
          )}
          {onToggleTheater && (
            <button
              aria-pressed={theaterMode}
              className={`layer-toggle${theaterMode ? " selected" : ""}`}
              onClick={onToggleTheater}
              type="button"
            >
              {theaterMode ? "COMPACT OFF" : "THEATER"}
            </button>
          )}
          {loading && <span className="loading-pulse">SYNCING</span>}
        </div>
      </div>

      <div className="canvas-toolbar">
        <span className="layer-caption">OVERLAYS</span>
        {matchupData && (
          <button
            aria-pressed={showMatchupLayer}
            className={`layer-toggle${showMatchupLayer ? " selected" : ""}`}
            onClick={() => setShowMatchupLayer((value) => !value)}
            style={showMatchupLayer ? { borderColor: "#10B981", color: "#6EE7B7" } : undefined}
            type="button"
          >
            ⚔ COLLISION / EXPLOIT
          </button>
        )}
        <button
          aria-pressed={showOperator}
          className={`layer-toggle${showOperator ? " selected" : ""}`}
          onClick={() => setShowOperator((value) => !value)}
          type="button"
        >
          <i className="legend-dot sniper-dot" /> SNIPER ({sniperCount})
        </button>
        <button
          aria-pressed={showHeatmap}
          className={`layer-toggle${showHeatmap ? " selected" : ""}`}
          onClick={toggleHeatmap}
          style={showHeatmap ? { borderColor: "#F59E0B", color: "#FDE68A", background: "rgba(245,158,11,0.14)" } : undefined}
          title="Toggle Thermal Territory Density Heatmap"
          type="button"
        >
          🔥 HEATMAP
        </button>
        <button
          aria-pressed={showAllDuels}
          className={`layer-toggle${showAllDuels ? " selected" : ""}`}
          onClick={() => setShowAllDuels((value) => !value)}
          style={duelCount === 0 ? { opacity: 0.45 } : undefined}
          type="button"
        >
          <i className="legend-dot" style={{ background: "#94A3B8" }} /> ALL DUELS ({duelCount})
        </button>
        <button
          aria-pressed={showConfirmed}
          className={`layer-toggle${showConfirmed ? " selected" : ""}`}
          onClick={() => setShowConfirmed((value) => !value)}
          style={confirmedCount === 0 ? { opacity: 0.45 } : undefined}
          type="button"
        >
          <i className="legend-dot confirmed-dot" /> CONFIRMED ({confirmedCount})
        </button>
        <button
          aria-pressed={showCastOrigin}
          className={`layer-toggle${showCastOrigin ? " selected" : ""}`}
          onClick={() => setShowCastOrigin((value) => !value)}
          style={originCount === 0 ? { opacity: 0.45 } : undefined}
          type="button"
        >
          <i className="legend-dot origin-dot" /> CAST ORIGIN ({originCount})
        </button>
        <button
          aria-pressed={showAimInferred}
          className={`layer-toggle${showAimInferred ? " selected" : ""}`}
          onClick={() => setShowAimInferred((value) => !value)}
          style={inferredCount === 0 ? { opacity: 0.45 } : undefined}
          type="button"
        >
          <i className="legend-dot inferred-dot" /> 3D AIM ({inferredCount})
        </button>
        <span className="canvas-scale">
          {operatorData?.danger_zones.length ?? 0} ZONES · {sniperCount} LANES
        </span>
      </div>

      <div className="canvas-toolbar" style={{ gap: 5 }}>
        <span className="layer-caption">TELESTRATOR 2.0</span>
        {!view25D && (
          <button
            aria-pressed={fogMode}
            className={`layer-toggle fog-mode-toggle${fogMode ? " selected" : ""}`}
            onClick={toggleFogMode}
            title="Click the map to spot a position and query historical teammate co-occurrence"
            type="button"
          >
            ◎ FOG-OF-WAR{fogMode ? " ON" : ""}
          </button>
        )}
        <button
          aria-pressed={telestratorTool === "pen"}
          className={`layer-toggle${telestratorTool === "pen" ? " selected" : ""}`}
          onClick={() => setTelestratorTool((t) => (t === "pen" ? "off" : "pen"))}
          type="button"
        >
          ✎ PEN
        </button>
        <button
          aria-pressed={telestratorTool === "arrow"}
          className={`layer-toggle${telestratorTool === "arrow" ? " selected" : ""}`}
          onClick={() => setTelestratorTool((t) => (t === "arrow" ? "off" : "arrow"))}
          title="Animated marching-ants tactical flow arrow"
          type="button"
        >
          ↗ FLOW ARROW
        </button>
        <button
          aria-pressed={telestratorTool === "smoke"}
          className={`layer-toggle${telestratorTool === "smoke" ? " selected" : ""}`}
          onClick={() => setTelestratorTool((t) => (t === "smoke" ? "off" : "smoke"))}
          title="Click map to drop Smoke Dome — severs intersecting Sniper sightlines in real time!"
          type="button"
        >
          ☁ SMOKE
        </button>
        {!replay && mapSniperVectors.length > 0 && (
          <button
            className="layer-toggle"
            onClick={handleAutoOptimalSmoke}
            style={{ borderColor: "rgba(16,185,129,0.5)", color: "#6EE7B7", background: "rgba(16,185,129,0.1)" }}
            title="Compute and deploy the optimal counter-smoke blocking the most Sniper sightlines"
            type="button"
          >
            ✦ AUTO-SMOKE
          </button>
        )}
        <button
          aria-pressed={telestratorTool === "flash"}
          className={`layer-toggle${telestratorTool === "flash" ? " selected" : ""}`}
          onClick={() => setTelestratorTool((t) => (t === "flash" ? "off" : "flash"))}
          title="Click map to drop Flash Burst stamp"
          type="button"
        >
          ☀ FLASH
        </button>
        <button
          aria-pressed={telestratorTool === "spike"}
          className={`layer-toggle${telestratorTool === "spike" ? " selected" : ""}`}
          onClick={() => setTelestratorTool((t) => (t === "spike" ? "off" : "spike"))}
          title="Click map to drop Spike Target stamp"
          type="button"
        >
          ▲ SPIKE
        </button>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 2 }}>
          {TELESTRATOR_COLORS.map((swatch) => (
            <button
              aria-label={`Telestrator color ${swatch.label}`}
              key={swatch.id}
              onClick={() => {
                setTelestratorColor(swatch.hex);
                if (telestratorTool === "off") setTelestratorTool("arrow");
              }}
              style={{
                width: 14,
                height: 14,
                borderRadius: "999px",
                background: swatch.hex,
                border: telestratorColor === swatch.hex ? "2px solid #F8FAFC" : "1px solid rgba(255,255,255,0.28)",
                cursor: "pointer",
                padding: 0,
              }}
              title={swatch.label}
              type="button"
            />
          ))}
        </div>
        {totalAnnotations > 0 && (
          <>
            <button
              className="layer-toggle"
              onClick={() => {
                if (stamps.length > 0 && (telestratorTool === "smoke" || telestratorTool === "flash" || telestratorTool === "spike" || strokes.length === 0)) {
                  setStamps((prev) => prev.slice(0, -1));
                } else {
                  setStrokes((prev) => prev.slice(0, -1));
                }
              }}
              type="button"
            >
              UNDO
            </button>
            <button
              className="layer-toggle"
              onClick={() => {
                setStrokes([]);
                setStamps([]);
              }}
              type="button"
            >
              CLEAR ({totalAnnotations})
            </button>
          </>
        )}
        {replay && (
          <button
            aria-pressed={showAggregateInReplay}
            className={`layer-toggle${showAggregateInReplay ? " selected" : ""}`}
            onClick={() => setShowAggregateInReplay((v) => !v)}
            type="button"
          >
            BG HEAT
          </button>
        )}
        {!replay && (
          <button
            className="holo-toggle-btn"
            disabled={critiqueState.loading || !mapInfo}
            onClick={() => void handleCritiqueStrat()}
            style={{
              marginLeft: 4,
              borderColor: "rgba(168,85,247,0.6)",
              color: "#e9d5ff",
              background: "linear-gradient(90deg, rgba(168,85,247,0.22), rgba(0,174,239,0.2))",
            }}
            title="Grade your drawn tactical execute using Gemini Vision + verified SQLite geometry"
            type="button"
          >
            {critiqueState.loading ? "AUDITING?" : critiqueState.data ? "✦ HIDE CRITIQUE" : "✦ CRITIQUE STRAT"}
          </button>
        )}
        <button
          className="layer-toggle"
          onClick={handleExportPng}
          style={{ marginLeft: "auto" }}
          type="button"
        >
          {exportNotice ?? "⬇ SAVE PNG"}
        </button>
      </div>

      <div className="canvas-wrap">
        <div
          className={`canvas-stage${view25D ? " holo-25d" : ""}${isOrbiting ? " dragging-holo" : ""}`}
          style={
            view25D
              ? {
                  transform: `perspective(1280px) rotateX(${holoAngles.rx}deg) rotateZ(${holoAngles.rz}deg) scale(0.9)`,
                }
              : undefined
          }
        >
          {view25D && (
          <HoloArena3D
            activeKillFocus={activeKillFocus}
            cameraMode={cameraMode}
            mapInfo={mapInfo}
            matchupData={matchupData}
            onCameraModeChange={setCameraMode}
            onCanvasReady={(c) => { holoCanvasRef.current = c; }}
            operatorData={operatorData}
            playhead={playhead}
            replay={replay}
            replayTrails={replayTrails}
            stamps={stamps}
          />
        )}
      {!replay && matchupData && (
        <MatchupFaceoffStrip
          attackTeam={matchupData.attack_team || "Cloud9"}
          defenseTeam={matchupData.defense_team || ""}
          mapName={mapInfo?.name || matchupData.map_name || ""}
        />
      )}
      <VctReplayHud playhead={playhead} replay={replay} replayTrails={replayTrails} riotAssets={riotAssets} />
      <KillBannerOverlay playhead={playhead} replay={replay} />
        <div className="auto-cam-stage" style={{ ...drop1AutoCamStyle, opacity: view25D ? 0 : 1, pointerEvents: view25D ? "none" : "auto" }}>
          <canvas
            aria-label={`Interactive ${mapInfo?.name ?? "VALORANT"} tactical map.`}
            className="tactical-canvas"
            onClick={handleCanvasClick}
            onPointerDown={handlePointerDown}
            onPointerLeave={() => {
              cursorUvRef.current.active = false;
              if (!drawingRef.current && !orbitDragRef.current.active) setHoverCard(null);
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            ref={canvasRef}
            role="img"
            style={{
              cursor:
                fogMode || telestratorTool !== "off"
                  ? "crosshair"
                  : view25D
                    ? isOrbiting
                      ? "grabbing"
                      : "grab"
                    : "default",
              touchAction: fogMode || telestratorTool !== "off" || view25D ? "none" : "auto",
            }}
          />
        </div>
        </div>

        {fogMode && !view25D && (
          <aside className="fog-intel-card" aria-label="Fog-of-War historical teammate intelligence">
            <header className="fog-intel-head">
              <div>
                <span className="fog-intel-kicker">AEGIS-9 // CONDITIONAL READ</span>
                <strong>FOG-OF-WAR <i>·</i> {fogTeam || "TEAM PENDING"}</strong>
              </div>
              <button aria-label="Close Fog-of-War mode" onClick={toggleFogMode} type="button">×</button>
            </header>
            <div className="fog-clock-pills" aria-label="Select round clock window">
              {([
                ["early", "EARLY 0–35s"],
                ["mid", "MID 35–70s"],
                ["all", "ALL"],
              ] as const).map(([windowName, label]) => (
                <button
                  aria-pressed={fogClockWindow === windowName}
                  className={fogClockWindow === windowName ? "active" : ""}
                  key={windowName}
                  onClick={() => setFogClockWindow(windowName)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            {fogIntel?.available_hot_zones.length ? (
              <div className="fog-hot-zones">
                <span>QUICK-SPOT · OBSERVED HOT ZONES</span>
                <div>
                  {fogIntel.available_hot_zones.map((zone) => (
                    <button
                      key={zone.zone}
                      onClick={() => {
                        setFogSpot({ u: zone.u, v: zone.v, zone: zone.zone });
                        setFogIntel(null);
                      }}
                      type="button"
                    >
                      {zone.zone} <small>{zone.round_count}R</small>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="fog-intel-status" role="status">
              {fogLoading ? "INDEXING ROUND CO-OCCURRENCE…" : fogError ? `TELEMETRY ERROR · ${fogError}` : fogSpot
                ? `${fogIntel?.spotted.zone ? `SPOTTED: ${fogIntel.spotted.zone}` : "SPOT LOCKED"} · ${fogIntel?.spotted.matched_rounds ?? 0}/${fogIntel?.spotted.total_scoped_rounds ?? 0} ROUNDS`
                : "CLICK THE MAP OR SELECT AN OBSERVED HOT ZONE"}
            </div>
            {fogSpot && fogIntel && fogIntel.predicted_teammates.length > 0 && (
              <div className="fog-prediction-list">
                <div className="fog-prediction-title">
                  <strong>UNSEEN TEAMMATE ZONES</strong>
                  <span>{fogIntel.status === "sparse" ? "SMALL SAMPLE" : "HISTORICAL CO-OCCURRENCE"}</span>
                </div>
                {fogIntel.predicted_teammates.slice(0, 3).map((prediction) => {
                  const isLurk = fogIntel.lurk_alert?.zone === prediction.zone;
                  const topPlayer = prediction.top_players[0];
                  return (
                    <article className={`fog-prediction${isLurk ? " lurk" : ""}`} key={prediction.zone}>
                      <div className="fog-prediction-row">
                        <strong>{prediction.zone}</strong>
                        <b>{Math.round(prediction.probability_pct)}%</b>
                      </div>
                      <div className="fog-probability-track">
                        <i style={{ width: `${Math.min(100, Math.max(0, prediction.probability_pct))}%` }} />
                      </div>
                      <div className="fog-prediction-meta">
                        <span>{topPlayer ? `${topPlayer.player}${topPlayer.agent ? ` · ${topPlayer.agent}` : ""}` : "PLAYER NOT IDENTIFIED"}</span>
                        <span>{prediction.matched_rounds}/{fogIntel.spotted.matched_rounds} ROUNDS</span>
                      </div>
                      {prediction.evidence_rounds.length > 0 && (
                        <div className="fog-proof-pills" aria-label={`Round proofs for ${prediction.zone}`}>
                          {prediction.evidence_rounds.map((proof) => (
                            <button
                              key={`${proof.series_id}-${proof.map_name}-${proof.round_number}`}
                              onClick={() => onEvidenceSelect(proof)}
                              title={`Open ${proof.map_name} round ${proof.round_number}`}
                              type="button"
                            >
                              R{proof.round_number}
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
            {fogSpot && fogIntel && fogIntel.predicted_teammates.length === 0 && (
              <div className="fog-empty-result">
                NO MATCHED ROUND EVIDENCE FOR THIS SPOT · TRY AN OBSERVED HOT ZONE OR ANOTHER CLOCK WINDOW
              </div>
            )}
            {fogIntel?.lurk_alert && (
              <div className="fog-lurk-alert">
                <strong>⚠ FLANK / LURK ALERT</strong>
                <span>{fogIntel.lurk_alert.zone} · {Math.round(fogIntel.lurk_alert.probability_pct)}% weighted co-occurrence</span>
              </div>
            )}
            {fogIntel && (
              <small className="fog-provenance-note">
                Historical same-round evidence; not live positions. {fogIntel.spotted.small_sample_warning ? "Small sample: interpret cautiously." : "Round proofs are clickable."}
              </small>
            )}
          </aside>
        )}

        {/* Interactive 2.5D Orbit HUD */}
        {view25D && !replay && (
          <div className="holo-orbit-hud">
            <span>DRAG TO ORBIT · PITCH {holoAngles.rx}° · YAW {holoAngles.rz}°</span>
            {isCustomAngle && (
              <button
                className="layer-toggle"
                onClick={() => setHoloAngles({ rx: 43, rz: -6 })}
                style={{ padding: "1px 5px", borderColor: "rgba(0,174,239,0.45)", color: "#7ee0ff" }}
                type="button"
              >
                RESET
              </button>
            )}
          </div>
        )}

        {/* Real-Time Smoke-Blocks-Operator Physics Telemetry HUD */}
        {!replay && smokeOcclusion.smokeCount > 0 && smokeOcclusion.total > 0 && (
          <div className="smoke-occlusion-hud" role="status">
            <span style={{ color: "#34d399", fontWeight: 800 }}>☁ SMOKE PHYSICS</span>
            <span>
              BLOCKS <strong style={{ color: "#ffffff" }}>{smokeOcclusion.blocked}/{smokeOcclusion.total}</strong> SNIPER LANES
            </span>
            <strong style={{ color: "#4adea8", fontSize: 11 }}>−{smokeOcclusion.pct}% THREAT</strong>
          </div>
        )}

        {hoverCard && telestratorTool === "off" && !isOrbiting && (
          <div className="canvas-tooltip" style={{ left: hoverCard.x + 14, top: hoverCard.y + 14 }}>
            <strong>{hoverCard.label}</strong>
            <span>{hoverCard.detail}</span>
            <small>CLICK TO OPEN ROUND REPLAY</small>
          </div>
        )}
        {!mapInfo && <div className="canvas-empty-state">Waiting for map index from FastAPI.</div>}
        {imageFailed && <span className="fallback-indicator">GRID MAP MODE</span>}

        {showEmptySniperBridge && (
          <div
            style={{
              position: "absolute",
              bottom: 14,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 7,
              display: "flex",
              alignItems: "center",
              gap: 10,
              background: "rgba(8, 12, 22, 0.92)",
              border: "1px solid rgba(0, 174, 239, 0.45)",
              borderRadius: 999,
              padding: "5px 12px 5px 14px",
              backdropFilter: "blur(8px)",
              fontSize: 10,
              fontFamily: "var(--font-mono)",
              color: "#CBD5E1",
            }}
          >
            <span>0 SNIPER KILLS IN THIS FILTER</span>
            <button
              onClick={() => setShowAllDuels(true)}
              style={{
                background: "#00AEEF",
                color: "#06101F",
                border: "none",
                borderRadius: 999,
                padding: "4px 10px",
                fontSize: 10,
                fontWeight: 700,
                cursor: "pointer",
              }}
              type="button"
            >
              SHOW ALL {duelCount} DUELS →
            </button>
          </div>
        )}

        {!replay && !loading && emptyMapHint && onSelectMap && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 7,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                pointerEvents: "auto",
                background: "rgba(8, 12, 22, 0.94)",
                border: "1px solid rgba(0, 174, 239, 0.45)",
                padding: "16px 20px",
                textAlign: "center",
                maxWidth: 340,
                backdropFilter: "blur(10px)",
              }}
            >
              <div style={{ fontSize: 10, letterSpacing: "0.14em", color: "#94A3B8", marginBottom: 6 }}>
                NO INGESTED TELEMETRY FOR {emptyMapHint.currentMap.toUpperCase()}
              </div>
              <p style={{ fontSize: 12.5, color: "#E2E8F0", margin: "0 0 12px" }}>
                This team has 0 indexed rounds on {emptyMapHint.currentMap} in the local GRID dataset.
              </p>
              <button
                onClick={() => onSelectMap(emptyMapHint.topMapName)}
                style={{
                  background: "#00AEEF",
                  color: "#06101F",
                  border: "none",
                  padding: "7px 14px",
                  fontSize: 10,
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  cursor: "pointer",
                }}
                type="button"
              >
                JUMP TO {emptyMapHint.topMapName.toUpperCase()} ({emptyMapHint.topMapRounds}R) →
              </button>
            </div>
          </div>
        )}

        {/* Top-Center Live 5v5 VCT Agent Portrait Scoreboard */}
        {replay && (
          <div
            style={{
              position: "absolute",
              top: 10,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 8,
              display: "flex",
              alignItems: "center",
              gap: 9,
              background: "rgba(7, 10, 18, 0.92)",
              border: "1px solid rgba(0, 174, 239, 0.45)",
              padding: "5px 12px",
              fontFamily: "var(--font-mono)",
              fontSize: 10,
              color: "#ECE8E1",
              backdropFilter: "blur(10px)",
              pointerEvents: "none",
              boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            }}
          >
            <span style={{ color: "#38BDF8", fontWeight: 800 }}>{atkTeamName.toUpperCase()}</span>
            <span style={{ display: "inline-flex", gap: 3 }}>
              {Array.from({ length: 5 }).map((_, i) => {
                const pname = atkRoster[i];
                const agentIcon = pname ? findAgentAsset(riotAssets, playerAgentMap.get(pname.toLowerCase()))?.display_icon : null;
                const alive = pname ? !deadPlayers.has(pname.toLowerCase()) : i < atkAlive;
                return agentIcon ? (
                  <img
                    alt={pname}
                    key={`a-${i}`}
                    src={agentIcon}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 2,
                      border: alive ? "1px solid #00aeef" : "1px solid #475569",
                      opacity: alive ? 1 : 0.25,
                      filter: alive ? "none" : "grayscale(1)",
                      transition: "opacity 220ms ease, filter 220ms ease",
                    }}
                    title={pname}
                  />
                ) : (
                  <i
                    key={`a-${i}`}
                    style={{
                      width: 7,
                      height: 12,
                      borderRadius: 1,
                      background: alive ? "#00aeef" : "rgba(148,163,184,0.2)",
                      display: "inline-block",
                    }}
                  />
                );
              })}
            </span>
            <strong style={{ color: "#F59E0B", fontSize: 12, padding: "0 4px" }}>{clockLabel(playhead)}</strong>
            <span style={{ display: "inline-flex", gap: 3 }}>
              {Array.from({ length: 5 }).map((_, i) => {
                const pname = defRoster[i];
                const agentIcon = pname ? findAgentAsset(riotAssets, playerAgentMap.get(pname.toLowerCase()))?.display_icon : null;
                const alive = pname ? !deadPlayers.has(pname.toLowerCase()) : i < defAlive;
                return agentIcon ? (
                  <img
                    alt={pname}
                    key={`d-${i}`}
                    src={agentIcon}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 2,
                      border: alive ? "1px solid #ff4655" : "1px solid #475569",
                      opacity: alive ? 1 : 0.25,
                      filter: alive ? "none" : "grayscale(1)",
                      transition: "opacity 220ms ease, filter 220ms ease",
                    }}
                    title={pname}
                  />
                ) : (
                  <i
                    key={`d-${i}`}
                    style={{
                      width: 7,
                      height: 12,
                      borderRadius: 1,
                      background: alive ? "#ff4655" : "rgba(148,163,184,0.2)",
                      display: "inline-block",
                    }}
                  />
                );
              })}
            </span>
            <span style={{ color: "#FF707D", fontWeight: 800 }}>{defTeamName.toUpperCase()}</span>
          </div>
        )}

        {replay && replaySetup?.type === "economy_setup" && eventClock(replaySetup) <= playhead && (
          <div className="economy-overlay" style={{ zIndex: 7 }}>
            <span className="control-label">ROUND SETUP · R{replay.round_number}</span>
            <strong>{replaySetup.attack_economy_tier.toUpperCase()} ATK</strong>
            <span>vs</span>
            <strong>{replaySetup.defense_economy_tier.toUpperCase()} DEF</strong>
            {replayOutcome?.type === "round_outcome" && (
              <span className="round-winner">WINNER · {replayOutcome.winner ?? "UNRESOLVED"}</span>
            )}
          </div>
        )}


        {/* Multimodal Gemini Vision + Geometric Strat Critique Card (Sprint F1) */}
        {!replay && (critiqueState.data || critiqueState.error) && (
          <div className="critique-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 7 }}>
              <span className={`ai-engine-pill${critiqueState.data?.engine.startsWith("gemini") ? " gemini" : ""}`}>
                {critiqueState.data?.engine.startsWith("gemini")
                  ? `? ${critiqueState.data.engine.toUpperCase()}${critiqueState.data.vision_used ? " ? VISION" : ""}`
                  : "? GEOMETRIC STRAT AUDITOR"}
              </span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {critiqueState.data && (
                  <span className="critique-score-badge">
                    {critiqueState.data.grade} ? {critiqueState.data.score}/100
                  </span>
                )}
                <button
                  className="layer-toggle"
                  onClick={() => setCritiqueState({ data: null, loading: false, error: null })}
                  style={{ padding: "0 5px" }}
                  type="button"
                >
                  ?
                </button>
              </div>
            </div>
            {critiqueState.error ? (
              <p className="muted-copy" style={{ color: "#fca5a5" }}>{critiqueState.error}</p>
            ) : critiqueState.data && (
              <div style={{ display: "grid", gap: 7 }}>
                <strong style={{ fontFamily: "var(--font-display)", fontSize: 17, letterSpacing: "0.03em", color: "#f8fafc" }}>
                  {critiqueState.data.headline}
                </strong>
                <p style={{ margin: 0, fontSize: 10.5, color: "#cbd5e1", lineHeight: 1.4 }}>
                  {critiqueState.data.verdict}
                </p>
                {critiqueState.data.strengths.length > 0 && (
                  <div style={{ display: "grid", gap: 3 }}>
                    <span className="control-label" style={{ color: "#34d399" }}>STRENGTHS</span>
                    {critiqueState.data.strengths.map((s, i) => (
                      <div key={`str-${i}`} style={{ fontSize: 9.5, color: "#a7f3d0", borderLeft: "2px solid #10b981", paddingLeft: 7 }}>
                        {s}
                      </div>
                    ))}
                  </div>
                )}
                {critiqueState.data.vulnerabilities.length > 0 && (
                  <div style={{ display: "grid", gap: 3 }}>
                    <span className="control-label" style={{ color: "#ff707d" }}>EXPOSED RISKS</span>
                    {critiqueState.data.vulnerabilities.map((v, i) => (
                      <div key={`vul-${i}`} style={{ fontSize: 9.5, color: "#fecdd3", borderLeft: "2px solid #ff4655", paddingLeft: 7 }}>
                        {v}
                      </div>
                    ))}
                  </div>
                )}
                {critiqueState.data.recommended_utility.length > 0 && (
                  <button
                    className="holo-toggle-btn active"
                    onClick={handlePlotRecommendedUtility}
                    style={{ width: "100%", marginTop: 2 }}
                    type="button"
                  >
                    ✦ AUTO-PLOT {critiqueState.data.recommended_utility.length} AI COUNTER-UTILITY STAMPS ?
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Director's Cut AI Round Commentary Overlay */}
        {replay && activeDirector && (activeDirector.data || activeDirector.error) && (
          <div className="director-card">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 6 }}>
              <span className={`ai-engine-pill${activeDirector.data?.engine.startsWith("gemini") ? " gemini" : ""}`}>
                {activeDirector.data?.engine.startsWith("gemini")
                  ? `✦ DIRECTOR · ${activeDirector.data.engine.toUpperCase()}`
                  : "⚡ DIRECTOR'S CUT · GROUNDED"}
              </span>
              <button
                className="layer-toggle"
                onClick={() => setDirectorState({ key: "", data: null, loading: false, error: null })}
                style={{ padding: "0 4px" }}
                type="button"
              >
                ✕
              </button>
            </div>
            {activeDirector.error ? (
              <p className="muted-copy" style={{ color: "#fca5a5" }}>{activeDirector.error}</p>
            ) : activeDirector.data && (
              <div style={{ display: "grid", gap: 6 }}>
                <strong style={{ fontFamily: "var(--font-display)", fontSize: 16, letterSpacing: "0.03em", color: "#ece8e1" }}>
                  {activeDirector.data.headline}
                </strong>
                <p style={{ margin: 0, fontSize: 10.5, color: "#cbd5e1", lineHeight: 1.4 }}>
                  {activeDirector.data.turning_point}
                </p>
                {activeDirector.data.tactical_takeaway && (
                  <div style={{ borderLeft: "2px solid #10b981", paddingLeft: 7, fontSize: 9.5, color: "#6ee7b7" }}>
                    CALL: {activeDirector.data.tactical_takeaway}
                  </div>
                )}
                {activeDirector.data.beats.length > 0 && (
                  <div style={{ display: "grid", gap: 4, marginTop: 2 }}>
                    {activeDirector.data.beats.map((beat, idx) => (
                      <button
                        className="director-beat-btn"
                        key={`${beat.label}-${idx}`}
                        onClick={() => changePlayhead(Math.max(0, beat.clock_seconds - 0.35))}
                        title="Click to jump playhead to this moment"
                        type="button"
                      >
                        <strong style={{ color: "#38bdf8", fontFamily: "var(--font-mono)" }}>
                          {clockLabel(beat.clock_seconds)}
                        </strong>
                        <span>
                          <strong style={{ color: "#f59e0b", marginRight: 5 }}>{beat.label}</strong>
                          {beat.commentary}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Floating Glass Broadcast Replay Dock */}
        {replay && (
          <div className="replay-floating-dock aegis-replay-cockpit">
            {replay && (
              <div className="winprob-bar" title="Round Win-Probability Momentum (Click any diamond to jump to kill)">
                <svg preserveAspectRatio="none" viewBox="0 0 100 100" className="winprob-svg">
                  <line x1="0" y1="50" x2="100" y2="50" stroke="rgba(148,163,184,0.22)" strokeDasharray="2 2" strokeWidth="1.2" />
                  <polyline fill="none" stroke="#00D8FF" strokeWidth="2.5" points={winProbTrack.points} />
                </svg>
                {winProbTrack.killMarkers.map((km, idx) => (
                  <button
                    className={`kill-diamond${km.isFb ? " fb" : ""}`}
                    key={`kd-${idx}`}
                    onClick={() => {
                      const jumpT = Math.max(0, km.t - 1.2);
                      playheadRef.current = jumpT;
                      bulletTimeUntilRef.current = 0;
                      lastBulletTimeKillRef.current = "";
                      setPlayback((prev) => ({ ...prev, key: replayKey, seconds: jumpT }));
                      playSfx("tick");
                    }}
                    style={{ left: `${km.pct}%` }}
                    title={`${km.isFb ? "First Blood" : "Kill"}: ${km.killer} @ ${km.t.toFixed(1)}s`}
                    type="button"
                  />
                ))}
                <span className="winprob-pill">
                  ATK WIN PROB {winProbTrack.atkPct}%
                </span>
                {firstBloodClock > 4 && (
                  <button
                    className="winprob-jump"
                    onClick={() => {
                      const cue = Math.max(0, firstBloodClock - 2.5);
                      playheadRef.current = cue;
                      bulletTimeUntilRef.current = 0;
                      lastBulletTimeKillRef.current = "";
                      setPlayback((prev) => ({ ...prev, key: replayKey, seconds: cue }));
                      setPlayback((prev) => ({ ...prev, key: replayKey, playing: true }));
                      playSfx("radar");
                    }}
                    type="button"
                  >
                    ⚡ FIRST BLOOD ({firstBloodClock.toFixed(0)}s)
                  </button>
                )}
                <button
                  className={`winprob-rec${recording ? " live" : ""}`}
                  onClick={handleToggleRecordClip}
                  title="Record 60fps .webm highlight video clip"
                  type="button"
                >
                  {recording ? "■ STOP REC" : "● REC 60FPS"}
                </button>
              </div>
            )}
            <div className="replay-title">
              <span className="replay-dot" />
              <div>
                <strong>{replay.map_name} · R{replay.round_number}</strong>
                <span>
                  {replay.playback.timing_mode === "action_compressed"
                    ? "ACTION REEL · PAUSES TRIMMED"
                    : replay.playback.timing_mode === "sequence_paced"
                      ? "CHRONO SEQUENCE"
                      : replay.series_id}
                </span>
              </div>
            </div>
            <button
              aria-label={playing ? "Pause replay" : "Play replay"}
              className="play-button"
              onClick={() => {
                const nextPlayhead = !playing && playhead >= maxTime ? autoCue : playhead;
                if (!playing && playhead >= maxTime) {
                  bulletTimeUntilRef.current = 0;
                  lastBulletTimeKillRef.current = "";
                }
                playheadRef.current = nextPlayhead;
                setPlayback({ key: replayKey, seconds: nextPlayhead, playing: !playing });
              }}
              type="button"
            >
              {playing ? "⏸" : "▶"}
            </button>
            <div style={{ flex: 1, minWidth: 140, display: "flex", flexDirection: "column", gap: 2 }}>
              <label className="sr-only" htmlFor="replay-scrubber">Round clock</label>
              <input
                className="replay-scrubber"
                id="replay-scrubber"
                max={maxTime || 1}
                min={0}
                onChange={(event) => changePlayhead(Number(event.target.value))}
                step={0.1}
                style={{ width: "100%" }}
                type="range"
                value={Math.min(playhead, maxTime || 0)}
              />
              <div style={{ position: "relative", height: 7, width: "100%" }} aria-hidden="true">
                {timelineMarkers.map((marker, idx) => {
                  const pct = Math.max(0, Math.min(100, (eventClock(marker) / Math.max(1, maxTime)) * 100));
                  const isOpening = marker.type === "kill" && marker.is_opening_duel;
                  const color = marker.type === "round_outcome"
                    ? "#10B981"
                    : isOpening
                      ? "#F59E0B"
                      : "#FF4655";
                  return (
                    <span
                      key={`${marker.type}-${idx}`}
                      style={{
                        position: "absolute",
                        left: `${pct}%`,
                        top: 0,
                        width: isOpening ? 5 : 3,
                        height: isOpening ? 7 : 5,
                        borderRadius: 2,
                        background: color,
                        transform: "translateX(-50%)",
                      }}
                    />
                  );
                })}
              </div>
            </div>
            <span className="clock-readout">{clockLabel(playhead)} / {clockLabel(maxTime)}</span>
            <div style={{ display: "inline-flex", gap: 4 }}>
              {firstBloodEvent && (
                <button
                  className="layer-toggle"
                  onClick={() => changePlayhead(Math.max(0, eventClock(firstBloodEvent) - 0.35))}
                  style={{ border: "1px solid rgba(245,158,11,0.45)", color: "#FBBF24", padding: "2px 6px" }}
                  title="Jump directly to First Blood"
                  type="button"
                >
                  FB
                </button>
              )}
              {midRoundTime > 0 && (
                <button
                  className="layer-toggle"
                  onClick={() => changePlayhead(midRoundTime)}
                  style={{ border: "1px solid rgba(148,163,184,0.35)", padding: "2px 6px" }}
                  title="Jump to Mid-Round"
                  type="button"
                >
                  MID
                </button>
              )}
              <button
                className="layer-toggle"
                onClick={() => changePlayhead(maxTime)}
                style={{ border: "1px solid rgba(16,185,129,0.45)", color: "#6EE7B7", padding: "2px 6px" }}
                title="Jump to Round End"
                type="button"
              >
                END
              </button>
            </div>
            <select
              aria-label="Replay speed"
              className="speed-select"
              onChange={(event) => setSpeed(Number(event.target.value))}
              value={speed}
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
            <button
              className="holo-toggle-btn"
              disabled={activeDirector?.loading}
              onClick={() => void handleExplainRound()}
              title="Generate grounded Director's Cut commentary with clickable beat jumps"
              type="button"
            >
              {activeDirector?.loading ? "ANALYZING…" : activeDirector?.data ? "✦ HIDE AI" : "⚡ EXPLAIN"}
            </button>
            {onClearReplay && (
              <>
            {!view25D && (
              <button
                aria-pressed={autoCam}
                className={`layer-toggle${autoCam ? " selected" : ""}`}
                onClick={() => { playSfx("tick"); setAutoCam((v) => !v); }}
                title="Auto-zoom the 2D map camera onto active kills"
                type="button"
              >
                AUTO-CAM
              </button>
            )}
            <button
              aria-pressed={bulletTime}
              className={`layer-toggle${bulletTime ? " selected" : ""}`}
              onClick={() => { playSfx("tick"); setBulletTime((v) => !v); }}
              title="0.25x bullet-time slow-mo on First Blood & Sniper kills"
              type="button"
            >
              KILL-CAM
            </button>
            <button
              aria-pressed={voiceCast}
              className={`layer-toggle${voiceCast ? " selected" : ""}`}
              onClick={() => { playSfx("tick"); setVoiceCast((v) => !v); }}
              title="Live broadcast voice play-by-play synced to kills"
              type="button"
            >
              {voiceCast ? "VOICE ON" : "VOICE CAST"}
            </button>
            <button
                className="close-replay"
                onClick={onClearReplay}
                title="Exit round replay"
                type="button"
              >
                EXIT
              </button>
          </>
            )}
          </div>
        )}
      </div>

      {!replay && (
        <div className="canvas-footer">
          <span>DROP ☁ SMOKE OR CLICK ✦ AUTO-SMOKE TO SEVER SNIPER LANES · DRAG MAP IN 3D HOLO ARENA TO ORBIT</span>
          <span>{operatorData?.sample_rounds ?? 0} ROUNDS IN SAMPLE</span>
        </div>
      )}
    </section>
  );
}
