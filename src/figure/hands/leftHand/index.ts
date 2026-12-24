import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildUnifiedHandMesh } from '../shared/buildUnifiedHand';

export function buildLeftHand(ctx: BuildContext, materials: FigureMaterials): void {
  buildUnifiedHandMesh(ctx, materials, 'left');
}
