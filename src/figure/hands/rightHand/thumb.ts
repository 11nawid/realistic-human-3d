import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildFingerMesh } from '../shared/buildFinger';

export function buildRightThumb(ctx: BuildContext, materials: FigureMaterials): void {
  buildFingerMesh(ctx, materials, 'right', 'thumb');
}
