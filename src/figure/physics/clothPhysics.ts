import type * as THREE from 'three';
import { evaluateKameezPoint } from '../clothes/kameez/bodice';
import type { ClothMeshEntry, SoftTissueState } from '../core/types';
import {
  buildPbdClothState,
  createZeroMotionContext,
  FABRIC_PARAMS,
  inferClothFabric,
  projectPointOutsideCapsule,
  recomputeClothGridNormals,
  resetPbdClothState,
  stepPbdClothMesh,
  syncPbdFromOffsets,
  type ClothBoneCapsule,
  type ClothMotionContext,
  type PbdClothState,
} from './clothSolver';

interface BodyCollider {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
}

const TORSO_COLLIDERS: readonly BodyCollider[] = [
  // Neck column
  { cx: 0, cy: 1.445, cz: -0.004, rx: 0.053, ry: 0.060, rz: 0.055 },
  // Upper chest / collarbone bridge
  { cx: 0, cy: 1.345, cz: -0.010, rx: 0.160, ry: 0.058, rz: 0.092 },
  // Bust / ribcage
  { cx: 0, cy: 1.215, cz: 0.012, rx: 0.146, ry: 0.095, rz: 0.120 },
  // Waist / belly
  { cx: 0, cy: 1.055, cz: 0.006, rx: 0.126, ry: 0.092, rz: 0.096 },
  // Pelvis / glutes
  { cx: 0, cy: 0.855, cz: -0.008, rx: 0.168, ry: 0.102, rz: 0.122 },
];

const LEG_COLLIDERS: ReadonlyArray<{ side: 1 | -1; x: number; rTop: number; rBot: number }> = [
  { side: 1, x: 0.094, rTop: 0.075, rBot: 0.040 },
  { side: -1, x: -0.094, rTop: 0.075, rBot: 0.040 },
];

// Close thin-fabric clearances so garments hug the body naturally with zero floating air halo!
export const DUPATTA_BASE_PAD = 0.0045;
export const DUPATTA_LAYER_PAD = 0.003;
export const KAMEEZ_BODY_PAD = 0.0038;
export const PALAZZO_LEG_PAD = 0.0055;
export const FLOOR_CONTACT_Y = 0.010;

// Solver state cache keyed by ClothMeshEntry (zero leak, zero mutation to geometry internals)
const pbdStateCache = new WeakMap<ClothMeshEntry, PbdClothState>();
const baseNormalCache = new WeakMap<ClothMeshEntry, Float32Array>();

function getOrCreatePbdState(entry: ClothMeshEntry): PbdClothState {
  let state = pbdStateCache.get(entry);
  if (!state) {
    state = buildPbdClothState(
      entry.basePositions,
      entry.hemWeights,
      entry.gridRows ?? 0,
      entry.gridCols ?? 0,
      entry.wrapCols ?? false
    );
    pbdStateCache.set(entry, state);
    const nAttr = entry.mesh.geometry.attributes.normal as THREE.BufferAttribute | undefined;
    if (nAttr) {
      baseNormalCache.set(entry, new Float32Array(nAttr.array as Float32Array));
    }
  }
  return state;
}

/**
 * Tight garment-to-garment collision projection keeping the dupatta strictly
 * OUTSIDE the kameez bodice, shoulder caps, sleeves, and burgundy palazzo trousers
 * with realistic thin-fabric clearance (zero clipping, zero floating halo!).
 */
