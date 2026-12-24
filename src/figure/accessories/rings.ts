import * as THREE from 'three';
import type { FigureMaterials } from '../core/materials';
import type { BuildContext, HandSide } from '../core/types';

/**
 * Adds dainty 22k gold finger rings on the ring fingers, sized directly from
 * the unified hand SDF cross-section so each band hugs the finger flush with
 * zero clipping into palmar flesh and zero floating gap.
 */
export function buildRings(ctx: BuildContext, materials: FigureMaterials): void {
  for (const side of ['left', 'right'] as HandSide[]) {
    const bone = ctx.bones[`${side}_ring_1`];
    if (!bone) continue;
    const fit = bone.userData.ringFit as
      | { radiusDorsal: number; radiusLat: number }
      | undefined;

    const tubeR = 0.00095;
    const clearance = 0.00040;
    const baseR = fit ? Math.max(fit.radiusDorsal, fit.radiusLat) + tubeR + clearance : 0.0098;
    const scaleX = fit ? (fit.radiusDorsal + tubeR + clearance) / baseR : 0.96;
    const scaleZ = fit ? (fit.radiusLat + tubeR + clearance) / baseR : 1.02;

    const geo = new THREE.TorusGeometry(baseR, tubeR, 14, 40);
    geo.rotateX(Math.PI * 0.5);
    geo.scale(scaleX, 1.0, scaleZ);
    const mesh = new THREE.Mesh(geo, materials.gold);
    mesh.name = `GoldRing_${side}`;
    mesh.position.set(0, -0.0185, 0);
    mesh.userData.grab = { kind: 'finger', side, finger: 'ring' };
    bone.add(mesh);
    ctx.geometries.push(geo);
  }
}
