import { ramp } from '../skin/anatomy.ts';

type Point = readonly [number, number, number];
export const earRows = 38;
const bell = (q: number) => Math.exp(-q * q);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// All dimensions are in the existing head-space units (~20 mm each).
// The positive local horizontal axis points toward the face on both ears.
export function earPlacement(side: number) {
  return side
    ? { y: 0.855, z: -1.339, height: 1.211, width: 0.773, prominence: 0.252, sign: -1 }
    : { y: 0.907, z: -1.285, height: 1.256, width: 0.806, prominence: 0.285, sign: 1 };
}

type Segment = readonly [number, number];
const antihelix: Segment[] = [[0.1,0.55],[-0.18,0.47],[-0.39,0.29],[-0.46,0.07],[-0.42,-0.17],[-0.31,-0.46]];
const upperCrus: Segment[] = [[-0.31,-0.46],[-0.16,-0.67],[0.09,-0.76],[0.31,-0.67]];
const lowerCrus: Segment[] = [[-0.31,-0.46],[-0.06,-0.39],[0.22,-0.36],[0.45,-0.26]];
function pathDistance(u: number, v: number, path: Segment[]) {
  let d = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [a,b] = path[i-1], [x,y] = path[i];
    const dx = x-a, dy = y-b;
    const t = Math.min(1,Math.max(0,((u-a)*dx+(v-b)*dy)/(dx*dx+dy*dy)));
    d = Math.min(d, Math.hypot(u-a-t*dx,v-b-t*dy));
  }
  return d;
}

export function earCartilage(u: number, v: number, r: number) {
  const zone = (x:number,y:number,w:number,h:number) => bell((u-x)/w)*bell((v-y)/h);
  const roll = 0.863 + 0.033 * bell((v + 0.42) / 0.49) - 0.023 * ramp(0.38, 0.85, v)+0.008*Math.sin(4.5*u+6.1*v);
  const helix = bell((r-roll)/(0.104 + 0.019 * ramp(0.20,0.76,v))) * ramp(0.72,0.32,v) * (1-0.82*ramp(0.43,0.98,u));
  const crusHelix = zone(0.40,-0.127-0.13*u,0.42,0.064)*ramp(-0.11,0.20,u);
  const anti = bell(pathDistance(u,v,antihelix)/0.136) * ramp(0.97,0.81,r);
  const superior = bell(pathDistance(u,v,upperCrus)/0.096) * ramp(0.97,0.81,r);
  const inferior = bell(pathDistance(u,v,lowerCrus)/0.103) * ramp(0.96,0.80,r);
  const scapha = bell((r-0.730)/0.086)*ramp(0.52,0.03,u)*ramp(0.71,0.33,v);
  const fossa = zone(0.03,-0.56,0.29,0.137);
  const cymba = zone(0.12,-0.235,0.33,0.147);
  const cavum = zone(0.06,0.17,0.44,0.275);
  const tragus = zone(0.569,0.147,0.167,0.142);
  const antitragus = zone(0.14,0.477,0.215,0.131);
  const notch = zone(0.43,0.445,0.149,0.121);
  const lobe = zone(0.15,0.76,0.47,0.25);
  const height = 0.082*helix+0.094*crusHelix+Math.hypot(0.137*anti,0.099*superior,0.092*inferior) - 0.086*anti*superior*inferior
    -0.044*scapha-0.047*fossa-0.063*cymba-0.141*cavum
    +0.159*tragus+0.078*antitragus-0.028*notch+0.073*lobe;
  const compliance = 0.21+0.61*lobe+0.15*cavum+0.12*scapha-0.099*tragus-0.063*antitragus;
  return {height,compliance, occlusion: 0.043*scapha+0.076*fossa+0.146*cavum+0.077*cymba+0.053*notch,
    thin:0.14+0.23*helix+0.10*tragus+0.12*anti-0.06*lobe };
}

type EarVertex = { p: Point; elasticity: number; occlusion: number; thin: number };

// Radial distance and lateral offset through the back of the pinna and
// around its rolled edge. The outside tangent at row 10 runs across the
// thickness, so the anterior and posterior normals turn continuously.
const section = [
  [0.55, -0.18], [0.69, -0.162], [0.82, -0.14], [0.91, -0.108],
  [0.974, -0.064], [1, 0], [0.986, 0.063], [0.948, 0.113], [0.902, 0.137],
] as const;

