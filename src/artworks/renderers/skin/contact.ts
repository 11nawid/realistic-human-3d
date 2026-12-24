import { ramp, skinMask, skinProfile } from './anatomy.ts';

const cap = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

export function contactPatch() {
  const pose = { x: 0, y: 0, depth: 0, sx: 0, sy: 0, width: 0.40, height: 0.45,
    pinch: 0, angle: 0, span: 0.28 };
  let held = false, elapsed = 0, creep = 0, velocity = 0, previousX = 0, previousY = 0;
  let shearX = 0, shearY = 0;
  return {
    pose,
    start(x: number, y: number) {
      // A new region cannot inherit pressure from the other side of the face.
      if (Math.hypot(pose.x - x, pose.y - y) > 0.48) {
        pose.depth = pose.sx = pose.sy = pose.pinch = creep = velocity = shearX = shearY = 0;
      }
      elapsed = 0;
      pose.x = previousX = x;
      pose.y = previousY = y;
      held = true;
    },
    end() { held = false; },
    step(dt: number, x: number, y: number, nose: boolean,
      force?: number, pinch = false, partner?: { x: number; y: number }) {
      dt = cap(dt, 0, 0.05);
      if (held) elapsed += dt;
      const skin = skinProfile(pose.x, pose.y);
      const pin = skinMask(pose.x, pose.y, nose);
      const clearance = held ? ramp(0.10, 0.61, skinMask(x, y, nose)) : 0;
      const pair = partner && Math.sign(x) === Math.sign(partner.x) && skinMask(partner.x, partner.y, nose) > 0.6 &&
        Math.hypot(x - partner.x, y - partner.y) < 1.45;
      const pinching = held && clearance > 0.4 && (pinch || pair);
      const filter = 1 - Math.exp(-dt * 16);
      if (pair && partner && pinching) {
        const midX = (x + partner.x) * 0.5, midY = (y + partner.y) * 0.5;
        // Track the two touched locations as a pair only on contactable skin.
        if (skinMask(midX, midY, nose) > 0.64) {
          pose.x += (midX - pose.x) * filter;
          pose.y += (midY - pose.y) * filter;
        }
        const angle = Math.atan2(y - partner.y, x - partner.x);
        pose.angle += Math.atan2(Math.sin(angle - pose.angle), Math.cos(angle - pose.angle)) * filter;
        pose.span += (cap(0.5 * Math.hypot(x - partner.x, y - partner.y), 0.16, 0.65) - pose.span) * filter;
      } else {
        pose.angle += (skin.fiberAngle * 0.7 - pose.angle) * filter;
        pose.span += (0.29 - pose.span) * filter;
      }
      pose.pinch += ((pinching ? 1 : 0) - pose.pinch) * (1 - Math.exp(-dt * (held ? 12 : 6)));
      const applied = force === undefined ? 0.19 + 0.81 * ramp(0.07, 0.69, elapsed) : cap(force, 0, 1);
      const load = held ? ramp(0, 0.072, elapsed) * applied * clearance : 0;
      const speed = Math.hypot(x - previousX, y - previousY) / Math.max(dt, 0.001);
      // The superficial layer carries shear; a slower fat response carries creep.
      // The rest thickness and anchored fascia cap indentation over bone.
      const compliant = (0.059 + 0.153 * skin.fat) * (1 - 0.58 * skin.attachments) * pin;
      const stiffness = 93 + 120 * skin.attachments;
      creep += (load * 0.23 - creep) * (1 - Math.exp(-dt * (load > creep ? 4.9 : 2.65)));
      const target = compliant * (0.80 * load + creep) * (1 - 0.13 * pose.pinch);
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
      for (let i = 0; i < n; i++) {
        const resistance = (1 + 4.7 * pose.depth ** 2 / Math.max(0.035, compliant * compliant * 3));
        velocity += (stiffness * (target - pose.depth) * resistance -
          (20 + 7 * skin.attachments) * velocity) * h;
        pose.depth = cap(pose.depth + velocity * h, 0, 0.213);
      }
      const width = 0.31 + 0.17 * skin.fat + 0.065 * load;
      pose.width += (width - pose.width) * filter;
      pose.height += ((width + 0.055) * (1 - 0.20 * skin.attachments) - pose.height) * filter;
      const friction = (0.86 - 0.53 * skin.attachments) * clearance * (0.88 + 0.23 * applied) /
        (1 + 0.022 * Math.min(14, speed));
      const max = 0.077 + 0.10 * skin.fat;
      const dx = x - pose.x, dy = y - pose.y;
      const c = Math.cos(skin.fiberAngle), s = Math.sin(skin.fiberAngle);
      const along = cap((dx * c + dy * s) * friction * 0.81, -max, max);
      const across = cap((dy * c - dx * s) * friction, -max, max);
      const slip = ramp(0.19, 0.45, Math.hypot(dx, dy));
      if (held && !pinching && slip > 0 && clearance > 0.65) {
        const mx = cap(x - previousX, -0.10, 0.10) * (0.22 + 0.64 * slip);
        const my = cap(y - previousY, -0.10, 0.10) * (0.22 + 0.64 * slip);
        if (skinMask(pose.x + mx, pose.y + my, nose) > 0.62 &&
            skinMask(pose.x + mx * 0.5, pose.y + my * 0.5, nose) > 0.62) {
          pose.x += mx;
          pose.y += my;
        }
      }
      previousX = x;
      previousY = y;
      const grip = held && !pair ? 1 - pose.pinch * 0.54 : 0;
      const shearFollow = 1 - Math.exp(-dt * (held ? 25 : 10));
      shearX += ((along * c - across * s) * grip - shearX) * shearFollow;
      shearY += ((along * s + across * c) * grip - shearY) * shearFollow;
      const recovery = 1 - Math.exp(-dt * (held ? 23 : 10));
      pose.sx += (shearX - pose.sx) * recovery;
      pose.sy += (shearY - pose.sy) * recovery;
      return pose;
    },
  };
}
