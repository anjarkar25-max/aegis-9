"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { MapInfo, MatchupCollision, OperatorProfile, RoundReplay } from "@/lib/api";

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

interface HoloArena3DProps {
  mapInfo: MapInfo | null;
  operatorData: OperatorProfile | null;
  matchupData: MatchupCollision | null;
  replay: RoundReplay | null;
  replayTrails: HoloTrail[];
  playhead: number;
  stamps: HoloStamp[];
  autoCam: boolean;
  activeKillFocus: { u: number; v: number; isSniper: boolean } | null;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

type CamPreset = "iso" | "low" | "top";

const ARENA_SIZE = 10.8;

function uvToWorld(u: number, v: number): { x: number; z: number } {
  return {
    x: (u - 0.5) * ARENA_SIZE,
    z: (v - 0.5) * ARENA_SIZE,
  };
}

function createArchitecturalFloorTexture(image: HTMLImageElement | null, mapName: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext("2d");
  if (ctx) {
    // Rich dark slate concrete foundation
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

    // Subtle architectural tactical micro-grid overlay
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
      ctx.fillText(mapName.toUpperCase() || "STRATOS 3D", 512, 512);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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
    for (let i = 0; i < 3200; i += 1) {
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

function disposeGroup(group: THREE.Group) {
  while (group.children.length > 0) {
    const obj = group.children[0];
    group.remove(obj);
    obj.traverse((child) => {
      if (child instanceof THREE.InstancedMesh || child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry?.dispose();
        const mat = child.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      } else if (child instanceof THREE.Sprite) {
        child.material.map?.dispose();
        child.material.dispose();
      }
    });
  }
}

/**
 * Extracts crisp multi-tiered architectural walls & cover crates with realistic matte PBR slate
 * and real shadow casting (zero neon floor wash).
 */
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
        const a = alpha[idx];
        if (a < 80) continue;

        const voidNeighbors =
          (alpha[(y - 1) * grid + x] < 45 ? 1 : 0) +
          (alpha[(y + 1) * grid + x] < 45 ? 1 : 0) +
          (alpha[y * grid + (x - 1)] < 45 ? 1 : 0) +
          (alpha[y * grid + (x + 1)] < 45 ? 1 : 0);

        if (voidNeighbors > 0) {
          perimeterWalls.push({ gx: x, gy: y, h: voidNeighbors >= 2 ? 0.52 : 0.42 });
          continue;
        }

        // Sharp architectural interior box/pillar strokes only (strict gradient avoids floor bleed)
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

    // 1. Matte Architectural Gunmetal Perimeter Walls (cast real soft shadows onto the floor)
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

      // Subtle architectural trim cap (kept below bloom threshold so it looks razor-crisp, never blurry)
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

    // 2. Interior Site Cover Boxes / Pillars (lighter architectural concrete-slate)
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

export default function HoloArena3D({
  mapInfo,
  operatorData,
  matchupData,
  replay,
  replayTrails,
  playhead,
  stamps,
  autoCam,
  activeKillFocus,
  onCanvasReady,
}: HoloArena3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const onCanvasReadyRef = useRef(onCanvasReady);
  const [camPreset, setCamPreset] = useState<CamPreset>("iso");
  const orbitTargetRef = useRef({ theta: -0.36, phi: 0.74, radius: 11.2 });

  useEffect(() => {
    onCanvasReadyRef.current = onCanvasReady;
  }, [onCanvasReady]);

  // Toggle body class so WarRoom collapses top KPI / Quick Brief clutter cleanly for full-height 3D stage
  useEffect(() => {
    document.body.classList.add("stratos-3d-active");
    return () => {
      document.body.classList.remove("stratos-3d-active");
    };
  }, []);

  const liveRef = useRef({
    playhead,
    autoCam,
    activeKillFocus,
    replay,
    replayTrails,
  });

  useEffect(() => {
    liveRef.current = { playhead, autoCam, activeKillFocus, replay, replayTrails };
  }, [playhead, autoCam, activeKillFocus, replay, replayTrails]);

  const sceneBundleRef = useRef<{
    scene: THREE.Scene;
    slabMat: THREE.MeshStandardMaterial;
    wallsGroup: THREE.Group;
    staticGroup: THREE.Group;
    replayGroup: THREE.Group;
    arcs: Array<{ curve: THREE.QuadraticBezierCurve3; orb: THREE.Mesh; speed: number; phase: number }>;
    pillars: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }>;
    smokes: Array<{ group: THREE.Group; phase: number }>;
  } | null>(null);

  function applyPreset(preset: CamPreset) {
    setCamPreset(preset);
    if (preset === "iso") {
      orbitTargetRef.current = { theta: -0.36, phi: 0.74, radius: 11.2 };
    } else if (preset === "low") {
      orbitTargetRef.current = { theta: -0.58, phi: 1.12, radius: 9.2 };
    } else {
      orbitTargetRef.current = { theta: 0.0, phi: 0.16, radius: 12.2 };
    }
  }

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const w0 = Math.max(1, mount.clientWidth);
    const h0 = Math.max(1, mount.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#050912");
    scene.fog = new THREE.FogExp2("#050912", 0.02);

    const camera = new THREE.PerspectiveCamera(40, w0 / h0, 0.1, 120);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w0, h0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.className = "holo3d-canvas";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);
    onCanvasReadyRef.current?.(renderer.domElement);

    // Precision High-Threshold Bloom: ONLY laser arcs, orbs & energy rings bloom (zero blurry walls!)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.34, 0.32, 0.76);
    composer.addPass(bloomPass);

    // 3-Point Realistic Broadcast Stage Lighting with Soft Shadows
    scene.add(new THREE.HemisphereLight(0xbbe6ff, 0x0b1222, 0.75));

    const sun = new THREE.DirectionalLight(0xf0f7ff, 1.9);
    sun.position.set(7.5, 14, 6.5);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 34;
    const d = 7.2;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0008;
    scene.add(sun);

    const cyanRim = new THREE.DirectionalLight(0x00aeef, 0.85);
    cyanRim.position.set(-9, 7, -8);
    scene.add(cyanRim);

    const redFill = new THREE.DirectionalLight(0xff4655, 0.45);
    redFill.position.set(8, 5, -9);
    scene.add(redFill);

    // War Table Base Grid & Architectural Beveled Plinth
    const grid = new THREE.GridHelper(32, 48, 0x0e3b5c, 0x091628);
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
      new THREE.LineBasicMaterial({ color: 0x00aeef, transparent: true, opacity: 0.65 }),
    );
    plinthRim.position.y = -0.17;
    scene.add(plinthRim);

    // Physically Lit Concrete/Slate Map Floor Slab (receives wall shadows!)
    const roughMap = createProceduralRoughnessMap();
    const fallbackTex = createArchitecturalFloorTexture(null, "STRATOS");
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

    // Subtle Outer Broadcast Stage Ring
    const stageRing = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_SIZE * 0.66, ARENA_SIZE * 0.675, 80),
      new THREE.MeshBasicMaterial({ color: 0x00aeef, side: THREE.DoubleSide, transparent: true, opacity: 0.25 }),
    );
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.y = -0.32;
    scene.add(stageRing);

