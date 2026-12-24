import { ANATOMY } from '../../../core/dimensions';
import type { GrabMeta } from '../../../core/types';

export const RIGHT_KNEE_META: GrabMeta = { kind: 'knee', side: 'right' };
export const RIGHT_KNEE_RANGE_Y = { min: ANATOMY.kneeY - 0.065, max: ANATOMY.kneeY + 0.075 } as const;
