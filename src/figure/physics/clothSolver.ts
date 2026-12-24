import type { ClothFabricKind, ClothMeshEntry } from '../core/types';

export interface ClothBoneCapsule {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  rA: number;
  rB: number;
  side?: 'left' | 'right';
}

/**
 * Live world-space skeleton motion cues fed into the PBD cloth solver each frame.
 * Lets garments trail behind real walking, arm waving, and torso sway with
 * genuine gravity & inertia — zero fake idle sine-wave floating!
 */
export interface ClothMotionContext {
  pelvisVelX: number;
  pelvisVelY: number;
  pelvisVelZ: number;
  pelvisAccelX: number;
  pelvisAccelY: number;
  pelvisAccelZ: number;
  chestAccelX: number;
  chestAccelY: number;
  chestAccelZ: number;
  leftLegVelX: number;
  leftLegVelZ: number;
  rightLegVelX: number;
  rightLegVelZ: number;
  leftArmVelX: number;
  leftArmVelY: number;
  leftArmVelZ: number;
  rightArmVelX: number;
  rightArmVelY: number;
  rightArmVelZ: number;
  legCapsules?: ClothBoneCapsule[];
  armCapsules?: ClothBoneCapsule[];
  speed?: number;
  isMoving?: boolean;
  gravityScale?: number;
}

export interface FabricSimParams {
  /** Downward gravity acceleration on displaced/free cloth (m/s^2, negative = down) */
  gravity: number;
  /** Air drag damping coefficient (higher = settles promptly, no underwater floating) */
  damping: number;
  /** Rest-shape tether pull strength keeping sculpted pleats & hang faithful */
  tetherStiffness: number;
  /** Structural horizontal/vertical PBD edge stiffness (0..1) */
  structStiffness: number;
  /** Diagonal shear constraint stiffness (0..1) */
  shearStiffness: number;
  /** Skip-2 bending resistance stiffness (0..1) */
  bendStiffness: number;
  /** Solver relaxation passes per substep */
  iterations: number;
  /** Multiplier for live bone-driven inertial lag */
  inertiaScale: number;
  /** Maximum displacement from rest pose (meters) */
  maxDisp: number;
  /** Soft cloth thickness / clearance floor against body */
  bodyPad: number;
}

export const FABRIC_PARAMS: Record<ClothFabricKind, FabricSimParams> = {
  // Snug neck-wrapped scarf: firm anchor, minimal sag, zero halo float
  collar: {
    gravity: -0.35,
    damping: 11.2,
    tetherStiffness: 120,
    structStiffness: 0.74,
    shearStiffness: 0.48,
    bendStiffness: 0.34,
    iterations: 2,
    inertiaScale: 0.12,
    maxDisp: 0.022,
    bodyPad: 0.0035,
  },
  // Sheer chiffon dupatta trail: hangs taut under stronger gravity, trails fluidly behind motion
  chiffon: {
    gravity: -1.45,
    damping: 5.0,
    tetherStiffness: 13,
    structStiffness: 0.68,
    shearStiffness: 0.42,
    bendStiffness: 0.12,
    iterations: 3,
    inertiaScale: 0.78,
    maxDisp: 0.125,
    bodyPad: 0.0042,
  },
  // Flowing burgundy georgette palazzo: fluid swing with grounded weight
  georgette: {
    gravity: -1.55,
    damping: 5.4,
    tetherStiffness: 17,
    structStiffness: 0.74,
    shearStiffness: 0.48,
    bendStiffness: 0.18,
    iterations: 3,
    inertiaScale: 0.68,
    maxDisp: 0.105,
    bodyPad: 0.0052,
  },
  // Silk-cotton kameez, kurtis & bell sleeves: crisp pleat hold, realistic swing & body drape
  silk: {
    gravity: -1.15,
    damping: 6.4,
    tetherStiffness: 26,
    structStiffness: 0.78,
    shearStiffness: 0.52,
    bendStiffness: 0.24,
    iterations: 3,
    inertiaScale: 0.52,
    maxDisp: 0.088,
    bodyPad: 0.0038,
  },
  // Firm fitted cotton knitwear
  cotton: {
    gravity: -0.55,
    damping: 9.8,
    tetherStiffness: 85,
    structStiffness: 0.80,
    shearStiffness: 0.55,
    bendStiffness: 0.36,
    iterations: 2,
    inertiaScale: 0.20,
    maxDisp: 0.042,
    bodyPad: 0.0035,
  },
  // Heavy structured wide-leg washed denim jeans: crisp weighty drape, slow pendulum swing
  denim: {
    gravity: -1.85,
    damping: 6.8,
    tetherStiffness: 28,
    structStiffness: 0.84,
    shearStiffness: 0.62,
    bendStiffness: 0.38,
    iterations: 3,
    inertiaScale: 0.42,
    maxDisp: 0.075,
    bodyPad: 0.0055,
  },
  // Plush soft cotton fleece open zip hoodie: grounded hang with gentle puff swing
  fleece: {
    gravity: -1.25,
    damping: 7.2,
    tetherStiffness: 34,
    structStiffness: 0.80,
    shearStiffness: 0.54,
    bendStiffness: 0.34,
    iterations: 3,
    inertiaScale: 0.44,
    maxDisp: 0.070,
    bodyPad: 0.0045,
  },
};

