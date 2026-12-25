"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

interface Stage3DBackdropProps {
  accentHex: string;
  secondaryHex: string;
  versusMode: boolean;
  challengerHex?: string;
  burstToken: number;
  ultActive: boolean;
  mouseNorm: { x: number; y: number };
}

function createHexFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#050912";
    ctx.fillRect(0, 0, 512, 512);

    // Subtle brushed dark floor variation
    const grad = ctx.createRadialGradient(256, 256, 20, 256, 256, 360);
    grad.addColorStop(0, "#0c1729");
    grad.addColorStop(1, "#04070f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Architectural hexagonal grid
    ctx.strokeStyle = "rgba(56, 189, 248, 0.17)";
    ctx.lineWidth = 1.25;
    const r = 28;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);

    for (let row = -1; row < 14; row += 1) {
      for (let col = -1; col < 14; col += 1) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        ctx.beginPath();
        for (let i = 0; i < 6; i += 1) {
          const ang = (Math.PI / 3) * i;
          const px = cx + r * Math.cos(ang);
          const py = cy + r * Math.sin(ang);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBeamAlphaTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.22, "rgba(255,255,255,0.42)");
    g.addColorStop(0.75, "rgba(255,255,255,0.16)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
  }
  return new THREE.CanvasTexture(c);
}