export function enforceDupattaOutsideGarments(
  x: number,
  y: number,
  z: number,
  isTrail = false,
  extraPad = 0
): [number, number, number] {
  let px = x;
  let py = y;
  let pz = z;

  const basePad = DUPATTA_BASE_PAD + extraPad;

  // 1. Keep shoulder sweep resting flush on the curved kameez shoulder cap dome
  const absX = Math.abs(px);
  if (absX >= 0.055 && absX <= 0.215 && pz > -0.095 && pz < 0.085 && py > 1.30 && py < 1.44) {
    const vShld = Math.max(0, Math.min(1, (absX - 0.058) / 0.142));
    const capY =
      1.418 -
      Math.pow(vShld, 1.25) * 0.040 -
      Math.pow(Math.max(0, vShld - 0.65) / 0.35, 1.7) * 0.028;
    const minY = capY + 0.0035 + extraPad;
    if (py < minY && py > 1.34) {
      py = minY;
    }
  }

  // 2. Keep dupatta snugly outside the exact kameez surface (bodice, pleats, and back curve)
  // Smoothly fade the rear wall below the scalloped kameez hem (y=0.78 -> 0.50) so chiffon cascades cleanly with ZERO horizontal pinch!
  if (py >= 0.50 && py <= 1.41) {
    const ySample = Math.max(0.75, Math.min(1.40, py));
    const hemFade = isTrail ? Math.max(0, Math.min(1, (py - 0.50) / 0.28)) : (py >= 0.72 ? 1 : 0);
    const smoothHemFade = hemFade * hemFade * (3 - 2 * hemFade);
    const theta = Math.atan2(px, pz);
    const kp = evaluateKameezPoint(ySample, theta);
    const kRad = Math.hypot(kp.x, kp.z);
    const pRad = Math.hypot(px, pz);

    const neckTaper = isTrail ? 0 : Math.max(0, Math.min(1, (py - 1.385) / 0.025));
    const effectivePad = isTrail ? basePad : basePad * (1 - neckTaper * 0.62);
    const minRad = isTrail || py <= 1.385 ? kRad + effectivePad : Math.min(kRad, 0.072) + effectivePad;

    if (py >= 0.72 && pRad > 1e-5 && pRad < minRad) {
      if (isTrail && pz < 0.04) {
        const targetZ = kp.z - basePad;
        if (pz > targetZ) pz = targetZ;
      } else {
        const s = minRad / pRad;
        px *= s;
        pz *= s;
      }
    }

    // Strict rear plane safety envelope matching the back ridge at height py, fading smoothly onto palazzo below hem
    if (isTrail && py <= 1.395 && pz < 0.04) {
      const kCenterBack = evaluateKameezPoint(ySample, Math.PI);
      const kMidBack = evaluateKameezPoint(ySample, Math.PI * 0.85);
      const blendBackZ = kCenterBack.z * 0.62 + kMidBack.z * 0.38;
      const dropT = Math.max(0, Math.min(1, (0.845 - py) / 0.823));
      const palazzoBackZ = -(0.096 + Math.pow(dropT, 1.05) * 0.116 + 0.012);
      // Re-evaluate azimuth after pushing pz back so curved rear glutes never leave < basePad clearance
      for (let pass = 0; pass < 2; pass++) {
        const kCur = evaluateKameezPoint(ySample, Math.atan2(px, pz));
        const kameezWallZ = Math.min(kp.z, kCur.z, blendBackZ);
        const rearWallZ = py >= 0.78 ? kameezWallZ : palazzoBackZ + (kameezWallZ - palazzoBackZ) * smoothHemFade;
        const strictZ = rearWallZ - basePad;
        if (pz > strictZ) {
          pz = strictZ;
        } else {
          break;
        }
      }
    }
  }

  // 3. Keep lower trailing dupatta resting smoothly outside the flared palazzo trousers
  if (isTrail && py < 0.85 && py > 0.01) {
    const dropT = Math.max(0, Math.min(1, (0.845 - py) / 0.823));
    const palazzoBackZ = -(0.096 + Math.pow(dropT, 1.05) * 0.116 + 0.012);
    const strictZ = palazzoBackZ - basePad;
    if (pz > strictZ) {
      pz = strictZ;
    }
  }

  return [px, py, pz];
}