export interface PbdClothState {
  /** World-ish root-space vertex positions currently solved */
  curX: Float32Array;
  curY: Float32Array;
  curZ: Float32Array;
  prevX: Float32Array;
  prevY: Float32Array;
  prevZ: Float32Array;
  invMass: Float32Array;
  /** Structural edge pairs + rest lengths */
  structA: Int32Array;
  structB: Int32Array;
  structRest: Float32Array;
  /** Diagonal shear pairs + rest lengths */
  shearA: Int32Array;
  shearB: Int32Array;
  shearRest: Float32Array;
  /** Skip-2 bending pairs + rest lengths */
  bendA: Int32Array;
  bendB: Int32Array;
  bendRest: Float32Array;
  gridRows: number;
  gridCols: number;
  wrapCols: boolean;
  /** Scratch buffer for grid normal accumulation */
  normAccum: Float32Array;
  maxEdgeErrorChecked?: number;
}

export function createZeroMotionContext(): ClothMotionContext {
  return {
    pelvisVelX: 0,
    pelvisVelY: 0,
    pelvisVelZ: 0,
    pelvisAccelX: 0,
    pelvisAccelY: 0,
    pelvisAccelZ: 0,
    chestAccelX: 0,
    chestAccelY: 0,
    chestAccelZ: 0,
    leftLegVelX: 0,
    leftLegVelZ: 0,
    rightLegVelX: 0,
    rightLegVelZ: 0,
    leftArmVelX: 0,
    leftArmVelY: 0,
    leftArmVelZ: 0,
    rightArmVelX: 0,
    rightArmVelY: 0,
    rightArmVelZ: 0,
    speed: 1,
    isMoving: false,
  };
}

export function inferClothFabric(entry: Pick<ClothMeshEntry, 'name' | 'kind' | 'fabric'>): ClothFabricKind {
  if (entry.fabric) return entry.fabric;
  if (entry.name === 'DupattaNeckWrap') return 'collar';
  if (entry.kind === 'dupatta') return 'chiffon';
  if (entry.kind === 'palazzo') return 'georgette';
  if (entry.kind === 'kameez') return 'silk';
  return 'cotton';
}

function buildPairBuffers(
  base: Float32Array,
  pairs: number[]
): { a: Int32Array; b: Int32Array; rest: Float32Array } {
  const n = pairs.length / 2;
  const a = new Int32Array(n);
  const b = new Int32Array(n);
  const rest = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ia = pairs[i * 2];
    const ib = pairs[i * 2 + 1];
    a[i] = ia;
    b[i] = ib;
    const dx = base[ib * 3] - base[ia * 3];
    const dy = base[ib * 3 + 1] - base[ia * 3 + 1];
    const dz = base[ib * 3 + 2] - base[ia * 3 + 2];
    rest[i] = Math.hypot(dx, dy, dz);
  }
  return { a, b, rest };
}

