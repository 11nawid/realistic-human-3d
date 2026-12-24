import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildLeftShortsCuff } from './leftCuff';
import { buildShortsPelvis } from './pelvis';
import { buildRightShortsCuff } from './rightCuff';

export { buildLeftShortsCuff } from './leftCuff';
export { buildShortsPelvis } from './pelvis';
export { buildRightShortsCuff } from './rightCuff';
export { shortsSkinWeights } from './weights';

export function buildShorts(ctx: BuildContext, materials: FigureMaterials): void {
  buildShortsPelvis(ctx, materials);
  buildLeftShortsCuff(ctx, materials);
  buildRightShortsCuff(ctx, materials);
}
