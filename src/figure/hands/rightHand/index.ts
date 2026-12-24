import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildUnifiedHandMesh } from '../shared/buildUnifiedHand';

export function buildRightHand(ctx: BuildContext, materials: FigureMaterials): void {
  buildUnifiedHandMesh(ctx, materials, 'right');
}
