import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facialTissueRelief, cheekCompartments, tissueOutsideFeatures } from '../src/artworks/renderers/head/softTissue.ts';

test('Added anatomical volumes leave existing eye, nose, brow, and lip anchors pinned', () => {
  for (const [u,v] of [[2.01,0],[2.01,-0.97],[0.66,2.06],[0,1.83],[0,3.75],[1.32,3.56]]) {
    assert.equal(tissueOutsideFeatures(u,v),0);
    const edit=facialTissueRelief(u,v,1.7);
    assert.equal(Math.abs(edit.dx),0);
    assert.equal(Math.abs(edit.dz),0);
  }
});

test('Distinct fat compartments project at the cheek and thin toward the orbital tether', () => {
  const malar=facialTissueRelief(2.1,1.67,1.85);
  const low=facialTissueRelief(2.34,2.77,2.42);
  const fold=facialTissueRelief(0.0,4.36,0);
  const chin=facialTissueRelief(0.0,4.99,0);
  assert(malar.dz > 0.18 && malar.thickness > 0.19);
  assert(low.dz > 0.085 && low.dz < malar.dz);
  assert(chin.dz > 0.065 && fold.dz < chin.dz);
  assert.notEqual(malar.dz,facialTissueRelief(-2.1,1.67,1.85).dz);
  const pad=cheekCompartments(2.34,2.86);
  assert(pad.buccal > pad.zygoma * 2);
});

test('The temple inset fades into the scalp and mandibular edge without a new seam', () => {
  const temple=facialTissueRelief(3.4,-1.24,3.61);
  const end=facialTissueRelief(3.4,-1.24,5.389);
  assert(temple.dx < -0.055 && temple.dz < 0);
  assert(Math.abs(end.dx) < 0.0001 && Math.abs(end.dz) < 0.0001);
});
