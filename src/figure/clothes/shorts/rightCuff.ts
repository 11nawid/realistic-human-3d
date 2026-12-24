import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildShortsCuff } from './cuff';

export function buildRightShortsCuff(ctx: BuildContext, materials: FigureMaterials): void {
  buildShortsCuff(ctx, materials, 'right');
}
