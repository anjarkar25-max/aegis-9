"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type {
  CastToAimVector,
  MapInfo,
  OperatorProfile,
  ReplayEvent,
  RoundEvidence,
  RoundReplay,
  SightlineVector,
  UtilityPoint,
  UtilityProfile,
} from "@/lib/api";

interface TacticalCanvasProps {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  replay: RoundReplay | null;
  loading: boolean;
  onEvidenceSelect: (round: RoundEvidence) => void;
}

interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CanvasHit {
  kind: "engagement" | "utility";
  x: number;
  y: number;
  x2?: number;
  y2?: number;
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

interface CanvasState {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  aimDirectionIndex: Map<string, CastToAimVector>;
  replay: RoundReplay | null;
  showOperator: boolean;
  showUtility: boolean;
}

const WEAPON_COLORS: Record<string, string> = {
  operator: "#EF4444",
  marshal: "#F59E0B",
  outlaw: "#FB7185",
};

const PLACEMENT_COLORS = {
  confirmed_placement: "#10B981",
  cast_origin: "#F59E0B",
  aim_inferred: "#00AEEF",
} as const;

function weaponColor(weaponName: string | null | undefined) {
  return WEAPON_COLORS[(weaponName ?? "").toLowerCase()] ?? "#EF4444";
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
) {
  const color = PLACEMENT_COLORS[confidence];
  if (confidence === "confirmed_placement") {
    drawDiamond(context, x, y, 5, color);
    return;
  }

  context.beginPath();
  context.arc(x, y, confidence === "aim_inferred" ? 5 : 6, 0, Math.PI * 2);
  context.fillStyle = confidence === "aim_inferred" ? `${color}55` : "rgba(245,158,11,.12)";
  context.fill();
  context.strokeStyle = color;
  context.lineWidth = confidence === "aim_inferred" ? 1.5 : 2;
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

  // Backend aim vectors are 3D world directions; apply the server's official
  // world-axis-to-minimap multipliers before drawing the projected ray.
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

function eventEvidence(replay: RoundReplay): RoundEvidence {
  return {
    series_id: replay.series_id,
    map_name: replay.map_name,
    round_number: replay.round_number,
  };
}

function pointOnSegmentDistance(
  x: number,
  y: number,
  hit: CanvasHit,
) {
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
  replay,
  loading,
  onEvidenceSelect,
}: TacticalCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const imageFailedRef = useRef(false);
  const hitsRef = useRef<CanvasHit[]>([]);
  const stateRef = useRef<CanvasState>({
    mapInfo,
    operatorData,
    utilityData,
    aimDirectionIndex: new Map(),
    replay,
    showOperator: true,
    showUtility: true,
  });
  const evidenceCallbackRef = useRef(onEvidenceSelect);
  const playheadRef = useRef(0);
  const replayKey = replay
    ? `${replay.series_id}:${replay.map_name}:${replay.round_number}`
    : "";
  const [showOperator, setShowOperator] = useState(true);
  const [showUtility, setShowUtility] = useState(true);
  const [hoverCard, setHoverCard] = useState<HoverCard | null>(null);
  const [playback, setPlayback] = useState({ key: "", seconds: 0, playing: false });
  const [speed, setSpeed] = useState(1);
  const [imageStatus, setImageStatus] = useState<{ url: string | null; failed: boolean }>({
    url: null,
    failed: false,
  });
  const playhead = playback.key === replayKey ? playback.seconds : 0;
  const playing = playback.key === replayKey && playback.playing;
  const imageFailed = !mapInfo?.display_image_url ||
    (imageStatus.url === mapInfo.display_image_url && imageStatus.failed);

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
      aimDirectionIndex,
      replay,
      showOperator,
      showUtility,
    };
    evidenceCallbackRef.current = onEvidenceSelect;
  }, [mapInfo, operatorData, utilityData, replay, showOperator, showUtility, onEvidenceSelect]);

  useEffect(() => {
    imageRef.current = null;
    imageFailedRef.current = false;
    const imageUrl = mapInfo?.display_image_url;
    if (!imageUrl) {
      imageFailedRef.current = true;
      return;
    }

    const image = new window.Image();
    let active = true;
    image.onload = () => {
      if (!active) return;
      imageRef.current = image;
      imageFailedRef.current = false;
      setImageStatus({ url: imageUrl, failed: false });
    };
    image.onerror = () => {
      if (!active) return;
      imageFailedRef.current = true;
      setImageStatus({ url: imageUrl, failed: true });
    };
    image.src = imageUrl;
    return () => {
      active = false;
    };
  }, [mapInfo?.display_image_url]);

  useEffect(() => {
    playheadRef.current = 0;
  }, [replayKey]);

  const maxTime = replay
    ? Math.max(...replay.timeline.map(eventClock), 0)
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
      if (timestamp - lastDisplayUpdate > 80 || next >= maxTime) {
        setPlayback({ key: replayKey, seconds: next, playing: next < maxTime });
        lastDisplayUpdate = timestamp;
      }
      if (next >= maxTime) {
        return;
      }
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
    ) => {
      const startX = rect.x + vector.killer_u * rect.width;
      const startY = rect.y + vector.killer_v * rect.height;
      const endX = rect.x + vector.victim_u * rect.width;
      const endY = rect.y + vector.victim_v * rect.height;
      const color = weaponColor(vector.weapon_name);
      context.save();
      context.globalAlpha = alpha;
      context.strokeStyle = color;
      context.lineWidth = 2;
      context.shadowColor = color;
      context.shadowBlur = 12;
      context.beginPath();
      context.moveTo(startX, startY);
      context.lineTo(endX, endY);
      context.stroke();
      context.shadowBlur = 0;
      context.fillStyle = "#F8FAFC";
      context.beginPath();
      context.arc(startX, startY, 3.2, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = color;
      context.beginPath();
      context.arc(endX, endY, 4.2, 0, Math.PI * 2);
      context.fill();
      context.restore();
      hits.push({
        kind: "engagement",
        x: startX,
        y: startY,
        x2: endX,
        y2: endY,
        label: `${vector.weapon_name ?? "Engagement"} · ${vector.killer} → ${vector.victim}`,
        detail: `${vector.map_name} · round ${vector.round_number}`,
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
    ) => {
      const x = rect.x + point.u * rect.width;
      const y = rect.y + point.v * rect.height;
      context.save();
      context.globalAlpha = alpha;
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
      drawPlacement(context, x, y, point.placement_confidence);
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

    const renderFrame = () => {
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
        context.fillStyle = "rgba(7,11,20,.36)";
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

      const hits: CanvasHit[] = [];
      const selectedMap = state.mapInfo?.name.toLowerCase();

      if (state.showOperator && state.operatorData) {
        for (const zone of state.operatorData.danger_zones) {
          if (zone.map_name.toLowerCase() !== selectedMap) continue;
          const x = rect.x + zone.center.u * rect.width;
          const y = rect.y + zone.center.v * rect.height;
          const radius = Math.min(48, 12 + Math.sqrt(zone.sample_count) * 5);
          const color = weaponColor(zone.weapon_name);
          const halo = context.createRadialGradient(x, y, 1, x, y, radius);
          halo.addColorStop(0, `${color}66`);
          halo.addColorStop(1, `${color}00`);
          context.fillStyle = halo;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.fill();
          context.strokeStyle = `${color}bb`;
          context.lineWidth = 1;
          context.beginPath();
          context.arc(x, y, radius * 0.62, 0, Math.PI * 2);
          context.stroke();
        }

        for (const vector of state.operatorData.sightline_vectors) {
          if (vector.map_name.toLowerCase() !== selectedMap) continue;
          drawSightline(
            vector,
            rect,
            { series_id: vector.series_id, map_name: vector.map_name, round_number: vector.round_number },
            hits,
            state.replay ? 0.22 : 0.9,
          );
        }
      }

      if (state.showUtility && state.utilityData) {
        for (const point of state.utilityData.minimap_points) {
          if (point.map_name.toLowerCase() !== selectedMap) continue;
          drawUtilityPoint(
            point,
            rect,
            state.mapInfo,
            state.aimDirectionIndex,
            { series_id: point.series_id, map_name: point.map_name, round_number: point.round_number },
            hits,
            state.replay ? 0.22 : 0.88,
          );
        }
      }

      if (state.replay) {
        const visibleEvents = getVisibleEvents(state.replay, playheadRef.current);
        for (const event of visibleEvents) {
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
              1,
            );
          } else if (
            event.type === "kill" &&
            event.sightline.killer_u != null && event.sightline.killer_v != null &&
            event.sightline.victim_u != null && event.sightline.victim_v != null
          ) {
            const vector: SightlineVector = {
              killer_u: event.sightline.killer_u,
              killer_v: event.sightline.killer_v,
              victim_u: event.sightline.victim_u,
              victim_v: event.sightline.victim_v,
              weapon_name: event.weapon_name,
              killer: event.killer,
              victim: event.victim,
              series_id: state.replay.series_id,
              map_name: state.replay.map_name,
              round_number: state.replay.round_number,
            };
            drawSightline(vector, rect, eventEvidence(state.replay), hits);
          }
        }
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
      .find((candidate) => pointOnSegmentDistance(x, y, candidate) < (candidate.kind === "utility" ? 12 : 8));
    return { x, y, hit };
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const { x, y, hit } = locateHit(event);
    setHoverCard(hit ? { x, y, label: hit.label, detail: hit.detail } : null);
  }

  function handleCanvasClick(event: MouseEvent<HTMLCanvasElement>) {
    const { hit } = locateHit(event);
    if (hit) evidenceCallbackRef.current(hit.evidence);
  }

  function changePlayhead(value: number) {
    playheadRef.current = value;
    setPlayback({ key: replayKey, seconds: value, playing: false });
  }

  const replaySetup = replay?.timeline.find((event) => event.type === "economy_setup");
  const replayOutcome = replay?.timeline.find(
    (event) => event.type === "round_outcome" && eventClock(event) <= playhead,
  );

  return (
    <section className="tactical-panel">
      <div className="panel-heading tactical-heading">
        <div>
          <div className="eyebrow">LIVE TACTICAL SURFACE</div>
          <h2>{mapInfo?.name ?? "Map intelligence"}</h2>
        </div>
        <div className="canvas-heading-meta">
          {replay ? (
            <span className="replay-live-tag"><i /> ROUND {replay.round_number} REPLAY</span>
          ) : (
            <span className="coordinate-badge">CALIBRATED MINIMAP · UV</span>
          )}
          {loading && <span className="loading-pulse">SYNCING</span>}
        </div>
      </div>

      <div className="canvas-toolbar">
        <span className="layer-caption">OVERLAYS</span>
        <button
          aria-pressed={showOperator}
          className={`layer-toggle${showOperator ? " selected" : ""}`}
          onClick={() => setShowOperator((value) => !value)}
          type="button"
        >
          <i className="legend-dot sniper-dot" /> OPERATOR / SNIPER
        </button>
        <button
          aria-pressed={showUtility}
          className={`layer-toggle${showUtility ? " selected" : ""}`}
          onClick={() => setShowUtility((value) => !value)}
          type="button"
        >
          <i className="legend-dot confirmed-dot" /> CONFIRMED
        </button>
        <span className="layer-key"><i className="legend-dot origin-dot" /> CAST ORIGIN</span>
        <span className="layer-key"><i className="legend-dot inferred-dot" /> 3D AIM RAY</span>
        <span className="canvas-scale">{utilityData?.cast_count ?? 0} CASTS · {operatorData?.sightline_vectors.length ?? 0} SIGHTLINES</span>
      </div>

      <div className="canvas-wrap">
        <canvas
          aria-label={`Interactive ${mapInfo?.name ?? "VALORANT"} tactical map. Click an engagement or utility marker to open its round replay.`}
          className="tactical-canvas"
          onClick={handleCanvasClick}
          onPointerLeave={() => setHoverCard(null)}
          onPointerMove={handlePointerMove}
          ref={canvasRef}
          role="img"
        />
        {hoverCard && (
          <div className="canvas-tooltip" style={{ left: hoverCard.x + 14, top: hoverCard.y + 14 }}>
            <strong>{hoverCard.label}</strong>
            <span>{hoverCard.detail}</span>
            <small>CLICK TO OPEN ROUND REPLAY</small>
          </div>
        )}
        {!mapInfo && <div className="canvas-empty-state">Waiting for map index from FastAPI.</div>}
        {imageFailed && <span className="fallback-indicator">GRID FALLBACK</span>}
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
      </div>

      {replay ? (
        <div className="replay-controls">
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
            {playing ? "Ⅱ" : "▶"}
          </button>
          <label className="sr-only" htmlFor="replay-scrubber">Round clock</label>
          <input
            className="replay-scrubber"
            id="replay-scrubber"
            max={maxTime || 1}
            min={0}
            onChange={(event) => changePlayhead(Number(event.target.value))}
            step={0.1}
            type="range"
            value={Math.min(playhead, maxTime || 0)}
          />
          <span className="clock-readout">{clockLabel(playhead)} / {clockLabel(maxTime)}</span>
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
            className="close-replay"
            onClick={() => setPlayback({ key: replayKey, seconds: playhead, playing: false })}
            title="Pause replay"
            type="button"
          >
            PAUSE
          </button>
        </div>
      ) : (
        <div className="canvas-footer">
          <span>SELECT A SIGHTLINE OR PROOF ROUND TO SCRUB A 60 FPS ROUND</span>
          <span>{operatorData?.sample_rounds ?? 0} ROUNDS IN CURRENT OPERATOR SAMPLE</span>
        </div>
      )}
    </section>
  );
}