/**
 * Pure collision projection pushing any cloth vertex strictly outside body ellipsoids,
 * optional dynamic bone capsules (animated legs & arms), garment layers, and floor.
 */
export function clampClothToBody(
  kind: ClothMeshEntry['kind'],
  x: number,
  y: number,
  z: number,
  skipTorsoClamp = false,
  isDupattaTrail = false,
  dupattaLayerPad = 0,
  dynamicCapsules?: ClothBoneCapsule[]
): [number, number, number] {
  let px = x;
  let py = y;
  let pz = z;

  if (!skipTorsoClamp && (kind === 'kameez' || kind === 'dupatta' || kind === 'tankTop')) {
    const pad =
      kind === 'dupatta'
        ? DUPATTA_BASE_PAD + dupattaLayerPad
        : kind === 'tankTop'
          ? 0.0042
          : KAMEEZ_BODY_PAD;
    for (const c of TORSO_COLLIDERS) {
      const rx = c.rx + pad;
      const ry = c.ry + pad;
      const rz = c.rz + pad;
      const nx = (px - c.cx) / rx;
      const ny = (py - c.cy) / ry;
      const nz = (pz - c.cz) / rz;
      const d = Math.hypot(nx, ny, nz);
      if (d > 1e-5 && d < 1.0) {
        if (kind === 'kameez' && c.cy < 1.38) {
          // Pure horizontal radial push keeps draped kurtis hanging straight under gravity (zero upward snag/balloon!)
          const hTarget = Math.sqrt(Math.max(0, 1.0 - ny * ny));
          const hCur = Math.hypot(nx, nz);
          if (hCur > 1e-5 && hCur < hTarget) {
            const s = hTarget / hCur;
            px = c.cx + nx * s * rx;
            pz = c.cz + nz * s * rz;
          }
        } else {
          const inv = 1.0 / d;
          px = c.cx + nx * inv * rx;
          py = c.cy + ny * inv * ry;
          pz = c.cz + nz * inv * rz;
        }
      }
    }
  }

  // Dynamic bone capsules (e.g. animated arms inside bell sleeves, legs inside palazzo)
  if (dynamicCapsules && dynamicCapsules.length > 0) {
    const capPad = kind === 'palazzo' ? PALAZZO_LEG_PAD : KAMEEZ_BODY_PAD;
    for (const cap of dynamicCapsules) {
      const [cx, cy, cz, hit] = projectPointOutsideCapsule(px, py, pz, cap, capPad);
      if (hit) {
        px = cx;
        py = cy;
        pz = cz;
      }
    }
  }

  if (kind === 'dupatta') {
    [px, py, pz] = enforceDupattaOutsideGarments(px, py, pz, isDupattaTrail, dupattaLayerPad);
  }

  if (kind === 'palazzo') {
    if (py < 0.85 && py > 0.04) {
      const t = Math.max(0, Math.min(1, (0.85 - py) / 0.81));
      for (const leg of LEG_COLLIDERS) {
        const dx = px - leg.x;
        const dz = pz;
        const d = Math.hypot(dx, dz);
        const minR = leg.rTop + (leg.rBot - leg.rTop) * t + PALAZZO_LEG_PAD;
        if (d > 1e-5 && d < minR && Math.sign(px || leg.side) === leg.side) {
          const s = minR / d;
          px = leg.x + dx * s;
          pz = dz * s;
        }
      }
    }
  }

  // Floor contact plane for all flowing garments (prevents hem sinking or floating)
  if ((kind === 'palazzo' || kind === 'dupatta') && py < FLOOR_CONTACT_Y) {
    py = FLOOR_CONTACT_Y;
  }

  return [px, py, pz];
}

/**
 * Interactive cloth drag with PBD synchronization: pulling any spot smoothly carries
 * surrounding 2D grid fabric and lets it swing & settle under real gravity on release.
 */
