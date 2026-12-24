import { headPivot, headStrides as S, updateNormals } from './geometry.ts';

export const bustColumns = 104;
export const bustRows = 68;
const columns = bustColumns, rows = bustRows;
const TAU = 2 * Math.PI;
const sq = (t: number) => t * t;
const bell = (t: number) => Math.exp(-sq(t));
const lerp = (x: number, y: number, t: number) => x + (y - x) * t;
function smooth(a: number, b: number, x: number) {
  const s = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return s * s * (3 - 2 * s);
}

// A loft of anatomical sections, from the hidden skull insertion
// to the cut of the upper thorax. y is positive downward.
//          front Y, side Y, nape Y, half width, front Z, back Z
const courses = [
  [4.04, 2.70, 1.43, 1.96, 2.12, -2.39],
  [4.72, 3.87, 2.62, 2.01, 1.94, -2.42],
  [5.39, 5.17, 4.18, 1.91, 1.77, -2.37],
  [6.01, 5.91, 5.40, 1.89, 1.68, -2.36],
  [6.67, 6.67, 6.32, 1.92, 1.49, -2.45],
  [7.30, 7.35, 6.97, 2.22, 1.43, -2.62],
  [7.94, 7.95, 7.60, 3.17, 1.64, -2.81],
  [8.35, 8.44, 8.12, 4.57, 1.93, -2.99],
  [8.78, 8.93, 8.69, 5.88, 2.18, -3.16],
  [9.36, 9.63, 9.40, 6.55, 2.52, -3.28],
  [10.18, 10.67, 10.30, 6.84, 2.89, -3.40],
  [11.20, 11.88, 11.24, 6.57, 3.11, -3.44],
  [12.45, 12.47, 12.45, 6.31, 3.23, -3.43],
] as const;

function course(t: number) {
  const n = courses.length - 1, s = t * n;
  const i = Math.min(n - 1, Math.floor(s)), u = s - i;
  const a = courses[Math.max(0, i - 1)], b = courses[i], c = courses[i + 1], d = courses[Math.min(n, i + 2)];
  return b.map((v, k) => {
    const next = c[k], p = (next - a[k]) * 0.5, q = (d[k] - v) * 0.5;
    return v + u * (p + u * (3 * (next - v) - 2 * p - q + u * (2 * (v - next) + p + q)));
  });
}

/** Sample in the portrait's head-local space. The first course enters
 * the head behind the ears and under the mandibular floor. */
