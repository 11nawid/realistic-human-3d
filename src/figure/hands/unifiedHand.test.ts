import assert from 'node:assert/strict';
import test from 'node:test';
import { createZeroPose, JOINT_LIMITS } from '../core/kinematics';
import { pushSkinWeight4 } from '../core/math';
import type { FingerName, HandSide } from '../core/types';
import { applyBodyDragDelta } from '../physics/dragSolver';
import { HAND_FINGER_ANATOMY } from './shared/handAnatomy';
import {
  computeUnifiedHandWeights,
  evaluateUnifiedHandColor,
  evaluateUnifiedHandSdf,
  type HandBoneChainData,
  type HandSdfRig,
  measureRingFingerRadii,
} from './shared/handSdf';
import { extractSurfaceNets } from './shared/surfaceNets';

function makeTestRig(side: HandSide): HandSdfRig {
  const sign = side === 'left' ? 1 : -1;
  const fingers = {} as Record<FingerName, HandBoneChainData>;
  const names: FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  let idx = 1;

  for (const name of names) {
    const spec = HAND_FINGER_ANATOMY[name];
    const [L1, L2, L3] = spec.lengths;
    const bx = spec.baseZ * sign;
    const by = spec.baseY;
    const bz = spec.baseX;
    if (name === 'thumb') {
      // Approximate fanned-out thumb rest chain matching skeleton pose
      const dx = -0.35 * sign;
      const dy = -0.68;
      const dz = 0.64;
      const p0: [number, number, number] = [bx, by, bz];
      const p1: [number, number, number] = [bx + dx * L1, by + dy * L1, bz + dz * L1];
      const p2: [number, number, number] = [p1[0] + dx * L2, p1[1] + dy * L2, p1[2] + dz * L2];
      const p3: [number, number, number] = [p2[0] + dx * L3, p2[1] + dy * L3, p2[2] + dz * L3];
      fingers[name] = {
        name,
        p0,
        p1,
        p2,
        p3,
        dorsal1: [0.65 * sign, -0.32, 0.68],
        dorsal2: [0.65 * sign, -0.32, 0.68],
        dorsal3: [0.65 * sign, -0.32, 0.68],
        lat1: [0.6 * sign, 0.65, -0.46],
        lat2: [0.6 * sign, 0.65, -0.46],
        lat3: [0.6 * sign, 0.65, -0.46],
        idx1: idx++,
        idx2: idx++,
        idx3: idx++,
      };
    } else {
      const splay =
        name === 'index'
          ? 0.105
          : name === 'middle'
            ? 0.014
            : name === 'ring'
              ? -0.062
              : -0.148;
      const len = Math.hypot(0, -1, splay);
      const dy = -1 / len;
      const dz = splay / len;
      const p0: [number, number, number] = [bx, by, bz];
      const p1: [number, number, number] = [bx, by + dy * L1, bz + dz * L1];
      const p2: [number, number, number] = [p1[0], p1[1] + dy * L2, p1[2] + dz * L2];
      const p3: [number, number, number] = [p2[0], p2[1] + dy * L3, p2[2] + dz * L3];
      fingers[name] = {
        name,
        p0,
        p1,
        p2,
        p3,
        dorsal1: [sign, 0, 0],
        dorsal2: [sign, 0, 0],
        dorsal3: [sign, 0, 0],
        lat1: [0, -dz, dy < 0 ? -dy : dy],
        lat2: [0, -dz, dy < 0 ? -dy : dy],
        lat3: [0, -dz, dy < 0 ? -dy : dy],
        idx1: idx++,
        idx2: idx++,
        idx3: idx++,
      };
    }
  }

  return { side, sign, wristIdx: 0, fingers };
}