/**
 * Builds PBD/Verlet state and true 2D grid constraints (structural, shear, skip-2 bend)
 * directly from a cloth mesh's rest positions and mobility weights.
 */
export function buildPbdClothState(
  basePositions: Float32Array,
  hemWeights: Float32Array,
  gridRows = 0,
  gridCols = 0,
  wrapCols = false
): PbdClothState {
  const count = basePositions.length / 3;
  const curX = new Float32Array(count);
  const curY = new Float32Array(count);
  const curZ = new Float32Array(count);
  const prevX = new Float32Array(count);
  const prevY = new Float32Array(count);
  const prevZ = new Float32Array(count);
  const invMass = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    curX[i] = basePositions[i3];
    curY[i] = basePositions[i3 + 1];
    curZ[i] = basePositions[i3 + 2];
    prevX[i] = curX[i];
    prevY[i] = curY[i];
    prevZ[i] = curZ[i];
    const w = hemWeights[i];
    // Pin anchors firmly so shoulders/waist/collar never sag off the body
    invMass[i] = w <= 0.008 ? 0 : Math.min(1.0, w);
  }

  const structPairs: number[] = [];
  const shearPairs: number[] = [];
  const bendPairs: number[] = [];

  const validGrid = gridRows > 1 && gridCols > 1 && gridRows * gridCols === count;
  if (validGrid) {
    const idxAt = (r: number, c: number) => r * gridCols + c;
    const maxCol = wrapCols ? gridCols - 1 : gridCols;

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < maxCol; c++) {
        const i0 = idxAt(r, c);
        // Structural horizontal
        if (c + 1 < gridCols) {
          const iR = idxAt(r, c + 1);
          if (invMass[i0] > 0 || invMass[iR] > 0) {
            structPairs.push(i0, iR);
          }
        }
        // Structural vertical
        if (r + 1 < gridRows) {
          const iU = idxAt(r + 1, c);
          if (invMass[i0] > 0 || invMass[iU] > 0) {
            structPairs.push(i0, iU);
          }
        }
        // Diagonal shear (prevents parallelogram collapse & underwater rippling)
        if (r + 1 < gridRows && c + 1 < gridCols) {
          const iUR = idxAt(r + 1, c + 1);
          const iR = idxAt(r, c + 1);
          const iU = idxAt(r + 1, c);
          if (invMass[i0] > 0 || invMass[iUR] > 0) shearPairs.push(i0, iUR);
          if (invMass[iR] > 0 || invMass[iU] > 0) shearPairs.push(iR, iU);
        }
        // Skip-2 vertical bend constraint (preserves graceful garment pleats)
        if (r + 2 < gridRows) {
          const iU2 = idxAt(r + 2, c);
          if (invMass[i0] > 0 || invMass[iU2] > 0) bendPairs.push(i0, iU2);
        }
        // Skip-2 horizontal bend constraint
        if (wrapCols && gridCols > 3) {
          const c2 = (c + 2) % (gridCols - 1);
          const iR2 = idxAt(r, c2);
          if (invMass[i0] > 0 || invMass[iR2] > 0) bendPairs.push(i0, iR2);
        } else if (c + 2 < gridCols) {
          const iR2 = idxAt(r, c + 2);
          if (invMass[i0] > 0 || invMass[iR2] > 0) bendPairs.push(i0, iR2);
        }
      }
      // If wrapped cylinder, explicitly tie seam edge column c=gridCols-2 to c=0
      if (wrapCols && gridCols > 2) {
        const iLast = idxAt(r, gridCols - 2);
        const iFirst = idxAt(r, 0);
        if (invMass[iLast] > 0 || invMass[iFirst] > 0) {
          structPairs.push(iLast, iFirst);
        }
      }
    }
  }

  const struct = buildPairBuffers(basePositions, structPairs);
  const shear = buildPairBuffers(basePositions, shearPairs);
  const bend = buildPairBuffers(basePositions, bendPairs);

  return {
    curX,
    curY,
    curZ,
    prevX,
    prevY,
    prevZ,
    invMass,
    structA: struct.a,
    structB: struct.b,
    structRest: struct.rest,
    shearA: shear.a,
    shearB: shear.b,
    shearRest: shear.rest,
    bendA: bend.a,
    bendB: bend.b,
    bendRest: bend.rest,
    gridRows: validGrid ? gridRows : 0,
    gridCols: validGrid ? gridCols : 0,
    wrapCols: validGrid && wrapCols,
    normAccum: new Float32Array(count * 3),
  };
}

