"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type {
  CastToAimVector,
  MapInfo,
  MatchupCollision,
  OperatorProfile,
  ReplayEvent,
  RoundEvidence,
  RoundReplay,
  SightlineVector,
  UtilityPoint,
  RiotAssetBundle,
  UtilityProfile,
} from "@/lib/api";
import { findAbilityAsset, findAgentAsset, findWeaponAsset } from "@/lib/assets";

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
  theaterMode?: boolean;
  onToggleTheater?: () => void;
  emptyMapHint?: EmptyMapHint | null;
  onSelectMap?: (mapName: string) => void;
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

type TelestratorTool = "off" | "pen" | "arrow";

interface TelestratorStroke {
  tool: "pen" | "arrow";
  color: string;
  points: Array<{ u: number; v: number }>;
}

interface CanvasState {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  riotAssets?: RiotAssetBundle | null;
  matchupData: MatchupCollision | null;
  spotlightCallout: string | null;
  aimDirectionIndex: Map<string, CastToAimVector>;
  replay: RoundReplay | null;
  showOperator: boolean;
  showAllDuels: boolean;
  showConfirmed: boolean;
  showCastOrigin: boolean;
  showAimInferred: boolean;
  showMatchupLayer: boolean;
  showAggregateInReplay: boolean;
  strokes: TelestratorStroke[];
}

const WEAPON_COLORS: Record<string, string> = {
  operator: "#EF4444",
  marshal: "#F59E0B",
  outlaw: "#FB7185",
  "sniper (mixed)": "#F43F5E",
};

const PLACEMENT_COLORS = {
  confirmed_placement: "#10B981",
  cast_origin: "#F59E0B",
  aim_inferred: "#00AEEF",
} as const;

const TELESTRATOR_COLORS = [
  { id: "cyan", label: "Cloud9 Cyan", hex: "#00AEEF" },
  { id: "red", label: "Threat Red", hex: "#EF4444" },
  { id: "gold", label: "Callout Gold", hex: "#F59E0B" },
] as const;

function isSniperVector(vector: SightlineVector): boolean {
  if (typeof vector.is_sniper === "boolean") return vector.is_sniper;
  const weapon = (vector.weapon_name ?? "").toLowerCase();
  return weapon === "operator" || weapon === "marshal" || weapon === "outlaw";
}

