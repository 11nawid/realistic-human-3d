import { tearFilmAfterBlink } from './head/eyeDetail.ts';
import { mouthLayers } from './mouth';
import { cheekWidth, chinHeight, skinMask, skinProfile } from './skin/anatomy';
import { contactPatch } from './skin/contact';
import { createCheekField, reliefStride } from './skin/cheekField';
import { createLiveSkin } from './skin/liveSkin';
import { createCpuSkin } from './skin/cpuSkin';
import { vestibule } from './nasalVestibule';
import { nasalProbeLimit, nasalProbeRadius, nasalProbeRig, nasalProbeStep, nostrilAxis, nostrilCenterX } from './nasalProbe';
import { nasalActivation, nasalInfluence, upperLipTension } from './nasalAnatomy';
import { clamp, fbm2D, hash2D, lerp, smoothstep } from '../math';
import type { ArtworkRenderer, PointerState } from '../types';

interface EyeGeom {
  cx: number;
  cy: number;
  halfW: number;
  upperH: number;
  lowerH: number;
}

interface UpperLashDef {
  f: number;
  row: number; // 0 = rear margin, 1 = mid, 2 = front skin row
  nx: number;
  lenScale: number;
  baseSpread: number;
  curl: number;
  clumpBias: number;
  rootWidthScale: number;
  tone: number;
  alpha: number;
  highlight: boolean;
  seed1: number;
  seed2: number;
}

interface LowerLashDef {
  f: number;
  nx: number;
  lenScale: number;
  spread: number;
  curl: number;
  clumpBias: number;
  rootWidthScale: number;
  tone: number;
  alpha: number;
  highlight: boolean;
  seed1: number;
  seed2: number;
}

interface LiveBrowHair {
  u: number;
  v: number;
  bxRel: number; // relative to eyeCX in units
  byRel: number; // relative to eyeCY in units
  baseAng: number;
  lenScale: number;
  curve: number;
  rootHalfWScale: number;
  tone: number;
  alpha: number;
  sheen: boolean;
  isStray: boolean;
  seed: number;
  veil: number;
}

interface LiveVellusHair {
  bxRel: number;
  byRel: number;
  baseAng: number;
  lenScale: number;
  curve: number;
  tone: number;
  alpha: number;
  isLight: boolean;
  zone: number; // 0 = temple/upper cheek, 1 = glabella/bridge, 2 = infraorbital/cheek
  seed: number;
  veil: number;
}

/**
 * Fast continuous-tone value noise in [0, 1] for razor-sharp, blazing-fast skin pores.
 */
function fastValNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Anatomically faithful human upper eyelid curve (meets lowerLidY exactly at ±1). */
function upperLidY(nx: number, g: EyeGeom, openAmt: number, gazeY = 0): number {
  const t = clamp(nx, -1, 1);
  const s = (t + 1) * 0.5;
  const endFade = Math.sin(s * Math.PI);
  const peakShift = Math.pow(s, 0.8);
  const arch = Math.pow(Math.sin(peakShift * Math.PI), 0.86);
  const medialDip = Math.exp(-Math.pow((t + 0.9) / 0.14, 2)) * g.lowerH * 0.09;
  const cornerBase = lerp(g.upperH * 0.17, -g.upperH * 0.02, smoothstep(-1.0, -0.45, t));
  const lift = gazeY * g.upperH * 0.23 * endFade;
  const openY =
    cornerBase - g.upperH * arch + medialDip + lift + g.upperH * endFade * 0.025 * Math.sin(8 * t + 0.3);
  const closedY = cornerBase + g.lowerH * 0.2 * (1 - t * t);
  return lerp(closedY, openY, openAmt);
}

/** Anatomically faithful human lower eyelid curve (with subtle live squint push-up!). */
function lowerLidY(nx: number, g: EyeGeom, openAmt: number, lowerLift = 0): number {
  const t = clamp(nx, -1, 1);
  const s = (t + 1) * 0.5;
  const endFade = Math.sin(s * Math.PI);
  const peakShift = Math.pow(s, 1.15);
  const dip = Math.pow(Math.sin(peakShift * Math.PI), 0.84);
  const medialLake = Math.exp(-Math.pow((t + 0.86) / 0.15, 2)) * g.lowerH * 0.11;
  const cornerBase = lerp(g.upperH * 0.17, -g.upperH * 0.02, smoothstep(-1.0, -0.45, t));
  const openY =
    cornerBase +
    g.lowerH * dip * (1 - lowerLift * 0.34 * endFade) +
    medialLake * 0.94 +
    g.lowerH * 0.042 * Math.sin(7 * t) * endFade;
  const closedY = cornerBase + g.lowerH * 0.2 * (1 - t * t);
  return lerp(closedY, openY, openAmt);
}

/** Appends a genuinely tapered organic hair strand to the current path for fast batched fills. */
function addTaperedHairToPath(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  cpx: number,
  cpy: number,
  tx: number,
  ty: number,
  rootHalfW: number,
  midHalfW: number,
) {
  const dx0 = cpx - bx;
  const dy0 = cpy - by;
  const l0 = Math.hypot(dx0, dy0) || 1;
  const nx0 = (-dy0 / l0) * rootHalfW;
  const ny0 = (dx0 / l0) * rootHalfW;

  const dx1 = tx - bx;
  const dy1 = ty - by;
  const l1 = Math.hypot(dx1, dy1) || 1;
  const nx1 = (-dy1 / l1) * midHalfW;
  const ny1 = (dx1 / l1) * midHalfW;

  ctx.moveTo(bx - nx0, by - ny0);
  ctx.quadraticCurveTo(cpx - nx1, cpy - ny1, tx, ty);
  ctx.quadraticCurveTo(cpx + nx1, cpy + ny1, bx + nx0, by + ny0);
  ctx.closePath();
}

/** Draws a single tapered organic hair strand. */
function drawTaperedHair(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  cpx: number,
  cpy: number,
  tx: number,
  ty: number,
  rootHalfW: number,
  midHalfW: number,
) {
  ctx.beginPath();
  addTaperedHairToPath(ctx, bx, by, cpx, cpy, tx, ty, rootHalfW, midHalfW);
  ctx.fill();
}
// Facial coordinates use an eye half-width as one unit, with the origin between the eyes.
const lowerDensity = 144;
const faceTop = -2.75;
const faceHeight = 6 - faceTop;
// One shared material domain, from the radix above the eyes to the nasal base.
const nasalTop = Math.round(lowerDensity * (-0.62 - faceTop));
const nasalRows = Math.round(lowerDensity * 3.28);
const nasalOriginY = nasalTop / lowerDensity + faceTop;
// Both lighting and touch use the same curved vestibular boundary.
// A tapered medial sill and rounder lateral recess share one curved axis.
function nasalWidth(y: number) {
  // Keep the radix anchored; widen the lobule and alae together toward the base.
  return 1 + 0.31 * smoothstep(0.76, 1.78, y) * smoothstep(2.68, 2.28, y);
}
// Work in unstretched coordinates for both the rendered airway and pointer contact.
function aperture(x: number, y: number) {
  const { u, center, radius } = nostrilAxis(x);
  const v = (y - center) / radius;
  const attachment = 1 - smoothstep(0.45, 1.2, Math.abs(u));
  const opening = u + (0.11 + 0.035 * u) * clamp(v, -1.3, 1.3) * attachment;
  const slope = v > 0 ? 1.15 + 0.13 * u * attachment : 0.83 + 0.045 * u * attachment;
  const floorBend = 0.123 * attachment * smoothstep(0.04, 0.65, v) *
    Math.sin(1.3 + 2.6 * u + (x < 0 ? -0.39 : 0.24));
  return { u, v, r: Math.hypot(opening, v * slope + floorBend) };
}
function skinPores(w: number, h: number) {
  const relief = new Float32Array(w * h);
  for (let k = 0; k < 68000; k++) {
    const x = hash2D(k, 68) * w,
      y = hash2D(k, 92) * h;
    const radius = 0.50 + hash2D(k, 14) ** 2.5 * 1.22;
    const strength = 0.0012 + 0.0047 * hash2D(k, 71) ** 2.4;
    const worldX = x / lowerDensity - 4, worldY = y / lowerDensity + faceTop;
    const cheek = smoothstep(0.82, 1.46, Math.abs(worldX)) * smoothstep(0.30, 0.85, worldY) *
      smoothstep(4.8, 3.8, worldY);
    const tissue = cheek > 0 ? skinProfile(worldX, worldY) : null;
    if (tissue && hash2D(k, 59) > lerp(1, tissue.poreChance, cheek)) continue;
    const lean = 0.64 * (hash2D(k, 39) - 0.5) + cheek * (tissue?.fiberAngle ?? 0) * 0.32;
    const aspect = 0.5 + 0.66 * hash2D(k, 45);
    for (let j = Math.max(0, Math.floor(y) - 3); j <= Math.min(h - 1, y + 3); j++)
      for (let i = Math.max(0, Math.floor(x) - 3); i <= Math.min(w - 1, x + 3); i++) {
        const q = ((i - x - lean * (j - y)) ** 2 + aspect * (j - y) ** 2) / (radius * radius);
        const filament = tissue && radius > 1.35 ? cheek * tissue.moisture * 0.34 * Math.exp(-q * 8) : 0;
        relief[j * w + i] += strength * (0.12 * Math.exp(-q * 0.79) - Math.exp(-q * 2.15) + filament);
      }
  }
  return relief;
}
function nasalHairs(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.scale(lowerDensity, lowerDensity);
  ctx.translate(4, -faceTop);
  for (let k = 1; k <= 375; k++) {
    // Vibrissae emerge from the lower anterolateral vestibule, not the opening's
    // silhouette. Longer surrounding hairs are fine vellus anchored to skin.
    const side = k % 2 ? 1 : -1,
      root = k < 25;
    const x = side * (root ? 0.303 + 0.333 * hash2D(k, 8) : 0.16 + 0.95 * hash2D(k, 19));
    const axis=nostrilAxis(x);
    const y = root
      ? axis.center+axis.radius*Math.sqrt(Math.max(0,1-axis.u**2))*(.68+.22*hash2D(k,42))
      : 0.85 + 1.41 * hash2D(k, 18);
    if (!root && aperture(x, y).r < 1.35) continue;
    const rootX = x * nasalWidth(y);
    const l = root ? 0.008 + 0.022 * hash2D(k, 11) ** 1.4 : 0.011 + 0.039 * hash2D(k, 11);
    ctx.fillStyle = root ? 'rgba(8,7,6,.48)' : k % 3 ? 'rgba(34,32,30,.14)' : 'rgba(255,252,241,.11)';
    drawTaperedHair(
      ctx,
      rootX,
      y,
      rootX + side * 0.009,
      y + (root ? -0.47 : 0.6) * l,
      rootX + side * l * (hash2D(k, 7) - 0.38),
      y + (root ? -l : l),
      root ? 0.0038 : 0.0025,
      0.0016,
    );
  }
  ctx.restore();
}
// Coupled damped modes, in facial units. Integrate with bounded substeps.
// Material-space depth and optical coefficients, sampled by the live surface.
// Distance from the medial lid crease as it turns down along the orbital rim.
function tearTrough(x: number, y: number) {
  const a = Math.abs(x) - 0.94;
  return y - (0.225 + 0.91 * a - 0.45 * a * a + 0.017 * x + 0.011 * Math.sin(11 * x));
}
function nasalSurface() {
  const size = lowerDensity * 3 * nasalRows;
  return {
    height: new Float32Array(size),
    lighting: new Float32Array(size),
    tissue: new Float32Array(size),
  };
}