function solveDistancePairs(
  state: PbdClothState,
  pairA: Int32Array,
  pairB: Int32Array,
  rest: Float32Array,
  stiffness: number
): void {
  const { curX, curY, curZ, invMass } = state;
  const n = pairA.length;
  for (let i = 0; i < n; i++) {
    const ia = pairA[i];
    const ib = pairB[i];
    const wa = invMass[ia];
    const wb = invMass[ib];
    const wSum = wa + wb;
    if (wSum < 1e-6) continue;

    const dx = curX[ib] - curX[ia];
    const dy = curY[ib] - curY[ia];
    const dz = curZ[ib] - curZ[ia];
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-6) continue;

    const r0 = rest[i];
    const corr = ((dist - r0) / dist) * (stiffness / wSum);
    const ca = corr * wa;
    const cb = corr * wb;
    curX[ia] += dx * ca;
    curY[ia] += dy * ca;
    curZ[ia] += dz * ca;
    curX[ib] -= dx * cb;
    curY[ib] -= dy * cb;
    curZ[ib] -= dz * cb;
  }
}

/** Projects a vertex strictly outside a tapered capsule (e.g. animated thigh, shin, upper arm, forearm). */
export function projectPointOutsideCapsule(
  px: number,
  py: number,
  pz: number,
  cap: ClothBoneCapsule,
  pad: number
): [number, number, number, boolean] {
  const abx = cap.bx - cap.ax;
  const aby = cap.by - cap.ay;
  const abz = cap.bz - cap.az;
  const len2 = abx * abx + aby * aby + abz * abz;
  const t =
    len2 > 1e-8
      ? Math.max(0, Math.min(1, ((px - cap.ax) * abx + (py - cap.ay) * aby + (pz - cap.az) * abz) / len2))
      : 0;
  const cx = cap.ax + abx * t;
  const cy = cap.ay + aby * t;
  const cz = cap.az + abz * t;
  const minR = cap.rA + (cap.rB - cap.rA) * t + pad;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= minR * minR) return [px, py, pz, false];
  const d = Math.sqrt(d2);
  if (d < 1e-6) {
    return [px, py, pz + minR, true];
  }
  const s = minR / d;
  return [cx + dx * s, cy + dy * s, cz + dz * s, true];
}

export function resetPbdClothState(
  state: PbdClothState,
  basePositions: Float32Array
): void {
  const count = basePositions.length / 3;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const x = basePositions[i3];
    const y = basePositions[i3 + 1];
    const z = basePositions[i3 + 2];
    state.curX[i] = x;
    state.curY[i] = y;
    state.curZ[i] = z;
    state.prevX[i] = x;
    state.prevY[i] = y;
    state.prevZ[i] = z;
  }
}

