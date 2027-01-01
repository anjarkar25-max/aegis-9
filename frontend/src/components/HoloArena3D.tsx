"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type {
  MapInfo,
  MatchupCollision,
  OperatorProfile,
  PlaybookToken,
  PlaybookUtilityTrigger,
  SpikePlantReplayEvent,
  RoundReplay,
} from "@/lib/api";

export interface HoloStamp {
  kind: string;
  u: number;
  v: number;
  color: string;
}

export interface HoloTrail {
  player: string;
  team: string;
  isAttack: boolean;
  agent: string | null;
  deathTime: number | null;
  waypoints: Array<{ t: number; u: number; v: number }>;
}

export interface Playbook3DSimulation {
  time: number;
  tokens: PlaybookToken[];
  triggers: PlaybookUtilityTrigger[];
}

interface Inspected3DTarget {
  badge: string;
  title: string;
  subtitle: string;
  detail: string;
  accent: string;
  u: number;
  v: number;
  agentKey?: string;
}

type AbilityVisual = "smoke" | "recon" | "control" | "barrier" | "wave" | "flash" | "other";

function classifyAbilityVisual(abilityName: string): AbilityVisual {
  const ability = abilityName.toLowerCase();
  if (/paranoia/.test(ability)) return "wave";
  if (/barrier mesh/.test(ability)) return "barrier";
  if (/cyber cage|mosh|nanoswarm|sonic sensor|tripwire|spycam|spy cam|alarmbot|turret|snake bite|molly|swarm/.test(ability)) return "control";
  if (/smoke|dark cover|sky smoke|nebula|toxic screen|cloudburst|orb|ruse|cascade|wall/.test(ability)) return "smoke";
  if (/recon|haunt|zero.?point|sonar|drone|dart|eye|prowler|seeker/.test(ability)) return "recon";
  if (/flash|blindside|blind|flashpoint|curveball|dizzy|fault|stun|leer/.test(ability)) return "flash";
  return "other";
}

function replayPositionAt(points: HoloTrail["waypoints"], time: number): { u: number; v: number } | null {
  if (points.length === 0) return null;
  const first = points[0];
  if (time <= first.t) return { u: first.u, v: first.v };
  for (let i = 1; i < points.length; i += 1) {
    const previous = points[i - 1];
    const next = points[i];
    if (time <= next.t) {
      const progress = Math.max(0, Math.min(1, (time - previous.t) / Math.max(0.05, next.t - previous.t)));
      return {
        u: previous.u + (next.u - previous.u) * progress,
        v: previous.v + (next.v - previous.v) * progress,
      };
    }
  }
  const last = points[points.length - 1];
  return { u: last.u, v: last.v };
}

function setAgentOpacity(group: THREE.Group, opacity: number) {
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const baseOpacity = material.userData.aegisBaseOpacity as number | undefined;
      material.opacity = (baseOpacity ?? 1) * opacity;
    }
  });
}

interface HoloArena3DProps {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  matchupData: MatchupCollision | null;
  replay: RoundReplay | null;
  replayTrails: HoloTrail[];
  playhead: number;
  stamps: HoloStamp[];
  cameraMode?: ReplayCameraMode;
  onCameraModeChange?: (mode: ReplayCameraMode) => void;
  activeKillFocus: { u: number; v: number; isSniper: boolean } | null;
  playbookSim?: Playbook3DSimulation | null;
  heatTerrain?: boolean;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

type CamPreset = "iso" | "low" | "top" | "pov";
type ReplayCameraMode = "director" | "tactical" | "orbit";

interface WalkModeState {
  active: boolean;
  siteLabel: string;
  progress: number;
  paused: boolean;
}

interface WalkThreat {
  key: string;
  peekT: number;
  player: string | null;
  weapon: string | null;
  round: number | null;
  killer: { u: number; v: number } | null;
  victim: { u: number; v: number } | null;
  source: "sightline" | "danger-zone";
}

type WalkThreatStatus = "exposed" | "severed" | "estimated";

const ARENA_SIZE = 10.8;

const MAP_SITE_BEACONS: Record<string, Array<{ label: string; u: number; v: number; color: string }>> = {
  ascent: [
    { label: "A SITE", u: 0.72, v: 0.28, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.5, color: "#FBBF24" },
    { label: "B SITE", u: 0.25, v: 0.28, color: "#FF4655" },
  ],
  abyss: [
    { label: "A SITE", u: 0.74, v: 0.34, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.52, color: "#FBBF24" },
    { label: "B SITE", u: 0.24, v: 0.36, color: "#FF4655" },
  ],
  bind: [
    { label: "A SITE", u: 0.68, v: 0.32, color: "#00D8FF" },
    { label: "B SITE", u: 0.26, v: 0.34, color: "#FF4655" },
  ],
  breeze: [
    { label: "A SITE", u: 0.75, v: 0.34, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.48, color: "#FBBF24" },
    { label: "B SITE", u: 0.24, v: 0.3, color: "#FF4655" },
  ],
  fracture: [
    { label: "A SITE", u: 0.74, v: 0.5, color: "#00D8FF" },
    { label: "B SITE", u: 0.26, v: 0.5, color: "#FF4655" },
  ],
  haven: [
    { label: "A SITE", u: 0.78, v: 0.32, color: "#00D8FF" },
    { label: "B SITE", u: 0.5, v: 0.38, color: "#FBBF24" },
    { label: "C SITE", u: 0.22, v: 0.32, color: "#FF4655" },
  ],
  icebox: [
    { label: "A SITE", u: 0.72, v: 0.36, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.54, color: "#FBBF24" },
    { label: "B SITE", u: 0.24, v: 0.34, color: "#FF4655" },
  ],
  lotus: [
    { label: "A SITE", u: 0.78, v: 0.34, color: "#00D8FF" },
    { label: "B SITE", u: 0.5, v: 0.42, color: "#FBBF24" },
    { label: "C SITE", u: 0.22, v: 0.34, color: "#FF4655" },
  ],
  pearl: [
    { label: "A SITE", u: 0.74, v: 0.36, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.48, color: "#FBBF24" },
    { label: "B SITE", u: 0.24, v: 0.36, color: "#FF4655" },
  ],
  split: [
    { label: "A SITE", u: 0.74, v: 0.32, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.52, color: "#FBBF24" },
    { label: "B SITE", u: 0.26, v: 0.32, color: "#FF4655" },
  ],
  sunset: [
    { label: "A SITE", u: 0.74, v: 0.36, color: "#00D8FF" },
    { label: "MID", u: 0.5, v: 0.52, color: "#FBBF24" },
    { label: "B SITE", u: 0.24, v: 0.36, color: "#FF4655" },
  ],
};

function uvToWorld(u: number, v: number): { x: number; z: number } {
  return {
    x: (u - 0.5) * ARENA_SIZE,
    z: (v - 0.5) * ARENA_SIZE,
  };
}

function normalizedMapKey(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z]/g, "");
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function pointSegmentDistance(u: number, v: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0 ? clamp01(((u - ax) * dx + (v - ay) * dy) / lengthSquared) : 0;
  return Math.hypot(u - (ax + dx * t), v - (ay + dy * t));
}

function segmentSmokeIntersectT(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  smokes: Array<{ x: number; z: number; r: number }>,
): number | null {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 0.001) return null;

  let bestT: number | null = null;
  for (const s of smokes) {
    const fx = ax - s.x;
    const fz = az - s.z;
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - s.r * s.r;
    const disc = b * b - 4 * len2 * c;
    if (disc < 0) continue;
    const sq = Math.sqrt(disc);
    const t1 = (-b - sq) / (2 * len2);
    const t2 = (-b + sq) / (2 * len2);
    const hitT = t1 >= 0.04 && t1 <= 0.96 ? t1 : t2 >= 0.04 && t2 <= 0.96 ? t2 : null;
    if (hitT !== null && (bestT === null || hitT < bestT)) {
      bestT = hitT;
    }
  }
  return bestT;
}

function evalPlaybookTokenPos(tok: PlaybookToken, t: number): { u: number; v: number; angle: number } {
  if (!tok.waypoints || tok.waypoints.length === 0 || t <= 0) {
    return { u: tok.u, v: tok.v, angle: tok.team === "attack" ? -Math.PI / 2 : Math.PI / 2 };
  }
  const pts = [{ t: 0, u: tok.u, v: tok.v }, ...[...tok.waypoints].sort((a, b) => a.t - b.t)];
  for (let i = 1; i < pts.length; i += 1) {
    if (t <= pts[i].t) {
      const prev = pts[i - 1];
      const next = pts[i];
      const frac = Math.max(0, Math.min(1, (t - prev.t) / Math.max(0.05, next.t - prev.t)));
      return {
        u: prev.u + (next.u - prev.u) * frac,
        v: prev.v + (next.v - prev.v) * frac,
        angle: Math.atan2(-(next.v - prev.v), next.u - prev.u),
      };
    }
  }
  const last = pts[pts.length - 1];
  const before = pts[pts.length - 2];
  return {
    u: last.u,
    v: last.v,
    angle: Math.atan2(-(last.v - before.v), last.u - before.u),
  };
}

function createArchitecturalFloorTexture(image: HTMLImageElement | null, mapName: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext("2d");
  if (ctx) {
    const bg = ctx.createRadialGradient(512, 512, 60, 512, 512, 680);
    bg.addColorStop(0, "#101a2b");
    bg.addColorStop(1, "#070c16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 1024);

    if (image) {
      ctx.save();
      ctx.filter = "contrast(1.18) brightness(0.72) saturate(0.85)";
      ctx.drawImage(image, 0, 0, 1024, 1024);
      ctx.restore();
    }

    ctx.strokeStyle = "rgba(148, 197, 255, 0.085)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 32; i += 1) {
      const p = (i / 32) * 1024;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 1024);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(1024, p);
      ctx.stroke();
    }

    if (!image) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
      ctx.font = "bold 44px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(mapName.toUpperCase() || "AEGIS-9 3D", 512, 512);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createProceduralRoughnessMap(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#b8b8b8";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i += 1) {
      const v = 135 + Math.floor(Math.random() * 80);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function createOperatorNameplate(label: string, colorHex: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 84;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 84);
    ctx.fillStyle = "rgba(6, 10, 19, 0.9)";
    ctx.fillRect(14, 14, 228, 56);
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, 228, 56);
    ctx.fillStyle = colorHex;
    ctx.fillRect(14, 14, 10, 56);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 30px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label.slice(0, 9).toUpperCase(), 134, 44);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeatCalloutTexture(text: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 72;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 320, 72);
    ctx.fillStyle = "rgba(5, 10, 22, 0.9)";
    ctx.fillRect(10, 12, 300, 48);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 12, 300, 48);
    ctx.fillStyle = accent;
    ctx.fillRect(10, 12, 10, 48);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 22px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text.slice(0, 26), 166, 37);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSiteBeaconTexture(label: string, colorHex: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 96);
    ctx.beginPath();
    ctx.moveTo(22, 16);
    ctx.lineTo(242, 16);
    ctx.lineTo(234, 80);
    ctx.lineTo(14, 80);
    ctx.closePath();
    ctx.fillStyle = "rgba(5, 10, 22, 0.84)";
    ctx.fill();
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = colorHex;
    ctx.fillRect(26, 26, 8, 44);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 32px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 136, 49);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeGroup(group: THREE.Group, skipGeoDispose = false, skipMatDispose = false) {
  while (group.children.length > 0) {
    const obj = group.children[0];
    group.remove(obj);
    obj.traverse((child) => {
      if (child instanceof THREE.InstancedMesh || child instanceof THREE.Mesh || child instanceof THREE.Line) {
        if (!skipGeoDispose) child.geometry?.dispose();
        if (!skipMatDispose) {
          const mat = child.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat?.dispose();
        }
      } else if (child instanceof THREE.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      }
    });
  }
}

function buildRealisticArchitecture(image: HTMLImageElement): THREE.Group | null {
  try {
    const grid = 112;
    const off = document.createElement("canvas");
    off.width = grid;
    off.height = grid;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, grid, grid);
    const data = ctx.getImageData(0, 0, grid, grid).data;

    const alpha = new Uint8Array(grid * grid);
    const lum = new Float32Array(grid * grid);
    for (let i = 0; i < grid * grid; i += 1) {
      alpha[i] = data[i * 4 + 3];
      lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    }

    const perimeterWalls: Array<{ gx: number; gy: number; h: number }> = [];
    const coverCrates: Array<{ gx: number; gy: number; h: number }> = [];

    for (let y = 1; y < grid - 1; y += 1) {
      for (let x = 1; x < grid - 1; x += 1) {
        const idx = y * grid + x;
        if (alpha[idx] < 80) continue;

        const voidNeighbors =
          (alpha[(y - 1) * grid + x] < 45 ? 1 : 0) +
          (alpha[(y + 1) * grid + x] < 45 ? 1 : 0) +
          (alpha[y * grid + (x - 1)] < 45 ? 1 : 0) +
          (alpha[y * grid + (x + 1)] < 45 ? 1 : 0);

        if (voidNeighbors > 0) {
          perimeterWalls.push({ gx: x, gy: y, h: voidNeighbors >= 2 ? 0.52 : 0.42 });
          continue;
        }

        const l = lum[idx];
        const grad = Math.max(
          Math.abs(l - lum[(y - 1) * grid + x]),
          Math.abs(l - lum[(y + 1) * grid + x]),
          Math.abs(l - lum[y * grid + (x - 1)]),
          Math.abs(l - lum[y * grid + (x + 1)]),
        );
        if (l >= 218 && grad >= 48) {
          coverCrates.push({ gx: x, gy: y, h: 0.24 });
        }
      }
    }

    if (perimeterWalls.length === 0 && coverCrates.length === 0) return null;

    const group = new THREE.Group();
    const cell = ARENA_SIZE / grid;
    const dummy = new THREE.Object3D();

    if (perimeterWalls.length > 0) {
      const wallGeo = new THREE.BoxGeometry(cell * 1.04, 1, cell * 1.04);
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0x162235,
        metalness: 0.35,
        roughness: 0.58,
      });
      const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, perimeterWalls.length);
      wallInst.castShadow = true;
      wallInst.receiveShadow = true;

      const trimGeo = new THREE.BoxGeometry(cell * 1.06, 0.022, cell * 1.06);
      const trimMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.32,
        metalness: 0.5,
        roughness: 0.3,
      });
      const trimInst = new THREE.InstancedMesh(trimGeo, trimMat, perimeterWalls.length);

      perimeterWalls.forEach((w, i) => {
        const wx = ((w.gx + 0.5) / grid - 0.5) * ARENA_SIZE;
        const wz = ((w.gy + 0.5) / grid - 0.5) * ARENA_SIZE;
        dummy.position.set(wx, w.h / 2 + 0.01, wz);
        dummy.scale.set(1, w.h, 1);
        dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(wx, w.h + 0.02, wz);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        trimInst.setMatrixAt(i, dummy.matrix);
      });
      wallInst.instanceMatrix.needsUpdate = true;
      trimInst.instanceMatrix.needsUpdate = true;
      group.add(wallInst, trimInst);
    }

    if (coverCrates.length > 0) {
      const crateGeo = new THREE.BoxGeometry(cell * 1.08, 1, cell * 1.08);
      const crateMat = new THREE.MeshStandardMaterial({
        color: 0x24344d,
        metalness: 0.25,
        roughness: 0.65,
      });
      const crateInst = new THREE.InstancedMesh(crateGeo, crateMat, coverCrates.length);
      crateInst.castShadow = true;
      crateInst.receiveShadow = true;

      coverCrates.forEach((c, i) => {
        const wx = ((c.gx + 0.5) / grid - 0.5) * ARENA_SIZE;
        const wz = ((c.gy + 0.5) / grid - 0.5) * ARENA_SIZE;
        dummy.position.set(wx, c.h / 2 + 0.01, wz);
        dummy.scale.set(1, c.h, 1);
        dummy.updateMatrix();
        crateInst.setMatrixAt(i, dummy.matrix);
      });
      crateInst.instanceMatrix.needsUpdate = true;
      group.add(crateInst);
    }

    return group;
  } catch {
    return null;
  }
}

