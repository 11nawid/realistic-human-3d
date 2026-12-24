import { ANATOMY } from '../../../core/dimensions';
import type { GrabMeta } from '../../../core/types';

export const LEFT_CALF_META: GrabMeta = { kind: 'calf', side: 'left' };
export const LEFT_CALF_RANGE_Y = { min: ANATOMY.ankleY + 0.03, max: ANATOMY.kneeY - 0.065 } as const;