export function earVertex(boundary: Point, side: number, slice: number, skull: (y: number, z: number) => number): EarVertex {
  const a = earPlacement(side);
  const angle = Math.atan2((boundary[1] - a.y) / a.height, (boundary[2] - a.z) / a.width);
  const u = Math.cos(angle), v = Math.sin(angle);
  const lower = ramp(0.14, 0.98, v);
  const width = 1 - 0.24 * lower + (side ? 0.058 : 0.089) * bell((v + 0.50) / 0.43);
  const upperSweep = bell((v + 0.73) / 0.35) * (1 - ramp(0.15, 0.95, u));
  const dy = a.height * v + (side ? 0.064 : 0.037) * upperSweep;
  const dz = a.width * width * u + 0.25 * v + 0.16 * lower - 0.055 * upperSweep;
  const lobe = ramp(0.46, 0.98, v);
  const anterior = ramp(0.42, 0.98, u);
  // The posterior edge still reads in profile, while the lower rim tilts toward the jaw.
  const rim = 3.46 + a.prominence - 0.144 * u - 0.177 * v * v - 0.135 * v
    - 0.078 * lobe + (side ? 0.018 : -0.012) * upperSweep;
  // The lower roll follows the actual jaw-side surface instead of a fixed
  // wedge in head coordinates; keep space for its rounded front and back.
  const lobeSupport = (x: number) => {
    const gap = x + 0.14 - rim;
    return lobe * 0.5 * (gap + Math.hypot(gap, 0.028));
  };
  // The anterior helix runs into the face above the tragus. Unroll
  // the section here so there is no free-standing vertical front rim.
  const bridge = ramp(0.42, 0.97, u) * bell((v + 0.031) / 0.61);
  const root = 0.482 + 0.254 * anterior + 0.153 * lobe;
  const footprint = mix(root, 1.087, bridge);
  if (slice < 5) {
    // Shrink the cut on the skull itself. Match the original vertex
    // depth at the perimeter before turning out into the sulcus.
    const f = [0.22, 0.46, 0.70, 0.91, 1][slice];
    const y = mix(boundary[1], a.y + footprint * dy, f);
    const z = mix(boundary[2], a.z + footprint * dz, f);
    const slip = Math.abs(boundary[0]) - skull(boundary[1], boundary[2]);
    const x = skull(y, z) + slip * (1 - f) + 0.059 * f ** 6;
    return { p: [a.sign * x, y, z], elasticity: 0.09, thin: 0.1,
      occlusion: 0.084 * f ** 2 * (1 - 0.76 * anterior) * (1 - 0.32 * lobe) };
  }

  if (slice <= 13) {
    const [radius, offset] = section[slice - 5];
    const wrap = radius + (root - 0.426) * ramp(0.974, 0.47, radius);
    const progress = (slice - 4) / 9;
    const r = mix(wrap, mix(1.087, 0.902, progress), bridge);
    const y = a.y + dy * r, z = a.z + dz * r;
    const base = skull(y, z);
    const roll = rim + lobeSupport(base) + offset * (0.86 + 0.14 * lobe);
    // The posterior bowl has clearance over the mastoid. The inward
    // face of the rim is a rounded return, not another outward ridge.
    const hold = ramp(0.98, 0.48, radius);
    const back = mix(roll, base + 0.071, hold);
    const free = slice < 10 ? Math.max(base + 0.06, back - 0.033 * anterior) : roll;
    const attached = mix(base + 0.059, rim + 0.044, progress);
    const x = mix(free, attached, bridge);
    return { p: [a.sign * x, y, z], elasticity: 0.25 + 0.41 * lobe,
      occlusion: 0.098 * hold * (1 - anterior) * (1 - 0.30 * lobe), thin: 0.32 + 0.08 * u - 0.11 * lobe };
  }

  // Offset the concha toward the face, progressively rounding the
  // cross-section into an oblique opening tucked behind the tragus.
  const f = Math.min(1, (slice - 13) / 17);
  const r = mix(0.902, 0.135, f);
  const center = f * f * (2 - f);
  const canalY = a.y + 0.214, canalZ = a.z + 0.302;
  const y = mix(a.y, canalY, center) + r * mix(dy, 1.06 * v, center);
  const z = mix(a.z, canalZ, center) + r * mix(dz, 0.74 * u + 0.17 * v, center);
  const cv = (y - a.y) / a.height;
  const cu = (z - a.z - 0.25 * cv) / a.width;
  const cart = earCartilage(cu, cv, r);
  const seat = 3.655 - 0.135 * cu - 0.083 * cv;
  const plane = mix(seat, rim + 0.067, ramp(0.38, 0.92, r));
  const bowl = plane + cart.height - 0.10 * ramp(0.287, 0.135, r) * (1 - 0.43 * u);
  // Turn the tip of the tragus over the canal and curl the descending
  // helix inward. Both displacements taper out at the conchal floor.
  const hook = bell((cu - 0.54) / 0.174) * bell((cv - 0.145) / 0.116);
  const curl = bell((r - 0.833) / 0.078) * ramp(0.73, 0.29, cv) * ramp(0.65, 0, cu);
  // The lobule must be one soft continuous volume. The former r>.76
  // support jumped off abruptly, letting the inner return fold under the
  // rim at the intertragic notch and show a dark slit through the lobe.
  const support=lobeSupport(skull(y,z));
  const supportedRim=rim+support*ramp(.54,.92,r);
  let x=mix(supportedRim+.137*(.86+.14*lobe)-.093*bridge,bowl+.78*support*ramp(.41,.81,r),ramp(.917,.76,r))+.029*curl;
  const lobuleClearance=skull(y,z)+.12+.018*lobe-x;
  x+=lobe*ramp(.45,.83,r)*.5*(lobuleClearance+Math.hypot(lobuleClearance,.025));
  const overhang = 0.115 * hook + 0.054 * curl * u;
  if (slice <= 30) {
    return { p: [a.sign * x, y - 0.048 * curl * v, z - overhang], elasticity: cart.compliance,
      occlusion: cart.occlusion + 0.16 * ramp(0.29, 0.135, r), thin: cart.thin };
  }

  const d = (slice - 30) / (earRows - 30);
  const wall = (1 - 0.46 * d) * (1 - 0.91 * d ** 5);
  const reach = 0.47 * d + 0.04 * Math.sin(Math.PI * d);
  return {
    p: [a.sign * (x - reach), canalY + (y - canalY) * wall - 0.071 * d + 0.035 * d ** 2,
      canalZ + (z - overhang - canalZ) * wall + 0.161 * d - 0.069 * d ** 2],
    elasticity: 0.12, occlusion: 0.29 + 0.667 * ramp(0, 0.8, d), thin: 0.59,
  };
}

export function earCanalEnd(side: number): Point {
  const a = earPlacement(side);
  return [a.sign * 2.86, a.y + 0.178, a.z + 0.394];
}
