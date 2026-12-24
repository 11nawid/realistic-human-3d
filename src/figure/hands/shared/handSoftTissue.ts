import type * as THREE from 'three';
import { gauss, smoothstep } from '../../core/math';
import type { CharacterPose, HandSide } from '../../core/types';
import { computeHandSoftTissueActivations, HAND_METRICS } from './handAnatomy';

export interface HandSoftTissueTarget {
  mesh: THREE.SkinnedMesh;
  side: HandSide;
  basePositions: Float32Array;
  baseNormals: Float32Array;
  wristOriginX: number;
  wristOriginY: number;
  wristOriginZ: number;
  /** Precomputed scalar influence masks for zero-GC real-time deformation */
  wTendon: Float32Array;
  wKnuckle: Float32Array;
  wPalmCompress: Float32Array;
  wThenar: Float32Array;
  wWrist: Float32Array;
  activeVerts: Int32Array;
  activeTris: Int32Array;
  normAccum: Float32Array;
  lastKey: string;
}

/**
 * Builds pose-dependent corrective soft-tissue buffers for both palms:
 * - Dorsal extensor tendon bowstringing on spread/extension
 * - Knuckle skin tightening & slight prominence on flexion
 * - Palmar crease/hollow compression on fist/grip
 * - Thenar muscle pad swelling on thumb opposition
 * - Subtle wrist crease bulge during sharp wrist flexion
 * Also caches affected vertex/triangle indices so normals update cleanly with zero GC.
 */
export function buildHandSoftTissueTargets(
  meshes: THREE.SkinnedMesh[],
  bones: Record<string, THREE.Bone>
): HandSoftTissueTarget[] {
  const targets: HandSoftTissueTarget[] = [];

  for (const mesh of meshes) {
    if (mesh.name !== 'leftPalm' && mesh.name !== 'rightPalm') continue;
    const side: HandSide = mesh.name === 'leftPalm' ? 'left' : 'right';
    const sign = side === 'left' ? 1 : -1;
    const wrist = bones[`${side}Wrist`];
    if (!wrist) continue;

    // Bind-pose world origin of wrist bone
    const wx = wrist.matrixWorld.elements[12];
    const wy = wrist.matrixWorld.elements[13];
    const wz = wrist.matrixWorld.elements[14];

    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const normAttr = mesh.geometry.attributes.normal as THREE.BufferAttribute;
    const base = new Float32Array(pos.array as Float32Array);
    const baseNormals = new Float32Array(normAttr.array as Float32Array);
    const count = base.length / 3;

    const wTendon = new Float32Array(count);
    const wKnuckle = new Float32Array(count);
    const wPalmCompress = new Float32Array(count);
    const wThenar = new Float32Array(count);
    const wWrist = new Float32Array(count);
    const activeFlag = new Uint8Array(count);
    const activeList: number[] = [];

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const lx = (base[i3] - wx) * sign; // + = dorsal, - = palmar
      const ly = base[i3 + 1] - wy;
      const lz = base[i3 + 2] - wz; // + = radial (thumb), - = ulnar (pinky)

      const t = Math.max(0, -ly / HAND_METRICS.palmLength);
      // Lock wrist seam (ly >= -0.008) at 0 and keep palm morphs strictly off finger shafts (t > 1.04)
      const wristFade = smoothstep(-0.008, -0.018, ly);
      const palmFade = 1 - smoothstep(0.98, 1.05, t);
      const dorsalMask = smoothstep(-0.001, 0.007, lx) * wristFade * palmFade;
      const palmarMask = smoothstep(-0.001, 0.007, -lx) * wristFade * palmFade;
      const sNorm = lz / HAND_METRICS.palmMaxWidth;

      // 4 extensor tendon tracks across the back of the hand
      const tendonTrack =
        gauss(sNorm, 0.56, 0.09) +
        gauss(sNorm, 0.19, 0.09) +
        gauss(sNorm, -0.20, 0.09) +
        gauss(sNorm, -0.56, 0.09);
      wTendon[i] = tendonTrack * smoothstep(0.12, 0.30, t) * (1 - smoothstep(0.84, 0.98, t)) * dorsalMask;

      // MCP knuckle cap band tightening outward when making a fist
      wKnuckle[i] = gauss(t, 0.95, 0.085) * dorsalMask;

      // Central palmar hollow deepens subtly when fingers curl into a fist
      wPalmCompress[i] =
        gauss(t, 0.56, 0.22) * Math.max(0, 1 - Math.abs(sNorm) * 1.15) * palmarMask;

      // Thenar pad puffs outward when thumb opposes across the palm
      wThenar[i] =
        gauss(t, 0.34, 0.20) * smoothstep(0.12, 0.72, sNorm) * palmarMask;

      // Subtle wrist flexion tissue shift near y = -0.016 (leaves cuff seam locked)
      wWrist[i] = gauss(t, 0.12, 0.055) * palmarMask;

      if (
        wTendon[i] + wKnuckle[i] + wPalmCompress[i] + wThenar[i] + wWrist[i] >
        0.008
      ) {
        activeFlag[i] = 1;
        activeList.push(i);
      }
    }

    // Collect triangles touching any active soft-tissue vertex so normals update cleanly in O(active)
    const idxAttr = mesh.geometry.getIndex();
    const triList: number[] = [];
    if (idxAttr) {
      const idxArr = idxAttr.array;
      for (let t = 0; t < idxArr.length; t += 3) {
        const a = idxArr[t];
        const b = idxArr[t + 1];
        const c = idxArr[t + 2];
        if (activeFlag[a] || activeFlag[b] || activeFlag[c]) {
          triList.push(a, b, c);
        }
      }
    }

    targets.push({
      mesh,
      side,
      basePositions: base,
      baseNormals,
      wristOriginX: wx,
      wristOriginY: wy,
      wristOriginZ: wz,
      wTendon,
      wKnuckle,
      wPalmCompress,
      wThenar,
      wWrist,
      activeVerts: new Int32Array(activeList),
      activeTris: new Int32Array(triList),
      normAccum: new Float32Array(count * 3),
      lastKey: '',
    });
  }

  return targets;
}