    const wallsGroup = new THREE.Group();
    const staticGroup = new THREE.Group();
    const replayGroup = new THREE.Group();
    scene.add(wallsGroup, staticGroup, replayGroup);

    sceneBundleRef.current = {
      scene,
      slabMat,
      wallsGroup,
      staticGroup,
      replayGroup,
      arcs: [],
      pillars: [],
      smokes: [],
    };

    const camState = { theta: -0.36, phi: 0.74, radius: 11.2, tx: 0, ty: 0, tz: 0 };
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      orbitTargetRef.current.theta -= dx * 0.0068;
      orbitTargetRef.current.phi = Math.max(0.14, Math.min(1.38, orbitTargetRef.current.phi - dy * 0.0058));
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitTargetRef.current.radius = Math.max(4.4, Math.min(19.0, orbitTargetRef.current.radius + e.deltaY * 0.008));
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    const onResize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    // Sculpted 3D Holographic Tactical Operator Figures (with base ring, torso/head silhouette, floor FOV cone & crisp nameplate)
    const agentMeshes = new Map<
      string,
      { group: THREE.Group; ring: THREE.Mesh; fovCone: THREE.Mesh; lastX: number; lastZ: number }
    >();
    let activeReplayLaser: THREE.Group | null = null;
    let raf = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      raf = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const bundle = sceneBundleRef.current;
      const live = liveRef.current;

