import type { EyePose, FacialPose } from '../../types';
import { headStrides as S, sides, type headSurface } from './geometry.ts';
import { ramp } from '../skin/anatomy.ts';
import { lidRelief } from './eyeDetail.ts';
import {jawKinematics} from './jawMotion.ts';
import { earCanalEnd, earRows, earVertex } from './ears.ts';
import { nostrilAxis, nostrilCenterX, nostrilWidth, vestibularPoint, vestibularSection } from '../nasalProbe.ts';

const bell = (x: number) => Math.exp(-x * x);
const mix = (x: number, y: number, t: number) => x + (y - x) * t;
const node = (r: number, c: number) => 1 + (r - 1) * sides + ((c + sides) % sides);
type Skin = ReturnType<typeof headSurface>;
type Point = readonly [number, number, number];

export const radius = 0.673,
  centerZ = 2.513,
  irisRadius = 0.335,
  centerX = 2.01 * 0.803;

// The apex and the lid clearance use the same gaze frame as the iris.
export const cornealRise = 0.036;
export const gazeYaw = (eye: EyePose) => eye.gazeX * 0.318;
export const gazePitch = (eye: EyePose) => eye.gazeY * 0.218 - 0.062 * 1.48;

// Intersect the lid's z ray with the rotated cap. A fixed frontal
// bump misses its highest point during a blink with eccentric gaze.
export function globeFront(dx: number, dy: number, eye?: EyePose) {
  const radial = radius * radius - dx * dx - dy * dy;
  let z = Math.sqrt(Math.max(0, radial));
  if (radial < 0.1) return centerZ + z;
  const pitch = eye ? gazePitch(eye) : 0, yaw = eye ? gazeYaw(eye) : 0;
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  for (let step = 0; step < 3; step++) {
    const x = dx * cy - z * sy;
    const y = dy * cp - (dx * sy + z * cy) * sp;
    const q = 1 - (x * x + y * y) / (irisRadius * irisRadius);
    if (q <= 0) break;
    const base = Math.sqrt(radius * radius - x * x - y * y);
    const rise = cornealRise * q * q;
    z = Math.sqrt(radial + rise * (2 * base + rise));
  }
  return centerZ + z;
}

export function ocularFront(t: number, dx: number, dy: number, eye?: EyePose) {
  const globe = globeFront(dx, dy, eye);
  // The conjunctiva takes over before the spherical tangent goes vertical.
  const corner = 2.957 - 0.295 * t - 0.139 * t * t - 0.32 * dy * dy;
  return 0.5 * (corner + globe + Math.hypot(corner - globe, 0.091));
}

export function margin(eye: EyePose, t: number, lower: boolean): Point {
  const x = (eye.cx + eye.half * t) * 0.803;
  const top = eye.upper(t),
    bottom = Math.max(top, eye.lower(t));
  // Ease the two lids into the commissure over the last millimetre.
  const corner = ramp(0.83, 1, Math.abs(t));
  const arc = Math.sqrt(Math.max(0, 1 - t * t));
  const span = mix((bottom - top) * 0.91, (t < 0 ? 0.31 : 0.24) * arc * (1 - (eye.closure ?? 0)), corner);
  const y = 0.862 * (0.5 * (top + bottom) + (lower ? 0.5 : -0.5) * (bottom > top ? span : 0));
  const z = ocularFront(t, x - centerX, y - eye.cy * 0.862, eye);
  return [x, y, z];
}

