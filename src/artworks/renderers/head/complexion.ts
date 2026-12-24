// Fixed to the undeformed head, in the same coordinates as the pore field.
// RGB is diffuse reflectance relative to a neutral value of 190. Bake once
// so the software rasterizer and GPU see the same distribution of pigment.
export const pigmentSize = 1024;
export const baseSkin = [225, 179, 154] as const;

export function bakeComplexion() {
  const size = pigmentSize, scale = size / 8;
  const pixels = new Uint8ClampedArray(size * size * 4);
  let state = 271987;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const bell = (x: number) => Math.exp(-x * x);
  // Continuous, asymmetric pigment rather than a bilateral makeup mask.
  const field = (x: number, y: number) =>
    0.39 * Math.sin(x * 3.7 + y * 5.1 + 0.8 * Math.sin(y * 7.7)) +
    0.27 * Math.sin(x * 9.4 - y * 6.6 + 1.4) +
    0.19 * Math.sin(x * 18.3 + y * 12.2 + 0.7 * Math.sin(x * 4.2)) +
    0.15 * Math.sin(x * 35.1 - y * 28.7 + 2.8);
  for (let j = 0; j < size; j++) {
    const y = (j + 0.5) / scale - 2.5;
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / scale - 4;
      const a = Math.abs(x), dx = a - 1.62;
      const lid = bell(dx / 0.93) * bell((y + 0.24 + dx * 0.06) / 0.43);
      const lidUpper = lid * (0.55+0.45*bell((y+.38)/.55));
      const hollow = bell(dx / 1.02) * bell((y - 0.36 + dx * dx * 0.25) / 0.34);
      // Compare against the portrait: the warm malar tint extends down
      // over the apple of the cheek, not just along the lower eyelid.
      const cheek = bell((a - 2.00) / 1.11) * bell((y - 1.67 + 0.19 * dx) / 1.10);
      const mottle = field(x, y);
      const flush = (cheek * (0.82 + 0.21 * mottle + 0.06 * Math.tanh(x)) +
        0.57 * bell((x + 0.035) / 0.78) * bell((y - 1.66) / 0.78));
      const nasal = bell((a - 0.74) / 0.28) * bell((y - 2.0) / 0.38);
      const pigment = 2.9 * field(x * 0.51 + 2, y * 0.61) + 2.2 * mottle;
      const temple = bell((a - 3.08) / 0.71) * bell((y + 0.53) / 2.56);
      const warm = bell(x / 1.35) * bell((y - 3.28) / 0.78);
      const lowerCheek=bell((a-1.74+.07*Math.sin(x*2))/1.25)*bell((y-2.40)/1.30);
      const forehead=(.56*bell((x-.88)/1.12)+.44*bell((x+.84)/1.19))*bell((y+2.15)/.92);
      const chin=bell((x-.035)/.83)*bell((y-4.40)/.75);
      const tiny=field(x*2.6+11.9,y*2.4-2.7);
      // Fine, uneven pigmentation near the nose, cheek and chin.
      const warmPatch=field(x*1.32-4.81,y*1.20+2.05)*
        (.35+.65*bell((y-1.89)/2.15));
      const capillary=bell((a-.73)/.36)*bell((y-2.13)/.45)
        +.34*bell((a-1.38)/.86)*bell((y-.70)/.42);
      const lowerTint=bell((x+.03)/1.36)*bell((y-4.33)/.72)*field(x*.98+4.3,y*1.16);
      const k = (j * size + i) * 4;
      pixels[k] = baseSkin[0] - 19 * lidUpper - 2.8 * hollow + 7 * flush - 10 * temple - 5 * warm + pigment + 1.7 * nasal + 3.1*forehead + 1.9*chin + 1.2*tiny+3.6*warmPatch+2.1*capillary+1.5*lowerTint;
      pixels[k + 1] = baseSkin[1] - 18 * lidUpper - 2.8 * hollow - 8.5 * flush - 11 * temple - 7 * warm + 0.83 * pigment - 3.5 * nasal + 3.7*forehead + 3.1*chin + 4.2*lowerCheek + tiny-1.8*warmPatch-2.7*capillary+2.1*lowerTint;
      pixels[k + 2] = baseSkin[2] - 15 * lidUpper - 1.8 * hollow - 5.5 * flush - 7 * temple - 3 * warm + 0.71 * pigment - 2.0 * nasal + 2.3*forehead + 3.6*chin + 2.9*lowerCheek + .8*tiny-2.4*warmPatch-1.9*capillary+1.4*lowerTint;
      pixels[k + 3] = 255;
    }
  }
  // Scatter clusters with soft, slightly irregular edges. The denser band
  // follows the bridge and cheekbones and clears the lower lids.
  for (let i = 0; i < 350; i++) {
    const wide = i < 112;
    const cx = (random() - 0.5) * 6.05;
    const cy = wide ? 5.9 * random() - 1.97 :
      0.91 + 0.29 * bell((Math.abs(cx) - 1.7) / 1.16) + (random() + random() - 1) * 0.94;
    const cluster = 1 + Math.floor(random() ** 3 * 5);
    const patch = 0.72 + 0.28 * field(cx * 0.71, cy * 0.83);
    for (let n = 0; n < cluster; n++) {
      const x = cx + (random() - 0.5) * 0.23, y = cy + (random() - 0.5) * 0.19;
      const density = Math.min(1, Math.max(0, (3.04 - Math.abs(x)) / 0.61))
        * (1 - 0.95 * bell((Math.abs(x) - 1.61) / 1.16) * bell(y / 0.61))
        * (1 - 0.97 * bell(x / 1.55) * bell((y - 3.28) / 0.72));
      const strength = (wide ? 0.55 : 1) * density * patch * (5 + 44 * random() ** 2.3);
      const rx = 0.78 + 3.65 * random() ** 2.4, ry = rx * (0.51 + 0.77 * random());
      const angle = Math.PI * random(), c = Math.cos(angle), s = Math.sin(angle);
      const shape = random() * Math.PI * 2;
      const u = (x + 4) * scale, v = (y + 2.5) * scale;
      const reach = 2 * Math.max(rx, ry);
      for (let j = Math.max(0, Math.floor(v - reach)); j <= Math.min(size - 1, v + reach); j++) {
        for (let k = Math.max(0, Math.floor(u - reach)); k <= Math.min(size - 1, u + reach); k++) {
          const px = k - u, py = j - v;
          const dx = (c * px + s * py) / rx, dy = (-s * px + c * py) / ry;
          const theta = Math.atan2(dy, dx);
          const irregular = 1 + 0.18 * Math.sin(3 * theta + shape) + 0.08 * Math.cos(5 * theta - shape);
          const shade = strength * Math.exp(-1.38 * (dx * dx + dy * dy) / irregular) * (0.88 + 0.12 * Math.sin(px * 1.4 + py * 0.9 + shape));
          const p = (j * size + k) * 4;
          pixels[p] -= shade;
          pixels[p + 1] -= shade * 0.88;
          pixels[p + 2] -= shade * 0.72;
        }
      }
    }
  }
  return new Uint8Array(pixels.buffer);
}