export function pullClothVertices(
  entry: ClothMeshEntry,
  localPoint: THREE.Vector3,
  localDelta: THREE.Vector3,
  radius = 0.125
): void {
  const { basePositions, offsets, velocities, hemWeights, kind } = entry;
  const count = basePositions.length / 3;
  const r2 = radius * radius;
  const params = FABRIC_PARAMS[inferClothFabric(entry)];
  const maxPull = params.maxDisp;

  const isSleeve = entry.name.startsWith('KameezBellSleeve');
  const isDupattaTrail = entry.name.startsWith('DupattaTrail');
  const dupattaLayerPad = entry.name === 'DupattaTrailSheer' ? DUPATTA_LAYER_PAD : 0;

  let touched = false;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const dx = basePositions[i3] - localPoint.x;
    const dy = basePositions[i3 + 1] - localPoint.y;
    const dz = basePositions[i3 + 2] - localPoint.z;
    const dist2 = dx * dx + dy * dy + dz * dz;
    if (dist2 > r2) continue;

    const falloff = Math.pow(1 - Math.sqrt(dist2) / radius, 1.35);
    const mobility = kind === 'dupatta' ? 0.15 + 0.85 * hemWeights[i] : 0.20 + 0.80 * hemWeights[i];
    const w = falloff * mobility;
    if (w < 1e-4) continue;

    const nx = basePositions[i3] + Math.max(-maxPull, Math.min(maxPull, offsets[i3] + localDelta.x * w));
    const ny = basePositions[i3 + 1] + Math.max(-maxPull, Math.min(maxPull, offsets[i3 + 1] + localDelta.y * w));
    const nz = basePositions[i3 + 2] + Math.max(-maxPull, Math.min(maxPull, offsets[i3 + 2] + localDelta.z * w));

    const [cx, cy, cz] = clampClothToBody(
      kind,
      nx,
      ny,
      nz,
      isSleeve,
      isDupattaTrail,
      dupattaLayerPad
    );
    offsets[i3] = cx - basePositions[i3];
    offsets[i3 + 1] = cy - basePositions[i3 + 1];
    offsets[i3 + 2] = cz - basePositions[i3 + 2];

    velocities[i3] += localDelta.x * w * 12;
    velocities[i3 + 1] += localDelta.y * w * 12;
    velocities[i3 + 2] += localDelta.z * w * 12;
    touched = true;
  }

  if (touched) {
    const state = getOrCreatePbdState(entry);
    syncPbdFromOffsets(state, basePositions, offsets, velocities);
  }
}

export function resetClothState(entries: ClothMeshEntry[]): void {
  for (const entry of entries) {
    entry.offsets.fill(0);
    entry.velocities.fill(0);
    const state = pbdStateCache.get(entry);
    if (state) {
      resetPbdClothState(state, entry.basePositions);
    }
    const pos = entry.mesh.geometry.attributes.position as THREE.BufferAttribute;
    (pos.array as Float32Array).set(entry.basePositions);
    pos.needsUpdate = true;

    const baseN = baseNormalCache.get(entry);
    const nAttr = entry.mesh.geometry.attributes.normal as THREE.BufferAttribute | undefined;
    if (baseN && nAttr) {
      (nAttr.array as Float32Array).set(baseN);
      nAttr.needsUpdate = true;
    }
  }
}

/**
 * Applies a directional force-push gust impulse across all currently visible cloth meshes
 * so garments billow, ripple, and settle back down under gravity.
 */
