import { ANATOMY } from '../../../core/dimensions';
import type { GrabMeta } from '../../../core/types';

export const RIGHT_CALF_META: GrabMeta = { kind: 'calf', side: 'right' };
export const RIGHT_CALF_RANGE_Y = { min: ANATOMY.ankleY + 0.03, max: ANATOMY.kneeY - 0.065 } as const;
