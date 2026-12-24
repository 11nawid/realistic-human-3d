import type { FigureMaterials } from '../../../core/materials';
import type { BuildContext } from '../../../core/types';
import { buildPalmMesh } from '../../shared/buildPalm';

export function buildLeftPalm(ctx: BuildContext, materials: FigureMaterials): void {
  buildPalmMesh(ctx, materials, 'left');
}
