import { headStrides as S } from './geometry.ts';

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ramp = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
type Sample = { i: number; gain: number; neighbors: number[]; weights: number[]; dyWeights: number[]; dzWeights: number[]; normalGain: number };

// Fair the lateral wall with a compact local plane fit in (y,z),
// moving real vertices on both sides of the weld. The original
// cheeks and auricular attachment are held outside the support.
export function fairPostauricular(head: number[], weld: number[], bust: number[], first: number, sides: number, pole: number, fitNormals = true, attachments = new Map<number,number>()) {
  let samples: Sample[] | undefined, affected: Set<number>;
  const radius = fitNormals ? 0.94 : 1.34;
  let faces: number[] = [], staged: Float32Array;
  const patch = (v: Float32Array, i: number) => {
    const a = i * S, x = Math.abs(v[a]), y = v[a + 1], z = v[a + 2];
    let earClearance = 1;
    if (!fitNormals) {
      if (i > pole && i < first && !attachments.has(i)) return 0;
      // The same spatial support on clipped and original vertices. Using
      // row IDs here gave the two sides of a fractional cut different
      // displacements and recreated a lip immediately below the ear.
      const belowLobe = ramp((y - 1.35) / 0.80);
      earClearance = (belowLobe + (1 - belowLobe) * ramp((-z - 2.05) / 1.02)) * (attachments.get(i) ?? 1);
    } else if (i <= pole) {
      const c = (i - 1) % sides, row = 1 + Math.floor((i - 1) / sides);
      const clearAngular = ramp((Math.min(c, sides - c) - 89) / 13);
      earClearance = 1 - (1 - clearAngular) * (1 - ramp((row - 114) / 19));
    } else if (i < first) return 0;
    const anterior = fitNormals ? ramp((-0.82 - z) / 0.55) : ramp((0.35 - z) / 1.15);
    return earClearance * ramp((x - 0.94) / 0.58) * anterior * ramp((z + 4.11) / 0.68) *
      ramp((y - 1.31) / 0.76) * ramp((4.50 - y) / 0.79) *
      Math.exp(-(((y - (3.18 + 0.39 * z)) / 1.10) ** 2));
  };

  function normalPatch(v: Float32Array, i: number) {
    if(i>pole && i<first)return 0; // Only skin and seam; never the ears.
    const a=i*S,x=Math.abs(v[a]),y=v[a+1],z=v[a+2];
    return ramp((x-.87)/.64)*ramp((y-2.22)/.91)*ramp((5.31-y)/.92)*
      ramp((.48-z)/.68)*ramp((z+3.78)/.78);
  }
  function prepare(v: Float32Array) {
    const all = new Set<number>(), site = new Set<number>();
    for (const run of [head, weld, bust]) for (const i of run) all.add(i);
    const left: number[] = [], right: number[] = [];
    for (const i of all) {
      const p = i * S;
      // The free pinna is a different surface. Including it in this fit
      // pulled the skin under the lobe outward into a triangular flange.
      const skullSample = fitNormals || i <= pole || i >= first;
      if (skullSample && v[p + 1] > 0.65 && v[p + 1] < 5.20 && v[p + 2] < 0.90 &&
          v[p + 2] > -4.85 && Math.abs(v[p]) > 0.65)
        (v[p] < 0 ? left : right).push(i);
      if (patch(v, i) > 0.003 || normalPatch(v,i) > .003) site.add(i);
    }
    const result: Sample[] = [];
    for (const i of site) {
      const a = i * S, neighbors: number[] = [], weights: number[] = [];
      let total = 0, yy = 1e-5, zz = 1e-5, yz = 0, y = 0, z = 0;
      for (const j of (v[a] < 0 ? left : right)) {
        const b = j * S, dy = v[b + 1] - v[a + 1], dz = v[b + 2] - v[a + 2];
        const d2 = dy * dy + dz * dz * 0.79;
        if (d2 > radius ** 2) continue;
        // Smooth compact support and avoid pulling in the tip of the ear.
        const w = (1 - d2 / (radius ** 2)) ** 3 * ramp((0.83 - Math.abs(v[b] - v[a])) / 0.53);
        if (w <= 0) continue;
        neighbors.push(j);
        weights.push(w);
        total += w; yy += w * dy * dy; zz += w * dz * dz; yz += w * dy * dz;
        y += w * dy; z += w * dz;
      }
      const det = yy * zz - yz * yz;
      if (neighbors.length < 5 || det < 1e-8) continue;
      const cy = (zz * y - yz * z) / det, cz = (yy * z - yz * y) / det;
      const denom = total - cy * y - cz * z;
      if (denom < 1e-5) continue;

      const centeredYY = yy - y * y / total;
      const centeredZZ = zz - z * z / total;
      const centeredYZ = yz - y * z / total;
      const plane = centeredYY * centeredZZ - centeredYZ * centeredYZ;
      if (plane < 1e-8) continue;
      const dyWeights: number[] = [], dzWeights: number[] = [];
      for (let j = 0; j < weights.length; j++) {
        const b = neighbors[j] * S, dy=v[b + 1] - v[a + 1], dz=v[b + 2] - v[a + 2];
        const yCentered = dy - y / total, zCentered = dz - z / total;
        const weight = weights[j] / plane;
        dyWeights.push(weight * (centeredZZ * yCentered - centeredYZ * zCentered));
        dzWeights.push(weight * (centeredYY * zCentered - centeredYZ * yCentered));
        weights[j] *= (1 - cy * dy - cz * dz) / denom;
      }
      result.push({
        i, gain: Math.min(0.97, 1.20 * patch(v, i)), normalGain: normalPatch(v, i),
        neighbors, weights, dyWeights, dzWeights,
      });
    }
    affected = new Set(result.filter(r=>r.gain>.003).map(r => r.i));
    for (const run of [head, weld, bust]) for (let k = 0; k < run.length; k += 3) {
      if (affected.has(run[k]) || affected.has(run[k + 1]) || affected.has(run[k + 2])) faces.push(run[k], run[k + 1], run[k + 2]);
    }
    staged = new Float32Array(result.length);
    return result;
  }
  return (v: Float32Array) => {
    samples ??= prepare(v);
    for (let pass = 0; pass < (fitNormals ? 2 : 3); pass++) {
      for (let k = 0; k < samples.length; k++) {
        const { i, gain, neighbors, weights } = samples[k];
        let fit = 0;
        for (let j = 0; j < neighbors.length; j++) fit += weights[j] * v[neighbors[j] * S];
        const x = v[i * S];
        staged[k] = x + gain * Math.max(-0.19, Math.min(0.19, fit - x));
      }
      for (let k = 0; k < samples.length; k++) v[samples[k].i * S] = staged[k];
    }
    for (const i of affected) { const k = i * S + 3; v[k] = v[k + 1] = v[k + 2] = 0; }
    for (let k = 0; k < faces.length; k += 3) {
      const a = faces[k] * S, b = faces[k+1] * S, c = faces[k+2] * S;
      const ux = v[b]-v[a], uy = v[b+1]-v[a+1], uz = v[b+2]-v[a+2];
      const vx = v[c]-v[a], vy = v[c+1]-v[a+1], vz = v[c+2]-v[a+2];
      const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
      const m = Math.hypot(nx,ny,nz) || 1;
      for(let j=0;j<3;j++){ const i=faces[k+j]; if(affected.has(i)) {
        const o=i*S+3; v[o]+=nx/m; v[o+1]+=ny/m; v[o+2]+=nz/m;
      }}
    }
    for (const i of affected) {
      const k=i*S+3, n=Math.hypot(v[k],v[k+1],v[k+2]) || 1;
      v[k]/=n; v[k+1]/=n; v[k+2]/=n;
    }

    if (!fitNormals) return;
    // Evaluate the differential of a local physical surface in y-z
    // coordinates. It is stable through unevenly tessellated weld strips
    // and agrees with the face normal wherever the support fades.
    for (const sample of samples) {
      const {i, neighbors, dyWeights, dzWeights, normalGain} = sample;
      const k=i*S, orientation=Math.sign(v[k]);
      if(normalGain<=0 || orientation*v[k+3]<.43) continue;
      let slopeY=0,slopeZ=0;
      for(let j=0;j<neighbors.length;j++){
        const delta=v[neighbors[j]*S]-v[k];
        slopeY+=delta*dyWeights[j];slopeZ+=delta*dzWeights[j];
      }
      const n=Math.hypot(1,slopeY,slopeZ);
      const nx=orientation/n,ny=-orientation*slopeY/n,nz=-orientation*slopeZ/n;
      const alignment=nx*v[k+3]+ny*v[k+4]+nz*v[k+5];
      const blend=.91*normalGain*ramp((alignment-.44)/.37);
      const x=v[k+3]+blend*(nx-v[k+3]),y=v[k+4]+blend*(ny-v[k+4]),z=v[k+5]+blend*(nz-v[k+5]);
      const len=Math.hypot(x,y,z)||1;
      v[k+3]=x/len;v[k+4]=y/len;v[k+5]=z/len;
    }
  };
}
