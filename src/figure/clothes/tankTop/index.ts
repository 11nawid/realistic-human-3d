import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildTankBodice } from './bodice';
import { buildTankStraps } from './straps';
import { buildTankTrim } from './trim';

export { buildTankBodice, tankTopY } from './bodice';
export { buildTankStraps } from './straps';
export { buildTankTrim } from './trim';

export function buildTankTop(ctx: BuildContext, materials: FigureMaterials): void {
  buildTankBodice(ctx, materials);
  buildTankStraps(ctx, materials);
  buildTankTrim(ctx, materials);
}