export function updateHandSoftTissue(
  targets: HandSoftTissueTarget[],
  pose: CharacterPose
): void {
  for (const target of targets) {
    const sign = target.side === 'left' ? 1 : -1;
    const arm = target.side === 'left' ? pose.leftArm : pose.rightArm;
    const act = computeHandSoftTissueActivations(arm.hand.fingers, arm.hand.wristFlex);

    // Skip redundant recompute when pose activations are unchanged
    const key = `${Math.round(act.tendonBowstring * 200)}_${Math.round(act.knuckleTighten * 200)}_${Math.round(act.palmCompress * 200)}_${Math.round(act.thenarPuff * 200)}_${Math.round(act.wristFlexBulge * 200)}`;
    if (key === target.lastKey) continue;
    target.lastKey = key;

    const gTendon = act.tendonBowstring * 0.00125;
    const gKnuckle = act.knuckleTighten * 0.00145;
    const gCompress = -act.palmCompress * 0.00165; // deepens hollow inward (-dorsal)
    const gThenar = act.thenarPuff * 0.00220;
    const gWrist = act.wristFlexBulge * 0.00078;

    const pos = target.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const normAttr = target.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const nArr = normAttr.array as Float32Array;
    const base = target.basePositions;
    const accum = target.normAccum;
    const activeVerts = target.activeVerts;
    const activeTris = target.activeTris;

    for (let k = 0; k < activeVerts.length; k++) {
      const i = activeVerts[k];
      const i3 = i * 3;
      // Displacement along hand dorsal-palmar axis (sign * X)
      const dorsalDelta =
        target.wTendon[i] * gTendon +
        target.wKnuckle[i] * gKnuckle +
        target.wPalmCompress[i] * gCompress -
        target.wThenar[i] * gThenar -
        target.wWrist[i] * gWrist;
      arr[i3] = base[i3] + sign * dorsalDelta;
      arr[i3 + 1] = base[i3 + 1];
      arr[i3 + 2] = base[i3 + 2];
      accum[i3] = 0;
      accum[i3 + 1] = 0;
      accum[i3 + 2] = 0;
    }

    // Recompute area-weighted vertex normals strictly over active palm/dorsal regions
    if (activeTris.length > 0) {
      for (let t = 0; t < activeTris.length; t += 3) {
        const a = activeTris[t];
        const b = activeTris[t + 1];
        const c = activeTris[t + 2];
        const a3 = a * 3;
        const b3 = b * 3;
        const c3 = c * 3;
        const e1x = arr[b3] - arr[a3];
        const e1y = arr[b3 + 1] - arr[a3 + 1];
        const e1z = arr[b3 + 2] - arr[a3 + 2];
        const e2x = arr[c3] - arr[a3];
        const e2y = arr[c3 + 1] - arr[a3 + 1];
        const e2z = arr[c3 + 2] - arr[a3 + 2];
        const fnx = e1y * e2z - e1z * e2y;
        const fny = e1z * e2x - e1x * e2z;
        const fnz = e1x * e2y - e1y * e2x;
        accum[a3] += fnx;
        accum[a3 + 1] += fny;
        accum[a3 + 2] += fnz;
        accum[b3] += fnx;
        accum[b3 + 1] += fny;
        accum[b3 + 2] += fnz;
        accum[c3] += fnx;
        accum[c3 + 1] += fny;
        accum[c3 + 2] += fnz;
      }

      for (let k = 0; k < activeVerts.length; k++) {
        const i = activeVerts[k];
        const i3 = i * 3;
        const len = Math.hypot(accum[i3], accum[i3 + 1], accum[i3 + 2]);
        if (len > 1e-8) {
          const inv = 1 / len;
          nArr[i3] = accum[i3] * inv;
          nArr[i3 + 1] = accum[i3 + 1] * inv;
          nArr[i3 + 2] = accum[i3 + 2] * inv;
        }
      }
      normAttr.needsUpdate = true;
    }

    pos.needsUpdate = true;
  }
}
