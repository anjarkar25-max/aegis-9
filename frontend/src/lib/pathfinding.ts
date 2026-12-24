import type { OperatorProfile, PlaybookToken, PlaybookUtilityTrigger } from "@/lib/api";

export interface WalkableGrid {
  size: number;
  walkable: Uint8Array;
}

export function buildWalkableGridFromImage(image: HTMLImageElement, size = 72): WalkableGrid | null {
  try {
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const walkable = new Uint8Array(size * size);
    let walkableCount = 0;

    for (let i = 0; i < size * size; i += 1) {
      const a = data[i * 4 + 3];
      const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      // Playable map floor is opaque and not a bright outer white border stroke
      const isFloor = a >= 55 && lum < 238;
      walkable[i] = isFloor ? 1 : 0;
      if (isFloor) walkableCount += 1;
    }

    // Fallback safety if CORS/format produced an empty mask
    if (walkableCount < size * size * 0.05) return null;
    return { size, walkable };
  } catch {
    return null;
  }
}

export function snapUvToWalkable(u: number, v: number, grid: WalkableGrid | null): { u: number; v: number } {
  const cu = Math.max(0.04, Math.min(0.96, u));
  const cv = Math.max(0.04, Math.min(0.96, v));
  if (!grid) return { u: cu, v: cv };

  const { size, walkable } = grid;
  const sx = Math.min(size - 1, Math.max(0, Math.floor(cu * size)));
  const sy = Math.min(size - 1, Math.max(0, Math.floor(cv * size)));
  if (walkable[sy * size + sx] === 1) return { u: cu, v: cv };

  for (let r = 1; r <= 14; r += 1) {
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = sx + dx;
        const ny = sy + dy;
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
        if (walkable[ny * size + nx] === 1) {
          return {
            u: (nx + 0.5) / size,
            v: (ny + 0.5) / size,
          };
        }
      }
    }
  }
  return { u: cu, v: cv };
}

/**
 * 8-directional A* corridor pathfinder over the Riot minimap walkable mask.
 * Returns simplified corner-turning UV waypoints so Agents never walk through solid map walls.
 */
