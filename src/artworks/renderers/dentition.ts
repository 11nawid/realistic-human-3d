import { clamp, lerp, smoothstep as smooth } from '../math.ts';
const bell = (x: number) => Math.exp(-x * x);
// Projected width, crown height, edge offset, tilt, cusp relief, enamel gain.
// Each quadrant runs from central incisor to third molar. Portrait units.
type Profile = [number, number, number, number, number, number];
const arches: Profile[][] = [
  [
    [0.392, 0.468, 0.009, -0.017, 0.027, 0.965],
    [0.307, 0.416, 0.023, 0.018, 0.044, 0.976],
    [0.239, 0.493, -0.045, 0.026, 0.099, 0.91],
    [0.172, 0.372, 0.003, 0.011, 0.061, 0.934],
    [0.147, 0.35, 0.014, -0.013, 0.047, 0.927],
    [0.138, 0.324, 0.017, 0.005, 0.045, 0.9],
    [0.098, 0.309, 0.021, -0.008, 0.035, 0.88],
    [0.074, 0.275, 0.032, 0.014, 0.029, 0.86],
  ],
  [
    [0.414, 0.461, -0.012, 0.014, 0.021, 1.01],
    [0.294, 0.423, 0.031, 0.014, 0.047, 0.968],
    [0.245, 0.49, -0.039, 0.023, 0.093, 0.919],
    [0.18, 0.364, 0.007, 0.013, 0.058, 0.943],
    [0.15, 0.344, 0.016, -0.01, 0.051, 0.919],
    [0.131, 0.332, 0.022, 0.008, 0.042, 0.894],
    [0.102, 0.302, 0.029, -0.006, 0.037, 0.873],
    [0.071, 0.268, 0.036, 0.011, 0.031, 0.859],
  ],
  [
    [0.237, 0.361, 0.005, 0.004, 0.018, 0.977],
    [0.26, 0.384, 0.009, -0.012, 0.027, 0.965],
    [0.243, 0.426, -0.023, 0.015, 0.073, 0.909],
    [0.19, 0.34, 0.01, 0.008, 0.048, 0.93],
    [0.167, 0.326, 0.015, -0.009, 0.038, 0.924],
    [0.157, 0.306, 0.021, 0.013, 0.043, 0.887],
    [0.117, 0.29, 0.03, -0.011, 0.037, 0.87],
    [0.083, 0.255, 0.038, 0.014, 0.026, 0.85],
  ],
  [
    [0.241, 0.358, 0.001, -0.005, 0.019, 0.983],
    [0.253, 0.379, 0.012, 0.011, 0.029, 0.971],
    [0.249, 0.434, -0.028, 0.014, 0.077, 0.921],
    [0.193, 0.346, 0.006, 0.007, 0.052, 0.939],
    [0.164, 0.319, 0.018, -0.007, 0.042, 0.911],
    [0.154, 0.312, 0.019, 0.01, 0.039, 0.895],
    [0.121, 0.284, 0.032, -0.008, 0.036, 0.869],
    [0.08, 0.262, 0.035, 0.012, 0.028, 0.858],
  ],
];

