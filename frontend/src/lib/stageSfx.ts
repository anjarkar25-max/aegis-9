import type { StageArchetype } from "@/lib/agentKits";

let sharedCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  if (sharedCtx.state === "suspended") {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playNoiseBurst(ctx: AudioContext, duration: number, filterFreqStart: number, filterFreqEnd: number, gainPeak: number) {
  const len = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.42));
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(filterFreqStart, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreqEnd), ctx.currentTime + duration);
  filter.Q.value = 1.6;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(gainPeak, ctx.currentTime + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + duration);

  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start();
}

export function playStageAbilitySfx(archetype: StageArchetype, slot: "Q" | "E" | "X" | "walkout" | "inspect") {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  if (slot === "walkout") {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.24);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.06, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.34);
    return;
  }

  if (slot === "inspect") {
    [440, 660].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      g.gain.setValueAtTime(0.05, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.16);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.18);
    });
    return;
  }

  if (archetype === "seismic") {
    // Sub-bass tectonic slam + rock rumble
    const sub = ctx.createOscillator();
    const g = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(slot === "X" ? 135 : 105, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + (slot === "X" ? 0.85 : 0.45));
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(slot === "X" ? 0.24 : 0.15, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + (slot === "X" ? 0.9 : 0.5));
    sub.connect(g).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.95);
    playNoiseBurst(ctx, slot === "X" ? 0.95 : 0.42, 420, 95, slot === "X" ? 0.18 : 0.11);
  } else if (archetype === "wind") {
    // High-velocity wind slice + crystalline Blade Storm triad
    playNoiseBurst(ctx, slot === "X" ? 0.72 : 0.36, 900, 3200, 0.14);
    const notes = slot === "X" ? [880, 1174, 1568, 2093] : [660, 987];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      g.gain.setValueAtTime(0.06, now + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.38);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.4);
    });
  } else if (archetype === "shadow") {
    // Deep detuned void warp + ghostly shimmer
    [92, 95.5].forEach((f) => {
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(slot === "X" ? 42 : 64, now + 0.7);
      filt.type = "lowpass";
      filt.frequency.setValueAtTime(680, now);
      filt.frequency.exponentialRampToValueAtTime(140, now + 0.7);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
      osc.connect(filt).connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.78);
    });
    playNoiseBurst(ctx, 0.5, 620, 210, 0.08);
  } else {
    // Recon / Tech: crisp sonar ping or railgun surge
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = slot === "X" ? "sawtooth" : "sine";
    osc.frequency.setValueAtTime(slot === "X" ? 310 : 780, now);
    osc.frequency.exponentialRampToValueAtTime(slot === "X" ? 960 : 1420, now + (slot === "X" ? 0.55 : 0.25));
    g.gain.setValueAtTime(slot === "X" ? 0.12 : 0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (slot === "X" ? 0.65 : 0.35));
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.7);
    if (slot === "X") {
      playNoiseBurst(ctx, 0.6, 2200, 520, 0.12);
    }
  }
}