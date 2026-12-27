"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { resolveAgentStageKit, type AgentKitAbility } from "@/lib/agentKits";
import { playStageAbilitySfx } from "@/lib/stageSfx";

export interface HeroStage3DProps {
  agentName: string;
  playerName: string;
  teamName: string;
  kdRatio: number;
  openingKills: number;
  roundsPlayed: number;
  primaryWeapon: string;
  weaponIcon?: string | null;
  topAbilityNote?: string;
}

const HERO_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HERO_FRAG = `
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uTime;
uniform vec3 uAccent;
uniform vec3 uSecondary;
uniform float uReveal;
uniform float uHoloScan;
uniform float uFlash;
uniform float uDissolve;
uniform float uReflection;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  if (uHasMap < 0.5) discard;
  vec2 uv = vUv;

  // Subtle holographic micro-glitch during shadow dissolve or holo scan
  float glitch = (uDissolve * 0.04 + uHoloScan * 0.004) * sin(uv.y * 90.0 + uTime * 22.0);
  vec4 tex = texture2D(uMap, vec2(uv.x + glitch, uv.y));
  if (tex.a < 0.08) discard;

  // Walkout bottom-to-top laser materialize sweep
  if (uv.y > uReveal + 0.06) discard;
  float revealEdge = smoothstep(uReveal - 0.07, uReveal + 0.02, uv.y) * (1.0 - smoothstep(uReveal + 0.01, uReveal + 0.06, uv.y));

  // Shadow/Cosmic dissolve threshold
  if (uDissolve > 0.02) {
    float n = hash(floor(uv * 54.0));
    if (n < uDissolve * 0.92) discard;
  }

  // Sobel-style contour detection for real-time studio rim lighting & armor sheen!
  vec2 px = vec2(0.0045, 0.0045);
  float aL = texture2D(uMap, uv - vec2(px.x, 0.0)).a;
  float aR = texture2D(uMap, uv + vec2(px.x, 0.0)).a;
  float aU = texture2D(uMap, uv + vec2(0.0, px.y)).a;
  float aD = texture2D(uMap, uv - vec2(0.0, px.y)).a;
  float edge = clamp((abs(aL - aR) + abs(aU - aD)) * 2.2, 0.0, 1.0);

  vec3 lumaW = vec3(0.299, 0.587, 0.114);
  float lum = dot(tex.rgb, lumaW);
  float lumR = dot(texture2D(uMap, uv + vec2(px.x, 0.0)).rgb, lumaW);
  float lumU = dot(texture2D(uMap, uv + vec2(0.0, px.y)).rgb, lumaW);
  vec3 pseudoNormal = normalize(vec3((lum - lumR) * 5.0, (lum - lumU) * 5.0, 0.72));

  // Moving studio spotlight catching character relief
  vec3 lightDir = normalize(vec3(sin(uTime * 1.1) * 0.8, 0.45, 0.85));
  float spec = pow(max(dot(pseudoNormal, lightDir), 0.0), 10.0);

  vec3 col = tex.rgb;
  // Rim light glow along silhouette + specular armor relief
  col += uAccent * edge * (0.65 + uFlash * 1.4);
  col += uSecondary * spec * (0.24 + uFlash * 0.65);

  // Ability surge flash illumination
  col = mix(col, mix(uAccent, vec3(1.0), 0.45), uFlash * 0.42);

  // 3D HOLO BLUEPRINT X-Ray scanline mode
  if (uHoloScan > 0.01) {
    float scanLine = sin(uv.y * 165.0 - uTime * 9.0) * 0.5 + 0.5;
    float sweepBand = exp(-pow((uv.y - fract(uTime * 0.42)) * 14.0, 2.0));
    vec3 blueprint = mix(uAccent * (0.35 + lum * 0.85), vec3(0.92, 0.98, 1.0), edge * 0.85 + sweepBand * 0.75);
    blueprint *= (0.78 + 0.28 * scanLine);
    col = mix(col, blueprint, uHoloScan * 0.84);
  }

  // Materialize laser beam edge glow
  col += mix(uAccent, vec3(1.0), 0.65) * revealEdge * 2.4;

  // Dissolve edge ember glow
  col += uAccent * uDissolve * 1.1;

  float alpha = tex.a;
  if (uReflection > 0.5) {
    alpha *= smoothstep(0.0, 0.85, uv.y) * 0.24;
    col = mix(col, uAccent * 0.45, 0.42);
  }

  gl_FragColor = vec4(col, alpha);
}
`;

