import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headSurface, headStrides as S } from '../src/artworks/renderers/head/geometry.ts';
import { attachFeatures } from '../src/artworks/renderers/head/features.ts';
import { centerX, centerZ, radius } from '../src/artworks/renderers/head/openings.ts';

function pose(closure, gazeX, gazeY) {
  const eyes = [1, -1].map(sign => {
    const cy = sign === 1 ? 0 : 0.03;
    const line = t => cy + 0.022 - 0.065 * t + 0.136 * (1 - t * t);
    return {
      cx: 2.01, cy, half: 0.98, gazeX: sign * gazeX, gazeY, pupil: 0.34, brow: 0, closure,
      upper: t => line(t) - (1 - closure) * 0.45 * (1 - t * t),
      lower: t => line(t) + (1 - closure) * 0.092 * (1 - t * t),
      lashes: [], sway: [],
      contact: { x: sign * centerX, y: -0.24, depth: 0.055, sx: 0.021, sy: -0.03 },
    };
  });
  return { eyes, mouth: { open: 0, reach: 0, turn: 0, curl: 0, arches: [] } };
}

test('Lid triangles clear the rotated cornea throughout a loaded blink, including above the moving seam', () => {
  const rig = attachFeatures(headSurface(), pose(0, 0, 0));
  const v = rig.mesh.vertices;
  // Check triangle interiors, independently of the lid collision formula.
  // The original leak occurred halfway up the upper lid, away from the rim.
  for (const [gx, gy] of [[0, 0], [-1, -1], [1, -1], [0.98, 1], [-0.9, 0.6]]) {
    for (const closure of [0, 0.47, 0.78, 0.96, 1]) {
      const p = pose(closure, gx, gy);
      rig.update(p);
      for (const [side, { rays, step }] of rig.pockets.eyes.entries()) {
        const eye = p.eyes[side];
        const yaw = eye.gazeX * 0.318, pitch = eye.gazeY * 0.218 - 0.062 * 1.48;
        function check(a, b, c) {
          const mean = k => (v[a + k] + v[b + k] + v[c + k]) / 3;
          const x = Math.abs(mean(0)) - centerX, y = mean(1) - 0.862 * eye.cy, z = mean(2) - centerZ;
          if (x * x + y * y > 0.39) return;
          const forward = (x * Math.sin(yaw) + z * Math.cos(yaw)) * Math.cos(pitch) + y * Math.sin(pitch);
          const distance2 = x * x + y * y + z * z;
          const r2 = distance2 - forward * forward;
          assert(distance2 > radius ** 2, 'sclera protrudes through lid');
          if (r2 < 0.315 ** 2) {
            const dome = Math.sqrt(radius ** 2 - r2) + 0.036 * (1 - r2 / 0.315 ** 2) ** 2;
            assert(forward > dome + 0.003, 'cornea protrudes through lid');
          }
        }
        for (const [i, ray] of rays.entries()) {
          const next = rays[(i + 1) % rays.length];
          for (let j = 0; j < 16; j++) {
            const a = ray.first + j * step, b = next.first + j * step;
            check(a, b, a + step);
            check(b, b + step, a + step);
          }
          if (closure === 1 && i > 0 && i < rays.length / 2) {
            const a = ray.first + 16 * step, b = rays[rays.length - i].first + 16 * step;
            assert(Math.hypot(v[a] - v[b], v[a+1] - v[b+1], v[a+2] - v[b+2]) < 0.00001);
          }
        }
      }
    }
  }
});
