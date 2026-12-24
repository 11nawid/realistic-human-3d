/**
 * Pure second-order spring-damper solver for realistic soft-tissue and cloth motion.
 */
export interface Spring1D {
  value: number;
  velocity: number;
}

export function stepSpring1D(
  state: Spring1D,
  target: number,
  stiffness: number,
  damping: number,
  dt: number
): Spring1D {
  const safeDt = Math.max(0, Math.min(dt, 0.05));
  const accel = stiffness * (target - state.value) - damping * state.velocity;
  const velocity = state.velocity + accel * safeDt;
  const value = state.value + velocity * safeDt;
  return {
    value: Number.isFinite(value) ? value : target,
    velocity: Number.isFinite(velocity) ? velocity : 0,
  };
}

export function stepClothVertex(
  offset: number,
  velocity: number,
  targetOffset: number,
  stiffness: number,
  damping: number,
  maxDisplacement: number,
  dt: number
): [number, number] {
  const safeDt = Math.max(0, Math.min(dt, 0.05));
  const force = stiffness * (targetOffset - offset) - damping * velocity;
  let nextVel = velocity + force * safeDt;
  let nextOff = offset + nextVel * safeDt;
  if (Math.abs(nextOff) > maxDisplacement) {
    nextOff = Math.sign(nextOff) * maxDisplacement;
    nextVel *= -0.25;
  }
  if (!Number.isFinite(nextOff) || !Number.isFinite(nextVel)) {
    return [0, 0];
  }
  return [nextOff, nextVel];
}