// Compare the light on the warped relief to the light on the original relief.
// The correction preserves the baked pore contrast, soft fill and cavity tones.
function nasalReliefLight(depth: Float32Array, i: number, w: number, opening: number) {
  const dx = 0.30 * (depth[i + 1] - depth[i - 1]) + 0.10 * (depth[i + 2] - depth[i - 2]);
  const dy = 0.30 * (depth[i + w] - depth[i - w]) + 0.10 * (depth[i + 2 * w] - depth[i - 2 * w]);
  const norm = 1 / Math.sqrt(1 + dx * dx + dy * dy);
  const key = Math.max(0, (0.68 - 0.41 * dx + 0.59 * dy) * norm);
  const fill = Math.max(0, (0.82 + 0.31 * dx - 0.23 * dy) * norm);
  return lerp(90 * key + 23 * fill, 21 * key + 12 * fill, opening);
}
// Composite a small rounded virtual stylus against the deformed nose material.
function renderNasalProbe(
  rgba: Uint8ClampedArray, open: Float32Array, w: number, h: number,
  rig: ReturnType<typeof nasalProbeRig>, inserted: number, alpha: number, pressure: number,
) {
  const d = lowerDensity;
  const side = rig.side;
  const localX = side * (nostrilCenterX(side) + rig.x);
  const y = nostrilAxis(localX).center + rig.y;
  const x = localX * nasalWidth(y);
  const path = Math.hypot(rig.slopeX, rig.slopeY);
  const vx = -side * rig.slopeX / path, vy = -rig.slopeY / path;
  // Translate the whole probe along its axis, keeping its physical length.
  // At full travel almost the whole shaft is behind the occluding skin.
  const travel = inserted * path;
  const buried = 0.031 - travel;
  const tail = 0.557 - travel;
  // The moving aperture is the occlusion mask, so the rim stays in front.
  // Outer shaft pixels are in front of skin; interior tip pixels use the
  // warped vestibule and become dimmer as they recede into its shadow.
  const minX = Math.max(0, Math.floor((x + 1.5 - 0.36) * d));
  const maxX = Math.min(w, Math.ceil((x + 1.5 + 0.36) * d));
  const minY = Math.max(0, Math.floor((y - nasalOriginY - 0.46) * d));
  const maxY = Math.min(h, Math.ceil((y - nasalOriginY + 0.63) * d));

  // Find the actual exit from the *deformed* opening on each cross-section
  // of the shaft. The visible foreground must join the part in the opening:
  // a fixed depth cutoff left a bridge of skin across the middle of it.
  const edgeStep = 0.01, edgeCount = 17, centerLane = (edgeCount - 1) / 2;
  const edges = new Float32Array(edgeCount);
  edges.fill(Number.NaN);
  const sampleOpening = (axial: number, lateral: number) => {
    const u = (x + axial * vx + lateral * vy + 1.5) * d;
    const v = (y + axial * vy - lateral * vx - nasalOriginY) * d;
    const col = Math.floor(u), row = Math.floor(v);
    if (col < 0 || col >= w - 1 || row < 0 || row >= h - 1) return 0;
    const a = row * w + col, fx = u - col, fy = v - row;
    return lerp(lerp(open[a], open[a + 1], fx), lerp(open[a + w], open[a + w + 1], fx), fy);
  };
  for (let lane = 0; lane < edgeCount; lane++) {
    const cross = (lane - centerLane) * edgeStep;
    let last = 0;
    for (let k = 0; k <= 30; k++) {
      const along = -0.15 + k * 0.01;
      const current = sampleOpening(along, cross);
      if (last > 0.47 && current <= 0.47)
        edges[lane] = along - 0.01 + 0.01 * (last - 0.47) / (last - current);
      last = current;
    }
  }
  const centerExit = Number.isFinite(edges[centerLane]) ? edges[centerLane] : 0.077;
  for (let lane = 0; lane < edgeCount; lane++) {
    edges[lane] = Number.isFinite(edges[lane])
      ? clamp(lerp(centerExit, edges[lane], 0.72), centerExit - 0.041, centerExit + 0.041)
      : centerExit + 0.01;
  }
  for (let j = minY; j < maxY; j++) for (let i = minX; i < maxX; i++) {
    const dx = i / d - 1.5 - x, dy = j / d + nasalOriginY - y;
    const along = dx * vx + dy * vy, cross = dx * vy - dy * vx;
    const n = j * w + i, at = n * 4;
    const lane = clamp(cross / edgeStep + centerLane, 0, edgeCount - 1.001);
    const key = Math.floor(lane);
    const rimExit = lerp(edges[key], edges[key + 1], lane - key);
    // The lower near-side segment is in front of the sill. The farther
    // segment stays behind skin and is only visible through the opening.
    const outside = smoothstep(rimExit - 0.027, rimExit - 0.014, along);
    const throughOpening = smoothstep(0.38, 0.52, open[n]);
    const visible = Math.max(outside, throughOpening);
    // A soft contact shadow belongs to the exterior skin, not the hole.
    if (along > 0.022 && along < tail && Math.abs(cross) < 0.11) {
      const shadow = (0.075 + 0.12 * pressure) * alpha * Math.exp(-((cross - 0.039) ** 2) / 0.0028) *
        smoothstep(0.014, 0.060, along) * smoothstep(tail, 0.02, along) * (1 - open[n]);
      rgba[at] *= 1 - shadow; rgba[at + 1] *= 1 - shadow; rgba[at + 2] *= 1 - shadow;
    }
    const grip = smoothstep(0.14, 0.27, along + travel);
    const radius = nasalProbeRadius(Math.max(0, (along - buried) / path));
    const distance = Math.hypot(cross, along - clamp(along, buried, tail));
    // The solid material is opaque. Fractional coverage is only for the
    // silhouette and the edge of the occluding tissue, never the shaft body.
    const coverage = smoothstep(radius + 0.0045, radius - 0.0045, distance) * visible * alpha;
    if (coverage <= 0.001) continue;
    const turn = clamp(cross / radius, -1, 1);
    const round = Math.sqrt(Math.max(0, 1 - turn * turn));
    const reflection = 9 * Math.exp(-((turn + 0.31) ** 2) * 6);
    const emergence = smoothstep(rimExit - 0.055, rimExit + 0.054, along);
    const recess = lerp(0.31 + 0.16 * smoothstep(-0.15, 0.09, along), 1, emergence);
    const collar = 6 * Math.exp(-(((along + travel - 0.234) / 0.037) ** 2));
    const base = (lerp(159, 92, grip) * (0.66 + 0.34 * round) + reflection + collar) * recess;
    rgba[at] = lerp(rgba[at], base * (1 - 0.12 * grip), coverage);
    rgba[at + 1] = lerp(rgba[at + 1], base * (1 + 0.12 * grip), coverage);
    rgba[at + 2] = lerp(rgba[at + 2], base * (1 + 0.17 * grip), coverage);
    rgba[at + 3] = lerp(rgba[at + 3], 255, coverage);
  }
}
function nasalMotion() {
  const reflex = [0, 1].map(() => ({
    age: 10,
    outside: 1,
    armed: true,
    contact: 0,
    inside: false,
    location: 0,
    vertical: 0,
    force: 0,
  }));
  const material = nasalSurface();
  const depth = material.height;
  const channels = Array.from({ length: 13 }, () => ({ q: 0, v: 0, creep: 0 }));
  let priorX = 0,
    priorY = 0,
    speed = 0,
    active = false,
    anchorX = 0,
    anchorY = 0,
    motion = 0;
  // A broad contact follows the cursor across cartilage and bridge, not just hotspots.
  let brushX = 0, brushY = 1.06, brush = 0, brushDx = 0, brushDy = 0;
  let probeRig: ReturnType<typeof nasalProbeRig> | undefined;
  let probeAlpha = 0, probeTravel = 0, probeLimit = 0, insertionAge = 10;
  let previousLock = false;
  let loadSide = 0, load = 0, fatigue = 0, contactX = 0, contactY = 2;
  let contactNormalX = 0, contactNormalY = 0;
  const bell = (x: number) => Math.exp(-x * x);
  const d = lowerDensity,
    w = d * 3,
    h = nasalRows;
  const frame = new ImageData(w, h);
  const originals = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
  let source: HTMLCanvasElement | undefined, rest: Uint8ClampedArray;
  const step = 4,
    cols = w / step + 1,
    rows = Math.ceil(h / step) + 1;
  const maps = Array.from({ length: 3 }, () => new Float32Array(cols * rows));
  const influence = Array.from({ length: cols * rows }, (_, k) => {
    const y = Math.floor(k / cols) * step / d + nasalOriginY;
    return nasalInfluence(((k % cols) * step / d - 1.5) / nasalWidth(y), y);
  });
  const muscles = new Float32Array(16);
  const pinches = [0, 0];
  return (
    surface: ReturnType<typeof nasalSurface>,
    skin: HTMLCanvasElement,
    worldX: number,
    y: number,
    dt: number,
    time: number,
    click: number,
    breath: number,
    cheeks: number[],
    jaw: number,
    brow: number,
    probe?: { side: number; aim: number; height: number; depth: number },
    head = false,
  ) => {
    if (!head && source !== skin) {
      source = skin;
      rest =
        originals.get(skin) ?? skin.getContext('2d')!.getImageData(2.5 * d, nasalTop, w, h).data;
      originals.set(skin, rest);
    }
    const x = worldX / nasalWidth(y);
    const near = Math.abs(x) < 1.5 && y > nasalOriginY && y < 2.67;
    const vx = near && active ? (x - priorX) / dt : 0,
      vy = near && active ? (y - priorY) / dt : 0;
    const rate = Math.hypot(vx, vy),
      acc = Math.abs(rate - speed) / dt;
    priorX = x;
    priorY = y;
    active = near;
    speed = rate;
    const { r, u, v } = aperture(x, y),
      s = x < 0 ? -1 : 1;
    if (probe && (!previousLock || !probeRig || probeRig.side !== probe.side ||
        probeRig.aim !== probe.aim || probeRig.height !== probe.height)) {
      // Fix the insertion axis at the click. Depth changes cannot turn the
      // rigid probe through a wall. Contact is solved continuously along that axis.
      probeRig = nasalProbeRig(probe.side, probe.aim, probe.height);
      probeLimit = nasalProbeLimit(probeRig);
      probeTravel = 0;
      loadSide = probe.side;
      load = 0;
      fatigue = 0;
      insertionAge = 0;
    }
    previousLock = Boolean(probe);
    const probeAlphaRate = probe ? 20 : 10;
    probeAlpha = lerp(probeAlpha, probe ? 1 : 0, 1 - Math.exp(-dt * probeAlphaRate));
    insertionAge += dt;
    const solved = probeRig && (probe || probeTravel > 0)
      ? nasalProbeStep(probeRig, probeLimit, probeTravel, probe?.depth ?? 0, dt)
      : undefined;
    probeTravel = solved?.next ?? 0;
    const probeLevel = probeLimit > 0 ? probeTravel / probeLimit : 0;
    const probeSide = probeRig?.side ?? 0;
    const probeForce = probe ? (solved?.pressure ?? 0) : 0;
    // Passive tissue relaxation is independent of the protective muscle twitch.
    fatigue = lerp(fatigue, probeForce, 1 - Math.exp(-dt * (probeForce > fatigue ? 2.7 : 3.4)));
    const passiveTarget = probeForce * (1 - 0.19 * fatigue);
    const followContact = 1 - Math.exp(-dt * (passiveTarget > load ? 17 : 8.8 - 3.6 * fatigue));
    load = lerp(load, passiveTarget, followContact);
    if (probe && probeRig && solved && solved.pressure > 0.003) {
      const touch = solved.touch;
      const nx = touch.rear ? 0.18 : touch.nx;
      const ny = touch.rear ? -0.64 : touch.ny;
      const cx = probeSide * (nostrilCenterX(probeSide) + probeRig.x +
        probeRig.slopeX * touch.depth + 0.122 * nx);
      const cy = nostrilAxis(cx).center + probeRig.y +
        probeRig.slopeY * touch.depth + 0.098 * ny;
      contactX = load < 0.025 ? cx : lerp(contactX, cx, followContact);
      contactY = load < 0.025 ? cy : lerp(contactY, cy, followContact);
      contactNormalX = lerp(contactNormalX, nx, followContact);
      contactNormalY = lerp(contactNormalY, ny, followContact);
    }
    const toolActive = load > 0.004;
    const protective = probe
      ? smoothstep(0.040, 0.145, insertionAge) * (1 - smoothstep(0.19, 0.56, insertionAge))
      : 0;

    // Ignore hand tremor. A stationary pointer contributes no sustained force.
    motion *= Math.exp(-dt * 9);
    const travel = Math.hypot(x - anchorX, y - anchorY);
    if (!near || travel > 0.046) {
      anchorX = x;
      anchorY = y;
      motion = near
        ? Math.min(0.56, 0.17 + travel * 0.85 + Math.min(rate / 65, 0.12) + Math.min(acc / 7000, 0.05))
        : 0;
    }
    const shapeCenter = 0.42 + 0.71 * smoothstep(0.46, 1.86, y);
    const skinContact =
      smoothstep(-0.59, -0.20, y) *
      smoothstep(2.59, 2.26, y) *
      smoothstep(shapeCenter + 0.12, shapeCenter - 0.19, Math.abs(x));
    const surfaceLoad = skinContact * (1 - 0.8 * smoothstep(1.3, 0.69, r));
    const follow = 1 - Math.exp(-dt * 21);
    // Hover can trigger a reflex, not mechanical pressure on the skin.
    const brushTarget = !probe ? 0.47 * click * surfaceLoad : 0;
    brush = lerp(brush, brushTarget, 1 - Math.exp(-dt * (brushTarget > brush ? 15 : 8)));
    if (skinContact > 0.01) {
      brushX = brush < 0.04 ? x : lerp(brushX, x, follow);
      brushY = brush < 0.04 ? y : lerp(brushY, y, follow);
    }
    brushDx = lerp(brushDx, Math.tanh(vx * 0.15), follow);
    brushDy = lerp(brushDy, Math.tanh(vy * 0.15), follow);
    const strength = motion * smoothstep(1.02, 1.52, r) * 0.52;
    const center = bell(x / 0.225) * bell((y - 2.16) / 0.18) * strength;
    const tip = bell(x / 0.48) * bell((y - 1.777) / 0.287) * strength;
    const wall = bell((Math.abs(x) - 0.59) / 0.28) * bell((y - 1.28) / 0.45) * strength;
    const toolLoadFor = (side: number) => probeSide === side ? probeForce : 0;
    const target = [
      0,
      0,
      0,
      0,
      0,
      0,
      breath * 0.48 + tip + 0.44 * click,
      center + 0.28 * click,
      wall * s,
      strength * bell(x / 0.39) * bell((y - 0.77) / 0.49) * Math.tanh(x * 4 + vx * 0.06),
    ];
    target[10] = strength * bell(x / 0.39) * bell((y - 0.82) / 0.54) * (0.82 + 0.18 * Math.tanh(vy * 0.05));
    for (let i = 0; i < 2; i++) {
      const sign = i ? 1 : -1;
      const approach = bell((x - sign * 0.466) / 0.41) * bell((y - 1.98) / 0.31);
      const wing = bell((x - sign * 0.825) / 0.27) * bell((y - 1.97) / 0.28);
      const rim = bell((r - 1.05) / 0.41) * strength * (s === sign ? 1 : 0);

      target[i] =
        breath * (i ? 0.96 : 1.04) * (1 - 0.37 * probeAlpha) -
        (probeSide === sign ? 0.17 : 0.030) * protective +
        click +
        0.27 * center +
        0.29 * tip +
        strength * (0.24 * approach + 0.46 * wing);
      target[i + 2] = rim * clamp(u + 0.034 * vx * sign, -1, 1) + 0.34 * wing * strength;
      target[i + 4] = rim * clamp(v + 0.04 * vy, -1, 1);
    }
    // Entry recruits the local compressor first, then the dilator and tip elevator.
    for (let i = 0; i < 2; i++) {
      const m = reflex[i],
        sign = i ? 1 : -1;
      m.age += dt;
      // A wider exit boundary and a minimum time away prevent retriggering
      // on the moving edge. Each side rearms independently.
      const inside = !probe && near && s === sign && r < (m.inside ? 1.18 : 0.88);
      const away = !near || s !== sign || r > 1.48;
      m.outside = away ? m.outside + dt : 0;
      if (m.outside >= 0.36 && m.age >= 0.95) m.armed = true;
      if (inside && !m.inside && m.armed) {
        m.armed = false;
        m.age = 0;
        m.force = 0.29 + 0.10 * Math.min(1, rate / 7);
        m.location = u;
        m.vertical = v;
      }
      m.inside = inside;
      // Pressing deeper loads the cartilage above this opening, even after the
      // initial flinch ends. The two upper sidewalls have separate spring states.
      const proximity = near && s === sign ? smoothstep(1.35, 0.28, r) : 0;
      const depth = proximity * (0.14 * m.contact + 0.13 * toolLoadFor(sign));
      const toolLoad = toolLoadFor(sign);
      const wallContact = smoothstep(0.24, 0.96, toolLoad);
      // Keep the alar width stable. The added force is primarily downward
      // against the contacted surface and is handled as local depth below.
      target[11 + i] = depth * (1 - 0.88 * probeAlpha);
      target[i] *= 1 - 0.85 * probeAlpha;
      target[i + 2] *= 1 - 0.80 * probeAlpha;
      target[i + 4] -= 0.07 * toolLoad;
      target[6] += 0.036 * wallContact;
      target[6] += 0.055 * depth;
      target[7] += 0.035 * depth;
      const follow = 1 - Math.exp(-dt * 19);
      const contact = inside
        ? m.force * smoothstep(0.035, 0.13, m.age) * (1 - smoothstep(0.14, 0.47, m.age))
        : 0;
      m.contact += (contact - m.contact) * follow;
      if (inside) {
        m.location += (u - m.location) * follow;
        m.vertical += (v - m.vertical) * follow;
      }
      const latency = i ? 0.014 : 0.004;
      const pinch = smoothstep(0.036 + latency, 0.125 + latency, m.age) *
        (1 - smoothstep(0.15 + latency, 0.41 + latency, m.age)) * m.force;
      pinches[i] = pinch;
      target[i] -= 0.30 * pinch;
      target[1 - i] -= 0.045 * pinch;
      target[6] += 0.18 * pinch;
      target[7] += 0.12 * pinch;
    }
    const count = Math.ceil(dt * 120),
      delta = dt / count;
    for (let k = 0; k < count; k++)
      channels.forEach((a, i) => {
        const f = i < 2 ? 18 : i < 6 ? 29 : i < 8 ? 16 : i < 11 ? 33 : 19;
        a.creep += (target[i] - a.creep) * (1 - Math.exp(-delta * 5));
        const goal = 0.81 * target[i] + 0.19 * a.creep + (i < 2 ? 0.045 * channels[1 - i].q : 0);
        a.v += delta * (f * f * (goal - a.q - 0.21 * a.q ** 3) - 1.94 * f * a.v);
        a.q += delta * a.v;
      });
    const q = channels.map((a) => clamp(a.q, -1.16, 1.16));
    const rootContact = (0.28 * strength + brush) * bell(x / 0.38) * bell((y - 0.05) / 0.40);
    const recruit = nasalActivation(breath, jaw, brow, rootContact, wall + 0.35 * click,
      pinches[0], pinches[1], cheeks, probeAlpha);
    for (let m = 0; m < muscles.length; m++) {
      muscles[m] = lerp(muscles[m], recruit[m], 1 - Math.exp(-dt * (recruit[m] > muscles[m] ? 15 - 0.65 * (m >= 8 ? 1 : 0) : 7.3 + 0.27 * (m % 3))));
    }
    if (head) {
      const rig = probeRig;
      const stylus = rig && probeAlpha > 0.015 ? {
        u: rig.side*(nostrilCenterX(rig.side)+rig.x)*1.31, v: 2.03+rig.y,
        dx: -rig.side*rig.slopeX, dy: -rig.slopeY, travel: probeTravel,
        rig, load, touch: solved?.touch,
      } : undefined;
      return {depth: probeLevel, wings: [q[1],q[0]], lip: upperLipTension(Array.from(muscles)),
        stylus, drive: Array.from(muscles)};
    }
    const [mx, my, mz] = maps;
    // Compact supports pin the bridge and outer cheek. Opposing vertical strain
    // compensates for lateral wing expansion without collapsing the airways.
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const Y = (j * step) / d + nasalOriginY,
          spread = nasalWidth(Y),
          world = (i * step) / d - 1.5,
          X = world / spread,
          b = Math.abs(X),
          idx = j * cols + i;
        const sign = X < 0 ? -1 : 1,
          k = X < 0 ? 0 : 1;
        let muscleX = 0, muscleY = 0, muscleZ = 0;
        for (const field of influence[idx]) {
          const activation = muscles[field.index];
          muscleX += activation * field.x;
          muscleY += activation * field.y;
          muscleZ += activation * field.z;
        }
        const A = bell((b - 0.626) / 0.413) * bell((Y - 1.97) / 0.282);
        const T = bell(X / 0.456) * bell((Y - 1.78) / 0.364),
          C = bell(X / 0.178) * bell((Y - 2.17) / 0.21);
        const local = bell((b - 0.466) / 0.28) * bell((Y - 1.97) / 0.14);
        const anchor = smoothstep(0.02, 0.18, b) * smoothstep(1.43, 1.06, Math.abs(world)) * smoothstep(2.6, 2.32, Y);
        const W = bell((b - 0.59) / 0.32) * bell((Y - 1.32) / 0.39) * (sign * q[8] >= 0 ? 1 : 0.12);
        const touch = reflex[k];
        // Blend signed lobes across the bridge instead of cutting the nose into
        // left/right halves. The lower rim is protected from excessive strain.
        const center = 0.63 - 0.12 * clamp(1.79 - Y, 0, 1);
        const wallFalloff = bell((Y - 1.54) / 0.57) *
          smoothstep(0.09, 0.45, Y) * smoothstep(2.24, 1.89, Y) *
          smoothstep(1.44, 1.02, Math.abs(world));
        const leftLoad = Math.max(0, q[11]) * bell((X + center) / 0.41) * wallFalloff;
        const rightLoad = Math.max(0, q[12]) * bell((X - center) / 0.41) * wallFalloff;
        const load = leftLoad + rightLoad;
        const protectedRim = smoothstep(0.12, 0.41, Math.abs(Y - 1.97)) +
          0.28 * (1 - smoothstep(0.12, 0.41, Math.abs(Y - 1.97)));
        const compliance = lerp(0.15, 1, smoothstep(0.47, 1.72, Y));
        const pad = compliance * smoothstep(-0.62, -0.29, Y) * smoothstep(2.61, 2.28, Y) *
          smoothstep(1.45, 0.93, Math.abs(world)) * protectedRim;
        const deltaX = X - brushX, deltaY = Y - brushY;
        const press = brush * pad * bell(deltaX / 0.37) * bell(deltaY / 0.34);
        const displaced = brush * pad * bell(deltaX / 0.56) * bell(deltaY / 0.49);
        const flexX = 0.031 * displaced * brushDx + 0.037 * press * deltaX;
        const flexY = -0.028 * displaced * brushDy - 0.032 * press * deltaY;
        // Drive a small compression basin at the measured contact. The
        // surrounding ring spreads the load, without scaling the whole nose.
        let toolX = 0, toolY = 0, toolZ = 0;
        if (toolActive) {
          const bound = smoothstep(1.46, 1.09, Math.abs(world)) *
            smoothstep(1.21, 1.58, Y) * smoothstep(2.55, 2.30, Y);
          const across = X - contactX, along = Y - contactY;
          const medial = Math.max(0, -contactNormalX);
          const lateral = Math.max(0, contactNormalX);
          const floor = Math.max(0, contactNormalY);
          const roof = Math.max(0, -contactNormalY);
          const local = bell(across / 0.152) * bell(along / 0.135);
          const compression = bell(across / 0.096) * bell(along / 0.084);
          const surrounding = bell(across / 0.273) * bell(along / 0.231);
          const wing = bell((loadSide * X - 0.68) / 0.271) * bell((Y - 2.04) / 0.233);
          const column = bell(X / 0.184) * bell((Y - 2.17) / 0.189);
          const cartilage = bell((X - 0.15 * loadSide) / 0.34) * bell((Y - 1.83) / 0.24);
          const k = load * bound * (1 - 0.60 * medial);
          toolX = loadSide * k * ((0.023 * lateral - 0.014 * medial) * local +
            0.009 * lateral * wing - 0.003 * medial * column);
          toolY = k * ((0.038 * roof - 0.032 * floor) * local +
            (0.014 * roof + 0.006 * medial) * cartilage);
          toolZ = k * ((0.119 + 0.025 * lateral - 0.050 * floor) * surrounding -
            (0.061 + 0.025 * floor) * compression + 0.027 * roof * cartilage -
            0.013 * medial * column);
        }
        const dx =
          0.048 * (rightLoad - leftLoad) + flexX + toolX + muscleX +
          sign * anchor * (A * q[k] * 0.078 + local * 0.042 * q[k + 2]) +
          T * q[6] * X * 0.022 +
          0.011 * W * q[8] +
          0.004 * q[9] * bell(X / 0.4) * bell((Y - 0.79) / 0.4);
        // The inner cheek pulls up toward the lid. The philtrum follows lip tension.
        const tissue = smoothstep(0, 0.3, Y) * smoothstep(2.64, 2.39, Y) * smoothstep(1.49, 1.23, b);
        const pull =
          tissue *
          (cheeks[1 - k] * bell((b - 1.16) / 0.58) * bell((Y - 0.86) / 0.83) -
            brow * 0.13 * bell(X / 0.53) * bell((Y - 0.38) / 0.54) +
            jaw * 0.014 * bell(X / 0.66) * bell((Y - 2.41) / 0.37));
        const fold = tearTrough(X, Y);
        const region = tissue * bell((b - 1.12) / 0.42);
        const tension = cheeks[1 - k] + 0.24 * Math.abs(brow) + 0.016 * sign * q[8];
        const gather = region * tension * bell((fold - 0.09) / 0.31);
        const dy =
          pull +
          0.058 * load + flexY + toolY - muscleY +
          gather * 0.66 +
          anchor * (A * q[k] * (0.014 + 0.091 * (Y - 2.02)) - 0.029 * local * q[k + 4]) +
          0.037 * T * q[6] +
          0.023 * C * q[7] +
          0.008 * W * sign * q[8] +
          0.005 * q[10] * bell(X / 0.31) * bell((Y - 0.84) / 0.42);
        const contact = touch;
        const startle = contact.contact;
        const pressure = contact.contact * 0.41 + 0.13 * Math.max(0, q[11 + k]) +
          (probeSide === sign ? 0.14 * smoothstep(0.25, 0.96, probeForce) : 0);
        const rimY = Y - nostrilAxis(X).center;
        const spot =
          bell((b - 0.466 - 0.204 * contact.location) / 0.165) *
          bell((rimY - 0.083 * contact.vertical) / 0.117);
        const squeeze = clamp(0.25 * startle + 0.16 * pressure - 0.12 * q[k], -0.15, 0.22);
        mx[idx] =
          d * (-sign * gather * 0.48 + spread * (dx * 0.57 + sign * 0.021 * spot * pressure * contact.location));
        my[idx] =
          d *
          (-dy +
            anchor *
              (0.034 * startle * A +
                0.022 * pressure * local -
                rimY * local * squeeze +
                0.014 * spot * pressure * contact.vertical));
        // Cartilage bulges outward around a recessed point of contact.
        mz[idx] =
          d *
            (pull * 0.43 +
              0.066 * load + 0.024 * displaced - 0.077 * press + toolZ + muscleZ +
              gather *
                (0.55 * bell((fold + 0.09) / 0.13) -
                  0.21 * bell(fold / 0.064) +
                  0.22 * bell((fold - 0.14) / 0.085))) +
          d *
            (anchor *
              (0.088 * q[k] * A +
                0.105 * startle * A -
                0.087 * pressure * spot +
                0.062 * pressure * local +
                0.025 * q[k + 4] * local) +
              0.07 * T * q[6] -
              0.042 * C * q[7] +
              0.033 * W * q[8] * sign);
      }
    const data = frame.data;
    data.set(rest);
    for (let j = 0; j < h; j++) {
      const row = ((j / step) | 0) * cols,
        t = (j % step) / step;
      for (let i = 0; i < w; i++) {
        const m = row + ((i / step) | 0),
          a = (i % step) / step;
        const sample = (f: Float32Array) =>
          lerp(lerp(f[m], f[m + 1], a), lerp(f[m + cols], f[m + cols + 1], a), t);
        const xx = clamp(i - sample(mx), 0, w - 1.001),
          yy = clamp(j - sample(my), 0, h - 1.001);
        if (Math.abs(xx - i) + Math.abs(yy - j) < 0.018) {
          const n = j * w + i;
          depth[n] = surface.height[n] + sample(mz);
          material.lighting[n] = surface.lighting[n];
          material.tissue[n] = surface.tissue[n];
          continue;
        }
        const ix = xx | 0,
          iy = yy | 0,
          p = (iy * w + ix) * 4,
          out = (j * w + i) * 4;
        const low = p + 4 * w;
        const lum = lerp(
          lerp(rest[p], rest[p + 4], xx - ix),
          lerp(rest[low], rest[low + 4], xx - ix),
          yy - iy,
        );
        const src = p >> 2,
          n = out >> 2;
        const interpolate = (values: Float32Array) =>
          lerp(
            lerp(values[src], values[src + 1], xx - ix),
            lerp(values[src + w], values[src + w + 1], xx - ix),
            yy - iy,
          );
        depth[n] = interpolate(surface.height) + sample(mz);
        material.lighting[n] = interpolate(surface.lighting);
        material.tissue[n] = interpolate(surface.tissue);
        data[out] = data[out + 1] = data[out + 2] = lum;
        data[out + 3] = lerp(
          lerp(rest[p + 3], rest[p + 7], xx - ix),
          lerp(rest[low + 3], rest[low + 7], xx - ix),
          yy - iy,
        );
      }
    }

    // Reconstruct normals on the displaced depth field and relight the warped skin.
    for (let j = 2; j < h - 2; j++) {
      const Y = j / d + nasalOriginY;
      const vestibuleY = toolActive ? bell((Y - contactY) / 0.145) * load : 0;
      for (let i = 2; i < w - 2; i++) {
        const n = j * w + i,
          o = n * 4,
          X = i / d - 1.5;
        const topWidth = lerp(0.55, 1.42, smoothstep(-0.43, 0.38, Y));
        const blend = smoothstep(-0.61, -0.12, Y) * smoothstep(2.64, 2.32, Y) *
          smoothstep(topWidth, topWidth * 0.85, Math.abs(X));
        if (!blend) continue;
        const opening = material.tissue[n];
        const lightChange = nasalReliefLight(depth, n, w, opening) - material.lighting[n];
        const contactShade = vestibuleY > 0.003 && opening > 0.025
          ? 0.29 * vestibuleY * bell((X / nasalWidth(Y) - contactX) / 0.145) * opening : 0;
        data[o] = data[o + 1] = data[o + 2] =
          data[o] + blend * (0.83 * lightChange - data[o] * contactShade);
      }
    }
    if (!head && probeRig && probeAlpha > 0.015) {
      renderNasalProbe(data, material.tissue, w, h, probeRig, probeTravel, probeAlpha, load);
    }
    skin.getContext('2d')!.putImageData(frame, 2.5 * d, nasalTop);
    return { depth: probeLevel, wings: [q[1], q[0]], lip: upperLipTension(Array.from(muscles)), stylus: undefined, drive: undefined };
  };
}

