import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildFingerMesh } from '../shared/buildFinger';

export function buildRightRingFinger(ctx: BuildContext, materials: FigureMaterials): void {
  buildFingerMesh(ctx, materials, 'right', 'ring');
}
