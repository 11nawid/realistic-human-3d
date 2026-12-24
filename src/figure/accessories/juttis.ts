import * as THREE from 'three';
import { ANATOMY } from '../core/dimensions';
import type { FigureMaterials } from '../core/materials';
import { smoothstep } from '../core/math';
import type { BuildContext, HandSide } from '../core/types';

/**
 * Tailored cream-ivory & antique gold embroidered jutti / khussa flat shoes:
 * - Separate rounded almond toebox dome enclosing all 5 toes with asymmetric clearance
 *   (zero toe poke-through, zero sharp tent peak, zero palazzo clipping)
 * - Tailored open-throat heel counter & side quarters framing the ankle gracefully
 * - Solid stitched flat leather outsole grounded flush on the studio floor (y = 0)
 * - Tan leather insole bed inside open throat
 * - Continuous antique brushed gold rim piping along the collar opening
 */
export function buildJuttis(ctx: BuildContext, materials: FigureMaterials): void {
  const soleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x5b3f2b),
    roughness: 0.72,
    metalness: 0.04,
  });
  const insoleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x9a7352),
    roughness: 0.80,
    metalness: 0.02,
  });

  // Dispose internal materials cleanly when figure disposes? Track via root traversal?
  // Note: Three.js cleans GPU buffers via ctx.geometries; keep lightweight shared materials.

  for (const side of ['left', 'right'] as HandSide[]) {
    const sign = side === 'left' ? 1 : -1;
    const bone = ctx.bones[`${side}Ankle`];
    const floorY = -ANATOMY.ankleY;

    // Ankle bone is at x = sign*0.088; bare foot center is sign*0.092 (offset +sign*0.004).
    // Hallux extends medially to -0.0398 from footAxis, fifth toe laterally to +0.0490.
    // Foot z spans -0.064 (heel) to +0.171 (big toe tip).
    const footCenterOffset = sign * 0.004;
    const zHeel = -0.073;
    const zToe = 0.194;
    const zLen = zToe - zHeel;

    // Returns [xMedialLocal, xLateralLocal] in ankle-local space relative to footCenterOffset
    // (always xMedial < 0 < xLateral before multiplying by sign)
    const getHalfWidths = (zNorm: number): { med: number; lat: number } => {
      // Heel snug, gentle arch waist, roomy asymmetric forefoot covering hallux & fifth toe
      const heel = 0.034 + smoothstep(0.0, 0.22, zNorm) * 0.006;
      const archPinch = -Math.exp(-Math.pow((zNorm - 0.34) / 0.14, 2)) * 0.0045;
      const ballMed = Math.exp(-Math.pow((zNorm - 0.68) / 0.22, 2)) * 0.015;
      const ballLat = Math.exp(-Math.pow((zNorm - 0.64) / 0.22, 2)) * 0.023;
      const tipTaper = 1.0 - Math.pow(Math.max(0, (zNorm - 0.78) / 0.22), 1.85) * 0.72;
      const med = Math.max(0.012, (heel + archPinch + ballMed) * tipTaper);
      const lat = Math.max(0.012, (heel + archPinch + ballLat) * tipTaper);
      return { med, lat };
    };

    const getXBounds = (zNorm: number): { xCenter: number; halfW: number } => {
      const { med, lat } = getHalfWidths(zNorm);
      // In world-like signed frame: medial is -med, lateral is +lat
      const signedCenter = (lat - med) * 0.5;
      const halfW = (lat + med) * 0.5;
      return { xCenter: footCenterOffset + signedCenter * sign, halfW };
    };

    const getSoleLift = (zNorm: number): number => {
      // Subtle authentic upward curl at the khussa almond toe tip
      return Math.pow(Math.max(0, (zNorm - 0.78) / 0.22), 2.0) * 0.011;
    };

    // === 1. CLOSED SCULPTED ALMOND TOEBOX / VAMP (covers zNorm in [0.46 .. 1.0]) ===
    const vampSegZ = 18;
    const vampSegT = 28;
    const vampPos: number[] = [];
    const vampUV: number[] = [];
    const vampIdx: number[] = [];

    const zNormStart = 0.46; // starts smoothly at midfoot instep, well behind all 5 toes (z ~ 0.12)
    for (let iz = 0; iz <= vampSegZ; iz++) {
      const vz = iz / vampSegZ; // 0 = instep U-opening, 1 = rounded almond toe tip
      const zNorm = zNormStart + (1.0 - zNormStart) * vz;
      const z = zHeel + zNorm * zLen;
      const { xCenter, halfW } = getXBounds(zNorm);
      const lift = getSoleLift(zNorm);

      // Dome height comfortably clears bare forefoot (0.044 at instep) & big toe (0.025 -> 0.018 at tip)
      const tipRound = Math.sqrt(Math.max(0.002, 1.0 - Math.pow(vz, 2.6)));
      const crownH = (0.042 * (1 - vz * 0.48) + 0.008 * Math.sin(vz * Math.PI)) * tipRound;

      for (let it = 0; it <= vampSegT; it++) {
        const u = it / vampSegT;
        const theta = u * Math.PI; // 0 = one sole welt, PI/2 = top crest, PI = opposite sole welt
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        // Soft curved U-dip at vamp opening edge (vz near 0)
        const throatDip = Math.pow(1 - vz, 2.2) * Math.pow(sinT, 1.5) * 0.010;
        const zCur = z + throatDip;
        const x = xCenter + cosT * halfW;
        // Flatter plush almond profile across top of toes (sin^0.78) so sides curve smoothly down to welt
        const y = floorY + 0.002 + lift + Math.pow(Math.max(0, sinT), 0.78) * crownH;

        vampPos.push(x, y, zCur);
        vampUV.push(u * 1.4, vz * 1.1);
      }
    }

    const vRow = vampSegT + 1;
    for (let iz = 0; iz < vampSegZ; iz++) {
      for (let it = 0; it < vampSegT; it++) {
        const a = iz * vRow + it;
        const b = a + 1;
        const c = a + vRow;
        const d = c + 1;
        vampIdx.push(a, c, d, a, d, b);
      }
    }

    const vampGeo = new THREE.BufferGeometry();
    vampGeo.setAttribute('position', new THREE.Float32BufferAttribute(vampPos, 3));
    vampGeo.setAttribute('uv', new THREE.Float32BufferAttribute(vampUV, 2));
    vampGeo.setIndex(vampIdx);
    vampGeo.computeVertexNormals();

    // Ensure outward crest normal (+Y)
    const vn = vampGeo.attributes.normal as THREE.BufferAttribute;
    const midV = Math.floor(vampSegZ * 0.4) * vRow + Math.floor(vampSegT * 0.5);
    if (vn.getY(midV) < 0) {
      const idxAttr = vampGeo.getIndex()!;
      const arr = idxAttr.array as Uint16Array | Uint32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const t = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = t;
      }
      idxAttr.needsUpdate = true;
      vampGeo.computeVertexNormals();
    }

    const vampMesh = new THREE.Mesh(vampGeo, materials.jutti);
    vampMesh.name = `Jutti_${side}`;
    vampMesh.castShadow = true;
    vampMesh.receiveShadow = true;
    vampMesh.userData.grab = { kind: 'foot', side };
    bone.add(vampMesh);
    ctx.geometries.push(vampGeo);

    // === 2. TAILORED OPEN-THROAT HEEL COUNTER & SIDE QUARTERS (wraps zNorm 0 .. 0.50) ===
    const qSegU = 34;
    const qSegV = 8;
    const qPos: number[] = [];
    const qUV: number[] = [];
    const qIdx: number[] = [];
    const collarRimPts: THREE.Vector3[] = [];

    for (let iv = 0; iv <= qSegV; iv++) {
      const v = iv / qSegV; // 0 = sole welt, 1 = curved ankle collar rim
      for (let iu = 0; iu <= qSegU; iu++) {
        const u = iu / qSegU;
        // Sweep from lateral midfoot (zNorm 0.51) -> around heel back (0) -> medial midfoot (0.51)
        // overlapping smoothly under the vamp U-opening (starts at 0.46) for zero side gap!
        const alpha = (u - 0.5) * Math.PI * 1.48; // -133° .. +133°
        const backCos = Math.cos(alpha); // +1 at heel back, -0.68 at vamp overlap
        const sideSin = Math.sin(alpha);
        const zNorm = Math.max(0.0, Math.min(0.54, (1.0 - backCos) * 0.315));
        const z = zHeel + zNorm * zLen;
        const { xCenter, halfW } = getXBounds(zNorm);

        // Heel back hugs inward gently at top rim; side edges tuck cleanly under vamp front
        const heelHug = 1.0 - v * Math.max(0, backCos) * 0.07;
        const sideTuck = smoothstep(0.42, 0.52, zNorm) * 0.0018;
        const sideSwell = Math.sin(v * Math.PI) * 0.0025;
        const x = xCenter + sideSin * Math.max(0.0, halfW * heelHug + sideSwell - sideTuck);

        const wallH = 0.025 + Math.pow(Math.max(0, backCos), 1.5) * 0.020 + smoothstep(0.32, 0.50, zNorm) * 0.008;
        const y = floorY + 0.002 + v * wallH;

        qPos.push(x, y, z);
        qUV.push(u * 1.8, v * 0.6);

        if (iv === qSegV && zNorm <= 0.48) {
          collarRimPts.push(new THREE.Vector3(x, y, z));
        }
      }
    }

    const qRow = qSegU + 1;
    for (let iv = 0; iv < qSegV; iv++) {
      for (let iu = 0; iu < qSegU; iu++) {
        const a = iv * qRow + iu;
        const b = a + 1;
        const c = a + qRow;
        const d = c + 1;
        qIdx.push(a, b, d, a, d, c);
      }
    }

    const qGeo = new THREE.BufferGeometry();
    qGeo.setAttribute('position', new THREE.Float32BufferAttribute(qPos, 3));
    qGeo.setAttribute('uv', new THREE.Float32BufferAttribute(qUV, 2));
    qGeo.setIndex(qIdx);
    qGeo.computeVertexNormals();

    // Ensure outward heel-back normal (-Z)
    const qn = qGeo.attributes.normal as THREE.BufferAttribute;
    const midQ = Math.floor(qSegV * 0.5) * qRow + Math.floor(qSegU * 0.5);
    if (qn.getZ(midQ) > 0) {
      const idxAttr = qGeo.getIndex()!;
      const arr = idxAttr.array as Uint16Array | Uint32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const t = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = t;
      }
      idxAttr.needsUpdate = true;
      qGeo.computeVertexNormals();
    }

    const qMesh = new THREE.Mesh(qGeo, materials.jutti);
    qMesh.name = `Jutti_heel_${side}`;
    qMesh.castShadow = true;
    qMesh.receiveShadow = true;
    qMesh.userData.grab = { kind: 'foot', side };
    bone.add(qMesh);
    ctx.geometries.push(qGeo);

    // === 3. SOLID STITCHED FLAT LEATHER OUTSOLE + HEEL STACK (flush at y = 0.0005) ===
    const soleSegU = 40;
    const solePos: number[] = [];
    const soleIdx: number[] = [];
    const zMid = (zHeel + zToe) * 0.5;
    const zHalf = zLen * 0.5 + 0.003;

    for (let layer = 0; layer <= 1; layer++) {
      for (let iu = 0; iu <= soleSegU; iu++) {
        const theta = (iu / soleSegU) * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const zNorm = (cosT + 1) * 0.5;
        const { xCenter, halfW } = getXBounds(zNorm);
        const w = halfW + 0.0028;
        const heelBump = zNorm < 0.24 ? 0.0022 : 0;
        const y = floorY + getSoleLift(zNorm) * 0.72 + (layer === 0 ? 0.0005 : 0.0074 + heelBump);
        solePos.push(xCenter + sinT * w, y, zMid + cosT * zHalf);
      }
    }
    const sRow = soleSegU + 1;
    for (let iu = 0; iu < soleSegU; iu++) {
      const a = iu;
      const b = iu + 1;
      const c = sRow + iu;
      const d = sRow + iu + 1;
      soleIdx.push(a, d, b, a, c, d);
    }
    const botCenter = solePos.length / 3;
    solePos.push(footCenterOffset, floorY + 0.0005, zMid);
    const topCenter = botCenter + 1;
    solePos.push(footCenterOffset, floorY + 0.0065, zMid);
    for (let iu = 0; iu < soleSegU; iu++) {
      soleIdx.push(botCenter, iu + 1, iu);
      soleIdx.push(topCenter, sRow + iu, sRow + iu + 1);
    }

    const soleGeo = new THREE.BufferGeometry();
    soleGeo.setAttribute('position', new THREE.Float32BufferAttribute(solePos, 3));
    soleGeo.setIndex(soleIdx);
    soleGeo.computeVertexNormals();
    const soleMesh = new THREE.Mesh(soleGeo, soleMat);
    soleMesh.name = `Jutti_sole_${side}`;
    soleMesh.receiveShadow = true;
    soleMesh.userData.grab = { kind: 'foot', side };
    bone.add(soleMesh);
    ctx.geometries.push(soleGeo);

    // === 4. SOFT TAN LEATHER INSOLE BED ===
    const inGeo = new THREE.CircleGeometry(0.036, 20);
    inGeo.rotateX(-Math.PI / 2);
    inGeo.scale(0.95, 1.0, 2.25);
    inGeo.translate(footCenterOffset, floorY + 0.0078, zMid - 0.008);
    const inMesh = new THREE.Mesh(inGeo, insoleMat);
    inMesh.name = `Jutti_insole_${side}`;
    bone.add(inMesh);
    ctx.geometries.push(inGeo);

    // === 5. CONTINUOUS ANTIQUE GOLD PIPED COLLAR TRIM ===
    // Append front vamp U-edge so the gold trim traces cleanly around the entire opening
    const vampEdgePts: THREE.Vector3[] = [];
    for (let it = vampSegT; it >= 0; it--) {
      const i3 = it * 3;
      vampEdgePts.push(new THREE.Vector3(vampPos[i3], vampPos[i3 + 1] + 0.0008, vampPos[i3 + 2]));
    }
    if (collarRimPts.length >= 6) {
      const trimCurve = new THREE.CatmullRomCurve3(collarRimPts, false);
      const trimGeo = new THREE.TubeGeometry(trimCurve, 28, 0.0020, 6, false);
      const trimMesh = new THREE.Mesh(trimGeo, materials.gold);
      trimMesh.name = `Jutti_trim_${side}`;
      bone.add(trimMesh);
      ctx.geometries.push(trimGeo);
    }
    if (vampEdgePts.length >= 6) {
      const vampTrimCurve = new THREE.CatmullRomCurve3(vampEdgePts, false);
      const vampTrimGeo = new THREE.TubeGeometry(vampTrimCurve, 24, 0.0018, 6, false);
      const vampTrimMesh = new THREE.Mesh(vampTrimGeo, materials.gold);
      vampTrimMesh.name = `Jutti_vamp_trim_${side}`;
      bone.add(vampTrimMesh);
      ctx.geometries.push(vampTrimGeo);
    }
  }
}