// Shared rest landmarks. The full head only consumes these curves and
// the motion controller. It never needs to rasterize the frontal portrait.
function oralSeam(x: number) {
  const t=(x-0.028)/1.64, q=Math.abs(t), bell=(s:number)=>Math.exp(-s*s);
  const rim=fastValNoise(x*16,7)-0.5;
  const seam=3.65+0.022*t+0.011*Math.sin(7*t+0.7)-0.034*bell((Math.abs(x)-0.59)/0.37)+
    0.029*bell((x+0.04)/0.24)+0.036*bell((q-0.81)/0.13)+0.012*rim;
  const gap=(0.231-0.031*bell((x+0.045)/0.16)+0.024*bell((x-0.22)/0.24)-
    0.019*bell((x+0.44)/0.16))*bell((t/0.413)**2)+0.009*Math.max(0,1-q*q);
  return {seam,rim,top:seam-gap};
}

function faceSurface(nose: boolean, headCapture: boolean) {
  const surface = nose ? nasalSurface() : null;
  const canvas = document.createElement('canvas');
  if(headCapture) {
    const lips=mouthLayers(lowerDensity,faceTop,fastValNoise,true);
    for(let i=0;i<lips.top.length;i++) {
      const {top,seam}=oralSeam(i/lowerDensity-2);
      lips.top[i]=(top-2.75)*lowerDensity;
      lips.bottom[i]=(seam-2.75)*lowerDensity;
    }
    return {canvas,surface,lips,relief:{height:new Float32Array(),gain:new Float32Array()}};
  }
  const density = lowerDensity,
    w = (canvas.width = 8 * density),
    h = (canvas.height = faceHeight * density);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(w, h);
  const bell = (x: number) => Math.exp(-x * x);
  const lips = mouthLayers(density, faceTop, fastValNoise);
  const pits = skinPores(w, h);
  const relief = {
    height: new Float32Array(w * h / (reliefStride * reliefStride)),
    gain: new Float32Array(w * h / (reliefStride * reliefStride)),
  };
  const diffuseLayer = new Float32Array(w * h);
  const transmission = new Float32Array(w * h);
  const prev = new Float32Array(w);
  for (let j = 0; j < h; j++) {
    const y = j / density + faceTop;
    let left = 0;
    for (let i = 0; i < w; i++) {
      const x = i / density - 4,
        a = Math.abs(x),
        p = (j * w + i) * 4;
      const radial =
        nose && a < 0.34 && y < 2.7
          ? Math.sqrt(x * x + 0.016 * smoothstep(0.34, 0.12, a) * smoothstep(2.7, 2.27, y))
          : a;
      const hill = (cx: number, cy: number, rx: number, ry: number) =>
        bell(((cx === 0 ? a : radial) - cx) / rx) * bell((y - cy) / ry);
      const grain = fastValNoise(x * 111, y * 114) - 0.5;
      const orbitX = a - 2.01;
      const orbitY = y - 0.015 * Math.tanh(-x);
      const orbitalSpan = bell(orbitX / 1.14);
      const lidFold = orbitY + 0.525 - 0.28 * (orbitX + 0.13) ** 2;
      const lowerLid = orbitY - 0.39 + 0.19 * (orbitX - 0.05) ** 2;
      const thinSkin = orbitalSpan * bell(orbitY / 0.67);
      const foldGrain = 0.014 * (fastValNoise(x * 9.3, y * 7.4) - 0.5);
      const lidSpan = orbitalSpan * smoothstep(-1.19, -0.55, orbitX) * smoothstep(1.44, 0.73, orbitX);
      const anatomy = skinProfile(x, y);
      let z =
        0.43 * hill(0, -1.85, 3.1, 1.28) +
        0.108 * hill(0, -0.69, 0.57, 0.88) +
        0.238 * bell((orbitX - 0.10) / 1.47) * bell((orbitY + 1.02 - 0.16 * orbitX * orbitX) / 0.44) -
        0.158 * bell((orbitX - 0.09) / 1.12) * bell((orbitY + 0.15) / 0.71) +
        lidSpan * (
          0.124 * bell((lidFold - 0.245) / 0.25) -
          0.026 * bell((lidFold + foldGrain) / 0.092) +
          0.024 * bell((lidFold + 0.108) / 0.137) +
          0.038 * bell((lowerLid + 0.08) / 0.13) -
          0.013 * bell((lowerLid - 0.071 + foldGrain) / 0.095) +
          0.053 * bell((lowerLid - 0.30) / 0.36)) -
        0.074 * hill(3.43, -0.31, 0.39, 0.91) +
        0.33 * hill(0, 3.37, 1.77, 1.3) +
        0.46 * hill(0, 4.97, 1.24, 0.7);
      // Fade all new relief in below the orbital surface.
      const weight = smoothstep(0.34, 2.02, y + 0.12 * Math.sin(a * 2.4));
      const cheekPores = hill(1.33, 1.82, 0.76, 0.92);
      const lowerCheek = hill(2.35, 3.43, 0.92, 1.18);
      const texturePatch = fastValNoise(x * 5.3 + 3, y * 5.9);
      // Blend the connected midface relief into the independent eye and nose plates.
      const structure = smoothstep(0.12, 1.63, y + 0.13 * (a - 2)) * smoothstep(0.64, 1.82, a) *
        smoothstep(5.10, 4.1, y);
      z += lerp(0.49 * hill(1.75, 1.43, 1.18, 1.07), anatomy.relief, structure) +
        0.075 * anatomy.chin + 0.095 * weight * hill(2.23, 4.12, 0.91, 0.92);
      // Follow the lower orbital rim. The medial trough fades before the malar crest.
      const trough = y - (0.31 + 0.55 * (a - 0.98) - 0.25 * (a - 0.98) ** 2 + 0.013 * x);
      const innerRim = smoothstep(0.93, 1.18, a) * smoothstep(1.99, 1.56, a);
      z -= 0.013 * innerRim * bell(trough / 0.17);
      let ao = 1 - lidSpan * (0.13 * bell((lidFold + foldGrain) / 0.12) +
        0.078 * bell((lowerLid - 0.052) / 0.15)) - 0.060 * thinSkin,
        gloss = 1,
        lip = 0,
        cavity = 0,
        sheen = 0;
      const nasal = nose
        ? smoothstep(1.48, 1.07, a) * smoothstep(2.79, 2.34, y) * smoothstep(-0.65, 0.29, y)
        : 0;
      let lumen = 0,
        recess = 0,
        interior = 0,
        rimBlend = 0,
        vestibuleSkin = 1;
      if (nasal > 0) {
        const localX = x / nasalWidth(y);
        const u = localX - 0.027 * Math.sin(y * 2.65);
        const b = Math.sqrt(u * u + 0.016);
        const { r, v, u: along } = aperture(localX, y);
        const side = Math.tanh(localX / 0.23); // Fade anatomical asymmetry through the midline.
        // The lateral wall blends back into the cheek along the nasofacial sulcus.
        const waist = smoothstep(0.43, 1.14, y);
        const flare = smoothstep(0.98, 1.97, y);
        // Sidewall edge follows the drawn silhouette: narrow mid-bridge, then
        // an oblique outward sweep into each wing. The two sides are still different.
        const sulcusAxis = 0.708 - 0.073 * waist + (0.251 - 0.026 * side) * flare + 0.019 * side;
        const sidewallSpan = smoothstep(0.17, 0.91, y) * smoothstep(2.62, 1.965, y);
        const cheekSeam = bell((b - sulcusAxis) / (0.174 + 0.042 * flare)) * sidewallSpan;
        const nasofacial = cheekSeam * (0.85 + 0.15 * flare);
        // Alar crease and base wrap into the cheek rather than outlining the nose.
        const base = y - 2.251 + 0.093 * b + 0.012 * side;
        // Preserve the sidewall and let the orbital contour come from the cheek surface.
        z += nasal * (-0.103 * hill(0.794, 0.244, 0.247, 0.46) +
            0.036 * hill(0.42, 0.44, 0.243, 0.63));
        ao *= 1 - nasal * 0.14 * hill(0.85, 0.23, 0.32, 0.49);
        // One continuous bony-to-cartilage ridge, rather than stacked highlights.
        const root = 0.086 * bell(u / 0.462) * bell((y + 0.277) / 0.491)
          - 0.035 * bell((u + 0.010) / 0.322) * bell((y - 0.013) / 0.231);
        const bridgeW = 0.342 + 0.060 * smoothstep(0.88, 1.53, y);
        const bridgeZ = 0.315 + 0.061 * smoothstep(0.24, 1.15, y);
        const bridge = bridgeZ * bell(u / bridgeW) *
          smoothstep(-0.49, 0.35, y) * smoothstep(2.40, 1.33, y);
        const dorsum = 0.146 * bell((u - 0.016) / 0.448) * bell((y - 1.23) / 0.59);
        // A broad declining side plane joins the alar cartilage without
        // a raised rail or an inset trench on either side of the bridge.
        const wallAxis = 0.362 + 0.238 * smoothstep(0.51, 2.004, y);
        const wallWidth = 0.300 + 0.083 * flare;
        const wall = (0.087 - 0.010 * side) *
          bell((b - wallAxis) / wallWidth) * bell((y - 1.23) / 0.80);
        const alarSaddle = 0.024 * bell((b - 0.64) / 0.281) * bell((y - 1.64) / 0.44);
        const sidewall = wall + alarSaddle - 0.004 * nasofacial;

        // Project a rounded tip before turning under into a broad, smooth
        // infratip. The dome does not terminate in a narrow dark center wedge.
        const tipAxis = 0.025 + 0.012 * smoothstep(1.62, 2.14, y);
        const tipX = u - tipAxis;
        const tipY = y - 1.893 - 0.028 * tipX;
        const domeW = 0.483 - 0.153 * smoothstep(1.86, 2.34, y);
        const rise = Math.abs(tipY / (tipY > 0 ? 0.463 : 0.45));
        const dome = 0.329 * Math.exp(-(Math.abs(tipX / domeW) ** 2.18) - rise ** 2.65);
        const cartilage = 0.054 * bell((tipX + 0.158) / 0.193) * bell((tipY + 0.018) / 0.217) +
          0.070 * bell((tipX - 0.119) / 0.222) * bell((tipY - 0.019) / 0.226);
        const supratip = (0.049 * bell((y - 1.438) / 0.33) -
          0.021 * bell((y - 1.649) / 0.178)) * bell(tipX / 0.395);
        const turn = y - 2.325 + 0.49 * tipX * tipX;
        const infratip = 0.074 * bell(tipX / 0.326) * bell((y - 2.104) / 0.284);
        const column = 0.090 * bell((tipX + 0.008) / (0.204 - 0.024 * smoothstep(2.12, 2.33, y))) *
          bell((y - 2.181) / 0.263);
        const philtralInsert = 0.031 * bell(tipX / 0.245) * bell((y - 2.355) / 0.265) -
          0.013 * bell(tipX / 0.203) * bell((y - 2.435) / 0.123);
        const undersideTurn = bell(turn / 0.095) * bell(tipX / 0.271);

        // A rounded alar lobe turns into a short C-shaped cheek attachment.
        // Let the crease fade above and below its true attachment.
        const alarSide = b - (0.682 + 0.013 * side + 0.15 * (y - 1.96));
        const alarY = y - 1.966 - 0.013 * side;
        const alarLobe = (0.216 + 0.015 * side) * bell(alarSide / 0.278) *
          bell(alarY / (alarY < 0 ? 0.336 : 0.236));
        const alarLower = (0.036 - 0.003 * side) * bell((alarSide + 0.044) / 0.168) *
          bell((y - 2.158 - 0.014 * side) / 0.185);
        const arcY = y - 1.978 - 0.021 * side;
        const arcX = b - (0.938 + 0.019 * side) + 2.29 * arcY * arcY;
        const attach = smoothstep(1.58, 1.83, y) * smoothstep(2.36, 2.12, y);
        const alarCrease = bell(arcX / 0.080) * attach;
        const attachmentShoulder = bell((arcX + 0.135) / 0.144) * attach;
        const creaseRelief = 0.016 * alarCrease - 0.012 * attachmentShoulder;
        const facet = 0.026 * bell((b - 0.346) / 0.158) * bell((y - 1.979) / 0.194);

        // The superior rim is a turning skin band, not a pale line.
        const upperRim = 0.037 * bell((r - 1.47) / 0.65) * bell((v + 0.49) / 1.72) *
          smoothstep(-1.1, 0.03, along);
        const sill = 0.017 * bell((r - 1.30) / 0.75) * smoothstep(0.15, 1.02, v) *
          bell((along + 0.10) / 0.84);
        const alarBase = 0.011 * bell(base / 0.104) * bell((b - 0.67) / 0.26);
        vestibuleSkin = smoothstep(0.48, 1.29, r);
        z += nasal * (root + bridge + dorsum + sidewall + supratip + dome + cartilage +
          infratip + column + philtralInsert + alarLobe + alarLower + facet +
          upperRim + sill - creaseRelief - alarBase);
        ao *= 1 - nasal * ((0.018 - 0.004 * side) * nasofacial + 0.072 * alarCrease +
          0.015 * bell(base / 0.139) * bell(alarSide / 0.24) + 0.036 * undersideTurn);
        if (r < 1.24) {
          const cavity = vestibule(along, v, r, side, grain);
          lumen = cavity.opening;
          rimBlend = cavity.blend;
          recess = cavity.recess;
          interior = cavity.light;
        }
      }
      if (y > 1.68 && y < 4.94 && a < 2.2) {
        const t = (x - 0.028) / 1.64,
          q = Math.abs(t),
          fade = smoothstep(1.08, 0.74, q);
        const column = 0.128 + 0.17 * (y - 2.43) ** 2;
        // Superimpose both philtral ridges so their slopes meet smoothly at center.
        const ridges = bell((x - column) / 0.18) + bell((x + column) / 0.18);
        z += 0.022 * ridges * bell((y - 2.87) / 0.42) - 0.010 * hill(0, 2.87, 0.145, 0.36);
        z += 0.027 * hill(0, 3.12, 0.80, 0.35) - 0.025 * hill(0, 4.33, 0.94, 0.25);
        // Two independent contact curves converge in the corner folds.
        const span = Math.max(0, 1 - q * q);
        const {rim,seam,top}=oralSeam(x);
        const bow = 0.084 * bell((a - 0.337) / 0.28) - 0.026 * bell((x + 0.012) / 0.16);
        const high = 3.68 - span ** 1.62 * (0.537 + bow) + 0.035 * t + 0.022 * rim;
        const low = 3.685 + 0.626 * span ** 1.55 + 0.018 * Math.sin(6 * x) + 0.024 * rim;
        const mask = smoothstep(1.02, 0.84, q);
        const upper = smoothstep(high - 0.064, high + 0.073, y) * smoothstep(top + 0.015, top - 0.012, y);
        const lower = smoothstep(seam - 0.017, seam + 0.008, y) * smoothstep(low + 0.098, low - 0.109, y);
        lip = (upper + lower) * mask;
        // Sculpt broad pads independently of the pigment boundary.
        const crest = 3.26 + 0.41 * q * q + 0.028 * t;
        const pad = 3.965 - 0.29 * q * q + 0.021 * t;
        z +=
          fade *
            span *
            (0.108 * bell((y - crest) / 0.294) +
              0.046 * hill(0, 3.362, 0.219, 0.164) +
              0.049 * hill(0.54, crest, 0.369, 0.218) +
              (0.164 + 0.047 * bell((a - 0.36 + 0.035 * t) / 0.328)) * bell((y - pad) / 0.329) -
              0.026 * hill(0, 4.46, 0.8, 0.169)) +
          0.014 * hill(0.217, 2.983, 0.099, 0.206) -
          0.039 * hill(1.49, 3.677 + 0.024 * t - 0.27 * (a - 1.49), 0.176, 0.093) +
          0.013 * hill(1.37, 3.795, 0.183, 0.078);

        // Split and taper radial folds, with finer crossing lines near the wet edge.
        const d = y < top ? top - y : y - seam;
        const arc =
          x * (1 - 0.38 * d) + 0.024 * Math.sin(8 * x + 6 * d) + 0.023 * (fastValNoise(10 * x, 9 * y) - 0.5);
        const folds = fastValNoise(arc * 13, y * 3.6);
        const fine = fastValNoise(arc * 39, y * 9);
        const fork = fastValNoise(arc * 24 + 5 * d, y * 6);
        const cells = fastValNoise(arc * 65, y * 31);
        const cross = fastValNoise(arc * 8, (y + 0.112 * x * x + 0.015 * folds) * 48);
        const furrow =
          0.149 * cross ** 5 + (folds ** 6 + 0.54 * fork ** 5 + 0.41 * fine ** 4) * bell(d / 0.46) +
          0.34 * bell((fine - 0.45 - 0.21 * fork) / 0.092) * folds * bell(d / 0.29);
        const wet = bell((d - 0.045) / 0.028);
        const band = bell((y - pad + 0.113 + 0.021 * Math.sin(9 * x)) / 0.127) * bell((x - 0.075) / 0.88);
        z += lip * (0.0028 * (cells - 0.5) - 0.008 * furrow - 0.001 * grain);
        ao *=
          1 -
          mask *
            (upper * (0.182 + 0.28 * bell(d / 0.135)) +
              lower * (0.103 + 0.20 * bell(d / 0.074)) +
              0.239 * furrow * lip) -
          0.31 * hill(1.49, 3.68 + 0.024 * t, 0.2, 0.096) -
          0.284 * hill(0, 4.335, 0.71, 0.109);
        gloss += lip * (0.27 + wet * 0.9 + lower * band * 1.65);
        sheen =
          lip *
          (lower *
            band *
            (11 + 192 * smoothstep(0.591, 0.895, 0.46 * fine + 0.34 * cells + 0.2 * (grain + 0.5))) +
            wet * 49 * cells ** 3 +
            upper * (16 * fork ** 3 + 122 * bell((y - high - 0.07) / 0.063) * bell(x / 0.54) * cells ** 6)) *
          (1 - 0.65 * folds);
        cavity =
          smoothstep(top - 0.027, top + 0.018, y) *
          smoothstep(seam + 0.024, seam - 0.006, y) *
          smoothstep(1.035, 0.925, q);
        if (j === (3 - faceTop) * density && a <= 2) {
          lips.top[i - 2 * density] = (top - 2.75) * density;
          lips.bottom[i - 2 * density] = (seam - 2.75) * density;
        }
      }
      const distalPores = hill(0.045, 1.92, 0.56, 0.34);
      const alarPores = hill(0.86, 1.98, 0.28, 0.32);
      const bridgePores = hill(0, 0.87, 0.43, 0.72);
      const nosePores = 0.62 * distalPores + 0.46 * alarPores + 0.14 * bridgePores;
      const chinPores = hill(0, 4.77, 1.18, 0.58);
      const foreheadPores = hill(0, -1.48, 2.65, 0.96);
      const poreWeight = (0.54 + 0.48 * cheekPores + 0.17 * lowerCheek + 0.61 * nosePores +
        0.26 * chinPores + 0.32 * foreheadPores) * (1 - 0.50 * thinSkin) *
        (0.64 + 0.73 * texturePatch) * (1 - lip) * vestibuleSkin;
      const pore = pits[j * w + i] * poreWeight;
      const follicle = (distalPores + 0.45 * alarPores) * nasal * vestibuleSkin *
        smoothstep(0.66, 0.94, fastValNoise(x * 59 + 1.8 * y, y * 54)) *
        smoothstep(0.29, 0.70, texturePatch);
      const macroHeight = z;
      const fine = fastValNoise(x * 48 + 0.19 * y, y * 63 - 0.17 * x) - 0.5;
      const fineLid = fastValNoise(x * 21, (y + 0.21 * orbitX * orbitX + foldGrain) * 72) - 0.5;
      const skinGrain = 0.56 * fine + 0.44 * grain;
      const microFolds = fastValNoise(x * 25 + 2.9 * y, y * 47 - 1.5 * x) - 0.5;
      const elasticLines = fastValNoise(x * 16 + 6 * y, (y - anatomy.fiberAngle * a * 0.38) * 88);
      const ridge = structure * (0.00056 + 0.00039 * anatomy.soof) *
        smoothstep(0.68, 0.90, elasticLines) * (1 - lip) * (1 - nasal);
      z += 0.70 * pore - 0.0011 * follicle + poreWeight * (0.0017 * skinGrain + 0.0021 * microFolds) - ridge +
        0.0016 * thinSkin * fineLid;
      z += 0.0023 * (fastValNoise(x * 12, y * 15) - 0.5);
      if (surface) {
        const col = i - density * 2.5,
          row = j - nasalTop;
        if (col >= 0 && col < density * 3 && row >= 0 && row < nasalRows) {
          const n = row * density * 3 + col;
          surface.height[n] = density * (z - recess);
          surface.tissue[n] = lumen;
        }
      }
      const dx = (z - left) * density,
        dy = (z - prev[i]) * density;
      left = prev[i] = z;
      const norm = 1 / Math.sqrt(1 + dx * dx + dy * dy);
      const key = Math.max(0, (0.68 - 0.41 * dx + 0.59 * dy) * norm);
      // A broad frontal source wraps the distal cartilage. Keep the upper
      // bridge under the original room light instead of brightening a stripe.
      const tipWrap = nasal * (0.46 * hill(0.06, 2.015, 0.57, 0.40) + 0.20 * hill(0.89, 2.105, 0.36, 0.228)) * (1 - rimBlend);
      const wrap = lerp(key, Math.max(0, (0.89 - 0.19 * dx + 0.24 * dy) * norm), tipWrap);
      // Low grazing light from the upper lip catches the underside normals.
      // Keep it off the deepest recess rather than washing out the opening.
      const under = nasal * (0.22 * hill(0.022, 2.219, 0.28, 0.191) +
        0.16 * hill(0.92, 2.169, 0.31, 0.174)) * (1 - rimBlend);
      const diffuse = lerp(wrap, Math.max(0, (0.69 - 0.15 * dx - 0.38 * dy) * norm), under);
      const reflected = Math.max(0, (0.82 + 0.31 * dx - 0.23 * dy) * norm);
      const shine = Math.max(0, (0.9 - 0.24 * dx + 0.36 * dy) * norm);
      const light = 0.54 + 0.46 * smoothstep(-2.5, 1.55, x - 0.35 * y + 1.1);
      const cheek = 0.48 + 0.52 * bell(a / 3.6);
      const oil = 0.24 + 0.57 * distalPores + 0.19 * alarPores + 0.10 * bridgePores +
        0.24 * foreheadPores + 0.16 * chinPores;
      const noseRoughness = nasal * (0.12 + 0.22 * alarPores - 0.14 * distalPores) * (0.72 + 0.55 * texturePatch);
      const bounce = nose ? (
        21 * hill(0.024, 2.22, 0.206, 0.193) + 17 * hill(0.91, 2.12, 0.29, 0.194) +
        // Soft reflected light from the upper lip reaches the rounded
        // infratip, but not the nostril cavities or the final contact shadow.
        26 * hill(0.02, 2.10, 0.343, 0.221) * (1 - 0.88 * rimBlend)
      ) : 0;
      const tone = fastValNoise(x * 13, y * 17) - 0.5;
      const mottling = fastValNoise(x * 3.1 + 4.2, y * 4.2 - 9.1) - 0.5;
      const malarTone = hill(1.92, 1.82 + 0.04 * x, 0.94, 0.78);
      const pigment = 1 + lerp(0.057, 0.028, structure) * (texturePatch - 0.5) +
        lerp(0.048, 0.025, structure) * tone + mottling * lerp(0.049 + 0.027 * malarTone + 0.019 * thinSkin, 0.009, structure);
      const skinMaterial = (1 - lip) * (1 - nasal) * (1 - 0.68 * thinSkin);
      const scatter = skinMaterial * (0.11 + 0.24 * anatomy.fat + 0.08 * anatomy.soof) *
        Math.max(0, (0.76 - 0.27 * dx + 0.34 * dy) * norm - diffuse);
      const roughness = skinMaterial * (anatomy.roughness - 0.49);
      const raw = ao * (pigment * (34 + 112 * (diffuse + scatter) + 33 * reflected + bounce) +
        gloss * (7 + 14 * oil) * (1 - 0.29 * noseRoughness - 0.50 * roughness) *
          shine ** (14 + 10 * oil - 4 * noseRoughness - 10 * roughness)) +
        (550 * pore - 7.5 * follicle + poreWeight * (7 * skinGrain + 4 * microFolds) + 3.1 * fineLid * thinSkin);
      // Lips absorb more light than adjacent skin, but softer subsurface fill keeps
      // the lower lip from reading as a sharp bevel cut into the cheek.
      const lipDiffuse = lerp(raw, 34 + raw * 0.71, lip * 0.60) - 13 * lip;
      const lum = lipDiffuse + sheen;
      // Shape the cheek and jaw with a broad turning plane and a narrow silhouette.
      const jawWidth = cheekWidth(x, y);
      const chin = chinHeight(x);
      const chinSlope = 0.23 * x + 0.060 * x ** 3;
      const sideEdge = smoothstep(-0.045, 0.38, jawWidth - a);
      const chinEdge = smoothstep(-0.02, 0.39, (chin - y) / Math.sqrt(1 + chinSlope * chinSlope));
      const edge = sideEdge * chinEdge;
      const sideTurn = smoothstep(-0.06, 1.24, jawWidth - a);
      const chinTurn = smoothstep(0, 0.67, chin - y);
      const body = lerp(0.34 + 0.09 * smoothstep(-2, 2, x), 1, sideTurn * chinTurn);
      const cheekFill = smoothstep(0.36, 1.64, y) * smoothstep(5.1, 4.15, y) *
        smoothstep(0.95, 2.21, a) * smoothstep(0.12, 0.85, jawWidth - a) *
        smoothstep(0.03, 0.53, chin - y) * (1 - nasal) * (1 - lip);
      const faceGain = edge * lerp(light * cheek * body, 0.68 + 0.24 * light, 0.60 * cheekFill);
      const gain = faceGain;
      let value = 8 + gain * lum;
      if (j % reliefStride === reliefStride / 2 && i % reliefStride === reliefStride / 2) {
        const node = Math.floor(j / reliefStride) * (w / reliefStride) + Math.floor(i / reliefStride);
        relief.height[node] = macroHeight;
        relief.gain[node] = gain;
      }
      if (nasal > 0) {
        const vestibule = 7 + (0.56 + 0.44 * light) * interior;
        value = lerp(value, vestibule, rimBlend * nasal);
      }
      const bloom =
        7 * hill(0, 4.61, 1.18, 0.47) *
        weight * edge * (1 - lumen) * (1 - cavity);
      const freckle = smoothstep(0.71, 0.96, fastValNoise(x * 24, y * 25)) *
        smoothstep(0.35, 0.88, fastValNoise(x * 4.8, y * 4.3));
      value += bloom - 8 * freckle * weight * edge * (1 - lip) * (1 - lumen);
      if (i >= 2*density && i < 6*density && j >= (2.75 - faceTop)*density && j < (5.5 - faceTop)*density) {
        const k = (j-(2.75 - faceTop)*density)*4*density + i-2*density;
        lips.skin[k] = value;
        lips.coverage[k] = edge * body;
        lips.moisture[k] = edge*light*cheek*sheen;
      }
      // Diffuse irradiance is the only component transported through the dermis.
      // Pore/albedo contrast, lip highlights and follicle roots stay in place.
      diffuseLayer[p / 4] = 112 * (diffuse + scatter);
      transmission[p / 4] = gain * structure * skinMaterial * (0.23 + 0.25 * anatomy.fat);
      image.data[p] = image.data[p + 1] = image.data[p + 2] = value;
      image.data[p + 3] = 255;
    }
  }
  if (surface) {
    const width = density * 3;
    for (let row = 2; row < nasalRows - 2; row++) {
      for (let col = 2; col < width - 2; col++) {
        const i = row * width + col;
        surface.lighting[i] = nasalReliefLight(surface.height, i, width, surface.tissue[i]);
      }
    }
  }
  const scatterOffset = Math.round(density * 0.025);
  for (let j = scatterOffset; j < h - scatterOffset; j++) {
    for (let i = scatterOffset; i < w - scatterOffset; i++) {
      const n = j * w + i;
      if (transmission[n] < 0.002) continue;
      const irradiance = diffuseLayer[n];
      const neighbors = diffuseLayer[n - scatterOffset] + diffuseLayer[n + scatterOffset] +
        diffuseLayer[n - scatterOffset * w] + diffuseLayer[n + scatterOffset * w];
      const diagonal = diffuseLayer[n - scatterOffset * (w + 1)] + diffuseLayer[n + scatterOffset * (w + 1)] +
        diffuseLayer[n - scatterOffset * (w - 1)] + diffuseLayer[n + scatterOffset * (w - 1)];
      const change = (0.19 * neighbors + 0.06 * diagonal - irradiance) * transmission[n];
      const p = n * 4;
      image.data[p] = image.data[p + 1] = image.data[p + 2] = image.data[p] + change;
      if (i >= 2 * density && i < 6 * density && j >= (2.75 - faceTop) * density && j < (5.5 - faceTop) * density) {
        lips.skin[(j - (2.75 - faceTop) * density) * 4 * density + i - 2 * density] += change;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  // Sparse cheek down follows the jaw. Bake once so hairs stay attached to the skin.
  const down = Array.from({ length: 5 }, () => new Path2D());
  const roots = new Path2D();
  for (let k = 0; k < 3200; k++) {
    const side = k % 2 ? 1 : -1;
    const y = 1.56 + 2.89 * hash2D(k, 41);
    const x = side * (1.76 + 1.39 * hash2D(k, 42) - 0.19 * Math.max(0, y - 3));
    if (Math.abs(x) + 0.17 > cheekWidth(x, y + 0.05) || y + 0.21 > chinHeight(x)) continue;
    const tissue = skinProfile(x, y);
    if (hash2D(k, 49) > 0.40 + 0.34 * tissue.buccal + 0.22 * tissue.masseter) continue;
    const length = density * (0.009 + 0.035 * hash2D(k, 43) ** 1.7) * (0.69 + 0.55 * tissue.buccal);
    const highlight = hash2D(k, 50) + 0.15 * smoothstep(1.7, 3.2, Math.abs(x)) * smoothstep(-3, 3, x);
    const strand = down[Math.min(4, Math.floor(5 * highlight))];
    const lean = tissue.fiberAngle + (hash2D(k, 44) - 0.5) * 0.48;
    const px = (4 + x) * density,
      py = (y - faceTop) * density;
    if (length > 2.6) {
      roots.moveTo(px + 0.53, py);
      roots.ellipse(px, py, 0.53, 0.34, lean, 0, Math.PI * 2);
    }
    strand.moveTo(px, py);
    strand.quadraticCurveTo(px + length * (0.36 * lean - 0.20 * side), py + length * 0.49,
      px + length * lean, py + length);
  }
  for (let k = 0; k < down.length; k++) {
    ctx.lineWidth = 0.32 + 0.085 * k;
    const opacity = 0.022 + 0.010 * k;
    ctx.strokeStyle = k === 0 ? 'rgba(18,18,18,0.065)' : 'rgba(245,245,245,' + opacity + ')';
    ctx.stroke(down[k]);
  }
  ctx.fillStyle = 'rgba(34,34,34,0.10)';
  ctx.fill(roots);
  if (nose) nasalHairs(ctx);
  return { canvas, surface, lips, relief };
}

// Eyelid movement resamples the portrait's own material in a feathered window.
// The same surface remains visible underneath the moving window.
function orbitalSkinMotion() {
  const d = lowerDensity;
  const radius = 1.75;
  const top = -1.85;
  const bottom = 1.23;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(2 * radius * d);
  canvas.height = Math.round((bottom - top) * d);
  const ctx = canvas.getContext('2d')!;
  const mask = document.createElement('canvas');
  mask.width = canvas.width;
  mask.height = canvas.height;
  const mctx = mask.getContext('2d')!;
  const image = mctx.createImageData(mask.width, mask.height);
  for (let j = 0; j < mask.height; j++) {
    const y = j / d + top;
    const vertical = smoothstep(top, -1.32, y) * smoothstep(bottom, 0.63, y);
    for (let i = 0; i < mask.width; i++) {
      const x = i / d - radius;
      image.data[4 * (j * mask.width + i) + 3] =
        255 * vertical * smoothstep(radius, 1.15, Math.abs(x));
    }
  }
  mctx.putImageData(image, 0, 0);
  return (
    target: CanvasRenderingContext2D, plate: HTMLCanvasElement, direction: number,
    eyeX: number, eyeY: number, unit: number, displacement: (y: number) => number,
  ) => {
    const sourceX = (4 + direction * 2.01 - radius) * d;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const step = 6;
    let offset = displacement(top) * d;
    for (let row = 0; row < canvas.height; row += step) {
      const span = Math.min(step, canvas.height - row);
      const next = displacement(top + (row + span) / d) * d;
      ctx.drawImage(plate, sourceX, (top - faceTop) * d + row, canvas.width, span,
        0, row + offset, canvas.width, span + next - offset + 0.55);
      offset = next;
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    target.save();
    target.translate(eyeX, eyeY);
    target.scale(direction * unit, unit);
    target.drawImage(canvas, -radius, top, canvas.width / d, canvas.height / d);
    target.restore();
  };
}

/** Cathedral Eye. Static relief is sampled in the same coordinates as live hair roots. */
export function createCathedralEye(): ArtworkRenderer {
  let browUndercoat: HTMLCanvasElement | null = null;
  let skinPadding = 0;
  let skinW = 0;
  let skinH = 0;

  let stroma: Uint8ClampedArray | undefined;
  const lastDilation = [-1, -1];
  let farStroma: Uint8ClampedArray | undefined;
  const farIris = document.createElement('canvas');
  const shadow = document.createElement('canvas');
  shadow.width = 256;
  shadow.height = 144;
  const shadowContext = shadow.getContext('2d')!;
  const lastShadow = [-1, -1];
  const farShadow = document.createElement('canvas');
  farShadow.width = shadow.width;
  farShadow.height = shadow.height;
  const mask = shadowContext.createImageData(shadow.width, shadow.height);
  let irisCanvas: HTMLCanvasElement | null = null;
  const IRIS_SIZE = 480;

  let vessels: { pts: [number, number][]; width: number; alpha: number; shade: number }[] = [];
  let upperLashes: UpperLashDef[] = [];
  let lowerLashes: LowerLashDef[] = [];
  let liveBrowHairs: LiveBrowHair[] = [];
  let liveVellusHairs: LiveVellusHair[] = [];

  const UPPER_COUNT = 138;
  const LOWER_COUNT = 74;

  const LIVE_BROW_COUNT = 420;

  const VELLUS_COUNT = 150;

  let bothEyes = false,
    eyes = true,
    nose = false,
    mouth = false;
  let moveNose: ReturnType<typeof nasalMotion> | undefined;
  let probeLock: { side: number; aim: number; height: number; originY: number } | undefined;
  let probeHint = '';
  let probeDepth: number | null = null;
  const surfaces = new Map<number, ReturnType<typeof faceSurface>>();
  const headMotion: [number, number, number] = [0, 0, 0];
  let facialPose: ReturnType<NonNullable<ArtworkRenderer['facialPose']>>;
  let surfaceKey = 0;
  const liveSkin = new Map<number, ReturnType<typeof createLiveSkin>>();
  const press = contactPatch();
  let skinFrame: { x: number; y: number; scale: number } | undefined;
  let skinGrip = false;
  let moveOrbitalSkin: ReturnType<typeof orbitalSkinMotion> | undefined;
  let closeupAtlas: HTMLCanvasElement | undefined;
  let phase = 0;
  const cheeks = [0, 0];
  const clicks = [-10, -10, -10]; // screen right eye, screen left eye, nose
  const springs = [0, 1].map(() => ({
    upperAngOff: new Float32Array(UPPER_COUNT),
    upperAngVel: new Float32Array(UPPER_COUNT),
    lowerAngOff: new Float32Array(LOWER_COUNT),
    lowerAngVel: new Float32Array(LOWER_COUNT),
    browAngOff: new Float32Array(LIVE_BROW_COUNT),
    browAngVel: new Float32Array(LIVE_BROW_COUNT),
    vellusAngOff: new Float32Array(VELLUS_COUNT),
    vellusAngVel: new Float32Array(VELLUS_COUNT),
  }));

  const PUPIL_SEGS = 48;
  const pupilWob = new Float32Array(PUPIL_SEGS + 1);
  for (let i = 0; i <= PUPIL_SEGS; i++) {
    const a = (i / PUPIL_SEGS) * Math.PI * 2;
    pupilWob[i] = 1 + (fastValNoise(Math.cos(a) * 5.2 + 1.3, Math.sin(a) * 5.2 + 4.7) - 0.5) * 0.044;
  }

  let gazeX = 0;
  let gazeY = 0;
  let saccX = 0;
  let saccY = 0;
  let saccTimer = 1.6;
  let idleFixTimer=2.2,idleFixX=0,idleFixY=.035;
  let squintAmt = 0;
  let browLift = 0;
  let prevOpenAmt = 1;
  let pupilLerp = 0.34;
  let blinkTimer = 4.2;
  let blinkPhase = 0;
  let lastWetBlink = -6;
  let blinkDuration = 0.248, blinkLag = 0.029, doubleBlink = false;
  let exposure = 0.84, cameraLight = 0.5;
  let lastPulseTime = -1;
  let previousX = 0,
    previousY = 0,
    tracking = false,
    startle = 0,
    blinkDepth = 1;
  let aimX = 0,
    aimY = 0;
  // Optional live camera corneal reflection state
  let cameraEnabled = false;
  let camStream: MediaStream | null = null;
  let camVideo: HTMLVideoElement | null = null;
  let camCanvas: HTMLCanvasElement | null = null;
  let camCtx: CanvasRenderingContext2D | null = null;
  let camReady = false;
  let camRequestId = 0;
  let lastCameraFrame = -1;
  const stopCamera = () => {
    camRequestId++;
    lastCameraFrame = -1;
    camReady = false;
    if (camStream) {
      camStream.getTracks().forEach((tr) => tr.stop());
      camStream = null;
    }
    if (camVideo) {
      camVideo.srcObject = null;
      camVideo = null;
    }
  };

  const startCamera = async (onUnavailable?: () => void) => {
    const reqId = ++camRequestId;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      cameraEnabled = false;
      onUnavailable?.();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 480 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      if (reqId !== camRequestId || !cameraEnabled) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      const video = document.createElement('video');
      video.srcObject = stream;
      video.playsInline = true;
      video.muted = true;
      await video.play();
      if (reqId !== camRequestId || !cameraEnabled) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      camStream = stream;
      camVideo = video;
      if (!camCanvas) {
        camCanvas = document.createElement('canvas');
        camCanvas.width = 220;
        camCanvas.height = 220;
        camCtx = camCanvas.getContext('2d', { willReadFrequently: true });
      }
      camReady = true;
    } catch {
      if (reqId === camRequestId) {
        cameraEnabled = false;
        stopCamera();
        onUnavailable?.();
      }
    }
  };

  const updateCameraBuffer = () => {
    if (!camReady || !camVideo || !camCanvas || !camCtx || camVideo.readyState < 2) return;
    const vw = camVideo.videoWidth;
    const vh = camVideo.videoHeight;
    if (vw <= 0 || vh <= 0) return;

    const side = Math.min(vw, vh);
    const sx = (vw - side) * 0.5;
    const sy = (vh - side) * 0.5;
    const size = camCanvas.width;

    if (camVideo.currentTime - lastCameraFrame < 1 / 24) return;
    lastCameraFrame = camVideo.currentTime;
    camCtx.drawImage(camVideo, sx, sy, side, side, 0, 0, size, size);
    const frame = camCtx.getImageData(0, 0, size, size);
    const source = frame.data;
    const dome = camCtx.createImageData(size, size);
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = (2 * (i + 0.5)) / size - 1,
          y = (2 * (j + 0.5)) / size - 1;
        const q = x * x + y * y;
        if (q >= 1) continue;
        const k = 0.73 + 0.27 * q;
        const u = Math.floor((1 - x * k) * size * 0.5),
          v = Math.floor((1 + y * k) * size * 0.5);
        const p = 4 * (v * size + u),
          d = 4 * (j * size + i);
        const grey = 0.213 * source[p] + 0.715 * source[p + 1] + 0.072 * source[p + 2];
        dome.data[d] = dome.data[d + 1] = dome.data[d + 2] = grey;
        dome.data[d + 3] = (36 + 32 * q * q) * smoothstep(1, 0.67, q);
      }
    // Sample the existing reflection buffer, without additional video reads.
    let sum = 0;
    for (let i = 0; i < source.length; i += 64)
      sum += 0.213 * source[i] + 0.715 * source[i + 1] + 0.072 * source[i + 2];
    cameraLight = sum / (255 * Math.ceil(source.length / 64));
    camCtx.putImageData(dome, 0, 0);
  };

  /**
   * Smooth organic diagonal chiaroscuro shadow veil [0 = deep ink black, 1 = lit face].
   */
  const shadowVeil = (x: number, y: number, w: number, h: number, unit: number): number => {
    const t = clamp(y / Math.max(1, h), 0, 1);
    const curveX = lerp(w * 0.06, w * 0.82, Math.pow(t, 1.04)) - Math.sin(t * Math.PI) * unit * 0.34;
    const edgeWarp =
      (fbm2D(t * 3.8 + 1.8, y * 0.0028, 3) - 0.5) * unit * 0.28 +
      (fastValNoise(t * 11.2 + 5.1, y * 0.008) - 0.5) * unit * 0.08;
    const dist = x - (curveX + edgeWarp);
    return smoothstep(-unit * 0.68, unit * 0.74, dist);
  };

  const browShapeAt = (u: number, far: boolean) => {
    const arch = Math.sin(Math.PI * Math.pow(u, far ? 0.86 : 1.08));
    const spineY = (far ? -0.83 : -0.88) - (far ? 0.215 : 0.255) * arch +
      (far ? 0.26 : 0.24) * u ** (far ? 1.9 : 3.2);
    const body = Math.sin(Math.PI * Math.pow(u, far ? 0.53 : 0.65));
    const tail = smoothstep(1, far ? 0.69 : 0.81, u);
    const width = (0.058 + (far ? 0.160 : 0.167) * body) * (0.26 + 0.74 * tail);
    const irregularity = fastValNoise(14 * u, far ? 8.3 : 3.1) - 0.5;
    const x = lerp(far ? -1.15 : -1.26, far ? 1.51 : 1.62, u);
    return { x, spineY: spineY + 0.038 * irregularity, width: width * (1 + 0.27 * irregularity) };
  };

  // Follicle direction changes from the upright head to the converging tail,
  // with independent growth patterns on each side.
  const makeBrowHair = (i: number, far: boolean, undercoat: boolean): LiveBrowHair => {
    const seed = (far ? 41 : 9) + (undercoat ? 71 : 0);
    const a = hash2D(i + seed, 4.2);
    const b = hash2D(i + seed, 8.3);
    const c = hash2D(i + seed, 11.6);
    const d = hash2D(i + seed, 19.2);
    const e = hash2D(i + seed, 25.4);
    const isStray = !undercoat && e < 0.18;
    const u = a ** (far ? 0.88 : 1.12);
    const { x, spineY, width } = browShapeAt(u, far);
    const grain = fastValNoise(u * 29 + seed, (b - c) * 4.2);
    const turn = smoothstep(0.012, far ? 0.27 : 0.37, u);
    const v = (b - c) * (isStray ? 1.85 : 1.11);
    const head = lerp(far ? -1.55 : -1.34, far ? -0.08 : -0.23, turn);
    const tail = (far ? 0.80 : 0.70) * smoothstep(far ? 0.37 : 0.55, 1, u);
    const convergence = -0.62 * v * smoothstep(0.10, 0.53, u);
    const tuft = 0.45 * (grain - 0.5) + (d - 0.5) * (isStray ? 0.88 : 0.39);
    const taper = smoothstep(0, far ? 0.12 : 0.085, u) * smoothstep(1, 0.86, u);
    const gap = far ? (u - 0.68) / 0.047 : (u - 0.29) / 0.057;
    const smallGap = 1 - (far ? 0.44 : 0.33) * Math.exp(-gap * gap);
    return {
      u,
      v,
      bxRel: x + 0.062 * (e - 0.5),
      byRel: spineY + width * v,
      baseAng: head + tail + convergence + tuft,
      lenScale: (0.052 + 0.156 * Math.sin(Math.PI * (0.17 + 0.77 * u))) *
        (0.61 + 0.71 * c) * (0.77 + 0.23 * taper) * (undercoat ? 0.85 : 1),
      curve: (c - 0.5) * 0.48 + 0.17 * Math.tanh(-2.6 * v) + (far ? 0.06 : -0.035),
      rootHalfWScale: (0.0018 + 0.0036 * d ** 1.12) * (isStray ? 0.61 : 1),
      tone: Math.round(11 + 44 * c + (isStray ? 25 : 0)),
      alpha: (0.47 + 0.51 * b) * (0.29 + 0.71 * taper) * (0.60 + 0.40 * grain) *
        smallGap * (far ? 0.93 : 1),
      sheen: !undercoat && !isStray && d > (far ? 0.85 : 0.78) && u > 0.11 && u < 0.89,
      isStray,
      seed: e,
      veil: 1,
    };
  };

  /** Builds delicate branching episcleral capillary vessels inside both sclera corners. */
  const buildVessels = (seed = 0) => {
    const sample = (x: number, y: number) => hash2D(x + seed, y);
    vessels = [];
    for (let side = -1; side <= 1; side += 2) {
      const count = side < 0 ? 14 : 13;
      for (let i = 0; i < count; i++) {
        const s1 = sample(i * 3.17 + side * 7.3, 4.91);
        const s2 = sample(i * 1.93, 9.21 + side * 2.1);
        let vx = side * (0.95 + s1 * 0.05);
        let vy = (s2 - 0.5) * 0.56;
        const pts: [number, number][] = [[vx, vy]];
        let ang = side < 0 ? (s1 - 0.5) * 0.58 : Math.PI + (s1 - 0.5) * 0.58;
        const segs = 16 + Math.floor(s1 * 12);
        for (let s = 0; s < segs; s++) {
          ang += (fastValNoise(s * 0.55 + i * 2.3, side * 3.7) - 0.5) * 0.9;
          vx += Math.cos(ang) * 0.036;
          vy += Math.sin(ang) * 0.036;
          if (Math.hypot(vx, vy) < 0.44 || Math.abs(vy) > 0.68) break;
          pts.push([vx, vy]);
        }
        vessels.push({
          pts,
          width: 0.002 + s1 * 0.0028,
          alpha: 0.14 + s2 * 0.19,
          shade: Math.round(52 + s1 * 38),
        });

        if (pts.length > 7) {
          const forks = i % 2 === 0 ? 2 : 1;
          for (let fk = 0; fk < forks; fk++) {
            const branchIdx = Math.min(
              pts.length - 2,
              3 + Math.floor(sample(i + fk * 9.1, side * 3.2) * (pts.length - 5)),
            );
            let [bx, by] = pts[branchIdx];
            let bAng =
              Math.atan2(pts[branchIdx + 1][1] - by, pts[branchIdx + 1][0] - bx) +
              (fk % 2 === 0 ? 1 : -1) * (0.48 + sample(i * 4.3, fk) * 0.45);
            const bPts: [number, number][] = [[bx, by]];
            for (let s = 0; s < 9; s++) {
              bAng += (sample(s * 1.4 + i, side * 5.7 + fk) - 0.5) * 0.72;
              bx += Math.cos(bAng) * 0.028;
              by += Math.sin(bAng) * 0.028;
              if (Math.hypot(bx, by) < 0.44 || Math.abs(by) > 0.65) break;
              bPts.push([bx, by]);
            }
            vessels.push({
              pts: bPts,
              width: 0.0012 + s2 * 0.0012,
              alpha: 0.09 + s1 * 0.11,
              shade: Math.round(68 + s2 * 30),
            });
          }
        }
      }
    }
  };

  /** Pre-computes staggered 3-row organic upper lashes, lower lashes, LIVE brow hairs & LIVE facial vellus hairs. */
  const buildHairSystems = (seed = 0) => {
    const sample = (x: number, y: number) => hash2D(x + seed, y);
    upperLashes = [];
    const clumpCenters: number[] = [];
    for (let c = 0; c < 16; c++) {
      clumpCenters.push(clamp(c / 15 + (sample(c * 3.7, 1.9) - 0.5) * 0.035, 0, 1));
    }

    for (let i = 0; i < UPPER_COUNT; i++) {
      const h1 = sample(i * 1.73, 3.19);
      const h2 = sample(i * 4.11, 8.27);
      const h3 = sample(i * 2.89, 5.41);
      const h4 = sample(i * 6.37, 2.09);

      const row = i % 3;
      const f = clamp(i / (UPPER_COUNT - 1) + (h1 - 0.5) * 0.026 + (row - 1) * 0.004, 0, 1);
      const nx = lerp(-0.84, 1.0, f);

      let nearest = f;
      let bestDist = 99;
      for (let c = 0; c < clumpCenters.length; c++) {
        const d = Math.abs(clumpCenters[c] - f);
        if (d < bestDist) {
          bestDist = d;
          nearest = clumpCenters[c];
        }
      }
      const clumpBias = clamp((nearest - f) * (4.8 + h4 * 3.5), -0.22, 0.22);
      const lenProfile = Math.sin(Math.pow(f, 0.7) * Math.PI * 0.94);
      const rowLenMod = row === 1 ? 1.08 : row === 2 ? 0.92 : 0.78;
      const lenScale = (0.048 + lenProfile * 0.255 + f * 0.048) * (0.62 + h3 * 0.62) * rowLenMod;

      upperLashes.push({
        f,
        row,
        nx,
        lenScale,
        baseSpread: (h1 - 0.5) * 0.34 + (h4 - 0.5) * 0.16,
        curl: (0.58 + h2 * 0.78) * (row === 0 ? 0.9 : 1.08),
        clumpBias,
        rootWidthScale: (0.0033 + lenProfile * 0.0052 + h2 * 0.0026) * (row === 0 ? 0.85 : 1.05),
        tone: Math.round(6 + h3 * 28 + (row === 0 ? 4 : 0)),
        alpha: (0.66 + h2 * 0.34) * (row === 0 ? 0.82 : 1.0),
        highlight: h4 > 0.85 && f > 0.2 && f < 0.9,
        seed1: h1,
        seed2: h2,
      });
    }

    // Lower lashes (74 delicate, natural, slightly clumped curved hairs)
    lowerLashes = [];
    const lowClumps: number[] = [];
    for (let c = 0; c < 12; c++) {
      lowClumps.push(clamp(c / 11 + (sample(c * 2.9, 6.3) - 0.5) * 0.05, 0, 1));
    }
    for (let i = 0; i < LOWER_COUNT; i++) {
      const h1 = sample(i * 2.13, 9.41);
      const h2 = sample(i * 3.71, 1.83);
      const h3 = sample(i * 5.07, 4.12);
      const h4 = sample(i * 7.29, 2.71);
      const f = clamp(i / (LOWER_COUNT - 1) + (h1 - 0.5) * 0.036, 0, 1);
      const nx = lerp(-0.58, 0.96, f);

      let nearest = f;
      let bestDist = 99;
      for (let c = 0; c < lowClumps.length; c++) {
        const d = Math.abs(lowClumps[c] - f);
        if (d < bestDist) {
          bestDist = d;
          nearest = lowClumps[c];
        }
      }
      const clumpBias = clamp((nearest - f) * 5.0, -0.24, 0.24);
      const lenScale = (0.028 + Math.sin(Math.pow(f, 0.78) * Math.PI * 0.92) * 0.1) * (0.55 + h2 * 0.7);
      lowerLashes.push({
        f,
        nx,
        lenScale,
        spread: (h1 - 0.5) * 0.36,
        curl: 0.48 + h3 * 0.65,
        clumpBias,
        rootWidthScale: 0.0023 + h2 * 0.0024,
        tone: Math.round(14 + h2 * 40),
        alpha: 0.44 + h1 * 0.42,
        highlight: h4 > 0.88 && f > 0.15 && f < 0.85,
        seed1: h1,
        seed2: h2,
      });
    }

    liveBrowHairs = Array.from({ length: LIVE_BROW_COUNT }, (_, i) => makeBrowHair(i, seed !== 0, false));

    // --- 340 LIVE FINE VELLUS & REAL STRAY FACIAL HAIRS (temple wisps, glabella, cheek fuzz) ---
    liveVellusHairs = [];
    for (let i = 0; i < VELLUS_COUNT; i++) {
      const h1 = sample(i * 2.31, 4.17);
      const h2 = sample(i * 5.09, 1.83);
      const h3 = sample(i * 3.77, 8.91);
      const zone = i % 3;
      let bxRel: number;
      let byRel: number;
      let baseAng: number;
      let lenScale: number;
      if (zone === 0) {
        // Fine dark & silver hair wisps curving softly near outer temple & brow tail
        bxRel = lerp(1.22, 2.25, h1);
        byRel = lerp(-1.12, 0.92, h2);
        baseAng = 0.72 + (h3 - 0.5) * 0.5;
        lenScale = 0.065 + h3 * 0.11;
      } else if (zone === 1) {
        // Delicate inner brow & glabella real stray hairs
        bxRel = lerp(-1.35, 0.18, h1);
        byRel = lerp(-1.26, -0.78, h2);
        baseAng = -0.92 + (h3 - 0.5) * 0.65;
        lenScale = 0.05 + h3 * 0.068;
      } else {
        // Subtle sunlit cheek & infraorbital downy peach fuzz catching rim light
        bxRel = lerp(-0.18, 1.55, h1);
        byRel = lerp(0.54, 1.48, h2);
        baseAng = 0.62 + (h3 - 0.5) * 0.48;
        lenScale = 0.044 + h3 * 0.058;
      }
      const isLight = h3 > 0.42;
      liveVellusHairs.push({
        bxRel,
        byRel,
        baseAng,
        lenScale,
        curve: (h2 - 0.5) * 0.28,
        tone: isLight ? 240 : 28,
        alpha: isLight ? 0.08 + h2 * 0.13 : 0.08 + h2 * 0.11,
        isLight,
        zone,
        seed: h1,
        veil: 1,
      });
    }
  };

  const anatomy = () => ({ vessels, upperLashes, lowerLashes, liveBrowHairs, liveVellusHairs });
  let opposite: ReturnType<typeof anatomy>;
  let farBrowUndercoat: HTMLCanvasElement | null = null;
  const bakeIris = (seed = 0) => {
    const size = IRIS_SIZE;
    if (!irisCanvas) {
      irisCanvas = document.createElement('canvas');
      irisCanvas.width = size;
      irisCanvas.height = size;
    }
    const ictx = irisCanvas.getContext('2d');
    if (!ictx) return;

    const half = size * 0.5;
    const img = ictx.createImageData(size, size);
    const data = img.data;

    for (let py = 0; py < size; py++) {
      const ny = (py - half) / half;
      for (let px = 0; px < size; px++) {
        const nx = (px - half) / half;
        const r = Math.hypot(nx, ny);
        const idx = (py * size + px) * 4;
        if (r > 1.0) {
          data[idx + 3] = 0;
          continue;
        }

        const ang = Math.atan2(ny, nx);
        const w1 = fastValNoise(nx * 2.6 + 4.3 + seed, ny * 2.6 + 1.7) - 0.5;
        const w2 = fastValNoise(nx * 6.2 - 2.1 - seed, ny * 6.2 + 6.4) - 0.5;
        const warpA = ang + seed * 0.29 + w1 * 0.46 + w2 * 0.16;
        const cw = Math.cos(warpA);
        const sw = Math.sin(warpA);

        const sector = fbm2D(cw * 2.1 + 3.8, sw * 2.1 + 7.2, 2);
        const midTone = lerp(0.222, 0.329, sector);
        const subStroma = fastValNoise(cw * 12.0 + r * 4.0, sw * 12.0 + r * 4.4);
        const collR = 0.46 + (fastValNoise(cw * 3.8 + 2.2, sw * 3.8 + 8.1) - 0.5) * 0.1;
        const innerZone = smoothstep(collR + 0.03, 0.24, r);

        const cryptField = fbm2D(cw * 4.8 + 18.2, sw * 4.8 + r * 2.8, 2);
        const cryptMask = smoothstep(0.32, 0.46, r) * smoothstep(0.92, 0.62, r);
        const cryptPit = smoothstep(0.62, 0.81, cryptField) * cryptMask;

        const furrowMod = fastValNoise(nx * 4.8 + 1.2, ny * 4.8 - 3.3);
        const edgeField = fastValNoise(cw * 4.6 - 5.6, sw * 4.6 + 2.7);
        const furrow =
          Math.pow(0.5 + 0.5 * Math.sin(r * (27 + 13 * edgeField) + furrowMod * 5.8), 3.2) *
          smoothstep(0.56, 0.86, r) *
          smoothstep(0.32, 0.72, furrowMod) *
          0.112;

        const lightBowl = clamp(0.49 + (nx * (seed ? -0.36 : 0.36) + ny * 0.68) * 0.57, 0.13, 1);
        const limbusEdge = 0.77 + (fastValNoise(cw * 6.5, sw * 6.5) - 0.5) * 0.06;
        const limbus = smoothstep(limbusEdge, 0.985, r);

        let lum = midTone + (subStroma - 0.42) * 0.18 - innerZone * 0.075 - cryptPit * 0.11 - furrow;
        const flow = ang + 0.11 * w1 + 0.045 * w2 + 0.017 * (fastValNoise(nx * 15, ny * 15) - 0.5);
        const strand = (scale: number, k: number) =>
          fastValNoise(Math.cos(flow) * scale + r * k, Math.sin(flow) * scale - r * k);
        const ridge = collR + 0.09 + 0.085 * (strand(18, 3) - 0.5);
        const crypt = smoothstep(0.51, 0.79, strand(15, 10)) * Math.exp(-(((r - ridge) / 0.14) ** 2));
        const fiberContrast = (0.45 + 0.55 * smoothstep(0.22, 0.77, sector)) *
          (1 - 0.74 * smoothstep(0.62, 0.97, r));
        lum +=
          0.14 +
          fiberContrast * (0.155 * (strand(37, 6) - 0.5) + 0.071 * (strand(97, 13) - 0.5) +
            0.040 * (strand(156, 18) - 0.5) * (0.45 + sector)) +
          (0.047 + 0.064 * strand(33, 12)) * Math.exp(-(((r - ridge) / 0.034) ** 2)) -
          0.116 * crypt;
        lum *= lerp(0.73, 1.09, lightBowl) * (1 - limbus * (0.31 + 0.15 * edgeField));

        const grain = (hash2D(px * 0.83, py * 0.91) - 0.5) * 0.025;
        const v = Math.round(clamp(lum + grain, 0.015, 0.94) * 255);
        const ruff = Math.exp(-(((r - 0.343 - 0.012 * (strand(43, 3) - 0.5)) / 0.022) ** 2));
        const alpha = Math.round(255 * (1 - 0.37 * ruff));

        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = Math.min(255, Math.round(v * 0.992));
        data[idx + 3] = alpha;
      }
    }
    if (seed) {
      farIris.width = farIris.height = size;
      farStroma = data;
    } else stroma = data;
    lastDilation.fill(-1);
  };

  // Cache the fine brow undercoat on a transparent canvas.
  const bakeBrowUndercoat = (w: number, viewportHeight: number) => {
    // Reserve overscan for the wider two-eye framing.
    skinPadding = Math.ceil(viewportHeight * 0.25);
    const h = viewportHeight + 2 * skinPadding;
    if (w <= 0 || h <= 0) return;
    skinW = w;
    skinH = viewportHeight;

    browUndercoat = document.createElement('canvas');
    browUndercoat.width = w;
    browUndercoat.height = h;
    const sctx = browUndercoat.getContext('2d');
    if (!sctx) return;

    const eyeCX = w * 0.57;
    const eyeCY = viewportHeight * 0.52 + skinPadding;
    const unit = Math.min(w * 0.185, viewportHeight * 0.255);

    farBrowUndercoat = document.createElement('canvas');
    farBrowUndercoat.width = w;
    farBrowUndercoat.height = h;
    const far = farBrowUndercoat.getContext('2d')!;
    for (const bctx of [sctx, far]) {
      const isFar = bctx === far;
      // A light root shadow follows the irregular distribution of follicles.
      for (let i = 0; i < 23; i++) {
        const u = (i + 0.5) / 23;
        const shape = browShapeAt(u, isFar);
        const x = eyeCX + unit * shape.x;
        const y = eyeCY + unit * shape.spineY;
        const radius = unit * (0.067 + shape.width * 0.87);
        const veil = shadowVeil(x, y, w, h, unit);
        const opacity = (isFar ? 0.085 : 0.11) * veil *
          smoothstep(0, 0.26, u) * smoothstep(1, 0.68, u);
        const fade = bctx.createRadialGradient(x, y, 0, x, y, radius);
        fade.addColorStop(0, `rgba(26,24,23,${opacity})`);
        fade.addColorStop(1, 'rgba(26,24,23,0)');
        bctx.fillStyle = fade;
        bctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      }
      for (let i = 0; i < (isFar ? 864 : 1010); i++) {
        const hair = makeBrowHair(i, isFar, true);
        const x = eyeCX + hair.bxRel * unit;
        const y = eyeCY + hair.byRel * unit;
        const veil = shadowVeil(x, y, w, h, unit);
        const a = hair.baseAng;
        const len = hair.lenScale * unit;
        const width = Math.max(0.19, hair.rootHalfWScale * unit);
        const tone = hair.tone;
        const alpha = hair.alpha * veil;
        bctx.fillStyle = `rgba(${tone},${tone},${tone},${alpha})`;
        drawTaperedHair(bctx, x, y,
          x + Math.cos(a - 0.22 * hair.curve) * len * 0.43,
          y + Math.sin(a - 0.22 * hair.curve) * len * 0.43,
          x + Math.cos(a + hair.curve) * len,
          y + Math.sin(a + hair.curve) * len, width, width * 0.54);
      }
    }

    // Cache the follicle lighting for each brow and the live facial down.
    for (const brow of [liveBrowHairs, opposite?.liveBrowHairs ?? []]) {
      for (const hair of brow) {
        hair.veil = shadowVeil(eyeCX + hair.bxRel * unit, eyeCY + hair.byRel * unit, w, h, unit);
      }
    }
    for (let i = 0; i < liveVellusHairs.length; i++) {
      const vItem = liveVellusHairs[i];
      vItem.veil = shadowVeil(eyeCX + vItem.bxRel * unit, eyeCY + vItem.byRel * unit, w, h, unit);
    }
  };

  return {
    init(width, height) {
      gazeX = 0;
      aimX = aimY = startle = 0;
      tracking = false;
      gazeY = 0;
      saccX = 0;
      saccY = 0;
      saccTimer = 1.6;
      idleFixTimer=2.2;idleFixX=0;idleFixY=.035;
      squintAmt = 0;
      browLift = 0;
      prevOpenAmt = 1;
      for (const side of springs) for (const values of Object.values(side)) values.fill(0);
      pupilLerp = 0.34;
      blinkTimer = 4.2;
    blinkPhase = 0;
    lastWetBlink = -6;
    blinkDuration = 0.248;
      blinkLag = 0.029;
      doubleBlink = false;
      exposure = 0.84;
      cameraLight = 0.5;
      lastPulseTime = -1;
      buildVessels(41);
      buildHairSystems(17);
      opposite = anatomy();
      buildVessels();
      buildHairSystems();
      bakeIris();
      bakeBrowUndercoat(width, height);
    },
    setCameraReflection(enabled, onUnavailable) {
      if (enabled === cameraEnabled && (enabled ? camStream !== null : true)) return;
      cameraEnabled = enabled;
      if (enabled) {
        void startCamera(onUnavailable);
      } else {
        stopCamera();
      }
    },
    beginSkinContact(px, py) {
      if (!skinFrame || probeLock) return false;
      const x = (px - skinFrame.x) / skinFrame.scale;
      const y = (py - skinFrame.y) / skinFrame.scale;
      if (skinMask(x, y, nose) < 0.65) return false;
      press.start(x, y);
      skinGrip = true;
      return true;
    },
    endSkinContact() {
      press.end();
      skinGrip = false;
    },
    headMotion() {
      return headMotion;
    },
    facialPose() {
      return facialPose;
    },
    interactionHint() {
      return probeHint;
    },
    interactionDepth() {
      return probeDepth;
    },
    setFaceParts(showEyes, visible, showNose, showMouth) {
      probeLock = undefined;
      press.end();
      skinGrip = false;
      skinFrame = undefined;
      probeHint = '';
      probeDepth = null;
      eyes = showEyes;
      nose = showNose;
      mouth = showMouth;
      clicks.fill(-10);
      surfaces.forEach(layer => layer.lips.reset());
      cheeks.fill(0);
      bothEyes = visible;
      if (visible && !farStroma) bakeIris(7.37);
    },
    resize(width, height) {
      if (upperLashes.length && (skinW !== width || skinH !== height))
        bakeBrowUndercoat(width, height);
    },
    render(ctx, time, dt, pointer: PointerState, width, height, reducedMotion, headCapture = false) {
      surfaceKey = (nose ? 1 : 0) + (headCapture ? 2 : 0);
      if (!headCapture && (!browUndercoat || width !== skinW || height !== skinH)) {
        bakeBrowUndercoat(width, height);
      }
      if (!irisCanvas) {
        bakeIris();
      }
      if (upperLashes.length === 0 || liveBrowHairs.length === 0) {
        buildHairSystems();
      }

      const eyeCX = width * 0.57;
      const eyeCY = height * 0.52;
      const unit = Math.min(width * 0.185, height * 0.255);
      if (!reducedMotion)
        phase += dt * (1.31 + 0.11 * Math.sin(0.47 * time) + 0.06 * Math.sin(0.93 * time));
      const cycle = (phase / (2 * Math.PI)) % 1;
      const breath = reducedMotion
        ? 0
        : (smoothstep(0, 0.35, cycle) * (1 - smoothstep(0.35, 0.86, cycle)) - 0.44) *
          (0.092 + 0.016 * Math.sin(time * 0.68));
      const breathY = -breath * unit * 0.16;

      // Involuntary human micro-saccades
      if (!reducedMotion) {
        saccTimer -= dt;
        if (saccTimer <= 0) {
          saccTimer = 1.2 + hash2D(time * 3.1, 4.7) * 2.2;
          saccX = (hash2D(time * 7.3, 1.9) - 0.5) * 0.09;
          saccY = (hash2D(time * 5.1, 8.3) - 0.5) * 0.06;
        }
      }

      // Keep the original close-up surface and frame two orbital regions around the nose.
      const center = bothEyes ? width / 2 : eyeCX;
      const scale = bothEyes ? Math.max(0.69, width / 2 / (width - eyeCX + unit * 2.01)) : 1;
      const separation = bothEyes ? unit * 2.01 * scale : 0;
      const extended = nose || mouth;
      const left = eyes ? (bothEyes ? -4 : -1.94) : mouth ? -2.37 : -1.72;
      const right = eyes ? 4 : -left;
      const top = eyes ? -1.74 : nose ? 0.17 : 2.76;
      const bottom = mouth ? (eyes ? 5.63 : 5.55) : 2.65;
      const inset = Math.min(width * 0.18, 90);
      const cardScale = Math.min((width - inset - 20) / (right - left), (height * 0.97) / (bottom - top));
      const originX = Math.max((width - cardScale * (left + right)) / 2, inset + 10 - left * cardScale);
      const originY = (height - cardScale * (top + bottom)) / 2;
      const eyeUnit = unit * scale;
      const mid = bothEyes ? center : eyeCX - 2.01 * unit;
      const nasalX = pointer.active ? (pointer.x - originX) / cardScale : 5,
        nasalY = pointer.active ? (pointer.y - originY) / cardScale : 5;
      if (!nose || reducedMotion || !pointer.active || pointer.cancelInteraction) probeLock = undefined;
      if (!surfaces.has(surfaceKey)) surfaces.set(surfaceKey, faceSurface(nose, headCapture));
      if (extended && !headCapture && !reducedMotion && !liveSkin.has(surfaceKey)) {
        const { canvas: atlas, relief } = surfaces.get(surfaceKey)!;
        const field = createCheekField(atlas.width, atlas.height, lowerDensity, faceTop, nose, relief);
        liveSkin.set(surfaceKey, createLiveSkin(atlas, field) ?? createCpuSkin(atlas, field));
      }
      skinFrame = extended && !reducedMotion ? { x: originX, y: originY + breathY * cardScale / eyeUnit, scale: cardScale } : undefined;
      if (!skinFrame || !pointer.down || !pointer.active || pointer.cancelInteraction) {
        press.end();
        skinGrip = false;
      }
      const skinY = skinFrame ? (pointer.y - skinFrame.y) / cardScale : nasalY;
      const hoverSkin = skinFrame && (headCapture || liveSkin.get(surfaceKey)) && pointer.active && !probeLock && !pointer.cancelInteraction
        ? smoothstep(0.34, 0.85, skinMask(nasalX, skinY, nose)) : 0;
      const partner = skinFrame && pointer.skinPartner ? {
        x: (pointer.skinPartner.x - skinFrame.x) / skinFrame.scale,
        y: (pointer.skinPartner.y - skinFrame.y) / skinFrame.scale,
      } : undefined;
      const deformed = press.step(dt, nasalX, skinY, nose, pointer.skinPressure, pointer.skinPinch, partner);
      const lips = mouth ? surfaces.get(surfaceKey)?.lips : undefined;
      if (pointer.cancelInteraction) lips?.reset();
      const latest = pointer.pulses.at(-1);
      if (latest && latest.time > lastPulseTime) {
        lastPulseTime = latest.time;
        const x = extended ? (latest.x - originX) / cardScale : (latest.x - mid) / eyeUnit;
        const y = extended ? (latest.y - originY) / cardScale : (latest.y - eyeCY) / eyeUnit;
        const inside = extended
          ? x >= left &&
            x <= right &&
            y >= top &&
            y <= bottom &&
            Math.abs(x) + 0.32 * Math.max(0, y - 3.05) ** 1.8 < 3.88
          : latest.x >= 0 && latest.x <= width && latest.y >= 0 && latest.y <= height;
        let toggledProbe = false;
        if (nose && !reducedMotion && pointer.active && !pointer.cancelInteraction) {
          if (probeLock) {
            probeLock = undefined;
            toggledProbe = true;
          } else {
            const opening = aperture(x / nasalWidth(y), y);
            if (inside && opening.r < 1.12) {
              probeLock = { side: x < 0 ? -1 : 1, aim: clamp(opening.u, -0.65, 0.65),
              height: clamp(opening.v, -0.70, 0.70), originY: y };
              toggledProbe = true;
            }
          }
        }
        const handled = !toggledProbe && !pointer.cancelInteraction && lips?.click(x, y);
        if (inside && !handled && !toggledProbe && !(mouth && Math.abs(x) < 1.94 && y > 2.8 && y < 4.56)) {
          const eyeHit = (cx: number) =>
            ((x - cx) / 1.16) ** 2 + (y / 0.64) ** 2 <= 1 ||
            (Math.abs(x - cx) < 1.48 && y < -0.47 && y > -1.45);
          const hit =
            eyes && eyeHit(2.01)
              ? 0
              : bothEyes && eyeHit(-2.01)
                ? 1
                : nose &&
                    (((x / nasalWidth(y)) / 1.19) ** 2 + ((y - 1.95) / 0.59) ** 2 < 1 ||
                      (Math.abs(x) < 0.55 && y > -0.45 && y < 2))
                  ? 2
                  : -1;
          if (hit < 0) clicks.fill(time);
          else clicks[hit] = time;
        }
      }
      const overNostril = nose && !reducedMotion && pointer.active && !pointer.down &&
        aperture(nasalX / nasalWidth(nasalY), nasalY).r < 1.25;
      probeHint = probeLock
        ? 'Move up to insert · Down to withdraw · Click or Esc to stop'
        : overNostril ? 'Click to use the probe · Move up or down' : '';
      const mouthHint = lips?.update(nasalX, nasalY, dt, reducedMotion);
      if (mouthHint && !probeLock) probeHint = mouthHint;
      if (!probeHint && hoverSkin > 0.64 && !skinGrip) probeHint = 'Press or drag · Alt + drag to pinch · Shift + drag to pan';
      const response = (index: number, duration: number) => {
        const t = (time - clicks[index]) / duration;
        return reducedMotion ? 0 : smoothstep(0, 0.31, t) * (1 - smoothstep(0.44, 1, t));
      };
      ctx.save();
      if (extended) {

        ctx.translate(originX, originY);
        ctx.scale(cardScale, cardScale);
        ctx.beginPath();
        ctx.roundRect(left, top, right - left, bottom - top, 0.12);
        ctx.clip();
        ctx.fillStyle = '#080808';
        ctx.fillRect(left, top, right - left, bottom - top);
        ctx.save();
        const ratio = cardScale / eyeUnit;
        ctx.scale(1 / eyeUnit, 1 / eyeUnit);
        ctx.translate(-mid, -eyeCY);
        pointer = {
          ...pointer,
          x: mid + (pointer.x - originX) / ratio,
          y: eyeCY + (pointer.y - originY) / ratio,
          vx: pointer.vx / ratio,
          vy: pointer.vy / ratio,
        };
      }
      // Face UVs still gate touch, proximity, and probe interactions.
      // A separate screen-space target keeps the gaze alive off the mesh.
      // Human idle gaze alternates stable fixations and occasional
      // saccades, rather than a continuously oscillating eye pendulum.
      if(headCapture&&!pointer.gazeTarget&&!pointer.active&&!reducedMotion){
        idleFixTimer-=dt;
        if(idleFixTimer<=0){
          const shift=hash2D(time*2.1,12.7);
          idleFixX=(hash2D(time*3.9,21.4)-.5)*(shift>.83?.31:.13);
          idleFixY=.035+(hash2D(time*4.6,8.7)-.5)*(shift>.83?.17:.07);
          idleFixTimer=2.1+4.3*hash2D(time*1.8,11.8);
        }
      }
      const tGazeX = (pointer.gazeTarget?.x ?? (pointer.active
        ? clamp((pointer.x - center) / (width * 0.42), -1, 1)
        : headCapture?idleFixX:Math.sin(time * 0.34) * 0.15)) + saccX;
      const tGazeY = (pointer.gazeTarget?.y ?? (pointer.active
        ? clamp((pointer.y - eyeCY) / (height * 0.42), -1, 1)
        : headCapture?idleFixY:Math.cos(time * 0.25) * 0.065)) + saccY;
      const distance = Math.hypot(tGazeX - gazeX, tGazeY - gazeY);
      const follow = 1 - Math.exp(-dt * (headCapture ? 13 + 18 * smoothstep(0.08, 0.65, distance) : 16));
      aimX = lerp(aimX, clamp(tGazeX, -1, 1), follow);
      aimY = lerp(aimY, clamp(tGazeY, -1, 1), follow);
      gazeX = lerp(gazeX, aimX, follow);
      gazeY = lerp(gazeY, aimY, follow);

      // Proximity drives protective squint, expressive brow furrow/lift & smooth pupil light reflex
      const pDist = pointer.active
        ? Math.hypot(Math.abs(pointer.x - center) - separation, pointer.y - eyeCY) / scale
        : unit * 2.2;
      const prox = clamp(1 - pDist / (unit * 1.45), 0, 1);
      const jump =
        tracking && pointer.active ? Math.hypot(pointer.x - previousX, pointer.y - previousY) / unit : 0;
      tracking = pointer.active;
      previousX = pointer.x;
      previousY = pointer.y;
      startle = reducedMotion ? 0 : Math.max(startle * Math.exp(-dt * 5), smoothstep(0.35, 1.9, jump));
      // A neutral portrait has resting orbicularis tone. The earlier
      // fully elevated lid and startle response gave a fixed frightened
      // stare, even when the cursor was not interacting with the eye.
      const restingTone=headCapture?.190:0;
      const targetSquint=restingTone+prox*prox*(headCapture&&!pointer.down?.060:.19)+startle*(headCapture?.065:.21);
      squintAmt = lerp(squintAmt, targetSquint, 1 - Math.exp(-dt * 6.5));

      // Live expressive brow elevation: lifts when looking up, knits downward slightly when squinting/pressing!
      const targetBrowLift =
        gazeY * unit * 0.065 +
        unit * ((headCapture?.009:.022)*startle + (headCapture?-.009:0)+(reducedMotion ? 0 : 0.008 * Math.sin(time * 1.17))) +
        squintAmt * unit * (headCapture?.073:.12) -
        (pointer.active && pointer.y < eyeCY - unit * 0.5 ? prox * unit * 0.04 : 0);
      browLift = lerp(browLift, targetBrowLift, 1 - Math.exp(-dt * 6.8));

      const lightTarget = pointer.active
        ? lerp(0.4, 0.255, prox) + Math.sin(time * 1.25) * 0.014
        : 0.335 + Math.sin(time * 1.0) * 0.022;
      if (headCapture && !reducedMotion) {
        const ambient = pointer.eyeLight ?? 0.84;
        const light = cameraEnabled && camReady ? 0.45 * ambient + 0.55 * cameraLight : ambient;
        exposure = lerp(exposure, light, 1 - Math.exp(-dt * 5.6));
        const drift = 0.009 * Math.sin(time * 1.26) + 0.005 * Math.sin(time * 2.87 + 0.49);
        // The portrait reference has a relaxed, relatively full pupil.
        // Keep physiological light response rather than pinning it at
        // a fixed diameter; the range is centered around ~half the iris.
        const target = clamp(.62 - .145 * exposure - .032 * prox + drift + .013 * startle, .34, .63);
        const rate = (target < pupilLerp ? 4.45 : 1.96) * (1 + 0.08 * Math.sin(time * 0.76));
        pupilLerp = lerp(pupilLerp, target, 1 - Math.exp(-dt * rate));
      } else pupilLerp = lerp(pupilLerp, (headCapture?.49:lightTarget) + (headCapture?.02:.052) * startle, 1 - Math.exp(-dt * 7.2));

      // Spontaneous blinks are shared. Deliberate reactions are local.
      if (!reducedMotion) {
        if (blinkPhase > 0) {
          const next = blinkPhase + dt / blinkDuration;
          // Never skip the sealed pose, even on a slow frame.
          blinkPhase = blinkPhase < 0.4 && next > 0.4 ? 0.4 : next;
          if (blinkPhase >= 1) {
            blinkPhase = 0;
            if (blinkDepth > 0.82) lastWetBlink = time;
            doubleBlink = !doubleBlink && hash2D(time, 1) < 0.116;
            blinkTimer = doubleBlink ? 0.115 + 0.089 * hash2D(time, 4) : 2.35 + hash2D(time, 3.7) * 4.65;
          }
        } else {
          blinkTimer -= dt;
          if (blinkTimer <= 0) {
            blinkDepth = hash2D(time, 5) < 0.19 ? 0.53 + 0.28 * hash2D(time, 7) : 1;
            blinkDuration = (0.213 + 0.084 * hash2D(time, 2)) * (0.79 + 0.21 * blinkDepth);
            blinkLag = 0.012 + 0.033 * hash2D(time, 6);
            blinkPhase = 0.001;
          }
        }
      }
      const blinkCurve =
        blinkDepth * smoothstep(0, 0.34, blinkPhase) * (1 - smoothstep(0.46, 1, blinkPhase));
      const openAmt = clamp((1 - squintAmt) * (1 - blinkCurve), 0, 1);
      const lidVel = (openAmt - prevOpenAmt) / Math.max(0.004, dt);
      prevOpenAmt = openAmt;
      const lowerLift = clamp(squintAmt * 0.9 + blinkCurve * 0.25+(headCapture?.049:0), 0, 1);

      const recoil = (index: number, peak: number) => {
        const t = (time - clicks[index]) / peak;
        return reducedMotion || t <= 0 || t >= 10 ? 0 : t * Math.exp(1 - t) * smoothstep(10, 7, t);
      };
      const still = reducedMotion || !mouth;
      // Occasional lip compression between breaths, independent of clicks.
      const rest = Math.sin(0.68*time + 0.72*Math.sin(0.37*time));
      const jaw = still ? 0 : smoothstep(0.913, 0.994, rest);
      headMotion[0] = breath * 6;
      headMotion[1] = jaw;
      headMotion[2] = browLift / unit + 0.14 * blinkCurve;
      const skin = surfaces.get(surfaceKey)!;
      const plate = skin.canvas;
      // Drive both tissue layers from the same side-specific muscle state.
      const pull =
        nose && skin.surface && !reducedMotion
          ? (moveNose ??= nasalMotion())(
              skin.surface,
              plate,
              nasalX,
              nasalY,
              dt,
              time,
              recoil(2, 0.102),
              breath,
              cheeks,
              jaw,
              eyes ? browLift / unit : 0,
              probeLock && {
                side: probeLock.side,
                aim: probeLock.aim,
                height: probeLock.height,
                depth: clamp(0.06 + (probeLock.originY - nasalY) / 0.32, 0, 1.22),
              },
              headCapture,
            )
          : undefined;
      probeDepth = probeLock ? pull?.depth ?? null : null;
      if (mouth) skin.lips.draw(plate, still ? 0 : breath * (headCapture ? .18 : 1), jaw, still ? 0 : time, still ? 0 : gazeX, pull?.lip, headCapture);
      facialPose = headCapture ? {
        eyes: [], mouth: skin.lips.pose, cheek: deformed, aperture: (x,y) => aperture(x/nasalWidth(y),y).r,
        probe: pull?.stylus, nasalDrive: pull?.drive, cheekLift: cheeks,
        lids: [Math.max(blinkCurve, response(0, 0.315)), Math.max(blinkCurve, response(1, 0.315))],
        wings: [(pull?.wings[0] ?? 0) + breath * 1.42, (pull?.wings[1] ?? 0) + breath * 1.33],
      } : undefined;
      if (!extended && !closeupAtlas) {
        closeupAtlas = document.createElement('canvas');
        closeupAtlas.width = plate.width;
        closeupAtlas.height = Math.round((2.45 - faceTop) * lowerDensity);
        const crop = closeupAtlas.getContext('2d')!;
        crop.drawImage(plate, 0, 0);
        const fade = crop.createLinearGradient(0, (0.66 - faceTop) * lowerDensity, 0, closeupAtlas.height);
        fade.addColorStop(0, 'black');
        fade.addColorStop(1, 'transparent');
        crop.globalCompositeOperation = 'destination-in';
        crop.fillStyle = fade;
        crop.fillRect(0, 0, closeupAtlas.width, closeupAtlas.height);
      }
      const atlas = extended ? plate : closeupAtlas!;
      if (!headCapture) ctx.drawImage(atlas, mid - 4 * eyeUnit, eyeCY + faceTop * eyeUnit + breathY,
        8 * eyeUnit, atlas.height * eyeUnit / lowerDensity);
      if (skinFrame) {
        const eyelidDrive = (i: number) => eyes && (i === 0 || bothEyes)
          ? Math.min(1, 2.3 * lowerLift + response(i, 0.315) * 0.65) : 0;
        const nerves = (phase: number) =>
          0.28 * Math.sin(time * 0.47 + phase + 0.81 * Math.sin(time * 0.19)) +
          0.17 * Math.sin(time * 1.14 + phase * 2.3) +
          0.45 * smoothstep(0.91, 0.996, Math.sin(time * 0.38 + phase + 0.64 * Math.sin(time * 0.29)));
        liveSkin.get(surfaceKey)?.draw(ctx, mid - 4 * eyeUnit, eyeCY + faceTop * eyeUnit + breathY,
          eyeUnit, deformed,
          [breath * 12, jaw, eyelidDrive(1), eyelidDrive(0)], [nerves(1.78), nerves(0.46)]);
      }
      for (let i = 0; i < 2; i++) {
        const lid = eyes && (i === 0 || bothEyes) ? lowerLift * 0.082 + response(i, 0.315) * 0.047 : 0;
        const medial =
          nose && eyes && pointer.active && Math.sign(nasalX) === (i === 0 ? 1 : -1)
            ? Math.exp(-(((Math.abs(nasalX) - 0.92) / 0.42) ** 2 + ((nasalY - 0.36) / 0.39) ** 2))
            : 0;
        // Independently phased, very small resting muscle tone. Never deform
        // the face when reduced motion is active or override direct contact.
        const idleTone = reducedMotion || !headCapture ? 0 :
          0.008 * Math.sin(time * 0.67 + i * 1.83 + 0.40 * Math.sin(time * 0.31)) +
          0.004 * Math.sin(time * 1.66 + i * 2.31);
        const target = lid + 0.019 * (pull?.wings[i] ?? 0) - 0.014 * jaw + medial * 0.026 + idleTone;
        cheeks[i] = lerp(cheeks[i], target, 1 - Math.exp(-dt * (target > cheeks[i] ? 17 : 10)));
      }
      const primary = anatomy();
      const sharedOpening = openAmt,
        sharedY = gazeY,
        sharedBrow = browLift;
      const worldPointer = pointer;
      const worldGaze = gazeX;
      // Fixation drift is conjugate: both eyes make the small correction
      // together, while convergence remains a symmetric inward rotation.
      const fix = reducedMotion ? 0 :
        (Math.sin(time * 2.6) * 0.004 + Math.sin(time * 7.8 + 0.5) * 0.002) *
        (1 - smoothstep(0.025, 0.14, Math.abs(aimX - worldGaze)));
      const tearFilm = tearFilmAfterBlink(time - lastWetBlink);
      for (let side = 0; side < (eyes ? (bothEyes ? 2 : 1) : 0); side++) {
        const direction = side === 0 ? 1 : -1;
        const {
          upperAngOff,
          upperAngVel,
          lowerAngOff,
          lowerAngVel,
          browAngOff,
          browAngVel,
          vellusAngOff,
          vellusAngVel,
        } = springs[side];
        const { upperLashes, lowerLashes, liveBrowHairs, liveVellusHairs, vessels } = side
          ? opposite
          : primary;
        const undercoat = side ? farBrowUndercoat : browUndercoat;
        // Binocular fixation shares a target, with small vergence and timing differences.
        const drift = reducedMotion
          ? 0
          : Math.sin(time * 2.23 + 0.7) * 0.009 +
            Math.sin(time * 4.13) * 0.004 +
            (aimX - worldGaze) * 0.065;
        const gazeX = (worldGaze + fix) * direction - (bothEyes ? 0.028 + 0.043 * prox : 0) + side * 0.20 * drift;
        const gazeY = sharedY - 0.38 * fix + side * (0.011 + drift * 0.21);
        const phase = blinkPhase > 0 ? Math.max(0, blinkPhase - blinkLag) : 0;
        const delayed = blinkDepth * smoothstep(0, 0.34, phase) * (1 - smoothstep(0.46, 1, phase));
        const localBlink = response(side, 0.315);
        const baseOpening = side
          ? clamp((1 - squintAmt * 0.91) * (1 - delayed) * (0.97 + drift), 0, 1)
          : sharedOpening;
        const openAmt = baseOpening * (1 - localBlink) * (side ? 0.95 : 0.98) * (headCapture ? 0.98 : 1);
        const subtleBrow = reducedMotion || !headCapture ? 0 : unit *
          (0.008 * Math.sin(time * 0.51 + side * 2.1) + 0.004 * Math.sin(time * 1.43 + side));
        const browLift = (side ? sharedBrow * 0.84 - unit * (0.042 + drift) : sharedBrow) + subtleBrow;
        const pointer = bothEyes
          ? {
              ...worldPointer,
              x: eyeCX + ((worldPointer.x - center) * direction - separation) / scale,
              y: eyeCY + (worldPointer.y - eyeCY) / scale,
              vx: (worldPointer.vx * direction) / scale,
              vy: worldPointer.vy / scale,
            }
          : worldPointer;
        ctx.save();
        if (bothEyes) {
          ctx.beginPath();
          ctx.rect(side === 0 ? center - 0.5 : 0, 0, center + 1, height);
          ctx.clip();
          ctx.translate(center + direction * separation, eyeCY);
          ctx.scale(direction * scale, scale);
          ctx.translate(-eyeCX, -eyeCY);
        }
        const geom: EyeGeom = {
          cx: eyeCX + gazeX * unit * 0.024,
          cy: eyeCY + breathY + gazeY * unit * 0.018 + side * unit * 0.030,
          halfW: unit * (side ? 0.961 : 0.98),
          upperH: unit * (side ? 0.348 : 0.377),
          lowerH: unit * (side ? 0.318 : 0.303),
        };

        // Skin and follicles share this vertical displacement field.
        const shift = (y: number) =>
          breathY +
          (browLift + Math.max(blinkCurve, localBlink) * unit * 0.03) * Math.exp(-(((y + 1) / 0.58) ** 2)) +
          unit * (0.083 * blinkCurve + 0.044 * gazeY) * Math.exp(-(((y + 0.32) / 0.31) ** 2)) -
          unit * (lowerLift * 0.074 + cheeks[side]) * Math.exp(-(((y - 0.54) / 0.56) ** 2));
        if (!reducedMotion && !headCapture) {
          (moveOrbitalSkin ??= orbitalSkinMotion())(
            ctx, atlas, direction, eyeCX, eyeCY + breathY, unit, (y) => (shift(y) - breathY) / unit,
          );
        }
        const browDY = shift(-1);
        const irisLayer = side ? farIris : irisCanvas;
        const fibers = side ? farStroma : stroma;
        if (irisLayer && fibers) {
          const steps = 240;
          // In 3D each iris ring carries its own rest UV, so the original
          // stroma can stay resident while the vertices compress continuously.
          const dilation = headCapture ? 0.34 : Math.round((pupilLerp + side * (0.006 + drift * 0.22)) * steps) / steps;
          if (dilation !== lastDilation[side]) {
            const size = IRIS_SIZE,
              half = size / 2;
            const surface = irisLayer.getContext('2d')!;
            const out = surface.createImageData(size, size);
            // Inverse map: anchor the limbus and compress tissue against the dilating pupil.
            for (let j = 0; j < size; j++)
              for (let i = 0; i < size; i++) {
                const x = i - half,
                  y = j - half,
                  r = Math.sqrt(x * x + y * y) / half;
                if (r > 1 || r < dilation * 0.85) continue;
                const k = (0.34 + ((r - dilation) * 0.66) / (1 - dilation)) / r - 0.052 * (1 - r);
                const p =
                  4 *
                  (clamp(Math.round(y * k + half), 0, size - 1) * size +
                    clamp(Math.round(x * k + half), 0, size - 1));
                const d = 4 * (j * size + i);
                out.data[d] = out.data[d + 1] = out.data[d + 2] = fibers[p];
                out.data[d + 3] = fibers[p + 3];
              }
            surface.putImageData(out, 0, 0);
            lastDilation[side] = dilation;
          }
        }
        if (facialPose && irisLayer) {
          const cy = (geom.cy-eyeCY)/unit;
          // A blink sweeps the lashes forward. A brush across the brow
          // deflects the tips locally, with delayed spring recovery.
          if (!reducedMotion) {
            const px = (pointer.x - geom.cx) / unit;
            const py = (pointer.y - geom.cy) / unit;
            const speed = pointer.active && pointer.down ? clamp((pointer.vx * 0.35 + pointer.vy) / unit, -6, 6) : 0;
            const brush = (x: number, y: number) =>
              speed * Math.exp(-(((px - x) / 0.35) ** 2 + ((py - y) / 0.28) ** 2));
            const solve = (off: Float32Array, vel: Float32Array, i: number, target: number) => {
              const step = Math.min(0.05, dt);
              vel[i] += step * ((target - off[i]) * 125 - 16 * vel[i]);
              off[i] += step * vel[i];
            };
            for (const [i, hair] of upperLashes.entries()) {
              const kick = 0.032 * brush(hair.nx, upperLidY(hair.nx, geom, openAmt, gazeY) / unit);
              solve(upperAngOff, upperAngVel, i, kick + 0.012 * Math.sin(time * 1.4 + 12 * hair.seed2) + 0.13 * (1 - openAmt));
            }
            for (const [i, hair] of lowerLashes.entries()) {
              const kick = 0.025 * brush(hair.nx, lowerLidY(hair.nx, geom, openAmt, lowerLift) / unit);
              solve(lowerAngOff, lowerAngVel, i, kick + 0.09 * (1 - openAmt) + 0.016 * gazeY);
            }
            for (let i = 0; i < LIVE_BROW_COUNT; i++) {
              const f = i / LIVE_BROW_COUNT;
              const lift = browDY / unit;
              const kick = brush(f * 2.84 - 1.23, lift - 0.86 - 0.21 * Math.sin(Math.PI * f));
              solve(browAngOff, browAngVel, i, 0.012 * kick - 0.16 * lift + 0.018 * localBlink);
            }
          }
          if(side===0 && cameraEnabled && camReady) updateCameraBuffer();
          // Anchor both canthi and give the upper lid most of the blink
          // excursion. The lower lid rides up slightly against the globe.
          const lidEdge = (t: number, lower: boolean) => {
            const arc = Math.sqrt(Math.max(0, 1 - t * t));
            const medial = Math.exp(-(((t + 0.835) / 0.106) ** 2));
            const line = 0.022 - 0.065 * t + 0.014 * medial;
            const closed = line + 0.136 * arc * arc;
            const edge = lower
              ? lowerLidY(t, geom, 1, lowerLift) / unit
              : upperLidY(t, geom, 1, gazeY) / unit;
            const base = lerp(geom.upperH * 0.17, -geom.upperH * 0.02, smoothstep(-1, -0.45, t)) / unit;
            const follow = (lower ? 0.048 : 0.069) * gazeY;
            const opening = (edge - base) * (lower ? 0.89 : 0.995) + arc *
              (follow - 0.03 + (lower ? 0.006 : 0.024) * medial + (lower ? 0.014 : -0.019));
            return cy + lerp(closed, line + opening, openAmt);
          };
          facialPose.lids[side] = Math.max(side ? delayed : blinkCurve, localBlink);
          facialPose.eyes.push({
            cx: 2.01+(geom.cx-eyeCX)/unit, cy, half: geom.halfW/unit,
            gazeX, gazeY, pupil: pupilLerp + side * (0.006 + drift * 0.22), brow: browDY/unit,
            upper: t => lidEdge(t, false),
            lower: t => lidEdge(t, true),
            lashes: upperLashes, sway: upperAngOff, iris: irisLayer,
            lowerLashes, lowerSway: lowerAngOff, browSway: browAngOff, closure: 1 - openAmt, tearFilm,
            reflection: cameraEnabled && camReady ? camCanvas : null,
          });
          ctx.restore();
          continue;
        }
        if (undercoat) ctx.drawImage(undercoat, 0, browDY - skinPadding);
        const browBrushR = unit * 0.42;
        const browPaths: [number, number, number, number, number, number, number][][] =
          Array.from({ length: 7 }, () => []);
        for (let i = 0; i < liveBrowHairs.length; i++) {
          const hair = liveBrowHairs[i];
          const veil = hair.veil;
          if (veil < 0.06) continue;
          const bx = eyeCX + hair.bxRel * unit;
          const by = eyeCY + hair.byRel * unit + shift(hair.byRel);
          const len = unit * hair.lenScale;

          let angOff = browAngOff[i];
          let vel = browAngVel[i];
          if (!reducedMotion) {
            const breeze = Math.sin(time * 1.15 + hair.u * 4.8 + hair.seed * 2.2) * 0.018;
            const exprTilt = squintAmt * (hair.u < 0.35 ? 0.16 : -0.06);
            let extForce = (breeze + exprTilt - angOff) * 44 - vel * 9.2;
            if (pointer.active) {
              const dx = bx - pointer.x;
              const dy = by - pointer.y;
              const d = Math.hypot(dx, dy);
              if (d < browBrushR) {
                const falloff = 1 - d / browBrushR;
                extForce +=
                  ((dx / (d + 1)) * 2.8 + pointer.vx * 0.014 + pointer.vy * (hair.v < 0 ? 0.008 : -0.008)) *
                  falloff *
                  falloff *
                  18;
              }
            }
            vel += extForce * dt;
            angOff = clamp(angOff + vel * dt, -0.52, 0.52);
            browAngOff[i] = angOff;
            browAngVel[i] = vel;
          }

          const ang = hair.baseAng + angOff * 0.85;
          const cpx = bx + Math.cos(ang + hair.curve * -0.24) * len * 0.48;
          const cpy = by + Math.sin(ang + hair.curve * -0.24) * len * 0.48;
          const tx = bx + Math.cos(ang + hair.curve + angOff * 0.25) * len;
          const ty = by + Math.sin(ang + hair.curve + angOff * 0.25) * len;
          const rootHalfW = Math.max(0.16, unit * hair.rootHalfWScale);
          const bucket = (hair.tone >= 43 || hair.isStray ? 3 : 0) +
            (hair.alpha * veil > 0.42 ? 2 : hair.alpha * veil > 0.22 ? 1 : 0);
          browPaths[bucket].push([bx, by, cpx, cpy, tx, ty, rootHalfW]);
          if (hair.sheen) {
            // A short reflection sits along the strand, leaving the root and tip dark.
            const at = (t: number, root: number, middle: number, tip: number) =>
              (1 - t) ** 2 * root + 2 * (1 - t) * t * middle + t * t * tip;
            browPaths[6].push([
              at(0.25, bx, cpx, tx), at(0.25, by, cpy, ty),
              at(0.48, bx, cpx, tx), at(0.48, by, cpy, ty),
              at(0.76, bx, cpx, tx), at(0.76, by, cpy, ty),
              rootHalfW * 0.48,
            ]);
          }
        }
        const browStyles = [
          'rgba(23,22,22,0.19)',
          'rgba(23,22,22,0.39)',
          'rgba(23,22,22,0.63)',
          'rgba(58,55,53,0.15)',
          'rgba(58,55,53,0.32)',
          'rgba(58,55,53,0.51)',
          'rgba(155,149,144,0.28)',
        ];
        for (let b = 0; b < browPaths.length; b++) {
          const list = browPaths[b];
          if (list.length === 0) continue;
          ctx.fillStyle = browStyles[b];
          ctx.beginPath();
          for (let k = 0; k < list.length; k++) {
            const h = list[k];
            addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.42);
          }
          ctx.fill();
        }

        // --- 0C. 150 LIVE Batched Real Facial Vellus Hairs & Temple/Glabella Stray Wisps ---
        const vellusBrushR = unit * 0.34;
        const vellusLight: [number, number, number, number, number, number, number][] = [];
        const vellusDark: [number, number, number, number, number, number, number][] = [];
        for (let i = 0; i < liveVellusHairs.length; i++) {
          const vh = liveVellusHairs[i];
          if (extended && vh.zone === 2 && vh.byRel > 0.72) continue;
          const veil = vh.veil;
          if (veil < 0.14) continue;
          const moveY = shift(vh.byRel);
          const bx = eyeCX + vh.bxRel * unit;
          const by = eyeCY + vh.byRel * unit + moveY;
          const len = unit * vh.lenScale;

          let angOff = vellusAngOff[i];
          let vel = vellusAngVel[i];
          if (!reducedMotion) {
            const breeze = Math.sin(time * 0.95 + vh.seed * 6.2) * 0.022;
            let extForce = (breeze - angOff) * 32 - vel * 7.8;
            if (pointer.active) {
              const dx = bx - pointer.x;
              const dy = by - pointer.y;
              const d = Math.hypot(dx, dy);
              if (d < vellusBrushR) {
                const falloff = 1 - d / vellusBrushR;
                extForce += ((dx / (d + 1)) * 2.2 + pointer.vx * 0.011) * falloff * falloff * 14;
              }
            }
            vel += extForce * dt;
            angOff = clamp(angOff + vel * dt, -0.48, 0.48);
            vellusAngOff[i] = angOff;
            vellusAngVel[i] = vel;
          }

          const ang = vh.baseAng + angOff;
          const cpx = bx + Math.cos(ang + vh.curve * 0.5) * len * 0.5;
          const cpy = by + Math.sin(ang + vh.curve * 0.5) * len * 0.5;
          const tx = bx + Math.cos(ang + vh.curve) * len;
          const ty = by + Math.sin(ang + vh.curve) * len;
          const rootHalfW = Math.max(0.28, unit * (vh.zone === 0 ? 0.0014 : 0.0011));
          (vh.isLight ? vellusLight : vellusDark).push([bx, by, cpx, cpy, tx, ty, rootHalfW]);
        }
        if (vellusLight.length > 0) {
          ctx.fillStyle = 'rgba(240,238,234,0.16)';
          ctx.beginPath();
          for (let k = 0; k < vellusLight.length; k++) {
            const h = vellusLight[k];
            addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.35);
          }
          ctx.fill();
        }
        if (vellusDark.length > 0) {
          ctx.fillStyle = 'rgba(28,26,26,0.14)';
          ctx.beginPath();
          for (let k = 0; k < vellusDark.length; k++) {
            const h = vellusDark[k];
            addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.35);
          }
          ctx.fill();
        }

        if (cameraEnabled && camReady) {
          updateCameraBuffer();
        }
        // Tension folds emerge when the frontalis lifts or the brow contracts.
        const tension = clamp((Math.abs(browLift) / unit) * 9 + squintAmt, 0, 1);
        for (let i = 0; i < 3; i++) {
          const y = eyeCY - unit * (1.39 + i * 0.081) + shift(-1.4);
          const fold = ctx.createLinearGradient(eyeCX - unit, 0, eyeCX + unit, 0);
          fold.addColorStop(0, 'transparent');
          fold.addColorStop(0.45, `rgba(30,24,21,${tension * 0.23})`);
          fold.addColorStop(1, 'transparent');
          ctx.strokeStyle = fold;
          ctx.lineWidth = 0.006 * unit;
          ctx.beginPath();
          for (let k = -40; k <= 40; k++) {
            const x = k / 40;
            ctx.lineTo(
              eyeCX + x * unit,
              y + unit * (0.12 * x * x + 0.011 * Math.sin(8 * x + i) + 0.006 * Math.sin(22 * x)),
            );
          }
          ctx.stroke();
        }
        // Aperture path helper
        const traceAperture = () => {
          ctx.beginPath();
          const lidSamples = 68;
          for (let i = 0; i <= lidSamples; i++) {
            const nx = (i / lidSamples) * 2 - 1;
            const x = geom.cx + nx * geom.halfW;
            const y = geom.cy + upperLidY(nx, geom, openAmt, gazeY);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          for (let i = lidSamples; i >= 0; i--) {
            const nx = (i / lidSamples) * 2 - 1;
            const x = geom.cx + nx * geom.halfW;
            const y = geom.cy + lowerLidY(nx, geom, openAmt, lowerLift);
            ctx.lineTo(x, y);
          }
          ctx.closePath();
        };

        // Profile bands wrap around the live aperture. Distances are in half-eye widths.
        const waterThick = unit * 0.034;
        const band = (
          upper: boolean,
          offset: number,
          thickness: number,
          color: string,
          from = -1,
          to = 1,
        ) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          for (const sign of [-1, 1]) {
            for (let i = 0; i <= 64; i++) {
              const t = lerp(from, to, sign < 0 ? i / 64 : 1 - i / 64);
              const edge = upper
                ? upperLidY(t, geom, openAmt, gazeY)
                : lowerLidY(t, geom, openAmt, lowerLift);
              const taper = Math.sqrt(Math.max(0, 1 - t * t));
              ctx.lineTo(
                geom.cx + t * geom.halfW,
                geom.cy + edge + unit * taper * (offset + sign * thickness * 0.5),
              );
            }
          }
          ctx.fill();
        };
        for (let i = 8; i > 0; i--) {
          band(true, -0.016, 0.018 + i * 0.019, 'rgba(18,14,13,.087)');
          band(false, 0.046, 0.018 + i * 0.021, 'rgba(29,22,20,.051)');
          band(false, 0.093, 0.006 + i * 0.009, 'rgba(249,244,239,.012)');
        }
        band(false, 0.016, 0.027, 'rgba(166,152,144,.36)');
        band(false, 0.031, 0.006, 'rgba(46,39,37,.33)');
        for (let i = 0; i < 32; i++) {
          const t = -0.82 + 1.66 * hash2D(i, 6);
          band(
            false,
            0.006,
            0.002 + 0.006 * hash2D(i, 2),
            `rgba(255,255,252,${0.07 + 0.36 * hash2D(i, 3)})`,
            t,
            t + 0.004 + 0.067 * hash2D(i, 4),
          );
        }
        for (const upper of [true, false]) {
          const t = upper ? -0.815 : -0.76;
          const y = upper ? upperLidY(t, geom, openAmt, gazeY) : lowerLidY(t, geom, openAmt, lowerLift);
          ctx.fillStyle = 'rgba(32,23,21,.66)';
          ctx.beginPath();
          ctx.ellipse(
            geom.cx + t * geom.halfW,
            geom.cy + y + (upper ? -1 : 1) * unit * 0.009,
            0.012 * unit,
            0.006 * unit,
            0.22,
            0,
            2 * Math.PI,
          );
          ctx.fill();
        }
        // --- 3. Clipped Eyeball (Sclera, Vessels, Tear Duct, Iris, Dynamic Pupil, Live Reflections) ---
        ctx.save();
        traceAperture();
        ctx.clip();

        const scleraGrad = ctx.createRadialGradient(
          geom.cx + gazeX * unit * 0.06,
          geom.cy + unit * 0.05,
          unit * 0.08,
          geom.cx,
          geom.cy,
          geom.halfW * 1.04,
        );
        scleraGrad.addColorStop(0, '#cac8c6');
        scleraGrad.addColorStop(0.52, '#b5b3b1');
        scleraGrad.addColorStop(0.82, '#807e7c');
        scleraGrad.addColorStop(1, '#3d3c3a');
        ctx.fillStyle = scleraGrad;
        ctx.fillRect(geom.cx - geom.halfW - 6, geom.cy - unit, geom.halfW * 2 + 12, unit * 2);

        const cornerAO = ctx.createLinearGradient(geom.cx - geom.halfW, 0, geom.cx + geom.halfW, 0);
        cornerAO.addColorStop(0, 'rgba(20,18,18,0.42)');
        cornerAO.addColorStop(0.18, 'rgba(20,18,18,0.08)');
        cornerAO.addColorStop(0.5, 'rgba(0,0,0,0)');
        cornerAO.addColorStop(0.84, 'rgba(20,18,18,0.12)');
        cornerAO.addColorStop(1, 'rgba(18,16,16,0.48)');
        ctx.fillStyle = cornerAO;
        ctx.fillRect(geom.cx - geom.halfW - 6, geom.cy - unit, geom.halfW * 2 + 12, unit * 2);

        const flushBoost = 1 + prox * 0.34 + (reducedMotion ? 0 : Math.sin(time * 1.05) * 0.05);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let vi = 0; vi < vessels.length; vi++) {
          const v = vessels[vi];
          if (v.pts.length < 2) continue;
          ctx.strokeStyle = `rgba(${v.shade},${Math.max(0, v.shade - 4)},${Math.max(0, v.shade - 5)},${clamp(v.alpha * flushBoost, 0.08, 0.42)})`;
          ctx.lineWidth = Math.max(0.38, unit * v.width);
          ctx.beginPath();
          for (let s = 0; s < v.pts.length; s++) {
            const px = geom.cx + gazeX * unit * 0.06 + v.pts[s][0] * geom.halfW;
            const py = geom.cy + gazeY * unit * 0.043 + v.pts[s][1] * geom.upperH * 1.24;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();

        ctx.save();
        ctx.translate(geom.cx, geom.cy);
        ctx.scale(unit, unit);
        const lake = ctx.createLinearGradient(-0.99, 0, -0.72, -0.046);
        for (const [t, v] of [
          [0, 38],
          [0.35, 85],
          [0.48, 64],
          [0.58, 99],
          [0.68, 77],
          [0.78, 145],
          [1, 170],
        ])
          lake.addColorStop(t, `rgba(${v},${v * 0.95},${v * 0.93},${1 - smoothstep(0.68, 1, t)})`);
        ctx.fillStyle = lake;
        ctx.beginPath();
        ctx.moveTo(-1.05, -0.19);
        ctx.bezierCurveTo(-0.77, -0.14, -0.61, 0.12, -0.78, 0.24);
        ctx.lineTo(-1.05, 0.21);
        ctx.fill();
        for (let i = 0; i < 23; i++) {
          const x = -0.95 + 0.19 * hash2D(i, 4);
          ctx.fillStyle = i % 5 ? '#271b1833' : '#fff9';
          ctx.beginPath();
          ctx.ellipse(
            x,
            0.079 + 0.034 * Math.sin(51 * x) + 0.046 * hash2D(i, 5),
            0.002 + 0.009 * hash2D(i, 7),
            0.004,
            -0.45,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
        ctx.restore();
        // Organic iris & 60fps dynamic scalloped pupil
        const irisR = unit * 0.445;
        const irisX = geom.cx + gazeX * unit * 0.21;
        const irisY = geom.cy + gazeY * unit * 0.11 - unit * 0.068;

        const limbusHalo = ctx.createRadialGradient(irisX, irisY, irisR * 0.86, irisX, irisY, irisR * 1.13);
        limbusHalo.addColorStop(0, 'rgba(20,20,22,0.43)');
        limbusHalo.addColorStop(0.6, 'rgba(23,23,25,0.14)');
        limbusHalo.addColorStop(1, 'rgba(18,18,20,0)');
        ctx.fillStyle = limbusHalo;
        ctx.beginPath();
        ctx.arc(irisX, irisY, irisR * 1.13, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(irisX, irisY);
        ctx.scale(1 - 0.063 * gazeX * gazeX, 1 - 0.042 * gazeY * gazeY);
        ctx.translate(-irisX, -irisY);
        if (irisLayer) {
          if (side === 1) {
            ctx.translate(irisX, irisY);
            ctx.rotate(0.19);
            ctx.translate(-irisX, -irisY);
          }
          ctx.drawImage(irisLayer, irisX - irisR, irisY - irisR, 2 * irisR, 2 * irisR);
        }

        const pupilR = irisR * (pupilLerp + side * (0.006 + drift * 0.22));
        const pupilBowl = ctx.createRadialGradient(
          irisX,
          irisY,
          pupilR * 0.72,
          irisX,
          irisY,
          pupilR * 1.19,
        );
        pupilBowl.addColorStop(0, 'rgba(3,3,4,1)');
        pupilBowl.addColorStop(0.55, 'rgba(5,5,6,0.92)');
        pupilBowl.addColorStop(0.76, 'rgba(12,12,14,0.44)');
        pupilBowl.addColorStop(1, 'rgba(12,12,14,0)');
        ctx.fillStyle = pupilBowl;
        ctx.beginPath();
        ctx.arc(irisX, irisY, pupilR * 1.19, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#030304';
        ctx.beginPath();
        for (let i = 0; i <= PUPIL_SEGS; i++) {
          const a = (i / PUPIL_SEGS) * Math.PI * 2;
          const r = pupilR * pupilWob[i];
          const px = irisX + Math.cos(a) * r;
          const py = irisY + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();

        ctx.restore();
        // Dual-mode live corneal dome reflection
        ctx.save();
        ctx.beginPath();
        ctx.arc(irisX, irisY, irisR * 0.96, 0, Math.PI * 2);
        ctx.clip();

        ctx.save();
        ctx.translate(irisX - irisR * gazeX * 0.23, irisY - irisR * gazeY * 0.17);
        ctx.scale(direction * irisR, irisR);
        ctx.globalCompositeOperation = 'screen';
        if (cameraEnabled && camReady && camCanvas) {
          ctx.drawImage(camCanvas, -1, -1, 2, 2);
        } else {
          // The broad key on the face reflects as one soft source in both eyes.
          ctx.translate(side ? 0.24 : 0.29, side ? -0.31 : -0.34);
          ctx.rotate(direction * 0.22);
          ctx.scale(1.18, 0.69);
          const softbox = ctx.createRadialGradient(0, 0, 0.06, 0, 0, 0.53);
          softbox.addColorStop(0, '#f6f6f5db');
          softbox.addColorStop(0.33, '#f6f6f5a6');
          softbox.addColorStop(0.60, '#eeeeed3d');
          softbox.addColorStop(1, '#eeeeed00');
          ctx.fillStyle = softbox;
          ctx.fillRect(-0.53, -0.53, 1.06, 1.06);
        }
        ctx.restore();
        // Live reflected silhouettes of swaying upper eyelashes curving across upper cornea dome
        ctx.save();
        ctx.strokeStyle = 'rgba(8,8,10,0.22)';
        ctx.lineCap = 'round';
        for (let rl = 0; rl < 18; rl++) {
          const f = rl / 17;
          const rx = lerp(irisX - irisR * 0.62, irisX + irisR * 0.62, f);
          const ry = irisY - irisR * 0.7 + Math.abs(f - 0.5) * irisR * 0.3;
          const sway = upperAngOff[Math.min(UPPER_COUNT - 1, Math.floor(f * UPPER_COUNT))] * 0.85;
          ctx.lineWidth = Math.max(0.55, irisR * 0.0085);
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.quadraticCurveTo(
            rx + sway * irisR * 0.22,
            ry + irisR * 0.15,
            rx + (f - 0.5) * irisR * 0.22 + sway * irisR * 0.32,
            ry + irisR * (0.24 + Math.sin(f * Math.PI) * 0.12),
          );
          ctx.stroke();
        }
        ctx.restore();

        const bx = irisX + irisR * 0.29 - gazeX * irisR * 0.16;
        const by = irisY + irisR * 0.31 - gazeY * irisR * 0.11;
        const bounceGrad = ctx.createRadialGradient(bx, by, 0, bx, by, irisR * 0.34);
        bounceGrad.addColorStop(0, `rgba(255,255,255,${0.11 + prox * 0.06})`);
        bounceGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = bounceGrad;
        ctx.beginPath();
        ctx.arc(bx, by, irisR * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Upper lid cast shadow & feathered live eyelash shadows draped onto eyeball
        // Sample distance to both lid edges in the globe's local coordinates.
        const pose =
          Math.round(openAmt * 120) * 10000 + Math.round(gazeY * 50) * 80 + Math.round(lowerLift * 40);
        const shade = side ? farShadow : shadow;
        if (pose !== lastShadow[side]) {
          lastShadow[side] = pose;
          for (let col = 0; col < shadow.width; col++) {
            const t = (col + 0.5) / 128 - 1;
            const upper = upperLidY(t, geom, openAmt, gazeY) / unit;
            const lower = lowerLidY(t, geom, openAmt, lowerLift) / unit;
            const span = Math.sqrt(1 - t * t) + 0.12;
            for (let row = 0; row < shadow.height; row++) {
              const y = (row + 0.5) / 120 - 0.6;
              const u = Math.max(0, y - upper) / (0.2 * span);
              const l = Math.max(0, lower - y) / (0.052 * span);
              mask.data[4 * (row * shadow.width + col) + 3] = 169 / (1 + u * u * 1.8) + 70 / (1 + l * l);
            }
          }
          shade.getContext('2d')!.putImageData(mask, 0, 0);
        }
        ctx.drawImage(shade, geom.cx - geom.halfW, geom.cy - unit * 0.6, 2 * geom.halfW, unit * 1.2);
        ctx.save();
        ctx.strokeStyle = 'rgba(8,8,10,0.065)';
        ctx.lineCap = 'round';
        for (let si = 0; si < UPPER_COUNT; si += 5) {
          const lash = upperLashes[si];
          const sx = geom.cx + lash.nx * geom.halfW;
          const sy = geom.cy + upperLidY(clamp(lash.nx, -1, 1), geom, openAmt, gazeY);
          const sLen = unit * lash.lenScale * 0.45;
          const sway = upperAngOff[si] * 0.65;
          ctx.lineWidth = Math.max(0.9, unit * 0.008);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(
            sx + Math.sin(sway) * sLen * 0.4 + unit * 0.015,
            sy + sLen * 0.55,
            sx + Math.sin(sway) * sLen * 0.7 + unit * 0.032,
            sy + sLen,
          );
          ctx.stroke();
        }
        ctx.restore();

        band(false, -0.006, 0.006, 'rgba(245,245,240,.23)', -0.38, 0.37);
        ctx.restore();

        // --- 4. Smooth Velvety Upper Eyelash Root Margin (single filled path!) ---
        ctx.fillStyle = 'rgba(10,10,12,0.63)';
        ctx.beginPath();
        const marginSteps = 44;
        for (let i = 0; i <= marginSteps; i++) {
          const f = i / marginSteps;
          const nx = lerp(-0.98, 1.0, f);
          const y =
            geom.cy +
            upperLidY(clamp(nx, -1, 1), geom, openAmt, gazeY) -
            unit * (0.004 + Math.sin(f * Math.PI * 0.92) * 0.014);
          if (i === 0) ctx.moveTo(geom.cx + nx * geom.halfW, y);
          else ctx.lineTo(geom.cx + nx * geom.halfW, y);
        }
        for (let i = marginSteps; i >= 0; i--) {
          const f = i / marginSteps;
          const nx = lerp(-0.98, 1.0, f);
          const y =
            geom.cy +
            upperLidY(clamp(nx, -1, 1), geom, openAmt, gazeY) +
            unit * (0.003 + Math.sin(f * Math.PI * 0.92) * 0.008);
          ctx.lineTo(geom.cx + nx * geom.halfW, y);
        }
        ctx.closePath();
        ctx.fill();

        // --- 5. 138 LIVE Batched 3-Row Staggered Clumping Upper Eyelashes ---
        const brushRadius = unit * 0.38;
        const upperDark: [number, number, number, number, number, number, number][] = [];
        const upperMid: [number, number, number, number, number, number, number][] = [];
        const upperHi: [number, number, number, number, number, number][] = [];
        for (let i = 0; i < UPPER_COUNT; i++) {
          const lash = upperLashes[i];
          const bx = geom.cx + lash.nx * geom.halfW;
          const by =
            geom.cy +
            upperLidY(clamp(lash.nx, -1, 1), geom, openAmt, gazeY) -
            lash.row * 1.15 -
            lash.seed2 * 1.4;
          const len = unit * lash.lenScale * (0.5 + 0.43 * lash.seed2 + 0.15 * Math.sin(lash.f * 38));

          let angOff = upperAngOff[i];
          let vel = upperAngVel[i];
          if (!reducedMotion) {
            const breeze = Math.sin(time * 1.4 + lash.f * 5.4 + lash.seed1 * 2.1) * 0.015;
            const blinkDrag = clamp(-lidVel * 0.044, -0.32, 0.32);
            let extForce = (breeze - angOff) * 52 + blinkDrag * 18 - vel * 9.6;

            if (pointer.active) {
              const dx = bx - pointer.x;
              const dy = by - len * 0.65 - pointer.y;
              const d = Math.hypot(dx, dy);
              if (d < brushRadius) {
                const falloff = 1 - d / brushRadius;
                extForce += ((dx / (d + 1)) * 4.5 + pointer.vx * 0.012) * falloff * falloff * 18;
              }
            }
            vel += extForce * dt;
            angOff = clamp(angOff + vel * dt, -0.58, 0.58);
            upperAngOff[i] = angOff;
            upperAngVel[i] = vel;
          }

          const baseAng =
            lerp(-1.98, -0.32, Math.pow(lash.f, 0.88)) +
            lash.baseSpread * 1.8 +
            (1 - openAmt) * 2.05 +
            lash.clumpBias * 1.32 +
            angOff * 0.85;
          const lift = -0.29 * lash.curl + angOff * 0.42;
          const curlAngle = baseAng + 0.11 + 0.57 * lash.seed1;
          const cpx = bx + Math.cos(curlAngle) * len * 0.49;
          const cpy = by + Math.sin(curlAngle) * len * 0.49;
          const tx = bx + Math.cos(baseAng + lift) * len + lash.clumpBias * len * 0.24;
          const ty = by + Math.sin(baseAng + lift) * len;
          const rootHalfW = Math.max(0.42, unit * lash.rootWidthScale * 0.66);

          (lash.row === 0 ? upperMid : upperDark).push([bx, by, cpx, cpy, tx, ty, rootHalfW]);
          if (lash.highlight) {
            upperHi.push([
              lerp(bx, cpx, 0.35),
              lerp(by, cpy, 0.35),
              cpx,
              cpy,
              lerp(cpx, tx, 0.55),
              lerp(cpy, ty, 0.55),
            ]);
          }
        }
        ctx.fillStyle = 'rgba(18,18,20,0.54)';
        ctx.beginPath();
        for (let k = 0; k < upperMid.length; k++) {
          const h = upperMid[k];
          addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.28);
        }
        ctx.fill();
        ctx.fillStyle = 'rgba(8,8,10,0.78)';
        ctx.beginPath();
        for (let k = 0; k < upperDark.length; k++) {
          const h = upperDark[k];
          addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.28);
        }
        ctx.fill();
        if (upperHi.length > 0) {
          ctx.strokeStyle = 'rgba(218,215,210,0.24)';
          ctx.lineWidth = Math.max(0.5, unit * 0.0024);
          ctx.beginPath();
          for (let k = 0; k < upperHi.length; k++) {
            const h = upperHi[k];
            ctx.moveTo(h[0], h[1]);
            ctx.quadraticCurveTo(h[2], h[3], h[4], h[5]);
          }
          ctx.stroke();
        }

        // --- 6. 74 LIVE Batched Delicate Curved Lower Eyelashes ---
        const lowerDark: [number, number, number, number, number, number, number][] = [];
        const lowerSoft: [number, number, number, number, number, number, number][] = [];
        for (let i = 0; i < LOWER_COUNT; i++) {
          const lash = lowerLashes[i];
          const bx = geom.cx + lash.nx * geom.halfW;
          const by =
            geom.cy +
            lowerLidY(clamp(lash.nx, -1, 1), geom, openAmt, lowerLift) +
            waterThick * 0.8 +
            lash.seed2 * 1.1;
          const len = unit * lash.lenScale * (0.38 + 0.68 * lash.seed1);

          let angOff = lowerAngOff[i];
          let vel = lowerAngVel[i];
          if (!reducedMotion) {
            const breeze = Math.sin(time * 1.18 + lash.f * 4.8 + lash.seed1) * 0.014;
            const squintPush = lowerLift * (lash.f - 0.5) * 0.14;
            let extForce = (breeze + squintPush - angOff) * 48 - vel * 10;
            if (pointer.active) {
              const dx = bx - pointer.x;
              const dy = by + len * 0.5 - pointer.y;
              const d = Math.hypot(dx, dy);
              if (d < brushRadius * 0.85) {
                const falloff = 1 - d / (brushRadius * 0.85);
                extForce += ((dx / (d + 1)) * 3.5 - pointer.vx * 0.01) * falloff * falloff * 16;
              }
            }
            vel += extForce * dt;
            angOff = clamp(angOff + vel * dt, -0.48, 0.48);
            lowerAngOff[i] = angOff;
            lowerAngVel[i] = vel;
          }

          const baseAng = lerp(1.94, 0.42, lash.f) + lash.spread * 1.8 + lash.clumpBias * 1.1 + angOff;
          const cpx = bx + Math.cos(baseAng + 0.16) * len * 0.46;
          const cpy = by + Math.sin(baseAng + 0.16) * len * 0.46;
          const tx = bx + Math.cos(baseAng - 0.18 * lash.curl) * len;
          const ty = by + Math.sin(baseAng - 0.18 * lash.curl) * len;
          const rootHalfW = Math.max(0.38, unit * lash.rootWidthScale);

          (lash.tone < 32 ? lowerDark : lowerSoft).push([bx, by, cpx, cpy, tx, ty, rootHalfW]);
        }
        ctx.fillStyle = 'rgba(20,18,18,0.5)';
        ctx.beginPath();
        for (let k = 0; k < lowerDark.length; k++) {
          const h = lowerDark[k];
          addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.25);
        }
        ctx.fill();
        ctx.fillStyle = 'rgba(42,38,38,0.48)';
        ctx.beginPath();
        for (let k = 0; k < lowerSoft.length; k++) {
          const h = lowerSoft[k];
          addTaperedHairToPath(ctx, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[6] * 0.25);
        }
        ctx.fill();
        ctx.restore();
      }
      if (extended) {
        ctx.restore();
      }
      ctx.restore();
    },
    dispose() {
      moveNose = undefined;
      moveOrbitalSkin = undefined;
      closeupAtlas = undefined;
      liveSkin.forEach((layer) => layer?.dispose());
      liveSkin.clear();
      surfaces.clear();
      stopCamera();
      camCanvas = null;
      camCtx = null;
      browUndercoat = null;
      farBrowUndercoat = null;

      irisCanvas = null;
      stroma = undefined;
      farStroma = undefined;
      vessels = [];
      upperLashes = [];
      lowerLashes = [];
      liveBrowHairs = [];
      liveVellusHairs = [];
    },
  };
}
