import { browClearance, browRadius, type BrowStrand } from './brows.ts';

export const browContactWidth = 2048, browContactHeight = 512;
const x0 = -3.55, y0 = -1.72, xSize = 7.10, ySize = 1.31;

// Rasterize the projected cross sections of the actual strands once in
// skin space. RGB stores the follicle and the two studio light directions.
export function bakeBrowContact(brows: BrowStrand[][]) {
  const w = browContactWidth, h = browContactHeight;
  const atlas = new Uint8Array(w * h * 4);
  const scratch = new Uint8Array(w * h);
  const shaftPixels: number[] = [];
  const sx = w / xSize, sy = h / ySize;
  function capsule(x: number, y: number, x1: number, y1: number, radius: number, intensity: number, channel: number) {
    const u = (x - x0) * sx, v = (y - y0) * sy;
    const u1 = (x1 - x0) * sx, v1 = (y1 - y0) * sy;
    const rx = radius * sx, ry = radius * sy;
    const dx = (u1 - u) / rx, dy = (v1 - v) / ry;
    const inv = 1 / Math.max(1e-8, dx * dx + dy * dy);
    for (let j = Math.max(0, Math.floor(Math.min(v, v1) - 2 * ry)); j < Math.min(h, Math.ceil(Math.max(v, v1) + 2 * ry)); j++) {
      const py = (j + 0.5 - v) / ry;
      for (let i = Math.max(0, Math.floor(Math.min(u, u1) - 2 * rx)); i < Math.min(w, Math.ceil(Math.max(u, u1) + 2 * rx)); i++) {
        const px = (i + 0.5 - u) / rx;
        const f = Math.max(0, Math.min(1, (px * dx + py * dy) * inv));
        const d = (px - f * dx) ** 2 + (py - f * dy) ** 2;
        if (d > 4) continue;
        const off = (j * w + i) * 4 + channel;
        const density = intensity * Math.exp(-d);
        // Accumulate the coverage of overlapping fine hairs in alpha.
        if (channel === 3) {
          const i = off >> 2, coverage = Math.round(density);
          if (coverage > 0 && scratch[i] === 0) shaftPixels.push(i);
          scratch[i] = Math.max(scratch[i], coverage);
        } else atlas[off] = Math.max(atlas[off], Math.round(density));
      }
    }
  }
  for (const eyebrow of brows) for (const strand of eyebrow) {
    const { samples, thickness, lift, kind, coarse } = strand;
    const loft = 0.10 + coarse * 0.30;
    const n = samples.length - 1;
    const root = samples[0].point;
    if (kind < 2) capsule(root[0], root[1], root[0], root[1], Math.max(0.009, thickness * 1.88), kind ? 106 : 161, 0);
    for (let j = 0; j < n; j++) {
      const start = j / n, end = (j + 1) / n, f = (start + end) * 0.5;
      const a = samples[j], b = samples[j + 1];
      const h0 = Math.max(0, browClearance(start, thickness, lift, loft));
      const h1 = Math.max(0, browClearance(end, thickness, lift, loft));
      const x = a.point[0] + a.normal[0] * h0, y = a.point[1] + a.normal[1] * h0;
      const x1 = b.point[0] + b.normal[0] * h1, y1 = b.point[1] + b.normal[1] * h1;
      const height = 0.5 * (h0 + h1), radius = browRadius(f, thickness);
      // Cast continuous projected shaft segments, not isolated stamps.
      // Farther hairs have a wider but fainter skin-contact penumbra.
      const width = radius + 0.0042 + height * 0.24;
      const tone = Math.min(125, 178 * radius / (radius + 0.0014 + 0.28 * height));
      // Keep a narrow shaft footprint for the subpixel blend. A wide
      // high-opacity stamp here turns overlaps into a painted eyebrow.
      const spread = 0.0053;
      capsule(x, y, x1, y1, Math.hypot(radius, spread), 209 * radius / (radius + spread), 3);
      const y0 = y + h0 * 0.46, y2 = y1 + h1 * 0.46;
      capsule(x - 0.59 * h0, y0, x1 - 0.59 * h1, y2, width, tone, 1);
      capsule(x + 0.59 * h0, y0, x1 + 0.59 * h1, y2, width, tone, 2);
    }
    // Blend once per shaft. Neighboring segments of one curved fiber
    // overlap for continuity, but must not leave dark joints or dots.
    for (const i of shaftPixels) {
      const a = i * 4 + 3;
      atlas[a] += Math.round(scratch[i] * (1 - atlas[a] / 255));
      scratch[i] = 0;
    }
    shaftPixels.length = 0;
  }
  return atlas;
}

export function readBrowContact(data: Uint8Array, x: number, y: number, reverse: boolean) {
  const u = (x - x0) * browContactWidth / xSize;
  const v = (y - y0) * browContactHeight / ySize;
  if (u < 0 || v < 0 || u >= browContactWidth || v >= browContactHeight) return 0;
  const q = (Math.floor(v) * browContactWidth + Math.floor(u)) * 4;
  return (0.14 * data[q] + 0.13 * data[q + (reverse ? 2 : 1)] + 0.27 * data[q + 3]) / 255;
}
