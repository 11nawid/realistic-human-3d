import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { buildFootMesh } from '../shared/buildFoot';
import { buildLegMesh } from '../shared/buildLeg';

export * from './calf';
export * from './foot';
export * from './knee';
export * from './thigh';
export * from './toes';

export function buildRightLeg(ctx: BuildContext, materials: FigureMaterials): void {
  buildLegMesh(ctx, materials, 'right');
  buildFootMesh(ctx, materials, 'right');
}
