import { ANATOMY } from '../../../core/dimensions';
import type { GrabMeta } from '../../../core/types';

export const LEFT_KNEE_META: GrabMeta = { kind: 'knee', side: 'left' };
export const LEFT_KNEE_RANGE_Y = { min: ANATOMY.kneeY - 0.065, max: ANATOMY.kneeY + 0.075 } as const;