function weaponColor(weaponName: string | null | undefined) {
  return WEAPON_COLORS[(weaponName ?? "").toLowerCase()] ?? "#EF4444";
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
    const headLen = 13;

    context.beginPath();
    context.moveTo(sx, sy);
    context.lineTo(ex, ey);
    context.stroke();

    context.beginPath();
    context.moveTo(ex, ey);
    context.lineTo(ex - headLen * Math.cos(angle - Math.PI / 6), ey - headLen * Math.sin(angle - Math.PI / 6));
    context.lineTo(ex - headLen * Math.cos(angle + Math.PI / 6), ey - headLen * Math.sin(angle + Math.PI / 6));
    context.closePath();
    context.fill();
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
  return replay.timeline.filter((event) => eventClock(event) <= playhead);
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
  theaterMode = false,
  onToggleTheater,
  emptyMapHint = null,
  onSelectMap,
}: TacticalCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const imageFailedRef = useRef(false);
  const mapRectRef = useRef<MapRect>({ x: 17, y: 17, width: 100, height: 100 });
  const cursorUvRef = useRef<{ u: number; v: number; active: boolean }>({ u: 0, v: 0, active: false });
  const hitsRef = useRef<CanvasHit[]>([]);
  const draftStrokeRef = useRef<TelestratorStroke | null>(null);
  const drawingRef = useRef(false);
  const evidenceCallbackRef = useRef(onEvidenceSelect);
  const playheadRef = useRef(0);

  const replayKey = replay
    ? `${replay.series_id}:${replay.map_name}:${replay.round_number}`
    : "";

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
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [hoverCard, setHoverCard] = useState<HoverCard | null>(null);
  const [playback, setPlayback] = useState({ key: "", seconds: 0, playing: false });
  const [speed, setSpeed] = useState(1);
  const [imageStatus, setImageStatus] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });

  const playhead = playback.key === replayKey ? playback.seconds : 0;
  const playing = Boolean(replayKey) && (playback.key === replayKey ? playback.playing : true);
  const imageFailed = !mapInfo?.display_image_url ||
    (imageStatus.url === mapInfo.display_image_url && imageStatus.failed);

  const stateRef = useRef<CanvasState>({
    mapInfo,
    operatorData,
    utilityData,
    matchupData,
    spotlightCallout,
    aimDirectionIndex: new Map(),
    replay,
    showOperator,
    showAllDuels,
    showConfirmed,
    showCastOrigin,
    showAimInferred,
    showMatchupLayer,
    showAggregateInReplay,
    strokes,
  });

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
      matchupData,
      spotlightCallout,
      aimDirectionIndex,
      replay,
      showOperator,
      showAllDuels,
      showConfirmed,
      showCastOrigin,
      showAimInferred,
      showMatchupLayer,
      showAggregateInReplay,
      strokes,
    };
    evidenceCallbackRef.current = onEvidenceSelect;
  }, [
    mapInfo,
    operatorData,
    utilityData,
    matchupData,
    spotlightCallout,
    replay,
    showOperator,
    showAllDuels,
    showConfirmed,
    showCastOrigin,
    showAimInferred,
    showMatchupLayer,
    showAggregateInReplay,
    strokes,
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
    playheadRef.current = 0;
  }, [replayKey]);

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
      const elapsed = ((timestamp - previousFrame) / 1000) * speed;
      previousFrame = timestamp;
      const next = Math.min(maxTime, playheadRef.current + elapsed);
      playheadRef.current = next;
      if (timestamp - lastDisplayUpdate > 50 || next >= maxTime) {
        setPlayback({ key: replayKey, seconds: next, playing: next < maxTime });
        lastDisplayUpdate = timestamp;
      }
      if (next >= maxTime) return;
      frameId = window.requestAnimationFrame(advance);
    };
    frameId = window.requestAnimationFrame(advance);
    return () => window.cancelAnimationFrame(frameId);
  }, [playing, replay, replayKey, maxTime, speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let frameId = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      pixelRatio = Math.max(1, window.devicePixelRatio || 1);
      width = bounds.width;
      height = bounds.height;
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
    ) => {
      const startX = rect.x + vector.killer_u * rect.width;
      const startY = rect.y + vector.killer_v * rect.height;
      const endX = rect.x + vector.victim_u * rect.width;
      const endY = rect.y + vector.victim_v * rect.height;
      const color = mode === "duel" ? "#94A3B8" : isOpeningDuel ? "#F59E0B" : weaponColor(vector.weapon_name);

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

      // Impact shockwave ripple during replay
      if (mode === "replay" && replayAgeSeconds !== undefined && replayAgeSeconds >= 0.25 && replayAgeSeconds <= 1.05) {
        const wave = (replayAgeSeconds - 0.25) / 0.8;
        context.strokeStyle = color;
        context.globalAlpha = (1 - wave) * 0.85;
        context.lineWidth = 2;
        context.beginPath();
        context.arc(endX, endY, 6 + wave * 26, 0, Math.PI * 2);
        context.stroke();
      }

      // Chronological sequence badge (1, 2, 3...)
      if (mode === "replay" && killIndex && !isTracerAnimating) {
        const midX = (startX + endX) / 2;
        const midY = (startY + endY) / 2;
        context.globalAlpha = 0.96;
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
      if (replayAgeSeconds !== undefined && replayAgeSeconds >= 0 && replayAgeSeconds <= 0.85) {
        const bloom = replayAgeSeconds / 0.85;
        context.strokeStyle = PLACEMENT_COLORS[point.placement_confidence];
        context.globalAlpha = (1 - bloom) * 0.65;
        context.lineWidth = 1.6;
        context.beginPath();
        context.arc(x, y, 5 + bloom * 22, 0, Math.PI * 2);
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
      drawPlacement(context, x, y, point.placement_confidence, compact);
      context.restore();
      hits.push({
        kind: "utility",
        x,
        y,
        label: `${point.agent ?? "UTILITY"} · ${point.ability_name}`,
        detail: `${point.placement_confidence.replaceAll("_", " ")} · ${point.map_name} R${point.round_number}`,
        evidence,
      });
    };

    const renderFrame = (now: number) => {
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#0A1020";
      context.fillRect(0, 0, width, height);
      const state = stateRef.current;
      const image = imageRef.current;
      const maxWidth = Math.max(0, width - 34);
      const maxHeight = Math.max(0, height - 34);
      const rect: MapRect = { x: 17, y: 17, width: maxWidth, height: maxHeight };

      if (image && image.naturalWidth > 0) {
        const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
        rect.width = image.naturalWidth * scale;
        rect.height = image.naturalHeight * scale;
        rect.x = (width - rect.width) / 2;
        rect.y = (height - rect.height) / 2;
        context.drawImage(image, rect.x, rect.y, rect.width, rect.height);
        context.fillStyle = state.replay ? "rgba(7,11,20,.50)" : "rgba(7,11,20,.34)";
        context.fillRect(rect.x, rect.y, rect.width, rect.height);
        drawGrid(rect);
      } else {
        drawGrid(rect);
        context.fillStyle = "rgba(148,163,184,.58)";
        context.font = "10px ui-monospace, monospace";
        context.fillText(
          imageFailedRef.current ? "MAP ART UNAVAILABLE · CALIBRATED GRID FALLBACK" : "LOADING MAP DISPLAY",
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

      // 1. Optional muted non-sniper duels layer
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

      // 2. Danger-zone radial halos + ambient radar pulse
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

        // Ambient radar pulse on lethal/high-volume holds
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

      // 3. Utility points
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
              { series_id: point.series_id, map_name: point.map_name, round_number: point.round_number },
              hits,
              spotlight ? baseAlpha * 0.25 : baseAlpha,
              point.placement_confidence === "cast_origin",
            );
          }
        }
      }

      // 4. Sniper sightlines
      if (renderAggregate && state.showOperator && state.operatorData) {
        for (const vector of state.operatorData.sightline_vectors) {
          if (vector.map_name.toLowerCase() !== selectedMap) continue;
          if (!isSniperVector(vector)) continue;
          const isSpot = matchesSpotlight(spotlight, vector.callout);
          const alpha = spotlight ? (isSpot ? 1 : 0.16) : (state.replay ? 0.16 : 0.94);
          drawSightline(
            vector,
            rect,
            { series_id: vector.series_id, map_name: vector.map_name, round_number: vector.round_number },
            hits,
            alpha,
            "sniper",
          );
        }
      }

      // 5. Head-to-Head Matchup Collision & Exploit Overlay
      if (
        renderAggregate &&
        state.showMatchupLayer &&
        state.matchupData &&
        state.matchupData.map_name.toLowerCase() === selectedMap
      ) {
        // Animated Matchup Tactical Flow Vectors (Sprint 6B)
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
          glow.addColorStop(0, "rgba(239, 68, 68, 0.44)");
          glow.addColorStop(0.7, "rgba(239, 68, 68, 0.16)");
          glow.addColorStop(1, "rgba(239, 68, 68, 0)");
          context.fillStyle = glow;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.fill();

          context.strokeStyle = "#EF4444";
          context.lineWidth = isSpot ? 2.6 : 2;
          context.beginPath();
          context.arc(x, y, radius * 0.72, 0, Math.PI * 2);
          context.stroke();

          if (!state.replay && (idx < 2 || isSpot)) {
            context.strokeStyle = "#EF4444";
            context.globalAlpha = colAlpha * (1 - pulsePhase) * 0.5;
            context.lineWidth = 1.4;
            context.beginPath();
            context.arc(x, y, radius * (0.7 + pulsePhase * 0.65), 0, Math.PI * 2);
            context.stroke();
            context.globalAlpha = colAlpha;
          }

          context.fillStyle = "rgba(38, 9, 14, 0.94)";
          context.beginPath();
          context.arc(x, y, 12.5, 0, Math.PI * 2);
          context.fill();
          context.strokeStyle = "#F87171";
          context.lineWidth = 1.5;
          context.stroke();

          context.fillStyle = "#FCA5A5";
          context.font = "bold 8.5px ui-monospace, monospace";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(`R${zone.risk_score}`, x, y + 0.5);
          context.restore();

          if (isSpot) drawTargetReticle(context, x, y, radius * 0.82, now, "#EF4444");

          if (!state.replay) {
            const labelY = placeLabelY(x, y - 20);
            drawCalloutPill(context, `COLLISION · ${zone.callout}`, x, labelY, "#EF4444", "rgba(38, 9, 14, 0.92)", colAlpha);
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

      // 6. Danger-zone center badges + deduplicated callout pills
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

      // 7. Live 60fps Round Replay events with Ballistic Tracers & Shockwaves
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
              eventEvidence(state.replay),
              hits,
              age <= 4 ? 1 : Math.max(0.32, 1 - (age - 4) * 0.14),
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

      // 8. Telestrator annotations
      for (const stroke of state.strokes) {
        drawTelestratorStroke(context, stroke, rect);
      }
      if (draftStrokeRef.current) {
        drawTelestratorStroke(context, draftStrokeRef.current, rect);
      }

      // 9. Broadcast Coordinate HUD (bottom-left)
      const cursor = cursorUvRef.current;
      if (cursor.active) {
        const hudText = `UV ${cursor.u.toFixed(3)} · ${cursor.v.toFixed(3)}${spotlight ? ` · LOCK ${spotlight.toUpperCase()}` : ""}`;
        context.save();
        context.font = "bold 9px ui-monospace, monospace";
        const tw = context.measureText(hudText).width;
        const bx = rect.x + 10;
        const by = rect.y + rect.height - 26;
        context.fillStyle = "rgba(7, 11, 20, 0.84)";
        context.strokeStyle = "rgba(0, 174, 239, 0.36)";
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

  function screenToMapUv(clientX: number, clientY: number, target: HTMLCanvasElement) {
    const bounds = target.getBoundingClientRect();
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    const rect = mapRectRef.current;
    const rawU = (x - rect.x) / Math.max(1, rect.width);
    const rawV = (y - rect.y) / Math.max(1, rect.height);
    const inside = rawU >= 0 && rawU <= 1 && rawV >= 0 && rawV <= 1;
    const u = Math.max(0, Math.min(1, rawU));
    const v = Math.max(0, Math.min(1, rawV));
    return { x, y, u, v, inside };
  }

  function locateHit(event: {
    currentTarget: HTMLCanvasElement;
    clientX: number;
    clientY: number;
  }) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const hit = [...hitsRef.current]
      .reverse()
      .find((candidate) => pointOnSegmentDistance(x, y, candidate) < (candidate.kind === "utility" ? 11 : 8));
    return { x, y, hit };
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (telestratorTool === "off") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { u, v } = screenToMapUv(event.clientX, event.clientY, event.currentTarget);
    drawingRef.current = true;
    draftStrokeRef.current = {
      tool: telestratorTool,
      color: telestratorColor,
      points: [{ u, v }, { u, v }],
    };
    setHoverCard(null);
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const coords = screenToMapUv(event.clientX, event.clientY, event.currentTarget);
    cursorUvRef.current = { u: coords.u, v: coords.v, active: coords.inside };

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
    if (!drawingRef.current || !draftStrokeRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finished = draftStrokeRef.current;
    drawingRef.current = false;
    draftStrokeRef.current = null;
    if (finished.points.length >= 2) {
      setStrokes((prev) => [...prev, finished]);
    }
  }

  function handleCanvasClick(event: MouseEvent<HTMLCanvasElement>) {
    if (telestratorTool !== "off") return;
    const { hit } = locateHit(event);
    if (hit) evidenceCallbackRef.current(hit.evidence);
  }

  function changePlayhead(value: number) {
    playheadRef.current = value;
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
  const recentFeedEvents = replay
    ? getVisibleEvents(replay, playhead)
        .filter((event) => event.type === "kill" || event.type === "ability_cast")
        .slice(-5)
        .reverse()
    : [];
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
  if (replay) {
    for (const ev of replay.timeline) {
      if (ev.type === "ability_cast" && ev.agent) {
        playerAgentMap.set(ev.player.toLowerCase(), ev.agent);
      }
    }
  }
  const atkRoster = replay
    ? Array.from(
        new Set(
          replay.timeline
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
        ),
      ).slice(0, 5)
    : [];
  const defRoster = replay
    ? Array.from(
        new Set(
          replay.timeline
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
        ),
      ).slice(0, 5)
    : [];
  const deadPlayers = new Set(
    visibleReplayEvents.filter((e) => e.type === "kill").map((e) => e.victim.toLowerCase()),
  );
  const firstBloodEvent = replay?.timeline.find((e) => e.type === "kill");
  const midRoundTime = maxTime > 4 ? maxTime * 0.5 : 0;

  const timelineMarkers = replay
    ? replay.timeline.filter((event) => event.type === "kill" || event.type === "round_outcome")
    : [];

  const allVectors = operatorData?.sightline_vectors ?? [];
  const sniperCount = allVectors.filter(isSniperVector).length;
  const duelCount = allVectors.length - sniperCount;
  const confirmedCount = utilityData?.placement_confidence_counts.confirmed_placement ?? 0;
  const originCount = utilityData?.placement_confidence_counts.cast_origin ?? 0;
  const inferredCount = utilityData?.placement_confidence_counts.aim_inferred ?? 0;
  const showEmptySniperBridge =
    !replay &&
    !loading &&
    !emptyMapHint &&
    !matchupData &&
    showOperator &&
    !showAllDuels &&
    sniperCount === 0 &&
    duelCount > 0;

  return (
    <section className="tactical-panel">
      <div className="panel-heading tactical-heading">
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
          {replay ? (
            <span className="replay-live-tag"><i /> ROUND {replay.round_number} REPLAY</span>
          ) : (
            <span className="coordinate-badge">CALIBRATED MINIMAP · UV</span>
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
            title="Toggle Red Collision Zones and Green Exploit Lanes"
            type="button"
          >
            ⚔ COLLISION / EXPLOIT
          </button>
        )}
        <button
          aria-pressed={showOperator}
          className={`layer-toggle${showOperator ? " selected" : ""}`}
          onClick={() => setShowOperator((value) => !value)}
          title="Operator, Marshal, and Outlaw sightlines + Danger-Zone halos"
          type="button"
        >
          <i className="legend-dot sniper-dot" /> SNIPER ({sniperCount})
        </button>
        <button
          aria-pressed={showAllDuels}
          className={`layer-toggle${showAllDuels ? " selected" : ""}`}
          onClick={() => setShowAllDuels((value) => !value)}
          style={duelCount === 0 ? { opacity: 0.45 } : undefined}
          title="Show non-sniper rifle and pistol gunfight vectors in muted slate"
          type="button"
        >
          <i className="legend-dot" style={{ background: "#94A3B8" }} /> ALL DUELS ({duelCount})
        </button>
        <button
          aria-pressed={showConfirmed}
          className={`layer-toggle${showConfirmed ? " selected" : ""}`}
          onClick={() => setShowConfirmed((value) => !value)}
          style={confirmedCount === 0 ? { opacity: 0.45 } : undefined}
          title={confirmedCount === 0 ? "No confirmed placement coordinates in this map sample" : "Toggle confirmed utility placements"}
          type="button"
        >
          <i className="legend-dot confirmed-dot" /> CONFIRMED ({confirmedCount})
        </button>
        <button
          aria-pressed={showCastOrigin}
          className={`layer-toggle${showCastOrigin ? " selected" : ""}`}
          onClick={() => setShowCastOrigin((value) => !value)}
          style={originCount === 0 ? { opacity: 0.45 } : undefined}
          title="Toggle all raw cast-origin circles (off by default to keep sightlines readable)"
          type="button"
        >
          <i className="legend-dot origin-dot" /> CAST ORIGIN ({originCount})
        </button>
        <button
          aria-pressed={showAimInferred}
          className={`layer-toggle${showAimInferred ? " selected" : ""}`}
          onClick={() => setShowAimInferred((value) => !value)}
          style={inferredCount === 0 ? { opacity: 0.45 } : undefined}
          title={inferredCount === 0 ? "No 3D aim-inferred rays in this map sample" : "Toggle 3D aim-inferred utility rays"}
          type="button"
        >
          <i className="legend-dot inferred-dot" /> 3D AIM RAY ({inferredCount})
        </button>
        <span className="canvas-scale">
          {operatorData?.danger_zones.length ?? 0} ZONES · {sniperCount} SNIPER LANES
        </span>
      </div>

      <div
        className="canvas-toolbar"
        style={{
          borderTop: "1px solid rgba(148,163,184,0.12)",
          paddingTop: 6,
          paddingBottom: 6,
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <span className="layer-caption">TELESTRATOR</span>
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
          type="button"
        >
          ↗ ARROW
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
                width: 16,
                height: 16,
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
        {strokes.length > 0 && (
          <>
            <button
              className="layer-toggle"
              onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              type="button"
            >
              UNDO
            </button>
            <button
              className="layer-toggle"
              onClick={() => setStrokes([])}
              type="button"
            >
              CLEAR ({strokes.length})
            </button>
          </>
        )}
        {replay && (
          <button
            aria-pressed={showAggregateInReplay}
            className={`layer-toggle${showAggregateInReplay ? " selected" : ""}`}
            onClick={() => setShowAggregateInReplay((v) => !v)}
            title="Show dimmed aggregate scouting overlays behind this round replay"
            type="button"
          >
            BG HEATMAP
          </button>
        )}
        <button
          className="layer-toggle"
          onClick={handleExportPng}
          style={{ marginLeft: "auto" }}
          title="Export the current tactical map and telestrator drawings as a PNG"
          type="button"
        >
          {exportNotice ?? "⬇ SAVE PNG"}
        </button>
      </div>

      <div className="canvas-wrap">
        <canvas
          aria-label={`Interactive ${mapInfo?.name ?? "VALORANT"} tactical map. Click an engagement or utility marker to open its round replay.`}
          className="tactical-canvas"
          onClick={handleCanvasClick}
          onPointerDown={handlePointerDown}
          onPointerLeave={() => {
            cursorUvRef.current.active = false;
            if (!drawingRef.current) setHoverCard(null);
          }}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          ref={canvasRef}
          role="img"
          style={{ cursor: telestratorTool !== "off" ? "crosshair" : "default", touchAction: telestratorTool !== "off" ? "none" : "auto" }}
        />
        {hoverCard && telestratorTool === "off" && (
          <div className="canvas-tooltip" style={{ left: hoverCard.x + 14, top: hoverCard.y + 14 }}>
            <strong>{hoverCard.label}</strong>
            <span>{hoverCard.detail}</span>
            <small>CLICK TO OPEN ROUND REPLAY</small>
          </div>
        )}
        {!mapInfo && <div className="canvas-empty-state">Waiting for map index from FastAPI.</div>}
        {imageFailed && <span className="fallback-indicator">GRID FALLBACK</span>}
        {showEmptySniperBridge && (
          <div
            style={{
              position: "absolute",
              bottom: 16,
              left: "50%",
              transform: "translateX(-50%)",
              display: "flex",
              alignItems: "center",
              gap: 10,
              background: "rgba(10, 16, 32, 0.92)",
              border: "1px solid rgba(0, 174, 239, 0.42)",
              borderRadius: 999,
              padding: "6px 12px 6px 14px",
              backdropFilter: "blur(8px)",
              fontSize: 10,
              fontFamily: "ui-monospace, monospace",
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
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                pointerEvents: "auto",
                background: "rgba(10, 16, 32, 0.92)",
                border: "1px solid rgba(0, 174, 239, 0.45)",
                borderRadius: 10,
                padding: "16px 20px",
                textAlign: "center",
                maxWidth: 340,
                backdropFilter: "blur(8px)",
              }}
            >
              <div style={{ fontSize: 10, letterSpacing: "0.14em", color: "#94A3B8", marginBottom: 6 }}>
                NO INGESTED TELEMETRY FOR {emptyMapHint.currentMap.toUpperCase()}
              </div>
              <p style={{ fontSize: 13, color: "#E2E8F0", margin: "0 0 12px" }}>
                This team has 0 indexed rounds on {emptyMapHint.currentMap} in the local GRID dataset.
              </p>
              <button
                onClick={() => onSelectMap(emptyMapHint.topMapName)}
                style={{
                  background: "#00AEEF",
                  color: "#06101F",
                  border: "none",
                  borderRadius: 6,
                  padding: "8px 14px",
                  fontSize: 11,
                  fontWeight: 700,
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
        {replay && replaySetup?.type === "economy_setup" && eventClock(replaySetup) <= playhead && (
          <div className="economy-overlay">
            <span className="control-label">ROUND SETUP · R{replay.round_number}</span>
            <strong>{replaySetup.attack_economy_tier.toUpperCase()} ATTACK</strong>
            <span>vs</span>
            <strong>{replaySetup.defense_economy_tier.toUpperCase()} DEFENSE</strong>
            {replayOutcome?.type === "round_outcome" && (
              <span className="round-winner">WINNER · {replayOutcome.winner ?? "UNRESOLVED"}</span>
            )}
          </div>
        )}
        {replay && recentFeedEvents.length > 0 && (
          <div
            style={{
              position: "absolute",
              top: 12,
              right: 12,
              display: "flex",
              flexDirection: "column",
              gap: 4,
              maxWidth: 280,
              pointerEvents: "none",
            }}
          >
            {recentFeedEvents.map((event, idx) => (
              <div
                className="feed-card-anim"
                key={`${event.type}-${event.clock_seconds ?? 0}-${event.type === "kill" ? event.kill_index ?? idx : idx}`}
                style={{
                  background: "rgba(10, 16, 32, 0.88)",
                  border: `1px solid ${event.type === "kill" ? "rgba(239,68,68,0.55)" : "rgba(0,174,239,0.42)"}`,
                  borderRadius: 6,
                  padding: "4px 8px",
                  fontSize: 11,
                  fontFamily: "ui-monospace, monospace",
                  color: "#E2E8F0",
                  backdropFilter: "blur(6px)",
                }}
              >
                <span style={{ color: "#94A3B8", marginRight: 6 }}>{clockLabel(eventClock(event))}</span>
                {event.type === "kill" ? (() => {
                  const wAsset = findWeaponAsset(riotAssets, event.weapon_name);
                  const wIcon = wAsset?.kill_stream_icon || wAsset?.display_icon;
                  return (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      {event.kill_index ? <strong style={{ color: "#f59e0b" }}>#{event.kill_index}</strong> : null}
                      <strong style={{ color: "#ff707d" }}>{event.killer}</strong>
                      {wIcon ? (
                        <img alt={event.weapon_name ?? "weapon"} src={wIcon} style={{ height: 12, width: "auto", maxWidth: 42, objectFit: "contain", opacity: 0.92 }} />
                      ) : event.weapon_name ? (
                        <span style={{ color: "#94a3b8" }}>[{event.weapon_name}]</span>
                      ) : null}
                      <span>{event.victim}{event.is_opening_duel ? " ★" : ""}</span>
                    </span>
                  );
                })() : (() => {
                  const aAsset = findAbilityAsset(riotAssets, event.agent, event.ability_name);
                  return (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <strong style={{ color: "#38bdf8" }}>{event.player}</strong>
                      {aAsset?.display_icon && (
                        <img alt={event.ability_name} src={aAsset.display_icon} style={{ width: 13, height: 13, objectFit: "contain" }} />
                      )}
                      <span>{event.ability_name.replaceAll("-", " ")}</span>
                    </span>
                  );
                })()}
              </div>
            ))}
          </div>
        )}
      </div>

      {replay ? (
        <div className="replay-controls" style={{ flexWrap: "wrap" }}>
          <div className="replay-title">
            <span className="replay-dot" />
            <div>
              <strong>{replay.map_name} · ROUND {replay.round_number}</strong>
              <span>{replay.series_id}</span>
            </div>
          </div>
          <button
            aria-label={playing ? "Pause replay" : "Play replay"}
            className="play-button"
            onClick={() => {
              const nextPlayhead = !playing && playhead >= maxTime ? 0 : playhead;
              playheadRef.current = nextPlayhead;
              setPlayback({ key: replayKey, seconds: nextPlayhead, playing: !playing });
            }}
            type="button"
          >
            {playing ? "⏸" : "▶"}
          </button>
          <div style={{ flex: 1, minWidth: 160, display: "flex", flexDirection: "column", gap: 3 }}>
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
            <div style={{ position: "relative", height: 8, width: "100%" }} aria-hidden="true">
              {timelineMarkers.map((marker, idx) => {
                const pct = Math.max(0, Math.min(100, (eventClock(marker) / Math.max(1, maxTime)) * 100));
                const isOpening = marker.type === "kill" && marker.is_opening_duel;
                const color = marker.type === "round_outcome"
                  ? "#10B981"
                  : isOpening
                    ? "#F59E0B"
                    : "#EF4444";
                return (
                  <span
                    key={`${marker.type}-${idx}`}
                    style={{
                      position: "absolute",
                      left: `${pct}%`,
                      top: 0,
                      width: isOpening ? 5 : 3,
                      height: isOpening ? 8 : 6,
                      borderRadius: 2,
                      background: color,
                      transform: "translateX(-50%)",
                    }}
                    title={marker.type === "kill" ? `${clockLabel(eventClock(marker))} ${marker.killer} → ${marker.victim}` : "Round end"}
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
                onClick={() => changePlayhead(Math.max(0, eventClock(firstBloodEvent) - 0.4))}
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
                style={{ border: "1px solid rgba(148,163,184,0.3)", padding: "2px 6px" }}
                title="Jump to Mid-Round"
                type="button"
              >
                MID
              </button>
            )}
            <button
              className="layer-toggle"
              onClick={() => changePlayhead(maxTime)}
              style={{ border: "1px solid rgba(16,185,129,0.4)", color: "#6EE7B7", padding: "2px 6px" }}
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
          {onClearReplay && (
            <button
              className="close-replay"
              onClick={onClearReplay}
              title="Exit round replay and return to aggregate map view"
              type="button"
            >
              EXIT
            </button>
          )}
        </div>
      ) : (
        <div className="canvas-footer">
          <span>HOVER INTEL CARDS TO SPOTLIGHT ON MAP · CLICK ANY LANE TO LAUNCH 60 FPS REPLAY</span>
          <span>{operatorData?.sample_rounds ?? 0} ROUNDS IN CURRENT OPERATOR SAMPLE</span>
        </div>
      )}
    </section>
  );
}