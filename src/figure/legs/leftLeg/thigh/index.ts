import { ANATOMY } from '../../../core/dimensions';
import type { GrabMeta } from '../../../core/types';

export const LEFT_THIGH_META: GrabMeta = { kind: 'thigh', side: 'left' };
export const LEFT_THIGH_RANGE_Y = { min: ANATOMY.kneeY + 0.075, max: ANATOMY.hipJointY } as const;
