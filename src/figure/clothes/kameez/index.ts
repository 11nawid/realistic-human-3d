import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildKameezBodice } from './bodice';
import { buildKameezBellSleeve } from './sleeves';
import { buildKameezTrim } from './trim';

export function buildKameez(ctx: BuildContext, materials: FigureMaterials): void {
  buildKameezBodice(ctx, materials);
  buildKameezBellSleeve(ctx, materials, 'left');
  buildKameezBellSleeve(ctx, materials, 'right');
  buildKameezTrim(ctx, materials);
}