// Head-space axes point right, down and into the mouth. The end of each
// quadrant runs almost straight back, exposing the inner faces of the molars.
type Point = { x: number; y: number; z: number; light: number; nx?: number; ny?: number; nz?: number };
type Grid = { vertices: Point[]; stride: number; lower: boolean };
function buildArches() {
  const grids: Grid[] = [];
  const steps = 40;
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    const lower = quadrant >= 2,
      side = quadrant % 2 ? 1 : -1,
      sign = lower ? 1 : -1;
    const row = arches[quadrant];
    const angles = [0.068, 0.36, 0.827, 1.226, 1.426, 1.56, 1.64];
    let ax = 0,
      az = 0;
    for (let n = 0; n < 7; n++) {
      const [width, length, level, tilt, cusp, gain] = row[n];
      const angle = angles[n] + tilt;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      const span = n < 3 ? width / cos : [0.314, 0.317, 0.432, 0.394][n - 3];
      const cx = ax + 0.5 * span * cos,
        cz = az + 0.5 * span * sin;
      ax += span * cos;
      az += span * sin;
      const posterior = n >= 3;
      // Slight individual axial placement, coupled to its own gingival
      // collar. Do not move the whole arch or disturb the bite.
      const seat = n < 3 ? (n === 0 ? 0.006 : 0.012) *
        Math.sin(quadrant * 2.17 + n * 1.69) : 0;
      const breadth = [0.272, 0.262, 0.344, 0.366, 0.383, 0.452, 0.417][n];
      const vertices: Point[] = [];
      // The cervical margin, convex sides, incisal bevel and chewing surface
      // share vertices. Closing the rings toward the center forms a solid cap.
      const rings = 24;
      for (let j = 0; j <= rings; j++) {
        const t = Math.min(1, j / 14);
        const cap = Math.max(0, (j - 14) / 10);
        const radial = 1 - cap;
        for (let k = 0; k < steps; k++) {
          const phi = (2 * Math.PI * k) / steps;
          const power = posterior ? 0.72 : n === 2 ? 0.86 : lower ? 0.53 : 0.62;
          const shape = (q: number) => Math.sign(q) * Math.abs(q) ** power;
          const u = shape(Math.cos(phi)),
            v = shape(Math.sin(phi));
          const neck = (lower && n < 2 ? 0.085 : 0.136) * (1 - t) ** 2;
          const edgeVariation = 0.004 * Math.sin(7 * u + quadrant * 1.3 + n) * t ** 6;
          const faceWidth =
            1.049 - neck + 0.026 * Math.sin(t * Math.PI) + edgeVariation - (0.054 + 0.024 * Number(n === 1)) * t ** 9;
          const across = u * radial;
          const along = v * radial;
          const dx = 0.5 * span * across * faceWidth + tilt * (t - 0.48);
          const dz =
            0.5 * breadth * along * (posterior ? 0.97 + 0.065 * Math.sin(t * 3) : 1 - 0.71 * t ** 3) +
            (posterior ? 0 : 0.044 * (1 - t) - 0.031 * t +
            0.0023 * Math.cos(8 * across + tilt * 31 + t) * Math.sin(t * Math.PI));
          const x = side * (cx + cos * dx - sin * dz) + (lower ? 0.012 : -0.017);
          const z = cz + sin * dx + cos * dz + seat;
          const cervical = length * (1 - (lower ? 0.20 : 0.31) * u * u);
          let relief: number;
          if (n < 2)
            relief = cusp * (0.15 * across ** 2 + (0.82 + 0.18 * across) * across ** 6) + 0.012 * along ** 2;
          else if (n === 2)
            relief = cusp * (Math.sqrt((across + 0.07) ** 2 + 0.08) - 0.275 + 0.51 * along ** 2);
          else {
            const lobes = n < 5 ? 1 : lower && n === 5 ? 3 : 2;
            const bumps = 0.5 + 0.5 * Math.cos(Math.PI * lobes * across + (lobes === 1 ? 0 : Math.PI));
            const fissure = bell((along + 0.07 * Math.sin(6 * across)) / 0.135);
            relief =
              cusp *
              (0.68 * across ** 4 +
                0.71 * (Math.abs(along) - 0.59) ** 2 +
                0.44 * fissure +
                0.58 * (1 - bumps));
          }
          const y =
            sign *
              (level +
                (n === 2 ? 0.057 : 0) +
                (lower ? 0.021 : 0.158) * smooth(0.02, 0.94, cz) +
                cervical * (1 - t) +
                relief * t +
                (0.012 + (n < 2
                  ? 0.004 * Math.cos(9 * across + side) + 0.003 * Math.sin(17 * across - side * 2)
                  : 0)) * (1 - cap) ** 5 * t ** 8) +
            tilt * across;
          vertices.push({ x, y, z, light: gain });
        }
      }
      // Vertex normals come from neighboring surface tangents. The back row
      // receives less light from the opening, including on the biting surfaces.
      for (let j = 0; j <= rings; j++)
        for (let k = 0; k < steps; k++) {
          const at = (r: number, c: number) => vertices[r * steps + ((c + steps) % steps)];
          const p = at(j, k),
            a = at(Math.min(j, rings - 1), k - 1),
            b = at(Math.min(j, rings - 1), k + 1),
            c = at(Math.max(j - 1, 0), k),
            e = at(Math.min(j + 1, rings), k);
          const ux = b.x - a.x,
            uy = b.y - a.y,
            uz = b.z - a.z,
            vx = e.x - c.x,
            vy = e.y - c.y,
            vz = e.z - c.z;
          const nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx;
          const scale = (side * sign) / Math.max(1e-9, Math.hypot(nx, ny, nz));
          const X = nx * scale,
            Y = ny * scale,
            Z = nz * scale;
          const diffuse = Math.max(0, 0.33 * X - 0.31 * Y - 0.87 * Z);
          p.nx = X;
          p.ny = Y;
          p.nz = Z;
          const edge = smooth(10, 16, j);
          const valley = j > 14 && posterior ? bell((p.z - cz - (p.x * side - cx) * sin) / 0.043) : 0;
          const glaze = Math.max(0, 0.29 * X - 0.18 * Y - 0.94 * Z) ** 16 * bell((j - 10) / 5);
          const incisal = n < 2 ? (8 + 4 * side) * bell((j - 13.6) / 2.4) : 0;
          p.light =
            gain *
            (lower ? 0.85 : 1) *
            Math.exp(-0.38 * Math.max(0, p.z)) *
            (97 +
              80 * diffuse +
              (posterior ? 61 * edge : 0) +
              9 * bell((j - 8) / 4) +
              15 * glaze -
              incisal -
              19 * edge -
              21 * valley -
              30 * bell(j / 3) +
              9 * bell((j - 14) / 0.99));
        }
      grids.push({ vertices, stride: steps, lower });
      // Scalloped gingiva overlaps the neck and fills the interproximal space.
      const gum: Point[] = [];
      for (let band = 0; band <= 9; band++) {
        const t = band / 9;
        for (let k = 0; k < steps; k++) {
          const phi = (2 * Math.PI * k) / steps;
          const u = Math.cos(phi),
            v = Math.sin(phi);
          const dx = u * span * (0.635 + 0.12 * Math.sin(t * Math.PI) + (lower ? 0.12 * smooth(.04,.75,t) : 0));
          const dz = v * breadth * (0.505 + 0.14 * Math.sin(t * Math.PI) + (lower ? 0.17 * smooth(.04,.75,t) : 0)) + (posterior ? 0 : 0.046);
          const x = side * (cx + cos * dx - sin * dz) + (lower ? 0.012 : -0.017);
          const z = cz + sin * dx + cos * dz + seat;
          const y =
            sign *
              (level +
                (n === 2 ? 0.057 : 0) +
                (lower ? 0.021 : 0.158) * smooth(0.02, 0.94, cz) +
                length * (0.928 - 0.55 * u * u + 0.014 * Math.sin(phi * 3 + quadrant * 1.7 + n)) +
                t * (lower?0.48:0.369)) +
            tilt * u;
          const lum =
            (79 + (lower?13:0) + 26 * bell((t - 0.14) / 0.114) + 17 * bell(u / 0.52) - 22 * t - 19 * u * u) *
            Math.exp(-0.55 * Math.max(0, z));
          gum.push({ x, y, z, light: lum });
        }
      }
      grids.push({ vertices: gum, stride: steps, lower });
    }
  }
  return grids;
}