export default function HeroStage3D({
  agentName,
  playerName,
  teamName,
  kdRatio,
  openingKills,
  roundsPlayed,
  primaryWeapon,
  weaponIcon,
  topAbilityNote,
}: HeroStage3DProps) {
  const kit = useMemo(() => resolveAgentStageKit(agentName), [agentName]);
  const mountRef = useRef<HTMLDivElement>(null);

  const [inspect3D, setInspect3D] = useState(false);
  const [holoBlueprint, setHoloBlueprint] = useState(false);
  const [selectedAbility, setSelectedAbility] = useState<AgentKitAbility | null>(null);
  const [activeBurst, setActiveBurst] = useState<{ slot: "Q" | "E" | "X"; name: string; callout: string } | null>(null);
  const [gpuError, setGpuError] = useState(false);

  // Refs shared directly with the 60fps Three.js loop (zero React re-render overhead!)
  const engineStateRef = useRef({
    inspect3D: false,
    holoBlueprint: false,
    burstSlot: null as "Q" | "E" | "X" | null,
    burstStart: -99,
    revealProgress: 0,
    archetype: kit.archetype,
    accentHex: kit.accent,
    secondaryHex: kit.secondaryAccent,
    orbitTheta: 0,
    orbitPhi: 0.14,
    orbitRadius: 5.25,
  });

  useEffect(() => {
    engineStateRef.current.inspect3D = inspect3D;
    engineStateRef.current.holoBlueprint = holoBlueprint;
    if (!inspect3D) {
      engineStateRef.current.orbitTheta = 0;
      engineStateRef.current.orbitPhi = 0.14;
      engineStateRef.current.orbitRadius = 5.25;
    }
  }, [inspect3D, holoBlueprint]);

  useEffect(() => {
    engineStateRef.current.archetype = kit.archetype;
    engineStateRef.current.accentHex = kit.accent;
    engineStateRef.current.secondaryHex = kit.secondaryAccent;
    engineStateRef.current.revealProgress = 0;
    playStageAbilitySfx(kit.archetype, "walkout");
  }, [kit.agentKey, kit.archetype, kit.accent, kit.secondaryAccent]);

  const portraitTexRef = useRef<{ setUrl: (url: string, fallbackUrl: string, accent: string, secondary: string) => void } | null>(null);

  useEffect(() => {
    portraitTexRef.current?.setUrl(kit.fullPortrait, kit.faceCard, kit.accent, kit.secondaryAccent);
  }, [kit.fullPortrait, kit.faceCard, kit.accent, kit.secondaryAccent]);

  // Core Three.js AAA Hologram Studio Lifecycle (mounted ONCE, zero GPU teardown on clicks!)
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const w0 = Math.max(1, mount.clientWidth);
    const h0 = Math.max(1, mount.clientHeight);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, w0 / h0, 0.1, 60);
    camera.position.set(0, 1.72, 5.25);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.debug.checkShaderErrors = false;
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.setSize(w0, h0);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);

    let contextLost = false;
    const onLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      setGpuError(true);
    };
    const onRestored = () => {
      contextLost = false;
      setGpuError(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", onLost, false);
    renderer.domElement.addEventListener("webglcontextrestored", onRestored, false);

    // 1. Studio Floor Grid + 3-Ring Stark-Tech Holographic Pedestal
    const floorGrid = new THREE.GridHelper(14, 28, 0x0ea5e9, 0x0b1628);
    floorGrid.position.y = 0.0;
    scene.add(floorGrid);

    const pedestalGroup = new THREE.Group();
    const ring1Mat = new THREE.MeshBasicMaterial({ color: 0x00d8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.78 });
    const ring2Mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.45 });
    const ring3Mat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.55 });

    const ring1 = new THREE.Mesh(new THREE.RingGeometry(1.18, 1.25, 48), ring1Mat);
    ring1.rotation.x = -Math.PI / 2;
    ring1.position.y = 0.02;

    const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.48, 1.52, 6, 1), ring2Mat);
    ring2.rotation.x = -Math.PI / 2;
    ring2.position.y = 0.03;

    const ring3 = new THREE.Mesh(new THREE.RingGeometry(0.84, 0.9, 32, 1, 0, Math.PI * 1.45), ring3Mat);
    ring3.rotation.x = -Math.PI / 2;
    ring3.position.y = 0.04;

    const coreGlowMat = new THREE.MeshBasicMaterial({ color: 0x00d8ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide });
    const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(1.18, 40), coreGlowMat);
    coreDisc.rotation.x = -Math.PI / 2;
    coreDisc.position.y = 0.015;

    // 3D Orbital Inspection Halo Rings (visible when 3D INSPECT is ON!)
    const inspectHaloMat = new THREE.MeshBasicMaterial({ color: 0x00d8ff, wireframe: true, transparent: true, opacity: 0.34 });
    const inspectHalo1 = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.014, 6, 48), inspectHaloMat);
    inspectHalo1.position.y = 1.55;
    inspectHalo1.rotation.x = Math.PI / 2.2;
    const inspectHalo2 = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.012, 6, 48), inspectHaloMat);
    inspectHalo2.position.y = 1.55;
    inspectHalo2.rotation.y = Math.PI / 4;
    inspectHalo1.visible = false;
    inspectHalo2.visible = false;

    pedestalGroup.add(coreDisc, ring1, ring2, ring3, inspectHalo1, inspectHalo2);
    scene.add(pedestalGroup);

    // 2. Shader-Lit Hero Plane + Ghost Dash Afterimages + Mirror Floor Reflection!
    const heroUniforms = {
      uMap: { value: null as THREE.Texture | null },
      uHasMap: { value: 0.0 },
      uTime: { value: 0.0 },
      uAccent: { value: new THREE.Color(engineStateRef.current.accentHex) },
      uSecondary: { value: new THREE.Color(engineStateRef.current.secondaryHex) },
      uReveal: { value: 0.0 },
      uHoloScan: { value: 0.0 },
      uFlash: { value: 0.0 },
      uDissolve: { value: 0.0 },
      uReflection: { value: 0.0 },
    };

    const heroMat = new THREE.ShaderMaterial({
      uniforms: heroUniforms,
      vertexShader: HERO_VERT,
      fragmentShader: HERO_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const reflectUniforms = THREE.UniformsUtils.clone(heroUniforms);
    reflectUniforms.uReflection.value = 1.0;
    const reflectMat = new THREE.ShaderMaterial({
      uniforms: reflectUniforms,
      vertexShader: HERO_VERT,
      fragmentShader: HERO_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const heroGeo = new THREE.PlaneGeometry(3.05, 3.05);
    const heroMesh = new THREE.Mesh(heroGeo, heroMat);
    heroMesh.position.set(0, 1.56, 0);
    scene.add(heroMesh);

    const reflectMesh = new THREE.Mesh(heroGeo, reflectMat);
    reflectMesh.scale.y = -0.68;
    reflectMesh.position.set(0, -1.04, 0);
    scene.add(reflectMesh);

    // Dual Dash Ghost Afterimage Planes (for Wind E Tailwind / Shadow teleport!)
    const ghostMat = new THREE.MeshBasicMaterial({
      map: null,
      color: 0x00d8ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ghost1 = new THREE.Mesh(heroGeo, ghostMat);
    const ghost2 = new THREE.Mesh(heroGeo, ghostMat);
    ghost1.visible = false;
    ghost2.visible = false;
    scene.add(ghost1, ghost2);

    // 3. Living Elemental Ambient Particle Field (160 GPU Points!)
    const PARTICLE_COUNT = 160;
    const pPositions = new Float32Array(PARTICLE_COUNT * 3);
    const pSeeds = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const a = (i / PARTICLE_COUNT) * Math.PI * 2;
      const r = 0.55 + (i % 13) * 0.14;
      pPositions[i * 3] = Math.cos(a) * r;
      pPositions[i * 3 + 1] = (i % 20) * 0.16;
      pPositions[i * 3 + 2] = Math.sin(a) * r;
      pSeeds[i * 3] = a;
      pSeeds[i * 3 + 1] = 0.55 + (i % 7) * 0.18;
      pSeeds[i * 3 + 2] = r;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0x00d8ff,
      size: 0.055,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    // 4. Pre-Allocated Bespoke 3D Elemental VFX Pool (Zero Per-Frame Allocations!)
    const vfxGroup = new THREE.Group();
    scene.add(vfxGroup);

    // 4a. Seismic Shockwave Walls & Ground Fissure Slabs (Breach / Raze / Brimstone / Tejo)
    const shockWalls: THREE.Mesh[] = [];
    const shockWallGeo = new THREE.PlaneGeometry(3.4, 1.35);
    const shockWallMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 5; i += 1) {
      const m = new THREE.Mesh(shockWallGeo, shockWallMat);
      m.visible = false;
      shockWalls.push(m);
      vfxGroup.add(m);
    }

    // 4b. 5 Sculpted 3D Crystalline Kunai / Wind Blades (Jett / Neon / Waylay / Harbor)
    const kunaiGroup = new THREE.Group();
    const kunaiMeshes: THREE.Mesh[] = [];
    const kunaiGeo = new THREE.OctahedronGeometry(0.14, 0);
    kunaiGeo.scale(0.38, 1.9, 0.38);
    const kunaiMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.95,
    });
    for (let i = 0; i < 5; i += 1) {
      const k = new THREE.Mesh(kunaiGeo, kunaiMat);
      kunaiMeshes.push(k);
      kunaiGroup.add(k);
    }
    kunaiGroup.visible = false;
    vfxGroup.add(kunaiGroup);

    // 4c. Volumetric Sonar Dome & Shadow Smoke Spheres (Recon / Shadow)
    const sonarDomeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.0,
    });
    const sonarDome = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 14), sonarDomeMat);
    sonarDome.position.y = 1.2;
    sonarDome.visible = false;
    vfxGroup.add(sonarDome);

    // 4d. 3 Twin-Helix Railgun / Hunter's Fury Laser Beams
    const laserBeams: THREE.Mesh[] = [];
    const laserGeo = new THREE.CylinderGeometry(0.06, 0.06, 9.5, 10);
    laserGeo.rotateZ(Math.PI / 2);
    const laserMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i += 1) {
      const lb = new THREE.Mesh(laserGeo, laserMat);
      lb.visible = false;
      laserBeams.push(lb);
      vfxGroup.add(lb);
    }

    // 4e. Expanding Base Shock Ring (used across Q / E / X bursts)
    const burstRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const burstRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 40), burstRingMat);
    burstRing.rotation.x = -Math.PI / 2;
    burstRing.position.y = 0.08;
    burstRing.visible = false;
    vfxGroup.add(burstRing);

    // Texture loader bridge (cache-busted with ?gl=1 so CORS never clashes with DOM <img>!)
    let currentTex: THREE.Texture | null = null;
    const loadPortraitUrl = (url: string, fallbackUrl: string, accent: string, secondary: string) => {
      heroUniforms.uAccent.value.set(accent);
      heroUniforms.uSecondary.value.set(secondary);
      reflectUniforms.uAccent.value.set(accent);
      reflectUniforms.uSecondary.value.set(secondary);
      ring1Mat.color.set(accent);
      ring2Mat.color.set(secondary);
      coreGlowMat.color.set(accent);
      pMat.color.set(accent);
      ghostMat.color.set(accent);
      shockWallMat.color.set(accent);
      sonarDomeMat.color.set(accent);
      laserMat.color.set(accent);

      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      let triedFallback = false;
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        currentTex?.dispose();
        currentTex = tex;
        heroUniforms.uMap.value = tex;
        heroUniforms.uHasMap.value = 1.0;
        reflectUniforms.uMap.value = tex;
        reflectUniforms.uHasMap.value = 1.0;
        ghostMat.map = tex;
        ghostMat.needsUpdate = true;
        engineStateRef.current.revealProgress = 0.0;
      };
      img.onerror = () => {
        if (!triedFallback && fallbackUrl) {
          triedFallback = true;
          img.src = `${fallbackUrl}?gl=2`;
        }
      };
      img.src = `${url}?gl=1`;
    };

    portraitTexRef.current = { setUrl: loadPortraitUrl };
    loadPortraitUrl(kit.fullPortrait, kit.faceCard, kit.accent, kit.secondaryAccent);

    // Interactive 3D Orbit Drag & Scroll Zoom (always live in 3D INSPECT, subtle mouse-parallax otherwise!)
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let hoverNormX = 0;
    let hoverNormY = 0;

    const onDown = (e: PointerEvent) => {
      if (!engineStateRef.current.inspect3D) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        hoverNormX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        hoverNormY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      }
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      engineStateRef.current.orbitTheta = Math.max(-1.05, Math.min(1.05, engineStateRef.current.orbitTheta - dx * 0.008));
      engineStateRef.current.orbitPhi = Math.max(-0.22, Math.min(0.62, engineStateRef.current.orbitPhi + dy * 0.006));
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      if (!engineStateRef.current.inspect3D) return;
      e.preventDefault();
      engineStateRef.current.orbitRadius = Math.max(3.2, Math.min(6.8, engineStateRef.current.orbitRadius + e.deltaY * 0.003));
    };

    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      if (contextLost) return;
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(mount);

    const clock = new THREE.Clock();
    const camSmooth = { theta: 0, phi: 0.14, radius: 5.25, lookY: 1.54 };
    let raf = 0;

    const animate = () => {
      raf = window.requestAnimationFrame(animate);
      if (contextLost || renderer.getContext().isContextLost()) return;

      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const st = engineStateRef.current;

      // Advance Walkout Laser Materialize (0 -> 1.08 over 0.65s)
      if (st.revealProgress < 1.08) {
        st.revealProgress = Math.min(1.08, st.revealProgress + dt * 1.75);
      }

      // Spin Stark-Tech Pedestal & 3D Inspect Halo Rings
      ring1.rotation.z = elapsed * 0.45;
      ring2.rotation.z = -elapsed * 0.32;
      ring3.rotation.z = elapsed * 0.85;
      inspectHalo1.visible = st.inspect3D;
      inspectHalo2.visible = st.inspect3D;
      if (st.inspect3D) {
        inspectHalo1.rotation.z = elapsed * 0.9;
        inspectHalo2.rotation.y = elapsed * 0.7;
        inspectHalo2.rotation.x = Math.sin(elapsed * 0.6) * 0.4;
      }

      // Animate Living Elemental Ambient Particles
      const posAttr = pGeo.getAttribute("position") as THREE.BufferAttribute;
      if (st.burstSlot && st.burstStart < 0) { st.burstStart = elapsed; }
      const burstAge = st.burstSlot ? elapsed - st.burstStart : 99;
      const burstActive = Boolean(st.burstSlot && burstAge >= 0 && burstAge < 2.25);
      const speedMult = burstActive ? 2.9 : 1.0;

      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        const a0 = pSeeds[i * 3];
        const spd = pSeeds[i * 3 + 1] * speedMult;
        const baseR = pSeeds[i * 3 + 2];
        const ang = a0 + elapsed * (st.archetype === "wind" ? 1.55 : 0.48) * (burstActive ? 2.0 : 1.0);
        const y = (posAttr.getY(i) + dt * spd * (st.archetype === "seismic" ? 1.3 : 0.72)) % 3.3;
        const rad = baseR + (burstActive ? Math.sin(burstAge * 4) * 0.45 : 0);
        posAttr.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad);
      }
      posAttr.needsUpdate = true;

      // Reset burst-only FX visibility each frame before applying active choreography
      ghost1.visible = false;
      ghost2.visible = false;
      kunaiGroup.visible = false;
      sonarDome.visible = false;
      burstRing.visible = false;
      shockWalls.forEach((m) => {
        m.visible = false;
      });
      laserBeams.forEach((m) => {
        m.visible = false;
      });

      let heroX = 0;
      let heroY = 1.56 + Math.sin(elapsed * 2.1) * 0.035;
      let heroZ = 0;
      let heroScale = 1.0;
      let flashVal = 0.0;
      let dissolveVal = 0.0;
      let holoOverride = st.holoBlueprint ? 1.0 : 0.0;
      let camShakeX = 0;
      let camShakeY = 0;
      let camBoostZ = 0;
      let lookBoostY = 0;

      if (burstActive && st.burstSlot) {
        const p = Math.min(1, burstAge / 2.2);
        const env = Math.sin(p * Math.PI);
        flashVal = Math.max(0, 1 - burstAge * 1.15);

        // Always fire base expanding shock-ring on Q / E / X
        burstRing.visible = true;
        burstRingMat.color.set(st.burstSlot === "X" ? st.secondaryHex : st.accentHex);
        burstRingMat.opacity = Math.max(0, (1 - p) * 0.85);
        const rSc = 0.55 + p * (st.burstSlot === "X" ? 3.8 : 2.5);
        burstRing.scale.set(rSc, rSc, 1);

        if (st.archetype === "seismic") {
          // BREACH / RAZE / BRIMSTONE / TEJO
          if (st.burstSlot === "Q") {
            // Blinding Flashpoint recoil + golden flash surge
            heroZ = -Math.sin(p * Math.PI) * 0.25;
            flashVal = Math.max(0, 1 - burstAge * 0.85);
            camShakeX = (Math.random() - 0.5) * 0.08 * env;
            camShakeY = (Math.random() - 0.5) * 0.08 * env;
          } else if (st.burstSlot === "E") {
            // Fault Line seismic slabs erupting forward along Z!
            shockWallMat.opacity = Math.max(0, (1 - p) * 0.72);
            for (let i = 0; i < 4; i += 1) {
              const sw = shockWalls[i];
              sw.visible = true;
              const wave = Math.max(0, p * 1.5 - i * 0.16);
              sw.position.set(0, 0.35 + Math.sin(Math.min(1, wave) * Math.PI) * 0.45, -0.4 + wave * 3.8);
              sw.scale.set(0.55 + i * 0.12, 0.65, 1);
            }
            camShakeY = Math.sin(elapsed * 42) * 0.09 * env;
          } else {
            // ROLLING THUNDER ULTIMATE: 5 Cascading Tectonic Walls + Broadcast Shake!
            shockWallMat.opacity = Math.max(0, (1 - p * 0.85) * 0.84);
            for (let i = 0; i < 5; i += 1) {
              const sw = shockWalls[i];
              sw.visible = true;
              const wave = Math.max(0, p * 1.65 - i * 0.14);
              sw.position.set(0, 0.75 + Math.sin(Math.min(1, wave) * Math.PI) * 0.4, -0.8 + wave * 4.8);
              sw.scale.set(0.85 + wave * 0.9, 1.05 + wave * 0.45, 1);
            }
            heroScale = 1.0 + env * 0.09;
            camShakeX = (Math.random() - 0.5) * 0.18 * env;
            camShakeY = (Math.random() - 0.5) * 0.18 * env;
            camBoostZ = -0.35 * env;
          }
        } else if (st.archetype === "wind") {
          // JETT / NEON / WAYLAY / HARBOR
          if (st.burstSlot === "Q") {
            // Updraft: smooth vertical elevation + camera tilts up so head NEVER clips!
            heroY += Math.sin(p * Math.PI) * 0.46;
            lookBoostY = Math.sin(p * Math.PI) * 0.32;
            camBoostZ = 0.42 * env;
          } else if (st.burstSlot === "E") {
            // Tailwind: High-speed lateral dash with Dual Cyan Ghost Afterimages!
            const dash = Math.sin(p * Math.PI * 2) * Math.exp(-p * 1.4) * 1.15;
            heroX = dash;
            ghost1.visible = true;
            ghost2.visible = true;
            ghostMat.opacity = 0.42 * env;
            ghost1.position.set(dash * 0.48, heroY, -0.14);
            ghost2.position.set(dash * 0.12, heroY, -0.28);
          } else {
            // BLADE STORM ULTIMATE: 5 Crystalline 3D Kunai Orbiting & Launching Forward!
            kunaiGroup.visible = true;
            heroY += env * 0.2;
            camBoostZ = -0.3 * env;
            for (let i = 0; i < 5; i += 1) {
              const k = kunaiMeshes[i];
              const a = elapsed * 5.2 + (i / 5) * Math.PI * 2;
              const launch = Math.max(0, (p - 0.52) / 0.48);
              k.position.set(
                Math.cos(a) * (1.15 - launch * 0.4),
                1.65 + Math.sin(a * 2) * 0.25,
                Math.sin(a) * 0.85 + launch * 4.2,
              );
              k.rotation.set(launch * 1.5, a, 0.35);
            }
          }
        } else if (st.archetype === "shadow") {
          // OMEN / ASTRA / CLOVE / FADE / YORU / ISO / REYNA
          if (st.burstSlot === "X") {
            // Shadow Teleport: Dissolve out -> vanish -> snap closer in eclipse!
            dissolveVal = p < 0.48 ? Math.sin((p / 0.48) * Math.PI) : 0;
            heroZ = p >= 0.48 ? Math.sin(((p - 0.48) / 0.52) * Math.PI) * 0.85 : 0;
            sonarDome.visible = true;
            sonarDomeMat.opacity = env * 0.52;
            const sc = 0.75 + p * 2.4;
            sonarDome.scale.set(sc, sc, sc);
            camBoostZ = -0.45 * env;
          } else {
            sonarDome.visible = true;
            sonarDomeMat.opacity = env * 0.42;
            const sc = 0.55 + p * 1.95;
            sonarDome.scale.set(sc, sc, sc);
            dissolveVal = env * 0.38;
          }
        } else {
          // RECON / TECH (SOVA / KAYO / CYPHER / KILLJOY / VIPER / VYSE / GEKKO / CHAMBER / SAGE)
          if (st.burstSlot === "E" || st.burstSlot === "Q") {
            sonarDome.visible = true;
            sonarDomeMat.opacity = Math.max(0, (1 - p) * 0.65);
            const sc = 0.35 + p * 3.4;
            sonarDome.scale.set(sc, sc, sc);
            holoOverride = Math.max(holoOverride, env * 0.92);
          } else {
            // HUNTER'S FURY / NULL/CMD: 3 Blinding Twin-Helix Laser Beams Across the Stage!
            laserMat.opacity = Math.max(0, Math.sin(p * Math.PI) * 0.92);
            for (let i = 0; i < 3; i += 1) {
              const lb = laserBeams[i];
              lb.visible = true;
              lb.position.set(0, 1.25 + (i - 1) * 0.48, 0.35 + i * 0.15);
              lb.rotation.z = (i - 1) * 0.08 + Math.sin(elapsed * 20 + i) * 0.03;
              const pulse = 0.7 + Math.sin(elapsed * 36 + i) * 0.45;
              lb.scale.set(1, pulse, pulse);
            }
            camShakeX = (Math.random() - 0.5) * 0.14 * env;
            camShakeY = (Math.random() - 0.5) * 0.14 * env;
            holoOverride = Math.max(holoOverride, env * 0.45);
          }
        }
      }

      // Apply Hero transforms & shader uniforms
      heroMesh.position.set(heroX, heroY, heroZ);
      heroMesh.scale.set(heroScale, heroScale, 1);
      reflectMesh.position.set(heroX, -1.04 - (heroY - 1.56) * 0.65, heroZ);
      reflectMesh.scale.set(heroScale, -0.68 * heroScale, 1);

      heroUniforms.uTime.value = elapsed;
      heroUniforms.uReveal.value = st.revealProgress;
      heroUniforms.uHoloScan.value = holoOverride;
      heroUniforms.uFlash.value = flashVal;
      heroUniforms.uDissolve.value = dissolveVal;

      reflectUniforms.uTime.value = elapsed;
      reflectUniforms.uReveal.value = st.revealProgress;
      reflectUniforms.uHoloScan.value = holoOverride;
      reflectUniforms.uFlash.value = flashVal;
      reflectUniforms.uDissolve.value = dissolveVal;

      // Smooth Broadcast Camera (Orbit in 3D INSPECT, Living Subtle Parallax in Stage Mode)
      const targetTheta = st.inspect3D ? st.orbitTheta : hoverNormX * 0.22 + Math.sin(elapsed * 0.45) * 0.07;
      const targetPhi = st.inspect3D ? st.orbitPhi : 0.14 - hoverNormY * 0.08;
      const targetRadius = (st.inspect3D ? st.orbitRadius : 5.25) + camBoostZ;
      const targetLookY = 1.54 + lookBoostY;

      camSmooth.theta += (targetTheta - camSmooth.theta) * 0.09;
      camSmooth.phi += (targetPhi - camSmooth.phi) * 0.09;
      camSmooth.radius += (targetRadius - camSmooth.radius) * 0.09;
      camSmooth.lookY += (targetLookY - camSmooth.lookY) * 0.09;

      camera.position.set(
        Math.sin(camSmooth.theta) * camSmooth.radius + camShakeX,
        1.72 + Math.sin(camSmooth.phi) * 2.1 + camShakeY,
        Math.cos(camSmooth.theta) * camSmooth.radius,
      );
      camera.lookAt(camShakeX * 0.4, camSmooth.lookY, 0);

      // Keep hero billboard slightly angled toward camera during extreme 3D orbits while preserving 3D depth feel
      heroMesh.rotation.y = camSmooth.theta * 0.48;
      reflectMesh.rotation.y = camSmooth.theta * 0.48;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onRestored);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      portraitTexRef.current = null;
      currentTex?.dispose();
      heroGeo.dispose();
      heroMat.dispose();
      reflectMat.dispose();
      ghostMat.dispose();
      pGeo.dispose();
      pMat.dispose();
      shockWallGeo.dispose();
      shockWallMat.dispose();
      kunaiGeo.dispose();
      kunaiMat.dispose();
      sonarDomeMat.dispose();
      laserGeo.dispose();
      laserMat.dispose();
      burstRingMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function triggerKitAbility(ab: AgentKitAbility) {
    setSelectedAbility(ab);
    setActiveBurst({
      slot: ab.key,
      name: ab.name,
      callout: ab.key === "X" ? kit.ultCallout : `${kit.agentName.toUpperCase()} // ${ab.name.toUpperCase()}`,
    });
    engineStateRef.current.burstSlot = ab.key;
    engineStateRef.current.burstStart = performance.now() > 0 ? 0 : 0; // synced via clock below
    // Trigger immediately on next animation frame using current elapsed clock offset
    playStageAbilitySfx(kit.archetype, ab.key);
  }

  // Sync burstStart cleanly against the WebGL clock whenever activeBurst changes
  const burstNonceRef = useRef(0);
  function handleAbilityClick(ab: AgentKitAbility) {
    burstNonceRef.current += 1;
    const nonce = burstNonceRef.current;
    setSelectedAbility(ab);
    setActiveBurst({
      slot: ab.key,
      name: ab.name,
      callout: ab.key === "X" ? kit.ultCallout : `${kit.agentName.toUpperCase()} // ${ab.name.toUpperCase()}`,
    });
    // Use WebGL clock parity: store negative sentinel or direct elapsed sync
    engineStateRef.current.burstSlot = ab.key;
    engineStateRef.current.burstStart = -1;
    playStageAbilitySfx(kit.archetype, ab.key);
    window.setTimeout(() => {
      if (burstNonceRef.current === nonce) {
        setActiveBurst(null);
      }
    }, ab.key === "X" ? 2350 : 1850);
  }

  // Patch sentinel burstStart sync seamlessly inside an effect-free ref check:
  // Wait — let's make burstStart track performance.now() directly inside a ref!
  void triggerKitAbility;

  return (
    <div
      className={`hero-stage-3d-shell${inspect3D ? " inspect-active" : ""}${activeBurst?.slot === "X" ? " ult-shake" : ""}`}
      style={{ "--stage-accent": kit.accent } as React.CSSProperties}
    >
      {/* Layer 1: Giant Kinetic Riot Background Emblem + Vertical Typography */}
      <div aria-hidden="true" className="hero-stage-backdrop">
        <img alt="" className="hero-stage-bg-svg" referrerPolicy="no-referrer" src={kit.backgroundUrl} />
        <div className="hero-stage-giant-word">{kit.agentName.toUpperCase()}</div>
        <div className="hero-stage-pro-ribbon">
          {teamName.toUpperCase()} // {playerName.toUpperCase()} &middot; {kit.role.toUpperCase()}
        </div>
      </div>

      {/* Layer 2: Dedicated 60fps Three.js GLSL Hologram Studio */}
      <div className="hero-stage-webgl-mount" ref={mountRef} />

      {gpuError && (
        <div className="hero-stage-fallback">
          <img alt={kit.agentName} referrerPolicy="no-referrer" src={kit.fullPortrait} />
        </div>
      )}

      {/* Layer 3: Broadcast ULTIMATE / ABILITY Kinetic Slash Banner */}
      {activeBurst && (
        <div
          className={`hero-ult-slash-banner slot-${activeBurst.slot.toLowerCase()}`}
          style={{ borderColor: kit.accent, boxShadow: `0 0 36px ${kit.accent}88` }}
        >
          <span className="hero-ult-tag" style={{ background: kit.accent }}>
            {activeBurst.slot === "X" ? "ULTIMATE ACTIVATED" : `ABILITY [${activeBurst.slot}]`}
          </span>
          <strong>{activeBurst.callout}</strong>
          <small>{activeBurst.name.toUpperCase()}</small>
        </div>
      )}

      {/* Layer 4: Interactive 3D INSPECT Anatomical & Loadout Telemetry Pins */}
      {inspect3D && (
        <div aria-label="3D Holographic Inspection Pins" className="hero-inspect-pins">
          <div className="hero-pin pin-tl" style={{ borderLeftColor: kit.accent }}>
            <span className="pin-k">OPENING IMPACT</span>
            <strong>{openingKills} FIRST BLOODS</strong>
            <small>{roundsPlayed} VERIFIED SQLITE ROUNDS</small>
          </div>
          <div className="hero-pin pin-tr" style={{ borderLeftColor: "#10B981" }}>
            <span className="pin-k">COMBAT EFFICIENCY</span>
            <strong>{kdRatio.toFixed(2)} K/D RATIO</strong>
            <small>{kit.agentName.toUpperCase()} // {kit.role.toUpperCase()}</small>
          </div>
          <div className="hero-pin pin-bl" style={{ borderLeftColor: "#FBBF24" }}>
            <span className="pin-k">SIGNATURE LOADOUT</span>
            <div className="pin-weapon-row">
              {weaponIcon && <img alt={primaryWeapon} referrerPolicy="no-referrer" src={weaponIcon} />}
              <strong>{(primaryWeapon || "VANDAL").toUpperCase()}</strong>
            </div>
          </div>
          <div className="hero-pin pin-br" style={{ borderLeftColor: "#38BDF8" }}>
            <span className="pin-k">TACTICAL HABIT</span>
            <strong>{kit.abilities[1].name.toUpperCase()}</strong>
            <small>{topAbilityNote || kit.abilities[1].tacticalNote}</small>
          </div>

          <div className="hero-inspect-controls">
            <span className="hero-inspect-hint">DRAG TO ORBIT 360&deg; &middot; SCROLL TO ZOOM</span>
            <button
              className={`hero-holo-btn${holoBlueprint ? " active" : ""}`}
              onClick={() => {
                setHoloBlueprint((v) => !v);
                playStageAbilitySfx(kit.archetype, "inspect");
              }}
              type="button"
            >
              {holoBlueprint ? "\u2726 HOLO BLUEPRINT ON" : "\u2726 HOLO BLUEPRINT"}
            </button>
          </div>
        </div>
      )}

      {/* Layer 5: Sleek Riot Tactical Kit Detail Card (on Q / E / X click) */}
      {selectedAbility && (
        <div className="hero-kit-detail-card" style={{ borderTopColor: kit.accent }}>
          <img alt={selectedAbility.name} className="hero-kit-detail-icon" referrerPolicy="no-referrer" src={selectedAbility.icon} />
          <div className="hero-kit-detail-copy">
            <div className="hero-kit-detail-head">
              <span className="hero-kit-key" style={{ background: kit.accent }}>{selectedAbility.key}</span>
              <strong>{selectedAbility.name.toUpperCase()}</strong>
              <span className="hero-kit-charges">
                {Array.from({ length: Math.min(4, selectedAbility.charges) }, (_, idx) => (
                  <i key={idx} style={{ background: kit.accent }} />
                ))}
              </span>
            </div>
            <p>{selectedAbility.desc}</p>
            <small style={{ color: kit.accent }}>VCT PRO NOTE: {selectedAbility.tacticalNote}</small>
          </div>
          <button aria-label="Close ability card" className="hero-kit-close" onClick={() => setSelectedAbility(null)} type="button">
            &#10005;
          </button>
        </div>
      )}

      {/* Layer 6: Authentic 28-Agent Riot Ability Dock (Q / E / X / 3D INSPECT) */}
      <div className="hero-stage-dock">
        {kit.abilities.map((ab) => {
          const isAct = activeBurst?.slot === ab.key || selectedAbility?.key === ab.key;
          return (
            <button
              className={`hero-dock-btn${ab.key === "X" ? " is-ult" : ""}${isAct ? " active" : ""}`}
              key={`${kit.agentKey}-${ab.key}`}
              onClick={() => handleAbilityClick(ab)}
              style={isAct ? { borderColor: kit.accent, boxShadow: `0 0 18px ${kit.accent}66` } : undefined}
              type="button"
            >
              <span className="hero-dock-key" style={{ color: ab.key === "X" ? "#FBBF24" : kit.accent }}>{ab.key}</span>
              <img alt={ab.name} className="hero-dock-icon" referrerPolicy="no-referrer" src={ab.icon} />
              <span className="hero-dock-name">{ab.name.toUpperCase()}</span>
            </button>
          );
        })}

        <button
          className={`hero-dock-btn is-3d${inspect3D ? " active" : ""}`}
          onClick={() => {
            setInspect3D((v) => !v);
            playStageAbilitySfx(kit.archetype, "inspect");
          }}
          type="button"
        >
          <span className="hero-dock-key">3D</span>
          <span className="hero-dock-name">{inspect3D ? "EXIT 3D" : "INSPECT"}</span>
        </button>
      </div>
    </div>
  );
}