      stageRing.rotation.z = elapsed * 0.14;

      if (bundle) {
        for (const arc of bundle.arcs) {
          const t = (elapsed * arc.speed + arc.phase) % 1;
          arc.orb.position.copy(arc.curve.getPoint(t));
        }
        for (const pil of bundle.pillars) {
          const s = 0.88 + Math.sin(elapsed * 2.8 + pil.phase) * 0.14;
          pil.mesh.scale.set(1, s, 1);
          pil.mesh.position.y = pil.baseY * s;
        }
        for (const sm of bundle.smokes) {
          sm.group.rotation.y = elapsed * 0.65 + sm.phase;
        }
      }

      if (bundle && live.replay && live.replayTrails.length > 0) {
        const curT = live.playhead;
        const seen = new Set<string>();

        for (const trail of live.replayTrails) {
          const pts = trail.waypoints;
          if (pts.length === 0) continue;
          const key = trail.player.toLowerCase();
          seen.add(key);

          let node = agentMeshes.get(key);
          if (!node) {
            const group = new THREE.Group();
            const hex = trail.isAttack ? 0x00d8ff : 0xff3b52;
            const cssHex = trail.isAttack ? "#00D8FF" : "#FF3B52";

            // Ground pedestal ring
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(0.2, 0.28, 28),
              new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide }),
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.y = 0.04;

            // Sculpted 3D tactical operator torso + visor head (casts real shadows!)
            const body = new THREE.Mesh(
              new THREE.CapsuleGeometry(0.11, 0.32, 6, 12),
              new THREE.MeshStandardMaterial({
                color: trail.isAttack ? 0x0f2d45 : 0x3b131d,
                emissive: hex,
                emissiveIntensity: 0.45,
                metalness: 0.5,
                roughness: 0.3,
              }),
            );
            body.position.y = 0.32;
            body.castShadow = true;

            const head = new THREE.Mesh(
              new THREE.SphereGeometry(0.095, 14, 14),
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

            // Projected 3D floor vision cone
            const fovGeo = new THREE.CircleGeometry(1.05, 18, -Math.PI / 6, Math.PI / 3);
            const fovCone = new THREE.Mesh(
              fovGeo,
              new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.18, side: THREE.DoubleSide }),
            );
            fovCone.rotation.x = -Math.PI / 2;
            fovCone.position.y = 0.035;

            // Crisp floating nameplate above head
            const labelSprite = new THREE.Sprite(
              new THREE.SpriteMaterial({ map: createOperatorNameplate(trail.player, cssHex), transparent: true }),
            );
            labelSprite.scale.set(0.95, 0.31, 1);
            labelSprite.position.y = 1.02;