// Rasterize into a supersampled depth buffer before the lips and tongue
// composite over it. Cache the last pose while the jaw and view are still.
export function dentalSurface(d: number, w: number, h: number) {
  const grids = buildArches(),
    W = w * 2,
    H = h * 2;
  const depth = new Float32Array(W * H),
    tone = new Float32Array(W * H);
  const recession = new Float32Array(w * h);
  const alpha = new Float32Array(w * h),
    light = new Float32Array(w * h);
  const projected = grids[0].vertices.map(() => ({ x: 0, y: 0, z: 0, light: 0 }));
  function triangle(a: Point, b: Point, c: Point) {
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y;
    const area = bx * cy - by * cx;
    if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
      x1 = Math.min(W - 1, Math.floor(Math.max(a.x, b.x, c.x)));
    const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))),
      y1 = Math.min(H - 1, Math.floor(Math.max(a.y, b.y, c.y)));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const u = ((x - a.x) * cy - (y - a.y) * cx) / area,
          v = ((y - a.y) * bx - (x - a.x) * by) / area;
        if (u < -0.00001 || v < -0.00001 || u + v > 1.00001) continue;
        const z = a.z + u * (b.z - a.z) + v * (c.z - a.z),
          idx = y * W + x;
        if (z >= depth[idx]) continue;
        depth[idx] = z;
        tone[idx] = a.light + u * (b.light - a.light) + v * (c.light - a.light);
      }
  }
  let last = -1;
  function draw(jaw: number) {
    const key = Math.round(jaw * 256);
    if (last === key) return;
    last = key;
    depth.fill(Infinity);
    tone.fill(0);
    // Only the mandible articulates. Lip inspection never rotates the skull.
    for (const { vertices, stride, lower } of grids) {
      const pitch = lower ? -0.053 - 0.163 * jaw : 0.039;
      const cs = Math.cos(pitch),
        sn = Math.sin(pitch);
      const origin = lower ? 3.719 + 0.759 * jaw : 3.537;
      for (let i = 0; i < vertices.length; i++) {
        const p = vertices[i],
          q = projected[i];
        const z = p.z * cs - p.y * sn;
        const perspective = 1 / (1 + 0.117 * z);
        q.x = (2 + p.x * perspective) * 2 * d + 0.5;
        q.y = (origin - 2.75 + (p.y * cs + p.z * sn) * perspective) * 2 * d + 0.5;
        q.z = z;
        q.light = p.light * (1 - 0.83 * smooth(0.38, 1.79, z));
        if (p.nz !== undefined) {
          const normalZ = p.nz * cs - p.ny! * sn;
          const nx = p.nx!;
          const ny = p.ny! * cs + p.nz * sn;
          const nz = normalZ;
          const highlight = Math.max(0, 0.248 * nx - 0.19 * ny - 0.95 * nz);
          q.light += Math.exp(-0.58 * Math.max(0, z)) * (58 * highlight ** 215 + 9 * highlight ** 21 +
            28 * bell((nx - 0.18) / 0.039) * bell((ny + 0.17) / 0.21) * Math.max(0,-nz));
        }
      }
      for (let i = stride; i < vertices.length; i++) {
        const next = (i + 1) % stride === 0 ? i + 1 - stride : i + 1;
        triangle(projected[i - stride], projected[next - stride], projected[i]);
        triangle(projected[i], projected[next - stride], projected[next]);
      }
    }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = y * w + x,
          idx = 2 * y * W + 2 * x;
        const n =
          Number(depth[idx] < Infinity) +
          Number(depth[idx + 1] < Infinity) +
          Number(depth[idx + W] < Infinity) +
          Number(depth[idx + W + 1] < Infinity);
        recession[k] = n ? Math.min(depth[idx], depth[idx + 1], depth[idx + W], depth[idx + W + 1]) : 0;
        alpha[k] = n * 0.25;
        light[k] = n ? (tone[idx] + tone[idx + 1] + tone[idx + W] + tone[idx + W + 1]) / n : 0;
      }
  }
  return { alpha, light, recession, draw, grids };
}
