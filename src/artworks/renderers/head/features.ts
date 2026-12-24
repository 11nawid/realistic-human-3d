import type { EyePose, FacialPose } from '../../types';
import { openings, centerX, centerZ, irisRadius, radius, margin, ocularFront, gazePitch, gazeYaw, cornealRise } from './openings.ts';
import { nasalProbeRadius, vestibularPoint } from '../nasalProbe.ts';
import { ramp } from '../skin/anatomy.ts';
import { updateNormals, headStrides, type headSurface } from './geometry.ts';
import { browRings, browSides, browStrands, poseBrow } from './brows.ts';
import { canthusRelief } from './eyeDetail.ts';
import { bakeBrowContact } from './browContact.ts';
import { localHairBend, type HairBrushFiber } from './hairBrush.ts';
import {jawKinematics,jawPoint} from './jawMotion.ts';
import {sharedIrisPigment} from './irisPigment.ts';
import {perioralPad} from './perioralPad.ts';

export type RenderMesh = {
  vertices: Float32Array;
  indices: Uint32Array;
  glassStart: number;
  bustIndexCount?: number;
  pickEnd: number;
  pickVertices: number;
  skinCount: number;
  earVertexStart: number;
  skinIndices: number;
  detailStart: number;
  toolStart: number;
  browStart: number;
  browContact?: Uint8Array;
  hairBrushFibers?: HairBrushFiber[];
  probeActive: boolean;
  lowerDentalRanges?: readonly (readonly [number,number])[];
  eyeOptics?: readonly {side:number;sclera:readonly [number,number];iris:readonly [number,number];chamber:readonly [number,number];cornea:readonly [number,number]}[];
  jawOpen?: number;
  bind?: Float32Array;
};
const tau = Math.PI * 2;
const bell = (x: number) => Math.exp(-x * x);
// Bake both high-resolution color tiles once; camera reflections remain
// optional live overlays and the actual corneal light is view dependent.
const irisReliefCache=new Map<string,HTMLCanvasElement>();
function irisReliefTile(size:number,side:number){
  const key=size+':'+side,old=irisReliefCache.get(key);if(old)return old;
  const tile=document.createElement('canvas');tile.width=tile.height=size;
  const ctx=tile.getContext('2d')!,pixels=ctx.createImageData(size,size);
  pixels.data.set(sharedIrisPigment(size,side));ctx.putImageData(pixels,0,0);
  irisReliefCache.set(key,tile);return tile;
}
export function paintIrises(ctx: CanvasRenderingContext2D, eyes: EyePose[]) {
  ctx.resetTransform();const size=ctx.canvas.height;
  for(const [side,eye] of eyes.entries()){
    ctx.save();ctx.drawImage(irisReliefTile(size,side),side*size,0,size,size);
    if(eye.reflection){ctx.globalCompositeOperation='screen';ctx.globalAlpha=.48;ctx.drawImage(eye.reflection,side*size,0,size,size);}
    ctx.restore();
  }
}

