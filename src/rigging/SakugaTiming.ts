/**
 * Reusable Sakuga motion timing, anticipation, overshoot-settle, frame-lag,
 * and deterministic damped spring helpers.
 */

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easePower2InOut(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export function easeExpoOut(t: number): number {
  const c = clamp01(t);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

export function easeCubicOut(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Sakuga Anticipation -> Snap (expo.out) -> Overshoot + Settle curve.
 * - [0, anticipationFrac]: subtle counter-move down to -anticipationAmp
 * - [anticipationFrac, snapEndFrac]: explosive expo.out snap past 1.0 to 1 + overshootAmp
 * - [snapEndFrac, 1.0]: damped settle back to 1.0
 */
export function sakugaSnapWithOvershoot(
  t: number,
  anticipationFrac = 0.14,
  anticipationAmp = 0.08,
  snapEndFrac = 0.72,
  overshootAmp = 0.09
): number {
  const c = clamp01(t);
  if (c <= 0) return 0;
  if (c >= 1) return 1;

  if (c < anticipationFrac) {
    const u = c / Math.max(1e-5, anticipationFrac);
    return -anticipationAmp * Math.sin(u * Math.PI * 0.5);
  }

  if (c < snapEndFrac) {
    const u = (c - anticipationFrac) / Math.max(1e-5, snapEndFrac - anticipationFrac);
    const e = easeExpoOut(u);
    return -anticipationAmp * (1 - e) + (1 + overshootAmp) * e;
  }

  const u = (c - snapEndFrac) / Math.max(1e-5, 1 - snapEndFrac);
  const settle = Math.cos(u * Math.PI * 0.5) * Math.exp(-u * 2.4);
  return 1 + overshootAmp * settle;
}

/**
 * Evaluates a frame-lagged normalized progress value in [startFrame, endFrame]
 * shifted by `lagFrames` for hierarchical joint wave follow-through
 * (e.g. shoulder +0f -> elbow +3f -> wrist +6f -> fingers +8f).
 */
export function laggedFrameProgress(
  frame: number,
  startFrame: number,
  endFrame: number,
  lagFrames: number
): number {
  return clamp01((frame - lagFrames - startFrame) / Math.max(1e-5, endFrame - startFrame));
}

export interface SpringState1D {
  pos: number;
  vel: number;
}

/**
 * Single damped spring step: vel += (target - pos) * stiffness - vel * damping.
 */
export function stepSpring1D(
  state: SpringState1D,
  target: number,
  stiffness: number,
  damping: number,
  dt: number
): number {
  const accel = (target - state.pos) * stiffness - state.vel * damping;
  state.vel += accel * dt;
  state.pos += state.vel * dt;
  return state.pos;
}

/**
 * Deterministic multi-step spring evaluator: integrates a target function over a fixed lookback
 * window so scrubbing or jumping directly to any frame yields identical secondary physics.
 */
export function evaluateDeterministicSpring(
  frame: number,
  fps: number,
  targetAtFrame: (f: number) => number,
  stiffness: number,
  damping: number,
  lookbackFrames = 36
): SpringState1D {
  const startF = Math.max(0, Math.floor(frame) - lookbackFrames);
  const state: SpringState1D = {
    pos: targetAtFrame(startF),
    vel: 0,
  };
  const substeps = 2;
  const dt = 1 / (fps * substeps);

  for (let f = startF; f < frame; f++) {
    for (let s = 1; s <= substeps; s++) {
      const sampleF = Math.min(frame, f + s / substeps);
      stepSpring1D(state, targetAtFrame(sampleF), stiffness, damping, dt);
    }
  }
  return state;
}