            group.add(ring, body, head, fovCone, labelSprite);
            bundle.replayGroup.add(group);
            node = { group, ring, fovCone, lastX: 0, lastZ: 0 };
            agentMeshes.set(key, node);
          }

          const dead = trail.deathTime !== null && curT > trail.deathTime + 0.9;
          node.group.visible = !dead && curT >= Math.max(0, pts[0].t - 5);
          if (!node.group.visible) continue;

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

          const pos = uvToWorld(curU, curV);
          const dx = pos.x - node.lastX;
          const dz = pos.z - node.lastZ;
          if (Math.hypot(dx, dz) > 0.008) {
            const heading = Math.atan2(-dz, dx);
            node.fovCone.rotation.z = heading;
          }
          node.group.position.x += (pos.x - node.group.position.x) * 0.25;
          node.group.position.z += (pos.z - node.group.position.z) * 0.25;
          node.lastX = node.group.position.x;
          node.lastZ = node.group.position.z;
          node.ring.rotation.z = elapsed * 2.0;
        }

        for (const [k, node] of agentMeshes.entries()) {
          if (!seen.has(k)) node.group.visible = false;
        }

        const activeKill = [...live.replay.timeline]
          .reverse()
          .find((e) => {
            if (e.type !== "kill") return false;
            const et = e.clock_seconds ?? 0;
            return curT >= et && curT - et <= 1.9;
          });

        if (activeReplayLaser) {
          bundle.replayGroup.remove(activeReplayLaser);
          disposeGroup(activeReplayLaser);
          activeReplayLaser = null;
        }
        if (activeKill && activeKill.type === "kill") {
          const s = activeKill.sightline;
          if (s.killer_u != null && s.killer_v != null && s.victim_u != null && s.victim_v != null) {
            const lg = new THREE.Group();
            const kp = uvToWorld(s.killer_u, s.killer_v);
            const vp = uvToWorld(s.victim_u, s.victim_v);
            const isSniper = Boolean(activeKill.is_sniper || /operator|marshal|outlaw/i.test(activeKill.weapon_name || ""));
            const curve = new THREE.QuadraticBezierCurve3(
              new THREE.Vector3(kp.x, 0.56, kp.z),
              new THREE.Vector3((kp.x + vp.x) / 2, isSniper ? 1.85 : 1.1, (kp.z + vp.z) / 2),
              new THREE.Vector3(vp.x, 0.48, vp.z),
            );
            const tube = new THREE.Mesh(
              new THREE.TubeGeometry(curve, 28, isSniper ? 0.055 : 0.032, 8, false),
              new THREE.MeshBasicMaterial({ color: isSniper ? 0xff4655 : 0x38bdf8 }),
            );
            const impactRing = new THREE.Mesh(
              new THREE.RingGeometry(0.22, 0.42, 32),
              new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide }),
            );
            impactRing.rotation.x = -Math.PI / 2;
            impactRing.position.set(vp.x, 0.08, vp.z);
            lg.add(tube, impactRing);
            bundle.replayGroup.add(lg);
            activeReplayLaser = lg;
          }
        }
      } else {
        for (const node of agentMeshes.values()) node.group.visible = false;
        if (activeReplayLaser && bundle) {
          bundle.replayGroup.remove(activeReplayLaser);
          disposeGroup(activeReplayLaser);
          activeReplayLaser = null;
        }
      }

      // Smooth Damped Orbit + Kill-Cam Dolly
      let targetTx = 0;
      let targetTz = 0;
      let targetRadius = orbitTargetRef.current.radius;
      let targetPhi = orbitTargetRef.current.phi;
      let targetTheta = orbitTargetRef.current.theta;

      if (live.replay && live.autoCam && live.activeKillFocus && !dragging) {
        const focus = uvToWorld(live.activeKillFocus.u, live.activeKillFocus.v);
        targetTx = focus.x;
        targetTz = focus.z;
        targetRadius = live.activeKillFocus.isSniper ? 5.8 : 6.8;
        targetPhi = 0.62;
        targetTheta = orbitTargetRef.current.theta + Math.sin(elapsed * 0.8) * 0.24;
      }

      camState.tx += (targetTx - camState.tx) * 0.075;
      camState.tz += (targetTz - camState.tz) * 0.075;
      camState.radius += (targetRadius - camState.radius) * 0.075;
      camState.phi += (targetPhi - camState.phi) * 0.075;
      camState.theta += (targetTheta - camState.theta) * 0.075;

      const sinPhi = Math.sin(camState.phi);
      camera.position.set(
        camState.tx + camState.radius * sinPhi * Math.sin(camState.theta),
        camState.ty + camState.radius * Math.cos(camState.phi),
        camState.tz + camState.radius * sinPhi * Math.cos(camState.theta),
      );
      camera.lookAt(camState.tx, 0.2, camState.tz);
      composer.render();
    };

    animate();

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      onCanvasReadyRef.current?.(null);
      disposeGroup(wallsGroup);
      disposeGroup(staticGroup);
      disposeGroup(replayGroup);
      fallbackTex.dispose();
      roughMap.dispose();
      slabMat.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      sceneBundleRef.current = null;
    };
  }, []);

  // Load Riot minimap -> Crisp PBR Slate Floor + Shadow-Casting Multi-Tier Architecture
  useEffect(() => {
    const bundle = sceneBundleRef.current;
    if (!bundle) return;

    disposeGroup(bundle.wallsGroup);
    const url = mapInfo?.display_image_url;
    if (!url) {
      const fb = createArchitecturalFloorTexture(null, mapInfo?.name ?? "STRATOS");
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
      const floorTex = createArchitecturalFloorTexture(img, mapInfo?.name ?? "STRATOS");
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
      const fb = createArchitecturalFloorTexture(null, mapInfo?.name ?? "STRATOS");
      bundle.slabMat.map?.dispose();
      bundle.slabMat.map = fb;
      bundle.slabMat.needsUpdate = true;
    };
    img.src = url;

    return () => {
      cancelled = true;
    };
  }, [mapInfo?.display_image_url, mapInfo?.name]);

  // Rebuild 3D Telemetry (Shadowed Pillars, Blooming Parabolic Sniper Arcs & Volumetric Smokes)
  useEffect(() => {
    const bundle = sceneBundleRef.current;
    if (!bundle) return;

    disposeGroup(bundle.staticGroup);
    bundle.arcs = [];
    bundle.pillars = [];
    bundle.smokes = [];

    const mapLow = (mapInfo?.name ?? "").toLowerCase();

    if (!replay && operatorData && mapLow) {
      const zones = operatorData.danger_zones.filter((z) => z.map_name.toLowerCase() === mapLow);
      zones.forEach((zone, idx) => {
        const pos = uvToWorld(zone.center.u, zone.center.v);
        const h = Math.min(2.2, 0.7 + (zone.sample_count || 1) * 0.14);
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.3, h, 24, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.38, side: THREE.DoubleSide }),
        );
        pillar.position.set(pos.x, h / 2, pos.z);
        const baseRing = new THREE.Mesh(
          new THREE.RingGeometry(0.28, 0.42, 32),
          new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
        );
        baseRing.rotation.x = -Math.PI / 2;
        baseRing.position.set(pos.x, 0.04, pos.z);
        bundle.staticGroup.add(pillar, baseRing);
        bundle.pillars.push({ mesh: pillar, baseY: h / 2, phase: idx * 0.9 });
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

        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(kp.x, 0.3, kp.z),
          new THREE.Vector3((kp.x + vp.x) / 2, peak, (kp.z + vp.z) / 2),
          new THREE.Vector3(vp.x, 0.3, vp.z),
        );

        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 24, isSniper ? 0.026 : 0.014, 6, false),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: isSniper ? 0.9 : 0.45 }),
        );
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(isSniper ? 0.095 : 0.06, 10, 10),
          new THREE.MeshBasicMaterial({ color: isSniper ? 0xfef08a : 0xbae6fd }),
        );
        bundle.staticGroup.add(tube, orb);
        bundle.arcs.push({ curve, orb, speed: isSniper ? 0.54 : 0.36, phase: idx * 0.17 });
      });
    }

    if (!replay && matchupData) {
      matchupData.exploit_lanes.slice(0, 4).forEach((lane, idx) => {
        const pos = uvToWorld(lane.center.u, lane.center.v);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.34, 1.5, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.42, side: THREE.DoubleSide }),
        );
        beam.position.set(pos.x, 0.75, pos.z);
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
          new THREE.SphereGeometry(0.66, 22, 16, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshStandardMaterial({
            color: 0x3b1a6b,
            emissive: 0x1e1b4b,
            roughness: 0.85,
            transparent: true,
            opacity: 0.76,
            side: THREE.DoubleSide,
          }),
        );
        const rim = new THREE.Mesh(
          new THREE.SphereGeometry(0.71, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.32 }),
        );
        grp.add(core, rim);
        bundle.smokes.push({ group: grp, phase: idx * 0.7 });
      } else {
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.24),
          new THREE.MeshBasicMaterial({ color: st.kind === "flash" ? 0xfbbf24 : 0x10b981 }),
        );
        gem.position.y = 0.56;
        grp.add(gem);
        bundle.smokes.push({ group: grp, phase: idx * 1.3 });
      }
      bundle.staticGroup.add(grp);
    });
  }, [mapInfo?.name, operatorData, matchupData, replay, stamps]);

  return (
    <div
      aria-label="STRATOS PBR Architectural 3D Holographic Arena"
      ref={mountRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        cursor: "grab",
      }}
    >
      <div className="holo3d-hud-bar">
        <span className="holo3d-hud-label">
          3D ARCHITECTURAL ENGINE // PBR SHADOWS &middot; DRAG ORBIT &middot; SCROLL ZOOM
        </span>
        <div className="holo3d-cam-presets">
          {(
            [
              ["iso", "ISO PRO"],
              ["low", "LOW STAGE"],
              ["top", "TOP-DOWN"],
            ] as Array<[CamPreset, string]>
          ).map(([id, label]) => (
            <button
              className={`holo3d-cam-btn${camPreset === id ? " active" : ""}`}
              key={id}
              onClick={() => applyPreset(id)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}