function createOperatorFigure(
  label: string,
  isAttack: boolean,
  inspectMeta: Inspected3DTarget,
): {
  group: THREE.Group;
  ring: THREE.Mesh;
  fovCone: THREE.Mesh;
  trailLine: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  lastX: number;
  lastZ: number;
  label: string;
  isAttack: boolean;
} {
  const group = new THREE.Group();
  group.userData.aegisInspect = inspectMeta;

  const hex = isAttack ? 0x00d8ff : 0xff3b52;
  const cssHex = isAttack ? "#00D8FF" : "#FF3B52";

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.28, 24),
    new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.12, 0.34, 6, 10),
    new THREE.MeshStandardMaterial({
      color: isAttack ? 0x0f2d45 : 0x3b131d,
      emissive: hex,
      emissiveIntensity: 0.45,
      metalness: 0.5,
      roughness: 0.3,
    }),
  );
  body.position.y = 0.32;
  body.castShadow = true;
  body.userData.aegisInspect = inspectMeta;

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 12, 12),
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: hex,
      emissiveIntensity: 0.55,
      metalness: 0.6,
      roughness: 0.2,
    }),
  );
  head.position.y = 0.64;
  head.castShadow = true;
  head.userData.aegisInspect = inspectMeta;

  const fovCone = new THREE.Mesh(
    new THREE.CircleGeometry(1.5, 24, -Math.PI * 65 / 360, Math.PI * 65 / 180),
    new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false }),
  );
  fovCone.rotation.x = -Math.PI / 2;
  fovCone.position.y = 0.036;

  const trailPositions = new Float32Array(10 * 3);
  const trailColors = new Float32Array(10 * 3);
  const trailGeometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(trailPositions, 3).setUsage(THREE.DynamicDrawUsage);
  const colorAttribute = new THREE.BufferAttribute(trailColors, 3).setUsage(THREE.DynamicDrawUsage);
  trailGeometry.setAttribute("position", positionAttribute);
  trailGeometry.setAttribute("color", colorAttribute);
  trailGeometry.setDrawRange(0, 0);
  const trailLine = new THREE.Line(
    trailGeometry,
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  trailLine.frustumCulled = false;
  trailLine.visible = false;

  const labelSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: createOperatorNameplate(label, cssHex), transparent: true }),
  );
  labelSprite.scale.set(0.95, 0.31, 1);
  labelSprite.position.y = 1.04;

  group.add(ring, body, head, fovCone, trailLine, labelSprite);
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      material.userData.aegisBaseOpacity = material.opacity;
      material.transparent = true;
    }
  });
  return { group, ring, fovCone, trailLine, lastX: 0, lastZ: 0, label, isAttack };
}

function findInspectMeta(obj: THREE.Object3D | null): Inspected3DTarget | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData && cur.userData.aegisInspect) {
      return cur.userData.aegisInspect as Inspected3DTarget;
    }
    cur = cur.parent;
  }
  return null;
}