export function attachFeatures(skin: ReturnType<typeof headSurface>, initial?: FacialPose) {
  const tris: number[] = [];
  const stride = headStrides;
  const pockets = openings(skin);
  let count = pockets.count;
  function grid(cols: number, rows: number, reverse = false, wrap = true) {
    const first = count;
    count += cols * rows;
    for (let row = 0; row < rows - 1; row++)
      for (let c = 0; c < (wrap ? cols : cols - 1); c++) {
        const a = first + row * cols + c,
          b = first + row * cols + ((c + 1) % cols);
        if (reverse) tris.push(a, a + cols, b, b, a + cols, b + cols);
        else tris.push(a, b, a + cols, b, b + cols, a + cols);
      }
    return first * stride;
  }
  const segments = 80,
    capRows = 16,
    globeRows = 32;
  // Close a pole with one shared vertex. Separate material boundaries
  // at the pupil and limbus coincide exactly in the gaze frame.
  function capped(rows: number, back = false) {
    const start = grid(segments, rows - 1, true);
    const pole = count++;
    const base = start / stride + (back ? rows - 2 : 0) * segments;
    for (let i = 0; i < segments; i++) {
      const a = base + i,
        b = base + ((i + 1) % segments);
      if (back) tris.push(a, pole, b);
      else tris.push(pole, a, b);
    }
    return start;
  }
  const orbits = initial?.eyes.map(() => ({
    membrane: grid(89, 15, false, false),
    sclera: capped(globeRows, true),
    iris: grid(segments, 12, true),
    chamber: capped(5),
  }));
  // Use the actual cervical, cusp and gum grids of the close-up renderer.
  const dental = initial?.mouth.arches.map((arch, index) => {
    const step = 2;
    const cols = arch.stride / step,
      rows = Math.ceil(arch.vertices.length / arch.stride / step);
    const reverse = (Math.floor(index / 14) % 2 === 0) !== arch.lower;
    // The final crown ring converges to a single point. A triangle fan
    // avoids creating a ring of coincident vertices and zero-area faces.
    const crown = index % 2 === 0;
    const first = grid(cols, rows - Number(crown), crown ? reverse : !reverse);
    if (crown) {
      const tip = count++;
      for (let k = 0; k < cols; k++) {
        const a = first / stride + (rows - 2) * cols + k;
        const b = k === cols - 1 ? a + 1 - cols : a + 1;
        if (reverse) tris.push(a, tip, b);
        else tris.push(a, b, tip);
      }
    }
    return { first, cols, rows, step, crown };
  });
  const tongue = initial ? grid(48, 32) : 0;

  const smoothEnd = count * stride;
  const normalEnd = pockets.indices.length + tris.length;
  const hairs = initial?.eyes.map((eye) => ({
    lashes: eye.lashes.map(() => grid(4, 7)),
    lowerLashes: (eye.lowerLashes ?? []).map(() => grid(4, 6)),
  }));
  // Bind the follicles on the stitched eyelid/forehead surface. Cache
  // the three triangle indices and barycentric weights along each shaft.
  const neutral = new Float32Array(pockets.count * stride);
  neutral.set(skin.vertices);
  pockets.auricles(neutral);
  if (initial) {
    pockets.update(neutral, initial);
    updateNormals(neutral, pockets.indices);
  }
  const browStart = pockets.indices.length + tris.length;
  const brows = initial?.eyes.map((_, side) =>
    browStrands(neutral, pockets.indices, side).map((hair) => ({ ...hair, first: grid(browSides, browRings) })),
  );
  const detailStart = pockets.indices.length + tris.length;
  const hairBrushFibers: HairBrushFiber[] = [];
  for (const [side, group] of (brows ?? []).entries()) {
    for (const hair of group) hairBrushFibers.push({ first: hair.first, last: hair.first + (browRings - 1) * browSides * stride, u: hair.u, channel: side * 3 });
    const eye = initial!.eyes[side], lash = hairs![side];
    lash.lashes.forEach((first, i) => hairBrushFibers.push({ first, last: first + 24 * stride, u: eye.lashes[i].nx, channel: side * 3 + 1 }));
    lash.lowerLashes.forEach((first, i) => hairBrushFibers.push({ first, last: first + 20 * stride, u: eye.lowerLashes![i].nx, channel: side * 3 + 2 }));
  }
  const down: { i: number; first: number; len: number; fan: number; lining: boolean }[] = [];
  const rand = (n: number) => {
    const x = 1323.724 * Math.sin(63.108 * n);
    return x - Math.floor(x);
  };
  for (let k = 0; k < pockets.count; k++) {
    if (pockets.hidden[k]) continue;
    const i = k * stride,
      y = neutral[i + 1],
      x = Math.abs(neutral[i]);
    const ear = k >= pockets.ears[0].start;
    if (ear) {
      // Sparse, pale down on the external pinna and its entrance.
      const canal = neutral[i + 12];
      if (canal > 0.28 || rand(k) < (canal > 0.13 ? 0.973 : 0.982)) continue;
      down.push({ i, first: grid(3, 3), len: 0.015 + 0.017 * rand(k + 84), fan: 0.26 * (rand(k + 391) - 0.5), lining: false });
      continue;
    }
    if (neutral[i + 6] < 0.28 || y < -2.93 || y > 5.28) continue;
    const lining = neutral[i + 7] < -0.39 && neutral[i + 7] > -0.45 && neutral[i + 12] > 0.38 && y > 1.56 && y < 2.29 && x < 0.86;
    const fringe = !lining ? ramp(1.53, 2.42, x) * ramp(2.30, 3.21, y) * ramp(5.15, 4.34, y) : 0;
    const forehead = ramp(-0.94,-1.56,y)*ramp(-2.98,-2.58,y);
    const perioral = !lining && y>2.71 && y<3.37 && x>0.25 && x<1.43;
    if(!lining && y>2.29 && y<3.50 && x<1.42) continue;
    if (rand(k) < (perioral ? 0.951 : 0.919 - 0.075 * fringe - 0.042 * forehead - (lining ? 0.010 : 0))) continue;
    if (
      !lining &&
      (neutral[i + 12] > 0.023 ||
        neutral[i + 15] > 0.31 ||
        neutral[i + 13] > 0 ||
        (y < 0.56 && y > -1.34 && x < 2.72) ||
        (!perioral && x < 1.34 && y > 3.01 && y < 3.96))
    )
      continue;
    down.push({
      i,
      first: grid(3, 3),
      len: (lining ? 0.016 : perioral ? 0.008 : 0.013 + 0.008 * fringe) + (lining ? .013 : perioral ? .008 : .018) * rand(k + 84),
      fan: (rand(k + 391) - 0.5) * 0.7 - 0.19 * fringe * Math.sign(neutral[i]),
      lining,
    });
  }
  const toolStart = pockets.indices.length + tris.length;
  const shaft = initial ? grid(16, 24) : 0;
  const glassOffset = count * stride;
  const glassStart = pockets.indices.length + tris.length;
  const corneas = initial?.eyes.map(() => capped(capRows));
  const vertices = new Float32Array(count * stride);
  vertices.set(skin.vertices);
  const indices = new Uint32Array(pockets.indices.length + tris.length);
  indices.set(pockets.indices);
  indices.set(tris, pockets.indices.length);
  const mesh: RenderMesh = {
    vertices,
    indices,
    glassStart,
    detailStart,
    toolStart,
    probeActive: false,
    lowerDentalRanges:dental?.flatMap((d,j)=>initial!.mouth.arches[j].lower?[[d.first,d.first+((d.rows-Number(d.crown))*d.cols+Number(d.crown))*stride] as const]:[]),
    jawOpen:initial?.mouth.jaw??0,
    eyeOptics:orbits?.map((o,side)=>({side,sclera:[o.sclera,o.sclera+((globeRows-1)*segments+1)*stride] as const,
      iris:[o.iris,o.iris+12*segments*stride] as const,chamber:[o.chamber,o.chamber+(4*segments+1)*stride] as const,
      cornea:[corneas![side],corneas![side]+((capRows-1)*segments+1)*stride] as const})),
    browStart,
    hairBrushFibers,
    browContact: brows?.length ? bakeBrowContact(brows) : undefined,
    pickEnd: normalEnd,
    pickVertices: smoothEnd / stride,
    skinCount: pockets.count,
    earVertexStart: pockets.ears[0].start,
    skinIndices: pockets.indices.length,
  };
  const smoothIndices = indices.subarray(0, normalEnd);
  const fairUpperPad=perioralPad(indices.subarray(0,pockets.indices.length));
  const opticalIndices = indices.subarray(glassStart);
  const lidLuts = [0, 1].map(() => [new Float32Array(129), new Float32Array(129)]);
  const normalX = [1, 0, -1, 0],
    normalY = [0, 1, 0, -1];
  function put(i: number, x: number, y: number, z: number, light: number, material = -1, u = 0, v = 0) {
    vertices[i] = x;
    vertices[i + 1] = y;
    vertices[i + 2] = z;
    vertices[i + 6] = 1;
    if (material === -1.15) {
      // Each lash begins on its own quad, regardless of the preceding
      // eye cap or dental fan vertex count.
      const a = ((i - smoothEnd) / stride) & 3;
      vertices[i + 3] = normalX[a];
      vertices[i + 4] = normalY[a];
      vertices[i + 5] = 0;
    }
    vertices[i + 7] = material;
    vertices[i + 8] = 0;
    vertices[i + 9] = light;
    vertices[i + 10] = u;
    vertices[i + 11] = v;
  }
  function groomBrows(pose: FacialPose) {
    for (const [side, group] of (brows ?? []).entries()) {
      const sway = pose.eyes[side].browSway, motion = pose.hairMotion?.[side * 3];
      for (const [strand, hair] of group.entries()) {
        const bend = sway?.[Math.floor((strand * sway.length) / group.length)] ?? 0;
        poseBrow(vertices, hair.first, hair, bend + 4 * localHairBend(hair.u, motion, 0.22));
      }
    }
  }
  function eyeSurface(eye: EyePose, side: number, hairMotion: FacialPose['hairMotion']) {
    const direction = side ? -1 : 1;
    const { iris, chamber, sclera, membrane } = orbits![side];
    const { lashes, lowerLashes } = hairs![side];
    const wet = eye.tearFilm ?? 0.93;
    const [lutTop, lutBottom] = lidLuts[side];
    for (let j = 0; j <= 128; j++) {
      lutTop[j] = eye.upper(j / 64 - 1);
      lutBottom[j] = eye.lower(j / 64 - 1);
    }
    // Both the globe and the conjunctiva receive one continuous lid-
    // shadow and scleral pigment field, including sub-sample interpolation.
    const lidShade=(t:number,y:number)=>{
      const k=Math.max(0,Math.min(127.999,64+64*t)),j=Math.floor(k),f=k-j;
      const top=lutTop[j]+f*(lutTop[j+1]-lutTop[j]);
      const bottom=lutBottom[j]+f*(lutBottom[j+1]-lutBottom[j]);
      return (.50+.50*ramp(-.016,.21,y/.862-top))*(.66+.34*ramp(-.012,.13,bottom-y/.862));
    };
    const whiteTone=(t:number,y:number)=>(.698-.116*ramp(.44,.99,Math.abs(t)))*(.14+.86*lidShade(t,y));
    const yaw = direction * gazeYaw(eye),
      pitch = gazePitch(eye);
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const limbus = Math.asin(irisRadius / radius);
    // One rigid frame carries the sclera, a recessed iris annulus,
    // the dark pupillary recess, and the wet refracting surface.
    for (let col = 0; col < segments; col++) {
      const angle = (tau * col) / segments,
        cu = Math.cos(angle),
        sv = Math.sin(angle);
      const ring = (start: number, row: number, r: number, d: number, material: number, value: number) => {
        const pole = r < 1e-8;
        if (pole && col) return;
        const offset = pole
          ? (material === -2 ? capRows - 1 : material === -1 ? 4 : globeRows - 1) * segments
          : (material === -2 || material === -1 ? row - 1 : row) * segments + col;
        const zz = cp * d - sp * sv * r;
        const x = direction * centerX + cy * cu * r + sy * zz;
        const y = eye.cy * 0.862 + cp * sv * r + sp * d;
        const z = centerZ + cy * zz - sy * cu * r;
        const t = (Math.abs(x) / 0.803 - eye.cx) / eye.half;
        const shadow=lidShade(t,y);
        if (material === -2) {
          const i = start + offset * stride;
          vertices[i + 12] = yaw;
          vertices[i + 13] = pitch;
          vertices[i + 14] = eye.pupil;
          vertices[i + 15] = shadow;
        }
        const q = material === -5 ? 0.34 + 0.66 * (row / 11) : r / irisRadius;
        if (material === -1.31) value=whiteTone(t,y)*value;
        const base = start + offset * stride;
        put(
          base,
          x,
          y,
          z,
          value * (material===-1.31 ? 1 : shadow),
          material,
          (side + 0.5 + 0.499 * q * cu) * 0.5,
          0.5 + 0.499 * q * sv,
        );
        if (material === -2 || material === -1.31) vertices[base + 8] = wet;
      };
      for (let j = 0; j < globeRows; j++) {
        const a = limbus + ((Math.PI - limbus) * j) / (globeRows - 1);
        const tone = 1.0-(.064+.015*Math.sin(4*angle+1.2*side))*bell(j/1.34);
        ring(sclera, j, radius * Math.sin(a), radius * Math.cos(a), -1.31, tone);
      }
      for (let j = 0; j < capRows; j++) {
        const q = j / (capRows - 1),
          r = q * irisRadius;
        ring(corneas![side], j, r, Math.sqrt(radius * radius - r * r) + cornealRise * (1 - q * q) ** 2, -2, 1);
      }
      for (let j = 0; j < 12; j++) {
        const f = j / 11,
          q = eye.pupil + (1 - eye.pupil) * f;
        const ridge =
          0.005 * bell((f - 0.249 - 0.035 * Math.sin(7 * angle + side)) / 0.099) +
          0.0014 * Math.sin(23 * angle + 1.2 * Math.sin(9 * angle + side) + f * 5) * Math.sin(Math.PI * f);
        ring(
          iris,
          j,
          q * irisRadius,
          Math.sqrt(radius ** 2 - irisRadius ** 2) + 0.008 * (1 - f) + ridge,
          -5,
          1 - 0.32 * bell(f / 0.067),
        );
      }
      for (let j = 0; j < 5; j++) {
        const f = j / 4;
        ring(
          chamber,
          j,
          irisRadius * eye.pupil * f ** 0.43,
          Math.sqrt(radius ** 2 - irisRadius ** 2) + 0.008 - 0.26 * (1 - f),
          -1,
          0.026 + 0.014 * f,
        );
      }
    }
    // Conjunctiva, plica and caruncle follow the spherical tangent at
    // either end of the eye. Leave the optical axis clear.
    for (let col = 0; col < 89; col++) {
      const t = direction * (col / 44 - 1) * 0.999;
      const [x, top] = margin(eye, t, false),
        [, bottom] = margin(eye, t, true);
      const gap = Math.max(0.0001, bottom - top);
      for (let j = 0; j < 15; j++) {
        // Extend behind the tarsal edges so an oblique ray cannot see
        // between the tear line and the conjunctival return.
        const f = (j - 2) / 10,
          y = top + gap * f;
        const { caruncle, plica, lift } = canthusRelief(t, f, gap, side);
        const dx = x - centerX, dy = y - eye.cy * 0.862;
        // Keep the return behind the *rotating* iris, even at full excursion.
        const apexX = radius * Math.sin(gazeYaw(eye)) * cp;
        const r = Math.hypot(dx - apexX, dy - radius * sp);
        // The conjunctival return must sit behind the globe until its
        // tangent reaches the canthus. The previous shallow offset let
        // its flat color cover a band of the spherical sclera.
        const z = ocularFront(t, dx, dy, eye) - (0.047 + 0.019 * ramp(0.96, 0.58, Math.abs(t)) + 0.014 * ramp(0.83, 1, Math.abs(t))) -
          0.52 * ramp(0.49, 0.291, r) + lift;
        const tone=(whiteTone(t,y)+.023*caruncle-.013*plica-.045*ramp(.77,.99,Math.abs(t)))*ramp(0,.038,gap);
        const i = membrane + (j * 89 + col) * stride;
        put(i, direction * x, y, z, tone, -1, t, f);
        vertices[i + 8] = wet * (0.42 + 0.44 * Math.max(caruncle, plica) + 0.14 * bell((f - 0.92) / 0.13));
      }
    }
    const pseudo = (i: number, salt: number) => {
      const r = Math.sin((i + 1) * 92.169 + side * 67.713 + salt * 17.143) * 27391.193;
      return r - Math.floor(r);
    };
    // Follow the actual two triangles of the pretarsal strip. The same
    // interpolation holds during contact, blink compression and side gaze.
    const { rays, step } = pockets.eyes[side];
    function root(t: number, lower: boolean, inset: number) {
      const fraction = Math.acos(direction * t) * rays.length / tau;
      const k = lower ? fraction : rays.length - fraction;
      const a = rays[Math.floor(k)].first + 16 * step;
      const b = rays[(Math.floor(k) + 1) % rays.length].first + 16 * step;
      const u = k - Math.floor(k);
      const at = (d: number) => {
        const i = a + d, j = b + d;
        return u > inset
          ? vertices[i] * (1 - u) + vertices[j] * (u - inset) + vertices[j - step] * inset
          : vertices[i] * (1 - inset) + vertices[i - step] * (inset - u) + vertices[j - step] * u;
      };
      return [at(0), at(1), at(2) - 0.0035];
    }
    for (const [i, first] of lowerLashes.entries()) {
      const hair = eye.lowerLashes![i];
      const t = Math.max(-0.72, Math.min(0.96, hair.nx + 0.036 * (pseudo(i, 4) - 0.5)));
      const sway = eye.lowerSway?.[i] ?? 0;
      const brush = localHairBend(hair.nx, hairMotion?.[side * 3 + 2], 0.19);
      const [x, y, z] = root(t, true, 0.054 + 0.38 * pseudo(i, 0));
      const len = hair.lenScale * (0.43 + 0.52 * pseudo(i, 1)) * ramp(-0.69, -0.20, t);
      const fan = direction * (0.45 * t + 0.2 + hair.spread + 0.62 * hair.clumpBias + sway);
      for (let j = 0; j < 6; j++) {
        const f = j / 5;
        const width = (1.03 - f ** 1.5) * (0.0021 + 0.0018 * pseudo(i, 1)) * (0.47 + 0.53 * ramp(0, 0.24, f));
        for (let c = 0; c < 4; c++) {
          put(first + (j * 4 + c) * stride,
            x + len * f * (fan + direction * (f - 0.6) * (0.52 * t + 0.45 * (pseudo(i, 2) - 0.5))) + width * normalX[c],
            y + len * f * (0.83 - 0.42 * f * hair.curl + sway) + width * normalY[c] + brush * f * f,
            z + len * f * (1.15 - 0.36 * f * hair.curl),
            0.152 + 0.135 * pseudo(i, 3) + 0.103 * f, -1.15, f);
        }
      }
    }
    for (const [i, hair] of eye.lashes.entries()) {
      const t = Math.max(-0.91, Math.min(0.979, hair.nx + 0.021 * (pseudo(i, 6) - 0.5)));
      const [x, y, z] = root(t, false, 0.061 + 0.19 * (i % 3) + 0.17 * hair.seed2);
      const bundle = 0.83 + 0.17 * pseudo(Math.floor(i / 4), 8);
      const len = hair.lenScale * bundle * (.89 + .45 * pseudo(i, 8)) * ramp(1.02, 0.72, Math.abs(t)) * (.85+.17*ramp(-.48,.92,t));
      const fan = direction * (0.72 * t + 0.165 + hair.baseSpread * 0.92 + eye.sway[i]);
      const curl = hair.curl * (0.73 + 0.21 * pseudo(i, 9));
      const brush = localHairBend(hair.nx, hairMotion?.[side * 3 + 1], 0.17);
      for (let j = 0; j <= 6; j++) {
        const f = j / 6, width = (1.025 - f ** 1.65) * (0.0038 + 0.0023 * hair.seed2) * (0.46 + 0.54 * ramp(0, 0.21, f));
        const turn = (hair.clumpBias ?? 0) * (0.07 + 0.81 * f) + (0.18 * pseudo(i, 4) - 0.049) * f * f;
        for (let c = 0; c < 4; c++) {
          put(lashes[i] + (j * 4 + c) * stride,
            x + len * f * (fan + direction * turn) + width * normalX[c],
            y + len * f * (-0.035 - (0.51 - 0.20 * ramp(0.40, 0.99, t)) * f * curl + eye.sway[i] + 0.51 * (eye.closure ?? 0)) + width * normalY[c] + brush * f * f,
            z + len * f * (1.18 - 0.32 * f * curl),
            0.063 + 0.085 * pseudo(i, 7) + 0.07 * f, -1.15, f);
        }
      }
    }
  }

  function mouthSurface(mouth: FacialPose['mouth']) {
    mesh.jawOpen=mouth.jaw;
    const jawMotion=jawKinematics(mouth.jaw);
    for (const [index, arch] of mouth.arches.entries()) {
      const { first, rows, cols, step, crown } = dental![index];
      const pitch=arch.lower?-.053:.039;
      const cs = Math.cos(pitch),
        sn = Math.sin(pitch);
      const origin=arch.lower?3.732:3.574;
      for (let j = 0; j < rows; j++)
        for (let k = 0; k < (crown && j === rows - 1 ? 1 : cols); k++) {
          const p = arch.vertices[(j * arch.stride + k) * step];
          // Bring the scalloped gum forward between the lower incisors.
          const anterior = arch.lower ? ramp(0.72, 0.21, Math.abs(p.x)) : 0;
          const v = origin + p.y * cs * (1 - 0.11 * anterior) + p.z * sn - (crown ? 0 : 0.026 * anterior);
          const z =
            3.41 -
            0.824 * (p.z * cs - p.y * sn) -
            (arch.lower ? .14 : 0) +
            (crown ? 0 : 0.031 * anterior - (arch.lower ? 0.245 : 0.108) * ramp(0, 0.86, j / (rows - 1)));
          const [dy,dz]=arch.lower?jawPoint(v*.939,z,jawMotion):[v*.939,z];
          const posedV=dy/.939;
          const col = Math.max(0, Math.min(mouth.top.length - 1, Math.floor(((p.x + 2) * mouth.top.length) / 4)));
          const shade =
            (0.64 + 0.32 * ramp(-0.11, 0.11, posedV - mouth.top[col])) *
            (0.78 + 0.22 * ramp(0, 0.12, mouth.bottom[col] - posedV));
          // The corners of the mouth shield the posterior teeth even in a
          // raised-lip pose. Open jaws admit more light around the arch.
          const recess = ramp(0.38, 1.16, Math.abs(p.x));
          // A tiny resting slit admits much less light than a wide-open mouth.
          // Keep the incisors behind the wet lips rather than bright white
          // stickers; normal dental inspection restores the full lighting.
          const gap=Math.max(0,mouth.bottom[col]-mouth.top[col]);
          const cavityLight=.73+.27*Math.max(ramp(.10,.60,gap),ramp(.12,.68,mouth.open));
          const gain = (crown ? (arch.lower ? 1.24 : 1.13) : arch.lower?1.02:0.86) *
            (1 - recess * (0.52 - 0.26 * mouth.open)) *
            (1-(arch.lower?.32:.22)*ramp(.54,1.80,p.z))*cavityLight;
          put(
            first + (j * cols + k) * stride,
            p.x * 0.824,
            dy,
            dz,
            (gain * p.light * shade) / 255,
            crown ? -2.25 : -2.42,
            j / (rows - 1),
            k / cols,
          );
        }
    }
    const { open, turn, curl, reach } = mouth;
    for (let j = 0; j < 32; j++) {
      const t = Math.sin((Math.PI * 0.5 * j) / 31);
      const taper = Math.sqrt(Math.max(0.00001, 1 - t ** 7));
      for (let k = 0; k < 48; k++) {
        const a = (tau * k) / 48;
        const u = Math.cos(a) * taper;
        const x = (0.91+.10*open*(1-t)) * u * (1 - 0.32 * reach) + 0.34 * turn * t * t;
        const y =
          3.58 +
          0.457 * open - .082*open*(1-t)**2 +
          0.385 * t -
          0.23 * reach * t * t -
          0.73 * curl * t * t +
          (.324-.045*open-.08*reach)*taper*Math.sin(a) +
          (0.035 + 0.019 * bell((t - 0.48) / 0.28)) * bell(u / 0.145) * ramp(0, 0.77, -Math.sin(a));
        const z =
          1.49 +
          (1.3-.095*open+1.37*reach+.44*curl)*t -
          0.13 * u * u +
          0.014 * bell((u + 0.38) / 0.23) * t;
        const light = (0.16 + 0.22 * t - 0.061 * bell(u / 0.19)) * (0.34 + 0.54 * open + 0.49 * reach);
        put(tongue + (j * 48 + k) * stride, x, y, z, light, -3, u, t);
      }
    }
  }
  function stylus(probe: FacialPose['probe']) {
    if (!probe) return;
    const { rig, travel } = probe;
    for (let j = 0; j < 24; j++) {
      const along = (0.72 * j) / 23;
      const z = travel - along;
      const width = nasalProbeRadius(along) * Math.sqrt(Math.min(1, (j + 0.01) * 0.59, (23.01 - j) * 0.59));
      for (let c = 0; c < 16; c++) {
        const theta = (tau * c) / 16;
        const point = vestibularPoint(
          rig.side,
          rig.x + rig.slopeX * z + width * Math.cos(theta),
          rig.y + rig.slopeY * z + width * Math.sin(theta) * rig.side,
          z,
        );
        put(shaft + (j * 16 + c) * stride, ...point, 0.64 + 0.145 * ramp(0.15, 0.29, along), -4);
      }
    }
  }
  function smoothPerioralNormals(pose:FacialPose){
    // The narrow upper-lip surround uses a dense annulus meeting a coarse
    // cheek cage. Smooth its shading tangents across the skin transition,
    // without smoothing the vermilion, lip edge, or oral cavity itself.
    const amount=ramp(.25,.87,pose.mouth.open);
    if(amount<.001)return;
    const {rays,step}=pockets.lips;
    const n=rays.length,copy=new Float32Array(n*12*3);
    for(let pass=0;pass<3;pass++){
      for(let j=0;j<n;j++)for(let row=0;row<12;row++){
        const r=rays[j],i=r.first+row*step,k=(j*12+row)*3;
        const a=row?r.first+(row-1)*step:r.i,b=r.first+(row+1)*step;
        const l=rays[(j+n-1)%n].first+row*step,h=rays[(j+1)%n].first+row*step;
        const w=amount*ramp(.035,.50,-r.y)*(1-ramp(7,11,row));
        for(let c=0;c<3;c++)copy[k+c]=vertices[i+3+c]*(1-.55*w)+w*(.17*vertices[a+3+c]+.17*vertices[b+3+c]+.105*vertices[l+3+c]+.105*vertices[h+3+c]);
      }
      for(let j=0;j<n;j++)for(let row=0;row<12;row++){
        const i=rays[j].first+row*step,k=(j*12+row)*3;
        const x=copy[k],y=copy[k+1],z=copy[k+2],len=Math.hypot(x,y,z)||1;
        vertices[i+3]=x/len;vertices[i+4]=y/len;vertices[i+5]=z/len;
      }
    }
  }
  function smoothEyeReturns(pose:FacialPose){
    // The conjunctival epithelium continues the globe's curved wet
    // optical surface; at the join, use its tangent, then gradually
    // recover the actual caruncle/plica normals near the canthus.
    for(const [side,eye] of pose.eyes.entries()){
      const sign=side?-1:1,membrane=orbits![side].membrane;
      for(let j=0;j<15*89;j++){
        const i=membrane+j*stride;
        const dx=vertices[i]-sign*centerX,dy=vertices[i+1]-eye.cy*.862;
        const r=Math.hypot(dx,dy),t=Math.abs(vertices[i+10]);
        const z=Math.sqrt(Math.max(.0001,radius*radius-r*r));
        const n=Math.hypot(dx,dy,z),w=(1-ramp(.48,.69,r))*ramp(.99,.72,t)*.90;
        const x=vertices[i+3]*(1-w)+dx/n*w,y=vertices[i+4]*(1-w)+dy/n*w;
        const d=vertices[i+5]*(1-w)+z/n*w,len=Math.hypot(x,y,d)||1;
        vertices[i+3]=x/len;vertices[i+4]=y/len;vertices[i+5]=d/len;
      }
    }
  }
  function fuzz() {
    for (const { first, i, len, fan, lining } of down) {
      const x = vertices[i],
        y = vertices[i + 1],
        z = vertices[i + 2];
      const nx = vertices[i + 3],
        ny = vertices[i + 4],
        nz = vertices[i + 5];
      const tangent = nx * fan + ny;
      for (let j = 0; j < 3; j++) {
        const t = j / 2,
          along = len * t,
          raise = along * (0.88 - 0.33 * t) - 0.0008;
        const h = raise - tangent * along;
        for (let k = 0; k < 3; k++) {
          const theta = (tau * k) / 3,
            rad = (1.03 - t) * (lining ? 0.0015 : 0.00082);
          const w = rad * Math.cos(theta),
            d = rad * Math.sin(theta);
          const index = first + (j * 3 + k) * stride;
          put(
            index,
            lining ? x+nx*along*.65+fan*along*.23+w : x + fan * along + nx * h + w,
            lining ? y+ny*along*.55-along*.08-fan*w : y + along + ny * h - fan * w,
            lining ? z-Math.abs(along*.38)+nz*along*.29+d : z + nz * h + d,
            lining ? 0.15 : 0.83,
            -1.6,
            t,
          );
          vertices[index + 3] = nx;
          vertices[index + 4] = ny;
          vertices[index + 5] = nz;
        }
      }
    }
  }
  function update(pose: FacialPose) {
    pockets.update(vertices, pose);
    fairUpperPad(vertices,(1-ramp(.08,.45,pose.mouth.open))*(1-ramp(.012,.18,pose.cheek?.depth??0)));
    mesh.probeActive = !!pose.probe;
    if (pose.probe) {
      stylus(pose.probe);
      updateNormals(vertices, indices.subarray(toolStart, glassStart), shaft, glassOffset);
    }
    pose.eyes.forEach((eye, side) => eyeSurface(eye, side, pose.hairMotion));
    mouthSurface(pose.mouth);
    // The groom consumes these normals; update the skin first so strands
    // can follow this frame rather than the prior expression.
    updateNormals(vertices, smoothIndices, 0, smoothEnd);
    groomBrows(pose);
  }
  return { mesh, update, pockets, fuzz, smoothEyeReturns, smoothPerioralNormals, smoothEnd, glassOffset, smoothIndices, opticalIndices };
}
