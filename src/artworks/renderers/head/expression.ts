import type { FacialPose } from '../../types';
import { attachFeatures } from './features.ts';
import { nasalInfluence } from '../nasalAnatomy.ts';
import { ramp, skinProfile } from '../skin/anatomy.ts';
import { headStrides as S, type headSurface, updateNormals } from './geometry.ts';
import { margin } from './openings.ts';
import { cheekCompartments, tissueOutsideFeatures } from './softTissue.ts';
import { jawKinematics, CONDYLE_Y, CONDYLE_Z } from './jawMotion.ts';

const bell = (x: number) => Math.exp(-x * x);
type Mesh = ReturnType<typeof headSurface>;

// Bake muscle fields and fascial anchors once. Contact is evaluated after
// active contraction, so releasing a pinch doesn't cancel a blink or smile.
export function bindExpression(skin: Mesh, initial?: FacialPose) {
  const { mesh, update, pockets, fuzz, smoothEyeReturns, smoothPerioralNormals, glassOffset, opticalIndices } = attachFeatures(
    skin,
    initial,
  );
  const { vertices: v, indices } = mesh,
    rest = skin.vertices;
  function weights() {
    const active = [];
    for (let i = 0; i < rest.length; i += S) {
      const y = rest[i + 1],
        z = rest[i + 2],
        u = rest[i + 10],
        b = rest[i + 11],
        a = Math.abs(u);
      const front = ramp(0.26, 0.61, rest[i + 6]);
      const upperLipAnchor=front*.66*bell((b-3.17)/.43)*bell(a/1.60);
      const jaw = ramp(2.16,4.13,y)*ramp(-2.02,1.73,z)*(1-upperLipAnchor);
      if (!jaw && (!front || b < -2.14 || a > 4)) continue;
      const pad = skinProfile(u, b);
      const moving = cheekCompartments(u, b);
      const free = front * tissueOutsideFeatures(u, b);
      const field = (x: number, y: number, w: number, h: number) => front * bell((a - x) / w) * bell((b - y) / h);
      const nasal = front > 0.75 ? nasalInfluence(u / 1.31, b) : [];
      active.push({
        i,
        jaw,
        front,
        side: u < 0 ? 1 : 0,
        sign: u < 0 ? -1 : 1,
        nasal,
        tether: front * (1 - 0.63 * pad.attachments),
        malarPad: free * moving.malar,
        cheekPad: free * moving.buccal,
        deepJaw: free * moving.masseter,
        chinPad: free * moving.chin,
        glide: free * (0.26 * moving.malar + 0.43 * moving.buccal) * (1 - 0.6 * moving.tether),
        pressureYield: 0.86 + free * (0.26 * moving.buccal + 0.12 * moving.malar -
          0.18 * moving.zygoma - 0.13 * moving.tether),
        wing: field(0.68, 2.02, 0.35, 0.32),
        frontalis: field(1.9, -1.17, 1.53, 0.62),
        corrugator: field(0.83, -0.87, 0.55, 0.31),
        browPad: field(1.89, -1.06, 1.16, 0.33),
        browSkin: field(1.98, -1.36, 1.27, 0.47),
        oculi: field(2, 0.17, 1.18, 0.83),
        zygomatic: field(2.06, 2.25 - 0.71 * (a - 2.06), 0.84, 0.73),
        levator: field(1.16, 2.56, 0.46, 0.57),
        corner: field(1.56, 3.61, 0.54, 0.42),
        depressor: field(1.12, 4.27, 0.64, 0.52),
        mentalis: front * pad.chin,
        buccinator: b > 0 ? front * pad.buccal : 0,
        masseter: front * pad.masseter,
      });
    }

    return active;
  }
  const active = weights();
  let posed = false;
  function apply(p?: FacialPose, details = true) {
    if (!p) {
      if (!posed) return false;
      v.set(rest);
      posed = false;
      return true;
    }
    const { mouth: m, cheek } = p;
    const jaw = m.jaw ?? m.open;
    const motion=jawKinematics(jaw),cs=motion.cos,sn=motion.sin;
    for (const w of active) {
      const { i, side, sign } = w;
      const u = rest[i + 10],
        b = rest[i + 11];
      const eye = p.eyes[side],
        lift = p.cheekLift?.[side] ?? 0;
      const lid = p.lids[side],
        brow = eye.brow;
      const rise = lift + 0.024 * lid;
      // Bilateral condyles at y=1.16 and z=-0.66. Add a small
      // anterior slide to the hinge as the lower arch opens.
      const ry = rest[i + 1] - CONDYLE_Y,
        rz = rest[i + 2] - CONDYLE_Z;
      let y = rest[i + 1] + w.jaw * ((cs - 1) * ry + sn * rz + motion.slideY);
      let z = rest[i + 2] + w.jaw * ((cs - 1) * rz - sn * ry + motion.slideZ);
      let x = rest[i];
      const groomLift = Math.max(-0.13, Math.min(0.13, brow));
      // Follow the lifted pad with a smaller, broader tug on the skin
      // above it. Do not feed this localized motion into the eyelids.
      const aboveBrow = ramp(-0.70, -1.12, b);
      y += 0.20 * groomLift * aboveBrow * w.browSkin;
      z += -0.17 * groomLift * w.browPad + 0.08 * lid * groomLift * w.corrugator;
      x -= sign * 0.09 * Math.max(0, groomLift) * aboveBrow * w.browPad;
      y +=
        brow * 0.86 * w.frontalis +
        w.corrugator * 0.027 * lid -
        rise * (w.oculi + 0.75 * w.zygomatic + 0.49 * w.levator);
      x +=
        sign *
        (rise * (0.36 * w.zygomatic + 0.42 * w.corner) -
          0.023 * lid * w.corrugator -
          m.open * (.087*w.buccinator+.133*w.corner) +
          p.wings[side] * 0.04 * w.wing);
      // Lower-lip depressors and the buccinator stretch as the mandible
      // drops. The upper lip remains attached to the maxilla.
      y += m.open*(.071*w.depressor-.018*w.mentalis+.068*w.buccinator+.088*w.corner+.012*w.levator);
      z +=
        0.056 * p.wings[side] * w.wing +
        rise * (0.4 * w.zygomatic + 0.197 * w.oculi) +
        jaw * (-.019*w.masseter-.059*w.buccinator+.023*w.mentalis-.018*w.levator-.020*w.corner);
      // Fat glides over the masseter while the zygomatic ligament
      // holds the cheek crest. Use the same pose and contact springs.
      y -= rise * (0.24 * w.malarPad + 0.11 * w.cheekPad);
      x += sign * (0.15 * rise * w.malarPad + -.022 * jaw * w.deepJaw);
      z += rise * (0.52 * w.malarPad + 0.19 * w.cheekPad) +
        jaw * (-.026*w.deepJaw-.059*w.cheekPad+.019*w.chinPad);
      if (p.nasalDrive)
        for (const f of w.nasal) {
          const q = p.nasalDrive[f.index];
          x += f.x * q;
          y += f.y * q;
          z += f.z * q;
        }
      if (cheek.depth > 0.0001 && w.front) {
        const dx = u - cheek.x,
          dy = b - cheek.y;
        const r2 = (dx / cheek.width) ** 2 + (dy / cheek.height) ** 2;
        if (r2 < 12) {
          const core = Math.exp(-r2);
          const spread = Math.exp(-0.36 * r2);
          const near = core * w.tether * w.pressureYield;
          // A broader, smaller displacement carries the mobile cheek
          // pad. The ligament and orbital margin retain their anchors.
          const glide = w.glide * (spread - core) * (1 - 0.68 * cheek.pinch);
          const along = dx * Math.cos(cheek.angle) + dy * Math.sin(cheek.angle);
          const grip = cheek.pinch * along * 0.48;
          x += near * (cheek.sx - grip * Math.cos(cheek.angle)) + glide * cheek.sx;
          y += near * (cheek.sy - grip * Math.sin(cheek.angle)) + glide * cheek.sy;
          z += cheek.depth * (0.44 * w.tether * w.pressureYield * spread - (1.44 - 1.85 * cheek.pinch) * near);
        }
      }
      if (eye.contact && w.front && b > -1.9 && b < 0.78 && Math.abs(u) > 0.38) {
        const touch = eye.contact;
        const weight = w.front * bell((x - touch.x) / 0.32) * bell((y - touch.y) / 0.27) *
          ramp(0.38, 0.72, Math.abs(u)) * ramp(-1.9, -1.24, b) * ramp(0.78, 0.45, b);
        x += touch.sx * weight;
        y += touch.sy * weight;
        z -= touch.depth * weight;
      }
      // Keep interior picking/control samples aligned with their return
      // surfaces. They are excluded from the skin triangle stream.
      if (pockets.hidden[i / S]) {
        if (b < 1) {
          const t = Math.min(1, Math.max(-1, (Math.abs(u) - eye.cx) / eye.half));
          const dist = Math.min(b - eye.upper(t), eye.lower(t) - b);
          z = margin(eye, t, false)[2] + 0.052 - 0.56 * ramp(0, 0.13, dist);
        } else if (b < 2.57) {
          z -= 0.68 * ramp(1, 0.24, p.aperture(u, b));
        } else {
          const k = Math.min(m.top.length - 1, Math.max(0, Math.floor(((u + 2) * m.top.length) / 4)));
          z -= 1.28 * ramp(0, 0.14, Math.min(b - m.top[k], m.bottom[k] - b));
        }
      }
      v[i] = Math.abs(x) < 1e-8 ? 0 : x;
      v[i + 1] = y;
      v[i + 2] = z;
    }
    update(p);
    updateNormals(v, opticalIndices, glassOffset);
    smoothEyeReturns(p);
    smoothPerioralNormals(p);
    if (details) fuzz();
    if (!mesh.bind) {
      mesh.bind = new Float32Array((v.length / S) * 3);
      for (let i = 0, j = 0; i < v.length; i += S, j += 3) {
        mesh.bind[j] = v[i];
        mesh.bind[j + 1] = v[i + 1];
        mesh.bind[j + 2] = v[i + 2];
      }
    }
    posed = true;
    return true;
  }
  return { apply, rest, mesh, pockets };
}