export default function HoloArena3D({
  mapInfo,
  operatorData,
  matchupData,
  replay,
  replayTrails,
  playhead,
  stamps,
  cameraMode = "director",
  onCameraModeChange = () => undefined,
  activeKillFocus,
  playbookSim = null,
  heatTerrain = false,
  onCanvasReady,
}: HoloArena3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const onCanvasReadyRef = useRef(onCanvasReady);
  const onCameraModeChangeRef = useRef(onCameraModeChange);
  const [camPreset, setCamPreset] = useState<CamPreset>("iso");
  const [localHeat, setLocalHeat] = useState(false);
  const [occlusionOn, setOcclusionOn] = useState(true);
  const [ghostSwarmOn, setGhostSwarmOn] = useState(false);
  const [povLabel, setPovLabel] = useState<string>("AUTO-DRONE");
  const [gpuLost, setGpuLost] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState(0);
  const [inspected, setInspected] = useState<Inspected3DTarget | null>(null);
  const [siteNotice, setSiteNotice] = useState<{ label: string; seconds: number | null; estimated: boolean } | null>(null);
  const [occlusionStats, setOcclusionStats] = useState<{ severed: number; total: number }>({ severed: 0, total: 0 });
  const [walkMode, setWalkMode] = useState<WalkModeState>({ active: false, siteLabel: "", progress: 0, paused: false });
  const [walkTelemetry, setWalkTelemetry] = useState<{ currentPeekIndex: number; statuses: WalkThreatStatus[] }>({
    currentPeekIndex: -1,
    statuses: [],
  });
  const orbitTargetRef = useRef({ theta: -0.36, phi: 0.74, radius: 11.2, tx: 0, tz: 0 });
  const cameraPoseRef = useRef({ theta: -0.36, phi: 0.74, radius: 11.2, tx: 0, tz: 0 });
  const walkProgressRef = useRef(0);
  const walkCameraPoseRef = useRef({ theta: -0.36, phi: 0.74, radius: 11.2, tx: 0, tz: 0 });
  const focusPinRef = useRef<{ x: number; z: number } | null>(null);
  const povAgentKeyRef = useRef<string | null>(null);
  const camSwoopRef = useRef<number>(1);

  const heatActive = Boolean(heatTerrain || localHeat);
  const playbookTokens = playbookSim?.tokens ?? null;
  const mapKey = normalizedMapKey(mapInfo?.name ?? "");
  const walkSites = useMemo(
    () => (MAP_SITE_BEACONS[mapKey] ?? []).filter((site) => /^[ABC] SITE$/i.test(site.label)),
    [mapKey],
  );
  const siteSightlineCounts = useMemo(
    () => walkSites.map((site) => ({
      label: site.label,
      count: (operatorData?.sightline_vectors ?? []).filter((vector) =>
        normalizedMapKey(vector.map_name) === mapKey
        && pointSegmentDistance(site.u, site.v, vector.killer_u, vector.killer_v, vector.victim_u, vector.victim_v) <= 0.34,
      ).length,
    })),
    [mapKey, operatorData, walkSites],
  );
  const defaultWalkSiteLabel = [...siteSightlineCounts]
    .sort((a, b) => b.count - a.count || (a.label === "B SITE" ? -1 : b.label === "B SITE" ? 1 : a.label.localeCompare(b.label)))[0]?.label
    ?? walkSites.find((site) => site.label === "B SITE")?.label
    ?? walkSites.find((site) => site.label === "A SITE")?.label
    ?? walkSites[0]?.label
    ?? "";
  const walkSite = walkSites.find((site) => site.label === walkMode.siteLabel)
    ?? walkSites.find((site) => site.label === defaultWalkSiteLabel)
    ?? null;
  const walkPathData = useMemo(() => {
    if (!walkSite) return null;
    const startU = clamp01(walkSite.u + (walkSite.u - 0.5) * 0.42);
    const chokeU = (startU + walkSite.u) / 2;
    const chokeV = (0.82 + walkSite.v) / 2;
    const points = [
      { ...uvToWorld(startU, 0.82), y: 0.78 },
      { ...uvToWorld(chokeU, chokeV), y: 0.78 },
      { ...uvToWorld(walkSite.u, walkSite.v), y: 0.78 },
    ].map((point) => new THREE.Vector3(point.x, point.y, point.z));
    const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
    const vectors = (operatorData?.sightline_vectors ?? []).filter((vector) =>
      normalizedMapKey(vector.map_name) === mapKey
      && pointSegmentDistance(walkSite.u, walkSite.v, vector.killer_u, vector.killer_v, vector.victim_u, vector.victim_v) <= 0.34,
    );
    const closestProgress = (ax: number, av: number, bx: number, bv: number) => {
      let closest = { t: 0, distance: Number.POSITIVE_INFINITY };
      for (let step = 0; step <= 80; step += 1) {
        const t = step / 80;
        const point = curve.getPoint(t);
        const u = point.x / ARENA_SIZE + 0.5;
        const v = point.z / ARENA_SIZE + 0.5;
        const distance = pointSegmentDistance(u, v, ax, av, bx, bv);
        if (distance < closest.distance) closest = { t, distance };
      }
      return closest;
    };
    const sightlineThreats: WalkThreat[] = vectors.map((vector) => ({
      key: `${vector.series_id}:${vector.round_number}:${vector.killer}:${vector.victim}`,
      peekT: closestProgress(vector.killer_u, vector.killer_v, vector.victim_u, vector.victim_v).t,
      player: vector.killer || null,
      weapon: vector.weapon_name,
      round: vector.round_number,
      killer: { u: vector.killer_u, v: vector.killer_v },
      victim: { u: vector.victim_u, v: vector.victim_v },
      source: "sightline" as const,
    })).filter((threat) => threat.peekT >= 0.1 && threat.peekT <= 0.95)
      .sort((a, b) => a.peekT - b.peekT)
      .slice(0, 4);
    const dangerThreats: WalkThreat[] = sightlineThreats.length > 0 ? [] : (operatorData?.danger_zones ?? [])
      .filter((zone) => normalizedMapKey(zone.map_name) === mapKey
        && Math.hypot(zone.center.u - walkSite.u, zone.center.v - walkSite.v) <= 0.38)
      .map((zone, index) => {
        const closest = closestProgress(zone.center.u, zone.center.v, zone.center.u, zone.center.v);
        return {
          key: `danger:${zone.map_name}:${zone.center.u}:${zone.center.v}:${index}`,
          peekT: closest.t,
          player: null,
          weapon: zone.weapon_name ?? null,
          round: zone.evidence_rounds[0]?.round_number ?? null,
          killer: null,
          victim: null,
          source: "danger-zone" as const,
        };
      })
      .filter((threat) => threat.peekT >= 0.1 && threat.peekT <= 0.95)
      .sort((a, b) => a.peekT - b.peekT)
      .slice(0, 4);
    return { curve, threats: sightlineThreats.length > 0 ? sightlineThreats : dangerThreats };
  }, [mapKey, operatorData, walkSite]);
  const walkAvailable = !replay && !playbookSim && walkSites.length > 0;
  const effectiveWalkMode = useMemo(
    () => walkAvailable ? walkMode : { ...walkMode, active: false },
    [walkAvailable, walkMode],
  );

  useEffect(() => {
    onCanvasReadyRef.current = onCanvasReady;
  }, [onCanvasReady]);

  useEffect(() => {
    onCameraModeChangeRef.current = onCameraModeChange;
  }, [onCameraModeChange]);

  useEffect(() => {
    if (!replay) return;
    if (cameraMode === "tactical") {
      orbitTargetRef.current = { theta: 0, phi: 0.06, radius: 14.2, tx: 0, tz: 0 };
    } else if (cameraMode === "director") {
      orbitTargetRef.current = { theta: -0.36, phi: 0.74, radius: 11.2, tx: 0, tz: 0 };
    } else {
      orbitTargetRef.current = { ...cameraPoseRef.current };
    }
    focusPinRef.current = null;
  }, [cameraMode, replay]);

  useEffect(() => {
    if (playbookSim) return;
    document.body.classList.add("stratos-3d-active");
    return () => {
      document.body.classList.remove("stratos-3d-active");
    };
  }, [playbookSim]);

  const liveRef = useRef({
    playhead,
    cameraMode,
    activeKillFocus,
    replay,
    replayTrails,
    playbookSim,
    stamps,
    operatorData,
    camPreset,
    occlusionOn,
    mapName: mapInfo?.name ?? "ascent",
    walkMode: effectiveWalkMode,
    walkPathData,
  });

  useEffect(() => {
    liveRef.current = {
      playhead,
      cameraMode,
      activeKillFocus,
      replay,
      replayTrails,
      playbookSim,
      stamps,
      operatorData,
      camPreset,
      occlusionOn,
      mapName: mapInfo?.name ?? "ascent",
      walkMode: effectiveWalkMode,
      walkPathData,
    };
  }, [
    playhead,
    cameraMode,
    activeKillFocus,
    replay,
    replayTrails,
    playbookSim,
    stamps,
    operatorData,
    camPreset,
    occlusionOn,
    mapInfo?.name,
    effectiveWalkMode,
    walkPathData,
  ]);

  const sceneBundleRef = useRef<{
    scene: THREE.Scene;
    slabMat: THREE.MeshStandardMaterial;
    wallsGroup: THREE.Group;
    beaconsGroup: THREE.Group;
    siteControlGroup: THREE.Group;
    siteControlMeshes: Array<{
      label: string;
      u: number;
      v: number;
      zone: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
      ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    }>;
    heatGroup: THREE.Group;
    ghostGroup: THREE.Group;
    calloutGroup: THREE.Group;
    staticGroup: THREE.Group;
    ribbonsGroup: THREE.Group;
    replayGroup: THREE.Group;
    arcs: Array<{ curve: THREE.QuadraticBezierCurve3; orb: THREE.Mesh; speed: number; phase: number }>;
    ghostOrbs: Array<{ curve: THREE.CatmullRomCurve3; orb: THREE.Mesh; speed: number; phase: number }>;
    ribbonPulses: Array<{ curve: THREE.CatmullRomCurve3; orb: THREE.Mesh; speed: number; phase: number }>;
    pillars: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }>;
    smokes: Array<{ group: THREE.Group; phase: number }>;
    beaconMeshes: Array<{ sprite: THREE.Sprite; baseY: number; phase: number }>;
  } | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const w0 = Math.max(1, mount.clientWidth);
    const h0 = Math.max(1, mount.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#050912");
    scene.fog = new THREE.FogExp2("#050912", 0.019);

    const camera = new THREE.PerspectiveCamera(40, w0 / h0, 0.1, 120);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });
    renderer.debug.checkShaderErrors = false;
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.setSize(w0, h0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    renderer.domElement.className = "holo3d-canvas";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);
    onCanvasReadyRef.current?.(renderer.domElement);

    let contextLost = false;
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      contextLost = true;
      setGpuLost(true);
    };
    const onContextRestored = () => {
      contextLost = false;
      setGpuLost(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost, false);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored, false);


    scene.add(new THREE.HemisphereLight(0xbbe6ff, 0x0b1222, 0.78));
    const sun = new THREE.DirectionalLight(0xf0f7ff, 1.75);
    sun.position.set(7.5, 14, 6.5);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 34;
    const d = 7.2;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0008;
    scene.add(sun);

    const cyanRim = new THREE.DirectionalLight(0x00c8ff, 0.82);
    cyanRim.position.set(-9, 7, -8);
    scene.add(cyanRim);

    const redFill = new THREE.DirectionalLight(0xff4655, 0.56);
    redFill.position.set(8, 5, -9);
    scene.add(redFill);

    const grid = new THREE.GridHelper(32, 48, 0x123a58, 0x0b1929);
    grid.position.y = -0.34;
    scene.add(grid);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA_SIZE + 0.56, 0.32, ARENA_SIZE + 0.56),
      new THREE.MeshStandardMaterial({ color: 0x08101e, metalness: 0.72, roughness: 0.32 }),
    );
    plinth.position.y = -0.17;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const plinthRim = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(ARENA_SIZE + 0.6, 0.34, ARENA_SIZE + 0.6)),
      new THREE.LineBasicMaterial({ color: 0x00aeef, transparent: true, opacity: 0.68 }),
    );
    plinthRim.position.y = -0.17;
    scene.add(plinthRim);

    const roughMap = createProceduralRoughnessMap();
    const fallbackTex = createArchitecturalFloorTexture(null, "AEGIS-9");
    const slabMat = new THREE.MeshStandardMaterial({
      map: fallbackTex,
      roughnessMap: roughMap,
      roughness: 0.78,
      metalness: 0.14,
    });
    const slabMesh = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE), slabMat);
    slabMesh.rotation.x = -Math.PI / 2;
    slabMesh.position.y = 0.01;
    slabMesh.receiveShadow = true;
    scene.add(slabMesh);

    const stageRing = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_SIZE * 0.66, ARENA_SIZE * 0.675, 80),
      new THREE.MeshBasicMaterial({ color: 0x00aeef, side: THREE.DoubleSide, transparent: true, opacity: 0.25 }),
    );
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.y = -0.32;
    scene.add(stageRing);

    const wallsGroup = new THREE.Group();
    const beaconsGroup = new THREE.Group();
    const siteControlGroup = new THREE.Group();
    const heatGroup = new THREE.Group();
    const ghostGroup = new THREE.Group();
    const calloutGroup = new THREE.Group();
    const staticGroup = new THREE.Group();
    const ribbonsGroup = new THREE.Group();
    const replayGroup = new THREE.Group();
    const liveFxGroup = new THREE.Group();
    const throwArcsGroup = new THREE.Group();
    const occlusionGroup = new THREE.Group();
    scene.add(
      wallsGroup,
      beaconsGroup,
      siteControlGroup,
      heatGroup,
      ghostGroup,
      staticGroup,
      ribbonsGroup,
      replayGroup,
      liveFxGroup,
      throwArcsGroup,
      occlusionGroup,
      calloutGroup,
    );

    // Pre-allocate ALL live-FX geometries AND materials ONCE (zero shader churn!)
    const sharedSmokeShellGeo = new THREE.SphereGeometry(0.68, 24, 16);
    const sharedSmokeRimGeo = new THREE.SphereGeometry(0.715, 24, 16);
    const sharedFlashGeo = new THREE.OctahedronGeometry(0.22, 0);
    const sharedRingGeo = new THREE.RingGeometry(0.84, 1.0, 24);
    const sharedDeathBarGeo = new THREE.BoxGeometry(0.55, 0.04, 0.1);
    const sharedBarrierBeamGeo = new THREE.BoxGeometry(1.6, 0.035, 0.035);
    const sharedControlGeo = new THREE.CylinderGeometry(0.72, 0.72, 0.12, 32, 1, true);
    const sharedWaveGeo = new THREE.PlaneGeometry(2.6, 0.82);
    const sharedSparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.16);
    const sharedThrowOrbGeo = new THREE.SphereGeometry(0.095, 8, 8);
    const sharedOccHitGeo = new THREE.SphereGeometry(0.12, 12, 12);
    const sharedOccBeamGeo = new THREE.BoxGeometry(1, 0.042, 0.078);
    const sharedOccRibbonGeo = new THREE.PlaneGeometry(1, 0.36);
    sharedOccRibbonGeo.rotateX(-Math.PI / 2);
    const sharedOccShieldGeo = new THREE.RingGeometry(0.17, 0.29, 24);
    sharedOccShieldGeo.rotateX(-Math.PI / 2);
    const sharedSpikeCoreGeo = new THREE.OctahedronGeometry(0.24, 0);
    const sharedSpikeRingGeo = new THREE.RingGeometry(0.45, 0.58, 28);
    const sharedSpikeCountdownGeo = new THREE.RingGeometry(0.92, 1.02, 48);

    const clearThrowArcs = () => {
      while (throwArcsGroup.children.length > 0) {
        const object = throwArcsGroup.children[0];
        throwArcsGroup.remove(object);
        object.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.geometry && mesh.geometry !== sharedThrowOrbGeo) mesh.geometry.dispose();
        });
      }
    };

    const sharedSmokeCoreMat = new THREE.MeshBasicMaterial({
      color: 0x6d5bd0,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sharedSmokeRimMat = new THREE.MeshBasicMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.12,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const sharedFlashNovaMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.72 });
    const sharedFlashRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    const sharedReconRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const sharedControlMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sharedBarrierMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.82 });
    const sharedWaveMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sharedDeathMat = new THREE.MeshBasicMaterial({ color: 0xff4655, transparent: true, opacity: 0.78 });

    // Shared Throw Arc, Smoke Occlusion Raycaster & Spike Beacon Materials
    const sharedArcSmokeMat = new THREE.LineBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.82 });
    const sharedArcFlashMat = new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 });
    const sharedArcReconMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 });
    const sharedOrbSmokeMat = new THREE.MeshBasicMaterial({ color: 0xd8b4fe });
    const sharedOrbFlashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const sharedOrbReconMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
    const sharedOccRedMat = new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.92, depthWrite: false });
    const sharedOccGreenMat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.86, depthWrite: false });
    const sharedOccRibbonRedMat = new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
    const sharedOccRibbonGreenMat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const sharedOccShieldMat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
    const sharedOccHitMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const sharedSpikeCoreMat = new THREE.MeshBasicMaterial({ color: 0xff4655 });
    const sharedSpikeWireMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: true });
    const sharedSpikeRingMat = new THREE.MeshBasicMaterial({
      color: 0xff4655,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.74,
    });
    const sharedSpikeCountdownMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });

    const spikeBeacon = new THREE.Group();
    const spikeCore = new THREE.Mesh(sharedSpikeCoreGeo, sharedSpikeCoreMat);
    spikeCore.position.y = 0.42;
    const spikeWire = new THREE.Mesh(sharedSpikeCoreGeo, sharedSpikeWireMat);
    spikeWire.position.y = 0.42;
    spikeWire.scale.set(1.3, 1.3, 1.3);
    const spikePulseRing = new THREE.Mesh(sharedSpikeRingGeo, sharedSpikeRingMat);
    spikePulseRing.rotation.x = -Math.PI / 2;
    spikePulseRing.position.y = 0.055;
    const spikeCountdownRing = new THREE.Mesh(sharedSpikeCountdownGeo, sharedSpikeCountdownMat);
    spikeCountdownRing.rotation.x = -Math.PI / 2;
    spikeCountdownRing.position.y = 0.048;
    spikeCountdownRing.visible = false;
    spikeBeacon.add(spikeCore, spikeWire, spikePulseRing, spikeCountdownRing);
    spikeBeacon.visible = false;
    scene.add(spikeBeacon);

    sceneBundleRef.current = {
      scene,
      slabMat,
      wallsGroup,
      beaconsGroup,
      siteControlGroup,
      siteControlMeshes: [],
      heatGroup,
      ghostGroup,
      calloutGroup,
      staticGroup,
      ribbonsGroup,
      replayGroup,
      arcs: [],
      ghostOrbs: [],
      ribbonPulses: [],
      pillars: [],
      smokes: [],
      beaconMeshes: [],
    };

    const camState = { theta: -1.15, phi: 1.12, radius: 14.4, tx: 0, ty: 0, tz: 0 };
    const povCamPos = new THREE.Vector3(0, 4, 6);
    const povLookAt = new THREE.Vector3(0, 0.4, 0);
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    let dragging = false;
    let dragKind: "orbit" | "pan" = "orbit";
    let dragMoved = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let hoverTick = 0;
    let lastWalkUiAt = 0;

    const pickTelemetryAt = (clientX: number, clientY: number): Inspected3DTarget | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects([staticGroup, replayGroup], true);
      for (const h of hits) {
        const meta = findInspectMeta(h.object);
        if (meta) return meta;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (liveRef.current.replay && liveRef.current.cameraMode === "tactical") {
        dragging = true;
        dragMoved = false;
        downX = lastX = e.clientX;
        downY = lastY = e.clientY;
        return;
      }
      dragging = true;
      dragMoved = false;
      dragKind = e.button === 2 || e.shiftKey ? "pan" : "orbit";
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
      if (e.button === 2) e.preventDefault();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (dragging) {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5 && !dragMoved) {
          dragMoved = true;
          if (!liveRef.current.replay && liveRef.current.walkMode.active) {
            orbitTargetRef.current = { ...walkCameraPoseRef.current };
            setWalkMode((current) => ({ ...current, active: false, paused: false }));
          }
          if (liveRef.current.replay && liveRef.current.cameraMode === "director") {
            orbitTargetRef.current = { ...cameraPoseRef.current };
            onCameraModeChangeRef.current("orbit");
          }
        }
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (liveRef.current.replay && liveRef.current.cameraMode === "tactical") return;
        if (dragKind === "pan") {
          const scale = orbitTargetRef.current.radius * 0.0016;
          orbitTargetRef.current.tx -= dx * Math.cos(orbitTargetRef.current.theta) * scale;
          orbitTargetRef.current.tz += dx * Math.sin(orbitTargetRef.current.theta) * scale;
          orbitTargetRef.current.tx += dy * Math.sin(orbitTargetRef.current.theta) * scale;
          orbitTargetRef.current.tz += dy * Math.cos(orbitTargetRef.current.theta) * scale;
        } else {
          orbitTargetRef.current.theta -= dx * 0.0068;
          orbitTargetRef.current.phi = Math.max(0.14, Math.min(1.38, orbitTargetRef.current.phi - dy * 0.0058));
        }
        return;
      }
      hoverTick += 1;
      if (hoverTick % 4 === 0) {
        const hit = pickTelemetryAt(e.clientX, e.clientY);
        renderer.domElement.style.cursor = hit ? "pointer" : "grab";
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (dragging && !dragMoved && Math.hypot(e.clientX - downX, e.clientY - downY) < 6 && e.button !== 2) {
        const hit = pickTelemetryAt(e.clientX, e.clientY);
        if (hit) {
          setInspected(hit);
          if (hit.agentKey) {
            povAgentKeyRef.current = hit.agentKey;
            setPovLabel(hit.title.split(" ")[0]);
          }
          if (!liveRef.current.replay) {
            const pos = uvToWorld(hit.u, hit.v);
            focusPinRef.current = { x: pos.x, z: pos.z };
            orbitTargetRef.current.radius = Math.min(orbitTargetRef.current.radius, 7.6);
          }
        } else {
          setInspected(null);
          focusPinRef.current = null;
        }
      }
      dragging = false;
      dragMoved = false;
    };
    const onWheel = (e: WheelEvent) => {
      if (liveRef.current.replay && liveRef.current.cameraMode === "tactical") return;
      e.preventDefault();
      orbitTargetRef.current.radius = Math.max(4.4, Math.min(19.0, orbitTargetRef.current.radius + e.deltaY * 0.008));
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("contextmenu", onContextMenu);

    const onResize = () => {
      if (contextLost) return;
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    const agentMeshes = new Map<string, ReturnType<typeof createOperatorFigure>>();
    let activeReplayLaser: THREE.Group | null = null;
    let activeReplayKillKey = "";
    let activeReplayCallout: THREE.Sprite | null = null;
    let activeReplayCalloutKey = "";
    let lastFxBucket = -999;
    let seenSwoop = camSwoopRef.current;
    let lastShownPov = "";
    let raf = 0;
    let lastAnimationTimestamp = 0;
    const clock = new THREE.Clock();

    const spawnThrowArc = (
      kind: "smoke" | "flash" | "recon",
      fromX: number,
      fromZ: number,
      toX: number,
      toZ: number,
      orbProg: number,
    ) => {
      const dist = Math.hypot(toX - fromX, toZ - fromZ);
      const peakY = Math.max(1.25, Math.min(2.6, 0.9 + dist * 0.32));
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(fromX, 0.58, fromZ),
        new THREE.Vector3((fromX + toX) / 2, peakY, (fromZ + toZ) / 2),
        new THREE.Vector3(toX, 0.14, toZ),
      );
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(16));
      const lineMat =
        kind === "flash" ? sharedArcFlashMat : kind === "recon" ? sharedArcReconMat : sharedArcSmokeMat;
      const orbMat =
        kind === "flash" ? sharedOrbFlashMat : kind === "recon" ? sharedOrbReconMat : sharedOrbSmokeMat;

      const arcLine = new THREE.Line(lineGeo, lineMat);
      const orb = new THREE.Mesh(sharedThrowOrbGeo, orbMat);
      orb.position.copy(curve.getPoint(Math.max(0, Math.min(1, orbProg))));
      throwArcsGroup.add(arcLine, orb);
    };

    const spawn3DAbilityFx = (kind: AbilityVisual, u: number, v: number, prog: number, spin: number) => {
      const pos = uvToWorld(u, v);
      if (kind === "smoke") {
        const grp = new THREE.Group();
        grp.position.set(pos.x, 0.02, pos.z);
        grp.rotation.y = spin;
        const grow = Math.min(1, prog * 6 + 0.32);
        const fade = prog > 0.82 ? Math.max(0, (1 - prog) / 0.18) : 1;
        const shell = new THREE.Mesh(sharedSmokeShellGeo, sharedSmokeCoreMat);
        const rim = new THREE.Mesh(sharedSmokeRimGeo, sharedSmokeRimMat);
        grp.scale.setScalar(grow * fade);
        grp.add(shell, rim);
        liveFxGroup.add(grp);
      } else if (kind === "recon") {
        const pulse = Math.max(0, Math.min(1, prog));
        const r = 0.22 + pulse * 2.45;
        const ring = new THREE.Mesh(sharedRingGeo, sharedReconRingMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(pos.x, 0.045, pos.z);
        ring.scale.set(r, r, 1);
        liveFxGroup.add(ring);
      } else if (kind === "control") {
        const grp = new THREE.Group();
        grp.position.set(pos.x, 0.08, pos.z);
        const ring = new THREE.Mesh(sharedControlGeo, sharedControlMat);
        ring.scale.setScalar(0.82 + Math.min(1, prog) * 0.18);
        const floorRing = new THREE.Mesh(sharedRingGeo, sharedControlMat);
        floorRing.rotation.x = -Math.PI / 2;
        floorRing.position.y = -0.02;
        floorRing.scale.setScalar(0.62 + Math.min(1, prog) * 0.18);
        grp.add(ring, floorRing);
        liveFxGroup.add(grp);
      } else if (kind === "barrier") {
        const grp = new THREE.Group();
        grp.position.set(pos.x, 0.48, pos.z);
        const beamA = new THREE.Mesh(sharedBarrierBeamGeo, sharedBarrierMat);
        const beamB = new THREE.Mesh(sharedBarrierBeamGeo, sharedBarrierMat);
        beamA.rotation.y = Math.PI / 4;
        beamB.rotation.y = -Math.PI / 4;
        grp.scale.setScalar(0.72 + Math.min(1, prog) * 0.28);
        grp.add(beamA, beamB);
        liveFxGroup.add(grp);
      } else if (kind === "wave") {
        const travel = (Math.max(0, Math.min(1, prog)) - 0.5) * 2.2;
        const wave = new THREE.Mesh(sharedWaveGeo, sharedWaveMat);
        wave.position.set(pos.x + Math.cos(spin) * travel, 0.53, pos.z - Math.sin(spin) * travel);
        wave.rotation.y = spin - Math.PI / 2;
        wave.scale.set(0.5 + Math.min(1, prog) * 0.55, 0.72 + Math.min(1, prog) * 0.28, 1);
        liveFxGroup.add(wave);
      } else if (kind === "flash") {
        const grp = new THREE.Group();
        grp.position.set(pos.x, 0.55, pos.z);
        const fade = Math.max(0, 1 - Math.max(0, prog) * 0.72);
        const nova = new THREE.Mesh(sharedFlashGeo, sharedFlashNovaMat);
        nova.scale.setScalar(0.55 + prog * 0.72);
        grp.add(nova);
        for (let ray = 0; ray < 8; ray += 1) {
          const angle = (ray / 8) * Math.PI * 2;
          const spark = new THREE.Mesh(sharedSparkGeo, sharedFlashRingMat);
          spark.position.set(Math.cos(angle) * (0.18 + prog * 0.42), 0, Math.sin(angle) * (0.18 + prog * 0.42));
          spark.rotation.y = -angle;
          spark.scale.set(1, 1, fade);
          grp.add(spark);
        }
        grp.scale.setScalar(0.75 + prog * 1.1);
        liveFxGroup.add(grp);
      }
    };

    const disposeKillEffect = (group: THREE.Group) => {
      for (const child of [...group.children]) {
        group.remove(child);
        child.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.geometry) return;
          if (mesh.geometry !== sharedFlashGeo && mesh.geometry !== sharedSparkGeo) mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => material?.dispose());
        });
      }
    };

    const clearReplayKillEffects = () => {
      const replayGroup = sceneBundleRef.current?.replayGroup;
      if (activeReplayLaser) {
        replayGroup?.remove(activeReplayLaser);
        disposeKillEffect(activeReplayLaser);
        activeReplayLaser = null;
      }
      if (activeReplayCallout) {
        replayGroup?.remove(activeReplayCallout);
        activeReplayCallout.material.map?.dispose();
        activeReplayCallout.material.dispose();
        activeReplayCallout = null;
      }
      activeReplayKillKey = "";
      activeReplayCalloutKey = "";
    };

    let lastOccKey = "";
    const setOcclusionStatsIfChanged = (severed: number, total: number) => {
      const key = `${severed}/${total}`;
      if (key === lastOccKey) return;
      lastOccKey = key;
      setOcclusionStats({ severed, total });
    };

    const addSightBeam = (x1: number, z1: number, x2: number, z2: number, cleared: boolean) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.04) return;
      const angle = Math.atan2(-dz, dx);
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;

      const beam = new THREE.Mesh(sharedOccBeamGeo, cleared ? sharedOccGreenMat : sharedOccRedMat);
      beam.position.set(mx, 0.24, mz);
      beam.rotation.y = angle;
      beam.scale.set(len, 1, 1);

      const ribbon = new THREE.Mesh(sharedOccRibbonGeo, cleared ? sharedOccRibbonGreenMat : sharedOccRibbonRedMat);
      ribbon.position.set(mx, 0.048, mz);
      ribbon.rotation.y = angle;
      ribbon.scale.set(len, 1, 1);

      occlusionGroup.add(beam, ribbon);
    };

    const renderSmokeOcclusionRays = (
      activeSmokes: Array<{ x: number; z: number; r: number }>,
      sightRays: Array<{ ax: number; az: number; bx: number; bz: number }>,
    ) => {
      occlusionGroup.clear();
      if (sightRays.length === 0) {
        setOcclusionStatsIfChanged(0, 0);
        return;
      }

      let severedCount = 0;
      for (const ray of sightRays) {
        const hitT = activeSmokes.length > 0 ? segmentSmokeIntersectT(ray.ax, ray.az, ray.bx, ray.bz, activeSmokes) : null;
        if (hitT !== null) {
          severedCount += 1;
          const hx = ray.ax + (ray.bx - ray.ax) * hitT;
          const hz = ray.az + (ray.bz - ray.az) * hitT;
          addSightBeam(ray.ax, ray.az, hx, hz, false);
          addSightBeam(hx, hz, ray.bx, ray.bz, true);

          const hitOrb = new THREE.Mesh(sharedOccHitGeo, sharedOccHitMat);
          hitOrb.position.set(hx, 0.28, hz);
          const shieldRing = new THREE.Mesh(sharedOccShieldGeo, sharedOccShieldMat);
          shieldRing.position.set(hx, 0.062, hz);
          occlusionGroup.add(hitOrb, shieldRing);
        } else {
          addSightBeam(ray.ax, ray.az, ray.bx, ray.bz, false);
        }
      }
      setOcclusionStatsIfChanged(severedCount, sightRays.length);
    };

    let lastSiteNoticeKey = "";
    let directorExecuteFocus: { x: number; z: number } | null = null;
    const setSiteNoticeIfChanged = (notice: { label: string; seconds: number | null; estimated: boolean } | null) => {
      const key = notice ? `${notice.label}|${notice.seconds ?? ""}|${notice.estimated}` : "";
      if (key === lastSiteNoticeKey) return;
      lastSiteNoticeKey = key;
      setSiteNotice(notice);
    };

    const updateSiteControlMeshes = (
      attackers: Array<{ x: number; z: number }>,
      defenders: Array<{ x: number; z: number }>,
    ) => {
      const rows = (sceneBundleRef.current?.siteControlMeshes ?? []).map((site) => {
        const center = uvToWorld(site.u, site.v);
        const attackCount = attackers.filter((point) => Math.hypot(point.x - center.x, point.z - center.z) <= 1.18).length;
        const defenseCount = defenders.filter((point) => Math.hypot(point.x - center.x, point.z - center.z) <= 1.18).length;
        const total = attackCount + defenseCount;
        const attackLeads = attackCount >= defenseCount;
        const tint = attackLeads ? 0x00d8ff : 0xff4655;
        site.zone.material.color.setHex(tint);
        site.zone.material.opacity = total === 0 ? 0 : Math.min(0.2, 0.045 + total * 0.035);
        site.ring.material.color.setHex(tint);
        site.ring.material.opacity = total === 0 ? 0.13 : Math.min(0.62, 0.22 + Math.abs(attackCount - defenseCount) * 0.12);
        return { ...site, x: center.x, z: center.z, attackCount, defenseCount };
      });
      return rows;
    };

    const nearestSiteLabel = (u: number, v: number) => {
      const nearest = (sceneBundleRef.current?.siteControlMeshes ?? []).reduce<{
        label: string;
        distance: number;
      } | null>((best, site) => {
        const distance = Math.hypot(site.u - u, site.v - v);
        return !best || distance < best.distance ? { label: site.label, distance } : best;
      }, null);
      return nearest?.label ?? "SITE";
    };

    const animate = (timestamp = performance.now()) => {
      raf = window.requestAnimationFrame(animate);
      if (contextLost || renderer.getContext().isContextLost()) return;

      const frameDelta = lastAnimationTimestamp > 0 ? Math.min(0.05, (timestamp - lastAnimationTimestamp) / 1000) : 0;
      lastAnimationTimestamp = timestamp;
      const cameraDamping = 1 - Math.exp(-7.5 * frameDelta);
      const elapsed = clock.getElapsedTime();
      const bundle = sceneBundleRef.current;
      const live = liveRef.current;

      if (camSwoopRef.current !== seenSwoop) {
        seenSwoop = camSwoopRef.current;
        camState.theta = orbitTargetRef.current.theta - 0.72;
        camState.phi = 1.14;
        camState.radius = 14.2;
      }

      stageRing.rotation.z = elapsed * 0.14;
      if (spikeBeacon.visible) {
        spikeCore.rotation.y = elapsed * 1.8;
        spikeWire.rotation.y = -elapsed * 1.2;
        spikePulseRing.scale.setScalar(1 + Math.sin(elapsed * 4.2) * 0.12);
      }

      if (bundle) {
        for (const arc of bundle.arcs) {
          const t = (elapsed * arc.speed + arc.phase) % 1;
          arc.orb.position.copy(arc.curve.getPoint(t));
        }
        for (const go of bundle.ghostOrbs) {
          const t = (elapsed * go.speed + go.phase) % 1;
          go.orb.position.copy(go.curve.getPoint(t));
        }
        for (const rp of bundle.ribbonPulses) {
          const t = (elapsed * rp.speed + rp.phase) % 1;
          rp.orb.position.copy(rp.curve.getPoint(t));
        }
        for (const pil of bundle.pillars) {
          const s = 0.88 + Math.sin(elapsed * 2.8 + pil.phase) * 0.14;
          pil.mesh.scale.set(1, s, 1);
          pil.mesh.position.y = pil.baseY * s;
        }
        for (const sm of bundle.smokes) {
          sm.group.rotation.y = elapsed * 0.65 + sm.phase;
        }
        for (const bm of bundle.beaconMeshes) {
          bm.sprite.position.y = bm.baseY + Math.sin(elapsed * 2.1 + bm.phase) * 0.09;
        }
      }

      if (spikeBeacon.visible) {
        spikeCore.rotation.y = elapsed * 2.8;
        spikeWire.rotation.y = -elapsed * 1.9;
        const p = (elapsed * 1.15) % 1;
        const sc = 0.55 + p * 2.15;
        spikePulseRing.scale.set(sc, sc, 1);
      }

      const activeSmokeCircles: Array<{ x: number; z: number; r: number }> = [];
      for (const st of live.stamps) {
        if (st.kind === "smoke") {
          const w = uvToWorld(st.u, st.v);
          activeSmokeCircles.push({ x: w.x, z: w.z, r: 0.74 });
        }
      }

      // MODE A: PLAYBOOK 3D EXECUTE MODE
      if (bundle && live.playbookSim) {
        clearReplayKillEffects();
        const pb = live.playbookSim;
        const t = pb.time;
        const seen = new Set<string>();
        const atkPositions: Array<{ x: number; z: number }> = [];
        const defPositions: Array<{ x: number; z: number }> = [];

        for (const tok of pb.tokens) {
          const key = `pb-${tok.id}`;
          seen.add(key);
          const pos2d = evalPlaybookTokenPos(tok, t);
          let node = agentMeshes.get(key);
          if (!node) {
            node = createOperatorFigure(tok.label || tok.agent, tok.team === "attack", {
              badge: tok.team === "attack" ? "ATTACK EXECUTE" : "DEFENSE HOLD",
              title: `${tok.agent.toUpperCase()} // ${tok.label.toUpperCase()}`,
              subtitle: `${tok.waypoints.length} A* CORRIDOR WAYPOINTS`,
              detail: "Click AGENT POV to ride eye-level behind this operator inside 3D walls.",
              accent: tok.team === "attack" ? "#00D8FF" : "#FF4655",
              u: pos2d.u,
              v: pos2d.v,
              agentKey: key,
            });
            bundle.replayGroup.add(node.group);
            agentMeshes.set(key, node);
          }
          node.group.visible = true;
          const world = uvToWorld(pos2d.u, pos2d.v);
          node.group.position.x += (world.x - node.group.position.x) * 0.3;
          node.group.position.z += (world.z - node.group.position.z) * 0.3;
          node.fovCone.rotation.y = pos2d.angle;
          node.ring.rotation.z = elapsed * 2.1;
          if (tok.team === "attack") atkPositions.push({ x: node.group.position.x, z: node.group.position.z });
          else defPositions.push({ x: node.group.position.x, z: node.group.position.z });
        }

        for (const [k, node] of agentMeshes.entries()) {
          if (!seen.has(k)) node.group.visible = false;
        }

        const siteRows = updateSiteControlMeshes(atkPositions, defPositions);
        const controlSite = siteRows
          .filter((site) => site.attackCount > site.defenseCount && site.attackCount > 0)
          .sort((a, b) => b.attackCount - a.attackCount)[0];
        if (t >= 4.5 && controlSite) {
          spikeBeacon.position.set(controlSite.x, 0.02, controlSite.z);
          spikeBeacon.visible = true;
          spikeCountdownRing.visible = false;
          setSiteNoticeIfChanged({ label: `${controlSite.label} CONTROL · EST.`, seconds: null, estimated: true });
        } else {
          spikeBeacon.visible = false;
          spikeCountdownRing.visible = false;
          setSiteNoticeIfChanged(null);
        }

        const fxBucket = Math.floor(elapsed * 12);
        if (fxBucket !== lastFxBucket) {
          lastFxBucket = fxBucket;
          liveFxGroup.clear();
          clearThrowArcs();

          for (const tr of pb.triggers) {
            const toW = uvToWorld(tr.u, tr.v);
            let fromX = toW.x;
            let fromZ = toW.z + 1.8;
            if (atkPositions.length > 0) {
              let bestDist = Infinity;
              for (const ap of atkPositions) {
                const dd = Math.hypot(ap.x - toW.x, ap.z - toW.z);
                if (dd < bestDist) {
                  bestDist = dd;
                  fromX = ap.x;
                  fromZ = ap.z;
                }
              }
            }

            const throwKind: "smoke" | "flash" | "recon" =
              tr.kind === "flash" ? "flash" : tr.kind === "recon" ? "recon" : "smoke";

            if (t === 0 || (t >= tr.time - 1.3 && t <= tr.time + 2.2)) {
              const orbProg = t === 0 ? (elapsed * 0.65) % 1 : Math.max(0, Math.min(1, (t - (tr.time - 1.3)) / 1.3));
              spawnThrowArc(throwKind, fromX, fromZ, toW.x, toW.z, orbProg);
            }

            if (tr.kind === "smoke" && (t === 0 || (t >= tr.time && t <= tr.time + 14))) {
              const prog = t === 0 ? 1 : Math.min(1, (t - tr.time) / 14);
              spawn3DAbilityFx("smoke", tr.u, tr.v, prog, elapsed * 0.8);
              activeSmokeCircles.push({ x: toW.x, z: toW.z, r: 0.78 });
            } else if (tr.kind === "flash" && t >= tr.time && t <= tr.time + 1.5) {
              spawn3DAbilityFx("flash", tr.u, tr.v, (t - tr.time) / 1.5, elapsed);
            } else if (tr.kind === "recon" && (t === 0 || (t >= tr.time && t <= tr.time + 4.0))) {
              const prog = t === 0 ? (elapsed * 0.55) % 1 : ((t - tr.time) % 1.2) / 1.2;
              spawn3DAbilityFx("recon", tr.u, tr.v, prog, elapsed);
            }
          }

          if (live.occlusionOn && defPositions.length > 0 && atkPositions.length > 0) {
            const occRays: Array<{ ax: number; az: number; bx: number; bz: number }> = [];
            for (const dp of defPositions.slice(0, 4)) {
              for (const ap of atkPositions.slice(0, 2)) {
                occRays.push({ ax: dp.x, az: dp.z, bx: ap.x, bz: ap.z });
              }
            }
            renderSmokeOcclusionRays(activeSmokeCircles, occRays);
          } else {
            occlusionGroup.clear();
            setOcclusionStatsIfChanged(0, 0);
          }
        }
      } else if (bundle && live.replay && live.replayTrails.length > 0) {
        // MODE B: LIVE SQLITE ROUND REPLAY
        const curT = live.playhead;
        const seen = new Set<string>();
        const deadSpots = live.replay.timeline.flatMap((event) =>
          event.type === "kill" && typeof event.clock_seconds === "number" && event.clock_seconds <= curT &&
            event.sightline.victim_u !== null && event.sightline.victim_v !== null
            ? [{ u: event.sightline.victim_u, v: event.sightline.victim_v }]
            : [],
        );
        const atkPositions: Array<{ x: number; z: number }> = [];
        const defPositions: Array<{ x: number; z: number }> = [];

        for (const trail of live.replayTrails) {
          const pts = trail.waypoints;
          if (pts.length === 0) continue;
          const key = `rep-${trail.player.toLowerCase()}`;
          seen.add(key);

          let curU = pts[0].u;
          let curV = pts[0].v;
          for (let i = 0; i < pts.length; i += 1) {
            if (pts[i].t <= curT) {
              curU = pts[i].u;
              curV = pts[i].v;
            } else {
              const prev = pts[Math.max(0, i - 1)];
              const span = Math.max(0.05, pts[i].t - prev.t);
              const frac = Math.max(0, Math.min(1, (curT - prev.t) / span));
              curU = prev.u + (pts[i].u - prev.u) * frac;
              curV = prev.v + (pts[i].v - prev.v) * frac;
              break;
            }
          }

          let node = agentMeshes.get(key);
          if (!node) {
            node = createOperatorFigure(trail.player, trail.isAttack, {
              badge: trail.isAttack ? "ATTACK OPERATOR" : "DEFENSE OPERATOR",
              title: `${trail.player.toUpperCase()} (${(trail.agent || "AGENT").toUpperCase()})`,
              subtitle: `${trail.team.toUpperCase()} // LIVE ROUND TELEMETRY`,
              detail: "Click AGENT POV above to lock eye-level Chase-Cam onto this pro.",
              accent: trail.isAttack ? "#00D8FF" : "#FF4655",
              u: curU,
              v: curV,
              agentKey: key,
            });
            bundle.replayGroup.add(node.group);
            agentMeshes.set(key, node);
          }

          const recordedDeath = live.replay.timeline.find(
            (event) => event.type === "kill" && event.victim.toLowerCase() === trail.player.toLowerCase(),
          );
          const deathTime = trail.deathTime ??
            (recordedDeath?.type === "kill" && typeof recordedDeath.clock_seconds === "number" ? recordedDeath.clock_seconds : null);
          const deathOpacity = deathTime === null ? 1 : Math.max(0, Math.min(1, 1 - (curT - deathTime) / 0.42));
          node.group.visible = deathOpacity > 0.01 && curT >= Math.max(0, pts[0].t - 5);
          setAgentOpacity(node.group, deathOpacity);
          if (!node.group.visible) continue;

          const pos = uvToWorld(curU, curV);
          const dx = pos.x - node.lastX;
          const dz = pos.z - node.lastZ;
          if (Math.hypot(dx, dz) > 0.008) {
            node.fovCone.rotation.y = Math.atan2(-dz, dx);
          }
          node.group.position.x += (pos.x - node.group.position.x) * 0.25;
          node.group.position.z += (pos.z - node.group.position.z) * 0.25;
          node.lastX = node.group.position.x;
          node.lastZ = node.group.position.z;
          node.ring.rotation.z = elapsed * 2.0;
          node.trailLine.visible = true;
          if (trail.isAttack) atkPositions.push({ x: node.group.position.x, z: node.group.position.z });
          else defPositions.push({ x: node.group.position.x, z: node.group.position.z });
        }

        for (const [k, node] of agentMeshes.entries()) {
          if (!seen.has(k)) node.group.visible = false;
        }

        const siteRows = updateSiteControlMeshes(atkPositions, defPositions);
        const executeSite = curT >= 18
          ? siteRows
              .filter((site) => site.attackCount >= 2 && site.attackCount > site.defenseCount)
              .sort((a, b) => b.attackCount - a.attackCount)[0]
          : undefined;
        directorExecuteFocus = executeSite ? { x: executeSite.x, z: executeSite.z } : null;
        const plantEvent = live.replay.timeline
          .filter((event): event is SpikePlantReplayEvent =>
            event.type === "spike_plant" &&
            typeof event.clock_seconds === "number" &&
            typeof event.position.u === "number" &&
            typeof event.position.v === "number" &&
            event.clock_seconds <= curT && curT - event.clock_seconds <= 45,
          )
          .sort((a, b) => b.clock_seconds - a.clock_seconds)[0];

        if (plantEvent) {
          const remaining = Math.max(0, 45 - (curT - plantEvent.clock_seconds));
          const plantedAt = uvToWorld(plantEvent.position.u as number, plantEvent.position.v as number);
          spikeBeacon.position.set(plantedAt.x, 0.02, plantedAt.z);
          spikeBeacon.visible = true;
          spikeCountdownRing.visible = true;
          spikeCountdownRing.scale.setScalar(Math.max(0.015, remaining / 45));
          spikeCountdownRing.rotation.z = elapsed * -0.28;
          spikeCountdownRing.material.color.setHex(remaining <= 10 ? 0xff4655 : 0xfbbf24);
          setSiteNoticeIfChanged({
            label: `${nearestSiteLabel(plantEvent.position.u as number, plantEvent.position.v as number)} SPIKE PLANTED`,
            seconds: Math.ceil(remaining),
            estimated: false,
          });
        } else {
          spikeCountdownRing.visible = false;
          const pressureSite = curT >= 18
            ? siteRows
                .filter((site) => site.attackCount > site.defenseCount && site.attackCount > 0)
                .sort((a, b) => b.attackCount - a.attackCount)[0]
            : undefined;
          if (pressureSite) {
            spikeBeacon.position.set(pressureSite.x, 0.02, pressureSite.z);
            spikeBeacon.visible = true;
            setSiteNoticeIfChanged({ label: `${pressureSite.label} ATTACK PRESSURE`, seconds: null, estimated: true });
          } else {
            spikeBeacon.visible = false;
            setSiteNoticeIfChanged(null);
          }
        }

        const fxBucket = Math.floor(elapsed * 12);
        if (fxBucket !== lastFxBucket) {
          lastFxBucket = fxBucket;
          liveFxGroup.clear();
          clearThrowArcs();

          for (const trail of live.replayTrails) {
            const node = agentMeshes.get(`rep-${trail.player.toLowerCase()}`);
            if (!node || !node.group.visible) continue;
            const fromTime = Math.max(trail.waypoints[0]?.t ?? curT, curT - 3.8);
            const toTime = Math.min(curT, trail.waypoints[trail.waypoints.length - 1]?.t ?? curT);
            if (toTime <= fromTime) {
              node.trailLine.visible = false;
              continue;
            }
            const position = node.trailLine.geometry.getAttribute("position") as THREE.BufferAttribute;
            const color = node.trailLine.geometry.getAttribute("color") as THREE.BufferAttribute;
            const attackColor = [0, 0.85, 1];
            const defenseColor = [1, 0.27, 0.33];
            const teamColor = trail.isAttack ? attackColor : defenseColor;
            let pointCount = 0;
            for (let pointIndex = 0; pointIndex < 10; pointIndex += 1) {
              const sampleTime = fromTime + ((toTime - fromTime) * pointIndex) / 9;
              const sample = replayPositionAt(trail.waypoints, sampleTime);
              if (!sample) continue;
              const sampleWorld = uvToWorld(sample.u, sample.v);
              position.setXYZ(pointCount, sampleWorld.x - node.group.position.x, 0.065, sampleWorld.z - node.group.position.z);
              const fade = Math.pow(pointIndex / 9, 1.65);
              color.setXYZ(pointCount, teamColor[0] * fade, teamColor[1] * fade, teamColor[2] * fade);
              pointCount += 1;
            }
            position.needsUpdate = true;
            color.needsUpdate = true;
            node.trailLine.geometry.setDrawRange(0, pointCount);
            node.trailLine.visible = pointCount > 1;
          }

          for (const ds of deadSpots) {
            const p = uvToWorld(ds.u, ds.v);
            const xg = new THREE.Group();
            xg.position.set(p.x, 0.06, p.z);
            const b1 = new THREE.Mesh(sharedDeathBarGeo, sharedDeathMat);
            b1.rotation.y = Math.PI / 4;
            const b2 = new THREE.Mesh(sharedDeathBarGeo, sharedDeathMat);
            b2.rotation.y = -Math.PI / 4;
            xg.add(b1, b2);
            liveFxGroup.add(xg);
          }

          for (const ev of live.replay.timeline) {
            if (ev.type !== "ability_cast" || ev.position.u == null || ev.position.v == null) continue;
            if (typeof ev.clock_seconds !== "number") continue;
            const evT = ev.clock_seconds;
            const age = curT - evT;
            const kind = classifyAbilityVisual(ev.ability_name);
            const duration = kind === "smoke" ? 12 : kind === "recon" ? 3.2 : kind === "flash" ? 0.6 : kind === "wave" ? 0.65 : kind === "other" ? 0 : 8;
            if (age < 0 || age > duration || kind === "other") continue;
            const toW = uvToWorld(ev.position.u, ev.position.v);
            const casterNode = agentMeshes.get(`rep-${ev.player.toLowerCase()}`);
            const aimAngle = ev.aim_vector.x != null && ev.aim_vector.y != null
              ? Math.atan2(-ev.aim_vector.y, ev.aim_vector.x)
              : casterNode?.fovCone.rotation.y ?? 0;

            if (age <= 1.3 && casterNode?.group.visible) {
              const fromX = casterNode.group.position.x;
              const fromZ = casterNode.group.position.z;
              if (Math.hypot(toW.x - fromX, toW.z - fromZ) > 0.35) {
                const projectileKind: "smoke" | "flash" | "recon" = kind === "recon" ? "recon" : kind === "flash" || kind === "wave" ? "flash" : "smoke";
                spawnThrowArc(projectileKind, fromX, fromZ, toW.x, toW.z, Math.min(1, age / 1.2));
              }
            }

            if (kind === "smoke") {
              spawn3DAbilityFx(kind, ev.position.u, ev.position.v, age / duration, elapsed * 0.75);
              activeSmokeCircles.push({ x: toW.x, z: toW.z, r: 0.78 });
            } else if (kind === "recon") {
              spawn3DAbilityFx(kind, ev.position.u, ev.position.v, (age % 1.2) / 1.2, elapsed);
            } else {
              spawn3DAbilityFx(kind, ev.position.u, ev.position.v, age / duration, aimAngle);
            }
          }

          if (live.occlusionOn && defPositions.length > 0 && atkPositions.length > 0) {
            const occRays: Array<{ ax: number; az: number; bx: number; bz: number }> = [];
            for (const dp of defPositions.slice(0, 3)) {
              for (const ap of atkPositions.slice(0, 2)) {
                occRays.push({ ax: dp.x, az: dp.z, bx: ap.x, bz: ap.z });
              }
            }
            renderSmokeOcclusionRays(activeSmokeCircles, occRays);
          } else {
            occlusionGroup.clear();
            setOcclusionStatsIfChanged(0, 0);
          }
        }

        const activeKill = [...live.replay.timeline]
          .reverse()
          .find((e) => {
            if (e.type !== "kill" || typeof e.clock_seconds !== "number") return false;
            return curT >= e.clock_seconds && curT - e.clock_seconds <= 2.2;
          });

        const activeKillKey = activeKill?.type === "kill"
          ? `${live.replay.series_id}-${live.replay.round_number}-${activeKill.kill_index ?? activeKill.clock_seconds}-${activeKill.killer}-${activeKill.victim}`
          : "";
        if (activeReplayCallout && activeReplayCalloutKey !== activeKillKey) {
          bundle.replayGroup.remove(activeReplayCallout);
          activeReplayCallout.material.map?.dispose();
          activeReplayCallout.material.dispose();
          activeReplayCallout = null;
          activeReplayCalloutKey = "";
        }
        if (activeKill?.type === "kill" && activeKillKey && activeKillKey !== activeReplayCalloutKey) {
          const sightline = activeKill.sightline;
          if (sightline.killer_u != null && sightline.killer_v != null && sightline.victim_u != null && sightline.victim_v != null) {
            const killer = uvToWorld(sightline.killer_u, sightline.killer_v);
            const victim = uvToWorld(sightline.victim_u, sightline.victim_v);
            const weapon = (activeKill.weapon_name || "WEAPON UNRECORDED").toUpperCase();
            const calloutText = `${activeKill.killer.toUpperCase()} → ${activeKill.victim.toUpperCase()} · ${weapon}${activeKill.callout ? ` · ${activeKill.callout.toUpperCase()}` : ""}`;
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
              map: createHeatCalloutTexture(calloutText, activeKill.is_sniper ? "#FF4655" : "#00D8FF"),
              transparent: true,
              depthTest: false,
            }));
            sprite.scale.set(2.45, 0.42, 1);
            sprite.position.set((killer.x + victim.x) / 2, 1.38, (killer.z + victim.z) / 2);
            bundle.replayGroup.add(sprite);
            activeReplayCallout = sprite;
            activeReplayCalloutKey = activeKillKey;
          }
        }
        if (activeReplayCallout && activeKill?.type === "kill" && typeof activeKill.clock_seconds === "number") {
          const age = curT - activeKill.clock_seconds;
          activeReplayCallout.position.y = 1.38 + Math.min(0.2, age * 0.08);
          activeReplayCallout.material.opacity = age > 1.8 ? Math.max(0, (2.2 - age) / 0.4) : 1;
        }

        const sightline = activeKill?.type === "kill" ? activeKill.sightline : null;
        const effectAge = activeKill?.type === "kill" && typeof activeKill.clock_seconds === "number"
          ? curT - activeKill.clock_seconds
          : Infinity;
        const effectKey = live.cameraMode === "director" && activeKill?.type === "kill" && effectAge <= 0.65 && sightline?.killer_u != null && sightline.killer_v != null && sightline.victim_u != null && sightline.victim_v != null
          ? activeKillKey
          : "";
        if (activeReplayKillKey !== effectKey) {
          if (activeReplayLaser) {
            bundle.replayGroup.remove(activeReplayLaser);
            disposeKillEffect(activeReplayLaser);
            activeReplayLaser = null;
          }
          activeReplayKillKey = effectKey;
          if (effectKey && activeKill?.type === "kill" && sightline) {
            const killer = uvToWorld(sightline.killer_u!, sightline.killer_v!);
            const victim = uvToWorld(sightline.victim_u!, sightline.victim_v!);
            const sniper = Boolean(activeKill.is_sniper || /operator|marshal|outlaw/i.test(activeKill.weapon_name || ""));
            const tint = sniper ? 0xff4655 : 0x38bdf8;
            const curve = new THREE.QuadraticBezierCurve3(
              new THREE.Vector3(killer.x, 0.56, killer.z),
              new THREE.Vector3((killer.x + victim.x) / 2, sniper ? 1.55 : 1.05, (killer.z + victim.z) / 2),
              new THREE.Vector3(victim.x, 0.48, victim.z),
            );
            const beamMaterial = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.92, depthWrite: false });
            const impactMaterial = new THREE.MeshBasicMaterial({ color: sniper ? 0xff4655 : 0xfef08a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
            const sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.95, depthWrite: false });
            const muzzleMaterial = new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 1, depthWrite: false });
            const beam = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, sniper ? 0.05 : 0.032, 6, false), beamMaterial);
            const impact = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.38, 24), impactMaterial);
            impact.rotation.x = -Math.PI / 2;
            impact.position.set(victim.x, 0.075, victim.z);
            const projectile = new THREE.Mesh(sharedFlashGeo, muzzleMaterial);
            const muzzle = new THREE.Mesh(sharedFlashGeo, muzzleMaterial);
            muzzle.position.set(killer.x, 0.56, killer.z);
            const sparks: THREE.Mesh[] = [];
            for (let sparkIndex = 0; sparkIndex < 8; sparkIndex += 1) {
              const spark = new THREE.Mesh(sharedSparkGeo, sparkMaterial);
              sparks.push(spark);
            }
            const effect = new THREE.Group();
            effect.add(beam, impact, projectile, muzzle, ...sparks);
            effect.userData.aegisKillEffect = { curve, beamMaterial, impact, impactMaterial, projectile, muzzle, muzzleMaterial, sparks, sparkMaterial, victim };
            bundle.replayGroup.add(effect);
            activeReplayLaser = effect;
          }
        }
        if (activeReplayLaser) {
          const effect = activeReplayLaser.userData.aegisKillEffect as {
            curve: THREE.QuadraticBezierCurve3;
            beamMaterial: THREE.MeshBasicMaterial;
            impact: THREE.Mesh;
            impactMaterial: THREE.MeshBasicMaterial;
            projectile: THREE.Mesh;
            muzzle: THREE.Mesh;
            muzzleMaterial: THREE.MeshBasicMaterial;
            sparks: THREE.Mesh[];
            sparkMaterial: THREE.MeshBasicMaterial;
            victim: { x: number; z: number };
          };
          const progress = Math.max(0, Math.min(1, effectAge / 0.65));
          const opacity = 1 - progress;
          effect.beamMaterial.opacity = opacity * 0.92;
          effect.impactMaterial.opacity = opacity * 0.9;
          effect.impact.scale.setScalar(0.3 + progress * 1.5);
          effect.projectile.position.copy(effect.curve.getPoint(progress));
          effect.projectile.scale.setScalar(0.08 + opacity * 0.1);
          effect.muzzleMaterial.opacity = opacity;
          effect.muzzle.scale.setScalar(0.08 + Math.sin(progress * Math.PI) * 0.22);
          effect.sparkMaterial.opacity = opacity;
          effect.sparks.forEach((spark, sparkIndex) => {
            const angle = (sparkIndex / effect.sparks.length) * Math.PI * 2;
            const radius = 0.1 + progress * 0.5;
            spark.position.set(
              effect.victim.x + Math.cos(angle) * radius,
              0.34 + Math.sin(progress * Math.PI) * 0.36,
              effect.victim.z + Math.sin(angle) * radius,
            );
            spark.rotation.y = -angle;
          });
        }
      } else {
        // MODE C: STATIC 3D WAR ROOM (with Live Smoke-Occlusion Physics against Operator Sightlines!)
        clearReplayKillEffects();
        spikeBeacon.visible = false;
        spikeCountdownRing.visible = false;
        directorExecuteFocus = null;
        updateSiteControlMeshes([], []);
        setSiteNoticeIfChanged(null);
        for (const node of agentMeshes.values()) node.group.visible = false;
        if (liveFxGroup.children.length > 0) liveFxGroup.clear();
        if (throwArcsGroup.children.length > 0) clearThrowArcs();

        const fxBucket = Math.floor(elapsed * 4);
        if (fxBucket !== lastFxBucket) {
          lastFxBucket = fxBucket;
          if (live.occlusionOn && live.operatorData) {
            const mapLow = live.mapName.toLowerCase();
            const rays = live.operatorData.sightline_vectors
              .filter((v) => v.map_name.toLowerCase() === mapLow)
              .slice(0, 14)
              .map((v) => {
                const a = uvToWorld(v.killer_u, v.killer_v);
                const b = uvToWorld(v.victim_u, v.victim_v);
                return { ax: a.x, az: a.z, bx: b.x, bz: b.z };
              });
            renderSmokeOcclusionRays(activeSmokeCircles, rays);
          } else {
            occlusionGroup.clear();
            setOcclusionStatsIfChanged(0, 0);
          }
        }
      }

      // Static entry walk uses the indexed site path and the same smoke-circle physics as the arena raycaster.
      if (!live.replay && !live.playbookSim && live.walkMode.active && live.walkPathData && !dragging) {
        if (!live.walkMode.paused) {
          walkProgressRef.current = (walkProgressRef.current + frameDelta / 5.5) % 2;
        }
        const progress = walkProgressRef.current <= 1 ? walkProgressRef.current : 2 - walkProgressRef.current;
        const threats = live.walkPathData.threats;
        let currentPeekIndex = -1;
        let closestPeekDelta = Number.POSITIVE_INFINITY;
        threats.forEach((threat, index) => {
          const delta = Math.abs(progress - threat.peekT);
          if (delta < 0.16 && delta < closestPeekDelta) {
            closestPeekDelta = delta;
            currentPeekIndex = index;
          }
        });
        const position = live.walkPathData.curve.getPoint(progress);
        const nextPosition = live.walkPathData.curve.getPoint(Math.min(1, progress + 0.12));
        let desiredLook = nextPosition.clone();
        const currentThreat = currentPeekIndex >= 0 ? threats[currentPeekIndex] : null;
        if (currentThreat?.source === "sightline" && currentThreat.killer) {
          const origin = uvToWorld(currentThreat.killer.u, currentThreat.killer.v);
          desiredLook = new THREE.Vector3(origin.x, 0.78, origin.z);
        }
        camera.position.copy(position);
        povCamPos.copy(position);
        povLookAt.lerp(desiredLook, cameraDamping);
        camera.lookAt(povLookAt);

        const offset = camera.position.clone().sub(povLookAt);
        const radius = Math.max(0.1, offset.length());
        const pose = {
          theta: Math.atan2(offset.x, offset.z),
          phi: Math.acos(Math.max(-1, Math.min(1, offset.y / radius))),
          radius,
          tx: povLookAt.x,
          tz: povLookAt.z,
        };
        camState.theta = pose.theta;
        camState.phi = pose.phi;
        camState.radius = pose.radius;
        camState.tx = pose.tx;
        camState.tz = pose.tz;
        walkCameraPoseRef.current = pose;
        orbitTargetRef.current = pose;

        if (timestamp - lastWalkUiAt >= 100) {
          lastWalkUiAt = timestamp;
          setWalkMode((current) => current.active ? { ...current, progress } : current);
          const statuses = threats.map((threat): WalkThreatStatus => {
            if (threat.source !== "sightline" || !threat.killer || !threat.victim) return "estimated";
            const from = uvToWorld(threat.killer.u, threat.killer.v);
            const to = uvToWorld(threat.victim.u, threat.victim.v);
            return segmentSmokeIntersectT(from.x, from.z, to.x, to.z, activeSmokeCircles) === null
              ? "exposed"
              : "severed";
          });
          setWalkTelemetry({ currentPeekIndex, statuses });
        }
      // Camera modes are isolated from the legacy Playbook POV preset.
      } else if (!live.replay && live.camPreset === "pov" && !dragging) {
        let povNode = povAgentKeyRef.current ? agentMeshes.get(povAgentKeyRef.current) : undefined;
        if (!povNode || !povNode.group.visible) {
          for (const node of agentMeshes.values()) {
            if (node.group.visible && node.isAttack) {
              povNode = node;
              break;
            }
          }
          if (!povNode) {
            for (const node of agentMeshes.values()) {
              if (node.group.visible) {
                povNode = node;
                break;
              }
            }
          }
        }

        if (povNode && povNode.group.visible) {
          if (lastShownPov !== povNode.label) {
            lastShownPov = povNode.label;
            setPovLabel(povNode.label.toUpperCase());
          }
          const ang = povNode.fovCone.rotation.y;
          const fwdX = Math.cos(ang);
          const fwdZ = -Math.sin(ang);
          const px = povNode.group.position.x;
          const pz = povNode.group.position.z;

          const desiredCam = new THREE.Vector3(px - fwdX * 1.95, 1.18, pz - fwdZ * 1.95);
          const desiredLook = new THREE.Vector3(px + fwdX * 2.9, 0.56, pz + fwdZ * 2.9);
          povCamPos.lerp(desiredCam, cameraDamping);
          povLookAt.lerp(desiredLook, cameraDamping);
          camera.position.copy(povCamPos);
          camera.lookAt(povLookAt);
        } else {
          // Low-altitude tactical corridor drone sweep when no Agents are moving
          if (lastShownPov !== "CORRIDOR DRONE") {
            lastShownPov = "CORRIDOR DRONE";
            setPovLabel("CORRIDOR DRONE");
          }
          const sweep = elapsed * 0.28;
          const desiredCam = new THREE.Vector3(Math.sin(sweep) * 5.2, 1.55, Math.cos(sweep) * 5.2);
          const desiredLook = new THREE.Vector3(Math.sin(sweep + 0.9) * 1.4, 0.45, Math.cos(sweep + 0.9) * 1.4);
          povCamPos.lerp(desiredCam, cameraDamping);
          povLookAt.lerp(desiredLook, cameraDamping);
          camera.position.copy(povCamPos);
          camera.lookAt(povLookAt);
        }
      } else {
        let targetTx = focusPinRef.current?.x ?? orbitTargetRef.current.tx;
        let targetTz = focusPinRef.current?.z ?? orbitTargetRef.current.tz;
        let targetRadius = orbitTargetRef.current.radius;
        let targetPhi = orbitTargetRef.current.phi;
        let targetTheta = orbitTargetRef.current.theta;

        if (live.replay && live.cameraMode === "tactical") {
          targetTx = 0;
          targetTz = 0;
          targetRadius = 14.2;
          targetPhi = 0.06;
          targetTheta = 0;
        } else if (live.replay && live.cameraMode === "director" && !dragging) {
          if (live.activeKillFocus) {
            const focus = uvToWorld(live.activeKillFocus.u, live.activeKillFocus.v);
            targetTx = focus.x;
            targetTz = focus.z;
            targetRadius = live.activeKillFocus.isSniper ? 5.8 : 6.8;
            targetPhi = 0.62;
            targetTheta = orbitTargetRef.current.theta + Math.sin(elapsed * 0.8) * 0.24;
          } else if (directorExecuteFocus) {
            targetTx = directorExecuteFocus.x;
            targetTz = directorExecuteFocus.z;
            targetRadius = 9.2;
            targetPhi = 0.88;
            targetTheta = orbitTargetRef.current.theta + Math.sin(elapsed * 0.32) * 0.12;
          }
        }

        camState.tx += (targetTx - camState.tx) * cameraDamping;
        camState.tz += (targetTz - camState.tz) * cameraDamping;
        camState.radius += (targetRadius - camState.radius) * cameraDamping;
        camState.phi += (targetPhi - camState.phi) * cameraDamping;
        camState.theta += (targetTheta - camState.theta) * cameraDamping;

        const sinPhi = Math.sin(camState.phi);
        camera.position.set(
          camState.tx + camState.radius * sinPhi * Math.sin(camState.theta),
          camState.ty + camState.radius * Math.cos(camState.phi),
          camState.tz + camState.radius * sinPhi * Math.cos(camState.theta),
        );
        povCamPos.copy(camera.position);
        povLookAt.set(camState.tx, 0.2, camState.tz);
        camera.lookAt(camState.tx, 0.2, camState.tz);
      }

      cameraPoseRef.current = {
        theta: camState.theta,
        phi: camState.phi,
        radius: camState.radius,
        tx: camState.tx,
        tz: camState.tz,
      };

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      onCanvasReadyRef.current?.(null);
      liveFxGroup.clear();
      clearThrowArcs();
      occlusionGroup.clear();
      disposeGroup(wallsGroup);
      disposeGroup(beaconsGroup);
      disposeGroup(siteControlGroup);
      disposeGroup(heatGroup);
      disposeGroup(ghostGroup);
      disposeGroup(calloutGroup);
      disposeGroup(staticGroup);
      disposeGroup(ribbonsGroup);
      disposeGroup(replayGroup);
      sharedSmokeShellGeo.dispose();
      sharedSmokeRimGeo.dispose();
      sharedFlashGeo.dispose();
      sharedRingGeo.dispose();
      sharedDeathBarGeo.dispose();
      sharedBarrierBeamGeo.dispose();
      sharedControlGeo.dispose();
      sharedWaveGeo.dispose();
      sharedSparkGeo.dispose();
      sharedThrowOrbGeo.dispose();
      sharedOccHitGeo.dispose();
      sharedOccBeamGeo.dispose();
      sharedOccRibbonGeo.dispose();
      sharedOccShieldGeo.dispose();
      sharedSpikeCoreGeo.dispose();
      sharedSpikeRingGeo.dispose();
      sharedSpikeCountdownGeo.dispose();
      sharedSmokeCoreMat.dispose();
      sharedSmokeRimMat.dispose();
      sharedFlashNovaMat.dispose();
      sharedFlashRingMat.dispose();
      sharedReconRingMat.dispose();
      sharedControlMat.dispose();
      sharedBarrierMat.dispose();
      sharedWaveMat.dispose();
      sharedDeathMat.dispose();
      sharedArcSmokeMat.dispose();
      sharedArcFlashMat.dispose();
      sharedArcReconMat.dispose();
      sharedOrbSmokeMat.dispose();
      sharedOrbFlashMat.dispose();
      sharedOrbReconMat.dispose();
      sharedOccRedMat.dispose();
      sharedOccGreenMat.dispose();
      sharedOccRibbonRedMat.dispose();
      sharedOccRibbonGreenMat.dispose();
      sharedOccShieldMat.dispose();
      sharedOccHitMat.dispose();
      sharedSpikeCoreMat.dispose();
      sharedSpikeWireMat.dispose();
      sharedSpikeRingMat.dispose();
      sharedSpikeCountdownMat.dispose();
      fallbackTex.dispose();
      roughMap.dispose();
      slabMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      sceneBundleRef.current = null;
    };
  }, [recoveryKey]);

  // Architectural Walls + Floating 3D Bomb-Site Pylons
  useEffect(() => {
    const bundle = sceneBundleRef.current;
    if (!bundle) return;

    camSwoopRef.current += 1;
    focusPinRef.current = null;

    disposeGroup(bundle.wallsGroup);
    disposeGroup(bundle.beaconsGroup);
    disposeGroup(bundle.siteControlGroup);
    bundle.beaconMeshes = [];
    bundle.siteControlMeshes = [];

    const mapKey = (mapInfo?.name ?? "").toLowerCase();
    const beacons = MAP_SITE_BEACONS[mapKey] ?? [];
    beacons.forEach((b, idx) => {
      const pos = uvToWorld(b.u, b.v);
      const colorNum = new THREE.Color(b.color).getHex();

      if (/\b[ab]\s*-?site\b/i.test(b.label)) {
        const zone = new THREE.Mesh(
          new THREE.CircleGeometry(1, 48),
          new THREE.MeshBasicMaterial({ color: 0x00d8ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
        );
        zone.rotation.x = -Math.PI / 2;
        zone.position.set(pos.x, 0.026, pos.z);
        zone.scale.set(1.28, 1.28, 1);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.28, 1.34, 48),
          new THREE.MeshBasicMaterial({ color: colorNum, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(pos.x, 0.031, pos.z);
        bundle.siteControlGroup.add(zone, ring);
        bundle.siteControlMeshes.push({ label: b.label, u: b.u, v: b.v, zone, ring });
      }

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.04, 1.45, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: colorNum,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
        }),
      );
      shaft.position.set(pos.x, 0.74, pos.z);

      const baseHex = new THREE.Mesh(
        new THREE.RingGeometry(0.22, 0.28, 6),
        new THREE.MeshBasicMaterial({ color: colorNum, side: THREE.DoubleSide, transparent: true, opacity: 0.55 }),
      );
      baseHex.rotation.x = -Math.PI / 2;
      baseHex.position.set(pos.x, 0.032, pos.z);

      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: createSiteBeaconTexture(b.label, b.color),
          transparent: true,
          depthTest: false,
        }),
      );
      sprite.scale.set(1.05, 0.4, 1);
      sprite.position.set(pos.x, 1.62, pos.z);
      bundle.beaconsGroup.add(shaft, baseHex, sprite);
      bundle.beaconMeshes.push({ sprite, baseY: 1.62, phase: idx * 1.4 });
    });

    const url = mapInfo?.display_image_url;
    if (!url) {
      const fb = createArchitecturalFloorTexture(null, mapInfo?.name ?? "AEGIS-9");
      bundle.slabMat.map?.dispose();
      bundle.slabMat.map = fb;
      bundle.slabMat.needsUpdate = true;
      return;
    }

    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const floorTex = createArchitecturalFloorTexture(img, mapInfo?.name ?? "AEGIS-9");
      bundle.slabMat.map?.dispose();
      bundle.slabMat.map = floorTex;
      bundle.slabMat.needsUpdate = true;

      const arch = buildRealisticArchitecture(img);
      if (arch && !cancelled) {
        disposeGroup(bundle.wallsGroup);
        bundle.wallsGroup.add(arch);
      }
    };
    img.onerror = () => {
      if (cancelled) return;
      const fb = createArchitecturalFloorTexture(null, mapInfo?.name ?? "AEGIS-9");
      bundle.slabMat.map?.dispose();
      bundle.slabMat.map = fb;
      bundle.slabMat.needsUpdate = true;
    };
    img.src = url;

    return () => {
      cancelled = true;
    };
  }, [mapInfo?.display_image_url, mapInfo?.name, recoveryKey]);

  // 3D Floor Route Ribbons keyed strictly on playbookTokens
  useEffect(() => {
    const bundle = sceneBundleRef.current;
    if (!bundle) return;

    disposeGroup(bundle.ribbonsGroup);
    bundle.ribbonPulses = [];

    if (!playbookTokens) return;

    playbookTokens.forEach((tok, idx) => {
      if (!tok.waypoints || tok.waypoints.length === 0) return;
      const ordered = [{ u: tok.u, v: tok.v }, ...[...tok.waypoints].sort((a, b) => a.t - b.t)];
      const vecs = ordered.map((pt) => {
        const w = uvToWorld(pt.u, pt.v);
        return new THREE.Vector3(w.x, 0.085, w.z);
      });
      if (vecs.length < 2) return;

      const isAtk = tok.team === "attack";
      const ribbonHex = isAtk ? 0x00d8ff : 0xff4655;
      const curve = new THREE.CatmullRomCurve3(vecs);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(18, vecs.length * 8), 0.032, 6, false),
        new THREE.MeshBasicMaterial({ color: ribbonHex, transparent: true, opacity: 0.74 }),
      );
      const pulseOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 8, 8),
        new THREE.MeshBasicMaterial({ color: isAtk ? 0xe0f2fe : 0xfde68a }),
      );
      bundle.ribbonsGroup.add(tube, pulseOrb);
      bundle.ribbonPulses.push({ curve, orb: pulseOrb, speed: 0.34, phase: idx * 0.21 });
    });
  }, [playbookTokens, recoveryKey]);

  // Static 3D Telemetry + Heat Terrain + 👻 Ghost Swarm Living Flow Rivers + 3D Callout Pins
  useEffect(() => {
    const bundle = sceneBundleRef.current;
    if (!bundle) return;

    disposeGroup(bundle.staticGroup);
    disposeGroup(bundle.heatGroup);
    disposeGroup(bundle.ghostGroup);
    disposeGroup(bundle.calloutGroup);
    bundle.arcs = [];
    bundle.ghostOrbs = [];
    bundle.pillars = [];
    bundle.smokes = [];

    const mapLow = (mapInfo?.name ?? "").toLowerCase();

    // 👻 GHOST SWARM: Stream 40+ living luminous neon corridor rivers across the map!
    if (ghostSwarmOn && operatorData && mapLow) {
      const swarmLines = operatorData.sightline_vectors
        .filter((v) => v.map_name.toLowerCase() === mapLow)
        .slice(0, 42);

      swarmLines.forEach((vec, idx) => {
        const kp = uvToWorld(vec.killer_u, vec.killer_v);
        const vp = uvToWorld(vec.victim_u, vec.victim_v);
        const mx = (kp.x + vp.x) / 2 + Math.sin(idx * 1.7) * 0.38;
        const mz = (kp.z + vp.z) / 2 + Math.cos(idx * 1.3) * 0.38;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(kp.x, 0.08, kp.z),
          new THREE.Vector3(mx, 0.14 + (idx % 3) * 0.05, mz),
          new THREE.Vector3(vp.x, 0.08, vp.z),
        ]);
        const isHot = Boolean(vec.is_sniper || idx % 3 === 0);
        const flowColor = isHot ? 0xff4655 : 0x00d8ff;
        const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(18));
        const flowLine = new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({ color: flowColor, transparent: true, opacity: 0.34 }),
        );
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.068, 8, 8),
          new THREE.MeshBasicMaterial({ color: isHot ? 0xfbbf24 : 0x7ee0ff }),
        );
        bundle.ghostGroup.add(flowLine, orb);
        bundle.ghostOrbs.push({ curve, orb, speed: 0.42 + (idx % 4) * 0.11, phase: (idx * 0.13) % 1 });
      });
    }

    if (!replay && operatorData && mapLow) {
      const zones = operatorData.danger_zones.filter((z) => z.map_name.toLowerCase() === mapLow);
      zones.forEach((zone, idx) => {
        const pos = uvToWorld(zone.center.u, zone.center.v);
        const h = Math.min(2.2, 0.7 + (zone.sample_count || 1) * 0.14);
        const zoneMeta: Inspected3DTarget = {
          badge: "SNIPER DANGER ZONE",
          title: `${zone.map_name.toUpperCase()} // HOTSPOT #${idx + 1}`,
          subtitle: `${zone.sample_count} VERIFIED KILL CLUSTERS`,
          detail: "High-lethality Operator / long-angle sightline cluster. Smoke or flash before dry-peeking.",
          accent: "#FF4655",
          u: zone.center.u,
          v: zone.center.v,
        };
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.34, h, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.38, side: THREE.DoubleSide }),
        );
        pillar.position.set(pos.x, h / 2, pos.z);
        pillar.userData.aegisInspect = zoneMeta;

        const baseRing = new THREE.Mesh(
          new THREE.RingGeometry(0.28, 0.42, 24),
          new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
        );
        baseRing.rotation.x = -Math.PI / 2;
        baseRing.position.set(pos.x, 0.04, pos.z);
        baseRing.userData.aegisInspect = zoneMeta;
        bundle.staticGroup.add(pillar, baseRing);
        bundle.pillars.push({ mesh: pillar, baseY: h / 2, phase: idx * 0.9 });

        if (heatActive) {
          const peakH = Math.min(2.6, 0.75 + (zone.sample_count || 1) * 0.16);
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(0.95, peakH, 16, 1, true),
            new THREE.MeshBasicMaterial({
              color: idx % 2 === 0 ? 0xff3b52 : 0xf59e0b,
              transparent: true,
              opacity: 0.34,
              side: THREE.DoubleSide,
            }),
          );
          cone.position.set(pos.x, peakH / 2, pos.z);
          bundle.heatGroup.add(cone);
        }
      });

      const lines = operatorData.sightline_vectors
        .filter((v) => v.map_name.toLowerCase() === mapLow)
        .slice(0, 22);

      lines.forEach((vec, idx) => {
        const kp = uvToWorld(vec.killer_u, vec.killer_v);
        const vp = uvToWorld(vec.victim_u, vec.victim_v);
        const dist = Math.hypot(vp.x - kp.x, vp.z - kp.z);
        const peak = Math.max(0.65, Math.min(2.2, dist * 0.34));
        const isSniper = Boolean(vec.is_sniper || /operator|marshal|outlaw/i.test(vec.weapon_name || ""));
        const color = isSniper ? 0xff4655 : 0x38bdf8;
        const arcMeta: Inspected3DTarget = {
          badge: isSniper ? "SNIPER BALLISTIC ARC" : "VERIFIED DUEL VECTOR",
          title: `${(vec.killer || "PLAYER").toUpperCase()} \u25b8 ${(vec.victim || "TARGET").toUpperCase()}`,
          subtitle: `${(vec.weapon_name || "RIFLE").toUpperCase()} \u00b7 ${vec.map_name.toUpperCase()} R${vec.round_number}`,
          detail: `${vec.killer_team || "VCT"} elimination vector indexed directly from GRID SQLite telemetry.`,
          accent: isSniper ? "#FF4655" : "#00D8FF",
          u: (vec.killer_u + vec.victim_u) / 2,
          v: (vec.killer_v + vec.victim_v) / 2,
        };

        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(kp.x, 0.3, kp.z),
          new THREE.Vector3((kp.x + vp.x) / 2, peak, (kp.z + vp.z) / 2),
          new THREE.Vector3(vp.x, 0.3, vp.z),
        );

        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 20, isSniper ? 0.036 : 0.022, 6, false),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: isSniper ? 0.9 : 0.45 }),
        );
        tube.userData.aegisInspect = arcMeta;

        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(isSniper ? 0.1 : 0.065, 8, 8),
          new THREE.MeshBasicMaterial({ color: isSniper ? 0xfef08a : 0xbae6fd }),
        );
        orb.userData.aegisInspect = arcMeta;
        bundle.staticGroup.add(tube, orb);
        bundle.arcs.push({ curve, orb, speed: isSniper ? 0.54 : 0.36, phase: idx * 0.17 });
      });
    }

    if (!replay && matchupData) {
      matchupData.exploit_lanes.slice(0, 4).forEach((lane, idx) => {
        const pos = uvToWorld(lane.center.u, lane.center.v);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.36, 1.5, 16, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
        );
        beam.position.set(pos.x, 0.75, pos.z);
        beam.userData.aegisInspect = {
          badge: "EXPLOIT CORRIDOR",
          title: `LANE EXPLOIT #${idx + 1}`,
          subtitle: "HIGH-CONVERSION ATTACK GAP",
          detail: "SQLite collision model flags weak defensive crossfire coverage along this corridor.",
          accent: "#10B981",
          u: lane.center.u,
          v: lane.center.v,
        } satisfies Inspected3DTarget;
        bundle.staticGroup.add(beam);
        bundle.pillars.push({ mesh: beam, baseY: 0.75, phase: idx * 1.1 });
      });
    }

    stamps.forEach((st, idx) => {
      const pos = uvToWorld(st.u, st.v);
      const grp = new THREE.Group();
      grp.position.set(pos.x, 0.02, pos.z);
      if (st.kind === "smoke") {
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.66, 24, 16),
          new THREE.MeshBasicMaterial({ color: 0x6d5bd0, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
        );
        const rim = new THREE.Mesh(
          new THREE.SphereGeometry(0.7, 24, 16),
          new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.12, side: THREE.BackSide, depthWrite: false }),
        );
        grp.add(core, rim);
        bundle.smokes.push({ group: grp, phase: idx * 0.7 });
      } else if (st.kind === "recon") {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.18, 0.28, 24),
          new THREE.MeshBasicMaterial({ color: 0x00d8ff, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.035;
        grp.add(ring);
        bundle.smokes.push({ group: grp, phase: idx * 1.3 });
      } else {
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.24),
          new THREE.MeshBasicMaterial({ color: st.kind === "flash" ? 0xfbbf24 : 0xa78bfa }),
        );
        gem.position.y = 0.56;
        grp.add(gem);
        bundle.smokes.push({ group: grp, phase: idx * 1.3 });
      }
      bundle.staticGroup.add(grp);
    });
  }, [mapInfo?.name, operatorData, matchupData, replay, stamps, heatActive, ghostSwarmOn, recoveryKey]);

  return (
    <div
      aria-label="AEGIS-9 Interactive PBR Architectural 3D Holographic Arena"
      ref={mountRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        cursor: replay && cameraMode === "tactical" ? "default" : "grab",
        touchAction: "none",
      }}
    >
      <div className="holo3d-hud-bar">
        <span
          className="holo3d-hud-label"
          title={replay ? "Breadcrumbs interpolate recorded waypoint/event positions; they are not continuous motion or aim telemetry." : undefined}
        >
          {camPreset === "pov" && !replay
            ? `CHASE-CAM POV // LOCKED: ${povLabel} \u00b7 CLICK ANY 3D AGENT TO SWITCH`
            : playbookSim
              ? "AEGIS-9 // 3D EXECUTE \u00b7 SMOKE OCCLUSION \u00b7 THROW ARCS"
              : replay
                ? `AEGIS-9 3D // ${cameraMode.toUpperCase()} · RECORDED-POSITION TRAILS`
              : "AEGIS-9 3D // CLICK ARCS OR AGENTS \u00b7 DRAG ORBIT"}
        </span>
        <div className="holo3d-cam-presets">
          {replay ? (
            <div aria-label="Replay camera mode" className="holo3d-replay-camera-switcher" role="group">
              {([
                ["director", "DIRECTOR"],
                ["tactical", "TACTICAL"],
                ["orbit", "ORBIT"],
              ] as Array<[ReplayCameraMode, string]>).map(([mode, label]) => (
                <button
                  aria-pressed={cameraMode === mode}
                  className={`holo3d-camera-mode${cameraMode === mode ? " active" : ""}`}
                  key={mode}
                  onClick={() => onCameraModeChange(mode)}
                  title={mode === "director" ? "Automated smooth kill-cam framing" : mode === "tactical" ? "Locked high-angle overview; camera gestures disabled" : "Manual orbit, pan and zoom; auto-camera disabled"}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            (
            [
              ["iso", "ISO"],
              ["low", "LOW"],
              ["top", "TOP"],
              ["pov", "AGENT POV"],
            ] as Array<[CamPreset, string]>
            ).map(([id, label]) => (
            <button
              aria-pressed={camPreset === id}
              className={`holo3d-cam-btn${camPreset === id ? " active" : ""}`}
              key={id}
              onClick={() => {
                setWalkMode((current) => ({ ...current, active: false, paused: false }));
                setCamPreset(id);
                focusPinRef.current = null;
                const presets: Record<CamPreset, { theta: number; phi: number; radius: number }> = {
                  iso: { theta: -0.36, phi: 0.74, radius: 11.2 },
                  low: { theta: -0.58, phi: 1.12, radius: 9.2 },
                  top: { theta: 0, phi: 0.16, radius: 12.2 },
                  pov: { theta: -0.36, phi: 0.74, radius: 11.2 },
                };
                orbitTargetRef.current = { ...presets[id], tx: 0, tz: 0 };
              }}
              type="button"
            >
              {label}
            </button>
            ))
          )}
          {walkAvailable && (
            <button
              aria-pressed={walkMode.active}
              className={`holo3d-cam-btn holo3d-walk-toggle${walkMode.active ? " active" : ""}`}
              onClick={() => {
                if (walkMode.active) {
                  orbitTargetRef.current = { ...walkCameraPoseRef.current };
                  setWalkMode((current) => ({ ...current, active: false, paused: false }));
                } else {
                  const siteLabel = walkMode.siteLabel || defaultWalkSiteLabel;
                  walkProgressRef.current = 0;
                  setWalkTelemetry({ currentPeekIndex: -1, statuses: [] });
                  setWalkMode({ active: true, siteLabel, progress: 0, paused: false });
                  setCamPreset("iso");
                  focusPinRef.current = null;
                }
              }}
              title="Walk the estimated attacker entry curve and inspect recorded site-adjacent sightlines"
              type="button"
            >
              WALK ENTRY
            </button>
          )}
          <button
            aria-pressed={occlusionOn}
            className={`holo3d-cam-btn${occlusionOn ? " active" : ""}`}
            onClick={() => setOcclusionOn((v) => !v)}
            title="Live 3D Smoke-Occlusion Raycaster: Crimson Lethal LOS vs Emerald Smoke-Cleared Safe Zone"
            type="button"
          >
            OCCLUSION
          </button>
          <button
            aria-pressed={ghostSwarmOn}
            className={`holo3d-cam-btn${ghostSwarmOn ? " active" : ""}`}
            onClick={() => setGhostSwarmOn((v) => !v)}
            title="3D Ghost Swarm: Living Multi-Round Luminous Flow Rivers"
            type="button"
          >
            GHOST SWARM
          </button>
          <button
            aria-pressed={heatActive}
            className={`holo3d-cam-btn${heatActive ? " active" : ""}`}
            onClick={() => setLocalHeat((v) => !v)}
            type="button"
          >
            HEAT
          </button>
        </div>
      </div>

      {walkMode.active && walkAvailable && (
        <aside aria-label="First-person entry walk peek order" className="holo3d-walk-card" role="region">
          <div className="holo3d-walk-head">
            <div>
              <strong>FIRST-PERSON ENTRY WALK // {walkSite?.label ?? "SITE"}</strong>
              <small>ESTIMATED PATH · SMOKE CIRCLES ONLY · WALL OCCLUSION NOT MODELED</small>
            </div>
            <span>{Math.round(walkMode.progress * 100)}%</span>
          </div>
          <div aria-label={`Walk progress ${Math.round(walkMode.progress * 100)} percent`} className="holo3d-walk-progress">
            <i style={{ width: `${Math.max(0, Math.min(100, walkMode.progress * 100))}%` }} />
          </div>
          <div aria-label="Bomb site" className="holo3d-walk-sites" role="group">
            {walkSites.map((site) => (
              <button
                aria-pressed={walkSite?.label === site.label}
                className={walkSite?.label === site.label ? "active" : ""}
                key={site.label}
                onClick={() => {
                  walkProgressRef.current = 0;
                  setWalkTelemetry({ currentPeekIndex: -1, statuses: [] });
                  setWalkMode((current) => ({ ...current, siteLabel: site.label, progress: 0 }));
                }}
                type="button"
              >
                {site.label}
              </button>
            ))}
            <button
              className="holo3d-walk-action"
              onClick={() => setWalkMode((current) => ({ ...current, paused: !current.paused }))}
              type="button"
            >
              {walkMode.paused ? "RESUME" : "PAUSE"}
            </button>
            <button
              className="holo3d-walk-action replay"
              onClick={() => {
                walkProgressRef.current = 0;
                setWalkTelemetry({ currentPeekIndex: -1, statuses: [] });
                setWalkMode((current) => ({ ...current, active: true, progress: 0, paused: false }));
              }}
              type="button"
            >
              REPLAY WALK
            </button>
          </div>
          <div className="holo3d-walk-list">
            {(walkPathData?.threats ?? []).length > 0 ? walkPathData?.threats.map((threat, index) => {
              const status = walkTelemetry.statuses[index] ?? (threat.source === "sightline" ? "exposed" : "estimated");
              const locked = walkTelemetry.currentPeekIndex === index;
              return (
                <div className={`holo3d-walk-threat${locked ? " locked" : ""}`} key={threat.key}>
                  <span className="holo3d-walk-number">PEEK #{index + 1}</span>
                  <strong>{threat.player ?? "ZONE EVIDENCE"}</strong>
                  <span className="holo3d-walk-proof">
                    {(threat.weapon || (threat.source === "sightline" ? "WEAPON UNRECORDED" : "DANGER-ZONE CENTER")).toUpperCase()}
                    {threat.round != null ? ` · R${threat.round}` : " · ROUND UNRECORDED"}
                  </span>
                  <span className={`holo3d-walk-status ${status}`}>
                    {status === "severed" ? "✓ SEVERED BY SMOKE" : status === "exposed" ? "⚠ EXPOSED LETHAL LOS" : "ESTIMATED · NO RECORDED RAY"}
                  </span>
                </div>
              );
            }) : (
              <div className="holo3d-walk-empty">No map-matched sightline or danger-zone evidence for this site.</div>
            )}
          </div>
          {walkTelemetry.statuses.includes("exposed") && (
            <p className="holo3d-walk-hint">Click + AUTO-SMOKE to sever exposed Operator angles live.</p>
          )}
        </aside>
      )}

      {occlusionOn && occlusionStats.total > 0 && (
        <div
          role="status"
          style={{
            position: "absolute",
            left: 14,
            bottom: 14,
            zIndex: 22,
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "7px 12px",
            background: "rgba(5, 10, 22, 0.9)",
            border: `1px solid ${occlusionStats.severed > 0 ? "rgba(16, 185, 129, 0.65)" : "rgba(255, 70, 85, 0.55)"}`,
            borderLeft: `3px solid ${occlusionStats.severed > 0 ? "#10B981" : "#FF4655"}`,
            borderRadius: 4,
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            letterSpacing: "0.06em",
            color: "#E2E8F0",
            pointerEvents: "none",
            backdropFilter: "blur(6px)",
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: occlusionStats.severed > 0 ? "#10B981" : "#FF4655",
              boxShadow: occlusionStats.severed > 0 ? "0 0 10px #10B981" : "0 0 10px #FF4655",
            }}
          />
          <span style={{ color: "#94A3B8" }}>SIGHTLINES SEVERED</span>
          <strong style={{ color: occlusionStats.severed > 0 ? "#34D399" : "#FF6B7A", fontSize: 12 }}>
            {occlusionStats.severed} / {occlusionStats.total}
          </strong>
          <span
            style={{
              padding: "2px 6px",
              borderRadius: 3,
              fontSize: 10,
              fontWeight: 700,
              background: occlusionStats.severed > 0 ? "rgba(16, 185, 129, 0.16)" : "rgba(255, 70, 85, 0.16)",
              color: occlusionStats.severed > 0 ? "#34D399" : "#FF6B7A",
            }}
          >
            {occlusionStats.severed > 0
              ? `${Math.round((occlusionStats.severed / occlusionStats.total) * 100)}% DENIED`
              : "EXPOSED ? DROP SMOKE"}
          </span>
        </div>
      )}

      {replay && siteNotice && (
        <div className={`holo3d-site-notice${siteNotice.estimated ? " estimated" : " planted"}`} role="status">
          <span>{siteNotice.label}</span>
          <strong>
            {siteNotice.seconds === null
              ? "ESTIMATED"
              : `${String(Math.floor(siteNotice.seconds / 60)).padStart(2, "0")}:${String(siteNotice.seconds % 60).padStart(2, "0")}`}
          </strong>
        </div>
      )}

      {gpuLost && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 40,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            background: "rgba(5, 9, 18, 0.92)",
            fontFamily: "var(--font-mono)",
          }}
        >
          <strong style={{ color: "#38BDF8", fontSize: 13 }}>WEBGL GPU CONTEXT RESET</strong>
          <button
            className="holo3d-cam-btn active"
            onClick={() => {
              setGpuLost(false);
              setRecoveryKey((k) => k + 1);
            }}
            type="button"
          >
            RELOAD 3D ENGINE
          </button>
        </div>
      )}

      {inspected && (
        <div
          className="holo3d-inspect-card"
          style={{ borderLeftColor: inspected.accent }}
        >
          <div className="holo3d-inspect-head">
            <span style={{ color: inspected.accent }}>{inspected.badge}</span>
            <button
              onClick={() => {
                setInspected(null);
                focusPinRef.current = null;
              }}
              type="button"
            >
              &#10005;
            </button>
          </div>
          <strong>{inspected.title}</strong>
          <div className="holo3d-inspect-sub">{inspected.subtitle}</div>
          <p>{inspected.detail}</p>
        </div>
      )}
    </div>
  );
}