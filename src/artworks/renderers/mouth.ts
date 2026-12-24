import { dentalSurface } from './dentition.ts';
import { clamp, lerp, smoothstep as smooth } from '../math.ts';

type Mode = 'rest' | 'upper' | 'lower' | 'open' | 'tongue';
const bell = (v: number) => Math.exp(-v * v);
// Rear surfaces remain in head space behind the moving dental arches.
// Bake the fine relief once so it stays stable as the jaw and tongue move.
function oralBackdrop(w: number, h: number, d: number, noise: (x: number, y: number) => number) {
  const light = new Float32Array(w * h);
  for (let i = 0; i < w; i++) {
    const x = i / d - 2,
      a = Math.abs(x + 0.027);
    for (let j = 0; j < h; j++) {
      const y = j / d + 2.75;
      if (y < 3 || y > 5 || a > 1.7) continue;
      const small = noise(x * 43, y * 54) - 0.5,
        broad = noise(x * 9, y * 12) - 0.5;
      const depth = y - 3.535 - 0.158 * a * a + 0.015 * broad;
      const vault = bell((depth - 0.047) / 0.142) * bell(a / 0.85);
      const folds = bell((depth - 0.04) / 0.105) * Math.sin(77 * depth + 2 * broad + 5 * a);
      const palate = vault * (23 + 4 * folds + 6 * bell(a / 0.052));
      const arch = a - 0.239 - 0.88 * (y - 3.69) + 0.013 * broad;
      const pillars =
        bell((y - 3.84) / 0.255) * (24 * bell(arch / 0.076) + 12 * bell((arch - 0.163) / 0.093));
      const uvula = bell((x + 0.025 + 0.14 * (y - 3.69)) / 0.079) * bell((y - 3.672) / 0.114);
      const recess = bell(a / 0.36) * bell((y - 3.87) / 0.194);
      const lining = a - 1.063 + 0.132 * Math.sin(6 * y + 0.5 * x) + 0.035 * broad;
      const cheek = bell((y - 3.9) / 0.49) * (21 * bell(lining / 0.18) + 11 * bell((lining + 0.17) / 0.063));
      const scatter = bell((y - 4.15) / 0.26) * bell((a - 0.84) / 0.25);
      light[j * w + i] = Math.max(
        1,
        7 + palate + pillars + 26 * uvula - 7 * recess + cheek + 13 * scatter + 3 * small + 4 * broad,
      );
    }
  }
  return light;
}
export function mouthLayers(d: number, faceTop: number, noise: (x: number, y: number) => number, rigOnly = false) {
  const w = 4 * d,
    h = 2.75 * d;
  const skin = new Float32Array(w * h),
    coverage = new Float32Array(w * h),
    moisture = new Float32Array(w * h);
  const top = new Float32Array(w),
    bottom = new Float32Array(w);
  const frame = new ImageData(w, h),
    pixels = frame.data;
  const dental = dentalSurface(d, w, h);
  const posterior = rigOnly ? new Float32Array() : oralBackdrop(w, h, d, noise);
  const targets = new Uint8Array(w * h);
  const pose = {
    lift: new Float32Array(w), drop: new Float32Array(w), top: new Float32Array(w), bottom: new Float32Array(w),
    open: 0, reach: 0, turn: 0, curl: 0, jaw: 0, arches: dental.grids,
  };
  const modes: Mode[] = ['rest', 'upper', 'lower', 'open', 'tongue'];
  let mode: Mode = 'rest',
    originY = 0;
  let upperPull = 0,
    lowerPull = 0,
    open = 0,
    view = 0,
    reach = 0,
    turn = 0,
    curl = 0,
    attention = 0,
    leftLoad = 0,
    rightLoad = 0;
  // Two cascaded filters ease into a pull and decelerate on release.
  const muscle = new Float64Array(8);
  function reset() {
    muscle.fill(0);
    mode = 'rest';
    upperPull = lowerPull = open = view = reach = turn = curl = attention = leftLoad = rightLoad = 0;
  }
  function hit(x: number, y: number): Mode {
    const i = Math.round((x + 2) * d),
      j = Math.round((y - 2.75) * d);
    if (rigOnly && i >= 0 && i < w && Math.abs(x)<1.64) {
      const upper=pose.top[i],lower=pose.bottom[i];
      if(open>0.35 && y>3.86 && y<lower && Math.abs(x)<1.09) return 'tongue';
      if(y>=upper && y<=lower) return 'open';
      const span=Math.max(0,1-(x/1.605)**2)**0.72;
      if(y<upper && y>=upper-0.12-0.34*span) return 'upper';
      if(y>lower && y<=lower+0.105+0.57*span) return 'lower';
      return 'rest';
    }
    return i >= 0 && i < w && j >= 0 && j < h ? modes[targets[j * w + i]] : 'rest';
  }
  function click(x: number, y: number) {
    const target = hit(x, y);
    if (mode === 'tongue') {
      mode = 'open';

      originY = y;
      return true;
    } else if (mode === 'upper' || mode === 'lower') mode = 'rest';
    else if (mode === 'open') mode = target === 'tongue' ? 'tongue' : 'rest';
    else if (target !== 'rest') mode = target;
    else return false;

    originY = y;
    return true;
  }
  function update(x: number, y: number, dt: number, still: boolean) {
    const target = hit(x, y);
    const follow = still ? 1 : 1 - Math.exp(-dt * 18);
    const ease = (index: number, previous: number, desired: number) => {
      muscle[index] = lerp(muscle[index], desired, follow);
      return lerp(previous, muscle[index], follow);
    };
    const dx = clamp(x / 1.18, -1, 1),
      dy = y - originY;
    const inspecting = mode === 'open' || mode === 'tongue';
    open = ease(0, open, Number(inspecting));
    upperPull = ease(1, upperPull, mode === 'upper' ? clamp((rigOnly ? 0.44 : 0.79) - dy, 0.25, 1) : 0);
    lowerPull = ease(2, lowerPull, mode === 'lower' ? clamp(0.78 + dy, 0.25, 1) : 0);
    // Smooth both sides separately so crossing the center never triggers a full pull.
    if (mode !== 'tongue') {
      leftLoad = ease(3, leftLoad, mode === 'rest' ? 0 : smooth(0.03, 0.54, -dx));
      rightLoad = ease(4, rightLoad, mode === 'rest' ? 0 : smooth(0.03, 0.54, dx));
    }
    view = lerp(view, mode === 'tongue' ? view : mode === 'rest' ? 0 : dx, follow);
    turn = ease(5, turn, mode === 'tongue' ? dx : 0);
    reach = ease(6, reach, mode === 'tongue' ? clamp(0.32 + dy, 0, 1) : 0);
    curl = ease(7, curl, mode === 'tongue' ? clamp(-dy * 1.7, 0, 1) : 0);
    attention = lerp(
      attention,
      !still && mode === 'rest' && target !== 'rest' ? clamp(x / 1.35, -1, 1) : 0,
      follow,
    );
    if (mode === 'tongue')
      return 'Down to extend · Up to curl · Left or right to turn · Click to return · Esc to close';
    if (mode === 'open')
      return 'Move sideways to lift the lip · Click tongue to control it · Click elsewhere to close';
    if (mode !== 'rest')
      return 'Move vertically to adjust the lip · Move sideways to look around · Click or Esc to release';
    if (target === 'open') return 'Click teeth to open the mouth';
    return target === 'rest' ? '' : 'Click to inspect the ' + target + ' lip';
  }
  function draw(plate: HTMLCanvasElement, breath: number, settle: number, time: number, gaze: number,
    nasalTension?: readonly [number, number], head = false) {
    const drift = Math.sin(time * 1.12 + 0.38 * Math.sin(time * 0.89));
    const upperAmount = upperPull,
      lowerAmount = lowerPull,
      focus = view,
      hover = attention;
    const tipY = 4.46 + 0.55 * open + 0.193 * reach - 0.68 * curl;
    const jawOpen = open * (1 - 0.35 * reach - 0.2 * curl);
    pose.open = jawOpen;
    pose.reach = reach;
    pose.turn = turn;
    pose.curl = curl;
    const breathJaw=head ? (.012+.020*smooth(-.28,.90,drift))*(1-Math.max(open,upperAmount,lowerAmount))*(1-.90*settle) : 0;
    pose.jaw = jawOpen + 0.31 * lowerAmount + breathJaw;
    if (!head) dental.draw(pose.jaw);
    const rootY = 3.52 + 0.335 * jawOpen;
    const mid = (tipY + rootY) * 0.5;
    const radius = (tipY - rootY) * 0.5;
    const sample = (field: Float32Array, i: number, y: number) => {
      const row = Math.floor(y),
        k = row * w + i;
      return lerp(field[k], field[k + w], y - row);
    };
    for (let i = 0; i < w; i++) {
      const x = i / d - 2,
        a = Math.abs(x),
        strength = smooth(1.94, 1.34, a);
      // The cursor is in screen coordinates. Fade pulls across the midline,
      // keeping the far side on its independent resting animation.
      const sideWeight = (position: number) =>
        lerp(1, smooth(-0.22, 0.91, x * Math.sign(position)), smooth(0.035, 0.39, Math.abs(position)));
      const local = 1 - leftLoad * smooth(-0.99, 0.47, x) - rightLoad * smooth(-0.99, 0.47, -x);
      const upperPull = upperAmount * local,
        lowerPull = lowerAmount * (1 - leftLoad * smooth(-1.21, 0.78, x) - rightLoad * smooth(-1.21, 0.78, -x));
      const view = -focus * sideWeight(focus);
      const attention = hover * sideWeight(hover);
      const active = Math.max(open, upperPull, lowerPull);
      const relax = 1 - active;
      // Subtle breathing and speech-ready resting part: occasionally reveal
      // a narrow natural slit instead of permanently pursing the lips.
      const easeBreath=head ? .016+.049*smooth(-.25,.90,drift) : 0;
      const part=(.47*breath+.006*drift+easeBreath)*relax;
      // At rest the lips can part with a small mandibular release, like
      // the reference portrait, then seal briefly between breaths.
      const restingSeal=head ? .46 + .22*Math.sin(time*.69+.29*Math.sin(time*.44)) : 0;
      const close = Math.max(settle,restingSeal) * relax;
      const center = bell(1.15 * x),
        shape = Math.max(0, 1 - (x / 1.605) ** 2) ** 0.72;
      const corner =
        strength *
        (1 - center) *
        (0.009 * Math.sin(time * 1.42 + 1.2 * x) + 0.01 * x * close - 0.052 * attention * x);
      const gap = bottom[i] - top[i];
      const opening = Math.max(-gap, 1.27 * d * center * part * (1 - close) - gap * close);
      const arch = shape ** (1.32 - 0.457 * Math.abs(view)) * (1 - 0.084 * view * x);
      const base =
        d * corner +
        d * close * center * (0.021 - 0.006 * bell((x + 0.05) / 0.24) + 0.006 * Math.sin(x * 12)) +
        0.011 * d * active * shape * bell(x / 0.31) -
        d * upperPull * (0.215 * strength * (1 - center) + 0.098 * center) -
        d * open * 0.075 * strength * (1 - center);
      const lift =
        base -
        0.25 * opening -
        d * arch * ((0.34 + 0.113 * (1 - center)) * open + 0.393 * upperPull + 0.018 * lowerPull);
      const liftAtRest = Math.max(0.187 * d - top[i], lift);
      const dropAtRest =
        -0.061 * d * relax * (1 - close) * bell((x / 0.736) ** 2) +
        base -
        d * active * 0.059 * bell(x / 0.46) +
        d * active * 0.014 * bell((a - 0.68) / 0.47) +
        0.75 * opening +
        d * arch * (0.849 * open + 0.171 * upperPull + (0.781 - 0.211 * (leftLoad + rightLoad)) * lowerPull);
      // Bring the commissures inward as the jaw drops. The upper and lower
      // margins meet tangentially at each side of the aperture.
      const halfWidth = 1.346 + 0.078 * reach - 0.074 * view * x;
      const lateral = Math.abs((x - 0.023) / halfWidth);
      const span = Math.max(0, 1 - lateral * lateral);
      const cornerY = 3.65 + 0.043 * x + 0.023 * Math.sin(4 * x + 0.5);
      const upperY =
        cornerY - 0.093 * Math.max(0, -view*x) * span -
        span ** 0.59 *
          // A relaxed Cupid's bow belongs to the outer lip, not the
          // fully opened inner margin. Stretch that fold into a soft arch.
          (0.58 - 0.014 * bell((x + 0.03) / 0.26) + 0.018 * bell((a - 0.37) / 0.38) + 0.035 * x);
      const lowerY =
        cornerY +
        span ** 0.67 * (1.028 - 0.252 * reach - 0.174 * curl + 0.033 * bell((a - 0.41) / 0.24) - 0.047 * x);
      const taper = smooth(1.91, halfWidth, a);
      const [leftNasal, rightNasal] = nasalTension ?? [0, 0];
      const alarCoupling = d * 0.045 * (leftNasal * bell((x + 0.46) / 0.42) +
        rightNasal * bell((x - 0.46) / 0.42));
      const raise = lerp(liftAtRest, (upperY - 2.75) * d - top[i], open * taper) - alarCoupling;
      // Spread tension through the lip pad while leaving the opposite corner at rest.
      const tension = lowerAmount * (leftLoad + rightLoad);
      const relaxedDrop = dropAtRest + d * tension * shape * (0.119 * bell((x - 0.33 * (leftLoad-rightLoad)) / 0.65) - 0.086 * local);
      const drop = lerp(relaxedDrop, (lowerY - 2.75) * d - bottom[i], open * taper);
      const upper = top[i] + raise,
        lower = bottom[i] + drop;
      pose.lift[i] = raise / d;
      pose.drop[i] = drop / d;
      pose.top[i] = upper / d + 2.75;
      pose.bottom[i] = lower / d + 2.75;
      if(head) continue;
      const fade = lerp(
        smooth(1.035, 0.925, Math.abs((x - 0.028) / 1.64)),
        smooth(1.012, 0.978, lateral),
        open,
      );
      const column = clamp(
        i + ((open * d * 0.243 * x) / halfWidth) * smooth(1.98, halfWidth, a),
        0,
        w - 1.01,
      );
      const ix = Math.floor(column),
        mix = column - ix;
      const spec =
        (0.25 * drift + 0.19 * gaze * sideWeight(gaze) + 0.26 * close + 0.38 * attention) *
          Math.sin(8 * x + 1.8 * drift) +
        breath * 2;
      const pull = lowerPull * arch;
      const tissueDepth = 0.52 + 0.21 * shape;
      const reflected = 0.68 + 0.32 * smooth(-1.3, 0.9, x);
      const ambient = (0.54 + 0.46 * smooth(-2.5, 1.55, x - 0.15)) * (0.48 + 0.52 * bell(a / 3.6));
      for (let j = 0; j < h; j++) {
        const k = j * w + i,
          y = j / d + 2.75;
        const isUpper = j < (upper + lower) * 0.5;
        const shift = isUpper
          ? raise * (1 - (1 - clamp(j / upper, 0, 1)) ** 2)
          : drop *
            (1 - clamp((j - lower) / (h - 1 - lower), 0, 1) ** 2) *
            (1 - 0.56 * pull * smooth(0.065, tissueDepth, (j - lower) / d));
        const source = clamp(j - shift, 0, h - 1.001);
        let light =
          lerp(sample(skin, ix, source), sample(skin, ix + 1, source), mix) +
          spec * sample(moisture, ix, source);
        const roll = Math.min(Math.abs(j - upper), Math.abs(j - lower)) / d;
        if (open > 0.001) {
          const outer = a - halfWidth;
          const cy = y - cornerY;
          const fold = cy + 0.29 * outer;
          const cheek = outer - 0.128 - 0.34 * cy;
          const compression = bell(outer / 0.186) * bell(fold / 0.108);
          const cheekFold = bell(cy / 0.51) * bell(cheek / 0.046);
          const pad = bell((outer - 0.089) / 0.151) * bell((cy - 0.109) / 0.091);
          const lipEdge = bell((roll - 0.08) / 0.104) * smooth(1.11, 0.88, lateral);
          const tension = bell((y - 4.995) / 0.23) * bell(x / 0.9);
          light +=
            open *
            (lipEdge * (isUpper ? -4 : 5 + 8 * reflected) -
              27 * compression +
              14 * pad -
              8 * cheekFold +
              6 * bell((cheek - 0.086) / 0.088) * bell(cy / 0.42) -
              9 * tension);
          if (roll < 0.38 && lateral < 1.04) {
            const distance = roll / (0.26 + 0.13 * center);
            const fibers = noise(x * 29 + distance * x * 2.7, roll * 13);
            const glint = bell((roll - 0.121 - 0.038 * Math.sin(7 * x)) / 0.056);
            light +=
              open *
              smooth(0.38, 0.22, roll) *
              (-12 * bell(roll / 0.046) +
                6 * (fibers - 0.5) +
                glint * (isUpper ? 13 : 29) * smooth(0.51, 0.94, fibers));
          }
        }
        // Roll the wet inner rim forward while the chin stays anchored.
        if (!isUpper && j >= lower && j - lower < d * tissueDepth) {
          const edge = (j - lower) / d;
          const tension = pull + 0.44 * open * shape;
          const surface = sample(moisture, i, source);
          const rim = bell((edge - 0.048 - 0.011 * Math.sin(12 * x)) / 0.035);
          const fold = bell((edge - 0.133) / 0.09);
          light +=
            reflected *
              tension *
              (rim * (11 + 0.82 * surface) + fold * 7 - 9 * bell((edge - 0.294) / 0.135)) -
            0.24 * tension * surface;
        }
        let target = 0,
          toothMask = 0;
        if (head && a < 1.66 && j >= upper && j < lower) {
          // The live 3D arches and tongue have their own depth and material.
          // Leave just the inner lining here, retaining the click targets.
          const rim = Math.min(j-upper,lower-j)/d;
          light = 13 + 34*bell(rim/0.055);
          target = rim < 0.038 && active > 0.1 ? (isUpper ? 1 : 2) : 3;
          if (open > 0.35 && y > 3.86 && a < 1.09) target = 4;
        } else if (!head && a < 1.66 && j > upper - 5 && j < lower + 4) {
          const depth = (j - upper) / d,
            clearance = (lower - j) / d;
          const opacity = fade * smooth(-0.024, 0.016, depth) * smooth(-0.008, 0.022, clearance);
          const grain = noise(x * 91, y * 97) - 0.5;
          // The tongue and inner cheek conceal the distal lower crowns.
          const rear = smooth(0.31, 0.97, dental.recession[k]) * smooth(3.52, 3.74, y);
          const tucked = lowerAmount * (leftLoad + rightLoad) * smooth(3.65, 3.91, y) * smooth(0.015, 0.086, clearance);
          toothMask = dental.alpha[k] * (1 - rear) * (1 - 0.87 * tucked);
          const teeth = dental.light[k] + grain * 7 + 5 * (noise(x * 37, y * 11) - 0.5);
          const bounce = (8 + 12 * bell((x - 0.19) / 0.81)) *
            smooth(0.003, 0.08, depth) * bell((clearance - 0.027) / 0.057);
          const wall = posterior[k] * (0.28 + 0.72 * active) + bounce;
          const rim = Math.min(depth, clearance);
          const seal = bell((rim - 0.036) / 0.02);
          const lining = (42 + 18 * seal + 11 * grain + 15 * bell((a - 0.68) / 0.33)) * (0.59 + 0.41 * shape);
          const film =
            bell((clearance - 0.019 - 0.004 * Math.sin(22 * x)) / 0.009) *
            (0.22 + 0.78 * noise(x * 17, y * 9)) *
            (27 + 71 * smooth(0.08, 0.4, grain));
          const lipOverhang = 0.166 + 0.060 * bell((x + 0.26) / 0.38);
          const shadow =
            (0.29 + 0.71 * smooth(-0.013, lipOverhang, depth)) *
            (0.35 + 0.65 * smooth(-0.005, 0.100 + 0.027 * bell((x - 0.14) / 0.48), clearance));
          const contact = smooth(9, 1, lower - upper);
          const interior =
            7 +
            ambient *
              (lerp(lerp(wall * (0.56 + 0.44 * shadow), teeth * shadow, toothMask),
                lining, active * smooth(0.089, 0.008, rim)) +
                film);
          light = lerp(light, interior, opacity * (1 - 0.69 * contact));
          light *= 1 - 0.49 * contact * fade * bell((j - (upper + lower) * 0.5) / (2.1 + 1.3 * center));
          if (opacity > 0.25 && lower - upper > 3)
            target = depth < 0.038 && active > 0.1 ? 1 : clearance < 0.038 && active > 0.1 ? 2 : 3;
        }
        if (
          !target &&
          a < 1.67 &&
          j >= upper - d * (0.12 + 0.34 * shape) &&
          j <= lower + d * (0.105 + 0.57 * shape)
        )
          target = isUpper ? 1 : 2;
        // One opaque surface morphs from dorsal to rolled. Its silhouette
        // crosses each tooth row only after clearing that row in depth.
        if (!head && open + lowerAmount > 0.1 && y > 3.16 && y < 5.46 && a < 1.68) {
          const t = clamp((y - rootY) / (tipY - rootY), 0, 1);
          const rolled = smooth(0.0, 0.98, curl);
          const height = smooth(4.52, 3.32, y);
          const tx = x - turn * lerp(0.043 + 0.665 * t * t, 0.665 * height, rolled);
          const width = lerp(
            1.121 - 0.192 * reach - 0.156 * t * reach + 0.038 * Math.sin(3.14 * t) + 0.011 * Math.sin(11 * t),
            1.042 - 0.481 * height,
            rolled,
          );
          const u = tx / width;
          const saddle =
            0.052 * bell((u + 0.044) / 0.23) - 0.072 * bell((Math.abs(u) - 0.48) / 0.263) + 0.03 * u;
          const v = lerp(
            (y - mid - saddle * (1 - reach) * smooth(4.47, 3.78, y)) / radius,
            (y - 4.012) / 0.719,
            rolled,
          );
          const groove = u + 0.029 * Math.sin(8 * t) + rolled * (0.135 * Math.sin(5 * v) + 0.14 * turn);
          const r =
            u * u +
            lerp(v < 0 ? v * v * (0.49 + 0.41 * jawOpen) : v * v * (0.64 + 0.36 * v), v * v, rolled) +
            0.067 * bell(groove / 0.195) * smooth(0.6, 1, v) * (1 - rolled);
          if (r < 2.04) {
            const front = smooth(0.004, 0.054, reach);
            const inside = smooth(upper, upper + 6, j) * smooth(lower, lower - 5, j);
            const overTop = smooth(0.051, 0.086, curl);
            const overBottom = front;
            const behindTongue =
              smooth(0.19, 0.64, dental.recession[k]) *
              smooth(3.59, 3.76, y);
            const inFront = Math.max(behindTongue, lerp(overTop, overBottom, smooth(3.63, 3.914, y)));
            const clip = lerp(inside, smooth(upper, upper + 6, j), front);
            const boundary = r + 0.018 * (noise(23 * tx, 37 * y) - 0.5);
            // Project the rounded underside below the dorsal surface and onto the lip.
            const thickness =
              front * smooth(0.06, 0.86, v) * (0.114 + 0.063 * reach) * (1 - 0.31 * Math.abs(u));
            const underside = boundary - thickness;
            const silhouette = smooth(1.022, 0.975, underside);
            const visible =
              clip * silhouette * (1 - toothMask * (1 - inFront)) * smooth(0.1, 0.32, open + lowerAmount);
            const contact = bell((underside - 1.046) / 0.217);
            light *= 1 - 0.29 * contact * clip * inFront;
            if (visible > 0.001) {
              const texture = noise(u * 62 + v * 3, v * 56);
              const papilla = noise(u * 36 + texture, v * 39);
              const mottling = noise(7 * u + papilla * 0.2, 9 * v);
              const wet =
                bell(
                  (v -
                    0.39 +
                    0.94 * rolled +
                    0.17 * u +
                    0.14 * mottling +
                    0.45 * jawOpen * (1 - front) * (1 - rolled)) /
                    0.243,
                ) * bell((u - 0.217) / 0.72);
              const split = bell(groove / 0.057) * smooth(0.98, 0.47, t);
              const ridge = bell((Math.abs(groove) - 0.32) / 0.247);
              const lambert = Math.sqrt(Math.max(0, 1 - r + 0.53 * thickness));
              const room = lerp(
                0.11 +
                  1.03 * smooth(3.51 + 0.18 * jawOpen, 4.15 + 0.16 * jawOpen, y) -
                  0.24 * smooth(3.93 + 0.39 * jawOpen, 4.13 + 0.37 * jawOpen, y) * (1 - front),
                1,
                rolled,
              );
              // Coarser scattered papillae near the tip and edges, smoother underneath.
              const lateral = smooth(0.51, 0.91, Math.abs(u));
              const tip = smooth(0.24, 0.91, v);
              const buds = smooth(0.71, 0.9, noise(27 * u + 0.38 * papilla, 23 * v)) * (tip + 0.52 * lateral);
              const folds = lateral * bell((v + 0.12) / 0.38) * Math.sin(47 * v + 4 * u + 2 * mottling);
              const dorsal =
                (30 +
                  67 * lambert -
                  18 * split +
                  16 * ridge +
                  14 * u +
                  (13 - 5 * tip) * (texture - 0.5) +
                  14 * buds +
                  6 * folds +
                  9 * (papilla - 0.5) +
                  17 * (mottling - 0.5) +
                  wet *
                    (11 +
                      49 * smooth(0.654, 0.91, 0.41 * texture + 0.46 * papilla + 0.13 * mottling) +
                      7 * mottling) +
                  8 * bell((r - 0.81) / 0.106) * papilla) *
                room *
                (0.89 + 0.11 * front);
              const vessel = bell((Math.abs(groove) - 0.32 - 0.03 * Math.sin(9 * v)) / 0.041);
              const ventral =
                room *
                (26 +
                  68 * lambert +
                  15 * bell(groove / 0.086) +
                  9 * (papilla - 0.5) +
                  23 * bell((Math.abs(groove) - 0.48) / 0.067) * texture ** 3 -
                  8 * vessel +
                  11 * u +
                  7 * mottling +
                  wet * 34);
              const bevel = smooth(0.79, 1.04, boundary) * smooth(0, 0.14, thickness);
              const flesh = lerp(
                lerp(dorsal, ventral, rolled * smooth(-0.62, 0.075, v)),
                room * (36 + 10 * u + 11 * mottling + 12 * bell((underside - 0.79) / 0.16)),
                bevel,
              );
              light = lerp(light, flesh, visible) + visible * toothMask * (1 - inFront) * (dental.light[k] * ambient - flesh) * 0.55;
              if (visible > 0.3) target = 4;
            }
          }
        }
        // Anchor the silhouette while the jaw samples skin from higher on the face.
        const blend = smooth(0, 0.185, y - 2.75) * smooth(0, 0.235, 5.5 - y) *
          smooth(2, 1.78, a) * smooth(0.10, 0.78, coverage[k]);
        light = lerp(skin[k], light, blend);
        targets[k] = target;
        pixels[k * 4] = pixels[k * 4 + 1] = pixels[k * 4 + 2] = light;
        pixels[k * 4 + 3] = 255;
      }
    }
    if(!head) plate.getContext('2d')!.putImageData(frame, 2 * d, (2.75 - faceTop) * d);
  }
  return { skin, coverage, moisture, top, bottom, reset, click, update, draw, pose };
}