export function bustPoint(section: number, angle: number) {
  const [fy, sy, by, wide, fz, bz] = course(section);
  const sin = Math.sin(angle), cos = Math.cos(angle), a = Math.abs(sin);
  const front = Math.max(0, cos), back = Math.max(0, -cos);
  const arch = smooth(0.44, 0.84, section);
  const l = Math.tanh(4 * sin);
  // A regularized superellipse keeps a finite derivative at the sternum
  // and spine. abs(sin)^p with p<1 stretched the central chest polygons.
  let x = wide * sin * ((sin*sin+0.0144)/1.0144) ** (-0.17*arch) *
    (1 + 0.015 * l * bell((section - 0.71) / 0.31));
  // The transverse section is fuller through the sides of the
  // cervical column and flatter across the throat; only the mastoid
  // insertion retains the original upper section.
  const cervical = smooth(0.10, 0.21, section) * smooth(0.58, 0.37, section);
  x *= 1 + cervical * (0.051 * back - 0.047 * front + 0.013 * l);
  const absX = Math.abs(x);
  const anatomicalY = sy + (fy - sy) * front ** 1.65 + (by - sy) * back ** 1.55
    + 0.10 * l * arch * a * bell((section - 0.74) / 0.25);
  let y = anatomicalY - 0.50 * smooth(5.30, 7.55, anatomicalY) * smooth(11.1, 8.37, anatomicalY);
  const center = 0.5 * (fz + bz) - 0.27 * arch * a * a;
  let z = center + 0.5 * (fz - bz) * cos * (1 + 0.13 * arch * a);
  z += cervical * (0.053 * front ** 5 - 0.102 * back * a * a);
  const acromion = bell((absX - (5.47 + 0.11 * l)) / 0.79) *
    bell((y - (8.61 + 0.07 * l)) / 0.68) * a ** 4;
  y -= 0.283 * acromion;
  x += 0.062 * l * acromion;
  z -= 0.065 * acromion;
  // Avoid a spherical cap at the deltoid: compress the anterior
  // plane more than the posterior plane above the lateral insertion.
  z -= 0.308 * arch * front * bell((absX - 5.50) / 1.03) *
    bell((y - 9.61) / 1.14);
  z -= 0.101 * arch * back * bell((absX - 5.64) / 1.05) *
    bell((y - 9.81) / 1.21);
  // Form the softly turning sternocleidomastoid on the outer neck;
  // the sternal and clavicular heads separate only near the chest.
  const t = Math.max(0, Math.min(1, (anatomicalY - 3.18) / 5.15));
  const neck = smooth(3.18, 4.82, anatomicalY) * smooth(8.58, 7.66, anatomicalY);
  const ventral = smooth(-0.04, 0.54, cos);
  const scmLine = lerp(1.86, 0.37, t) + 0.055 * l * t + 0.14 * Math.sin(Math.PI * t);
  const sternal = bell((absX - scmLine) / (0.45 + 0.095 * t));
  const clavHead = bell((absX - scmLine - 0.39 * t ** 2) / 0.36);
  z += neck * ventral * (0.162 * sternal + 0.072 * t ** 2 * clavHead);
  x += Math.sign(sin) * neck * ventral * a * 0.040 * sternal;
  const throat = bell(absX / 0.52) * front ** 3;
  z += throat * (0.045 * bell((y - 6.21) / 0.88) - 0.022 * bell((y - 7.17) / 0.71));
  // The ridge under the clavicular skin is broad and slightly S-shaped,
  // not a hard line. The suprasternal bowl interrupts it medially.
  const clavY = 8.35 - 0.18 * bell((absX - 2.15) / 1.24) +
    0.093 * (absX - 1.10) + 0.036 * l;
  const along = smooth(0.29, 0.89, absX) * smooth(5.82, 5.12, absX);
  z += front ** 0.67 * along *
    (0.284 * bell((y - clavY) / 0.51) - 0.045 * bell((y - clavY + 0.45) / 0.61));
  z -= 0.155 * front ** 2 * bell(absX / 0.58) * bell((y - 8.25) / 0.59);
  // Deltoid wraps over each humeral head; the back slopes outward
  // from the nuchal attachment into the upper trapezius.
  const traps = bell((absX - lerp(1.20, 4.70, smooth(5.5, 9.89, anatomicalY))) / 0.99) *
    smooth(4.9, 6.3, anatomicalY) * smooth(11.54, 9.13, anatomicalY);
  z -= 0.245 * back ** 0.72 * traps;
  // Separate nuchal ligament, upper thoracic midline, and the broad
  // scapular planes. Papery creases here read as etched muscle lines;
  // keep each ridge and trough low relative to the whole section.
  const c7 = bell((y - 6.84) / 0.38) * bell(absX / 0.32);
  const paraspinal = bell((absX - 0.63) / 0.42) *
    smooth(7.01, 8.48, y) * smooth(12.45, 10.57, y);
  const interscapular = bell(absX / 0.38) * bell((y - 9.43) / 1.26);
  const scapula = bell((absX - (3.13 + 0.31 * (y - 9.28) + 0.13 * l)) / 1.24) *
    bell((y - 9.44 - 0.082 * l) / 1.63);
  const scapularSpine = bell((y - 8.98 - 0.082 * (absX - 2.86)) / 0.43) *
    smooth(1.43, 2.28, absX) * smooth(5.62, 4.46, absX);
  const saddle = bell((absX - 1.52) / 0.60) * bell((y - 9.75) / 1.08);
  z -= back ** 1.25 * (0.14 * c7 + 0.135 * paraspinal - 0.118 * interscapular +
    0.49 * scapula + 0.153 * scapularSpine - 0.125 * saddle);
  z += 0.15 * front ** 0.78 * bell((absX - 5.44) / 1.31) * bell((y - 9.94) / 1.15);
  z += 0.093 * front ** 2 * bell((absX - 2.48) / 2.23) * smooth(8.95, 11.6, y);
  z += 0.036 * front ** 3 * bell(absX / 0.48) * bell((y - 10.02) / 1.47);
  return { x, y, z, front, back, neck, throat, scm: neck * ventral * sternal, side: l };
}