export function findCorridorPath(
  startU: number,
  startV: number,
  endU: number,
  endV: number,
  grid: WalkableGrid | null,
): Array<{ u: number; v: number }> {
  const s = snapUvToWalkable(startU, startV, grid);
  const e = snapUvToWalkable(endU, endV, grid);
  if (!grid) return [e];

  const { size, walkable } = grid;
  const sx = Math.min(size - 1, Math.max(0, Math.floor(s.u * size)));
  const sy = Math.min(size - 1, Math.max(0, Math.floor(s.v * size)));
  const ex = Math.min(size - 1, Math.max(0, Math.floor(e.u * size)));
  const ey = Math.min(size - 1, Math.max(0, Math.floor(e.v * size)));
  if (sx === ex && sy === ey) return [e];

  const total = size * size;
  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const startIdx = sy * size + sx;
  const endIdx = ey * size + ex;
  gScore[startIdx] = 0;

  const open: Array<{ idx: number; f: number }> = [
    { idx: startIdx, f: Math.hypot(ex - sx, ey - sy) },
  ];
  inOpen[startIdx] = 1;

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  let reached = false;
  let iterations = 0;

  while (open.length > 0 && iterations < 3400) {
    iterations += 1;
    let bestPos = 0;
    for (let i = 1; i < open.length; i += 1) {
      if (open[i].f < open[bestPos].f) bestPos = i;
    }
    const current = open.splice(bestPos, 1)[0].idx;
    if (current === endIdx) {
      reached = true;
      break;
    }
    closed[current] = 1;
    const cx = current % size;
    const cy = Math.floor(current / size);

    for (const [dx, dy, cost] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const nIdx = ny * size + nx;
      if (closed[nIdx] === 1 || walkable[nIdx] === 0) continue;
      const tentative = gScore[current] + cost;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentative;
        const f = tentative + Math.hypot(ex - nx, ey - ny);
        if (inOpen[nIdx] === 0) {
          open.push({ idx: nIdx, f });
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  if (!reached) return [e];

  // Reconstruct cell chain
  const raw: Array<{ x: number; y: number }> = [];
  let cur = endIdx;
  while (cur !== -1 && cur !== startIdx) {
    raw.push({ x: cur % size, y: Math.floor(cur / size) });
    cur = cameFrom[cur];
  }
  raw.reverse();
  if (raw.length <= 2) return [e];

  // Keep only direction-change corners + evenly spaced turns (max 5 waypoints for smooth motion)
  const corners: Array<{ u: number; v: number }> = [];
  let prevDx = raw[0].x - sx;
  let prevDy = raw[0].y - sy;

  for (let i = 1; i < raw.length; i += 1) {
    const dx = raw[i].x - raw[i - 1].x;
    const dy = raw[i].y - raw[i - 1].y;
    if (dx !== prevDx || dy !== prevDy) {
      corners.push({ u: (raw[i - 1].x + 0.5) / size, v: (raw[i - 1].y + 0.5) / size });
      prevDx = dx;
      prevDy = dy;
    }
  }
  corners.push(e);

  if (corners.length <= 5) return corners;
  const sampled: Array<{ u: number; v: number }> = [];
  const step = (corners.length - 1) / 4;
  for (let i = 0; i < 4; i += 1) {
    sampled.push(corners[Math.round(i * step)]);
  }
  sampled.push(e);
  return sampled;
}

export function routeTokensThroughCorridors(
  tokens: PlaybookToken[],
  grid: WalkableGrid | null,
): PlaybookToken[] {
  if (!grid) return tokens;
  return tokens.map((tok) => {
    const snappedStart = snapUvToWalkable(tok.u, tok.v, grid);
    if (tok.waypoints.length === 0) {
      return { ...tok, u: snappedStart.u, v: snappedStart.v };
    }
    const sorted = [...tok.waypoints].sort((a, b) => a.t - b.t);
    const expanded: Array<{ t: number; u: number; v: number }> = [];
    let prevU = snappedStart.u;
    let prevV = snappedStart.v;
    let prevT = 0;

    for (const wp of sorted) {
      const target = snapUvToWalkable(wp.u, wp.v, grid);
      const seg = findCorridorPath(prevU, prevV, target.u, target.v, grid);
      const span = Math.max(0.6, wp.t - prevT);
      seg.forEach((pt, idx) => {
        const frac = (idx + 1) / seg.length;
        expanded.push({
          t: Number((prevT + span * frac).toFixed(2)),
          u: pt.u,
          v: pt.v,
        });
      });
      prevU = target.u;
      prevV = target.v;
      prevT = wp.t;
    }
    return {
      ...tok,
      u: snappedStart.u,
      v: snappedStart.v,
      waypoints: expanded,
    };
  });
}

function segmentIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(cx - x1, cy - y1) <= r;
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return Math.hypot(cx - px, cy - py) <= r;
}

export interface CounterfactualSurvivalStats {
  baselinePct: number;
  projectedPct: number;
  deltaPct: number;
  blockedLanes: number;
  totalLanes: number;
  displacedZones: number;
}

export function computeCounterfactualSurvival(
  triggers: PlaybookUtilityTrigger[],
  operatorData: OperatorProfile | null,
  mapName: string,
): CounterfactualSurvivalStats {
  const mapLow = mapName.trim().toLowerCase();
  const smokes = triggers.filter((t) => t.kind === "smoke");
  const flashes = triggers.filter((t) => t.kind === "flash");
  const recons = triggers.filter((t) => t.kind === "recon");

  const mapLines = (operatorData?.sightline_vectors ?? [])
    .filter((v) => v.map_name.toLowerCase() === mapLow)
    .slice(0, 20);
  const mapZones = (operatorData?.danger_zones ?? []).filter(
    (z) => z.map_name.toLowerCase() === mapLow,
  );

  const baselinePct = Math.max(26, Math.min(54, 48 - mapZones.length * 3));
  let blockedLanes = 0;
  for (const line of mapLines) {
    const blocked = smokes.some((sm) =>
      segmentIntersectsCircle(line.killer_u, line.killer_v, line.victim_u, line.victim_v, sm.u, sm.v, 0.068),
    );
    if (blocked) blockedLanes += 1;
  }

  let displacedZones = 0;
  for (const z of mapZones) {
    const hit = flashes.some((fl) => Math.hypot(z.center.u - fl.u, z.center.v - fl.v) <= 0.16)
      || recons.some((rc) => Math.hypot(z.center.u - rc.u, z.center.v - rc.v) <= 0.22);
    if (hit) displacedZones += 1;
  }

  const smokeBoost = mapLines.length > 0
    ? Math.round((blockedLanes / Math.max(1, Math.min(8, mapLines.length))) * 26)
    : Math.min(18, smokes.length * 9);
  const utilBoost = Math.min(18, displacedZones * 8 + Math.min(2, flashes.length) * 4 + Math.min(1, recons.length) * 4);
  const projectedPct = Math.max(baselinePct, Math.min(93, baselinePct + smokeBoost + utilBoost));

  return {
    baselinePct,
    projectedPct,
    deltaPct: projectedPct - baselinePct,
    blockedLanes,
    totalLanes: mapLines.length,
    displacedZones,
  };
}