// Remove rectangular groups of quads from the control cage. Each border
// vertex is shared with the first annulus. The central fan closes the back
// of the pocket. Interior cage samples remain available as morph controls.
export function openings(skin: Skin) {
  const hidden = new Uint8Array(skin.vertices.length / S);
  const tris: number[] = [];
  let count = hidden.length;
  function pocket(left: number, right: number, top: number, bottom: number, rows: number) {
    const border: number[] = [];
    const mid = (top + bottom) / 2;
    for (let r = mid; r < bottom; r++) border.push(node(r, right));
    for (let c = right; c > left; c--) border.push(node(bottom, c));
    for (let r = bottom; r > top; r--) border.push(node(r, left));
    for (let c = left; c < right; c++) border.push(node(top, c));
    for (let r = top; r < mid; r++) border.push(node(r, right));
    for (let r = top + 1; r < bottom; r++) for (let c = left + 1; c < right; c++) hidden[node(r, c)] = 1;
    // Remove both triangles of corner quads, including the one whose
    // three vertices happen to lie on the border.
    for (let r = top; r < bottom; r++) for (let c = left; c < right; c++) removed.add(node(r, c));
    const n = border.length,
      start = count;
    const at = (row: number, j: number) => (row < 0 ? border[j] : start + row * n + j);
    count += n * rows;
    const end = count++;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      for (let row = 0; row < rows; row++) {
        const a = at(row - 1, j),
          b = at(row - 1, k),
          c = at(row, j),
          d = at(row, k);
        tris.push(a, b, c, b, d, c);
      }
      tris.push(at(rows - 1, j), at(rows - 1, k), end);
    }
    const rays = border.map((index, j) => {
      const angle = (2 * Math.PI * j) / n;
      return { i: index * S, first: at(0, j) * S, x: Math.cos(angle), y: Math.sin(angle) };
    });
    return { rays, step: n * S, end: end * S, rows, start };
  }
  const removed = new Set<number>();
  const eyes = [pocket(10, 49, 64, 90, 30), pocket(-49, -10, 64, 90, 30)];
  const nares = [pocket(2, 21, 101, 117, 32), pocket(-21, -2, 101, 117, 32)];
  const lips = pocket(-41, 41, 120, 154, 40);
  // The original skull grid is retained. Each ear replaces only its
  // temporomastoid patch and reuses every vertex around the boundary.
  const ears = [pocket(70, 92, 58, 118, earRows), pocket(-92, -70, 58, 118, earRows)];
  const shell = [];
  // Geometry emits each meridian as a top fan, pairs of triangles, bottom fan.
  const band = skin.indices.length / sides;
  for (let c = 0; c < sides; c++) {
    const start = c * band;
    for (let j = 0; j < band; j += 3) {
      const r = Math.floor((j - 3) / 6) + 1;
      if (j > 0 && j < band - 3 && removed.has(node(r, c))) continue;
      shell.push(skin.indices[start + j], skin.indices[start + j + 1], skin.indices[start + j + 2]);
    }
  }
  // Collect only the unchanged outer-cage faces at each oral boundary
  // vertex. Their deformed tangents are the correct starting planes for
  // the expanding lip surround, not the undeformed depth lookup.
  const lipBoundaryIndex=new Map(lips.rays.map((r,j)=>[r.i/S,j]));
  const lipBoundaryFaces:number[][]=lips.rays.map(()=>[]);
  const lipBoundaryNormals=new Float32Array(lips.rays.length*3);
  for(let k=0;k<shell.length;k+=3){
    const touched=new Set<number>();
    for(let c=0;c<3;c++){const j=lipBoundaryIndex.get(shell[k+c]);if(j!==undefined)touched.add(j);}
    for(const j of touched)lipBoundaryFaces[j].push(shell[k]*S,shell[k+1]*S,shell[k+2]*S);
  }
  const indices = new Uint32Array(shell.length + tris.length);
  indices.set(shell);
  indices.set(tris, shell.length);
  let v: Float32Array;
  // Last four channels are occlusion, vermilion, moisture, and thin tissue.
  function put(i: number, x: number, y: number, z: number, ao = 0, lip = 0, wet = 0, thin = 0) {
    v[i] = x;
    v[i + 1] = y;
    v[i + 2] = z;
    v[i + 6] = 1;
    v[i + 7] = 0;
    v[i + 8] = 0.32 + 0.32 * lip;
    v[i + 9] = 0;
    v[i + 10] = x / (y < 0.9 ? 0.803 : y < 2.6 ? 0.852 : 0.824);
    v[i + 11] = y / (y < 0.9 ? 0.862 : y < 2.6 ? 0.973 : 0.939);
    v[i + 12] = ao;
    v[i + 13] = lip;
    v[i + 14] = wet;
    v[i + 15] = thin;
  }

  // Interpolate depth on the undeformed cage, including the two rails
  // just outside each opening. Offset by the posed boundary displacement.
  const rest = skin.vertices;
  function interpolateCage(x: number, y: number) {
    let lo = 58,
      hi = 180;
    while (hi - lo > 1) {
      const r = (lo + hi) >> 1;
      if (rest[node(r, 0) * S + 1] < y) lo = r;
      else hi = r;
    }
    const row = (r: number) => {
      let l = 0,
        h = 55;
      const sign = x < 0 ? -1 : 1;
      while (h - l > 1) {
        const c = (l + h) >> 1;
        if (rest[node(r, c * sign) * S] * sign < Math.abs(x)) l = c;
        else h = c;
      }
      const a = node(r, l * sign) * S,
        b = node(r, h * sign) * S;
      return mix(rest[a + 2], rest[b + 2], (x - rest[a]) / (rest[b] - rest[a]));
    };
    const a = rest[node(lo, 0) * S + 1],
      b = rest[node(hi, 0) * S + 1];
    return mix(row(lo), row(hi), (y - a) / (b - a));
  }

  // Tabulate the spline cage once, at sub-millimetre intervals. Only
  // outer transition rings use this table, never the internal walls.
  const table = new Float32Array(241 * 241);
  for (let j = 0; j <= 240; j++)
    for (let k = 0; k <= 240; k++) table[j * 241 + k] = interpolateCage((k - 120) / 40, (j - 44) / 40);
  function depth(x: number, y: number) {
    const a = Math.max(0, Math.min(239.99, x * 40 + 120));
    const b = Math.max(0, Math.min(239.99, y * 40 + 44));
    const l = Math.floor(a),
      m = Math.floor(b),
      i = m * 241 + l;
    return mix(mix(table[i], table[i + 1], a - l), mix(table[i + 241], table[i + 242], a - l), b - m);
  }

  function eyelids(eye: EyePose, side: number) {
    const { rays, step, end } = eyes[side],
      sign = side ? -1 : 1;
    for (const { x: cos, y: sin, i, first } of rays) {
      const t = sign * cos,
        lower = sin > 0,
        arc = Math.abs(sin);
      const [ax, ey, ez] = margin(eye, t, lower);
      const ex = ax * sign;
      const gap = Math.max(0, eye.lower(t) - eye.upper(t));
      const width = ramp(0, 0.095, gap);
      const closure = eye.closure ?? 0;
      const cornerBlend = ramp(0.53, 1, Math.abs(t));
      const contactDepth = mix(0.036, 0.020, cornerBlend);
      const marginDepth = mix(contactDepth, lower ? 0.031 : 0.039, width * (1 - 0.75 * cornerBlend));
      const crease = (lower ? 0.15 : 0.183) + 0.04 * arc + 0.018 * t - eye.brow * 0.25;
      const touch = eye.contact;
      const slope = (ez + marginDepth - depth(ex, ey));
      const edgeMismatch = rest[i + 2] - depth(rest[i], rest[i + 1]);
      for (let j = 0; j <= 16; j++) {
        const f = (j + 1) / 17;
        let x = mix(v[i], ex, f), y = mix(v[i + 1], ey, f);
        const d = Math.hypot(x - ex, y - ey);
        const wrap = ramp(0, 0.88, f) * ramp(lower ? 0.63 : 0.54, 0.14, d);
        const tension = ramp(0, 0.13, d) * wrap;
        y += tension * (lower ? -0.021 * closure : eye.brow * 0.44 + 0.026 * closure) * arc;
        let compression = 0;
        if (touch) {
          const load = tension * bell((x - touch.x) / 0.29) * bell((y - touch.y) / 0.22);
          x += touch.sx * load;
          y += touch.sy * load;
          compression = touch.depth * load;
        }
        const bg = depth(x, y) + edgeMismatch * (1 - ramp(0, 0.39, f)) +
          (v[i + 2] - rest[i + 2]) * (1 - ramp(0, 1, f));
        const front = ocularFront(t, Math.abs(x) - centerX, y - 0.862 * eye.cy, eye);
        // Carry the orbital fat forward under the lower lid. Interpolating
        // straight back to the hollow socket here made a steep undercut.
        const seat = ez + marginDepth;
        const support = seat + (bg - seat) * ramp(0, lower ? 0.62 : 0.46, d);
        const fold = lidRelief(t, d, lower, side, width, closure, eye.brow);
        const plate = lower
          ? 0.007 * bell((d - 0.065) / 0.063)
          : 0.011 * bell((d - 0.058) / 0.065) + 0.016 * bell((d - crease - 0.09) / 0.091);
        const cushion = lower ? (0.014 + 0.009 * bell((t + 0.32) / 0.59)) *
          bell((d - 0.30 - 0.044 * t) / 0.25) : 0;
        const lid = lower ? support - 0.012 * bell((d - 0.15) / 0.098)
          : mix(front + marginDepth, support, 0.67 * ramp(0, 0.14, d));
        // At the lateral canthus follow the temple slope instead of
        // extruding a horizontal shelf along the outside of the socket.
        const lateral = ramp(0.46, 0.98, t) * ramp(0, 0.13, d);
        const medial = 0.45 * ramp(-0.53, -0.98, t) * ramp(0, 0.16, d);
        const base = mix(lid, bg + slope * ramp(0.47, 0, d), lateral + medial);
        const cover = mix(bg, base + arc * plate - fold, wrap) + arc * cushion * ramp(0, 0.64, f) - compression;
        // Collision clearance belongs to the whole orbit, independent of
        // distance from the moving lash line. In a blink that line travels
        // past the corneal apex while the upper lid still has to cover it.
        const dx = Math.abs(x) - centerX, dy = y - eye.cy * 0.862;
        const inside = radius * radius - dx * dx - dy * dy;
        const stop = globeFront(dx, dy, eye) + 0.023;
        const surface = mix(cover, 0.5 * (cover + stop + Math.hypot(cover - stop, 0.027)), ramp(0, 0.045, inside));
        // The upper and lower plates have different profiles, but their
        // contacting edges must converge in depth as well as in height.
        let z = j === 16 ? mix(ez + contactDepth, surface, width) : surface;
        // Match the first orbital strip to the forehead tangent under the
        // brow. Linear interpolation of the pocket otherwise leaves a
        // straight crease at the top row of the surrounding skin cage.
        const underBrow = lower ? 0 : ramp(-0.63, -0.93, v[i + 1] / 0.862);
        const nz = rest[i + 5];
        const edge = underBrow * ramp(0.30, 0.0, f) * ramp(0.34, 0.67, nz);
        if (edge > 0) {
          const plane = v[i + 2] -
            (rest[i + 3] * (x - v[i]) + rest[i + 4] * (y - v[i + 1])) / Math.max(0.34, nz);
          z = mix(z, plane, edge);
        }
        const rootShadow = bell(d / (lower ? 0.039 : 0.069));
        const cluster = 0.89 + 0.11 * Math.sin(47 * t + 1.8 * Math.sin(16 * t + side));
        const occlusion = fold * (lower ? 1.88 : 3.72) + arc ** 0.68 * ((lower ? 0.23 : 0.78) * cluster * rootShadow +
          (lower ? 0.024 : 0.089) * wrap);
        const index = first + j * step;
        put(index, x, y, z, occlusion, 0, 0.03 * wrap, wrap * (lower ? 0.58 : 0.79));
        if (edge > 0) {
          v[index + 8] = mix(v[index + 8], v[i + 8], edge);
          v[index + 12] = mix(v[index + 12], v[i + 12], edge);
          v[index + 15] = mix(v[index + 15], v[i + 15], edge);
        }
        v[index + 9] = -wrap;
      }
      // The waterline rounds back toward the globe. Only the narrow
      // meniscus is wet enough to reflect a light source.
      const edgeZ = v[first + 16 * step + 2];
      for (let j = 1; j <= 5; j++) {
        const f = j / 5;
        const curve = Math.sin(Math.PI * f);
        const duct = bell((t + (lower ? 0.786 : 0.818) + 0.012 * side) / 0.021) * curve * width;
        const y = ey - (lower ? 1 : -1) * width * ramp(0, 0.29, arc) * ((lower ? 0.020 : 0.016) * curve - 0.008 * duct);
        const z = mix(edgeZ, ez - 0.013, f) + 0.003 * curve;
        const index = first + (16 + j) * step;
        put(index, ex, y, z - 0.008 * duct,
          (lower ? 0.062 : 0.42) + 0.085 * f + 0.22 * duct + 0.028 * bell(Math.sin(49 * t + 2 * Math.sin(13 * t)) / 0.21) * width,
          0, width * (eye.tearFilm ?? 0.93) * (0.06 + (lower ? 0.39 : 0.29) * bell((f - 0.71) / 0.186)) * (1 - 0.65 * cornerBlend), 0.83);
        v[index + 9] = -1;
      }
      for (let j = 1; j <= 8; j++) {
        const f = j / 8,
          a = f * Math.PI;
        const x = mix(ex, sign * centerX, 0.92 * f ** 3) + 0.11 * cos * Math.sin(a);
        const y = ey * (1 - f) + sin * 0.75 * Math.sin(a);
        put(first + (21 + j) * step, x, y, ez - 0.018 - (ez - 1.69) * f, 0.46 + 0.47 * f, 0, 0.4, 1);
      }
    }
    put(end, sign * centerX, 0, 1.68, 0.95);
  }

  function vestibule(pose: FacialPose, side: number) {
    const { rays, step, end } = nares[side],
      sign = side ? -1 : 1;
    const probe = pose.probe?.rig.side === sign ? pose.probe : undefined;
    const touch = probe?.touch;
    const drive = probe ? 0 : Math.max(-1, Math.min(1, pose.wings?.[side] ?? 0));
    const back = 0.484 + sign * 0.012;
    const centerU = sign * nostrilCenterX(sign);
    const centerV = nostrilAxis(centerU).center;
    for (const { x: cos, y: sin, i, first } of rays) {
      const t = cos * sign;
      const load = (probe?.load ?? 0) * Math.max(0, (touch?.nx ?? 0) * t + (touch?.ny ?? 0) * sin) ** 4;
      const point = (d: number): Point => {
        const { cx, cy, rx, ry } = vestibularSection(sign, d);
        const bulge = load * bell((d - (touch?.depth ?? 0)) / 0.084);
        const wall =
          ramp(0, 0.08, d) *
          (0.009 * bell((d - 0.153 - 0.036 * t) / 0.049) * (1 + 0.69 * t) +
            0.013 * bell((d - 0.293 + 0.037 * sin) / 0.061) * (1 - 0.65 * t));
        // Keep the septal side firm and let lateral cartilage carry dilation.
        const scale = 1 + drive * (0.036 + 0.024 * t) * ramp(0.22, 0, d);
        return vestibularPoint(
          sign,
          cx + t * (rx * scale + 0.018 * bulge + wall),
          cy + sin * (ry * scale + 0.012 * bulge + wall),
          d,
        );
      };
      const [ex, ey, ez] = point(0);
      // Let the alar arch roll under the wing and thicken into the sill.
      const rim = 0.029 + 0.014 * Math.max(0, -sin) + 0.008 * t
        + 0.012 * drive * ramp(-0.65, 0.83, t) - 0.007 * load;
      // Preserve the interaction rig's original coordinates as the visible
      // rim turns underneath the tip. The lining follows the same UVs.
      const axisX = centerU + sign * t * nostrilWidth(sign);
      const axis = nostrilAxis(axisX);
      const pickU = axisX * 1.31;
      const pickV = axis.center + sin * axis.radius;
      const sideSlope = -0.49 + 0.31 * t;
      const sill = ramp(-0.31, 0.79, sin) * (1 - 0.44 * t);
      for (let j = 0; j < 12; j++) {
        const f = 1 - (1 - (j + 1) / 12) ** 1.23;
        const x = mix(v[i], ex, f),
          y = mix(v[i + 1], ey, f);
        const d = Math.hypot(x - ex, y - ey);
        const bg = depth(x, y) + (v[i + 2] - depth(v[i], v[i + 1])) * (1 - ramp(0, 1, f));
        const w = ramp(0.267, 0, d) * ramp(0, 0.55, f);
        const roll = (rim + 0.010 * sill) * Math.sqrt(1 - Math.exp(-d / 0.039));
        const z = mix(
          bg,
          ez + sideSlope * sign * (x - ex) - (0.94 - 0.12 * sill) * (y - ey) + roll * bell((d - 0.043) / 0.079),
          w,
        );
        const index = first + j * step;
        put(index, x, y, z, (0.106 + 0.028 * sill) * w ** 2 + load * 0.062 * w, 0, 0.105 * w, 0.35 * w);
        v[index + 10] += w * (pickU - ex / 0.852);
        v[index + 11] += w * (pickV - ey / 0.973);
      }
      for (let j = 0; j < 20; j++) {
        const d = back * ((j + 1) / 20) ** 1.42;
        const [x, y, z] = point(d);
        const occlusion = 0.123 + 0.765 * ramp(0, 0.455, d) ** 0.62
          - 0.037 * sill * bell(d / 0.083) + 0.046 * t * sin + 0.069 * load;
        const lining = first + (12 + j) * step;
        put(lining, x, y, z, Math.min(0.975, occlusion), 0, 0.49 + 0.19 * ramp(0.02, 0.146, d), 0.79);
        // Negative region within the skin band distinguishes mucosa
        // from external alar skin, even when the wall is compressed.
        const inward = ramp(0, 0.19, d);
        v[lining + 10] = mix(pickU, centerU * 1.31, inward);
        v[lining + 11] = mix(pickV, centerV, inward);
        v[lining + 7] = -0.42;
      }
    }
    const { cx, cy } = vestibularSection(sign, back);
    put(end, ...vestibularPoint(sign, cx, cy, back + 0.029), 0.948);
    v[end + 7] = -0.42;
    v[end + 10] = centerU * 1.31;
    v[end + 11] = centerV;
  }

  function mouth(pose: FacialPose) {
    const m = pose.mouth;
    const { rays, step, end } = lips;
    const jaw = m.jaw ?? 0;
    const jawPose=jawKinematics(jaw);
    const half = 1.618 - 0.254 * m.open;
    for (const [rayIndex,{ x: t, y: sin, i, first }] of rays.entries()) {
      const lower = sin > 0,
        arc = Math.abs(sin),
        u = t * half;
      const sample = (field: Float32Array | undefined, neutral: number) => {
        if (!field) return neutral;
        const k = ((u + 2) * field.length) / 4,
          l = Math.floor(k);
        return mix(field[l], field[l + 1], k - l);
      };
      const top = sample(m.top, 3.52),
        bottom = sample(m.bottom, 3.59);
      const action = ramp(0, 0.34, Math.max(m.open, Math.abs(sample(m.lift, 0)), Math.abs(sample(m.drop, 0))));
      // The lip margins stay in contact near a relaxed corner. A pull
      // parts the incisors first, then the canines as the jaw descends.
      // A relaxed slit is a low, elongated oval rather than a tall V.
      const taper = mix(ramp(0.99, 0.63, Math.abs(t)), 1, m.open);
      const span =
        Math.max(
          0.008 * arc,
          mix(
            (bottom - top) * (1.09 - 0.49 * action + 0.30 * m.open) * taper * mix(.82,1,ramp(.06,.24,Math.max(action,m.open))),
            1.35 * arc*(.68+.32*ramp(.10,.68,arc)),
            ramp(0.7, 1, m.open) * ramp(0.48, 0.9, Math.abs(t)),
          ),
        ) * ramp(0, 0.072, arc);
      const line =
        3.491 - 0.028 * bell((Math.abs(t) - 0.42) / 0.25) +
        0.019 * bell((Math.abs(t) - 0.76) / 0.23) + 0.012 * t * t - .031*t*t*(1-m.open) +
        0.013 * t + 0.003 * Math.sin(6 * t - 0.36);
      const movement = mix(0.57 * action, 1, m.open);
      const mid = mix(line, 0.5 * (top + bottom), 0.13 + 0.87 * movement);
      // The shared commissure follows the zygomatic pull and nearby
      // cheek contact. Both lip rails receive the same displacement.
      const sign = t < 0 ? -1 : 1;
      const gather = t * t * (1 - 0.57 * m.open);
      const lift = (pose.cheekLift?.[t < 0 ? 1 : 0] ?? 0) * gather;
      const cheek = pose.cheek;
      const follow = cheek?.depth > 0.0001
        ? 0.39 * gather * bell((cheek.x - u) / 0.82) * bell((cheek.y - 3.59) / 0.76) : 0;
      const ey = 0.939 * (mid + (lower ? 1 : -1) * span * 0.5 + 0.079 * m.open * arc)
        - 0.51 * lift + (cheek?.sy ?? 0) * follow+(lower?.139*jaw*arc:.195*jaw*arc);
      const ex = u * 0.824 + 0.29 * sign * lift + (cheek?.sx ?? 0) * follow;
      // The outer border rides the muscle, while the wet seam rolls
      // independently with breathing. Keep the bow peaks off the midline
      // and distribute the two lower pads across a broader central arc.
      const peak = bell((u - 0.392) / 0.315) + bell((u + 0.408) / 0.321);
      const upperBorder = (0.411 + 0.034 * peak - 0.017 * bell(u / 0.241)+.009*t+.005*Math.sin(5*t+.4)) * arc ** 1.15;
      const lowerBorder = (0.636 + 0.088 * t * t + 0.037 * peak + 0.014 * t) * arc ** 1.78;
      const restDepth = (lower ? lowerBorder : upperBorder) - 0.39 * span;
      const activeDepth = mix((lower ? lowerBorder : upperBorder) * 0.90,
        (lower ? 0.317 : 0.236 + 0.012 * peak) * arc ** 1.45, m.open);
      const thickness = 0.003 + mix(restDepth, activeDepth, action);
      const skinRoom = Math.abs(v[i + 1] - ey) * (0.85 - 0.115 * movement);
      const edgeY = ey + (lower ? 1 : -1) * Math.min(thickness, Math.max(0.018, skinRoom));
      const onSkin = depth(ex, lower ? 3.71 - 0.19 * t * t : 3.02 + 0.41 * t * t);
      const cornerZ = depth(ex, 3.32 + 0.034 * t) - 0.037 - 0.154 * jaw
        - follow * (cheek?.depth ?? 0) * (1 - 1.34 * (cheek?.pinch ?? 0));
      const base = mix(cornerZ, onSkin - 0.16 * jaw * Number(lower), ramp(1, 0.65, Math.abs(t)));
      const ez = mix(cornerZ, 3.710 - 0.388 * t * t - (lower ? .315*jaw : 0), ramp(1, 0.61, Math.abs(t)));
      let borderZ = mix(base, ez - 0.047 * arc, 0.26) - 0.046 * jaw * arc - (lower ? 0.089 : 0.060) * arc * (1 - m.open);
      const refY = mix(3.425 + 0.027 * t, lower ? 3.717 : 3.018, arc);
      const guide = depth(ex + 0.034 * t, refY);
      const borderX = ex + 0.034 * t;
      const borderSkinDepth = depth(borderX, edgeY);
      // The upper vermilion is a color boundary on one surface, not a
      // raised white ridge. Carry the skin slope through both sides.
      const upperBlend = lower ? 0 : arc ** 0.72 * (1 - 0.46 * action);
      const skinAtBorder = (x: number, y: number) => borderZ + depth(x, y) - borderSkinDepth;
      const outside=lipBoundaryFaces[rayIndex];let sx=0,sy=0,sz=0;
      for(let k=0;k<outside.length;k+=3){
        const a=outside[k],b=outside[k+1],c=outside[k+2];
        const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
        const X=v[c]-v[a],Y=v[c+1]-v[a+1],Z=v[c+2]-v[a+2];
        sx+=y*Z-z*Y;sy+=z*X-x*Z;sz+=x*Y-y*X;
      }
      const norm=Math.hypot(sx,sy,sz)||1;
      sx/=norm;sy/=norm;sz/=norm;
      if(sz<0){sx=-sx;sy=-sy;sz=-sz;}
      lipBoundaryNormals.set([sx,sy,sz],rayIndex*3);
      const dx=borderX-v[i],dy=edgeY-v[i+1];
      // A short philtrum compresses during jaw opening, but the skin does
      // not buckle forwards into a raised strip. Limit the upper vermilion
      // base to the relaxed maxillary plane; the fleshy lip rolls below it.
      if(!lower){
        const plane=v[i+2]-(sx*dx+sy*dy)/Math.max(.28,sz);
        const limit=plane+.065+.018*arc;
        borderZ=mix(borderZ,Math.min(borderZ,limit),ramp(.18,.88,m.open)*ramp(.17,.65,sz));
      }
      const startSlope=Math.max(-1.65,Math.min(1.65,-(sx*dx+sy*dy)/Math.max(.23,sz)));
      const lipRoll=(lower?.130:.105)+(lower?.027*peak:.027*bell(u/.263));
      const endDerivative=ez-borderZ+lipRoll*arc**1.65*(1-.26*m.open)*(lower?3.26:3.91);
      const slopeLimit=3.0*Math.abs(borderZ-v[i+2])+.055;
      const endSlope=Math.max(-Math.min(.82,slopeLimit),Math.min(Math.min(.82,slopeLimit),endDerivative*Math.hypot(dx,dy)/Math.max(.05,Math.hypot(.034*t,ey-edgeY))));
      const openBlend=ramp(.10,.84,m.open);

      for (let j = 0; j < 12; j++) {
        const f = (j + 1) / 12;
        const x = mix(v[i], ex + 0.034 * t, f),
          y = mix(v[i + 1], edgeY, f);
        const refX = mix(rest[i], ex + 0.034 * t, f);
        const refB = mix(rest[i + 1], refY, f);
        const blend = ramp(0, 1, f);
        const outer = depth(refX, refB) + (borderZ - guide) * blend + (v[i + 2] - rest[i + 2]) * (1 - blend);
        // The perioral pad spreads along the dental arch as the jaw
        // opens. Preserve the tangent at the first and last course.
        const anchor = ex + 0.034 * t;
        const baseZ = depth(x, y);
        const edgeCorrection = borderZ - depth(anchor, edgeY);
        const boundCorrection = v[i + 2] - depth(v[i], v[i + 1]);
        const pad = baseZ + mix(boundCorrection, edgeCorrection, blend);
        const open = Math.max(m.open, Math.abs(sample(lower ? m.drop : m.lift, 0)));
        // Measure the dimple on the skin. A falloff in row number alone
        // collapses the shadow to a pinprick where both borders converge.
        const corner = bell((Math.abs(x) - half * 0.824) / 0.200) *
          bell((y - ey - 0.021 * (1 - f)) / 0.160) * ramp(0, 0.55, f);
        const roll = (lower ? 0.003 : 0) * arc * bell((f - 0.936) / 0.108);
        const support = mix(outer, pad, ramp(0, 0.76, open) * (lower ? 0.28 : 1));
        // Follow the actual cheek surface at the outside of the pocket.
        // Blend the lip displacement in near the mouth so it cannot cast
        // a straight diagonal crease back to a corner of the control cage.
        const local = ramp(0.19, 0.94, f);
        const smoothPad = mix(v[i + 2], borderZ, f);
        const soft = mix(support, smoothPad, (lower ? 0.17 : 0.13) * (1 - movement));
        const shaped = mix(pad, soft, local * (lower ? 1 : mix(0.29, 1, action))) +
          roll * (1 - action) - (lower ? 0.023 : mix(0.008, 0.023, action)) * corner * (1 - f);
        // Keep the skin outside the colored lip on its unstretched
        // cheek surface. Fall off by physical distance, not the ring
        // index: rings are stretched the most beside each lip corner.
        const distance = Math.hypot((x - borderX) * 1.12, y - edgeY);
        const closeToLip = bell(distance / 0.36) * blend;
        const relaxedSkin = baseZ + boundCorrection * (1 - blend) + edgeCorrection * closeToLip;
        const shoulder = ramp(0.16, 0.71, Math.abs(t)) * ramp(0.98, 0.83, Math.abs(t));
        // At rest the lower cutaneous lip follows the actual mentalis
        // pad. Using the stretched reference rows here used to create
        // a sharp mid-annulus bend directly beneath the lower lip.
        const attach = lower ? (0.76+0.10*shoulder)*(1-action) : (0.44 + 0.50 * shoulder) * (1 - action);
        let z = mix(mix(shaped, relaxedSkin, attach), skinAtBorder(x, y), upperBlend * ramp(0.42, 0.94, f));
        // The two upper-lateral pads above the mouth corners must not
        // inherit a trough from the stretched lip-ring parameterization.
        // Retain the analytic cheek surface with a continuous endpoint
        // displacement, fading back to the true lip-border tangent.
        const upperLateral=lower?0:ramp(.36,.71,Math.abs(t))*ramp(.055,.24,arc)*(1-action);
        const cutaneousPad=baseZ+mix(boundCorrection,edgeCorrection,blend);
        z=mix(z,cutaneousPad,.91*upperLateral*(1-ramp(.76,1.0,f)));
        // Match the four shared skin edges to their posed tangent rather
        // than letting the stretched oval create a rectangular crease.
        // The lower edge follows the mandibular rotation, the upper one
        // stays anchored to the maxilla.
        const weight=ramp(2.16,4.13,rest[i+1])*ramp(-2.02,1.73,rest[i+2])*(lower?1:.24);
        const nx=rest[i+3],ny=rest[i+4]*(1-weight+weight*jawPose.cos)+rest[i+5]*weight*jawPose.sin;
        const nz=rest[i+5]*(1-weight+weight*jawPose.cos)-rest[i+4]*weight*jawPose.sin;
        const tangentWeight=ramp(.39,0,f)*ramp(.30,.65,nz)*ramp(.11,.77,open);
        if(tangentWeight>0){
          const plane=v[i+2]-(nx*(x-v[i])+ny*(y-v[i+1]))/Math.max(.30,nz);
          z=mix(z,plane,tangentWeight);
        }
        // Cubic Hermite transition meets the actual posed cage at its
        // tangent and the fleshy lip roll at its own tangent. This is
        // crucial during a wide opening, when the neutral table is no
        // longer in the correct mandibular coordinate frame.
        if(openBlend>0){
          const f2=f*f,f3=f2*f;
          const hermite=(2*f3-3*f2+1)*v[i+2]+(f3-2*f2+f)*startSlope+(-2*f3+3*f2)*borderZ+(f3-f2)*endSlope;
          // For the upper cheeks the analytic face surface has the correct
          // nasolabial curvature. Retain it rather than a straight radial
          // interpolation which creates geometric spokes in a wide pose.
          const surfaceWeight=lower?0:ramp(.20,.73,Math.abs(t))*.90;
          const cheekSurface=baseZ+mix(boundCorrection,edgeCorrection,blend);
          z=mix(z,mix(hermite,cheekSurface,surfaceWeight),openBlend);
          // The first rings must be tangent after discretization as well
          // as analytically. Ease the cubic into that plane over the
          // next few rings; otherwise a one-segment kink remains visible.
          const edgeLock=(1-ramp(.12,.38,f))*openBlend;
          z=mix(z,v[i+2]+startSlope*f,edgeLock);
        }
        const shadow = (lower ? 0.195 : mix(0.102, 0.187, action)) * corner ** 1.15 +
          (lower ? 0.041 : 0.024) * (1 - arc) * f ** 3;
        const at=first+j*step;
        put(at,x,y,z,shadow,0,0,(lower?.17:.065)*f);
        const materialBlend=ramp(0,.40,f);
        for(const ch of [6,7,8,9,12,13,14,15])v[at+ch]=mix(v[i+ch],v[at+ch],materialBlend);
      }
      for (let j = 1; j <= 14; j++) {
        const f = j / 14;
        const y = mix(edgeY, ey, f);
        const tubercle = lower ? 0.027 * peak : 0.027 * bell(u / 0.263) * (1-.67*m.open);
        // A broad roll under the border softens the transition into the
        // surrounding skin. Move the apex forward of the line of contact.
        const roll = (lower ? 0.130 : 0.105) + tubercle + 0.008 * t * (1 - Math.abs(t));
        const round = f * (1 - f) * (lower ? 3.26 + 1.53 * f : 3.91 + 0.37 * f);
        const x = ex + 0.034 * t * (1 - f);
        const core = mix(borderZ, ez, f) + roll * arc ** 1.65 * (1 - 0.26 * m.open) * round;
        const z = mix(core, skinAtBorder(x, y), upperBlend * (1 - ramp(0.06, 0.50, f)));
        // The keratin and vascular gradient starts before the lip roll;
        // a wide falloff keeps a natural border at portrait scale.
        const boundary = 0.024 * Math.sin(t * 17.0 + 0.4) + 0.012 * Math.sin(t * 31.0 - 0.8);
        const pigment = ramp(0.015 + boundary * 0.3, (lower ? 0.438 : 0.442) + boundary, f) * ramp(0.12, 0.58, arc);
        put(
          first + (11 + j) * step,
          x,
          y,
          z,
          0.008 + 0.225 * f ** 5 + 0.215 * (1 - arc) ** 1.3 + (lower ? 0 : 0.045 * pigment)
            + 0.066 * bell((arc - 0.451) / 0.248) * ramp(0.31, 0.98, f),
          pigment,
          (lower ? 0.31 : 0.112) * pigment + 0.34 * f,
          0.17 + 0.39 * pigment,
        );
      }
      for (let j = 1; j <= 14; j++) {
        const f = j / 14,
          turn = ramp(0, 0.31, f),
          vault = ramp(0.17, 0.83, f);
        // The buccal mucosa wraps the rear mandibular arch as it opens.
        // Its lateral fold hides the root and gum junction behind the
        // molars, instead of leaving crowns floating in the oral vault.
        const buccal=lower?jaw*ramp(.20,.52,f)*(1-ramp(.77,.94,f))*ramp(.54,.94,Math.abs(t)):0;
        const x = mix(ex, 1.56 * t, vault) * (1 - 0.79 * f ** 6)*(1-.14*buccal);
        // Paired arches narrow the vault behind the molars. The soft
        // palate falls toward the tongue at the midline.
        const arch = bell((f - 0.79) / 0.095);
        const ridge = lower
          ? 0
          : arc *
            (0.14 * arch +
              0.207 * arch * bell(t / 0.083) +
              0.026 * Math.sin(58 * f + 3 * t * t) * bell((f - 0.49) / 0.123));
        const palate = 3.37 + 0.29 * jaw + sin * (0.76 + 0.31 * jaw) * (1 - 0.78 * f ** 6) + ridge;
        const y = mix(ey + (lower ? 1 : -1) * arc * 0.153 * turn, palate, vault)-.17*buccal;
        const z = mix(ez, 0.795, 0.4 * f + 0.6 * f * f);
        put(
          first + (25 + j) * step,
          x,
          y,
          z,
          0.37 + 0.394 * turn + 0.146 * vault - 0.056 * arch,
          1 - turn,
          0.55,
          0.7,
        );
      }
    }
    put(end, 0, 3.37 + 0.29 * jaw, 0.73, 0.956);
    // Relax tangential strain at the corners, preserving the inner seam.
    for (let pass = 0; pass < 7; pass++) {
      for (let j = 0; j < 18; j++)
        for (let c = 0; c < rays.length; c++) {
          const index = rays[c].first + j * step;
          const a = c === 0 ? index + step - S : index - S;
          const b = c === rays.length - 1 ? index - step + S : index + S;
          const weight = (0.21 + 0.12 * Math.abs(rays[c].x)) * ramp(-1, 5, j);
          for (let k = 0; k < 3; k++) v[index + k] += weight * (v[a + k] + v[b + k] - 2 * v[index + k]);
        }
    }
    // Fair the relaxed cutaneous lower lip across the unequal-length
    // surface rows. The actual lip and commissure remain untouched;
    // the curvature is distributed across the chin pad instead of
    // concentrating at a single ring as a synthetic dark stripe.
    const restFair=1-ramp(.045,.32,m.open);
    if(restFair>.01)for(const r of rays){
      // On the upper side, limit the correction to the user's marked
      // lateral cutaneous pads. The central philtrum, nostrils and
      // genuine Cupid's bow are excluded.
      const upper=r.y<-.1;
      const tissue=upper?ramp(.48,.77,Math.abs(r.x))*ramp(.08,.27,-r.y):ramp(.1,.65,r.y);
      if(tissue<.001)continue;
      for(let pass=0;pass<(upper?5:4);pass++)for(let j=2;j<(upper?11:10);j++){
        const k=r.first+j*step,prev=k-step,next=k+step;
        const d0=Math.hypot(v[k]-v[prev],v[k+1]-v[prev+1]);
        const d1=Math.hypot(v[next]-v[k],v[next+1]-v[k+1]);
        const target=mix(v[prev+2],v[next+2],d0/Math.max(.00001,d0+d1));
        const envelope=ramp(1,4,j)*(1-ramp(7,upper?11:10,j));
        v[k+2]=mix(v[k+2],target,(upper?.64:.55)*restFair*tissue*envelope);
      }
    }
    // Relax the radial spacing as well. The short upper band compresses
    // during lip lift, and linear spacing would reveal the cage boundary.
    if (m.open > 0.01) {
      for (const { i, first } of rays) {
        for (let pass = 0; pass < 3; pass++)
          for (let j = 0; j < 9; j++) {
            const k = first + j * step;
            const prev = j === 0 ? i : k - step;
            const next = k + step;
            const d0 = Math.hypot(v[k] - v[prev], v[k + 1] - v[prev + 1]);
            const d1 = Math.hypot(v[next] - v[k], v[next + 1] - v[k + 1]);
            const z = mix(v[prev + 2], v[next + 2], d0 / Math.max(0.00001, d0 + d1));
            v[k + 2] = mix(v[k + 2], z, 0.51 * m.open);
          }
      }
      // Last constraint pass: the strain relaxation above must not move
      // the outermost rings away from their shared skin tangent. Enforce
      // it with their final redistributed coordinates to remove any seam.
      const seal=ramp(.20,.82,m.open);
      for(const [j,{i,first}] of rays.entries()){
        const nx=lipBoundaryNormals[j*3],ny=lipBoundaryNormals[j*3+1],nz=lipBoundaryNormals[j*3+2];
        const tangent=seal*ramp(.19,.55,nz);
        for(let row=0;row<4;row++){
          const k=first+row*step;
          const plane=v[i+2]-(nx*(v[k]-v[i])+ny*(v[k+1]-v[i+1]))/Math.max(.23,nz);
          v[k+2]=mix(v[k+2],plane,tangent*(1-ramp(0,3.6,row)));
        }
      }
    }
  }
  // Interpolate the intact temporal cage in the lateral y/z plane.
  // This restores its tangent across the rectangular topology cut.
  function sideOfSkull(side: number, y: number, z: number) {
    const dir = side ? -1 : 1;
    function row(r: number) {
      let a = 55, b = 99;
      while (b - a > 1) {
        const c = (a + b) >> 1;
        if (rest[node(r, c * dir) * S + 2] > z) a = c; else b = c;
      }
      const left = node(r, a * dir) * S, right = node(r, b * dir) * S;
      const q = Math.max(0, Math.min(1, (z - rest[left+2]) / (rest[right+2]-rest[left+2])));
      return [dir * mix(rest[left], rest[right], q), mix(rest[left+1], rest[right+1], q)];
    }
    let a = 38, b = 133;
    while (b - a > 1) {
      const r = (a+b)>>1;
      if (row(r)[1] < y) a = r; else b = r;
    }
    const low = row(a), high = row(b);
    const q = Math.max(0, Math.min(1, (y-low[1])/Math.max(0.001,high[1]-low[1])));
    return mix(low[0],high[0],q);
  }
  const bakedEars = new WeakSet<Float32Array>();
  function auricles(vertices: Float32Array) {
    v = vertices;
    if (bakedEars.has(vertices)) return;
    bakedEars.add(vertices);
    for (const [side, { rays, step, end }] of ears.entries()) {
      for (const { i, first } of rays) {
        const boundary: Point = [rest[i], rest[i + 1], rest[i + 2]];
        const surface = (y: number, z: number) => sideOfSkull(side, y, z);
        for (let j = 0; j < earRows; j++) {
          const ear = earVertex(boundary, side, j, surface);
          const at = first + j * step;
          const blend = ramp(1, 9, j);
          put(at, ...ear.p, ear.occlusion, 0, blend * 0.028 * ear.thin, blend * ear.thin);
          v[at + 6] = mix(rest[i + 6], 0.105, blend);
          v[at + 7] = mix(rest[i + 7], 0, blend);
          v[at + 8] = mix(rest[i + 8], ear.elasticity, blend);
          v[at + 9] = rest[i + 9] * (1 - blend);
        }
      }
      put(end, ...earCanalEnd(side), 0.98, 0, 0, 0.65);
      v[end + 6] = 0.105;
      v[end + 8] = 0.105;
    }
  }
  function update(vertices: Float32Array, pose: FacialPose) {
    v = vertices;
    auricles(vertices);
    pose.eyes.forEach(eyelids);
    vestibule(pose, 0);
    vestibule(pose, 1);
    mouth(pose);
  }
  return { count, indices, hidden, eyes, nares, lips, ears, auricles, update };
}
