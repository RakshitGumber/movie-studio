import * as THREE from 'three';
import { clamp01, easePower2InOut } from './SakugaTiming';

/**
 * Deterministic leg IK + footwork helpers shared by WarriorRig and AntagonistRig.
 * Every function here is a pure function of its inputs (frame index / travelled distance):
 * no clocks, no integration state, no randomness. A planted foot returns the exact same
 * world position for every frame of its stance, so feet never slide while bearing weight.
 */

/** World-space ankle target for one foot. */
export interface FootTarget {
  /** Ankle joint position in world space (sole sits ~ankleHeight below it). */
  position: THREE.Vector3;
  /** World yaw of the foot (same convention as the rig's root yaw). */
  yaw: number;
  /** Toe pitch in radians (+ = toe down / heel lift during push-off). */
  pitch?: number;
}

export interface LegJoints {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
}

const _q = new THREE.Quaternion();
const _qBase = new THREE.Quaternion();
const _qBend = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _target = new THREE.Vector3();
const _d = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _xb = new THREE.Vector3();
const _yb = new THREE.Vector3();
const _zb = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0);
const _Y = new THREE.Vector3(0, 1, 0);

/**
 * Analytic two-bone IK. The leg hangs along the hip's local -Y, the knee hinges about local X,
 * and `forwardSign` gives the character's local facing (-1: faces -Z like the warrior,
 * +1: faces +Z like the antagonist). Requires the rig's world matrices to be current.
 */
export function solveLegIK(
  leg: LegJoints,
  foot: FootTarget,
  thighLength: number,
  shinLength: number,
  forwardSign: 1 | -1
): void {
  const parent = leg.hip.parent!;
  parent.updateWorldMatrix(true, false);

  // Target in the hip's parent space
  _target.copy(foot.position);
  parent.worldToLocal(_target);
  _d.copy(_target).sub(leg.hip.position);

  const maxReach = (thighLength + shinLength) * 0.999;
  const minReach = Math.abs(thighLength - shinLength) + 0.02;
  const dist = THREE.MathUtils.clamp(_d.length(), minReach, maxReach);
  const dn = _d.lengthSq() > 1e-10 ? _d.normalize() : _d.set(0, -1, 0);

  // Knee pole = foot forward direction expressed in parent space
  const parentQuat = parent.getWorldQuaternion(_q).invert();
  _fwd.set(0, 0, forwardSign).applyAxisAngle(_Y, foot.yaw).applyQuaternion(parentQuat);
  // Orthogonalise forward against the leg axis
  _fwd.addScaledVector(dn, -_fwd.dot(dn));
  if (_fwd.lengthSq() < 1e-8) _fwd.set(0, 0, forwardSign);
  _fwd.normalize();

  // Basis: local -Y along the leg axis, local forward (forwardSign * Z) along the knee pole
  _yb.copy(dn).negate();
  _zb.copy(_fwd).multiplyScalar(forwardSign);
  _xb.crossVectors(_yb, _zb).normalize();
  _zb.crossVectors(_xb, _yb).normalize();
  _m.makeBasis(_xb, _yb, _zb);
  _qBase.setFromRotationMatrix(_m);

  // Law of cosines: thigh swings forward off the hip->ankle axis, knee folds back
  const cosHip = (thighLength * thighLength + dist * dist - shinLength * shinLength) / (2 * thighLength * dist);
  const hipAngle = Math.acos(THREE.MathUtils.clamp(cosHip, -1, 1));
  const cosKnee = (thighLength * thighLength + shinLength * shinLength - dist * dist) / (2 * thighLength * shinLength);
  const kneeBend = Math.PI - Math.acos(THREE.MathUtils.clamp(cosKnee, -1, 1));

  // Forward swing is +X rotation for a -Z facing leg and -X rotation for a +Z facing leg
  _qBend.setFromAxisAngle(_X, -forwardSign * hipAngle);
  leg.hip.quaternion.copy(_qBase).multiply(_qBend);
  leg.knee.quaternion.setFromAxisAngle(_X, forwardSign * kneeBend);

  // Ankle: keep the sole level in world space at the requested yaw / toe pitch
  leg.hip.updateWorldMatrix(false, false);
  leg.knee.updateWorldMatrix(false, false);
  const kneeWorld = leg.knee.getWorldQuaternion(_q);
  const desired = _qBend.setFromEuler(new THREE.Euler(forwardSign * (foot.pitch ?? 0), foot.yaw, 0, 'YXZ'));
  leg.ankle.quaternion.copy(kneeWorld.invert().multiply(desired));
}

// ---------------------------------------------------------------------------------------------
// Discrete step sequences (turns, pivots, braced steps)
// ---------------------------------------------------------------------------------------------

export interface FootPlant {
  x: number;
  z: number;
  yaw: number;
}

export interface StepKey {
  foot: 'left' | 'right';
  startFrame: number;
  endFrame: number;
  to: FootPlant;
  /** Peak lift of the ankle during the swing (m). */
  lift?: number;
}