export function applyClothImpulse(
  entries: ClothMeshEntry[],
  fx = 2.6,
  fy = -0.32,
  fz = 1.9
): void {
  const dtStep = 1 / 60;
  for (const entry of entries) {
    if (!entry.mesh.visible) continue;
    const state = getOrCreatePbdState(entry);
    const { hemWeights, basePositions, velocities } = entry;
    const count = basePositions.length / 3;
    const isCollar = entry.fabric === 'collar';
    const scale = isCollar ? 0.15 : entry.fabric === 'denim' ? 0.72 : 1.15;

    for (let i = 0; i < count; i++) {
      const w = state.invMass[i];
      if (w <= 0) continue;
      const i3 = i * 3;
      const by = basePositions[i3 + 1];
      const ripple = 0.70 + 0.30 * Math.sin(by * 14 + basePositions[i3] * 11);
      const mob = (0.18 + 0.82 * hemWeights[i]) * scale * ripple;
      const dvx = fx * mob * dtStep;
      const dvy = fy * mob * dtStep;
      const dvz = fz * mob * dtStep;
      state.prevX[i] -= dvx;
      state.prevY[i] -= dvy;
      state.prevZ[i] -= dvz;
      velocities[i3] += fx * mob;
      velocities[i3 + 1] += fy * mob;
      velocities[i3 + 2] += fz * mob;
    }
  }
}

/**
 * Grounded PBD/Verlet cloth physics update across all garment meshes.
 * - ZERO fake idle sine-wave floating!
 * - Real downward gravity, 2D structural/shear/bend mesh constraints,
 *   live bone-driven inertial lag, dynamic arm/leg capsule collisions,
 *   floor contact friction, and live seam-safe normal recomputation.
 */