function buildPedestal(accent: THREE.Color): {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  coreDisc: THREE.Mesh;
  ringMats: THREE.MeshBasicMaterial[];
} {
  const group = new THREE.Group();

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 2.05, 0.16, 48),
    new THREE.MeshStandardMaterial({
      color: 0x09111f,
      metalness: 0.78,
      roughness: 0.28,
    }),
  );
  plinth.position.y = 0.08;
  group.add(plinth);

  const outerMat = new THREE.MeshBasicMaterial({
    color: accent.clone(),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(1.86, 1.98, 48, 1, 0, Math.PI * 1.65), outerMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.17;
  group.add(outerRing);

  const innerMat = new THREE.MeshBasicMaterial({
    color: accent.clone(),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.58,
  });
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(1.36, 1.44, 48, 1, 0, Math.PI * 1.3), innerMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.175;
  group.add(innerRing);

  const coreMat = new THREE.MeshBasicMaterial({
    color: accent.clone(),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(1.55, 48), coreMat);
  coreDisc.rotation.x = -Math.PI / 2;
  coreDisc.position.y = 0.172;
  group.add(coreDisc);

  return { group, outerRing, innerRing, coreDisc, ringMats: [outerMat, innerMat, coreMat] };
}

export default function Stage3DBackdrop({
  accentHex,
  secondaryHex,
  versusMode,
  challengerHex = "#FF4655",
  burstToken,
  ultActive,
  mouseNorm,
}: Stage3DBackdropProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const liveRef = useRef({
    accent: new THREE.Color(accentHex || "#00AEEF"),
    secondary: new THREE.Color(secondaryHex || "#38BDF8"),
    challenger: new THREE.Color(challengerHex || "#FF4655"),
    versusMode,
    burstToken,
    ultActive,
    mouseNorm,
  });

  useEffect(() => {
    liveRef.current.accent.set(accentHex || "#00AEEF");
    liveRef.current.secondary.set(secondaryHex || "#38BDF8");
    liveRef.current.challenger.set(challengerHex || "#FF4655");
    liveRef.current.versusMode = versusMode;
    liveRef.current.burstToken = burstToken;
    liveRef.current.ultActive = ultActive;
    liveRef.current.mouseNorm = mouseNorm;
  }, [accentHex, secondaryHex, challengerHex, versusMode, burstToken, ultActive, mouseNorm]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const w0 = Math.max(1, mount.clientWidth);
    const h0 = Math.max(1, mount.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#04070f");
    scene.fog = new THREE.FogExp2("#04070f", 0.048);

    const camera = new THREE.PerspectiveCamera(42, w0 / h0, 0.1, 100);
    camera.position.set(0, 2.35, 8.8);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w0, h0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);

    // Stage Lights
    scene.add(new THREE.HemisphereLight(0xaadfff, 0x050914, 0.72));
    const mainLight = new THREE.PointLight(0x00aeef, 18, 22, 1.5);
    mainLight.position.set(0, 5.2, 2.5);
    scene.add(mainLight);

    const rimLeft = new THREE.PointLight(0x00aeef, 14, 24, 1.4);
    rimLeft.position.set(-5.8, 3.6, -2.5);
    scene.add(rimLeft);

    const rimRight = new THREE.PointLight(0xff4655, 11, 24, 1.4);
    rimRight.position.set(5.8, 3.6, -2.5);
    scene.add(rimRight);

    // Reflective Hexagonal Championship Floor
    const floorTex = createHexFloorTexture();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 42),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        metalness: 0.78,
        roughness: 0.28,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    scene.add(floor);

    // 6 Angled Architectural VCT Champions Monoliths in Background
    const monolithMats: THREE.MeshBasicMaterial[] = [];
    const monolithX = [-7.2, -4.7, -2.5, 2.5, 4.7, 7.2];
    monolithX.forEach((mx, idx) => {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 7.2, 0.35),
        new THREE.MeshStandardMaterial({ color: 0x0a1324, metalness: 0.7, roughness: 0.35 }),
      );
      const stripMat = new THREE.MeshBasicMaterial({
        color: idx < 3 ? 0x00aeef : 0x38bdf8,
        transparent: true,
        opacity: 0.85,
      });
      monolithMats.push(stripMat);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 6.8, 0.38), stripMat);
      grp.add(body, strip);
      grp.position.set(mx, 3.3, -5.8 - Math.abs(mx) * 0.25);
      grp.rotation.y = -mx * 0.06;
      grp.rotation.z = mx < 0 ? 0.07 : -0.07;
      scene.add(grp);
    });

    // Volumetric Stadium Spotlight Cones
    const beamAlpha = createBeamAlphaTexture();
    const beamMatLeft = new THREE.MeshBasicMaterial({
      color: 0x00aeef,
      alphaMap: beamAlpha,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 2.6, 11, 24, 1, true), beamMatLeft);
    beamLeft.position.set(0, 5.2, -0.6);
    scene.add(beamLeft);

    const beamMatRight = new THREE.MeshBasicMaterial({
      color: 0xff4655,
      alphaMap: beamAlpha,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamRight = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 2.5, 11, 24, 1, true), beamMatRight);
    beamRight.position.set(3.2, 5.2, -0.6);
    scene.add(beamRight);

    // Primary & Challenger 3D Holographic Pedestals
    const pedA = buildPedestal(liveRef.current.accent);
    pedA.group.position.set(0, 0, 0);
    scene.add(pedA.group);

    const pedB = buildPedestal(liveRef.current.challenger);
    pedB.group.position.set(3.25, 0, 0);
    pedB.group.visible = false;
    scene.add(pedB.group);

    // Versus Diagonal Floor Energy Rift (visible only in 1v1 mode)
    const riftMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const vsRift = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 11), riftMat);
    vsRift.rotation.x = -Math.PI / 2;
    vsRift.rotation.z = 0.22;
    vsRift.position.set(0, 0.03, -0.4);
    vsRift.visible = false;
    scene.add(vsRift);

    // Floating 3D Orbital Energy Ribbons around Primary Pedestal
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const orbitRibbonA = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.018, 8, 64, Math.PI * 1.4), ribbonMat);
    orbitRibbonA.position.y = 1.65;
    orbitRibbonA.rotation.x = Math.PI * 0.44;
    scene.add(orbitRibbonA);

    const orbitRibbonB = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.015, 8, 64, Math.PI * 1.15), ribbonMat);
    orbitRibbonB.position.y = 2.65;
    orbitRibbonB.rotation.x = Math.PI * 0.56;
    scene.add(orbitRibbonB);

    // 220 Floating 3D Radiant Embers
    const emberCount = 220;
    const emberPositions = new Float32Array(emberCount * 3);
    const emberSpeeds = new Float32Array(emberCount);
    for (let i = 0; i < emberCount; i += 1) {
      emberPositions[i * 3] = (Math.random() - 0.5) * 16;
      emberPositions[i * 3 + 1] = Math.random() * 6.5;
      emberPositions[i * 3 + 2] = (Math.random() - 0.5) * 11;
      emberSpeeds[i] = 0.35 + Math.random() * 0.95;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPositions, 3));
    const emberMat = new THREE.PointsMaterial({
      color: 0x38bdf8,
      size: 0.085,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const embers = new THREE.Points(emberGeo, emberMat);
    scene.add(embers);

    // Shockwave Ring Pool for Ability Casts
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0x7ee0ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.22, 56), shockMat);
    shockRing.rotation.x = -Math.PI / 2;
    shockRing.position.y = 0.19;
    scene.add(shockRing);

    const onResize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    const curAccent = liveRef.current.accent.clone();
    const curSecondary = liveRef.current.secondary.clone();
    const curChallenger = liveRef.current.challenger.clone();
    let seenBurst = liveRef.current.burstToken;
    let shockLife = 0;
    let raf = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      raf = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const live = liveRef.current;

      // Trigger expanding 3D floor shockwave when ability/player changes
      if (live.burstToken !== seenBurst) {
        seenBurst = live.burstToken;
        shockLife = 1.0;
      }

      // Smoothly lerp all stage lights & holographic colors
      curAccent.lerp(live.accent, 0.08);
      curSecondary.lerp(live.secondary, 0.08);
      curChallenger.lerp(live.challenger, 0.08);

      mainLight.color.copy(curAccent);
      mainLight.intensity = live.ultActive ? 28 + Math.sin(elapsed * 8) * 5 : 18 + shockLife * 14;
      rimLeft.color.copy(curAccent);
      rimRight.color.copy(live.versusMode ? curChallenger : curSecondary);
      beamMatLeft.color.copy(curAccent);
      beamMatRight.color.copy(curChallenger);
      ribbonMat.color.copy(curSecondary);
      emberMat.color.copy(curAccent);
      shockMat.color.copy(curSecondary);

      pedA.ringMats.forEach((m) => m.color.copy(curAccent));
      pedB.ringMats.forEach((m) => m.color.copy(curChallenger));

      monolithMats.forEach((m, idx) => {
        m.color.copy(live.versusMode && idx >= 3 ? curChallenger : curAccent);
      });

      // Solo vs 1V1 Stage Geometry Positions
      const targetPedAX = live.versusMode ? -3.25 : 0;
      pedA.group.position.x += (targetPedAX - pedA.group.position.x) * 0.1;
      beamLeft.position.x = pedA.group.position.x;
      beamMatLeft.opacity += ((live.ultActive ? 0.38 : 0.24) - beamMatLeft.opacity) * 0.08;

      pedB.group.visible = live.versusMode;
      vsRift.visible = live.versusMode;
      beamMatRight.opacity += ((live.versusMode ? 0.24 : 0) - beamMatRight.opacity) * 0.1;

      // Pedestal & Orbital Ribbon Rotation
      const spinMult = live.ultActive ? 2.8 : 1.0 + shockLife * 2.2;
      pedA.outerRing.rotation.z += dt * 0.45 * spinMult;
      pedA.innerRing.rotation.z -= dt * 0.72 * spinMult;
      pedB.outerRing.rotation.z -= dt * 0.45;
      pedB.innerRing.rotation.z += dt * 0.72;

      orbitRibbonA.position.x = pedA.group.position.x;
      orbitRibbonB.position.x = pedA.group.position.x;
      orbitRibbonA.visible = !live.versusMode;
      orbitRibbonB.visible = !live.versusMode;
      orbitRibbonA.rotation.z = elapsed * 0.65 * spinMult;
      orbitRibbonB.rotation.z = -elapsed * 0.85 * spinMult;
      orbitRibbonA.position.y = 1.55 + Math.sin(elapsed * 1.8) * 0.18;
      orbitRibbonB.position.y = 2.65 + Math.cos(elapsed * 1.6) * 0.18;

      // Expanding Ability Shockwave Ring
      if (shockLife > 0) {
        shockLife = Math.max(0, shockLife - dt * 1.45);
        const prog = 1 - shockLife;
        const sc = 0.8 + prog * 4.4;
        shockRing.position.x = pedA.group.position.x;
        shockRing.scale.set(sc, sc, 1);
        shockMat.opacity = shockLife * 0.9;
      } else {
        shockMat.opacity = 0;
      }

      // Rising 3D Embers
      const posAttr = emberGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < emberCount; i += 1) {
        let y = posAttr.getY(i) + dt * emberSpeeds[i] * (live.ultActive ? 2.4 : 1.0);
        if (y > 6.8) y = 0.1;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
      embers.rotation.y = elapsed * 0.04;

      // Heroic Broadcast Camera Sway + Mouse Parallax + Ult Push-In
      const targetCamX = live.mouseNorm.x * 0.85 + Math.sin(elapsed * 0.45) * 0.22;
      const targetCamY = (live.versusMode ? 2.45 : 2.25) - live.mouseNorm.y * 0.35;
      const targetCamZ = live.versusMode ? 10.6 : live.ultActive ? 7.6 : 8.8;
      camera.position.x += (targetCamX - camera.position.x) * 0.06;
      camera.position.y += (targetCamY - camera.position.y) * 0.06;
      camera.position.z += (targetCamZ - camera.position.z) * 0.06;
      camera.lookAt(0, 1.85, 0);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      floorTex.dispose();
      beamAlpha.dispose();
      emberGeo.dispose();
      emberMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      ref={mountRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        zIndex: 0,
        pointerEvents: "none",
      }}
    />
  );
}