for (const side of ['left', 'right'] as HandSide[]) {
  test(`${side} unified hand SDF extracts a single watertight manifold with valid normals and weights`, () => {
    const rig = makeTestRig(side);
    const extracted = extractSurfaceNets({
      minX: -0.045,
      maxX: 0.045,
      minY: -0.19,
      maxY: 0.022,
      minZ: -0.06,
      maxZ: 0.095,
      step: 0.0024, // matches exact shipped buildUnifiedHand resolution
      sdf: (x, y, z) => evaluateUnifiedHandSdf(rig, x, y, z),
      smoothIterations: 8,
      projectIterations: 0,
    });

    const vCount = extracted.positions.length / 3;
    const triCount = extracted.indices.length / 3;
    assert.ok(vCount > 500, `Expected dense mesh, got ${vCount} vertices`);
    assert.ok(triCount > 1000, `Expected >1000 tris, got ${triCount}`);

    // Check watertightness: every undirected edge must appear in EXACTLY 2 triangles (0 boundary holes!)
    const edgeCounts = new Map<string, number>();
    const addEdge = (a: number, b: number) => {
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const k = `${lo}_${hi}`;
      edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
    };
    const adj: number[][] = Array.from({ length: vCount }, () => []);
    for (let t = 0; t < triCount; t++) {
      const a = extracted.indices[t * 3];
      const b = extracted.indices[t * 3 + 1];
      const c = extracted.indices[t * 3 + 2];
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
      adj[a].push(b, c);
      adj[b].push(a, c);
      adj[c].push(a, b);
    }

    let boundaryEdges = 0;
    let nonManifoldEdges = 0;
    for (const c of edgeCounts.values()) {
      if (c === 1) boundaryEdges++;
      else if (c !== 2) nonManifoldEdges++;
    }
    assert.equal(boundaryEdges, 0, `${side} hand has ${boundaryEdges} open boundary edges!`);
    assert.equal(nonManifoldEdges, 0, `${side} hand has ${nonManifoldEdges} non-manifold edges!`);

    // Single connected component (wrist, palm, webs, thumb, and all 4 fingers are ONE continuous skin piece!)
    const seen = new Uint8Array(vCount);
    const queue: number[] = [0];
    seen[0] = 1;
    let visited = 0;
    while (queue.length > 0) {
      const u = queue.pop()!;
      visited++;
      for (const v of adj[u]) {
        if (!seen[v]) {
          seen[v] = 1;
          queue.push(v);
        }
      }
    }
    assert.equal(visited, vCount, `${side} hand is disconnected: ${visited}/${vCount} vertices in main shell`);

    // Check finite unit normals, normalized skin weights, wrist lock, and bounded colors
    let wristChecked = 0;
    for (let i = 0; i < vCount; i++) {
      const i3 = i * 3;
      const x = extracted.positions[i3];
      const y = extracted.positions[i3 + 1];
      const z = extracted.positions[i3 + 2];
      const nx = extracted.normals[i3];
      const ny = extracted.normals[i3 + 1];
      const nz = extracted.normals[i3 + 2];
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
      const nLen = Math.hypot(nx, ny, nz);
      assert.ok(Math.abs(nLen - 1.0) < 0.05, `Non-unit normal length ${nLen} at vertex ${i}`);

      const rawWeights = computeUnifiedHandWeights(rig, x, y, z);
      const sIdx: number[] = [];
      const sWgt: number[] = [];
      pushSkinWeight4(sIdx, sWgt, rawWeights);
      const sum = sWgt[0] + sWgt[1] + sWgt[2] + sWgt[3];
      assert.ok(Math.abs(sum - 1.0) < 1e-4, `Weights sum to ${sum} at vertex ${i}`);

      if (y >= -0.004) {
        wristChecked++;
        assert.equal(sIdx[0], rig.wristIdx);
        assert.ok(sWgt[0] > 0.999, `Wrist vertex not locked: ${sWgt[0]}`);
      }

      const tone = evaluateUnifiedHandColor(rig, x, y, z, nx, ny, nz);
      assert.ok(tone.r >= 0.6 && tone.r <= 1.3);
      assert.ok(tone.g >= 0.6 && tone.g <= 1.3);
      assert.ok(tone.b >= 0.6 && tone.b <= 1.3);
      assert.ok(tone.palmarFactor >= 0 && tone.palmarFactor <= 1);
    }
    assert.ok(wristChecked > 5, 'Expected wrist seam vertices');

    // Ring fit clearance check
    const fit = measureRingFingerRadii(rig, 0.45);
    assert.ok(fit.radiusDorsal > 0.006 && fit.radiusDorsal < 0.011, `Bad dorsal ring radius: ${fit.radiusDorsal}`);
    assert.ok(fit.radiusLat > 0.006 && fit.radiusLat < 0.011, `Bad lat ring radius: ${fit.radiusLat}`);
  });
}

test('dragSolver clamps finger curl strictly within [0, 1] preventing backward hyperextension', () => {
  const pose = createZeroPose();
  // Drag hard backward on left index finger
  for (let i = 0; i < 40; i++) {
    applyBodyDragDelta(pose, { kind: 'finger', side: 'left', finger: 'index' }, 0.5, 0.5, 0.5);
  }
  assert.ok(
    pose.leftArm.hand.fingers.index >= JOINT_LIMITS.fingerCurl[0],
    `Curl hyperextended below min: ${pose.leftArm.hand.fingers.index}`
  );
  assert.ok(
    pose.leftArm.hand.fingers.index <= JOINT_LIMITS.fingerCurl[1],
    `Curl exceeded max: ${pose.leftArm.hand.fingers.index}`
  );

  // Drag hard in opposite direction
  for (let i = 0; i < 40; i++) {
    applyBodyDragDelta(pose, { kind: 'finger', side: 'left', finger: 'index' }, -0.5, -0.5, -0.5);
  }
  assert.ok(pose.leftArm.hand.fingers.index >= 0);
  assert.ok(pose.leftArm.hand.fingers.index <= 1);
});
