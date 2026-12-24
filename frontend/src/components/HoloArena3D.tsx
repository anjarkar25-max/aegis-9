"use client";

import { useEffect, useRef } from "react";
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

const ARENA_SIZE = 10;

function uvToWorld(u: number, v: number): { x: number; z: number } {
  return {
    x: (u - 0.5) * ARENA_SIZE,
    z: (v - 0.5) * ARENA_SIZE,
  };
}

function createFallbackBlueprintTexture(mapName: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#06101e";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "rgba(0, 174, 239, 0.24)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 16; i += 1) {
      const p = (i / 16) * 512;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(0, 174, 239, 0.65)";
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 492, 492);
    ctx.fillStyle = "rgba(126, 224, 255, 0.42)";
    ctx.font = "bold 38px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(mapName.toUpperCase() || "STRATOS 3D", 256, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBadgeTexture(label: string, colorHex: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(6, 10, 18, 0.94)";
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = colorHex;
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 40px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label.slice(0, 3).toUpperCase(), 64, 66);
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

function buildExtrudedWallsFromImage(image: HTMLImageElement | HTMLCanvasElement): THREE.Group | null {
  try {
    const grid = 84;
    const off = document.createElement("canvas");
    off.width = grid;
    off.height = grid;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, grid, grid);
    const data = ctx.getImageData(0, 0, grid, grid).data;

    // Identify bright Riot minimap wall strokes bordering walkable floor
    const wallCells: Array<{ gx: number; gy: number; height: number }> = [];
    for (let y = 1; y < grid - 1; y += 1) {
      for (let x = 1; x < grid - 1; x += 1) {
        const idx = (y * grid + x) * 4;
        const a = data[idx + 3];
        if (a < 60) continue;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        // Bright edges / structural outlines on Riot minimaps become extruded glowing glass walls
        if (lum >= 165) {
          wallCells.push({
            gx: x,
            gy: y,
            height: lum > 220 ? 0.44 : 0.28,
          });
        }
      }
    }

    if (wallCells.length === 0) return null;

    const group = new THREE.Group();
    const cellSize = ARENA_SIZE / grid;
    const boxGeo = new THREE.BoxGeometry(cellSize * 0.96, 1, cellSize * 0.96);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x0b2540,
      emissive: 0x0077b6,
      emissiveIntensity: 0.48,
      metalness: 0.65,
      roughness: 0.22,
      transparent: true,
      opacity: 0.78,
    });

    const inst = new THREE.InstancedMesh(boxGeo, wallMat, wallCells.length);
    const capGeo = new THREE.BoxGeometry(cellSize * 0.98, 0.035, cellSize * 0.98);
    const capMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
    });
    const capInst = new THREE.InstancedMesh(capGeo, capMat, wallCells.length);

    const dummy = new THREE.Object3D();
    wallCells.forEach((cell, i) => {
      const wx = ((cell.gx + 0.5) / grid - 0.5) * ARENA_SIZE;
      const wz = ((cell.gy + 0.5) / grid - 0.5) * ARENA_SIZE;
      dummy.position.set(wx, cell.height / 2 + 0.01, wz);
      dummy.scale.set(1, cell.height, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(wx, cell.height + 0.02, wz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      capInst.setMatrixAt(i, dummy.matrix);
    });

    inst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    group.add(inst, capInst);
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

  useEffect(() => {
    onCanvasReadyRef.current = onCanvasReady;
  }, [onCanvasReady]);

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
    slabMat: THREE.MeshBasicMaterial;
    wallsGroup: THREE.Group;
    staticGroup: THREE.Group;
    replayGroup: THREE.Group;
    arcs: Array<{ curve: THREE.QuadraticBezierCurve3; orb: THREE.Mesh; speed: number; phase: number }>;
    pillars: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }>;
    smokes: Array<{ group: THREE.Group; phase: number }>;
  } | null>(null);

  // 1. Mount Three.js WebGL Arena + UnrealBloomPass once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const w0 = Math.max(1, mount.clientWidth);
    const h0 = Math.max(1, mount.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#040811");
    scene.fog = new THREE.FogExp2("#040811", 0.028);

    const camera = new THREE.PerspectiveCamera(42, w0 / h0, 0.1, 120);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w0, h0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.className = "holo3d-canvas";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);
    onCanvasReadyRef.current?.(renderer.domElement);

    // Post-Processing Neon Bloom Pipeline
    const composer = new EffectComposer(renderer);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.58, 0.45, 0.28);
    composer.addPass(renderPass);
    composer.addPass(bloomPass);

    // Holographic Stage Lighting
    scene.add(new THREE.AmbientLight(0xaadfff, 0.95));
    const keyLight = new THREE.DirectionalLight(0x00aeef, 1.8);
    keyLight.position.set(8, 16, 10);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xff4655, 0.9);
    rimLight.position.set(-10, 9, -8);
    scene.add(rimLight);

    // Blueprint Floor Grid & Floating Pedestal Slab
    const grid = new THREE.GridHelper(28, 40, 0x00aeef, 0x0e2038);
    grid.position.y = -0.26;
    scene.add(grid);

    const baseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA_SIZE + 0.4, 0.26, ARENA_SIZE + 0.4),
      new THREE.MeshStandardMaterial({ color: 0x071222, metalness: 0.65, roughness: 0.3 }),
    );
    baseMesh.position.y = -0.14;
    scene.add(baseMesh);

    const rimLine = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(ARENA_SIZE + 0.46, 0.3, ARENA_SIZE + 0.46)),
      new THREE.LineBasicMaterial({ color: 0x00d8ff, transparent: true, opacity: 0.92 }),
    );
    rimLine.position.y = -0.14;
    scene.add(rimLine);

    // Tactical Minimap Floor Plane
    const fallbackTex = createFallbackBlueprintTexture("STRATOS");
    const slabMat = new THREE.MeshBasicMaterial({
      map: fallbackTex,
      transparent: true,
      opacity: 0.92,
    });
    const slabMesh = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE), slabMat);
    slabMesh.rotation.x = -Math.PI / 2;
    slabMesh.position.y = 0.01;
    scene.add(slabMesh);

    // Outer Holographic Radar Ring
    const sweepRing = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_SIZE * 0.66, ARENA_SIZE * 0.695, 72),
      new THREE.MeshBasicMaterial({ color: 0x00aeef, side: THREE.DoubleSide, transparent: true, opacity: 0.38 }),
    );
    sweepRing.rotation.x = -Math.PI / 2;
    sweepRing.position.y = -0.24;
    scene.add(sweepRing);

    // Floating Ambient Holographic Particles
    const emberCount = 150;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i += 1) {
      emberPos[i * 3] = (Math.random() - 0.5) * 20;
      emberPos[i * 3 + 1] = Math.random() * 5.8 + 0.3;
      emberPos[i * 3 + 2] = (Math.random() - 0.5) * 20;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPos, 3));
    const emberPts = new THREE.Points(
      emberGeo,
      new THREE.PointsMaterial({ color: 0x38bdf8, size: 0.09, transparent: true, opacity: 0.65 }),
    );
    scene.add(emberPts);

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

    // Smooth Damped Orbit & Zoom Controller
    const userOrbit = { theta: -0.36, phi: 0.82, radius: 11.2 };
    const camState = { theta: -0.36, phi: 0.82, radius: 11.2, tx: 0, ty: 0, tz: 0 };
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
      userOrbit.theta -= dx * 0.007;
      userOrbit.phi = Math.max(0.24, Math.min(1.42, userOrbit.phi - dy * 0.006));
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userOrbit.radius = Math.max(4.8, Math.min(19.0, userOrbit.radius + e.deltaY * 0.008));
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

    const agentMeshes = new Map<
      string,
      { group: THREE.Group; beam: THREE.Mesh; ring: THREE.Mesh; sprite: THREE.Sprite }
    >();
    let activeReplayLaser: THREE.Group | null = null;
    let raf = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      raf = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const bundle = sceneBundleRef.current;
      const live = liveRef.current;

      sweepRing.rotation.z = elapsed * 0.28;
      const pulse = 1 + Math.sin(elapsed * 2.2) * 0.03;
      sweepRing.scale.set(pulse, pulse, 1);
      emberPts.rotation.y = elapsed * 0.035;

      if (bundle) {
        for (const arc of bundle.arcs) {
          const t = (elapsed * arc.speed + arc.phase) % 1;
          arc.orb.position.copy(arc.curve.getPoint(t));
        }
        for (const pil of bundle.pillars) {
          const s = 0.84 + Math.sin(elapsed * 3.1 + pil.phase) * 0.22;
          pil.mesh.scale.set(1, s, 1);
          pil.mesh.position.y = pil.baseY * s;
        }
        for (const sm of bundle.smokes) {
          sm.group.rotation.y = elapsed * 0.9 + sm.phase;
        }
      }

      // Live Replay 3D Agent Pedestals + Blooming Kill Beams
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
            const beam = new THREE.Mesh(
              new THREE.CylinderGeometry(0.06, 0.16, 0.85, 16, 1, true),
              new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
            );
            beam.position.y = 0.44;
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(0.18, 0.27, 24),
              new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.y = 0.05;
            const sprite = new THREE.Sprite(
              new THREE.SpriteMaterial({ map: createBadgeTexture(trail.player, cssHex), transparent: true }),
            );
            sprite.scale.set(0.68, 0.68, 1);
            sprite.position.y = 1.08;
            group.add(beam, ring, sprite);
            bundle.replayGroup.add(group);
            node = { group, beam, ring, sprite };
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
          node.group.position.x += (pos.x - node.group.position.x) * 0.25;
          node.group.position.z += (pos.z - node.group.position.z) * 0.25;
          node.ring.rotation.z = elapsed * 2.4;
        }

        for (const [k, node] of agentMeshes.entries()) {
          if (!seen.has(k)) node.group.visible = false;
        }

        const activeKill = [...live.replay.timeline]
          .reverse()
          .find((e) => {
            if (e.type !== "kill") return false;
            const et = e.clock_seconds ?? 0;
            return curT >= et && curT - et <= 1.8;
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
              new THREE.Vector3(kp.x, 0.6, kp.z),
              new THREE.Vector3((kp.x + vp.x) / 2, isSniper ? 2.1 : 1.3, (kp.z + vp.z) / 2),
              new THREE.Vector3(vp.x, 0.5, vp.z),
            );
            const tube = new THREE.Mesh(
              new THREE.TubeGeometry(curve, 24, isSniper ? 0.068 : 0.04, 8, false),
              new THREE.MeshBasicMaterial({ color: isSniper ? 0xff4655 : 0x38bdf8 }),
            );
            const impactRing = new THREE.Mesh(
              new THREE.RingGeometry(0.22, 0.44, 28),
              new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide }),
            );
            impactRing.rotation.x = -Math.PI / 2;
            impactRing.position.set(vp.x, 0.1, vp.z);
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

      // Cinematic 3D Kill-Cam Dolly vs Free Orbit
      let targetTx = 0;
      let targetTz = 0;
      let targetRadius = userOrbit.radius;
      let targetPhi = userOrbit.phi;
      let targetTheta = userOrbit.theta;

      if (live.replay && live.autoCam && live.activeKillFocus && !dragging) {
        const focus = uvToWorld(live.activeKillFocus.u, live.activeKillFocus.v);
        targetTx = focus.x;
        targetTz = focus.z;
        targetRadius = live.activeKillFocus.isSniper ? 5.6 : 6.5;
        targetPhi = 0.58;
        targetTheta = userOrbit.theta + Math.sin(elapsed * 0.9) * 0.28;
      }

      camState.tx += (targetTx - camState.tx) * 0.07;
      camState.tz += (targetTz - camState.tz) * 0.07;
      camState.radius += (targetRadius - camState.radius) * 0.07;
      camState.phi += (targetPhi - camState.phi) * 0.07;
      camState.theta += (targetTheta - camState.theta) * 0.07;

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
      slabMat.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      sceneBundleRef.current = null;
    };
  }, []);

  // 2. Load Riot Minimap Texture + Procedurally Extrude 3D Holographic Map Walls
  useEffect(() => {
    const bundle = sceneBundleRef.current;
    if (!bundle) return;

    disposeGroup(bundle.wallsGroup);
    const url = mapInfo?.display_image_url;
    if (!url) {
      const fb = createFallbackBlueprintTexture(mapInfo?.name ?? "STRATOS");
      bundle.slabMat.map?.dispose();
      bundle.slabMat.map = fb;
      bundle.slabMat.needsUpdate = true;
      return;
    }

    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    loader.load(
      url,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        bundle.slabMat.map?.dispose();
        bundle.slabMat.map = tex;
        bundle.slabMat.needsUpdate = true;

        if (tex.image instanceof HTMLImageElement || tex.image instanceof HTMLCanvasElement) {
          const walls = buildExtrudedWallsFromImage(tex.image);
          if (walls && !cancelled) {
            disposeGroup(bundle.wallsGroup);
            bundle.wallsGroup.add(walls);
          }
        }
      },
      undefined,
      () => {
        if (cancelled) return;
        const fb = createFallbackBlueprintTexture(mapInfo?.name ?? "STRATOS");
        bundle.slabMat.map?.dispose();
        bundle.slabMat.map = fb;
        bundle.slabMat.needsUpdate = true;
      },
    );

    return () => {
      cancelled = true;
    };
  }, [mapInfo?.display_image_url, mapInfo?.name]);

  // 3. Rebuild 3D Telemetry Holograms (Glowing Danger Pillars, Ballistic Arcs & Volumetric Smokes)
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
        const h = Math.min(2.8, 0.75 + (zone.sample_count || 1) * 0.17);
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.36, h, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xff3b52, transparent: true, opacity: 0.48, side: THREE.DoubleSide }),
        );
        pillar.position.set(pos.x, h / 2, pos.z);
        const baseRing = new THREE.Mesh(
          new THREE.RingGeometry(0.28, 0.44, 28),
          new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide, transparent: true, opacity: 0.88 }),
        );
        baseRing.rotation.x = -Math.PI / 2;
        baseRing.position.set(pos.x, 0.04, pos.z);
        bundle.staticGroup.add(pillar, baseRing);
        bundle.pillars.push({ mesh: pillar, baseY: h / 2, phase: idx * 0.9 });
      });

      const lines = operatorData.sightline_vectors
        .filter((v) => v.map_name.toLowerCase() === mapLow)
        .slice(0, 24);

      lines.forEach((vec, idx) => {
        const kp = uvToWorld(vec.killer_u, vec.killer_v);
        const vp = uvToWorld(vec.victim_u, vec.victim_v);
        const dist = Math.hypot(vp.x - kp.x, vp.z - kp.z);
        const peak = Math.max(0.65, Math.min(2.5, dist * 0.38));
        const isSniper = Boolean(vec.is_sniper || /operator|marshal|outlaw/i.test(vec.weapon_name || ""));
        const color = isSniper ? 0xff4655 : 0x00d8ff;

        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(kp.x, 0.25, kp.z),
          new THREE.Vector3((kp.x + vp.x) / 2, peak, (kp.z + vp.z) / 2),
          new THREE.Vector3(vp.x, 0.25, vp.z),
        );

        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 24, isSniper ? 0.03 : 0.016, 6, false),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: isSniper ? 0.9 : 0.48 }),
        );
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(isSniper ? 0.1 : 0.065, 10, 10),
          new THREE.MeshBasicMaterial({ color: isSniper ? 0xfef08a : 0x7ee0ff }),
        );
        bundle.staticGroup.add(tube, orb);
        bundle.arcs.push({ curve, orb, speed: isSniper ? 0.56 : 0.38, phase: idx * 0.17 });
      });
    }

    if (!replay && matchupData) {
      matchupData.exploit_lanes.slice(0, 4).forEach((lane, idx) => {
        const pos = uvToWorld(lane.center.u, lane.center.v);
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.38, 1.65, 18, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
        );
        beam.position.set(pos.x, 0.82, pos.z);
        bundle.staticGroup.add(beam);
        bundle.pillars.push({ mesh: beam, baseY: 0.82, phase: idx * 1.1 });
      });
    }

    stamps.forEach((st, idx) => {
      const pos = uvToWorld(st.u, st.v);
      const grp = new THREE.Group();
      grp.position.set(pos.x, 0.02, pos.z);
      if (st.kind === "smoke") {
        const outer = new THREE.Mesh(
          new THREE.SphereGeometry(0.72, 22, 16, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.5 }),
        );
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.65, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x6b21a8, transparent: true, opacity: 0.62, side: THREE.DoubleSide }),
        );
        grp.add(core, outer);
        bundle.smokes.push({ group: grp, phase: idx * 0.7 });
      } else {
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.26),
          new THREE.MeshBasicMaterial({ color: st.kind === "flash" ? 0xfbbf24 : 0x10b981 }),
        );
        gem.position.y = 0.6;
        grp.add(gem);
        bundle.smokes.push({ group: grp, phase: idx * 1.3 });
      }
      bundle.staticGroup.add(grp);
    });
  }, [mapInfo?.name, operatorData, matchupData, replay, stamps]);

  return (
    <div
      aria-label="STRATOS WebGL 3D Extruded Holographic War Table"
      ref={mountRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        cursor: "grab",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 10,
          left: 12,
          zIndex: 6,
          padding: "4px 9px",
          border: "1px solid rgba(0, 216, 255, 0.5)",
          background: "rgba(4, 8, 17, 0.82)",
          backdropFilter: "blur(8px)",
          fontFamily: "var(--font-mono)",
          fontSize: 9,
          letterSpacing: "0.1em",
          color: "#7ee0ff",
          pointerEvents: "none",
        }}
      >
        3D HOLO ARENA // EXTRUDED WALLS &middot; DRAG TO ORBIT &middot; SCROLL TO ZOOM
      </div>
    </div>
  );
}