export function createBust() {
  const n = (rows + 1) * columns;
  const vertices = new Float32Array((n + 2) * S);
  const indices = new Uint32Array(columns * (rows * 6 + 6));
  const controls: ReturnType<typeof bustPoint>[] = [];
  let k = 0;
  for (let r = 0; r <= rows; r++) {
    const section = r / rows;
    for (let c = 0; c < columns; c++) {
      const angle = TAU * c / columns;
      const i = r * columns + c, p = bustPoint(section, angle);
      controls.push(p);
      const softness = 0.24 + p.front * 0.105 + 0.16 * smooth(0.48, 0.92, section);
      vertices.set([p.x, p.y, p.z, 0, 0, 0, Math.cos(angle), 1.5, softness, 0,
        p.x * 1.12, 6 + section * 7, 0, 0, 0, 0.035 + p.front * 0.052], i * S);
      const j = r * columns + (c + 1) % columns;
      if (r < rows) { indices.set([i, j, i + columns, j, j + columns, i + columns], k); k += 6; }
      if (r === 0) { indices.set([n, j, i], k); k += 3; }
      if (r === rows) { indices.set([n + 1, i, j], k); k += 3; }
    }
  }
  // Closure polygons are inside the head and at the lower cut.
  const caps = [[0, 2.86, -0.14], [0, 12.49, -0.30]] as const;
  for (let c = 0; c < 2; c++) {
    const p = caps[c];
    vertices.set([...p, 0, c ? 1 : -1, 0, 0, 1.5, 0.30, 0, 0, 6 + c * 7, 0, 0, 0, 0.03], (n + c) * S);
  }

  let prev = [NaN, NaN, NaN, NaN, NaN];
  function pose(yaw: number, pitch: number, _time: number, swallow: number, breath: number, jaw=0) {
    const sine = (a: number) => Math.abs(Math.sin(a)) < 1e-8 ? 0 : Math.sin(a);
    const turn = sine(yaw), tilt = sine(pitch);
    const drawBreath = Math.max(-1, Math.min(1, breath));
    const wave = Math.max(0, Math.min(1, swallow));
    const opening=Math.max(0,Math.min(1,jaw));
    if ([turn, tilt, wave, drawBreath,opening].every((x, i) => Math.abs(x - prev[i]) < 0.0004)) return;
    prev = [turn, tilt, wave, drawBreath,opening];
    for (let i = 0; i <= n + 1; i++) {
      const p = controls[i];
      const cap = i === n ? caps[0] : caps[1];
      let x = p?.x ?? cap[0], y = p?.y ?? cap[1], z = p?.z ?? cap[2];
      const base = smooth(5.50, 9.35, y);
      if (p && i >= columns) {
        const released = smooth(4.80, 5.95, y);
        const inhale = smooth(7.38, 9.72, y) * drawBreath;
        const sternum = p.front ** 2 * bell(p.x / 3.3);
        const neckTurn = p.scm * (0.092 * -p.side * turn + 0.053 * tilt);
        // Suprahyoid muscles tense the underside of the mandible and
        // lift the front throat slightly. Shoulders remain unaffected.
        const jawTension=opening*released*p.throat*bell((y-5.90)/.68);
        y-=.085*jawTension;z+=.056*jawTension;
        x+=p.side*.020*opening*released*p.scm*bell((y-6.15)/.94);
        const swallowY = 6.85 - 0.72 * wave;
        z += released * neckTurn + inhale * (0.028 + 0.083 * sternum) +
          wave * released * p.throat * bell((y - swallowY) / 0.36) * 0.115;
        y -= inhale * (0.032 + 0.035 * sternum) +
          wave * released * p.throat * bell((y - swallowY) / 0.53) * 0.068;
        // Local cervical compression on flexion and extension; two
        // shallow, interrupted folds form only under an actual bend.
        const flex=Math.max(0,tilt),extend=Math.max(0,-tilt);
        const frontNeck=released*p.front**2*smooth(7.38,6.72,y);
        const posteriorNeck=released*p.back**2*smooth(7.72,6.95,y);
        const folds=bell((y-6.28-.10*Math.abs(x))/.28)+.41*bell((y-6.83+.12*Math.abs(x))/.31);
        z-=.030*flex*frontNeck*folds;
        y+=.058*extend*frontNeck-.045*flex*frontNeck;
        z+=.024*extend*posteriorNeck*bell((y-6.65)/.45);
        // Scapular and clavicular motion is local to their respective
        // planes; breathing and neck rotation do not stretch the torso.
        const scap=p.back**2*bell((Math.abs(x)-3.33)/1.33)*bell((y-9.43)/1.44);
        const clav=p.front**2*bell((Math.abs(x)-3.28)/1.81)*bell((y-8.48)/.72);
        const turnLoad=p.side*turn;
        z+=scap*(.055*turnLoad-.035*inhale)+.038*clav*turnLoad;
        y-=scap*.038*inhale+clav*.027*drawBreath;
        x *= 1 + 0.008 * inhale;
      }
      const ay = -0.16 * turn * base, ap = -0.14 * tilt * base;
      const py = y - headPivot.y, pz = z - headPivot.z;
      const cy = Math.cos(ay), sy = Math.sin(ay), cp = Math.cos(ap), sp = Math.sin(ap);
      // Opposing torso motion is damped and vanishes at the jaw.
      const z1 = cy * pz - sy * x;
      const o = i * S;
      vertices[o] = cy * x + sy * pz;
      vertices[o + 1] = headPivot.y + cp * py - sp * z1;
      vertices[o + 2] = headPivot.z + cp * z1 + sp * py;
    }
    updateNormals(vertices, indices);
  }
  pose(0, 0, 0, 0, 0);
  return { vertices, indices, pose, columns, rows };
}