export function syncPbdFromOffsets(
  state: PbdClothState,
  basePositions: Float32Array,
  offsets: Float32Array,
  velocities: Float32Array,
  dt = 1 / 60
): void {
  const count = basePositions.length / 3;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const x = basePositions[i3] + offsets[i3];
    const y = basePositions[i3 + 1] + offsets[i3 + 1];
    const z = basePositions[i3 + 2] + offsets[i3 + 2];
    state.curX[i] = x;
    state.curY[i] = y;
    state.curZ[i] = z;
    state.prevX[i] = x - velocities[i3] * dt;
    state.prevY[i] = y - velocities[i3 + 1] * dt;
    state.prevZ[i] = z - velocities[i3 + 2] * dt;
  }
}

/**
 * Pure PBD/Verlet simulation step over a single cloth mesh.
 * - Applies true downward gravity & bone-driven world-space inertial drag (ZERO fake idle sine waves!).
 * - Solves real 2D structural, diagonal shear, and skip-2 bending constraints.
 * - Projects against custom collision callback (body, dynamic bone capsules, garment layers, floor).
 * - Enforces Coulomb floor contact friction (y >= 0.010).
 */
export function stepPbdClothMesh(
  state: PbdClothState,
  basePositions: Float32Array,
  offsets: Float32Array,
  velocities: Float32Array,
  params: FabricSimParams,
  dtRaw: number,
  getAccelForVertex: (i: number, bx: number, by: number, bz: number) => [number, number, number],
  projectCollision: (i: number, x: number, y: number, z: number) => [number, number, number],
  gravityScale = 1.0
): boolean {
  const dt = Math.max(0.001, Math.min(0.033, Number.isFinite(dtRaw) ? dtRaw : 0.016));
  const substeps = dt > 0.020 ? 2 : 1;
  const subDt = dt / substeps;
  const dt2 = subDt * subDt;
  const damp = Math.exp(-params.damping * subDt);
  const count = basePositions.length / 3;
  const effGravity = params.gravity * Math.max(0, Math.min(3.0, gravityScale));
  let maxDelta = 0;

  for (let step = 0; step < substeps; step++) {
    // 1. Verlet integration: gravity + live skeleton inertia + gentle rest-drape tether
    for (let i = 0; i < count; i++) {
      const w = state.invMass[i];
      const i3 = i * 3;
      const bx = basePositions[i3];
      const by = basePositions[i3 + 1];
      const bz = basePositions[i3 + 2];

      if (w <= 0) {
        state.curX[i] = bx;
        state.curY[i] = by;
        state.curZ[i] = bz;
        state.prevX[i] = bx;
        state.prevY[i] = by;
        state.prevZ[i] = bz;
        continue;
      }

      const cx = state.curX[i];
      const cy = state.curY[i];
      const cz = state.curZ[i];

      let vx = (cx - state.prevX[i]) * damp;
      let vy = (cy - state.prevY[i]) * damp;
      let vz = (cz - state.prevZ[i]) * damp;

      // Clamp runaway impulse spikes cleanly
      const vLen = Math.hypot(vx, vy, vz);
      if (vLen > 0.045) {
        const s = 0.045 / vLen;
        vx *= s;
        vy *= s;
        vz *= s;
      }

      const [iax, iay, iaz] = getAccelForVertex(i, bx, by, bz);
      // Rest-pose elastic drape tether scales gently down for free hems so fabric actually swings & sags
      const tetherK = params.tetherStiffness * (1.28 - 0.58 * w);
      const ax = iax * params.inertiaScale + (bx - cx) * tetherK;
      const ay = effGravity + iay * params.inertiaScale + (by - cy) * tetherK;
      const az = iaz * params.inertiaScale + (bz - cz) * tetherK;

      state.prevX[i] = cx;
      state.prevY[i] = cy;
      state.prevZ[i] = cz;
      state.curX[i] = cx + vx + ax * dt2;
      state.curY[i] = cy + vy + ay * dt2;
      state.curZ[i] = cz + vz + az * dt2;
    }

    // 2. PBD 2D mesh constraints (structural -> shear -> bending)
    for (let iter = 0; iter < params.iterations; iter++) {
      if (state.structA.length > 0) {
        solveDistancePairs(state, state.structA, state.structB, state.structRest, params.structStiffness);
      }
      if (iter === 0 && state.shearA.length > 0) {
        solveDistancePairs(state, state.shearA, state.shearB, state.shearRest, params.shearStiffness);
      }
      if (state.bendA.length > 0) {
        solveDistancePairs(state, state.bendA, state.bendB, state.bendRest, params.bendStiffness);
      }

      // Sync wrapped cylindrical seam vertices identically so no seam tear ever forms
      if (state.wrapCols && state.gridCols > 1) {
        const cols = state.gridCols;
        for (let r = 0; r < state.gridRows; r++) {
          const i0 = r * cols;
          const iLast = r * cols + (cols - 1);
          const mx = (state.curX[i0] + state.curX[iLast]) * 0.5;
          const my = (state.curY[i0] + state.curY[iLast]) * 0.5;
          const mz = (state.curZ[i0] + state.curZ[iLast]) * 0.5;
          state.curX[i0] = mx;
          state.curY[i0] = my;
          state.curZ[i0] = mz;
          state.curX[iLast] = mx;
          state.curY[iLast] = my;
          state.curZ[iLast] = mz;
        }
      }
    }

    // 3. Clamp displacement radius, project collisions (body + dynamic capsules + garment layers + floor)
    const maxD = params.maxDisp;
    for (let i = 0; i < count; i++) {
      if (state.invMass[i] <= 0) continue;
      const i3 = i * 3;
      const bx = basePositions[i3];
      const by = basePositions[i3 + 1];
      const bz = basePositions[i3 + 2];

      let ox = state.curX[i] - bx;
      let oy = state.curY[i] - by;
      let oz = state.curZ[i] - bz;
      const d = Math.hypot(ox, oy, oz);
      if (d > maxD) {
        const s = maxD / d;
        ox *= s;
        oy *= s;
        oz *= s;
      }

      const tx = bx + ox;
      const ty = by + oy;
      const tz = bz + oz;
      const [cx, cy, cz] = projectCollision(i, tx, ty, tz);

      const collided = Math.abs(cx - tx) + Math.abs(cy - ty) + Math.abs(cz - tz) > 1e-5;
      state.curX[i] = cx;
      state.curY[i] = cy;
      state.curZ[i] = cz;

      if (collided) {
        // Friction damping on body/floor contact so cloth drapes cleanly instead of bouncing/floating
        const friction = cy <= 0.011 ? 0.22 : 0.45;
        const dvx = (cx - state.prevX[i]) * friction;
        const dvy = (cy - state.prevY[i]) * friction;
        const dvz = (cz - state.prevZ[i]) * friction;
        state.prevX[i] = cx - dvx;
        state.prevY[i] = cy - dvy;
        state.prevZ[i] = cz - dvz;
      }
    }
  }

  // Write final solved offsets & velocities back to ClothMeshEntry buffers
  const invDt = 1 / dt;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const newOx = state.curX[i] - basePositions[i3];
    const newOy = state.curY[i] - basePositions[i3 + 1];
    const newOz = state.curZ[i] - basePositions[i3 + 2];
    const stepDelta = Math.max(
      Math.abs(newOx - offsets[i3]),
      Math.abs(newOy - offsets[i3 + 1]),
      Math.abs(newOz - offsets[i3 + 2])
    );
    if (stepDelta > maxDelta) maxDelta = stepDelta;

    offsets[i3] = newOx;
    offsets[i3 + 1] = newOy;
    offsets[i3 + 2] = newOz;
    velocities[i3] = (state.curX[i] - state.prevX[i]) * invDt;
    velocities[i3 + 1] = (state.curY[i] - state.prevY[i]) * invDt;
    velocities[i3 + 2] = (state.curZ[i] - state.prevZ[i]) * invDt;
  }

  return maxDelta > 1e-5;
}

