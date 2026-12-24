import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canthusRelief, lidRelief, tearFilmAfterBlink } from '../src/artworks/renderers/head/eyeDetail.ts';
import { attachFeatures } from '../src/artworks/renderers/head/features.ts';
import { headStrides as S, headSurface } from '../src/artworks/renderers/head/geometry.ts';

test('The upper skin fold relaxes on closure without pulling either eye corner', () => {
  const sample = (closure, side) => Math.max(...Array.from({ length: 60 }, (_, i) =>
    lidRelief(0.14, i / 140, false, side, 1 - closure, closure, 0)));
  assert(sample(0, 0) > 0.025);
  assert(sample(1, 0) < 0.2 * sample(0, 0));
  for (const side of [0, 1]) for (const lower of [true, false]) {
    assert.equal(lidRelief(-1, 0.16, lower, side, 1, 0, 0), 0);
    assert.equal(lidRelief(1, 0.16, lower, side, 1, 0, 0), 0);
  }
  assert.notEqual(lidRelief(-0.31, 0.15, false, 0, 1, 0, 0), lidRelief(-0.31, 0.15, false, 1, 1, 0, 0));
});

test('The inner-corner tissue is rounded into the opening and flattens under lid contact', () => {
  for (const side of [0, 1]) {
    const center = canthusRelief(-0.889, 0.53, 0.23, side);
    assert(center.lift > 0.04);
    assert.equal(canthusRelief(-1, 0.53, 0.23, side).lift, 0);
    assert.equal(canthusRelief(-0.889, 0.53, 0, side).lift, 0);
    assert.equal(canthusRelief(-0.889, 0, 0.23, side).lift, 0);
    assert(canthusRelief(-0.79, 0.57, 0.23, side).plica > 0.3);
  }
});

test('Blink refreshes corneal and lid moisture without moving the optical shell', () => {
  const face = (tearFilm) => ({
    eyes: [0, 1].map(side => ({
      cx: 2.01, cy: side * 0.028, half: 0.96, gazeX: 0.1, gazeY: -0.11, pupil: 0.36,
      brow: 0.01, upper: t => -0.32 * (1 - t * t), lower: t => 0.26 * (1 - t * t),
      closure: 0.05, tearFilm, lashes: [], sway: [],
    })),
    mouth: { open: 0, reach: 0, turn: 0, curl: 0, arches: [] },
  });
  const fresh = tearFilmAfterBlink(0), dry = tearFilmAfterBlink(6);
  assert(fresh > tearFilmAfterBlink(2) && dry < 0.90 && dry > 0.87);
  const rig = attachFeatures(headSurface(), face(fresh));
  rig.update(face(fresh));
  const v = rig.mesh.vertices, index = rig.mesh.indices[rig.mesh.glassStart] * S;
  const point = Array.from(v.slice(index, index + 3));
  const oldGloss = v[index + 8];
  const eyelid = rig.pockets.eyes[0].rays[Math.floor(rig.pockets.eyes[0].rays.length / 4)];
  const rim = eyelid.first + 19 * rig.pockets.eyes[0].step + 14;
  const oldRim = v[rim];
  rig.update(face(dry));
  assert.deepEqual(Array.from(v.slice(index, index + 3)), point);
  assert(v[index + 8] < oldGloss && v[rim] < oldRim && v[rim] > 0);
});