export function updateClothPhysics(
  entries: ClothMeshEntry[],
  tissue: SoftTissueState,
  dt: number,
  _timeSec = 0,
  speed = 1,
  motion?: ClothMotionContext
): void {
  const m = motion ?? createZeroMotionContext();
  const breath = Math.sin(tissue.breathPhase);
  const motionScale = Math.min(1.6, 0.72 + speed * 0.28);

  for (const entry of entries) {
    if (!entry.mesh.visible) continue;
    const { basePositions, offsets, velocities, hemWeights, kind, mesh, name } = entry;
    const state = getOrCreatePbdState(entry);
    const params = FABRIC_PARAMS[inferClothFabric(entry)];

    const isNeckWrap = name === 'DupattaNeckWrap';
    const isSleeve = name.includes('Sleeve');
    const isLeftSide = name.endsWith('_left') || name.includes('left') || name.startsWith('DupattaTrail');
    const isDupattaTrail = name.startsWith('DupattaTrail');
    const dupattaLayerPad = name === 'DupattaTrailSheer' ? DUPATTA_LAYER_PAD : 0;

    // Pick only matching-side LIVE bone capsules for sleeves & wide pants/jeans (fast & clean)
    let activeCapsules: ClothBoneCapsule[] | undefined;
    if (isSleeve && m.armCapsules && m.armCapsules.length > 0) {
      const targetSide = isLeftSide ? 'left' : 'right';
      activeCapsules = m.armCapsules.filter((c) => !c.side || c.side === targetSide);
    } else if (kind === 'palazzo' && m.legCapsules && m.legCapsules.length > 0) {
      const targetSide = isLeftSide ? 'left' : 'right';
      activeCapsules = m.legCapsules.filter((c) => !c.side || c.side === targetSide);
    }

    const legVelX = isLeftSide ? m.leftLegVelX : m.rightLegVelX;
    const legVelZ = isLeftSide ? m.leftLegVelZ : m.rightLegVelZ;
    const armVelX = isLeftSide ? m.leftArmVelX : m.rightArmVelX;
    const armVelY = isLeftSide ? m.leftArmVelY : m.rightArmVelY;
    const armVelZ = isLeftSide ? m.leftArmVelZ : m.rightArmVelZ;

    const getAccelForVertex = (
      i: number,
      _bx: number,
      by: number,
      bz: number
    ): [number, number, number] => {
      const hemW = hemWeights[i];
      let ax = 0;
      let ay = 0;
      let az = 0;

      if (kind === 'kameez') {
        if (isSleeve) {
          // Bell sleeve cuff lags opposite to live forearm/wrist motion
          ax = -armVelX * 4.8 * hemW * motionScale;
          ay = -armVelY * 2.2 * hemW * motionScale;
          az = -armVelZ * 5.2 * hemW * motionScale;
        } else {
          // Subtle ribcage breath expansion only on front bust band
          const chestBand = Math.exp(-Math.pow((by - 1.20) / 0.11, 2));
          const frontMask = bz > 0 ? Math.min(1, bz * 9) : 0;
          az += breath * 0.14 * chestBand * (0.25 + 0.75 * frontMask);
          // Real inertial swing from pelvis/chest acceleration & soft-tissue bounce
          ax += (-m.pelvisAccelX * 1.45 - m.chestAccelX * 0.65) * hemW * motionScale + tissue.hipOffsetX * 14 * hemW;
          ay += tissue.bustOffsetY * chestBand * 8 + tissue.bellyOffsetY * hemW * 6;
          az += (-m.pelvisAccelZ * 1.45 - m.chestAccelZ * 0.65) * hemW * motionScale;
        }
      } else if (kind === 'palazzo') {
        // Wide pleated palazzo responds to animated leg swing & pelvis acceleration
        ax += (-m.pelvisAccelX * 1.65 - legVelX * 4.2) * hemW * motionScale + tissue.hipOffsetX * 16 * hemW;
        ay += tissue.bellyOffsetY * 5 * hemW;
        az += (-m.pelvisAccelZ * 1.65 - legVelZ * 5.0) * hemW * motionScale;
      } else if (kind === 'dupatta') {
        if (isNeckWrap) {
          az += breath * 0.08;
          ay += tissue.bustOffsetY * 4;
        } else {
          // Trailing chiffon dupatta lags smoothly behind torso & gentle left-arm brush
          ax +=
            (-m.pelvisAccelX * 1.55 - m.chestAccelX * 0.95 - armVelX * 0.9) * hemW * motionScale +
            tissue.hipOffsetX * 18 * hemW;
          ay += (-m.pelvisAccelY * 0.7 + tissue.bustOffsetY * 6) * hemW;
          az +=
            (-m.pelvisAccelZ * 1.65 - m.chestAccelZ * 1.05 - armVelZ * 0.8) * hemW * motionScale;
        }
      } else if (kind === 'tankTop') {
        const chestBand = Math.exp(-Math.pow((by - 1.18) / 0.11, 2));
        const frontMask = bz > 0 ? Math.min(1, bz * 10) : 0;
        az += breath * 0.09 * chestBand * (0.25 + 0.75 * frontMask);
        ay += tissue.bustOffsetY * chestBand * 8;
      } else {
        ax += tissue.hipOffsetX * 10 * hemW;
      }

      return [ax, ay, az];
    };

    const projectCollision = (
      _i: number,
      x: number,
      y: number,
      z: number
    ): [number, number, number] =>
      clampClothToBody(
        kind,
        x,
        y,
        z,
        isSleeve,
        isDupattaTrail,
        dupattaLayerPad,
        activeCapsules
      );

    const moved = stepPbdClothMesh(
      state,
      basePositions,
      offsets,
      velocities,
      params,
      dt,
      getAccelForVertex,
      projectCollision,
      m.gravityScale ?? 1.0
    );

    if (moved) {
      const posAttr = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const count = basePositions.length / 3;
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        arr[i3] = state.curX[i];
        arr[i3 + 1] = state.curY[i];
        arr[i3 + 2] = state.curZ[i];
      }
      posAttr.needsUpdate = true;

      // Recompute seam-safe vertex normals over the cloth grid so moving folds catch live light
      const normAttr = mesh.geometry.attributes.normal as THREE.BufferAttribute | undefined;
      if (normAttr && state.gridRows > 1 && state.gridCols > 1) {
        recomputeClothGridNormals(arr, normAttr.array as Float32Array, state);
        normAttr.needsUpdate = true;
      }
    }
  }
}
