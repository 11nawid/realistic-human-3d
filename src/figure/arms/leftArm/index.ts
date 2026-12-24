import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildArmMesh } from '../shared/buildArm';

export function buildLeftArm(ctx: BuildContext, materials: FigureMaterials): void {
  buildArmMesh(ctx, materials, 'left');
}
