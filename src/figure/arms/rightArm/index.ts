import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildArmMesh } from '../shared/buildArm';

export function buildRightArm(ctx: BuildContext, materials: FigureMaterials): void {
  buildArmMesh(ctx, materials, 'right');
}
