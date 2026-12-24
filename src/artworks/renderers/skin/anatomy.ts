// Coordinates are in eye-spacing units. Profiles overlap in depth so the
// surface reads as a continuous drape over the skeleton and deep fat.
const g = (x: number) => Math.exp(-x * x);
export function ramp(a: number, b: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function cheekWidth(x: number, y: number) {
  return 3.96 - 0.26 * Math.max(0, y - 2.72) ** 1.77 + 0.05 * Math.tanh(x) * ramp(1.3, 2.8, y);
}

export function chinHeight(x: number) {
  return 5.56 - 0.115 * x * x - 0.015 * x ** 4;
}

export function skinProfile(x: number, y: number) {
  const a = Math.abs(x), s = x < 0 ? -1 : 1;
  const padY = y - 0.048 * s;
  const orbit = g((a - 2) / 1.16) * g(y / 0.68);
  const zygoma = g((a - 2.61) / 0.94) * g((y - 1.17 + 0.36 * (a - 2.61)) / 0.81);
  const arch = g((a - 3.28) / 0.77) * g((y - 0.91 + 0.27 * (a - 3.28)) / 0.79);
  const maxilla = g((a - 1.30) / 0.84) * g((y - 1.60) / 1.25);
  const soof = g((a - 1.95) / 1.08) * g((padY - 0.84 + 0.06 * (a - 1.95) ** 2) / 0.49);
  const malar = g((a - 2.20) / 1.11) * g((padY - 1.58 + 0.26 * (a - 2.2)) / 1.06);
  const medial = g((a - 1.59) / 0.73) * g((padY - 1.78) / 1.09);
  const deepMedial = g((a - 1.34) / 0.8) * g((y - 1.73) / 0.89);
  const buccal = g((a - 2.24) / 0.96) * g((padY - 3.01 - 0.22 * (a - 2.24)) / 1.18);
  const lateral = g((a - 2.91 + 0.25 * (y - 2.97)) / 0.78) * g((padY - 3.2) / 1.21);
  const masseter = g((a - 3.16 + 0.25 * (y - 2.73)) / 0.60) * g((y - 3.06) / 1.07);
  const chin = g(a / 1.15) * g((y - 4.92) / 0.46);
  const forehead = g((y + 1.83) / 1.02) * g(a / 3.2);
  const temple = g((a - 3.29) / 0.67) * g((y + 0.25) / 1.22);
  const nasolabialAxis = 0.99 + 0.47 * (y - 2.18) - 0.062 * (y - 2.18) ** 2;
  const nasolabial = g((a - nasolabialAxis - 0.29) / 0.40) * g((y - 2.73) / 0.69);
  const rim = g((y - 0.62 + 0.19 * (a - 2) ** 2) / 0.35) * g((a - 1.9) / 1.14);
  const alarAnchor = g((a - nasolabialAxis) / 0.24) * g((y - 2.42) / 0.68);
  const jaw = g((y - chinHeight(x) + 0.31) / 0.51);
  const attachments = ramp(0.11, 1.07,
    0.71 * zygoma + 0.50 * arch + 0.49 * masseter + 0.44 * maxilla +
    0.79 * orbit + 0.49 * rim + 0.49 * alarAnchor + 0.78 * jaw + 0.84 * chin + forehead);
  const fat = Math.min(1, 0.57 * buccal + 0.27 * lateral + 0.29 * malar + 0.12 * medial +
    0.12 * deepMedial + 0.11 * nasolabial + 0.09 * soof);
  const septum = g((a - 2.72) / 0.77) * g((padY - 2.48 + 0.30 * (a - 2.72)) / 0.81);
  const roll = 0.27 * ramp(1.72, 4.03, a) * ramp(-0.3, 1.55, y) * ramp(5.48, 3.30, y);
  const relief = 0.24 * zygoma + 0.11 * arch + 0.171 * maxilla + 0.096 * soof +
    (0.206 + 0.018 * s) * malar + 0.063 * medial + 0.085 * deepMedial +
    (0.228 - 0.021 * s) * buccal + 0.108 * lateral + 0.100 * masseter +
    0.070 * nasolabial - 0.026 * septum - 0.067 * temple - roll +
    0.041 * fat * ramp(1.3, 3.7, y);
  const moisture = Math.min(1, 0.16 + 0.46 * medial + 0.28 * maxilla + 0.15 * soof);
  const roughness = 0.63 + 0.14 * buccal + 0.07 * temple - 0.21 * moisture - 0.15 * orbit;
  return { relief, attachments, fat, orbit, chin, rim, soof, medial, malar, buccal, masseter, roughness, moisture,
    poreChance: 0.56 + 0.33 * medial + 0.20 * buccal - 0.33 * soof - 0.26 * orbit,
    fiberAngle: s * (0.56 - 0.79 * ramp(1.3, 4.4, y) + 0.24 * medial) };
}

export function skinMask(x: number, y: number, nose: boolean) {
  const a = Math.abs(x);
  const eye = ramp(0.83, 1.36, Math.hypot((a - 2.01) / 1.27, (y + 0.37) / 0.99));
  const mouth = ramp(0.94, 1.28, Math.hypot(a / 1.99, (y - 3.72) / 0.88));
  const nasal = nose ? (1 - ramp(1.39, 1.68, a)) * ramp(-0.98, -0.52, y) * ramp(3.06, 2.58, y) : 0;
  return ramp(0.18, 0.50, cheekWidth(x, y) - a) * ramp(0.05, 0.39, chinHeight(x) - y) *
    ramp(-2.50, -1.61, y) * eye * mouth * (1 - nasal);
}