export interface StepSequence {
  initial: { left: FootPlant; right: FootPlant };
  steps: StepKey[];
}

/**
 * Evaluates one foot of a step sequence. Outside a step's [start, end] window the foot is
 * planted at its last landing spot (identical vector every frame -> zero foot sliding).
 */
export function evaluateStepFoot(
  seq: StepSequence,
  side: 'left' | 'right',
  frame: number,
  ankleHeight: number,
  out: FootTarget
): FootTarget {
  let from = seq.initial[side];
  for (const step of seq.steps) {
    if (step.foot !== side) continue;
    if (frame <= step.startFrame) break;
    if (frame >= step.endFrame) {
      from = step.to;
      continue;
    }
    const t = clamp01((frame - step.startFrame) / Math.max(1e-5, step.endFrame - step.startFrame));
    const e = easePower2InOut(t);
    const lift = (step.lift ?? 0.12) * Math.sin(Math.PI * t);
    out.position.set(
      THREE.MathUtils.lerp(from.x, step.to.x, e),
      ankleHeight + lift,
      THREE.MathUtils.lerp(from.z, step.to.z, e)
    );
    out.yaw = lerpAngle(from.yaw, step.to.yaw, e);
    // Heel-lift on push-off, toe-down settling on landing
    out.pitch = 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t);
    return out;
  }
  out.position.set(from.x, ankleHeight, from.z);
  out.yaw = from.yaw;
  out.pitch = 0;
  return out;
}

/** 0..1 swing weight of a foot (0 = planted). Used to drive weight shift / cloth. */
export function stepSwingAmount(seq: StepSequence, side: 'left' | 'right', frame: number): number {
  for (const step of seq.steps) {
    if (step.foot !== side) continue;
    if (frame > step.startFrame && frame < step.endFrame) {
      return Math.sin(Math.PI * clamp01((frame - step.startFrame) / (step.endFrame - step.startFrame)));
    }
  }
  return 0;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ---------------------------------------------------------------------------------------------
// Distance-parameterised run cycle
// ---------------------------------------------------------------------------------------------

export interface RunCycleParams {
  /** Distance between consecutive opposite-foot plants (m). */
  stepLength: number;
  /** Half of the body travel during which a foot stays planted (m). < stepLength/2 gives a flight phase. */
  stanceHalf: number;
  /** Lateral half-width between foot tracks (m). */
  trackHalfWidth: number;
  /** Swing apex height above the ankle rest height (m). */
  swingLift: number;
  /** Distance offset of the first left-foot plant (m). */
  phase: number;
}

/**
 * Pure run/walk cycle driven only by travelled distance `s` along a straight path.
 * Left foot plants at s = phase + 2kL, right foot at s = phase + (2k+1)L. During stance
 * (|s - plantS| <= stanceHalf) the ankle sits on the exact plant point, otherwise it swings on
 * an arc from the previous plant to the next one. Because the plant point only depends on k,
 * a stance foot is bit-identical across frames: no sliding.
 */
export function evaluateRunFoot(
  side: 'left' | 'right',
  s: number,
  origin: THREE.Vector3,
  heading: THREE.Vector3,
  yaw: number,
  ankleHeight: number,
  p: RunCycleParams,
  out: FootTarget,
  lateralSign: 1 | -1 = 1
): { target: FootTarget; swing: number; along: number } {
  const L = p.stepLength;
  const offset = p.phase + (side === 'left' ? 0 : L);
  const cycle = 2 * L;
  const k = Math.floor((s - offset + p.stanceHalf) / cycle);
  const plantS = offset + k * cycle;
  const nextS = plantS + cycle;

  // Lateral axis (heading x up)
  const latX = -heading.z * lateralSign;
  const latZ = heading.x * lateralSign;
  const lat = (side === 'left' ? -1 : 1) * p.trackHalfWidth;

  const place = (ps: number, target: THREE.Vector3) =>
    target.set(origin.x + heading.x * ps + latX * lat, ankleHeight, origin.z + heading.z * ps + latZ * lat);

  const rel = s - plantS;
  if (rel <= p.stanceHalf) {
    place(plantS, out.position);
    out.yaw = yaw;
    out.pitch = rel > 0 ? 0.45 * clamp01(rel / p.stanceHalf) : 0;
    return { target: out, swing: 0, along: plantS - s };
  }

  const swingT = clamp01((rel - p.stanceHalf) / Math.max(1e-5, cycle - 2 * p.stanceHalf));
  const e = swingT * swingT * (3 - 2 * swingT);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  place(plantS, a);
  place(nextS, b);
  out.position.lerpVectors(a, b, e);
  out.position.y = ankleHeight + p.swingLift * Math.sin(Math.PI * swingT) * (0.6 + 0.4 * (1 - swingT));
  out.yaw = yaw;
  out.pitch = 0.5 * (1 - swingT) - 0.2 * swingT;
  return { target: out, swing: Math.sin(Math.PI * swingT), along: THREE.MathUtils.lerp(plantS, nextS, e) - s };
}
