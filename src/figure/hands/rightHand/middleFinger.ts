import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildFingerMesh } from '../shared/buildFinger';

export function buildRightMiddleFinger(ctx: BuildContext, materials: FigureMaterials): void {
  buildFingerMesh(ctx, materials, 'right', 'middle');
}
