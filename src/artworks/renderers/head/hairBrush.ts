import type { HairMotion } from '../../types';
import { headStrides as S, headPivot } from './geometry.ts';
import {portraitScale} from './portraitLens.ts';

export type HairBrushFiber = { first: number; last: number; u: number; channel: number };
export type HairBrushHit = { channel: number; u: number; strength: number };
type Ray = { x: number; y: number; depth: number; radius: number; cy: number; sy: number; cp: number; sp: number; perspective?:boolean };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export function pickHairBrush(vertices: Float32Array, fibers: readonly HairBrushFiber[], ray: Ray): HairBrushHit | null {
  let hit: HairBrushHit | null = null, best = ray.radius * ray.radius;
  for (const { first, last, u, channel } of fibers) {
    const stride = (channel % 3 === 0 ? 5 : 4) * S;
    const tail = first + Math.floor((last - first) / (2 * stride)) * stride;
    for (let j = 0; j < 2; j++) {
      const a = j ? tail : first, b = j ? last : tail;
      const az = vertices[a + 2] - headPivot.z, bz = vertices[b + 2] - headPivot.z;
      const ad = ray.cy * az - ray.sy * vertices[a], bd = ray.cy * bz - ray.sy * vertices[b];
      const fa=ray.perspective?portraitScale(ray.cp*ad+ray.sp*(vertices[a+1]-headPivot.y)):1;
      const fb=ray.perspective?portraitScale(ray.cp*bd+ray.sp*(vertices[b+1]-headPivot.y)):1;
      const ax = (ray.cy*vertices[a]+ray.sy*az)*fa, bx = (ray.cy*vertices[b]+ray.sy*bz)*fb;
      if (ray.x < Math.min(ax, bx) - ray.radius || ray.x > Math.max(ax, bx) + ray.radius) continue;
      const ay = (ray.cp*(vertices[a+1]-headPivot.y)-ray.sp*ad)*fa;
      const by = (ray.cp*(vertices[b+1]-headPivot.y)-ray.sp*bd)*fb;
      if (ray.y < Math.min(ay, by) - ray.radius || ray.y > Math.max(ay, by) + ray.radius) continue;
      const dx = bx - ax, dy = by - ay;
      const t = clamp(((ray.x - ax) * dx + (ray.y - ay) * dy) / Math.max(1e-8, dx * dx + dy * dy), 0, 1);
      const y = vertices[a + 1] + t * (vertices[b + 1] - vertices[a + 1]) - headPivot.y;
      const depth = ray.cp * (ad + t * (bd - ad)) + ray.sp * y;
      if (depth < ray.depth - 0.022) continue;
      const d = (ax + t * dx - ray.x) ** 2 + (ay + t * dy - ray.y) ** 2;
      if (d >= best) continue;
      best = d;
      hit = { channel, u, strength: (1 - Math.sqrt(d) / ray.radius) ** 1.22 };
    }
  }
  return hit;
}

// Every region settles independently: left/right brow, upper and lower lashes.
export function makeHairBrush() {
  const state: HairMotion[] = Array.from({ length: 6 }, () => ({ u: 0, bend: 0 }));
  let previous: HairBrushHit | null = null;
  function reset() { for (const item of state) item.bend = 0; previous = null; }
  function step(hit: HairBrushHit | null, dt: number, dy: number) {
    const secs = clamp(dt, 0, 0.05);
    for (let c = 0; c < state.length; c++) {
      const s = state[c], active = hit?.channel === c ? hit : null;
      if (active) {
        const moving = previous?.channel === c && secs ? clamp((active.u - previous.u) / secs, -2, 2) : 0;
        const intent = clamp(-0.68 + 0.39 * dy + 0.14 * moving, -1.36, 1.18);
        const goal = (c % 3 === 2 ? 0.040 : 0.069) * active.strength * intent;
        s.u = Math.abs(s.bend) < 0.006 ? active.u : s.u + (active.u - s.u) * (1 - Math.exp(-22 * secs));
        s.bend += (goal - s.bend) * (1 - Math.exp(-21 * secs));
      } else s.bend *= Math.exp(-12 * secs);
    }
    previous = hit;
    return state;
  }
  return { step, reset };
}

export const localHairBend = (u: number, motion: HairMotion | undefined, width: number) =>
  motion ? motion.bend * Math.exp(-(((u - motion.u) / width) ** 2)) : 0;
