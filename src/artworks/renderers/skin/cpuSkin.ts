import type { createCheekField } from './cheekField';

type Field = ReturnType<typeof createCheekField>;
type Drives = Parameters<Field['update']>;

function clamp(x: number, low: number, high: number) { return Math.max(low, Math.min(high, x)); }

// Software fallback uses the same displacement, surface normals and source skin.
export function createCpuSkin(source: HTMLCanvasElement, field: Field) {
  const { rgba, columns, rows, range, width, height, motionCode, lightCode } = field;
  const sw = source.width, sh = source.height;
  const atlas = source.getContext('2d')!.getImageData(0, 0, sw, sh).data;
  const tile = document.createElement('canvas');
  const tw = tile.width = Math.ceil(sw / 2), th = tile.height = Math.ceil(sh / 2);
  const ctx = tile.getContext('2d')!;
  const frame = ctx.createImageData(tw, th);
  const pixels = frame.data;
  const xScale = sw / (width * motionCode), yScale = sh / (height * motionCode);
  let left = 0, right = 0, top = 0, bottom = 0, last = -Infinity;

  function raster() {
    left = Math.max(0, Math.floor((range.left - 1) * tw / columns));
    right = Math.min(tw, Math.ceil((range.right + 2) * tw / columns));
    top = Math.max(0, Math.floor((range.top - 1) * th / rows));
    bottom = Math.min(th, Math.ceil((range.bottom + 2) * th / rows));
    if (right <= left || bottom <= top) return;
    for (let y = top; y < bottom; y++) {
      const v = clamp((y + 0.5) * rows / th - 0.5, 0, rows - 2);
      const py = Math.floor(v), fy = v - py;
      for (let x = left; x < right; x++) {
        const u = clamp((x + 0.5) * columns / tw - 0.5, 0, columns - 2);
        const px = Math.floor(u), fx = u - px;
        const off = (py * columns + px) * 4, below = off + columns * 4;
        const op = (y * tw + x) * 4;
        const alpha = sample(off + 3, below + 3, fx, fy);
        const vx = sample(off, below, fx, fy) - 128;
        const vy = sample(off + 1, below + 1, fx, fy) - 128;
        const dLight = sample(off + 2, below + 2, fx, fy) - 128;
        if (alpha < 1 || Math.abs(vx) + Math.abs(vy) + Math.abs(dLight) < 0.18) {
          pixels[op + 3] = 0;
          continue;
        }
        const sx = clamp((x + 0.5) * sw / tw - 0.5 - vx * xScale, 0, sw - 2);
        const sy = clamp((y + 0.5) * sh / th - 0.5 - vy * yScale, 0, sh - 2);
        const base = (Math.floor(sy) * sw + Math.floor(sx)) * 4;
        const ax = sx % 1, ay = sy % 1;
        const a = atlas[base] + ax * (atlas[base + 4] - atlas[base]);
        const b = atlas[base + sw * 4] + ax * (atlas[base + sw * 4 + 4] - atlas[base + sw * 4]);
        pixels[op] = pixels[op + 1] = pixels[op + 2] = a + (b - a) * ay + dLight / lightCode;
        pixels[op + 3] = alpha;
      }
    }
    ctx.putImageData(frame, 0, 0, left, top, right - left, bottom - top);
  }
  function sample(off: number, below: number, fx: number, fy: number) {
    const a = rgba[off] + fx * (rgba[off + 4] - rgba[off]);
    const b = rgba[below] + fx * (rgba[below + 4] - rgba[below]);
    return a + fy * (b - a);
  }

  return {
    draw(target: CanvasRenderingContext2D, x: number, y: number, unit: number, ...drives: Drives) {
      const now = performance.now();
      if (now - last >= 32) {
        last = now;
        field.update(...drives);
        raster();
      }
      if (right <= left || bottom <= top) return;
      const ux = width * unit / tw, uy = height * unit / th;
      target.drawImage(tile, left, top, right - left, bottom - top,
        x + left * ux, y + top * uy, (right - left) * ux, (bottom - top) * uy);
    },
    dispose() {},
  };
}
