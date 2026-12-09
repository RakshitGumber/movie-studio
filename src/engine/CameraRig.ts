import * as THREE from 'three';

export type EasingName = 'power2.inOut' | 'expo.out' | 'cubic.inOut' | 'quad.out';
export type EasingFn = (t: number) => number;

export function getEasingFn(easing: EasingName | EasingFn): EasingFn {
  if (typeof easing === 'function') return easing;
  switch (easing) {
    case 'power2.inOut':
      return (t: number) => {
        const c = Math.max(0, Math.min(1, t));
        return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
      };
    case 'expo.out':
      return (t: number) => {
        const c = Math.max(0, Math.min(1, t));
        return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
      };
    case 'quad.out':
      return (t: number) => {
        const c = Math.max(0, Math.min(1, t));
        return 1 - (1 - c) * (1 - c);
      };
    case 'cubic.inOut':
    default:
      return (t: number) => {
        const c = Math.max(0, Math.min(1, t));
        return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
      };
  }
}

export interface CameraImpactSpike {
  frame: number;
  decayFrames: number;
  pitchAmp: number;
  rollAmp: number;
  yawAmp?: number;
  frequency?: number;
}

export interface CameraShotSpec {
  id: string;
  name: string;
  startFrame: number; // inclusive
  endFrame: number; // exclusive (or inclusive for final shot)
  fov: number | ((localT: number, frame: number) => number);
  positionCurve?: THREE.CatmullRomCurve3;
  lookAtCurve?: THREE.CatmullRomCurve3;
  evaluatePosition?: (easedT: number, localT: number, frame: number, out: THREE.Vector3) => THREE.Vector3;
  evaluateLookAt?: (easedT: number, localT: number, frame: number, out: THREE.Vector3) => THREE.Vector3;
  evaluateFocus: (easedT: number, localT: number, frame: number, out: THREE.Vector3) => {
    target: THREE.Vector3;
    bokehScale: number;
    focusRange: number;
  };
  easing: EasingName | EasingFn;
  handheldAmp?: number; // radians, default 0.0035
  impactSpikes?: CameraImpactSpike[];
}

export interface CameraRigEvalResult {
  shotIndex: number;
  shot: CameraShotSpec;
  localT: number;
  focusTarget: THREE.Vector3;
  bokehScale: number;
  focusRange: number;
}

/**
 * Nolan cinema camera sequencer:
 * - CatmullRomCurve3 splines with non-linear easing (never linear)
 * - Deterministic multi-frequency handheld breathing (+/- 0.0035 rad, spikeable on impact)
 * - Animated DepthOfField rack-focus targets
 */
export class CameraRig {
  private readonly shots: CameraShotSpec[];
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpFocus = new THREE.Vector3();
  private readonly eulerOffset = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly quatOffset = new THREE.Quaternion();

  constructor(shots: CameraShotSpec[]) {
    this.shots = shots;
  }

  public evaluate(frame: number, timeSec: number, camera: THREE.PerspectiveCamera): CameraRigEvalResult {
    let shotIndex = this.shots.length - 1;
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (frame >= s.startFrame && (frame < s.endFrame || i === this.shots.length - 1)) {
        shotIndex = i;
        break;
      }
    }

    const shot = this.shots[shotIndex];
    const span = Math.max(1, shot.endFrame - shot.startFrame);
    const localT = Math.max(0, Math.min(1, (frame - shot.startFrame) / span));
    const easeFn = getEasingFn(shot.easing);
    const easedT = easeFn(localT);

    // Position
    if (shot.evaluatePosition) {
      shot.evaluatePosition(easedT, localT, frame, this.tmpPos);
    } else if (shot.positionCurve) {
      shot.positionCurve.getPoint(easedT, this.tmpPos);
    }

    // LookAt
    if (shot.evaluateLookAt) {
      shot.evaluateLookAt(easedT, localT, frame, this.tmpLook);
    } else if (shot.lookAtCurve) {
      shot.lookAtCurve.getPoint(easedT, this.tmpLook);
    }

    // Focal length / FOV
    const fov = typeof shot.fov === 'function' ? shot.fov(localT, frame) : shot.fov;
    if (Math.abs(camera.fov - fov) > 1e-4) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    camera.position.copy(this.tmpPos);
    camera.lookAt(this.tmpLook);

    // Deterministic multi-frequency handheld breathing (+/- 0.0035 rad pitch/roll)
    const baseAmp = shot.handheldAmp ?? 0.0035;
    let pitch =
      baseAmp *
      (Math.sin(timeSec * 1.43) * 0.55 +
        Math.sin(timeSec * 3.17 + 1.2) * 0.3 +
        Math.sin(timeSec * 6.41 + 2.7) * 0.15);
    let roll =
      baseAmp *
      (Math.cos(timeSec * 1.19 + 0.6) * 0.55 +
        Math.sin(timeSec * 2.71 + 2.1) * 0.3 +
        Math.cos(timeSec * 5.63 + 0.4) * 0.15);
    let yaw =
      baseAmp *
      0.45 *
      (Math.sin(timeSec * 0.97 + 1.8) * 0.6 + Math.sin(timeSec * 2.39 + 0.5) * 0.4);

    // Impact spikes (head jolt, whip-turn, smash-cut impulse)
    if (shot.impactSpikes) {
      for (const spike of shot.impactSpikes) {
        const df = frame - spike.frame;
        if (df >= 0 && df <= spike.decayFrames * 2.5) {
          const env = Math.exp(-df / Math.max(1, spike.decayFrames));
          const freq = spike.frequency ?? 1.9;
          pitch += spike.pitchAmp * env * Math.sin(df * freq + 0.5);
          roll += spike.rollAmp * env * Math.cos(df * freq * 1.15);
          yaw += (spike.yawAmp ?? 0) * env * Math.sin(df * freq * 0.85);
        }
      }
    }

    this.eulerOffset.set(pitch, yaw, roll, 'YXZ');
    this.quatOffset.setFromEuler(this.eulerOffset);
    camera.quaternion.multiply(this.quatOffset);
    camera.updateMatrixWorld();

    const focus = shot.evaluateFocus(easedT, localT, frame, this.tmpFocus);

    return {
      shotIndex,
      shot,
      localT,
      focusTarget: focus.target,
      bokehScale: focus.bokehScale,
      focusRange: focus.focusRange,
    };
  }
}