/**
 * Seam-safe O(V) vertex normal recomputation over a regular cloth grid so moving
 * pleats, drags, and swaying fabric catch live specular/sheen highlights.
 */
export function recomputeClothGridNormals(
  positions: Float32Array,
  normals: Float32Array,
  state: PbdClothState
): void {
  const { gridRows, gridCols, wrapCols, normAccum } = state;
  if (gridRows < 2 || gridCols < 2) return;
  normAccum.fill(0);

  for (let r = 0; r < gridRows - 1; r++) {
    const r0 = r * gridCols;
    const r1 = (r + 1) * gridCols;
    for (let c = 0; c < gridCols - 1; c++) {
      const a = r0 + c;
      const b = a + 1;
      const d = r1 + c;
      const e = d + 1;

      const a3 = a * 3;
      const b3 = b * 3;
      const d3 = d * 3;
      const e3 = e * 3;

      // Quad diagonal matching builder winding
      const e1x = positions[e3] - positions[a3];
      const e1y = positions[e3 + 1] - positions[a3 + 1];
      const e1z = positions[e3 + 2] - positions[a3 + 2];

      const e2x = positions[b3] - positions[a3];
      const e2y = positions[b3 + 1] - positions[a3 + 1];
      const e2z = positions[b3 + 2] - positions[a3 + 2];
      const n1x = e1y * e2z - e1z * e2y;
      const n1y = e1z * e2x - e1x * e2z;
      const n1z = e1x * e2y - e1y * e2x;

      normAccum[a3] += n1x;
      normAccum[a3 + 1] += n1y;
      normAccum[a3 + 2] += n1z;
      normAccum[b3] += n1x;
      normAccum[b3 + 1] += n1y;
      normAccum[b3 + 2] += n1z;
      normAccum[e3] += n1x;
      normAccum[e3 + 1] += n1y;
      normAccum[e3 + 2] += n1z;

      const e3x = positions[d3] - positions[a3];
      const e3y = positions[d3 + 1] - positions[a3 + 1];
      const e3z = positions[d3 + 2] - positions[a3 + 2];
      const n2x = e3y * e1z - e3z * e1y;
      const n2y = e3z * e1x - e3x * e1z;
      const n2z = e3x * e1y - e3y * e1x;

      normAccum[a3] += n2x;
      normAccum[a3 + 1] += n2y;
      normAccum[a3 + 2] += n2z;
      normAccum[d3] += n2x;
      normAccum[d3 + 1] += n2y;
      normAccum[d3 + 2] += n2z;
      normAccum[e3] += n2x;
      normAccum[e3 + 1] += n2y;
      normAccum[e3 + 2] += n2z;
    }
  }

  // Average normals across cylindrical seam so lighting never creases vertically
  if (wrapCols) {
    for (let r = 0; r < gridRows; r++) {
      const i0 = r * gridCols * 3;
      const iL = (r * gridCols + gridCols - 1) * 3;
      const nx = normAccum[i0] + normAccum[iL];
      const ny = normAccum[i0 + 1] + normAccum[iL + 1];
      const nz = normAccum[i0 + 2] + normAccum[iL + 2];
      normAccum[i0] = nx;
      normAccum[i0 + 1] = ny;
      normAccum[i0 + 2] = nz;
      normAccum[iL] = nx;
      normAccum[iL + 1] = ny;
      normAccum[iL + 2] = nz;
    }
  }

  const count = positions.length / 3;
  // Preserve winding sign against original normal orientation (handles front/back panels cleanly)
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const nx = normAccum[i3];
    const ny = normAccum[i3 + 1];
    const nz = normAccum[i3 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) continue;
    const dotOld = nx * normals[i3] + ny * normals[i3 + 1] + nz * normals[i3 + 2];
    const inv = (dotOld < 0 ? -1 : 1) / len;
    normals[i3] = nx * inv;
    normals[i3 + 1] = ny * inv;
    normals[i3 + 2] = nz * inv;
  }
}
