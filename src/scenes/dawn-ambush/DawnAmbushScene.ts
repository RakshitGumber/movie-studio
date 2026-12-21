import * as THREE from 'three';
import { CameraRig, type CameraShotSpec } from '../../engine/CameraRig';
import { WindField } from '../../engine/WindField';
import type { SceneFrameState, StudioScene } from '../../engine/types';
import { WarriorRig, WARRIOR_ANKLE_HEIGHT, type WarriorPose } from '../../rigging/WarriorRig';
import { AntagonistRig, ANTAGONIST_ANKLE_HEIGHT, type AfterimagePose } from '../../rigging/AntagonistRig';
import {
  evaluateRunFoot,
  evaluateStepFoot,
  stepSwingAmount,
  type FootPlant,
  type FootTarget,
  type RunCycleParams,
  type StepSequence,
} from '../../rigging/Footwork';
import {
  clamp01,
  easeExpoOut,
  easePower2InOut,
  laggedFrameProgress,
  sakugaSnapWithOvershoot,
  smoothstep,
} from '../../rigging/SakugaTiming';
import { buildDawnEnvironment, type DawnEnvironment } from './environment';
import { CloneShatter } from './shatter';

const FPS = 24;
const TOTAL_FRAMES = 312; // 13.0s clone-fight cut

// === BEAT TIMELINE (frames @ 24fps) ===
const SHOT2_START = 104; // beat 2: turn around (footwork) -> copy A behind him
const SHOT3_START = 164; // beat 3: scared turn back (footwork) -> original still down the street
const SHOT4_START = 204; // beat 4: senses ambush, copy B sprints in from the right side
const SHOT5_START = 226; // beat 5: copy B closes from frame-left, raise + swing through it -> shatter
const IMPACT_FRAME = 249;

// === WORLD LAYOUT ===
const ORIGINAL_POS = new THREE.Vector3(-0.95, 0, -16.5);
const COPY_A_POS = new THREE.Vector3(-0.5, 0, 5.4);
// Copy B: diagonal sprint out of the right-hand arcade toward the warrior's right flank
const RUN_START = new THREE.Vector3(5.0, 0, -9.4);
const RUN_END = new THREE.Vector3(1.62, 0, -0.42);
const RUN_FRAME_START = 204;
const RUN_FRAME_END = IMPACT_FRAME;
const RUN_HEADING = RUN_END.clone().sub(RUN_START).normalize();
const RUN_DISTANCE = RUN_END.distanceTo(RUN_START);
const RUN_YAW = Math.atan2(RUN_HEADING.x, RUN_HEADING.z); // antagonist forward is local +Z
const RUN_LEAN = 0.24;
const RUN_CYCLE: RunCycleParams = {
  stepLength: 1.25,
  stanceHalf: 0.3,
  trackHalfWidth: 0.075,
  swingLift: 0.2,
  phase: 0.2,
};
// Warrior's final facing toward copy B (warrior forward = local -Z)
const FACE_COPY_YAW = -1.1;
// Mid-blade velocity direction at contact from FK of the swing keys: (-0.255, -0.829, -0.498), a
// diagonal from his upper right down across to his left. Vertical part damped so fragments carry
// across the street along the cut instead of burying themselves in the flagstones.
const SWING_DIR = new THREE.Vector3(-0.255, -0.829 * 0.35, -0.498).normalize();

/** Copy B distance travelled along its run line (pure function of frame). */
function copyRunDistance(frame: number): number {
  const t = clamp01((frame - RUN_FRAME_START) / (RUN_FRAME_END - RUN_FRAME_START));
  // Flat-out sprint that bleeds speed into the final lunge (~10 m/s -> ~2.4 m/s)
  return RUN_DISTANCE * (0.3 * t + 0.7 * (1 - Math.pow(1 - t, 2)));
}

/** World plant for a foot at root-local offset (lx, lz) of a root at (cx, cz) with yaw. */
function plant(cx: number, cz: number, yaw: number, lx: number, lz: number): FootPlant {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: cx + lx * c + lz * s, z: cz - lx * s + lz * c, yaw };
}

// === WARRIOR FOOTWORK (step sequences; every plant is a fixed world point) ===
const W_STANCE_L = { x: -0.16, z: 0.05 };
const W_STANCE_R = { x: 0.16, z: -0.07 };
const TURN_START_YAW = 0.14;
const TURNED_YAW = Math.PI;
const RECOIL_Z = -0.16; // world z shift of his weight when he recoils from copy A
const TURN_BACK_YAW = 0.06;

/** Beat 2: two-step pivot turn to face +Z, then a scared recoil half-step. */
const TURN_AROUND_STEPS: StepSequence = {
  initial: {
    left: plant(0, 0, TURN_START_YAW, W_STANCE_L.x, W_STANCE_L.z),
    right: plant(0, 0, TURN_START_YAW, W_STANCE_R.x, W_STANCE_R.z),
  },
  steps: [
    // Right foot swings back around the left (pivot on the left ball)
    { foot: 'right', startFrame: 106, endFrame: 113, to: plant(0, 0, 1.75, 0.17, 0.02), lift: 0.11 },
    // Left foot follows through to the new facing
    { foot: 'left', startFrame: 111, endFrame: 118, to: plant(0, 0, TURNED_YAW, -0.17, 0.04), lift: 0.12 },
    // Right foot squares the stance
    { foot: 'right', startFrame: 117, endFrame: 123, to: plant(0, 0, TURNED_YAW, 0.17, -0.08), lift: 0.07 },
    // Scared recoil: right foot slides back half a step (lifts, lands behind)
    { foot: 'right', startFrame: 134, endFrame: 141, to: plant(0, RECOIL_Z, TURNED_YAW, 0.2, 0.22), lift: 0.06 },
  ],
};

/** Beat 3: scared turn back to the front street (-Z) the way he came. */
const TURN_BACK_STEPS: StepSequence = {
  initial: {
    left: TURN_AROUND_STEPS.steps[1].to,
    right: TURN_AROUND_STEPS.steps[3].to,
  },
  steps: [
    { foot: 'left', startFrame: 167, endFrame: 174, to: plant(0, -0.05, 1.6, -0.17, 0.0), lift: 0.12 },
    { foot: 'right', startFrame: 171, endFrame: 179, to: plant(0, 0, TURN_BACK_YAW, 0.17, -0.06), lift: 0.12 },
    { foot: 'left', startFrame: 177, endFrame: 184, to: plant(0, 0, TURN_BACK_YAW, -0.18, 0.08), lift: 0.08 },
  ],
};

/** Beats 4-5: braced pivot toward copy B, then the lunge step into the swing. */
const BRACE_AND_SWING_STEPS: StepSequence = {
  initial: {
    left: TURN_BACK_STEPS.steps[2].to,
    right: TURN_BACK_STEPS.steps[1].to,
  },
  steps: [
    // Right foot drops back into a power stance
    { foot: 'right', startFrame: 220, endFrame: 227, to: plant(0, 0, -0.75, 0.2, 0.2), lift: 0.08 },
    // Left foot leads toward the incoming copy
    { foot: 'left', startFrame: 225, endFrame: 233, to: plant(0, 0, FACE_COPY_YAW, -0.18, -0.2), lift: 0.1 },
    // Lunge into the cut
    { foot: 'left', startFrame: 243, endFrame: 248, to: plant(0.18, -0.08, FACE_COPY_YAW, -0.2, -0.42), lift: 0.09 },
  ],
};

/**
 * Clone-fight edit of "Dawn Street Ambush"
 * - Shot 1 (0-104):   85mm tight OTS standoff + "Long time no see." + grip + sixth-sense freeze + coil
 * - Shot 2 (104-164): 35mm full-figure turn around with planted footwork -> copy A standing behind him
 * - Shot 3 (164-204): 35mm rear wide, scared turn back with footwork -> original still down the street
 * - Shot 4 (204-244): 32mm front-left wide, copy B sprints in from the right with a run cycle + afterimages
 * - Shot 5 (244-312): 30mm reverse wide, greatsword raise + swing, copy B shatters along the swing
 */
export class DawnAmbushScene implements StudioScene {
  public readonly id = 'dawn-ambush';
  public readonly title = 'Dawn Street Ambush';
  public readonly fps = FPS;
  public readonly totalFrames = TOTAL_FRAMES;

  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly windField: WindField;

  private readonly env: DawnEnvironment;
  private readonly warrior: WarriorRig;
  /** Original antagonist down the street. */
  private readonly antagonist: AntagonistRig;
  /** Copy A: appears behind the warrior. */
  private readonly copyA: AntagonistRig;
  /** Copy B: sprints in from the side and is shattered. */
  private readonly copyB: AntagonistRig;
  private readonly shatter: CloneShatter;
  private readonly cameraRig: CameraRig;

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly leftFoot: FootTarget = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private readonly rightFoot: FootTarget = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private readonly copyLeftFoot: FootTarget = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private readonly copyRightFoot: FootTarget = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };

  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, 1920 / 803, 0.15, 240);
    this.windField = new WindField(new THREE.Vector3(0.22, 0, -0.97), 0.45);

    this.env = buildDawnEnvironment(this.scene, this.windField);

    this.warrior = new WarriorRig();
    this.scene.add(this.warrior.root);

    this.antagonist = new AntagonistRig();
    this.copyA = new AntagonistRig();
    this.copyB = new AntagonistRig();
    this.copyA.root.name = 'AntagonistCopyA';
    this.copyB.root.name = 'AntagonistCopyB';
    for (const rig of [this.antagonist, this.copyA, this.copyB]) {
      this.scene.add(rig.root);
      for (const ghost of rig.afterimages) this.scene.add(ghost.group);
    }

    this.shatter = new CloneShatter({
      impactFrame: IMPACT_FRAME,
      origin: this.copyBPosition(IMPACT_FRAME, new THREE.Vector3()),
      yaw: RUN_YAW,
      swingDir: SWING_DIR,
      fadeFrames: 24,
    });
    this.scene.add(this.shatter.mesh);

    this.cameraRig = new CameraRig(this.buildShotSpecs());
  }

  private copyBPosition(frame: number, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(RUN_START).addScaledVector(RUN_HEADING, copyRunDistance(frame));
  }

  private copyBVelocity(frame: number, out = new THREE.Vector3()): THREE.Vector3 {
    if (frame < RUN_FRAME_START || frame > RUN_FRAME_END) return out.set(0, 0, 0);
    const ds = (copyRunDistance(frame + 0.5) - copyRunDistance(frame - 0.5)) * FPS;
    return out.copy(RUN_HEADING).multiplyScalar(ds);
  }

  private buildShotSpecs(): CameraShotSpec[] {
    // SHOT 1 (0..104): 85mm-feel (fov 24) f/2.0 tight intimate OTS — protagonist's cheek, jaw, helm side &
    // upper pauldron flush on the RIGHT border, opening left & center down the dawn street to the antagonist.
    const shot1Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.24, 1.79, 1.04),
      new THREE.Vector3(0.245, 1.792, 0.99),
      new THREE.Vector3(0.25, 1.794, 0.95),
      new THREE.Vector3(0.255, 1.795, 0.91),
    ]);
    const shot1Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 1.56, -16.5),
      new THREE.Vector3(-0.31, 1.56, -16.5),
      new THREE.Vector3(-0.27, 1.56, -16.5),
      new THREE.Vector3(-0.22, 1.56, -16.5),
    ]);

    // SHOT 2 (104..164): 35mm-ish full-figure front three-quarter looking +Z so the turn's footwork reads
    // and copy A stands framed in the sunlit rear corridor behind him.
    const shot2Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.25, 1.02, -4.1),
      new THREE.Vector3(-1.18, 1.03, -4.0),
      new THREE.Vector3(-1.1, 1.04, -3.88),
    ]);
    const shot2Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.25, 0.92, 4.0),
      new THREE.Vector3(0.1, 0.95, 4.0),
      new THREE.Vector3(0.0, 0.97, 4.0),
    ]);

    // SHOT 3 (164..204): rear wide looking -Z down the bright street (original far down the street).
    const shot3Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.7, 1.08, 4.3),
      new THREE.Vector3(1.66, 1.09, 4.15),
      new THREE.Vector3(1.62, 1.1, 4.0),
    ]);
    const shot3Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.45, 0.95, -6.0),
      new THREE.Vector3(-0.42, 0.96, -6.0),
      new THREE.Vector3(-0.4, 0.97, -6.0),
    ]);

    // SHOT 4 (204..226): low rear three-quarter; he senses the ambush, copy B sprints out of the right arcade.
    const shot4Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.3, 0.96, 3.15),
      new THREE.Vector3(1.27, 0.97, 3.05),
      new THREE.Vector3(1.24, 0.98, 2.95),
    ]);
    const shot4Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.25, 0.92, -6.0),
      new THREE.Vector3(0.05, 0.93, -6.0),
      new THREE.Vector3(0.35, 0.94, -6.0),
    ]);

    // SHOT 5 (226..312): front-left wide; copy B charges in from frame-left, blade cuts toward camera.
    const shot5Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.05, 1.32, -4.75),
      new THREE.Vector3(-1.0, 1.34, -4.65),
      new THREE.Vector3(-0.95, 1.36, -4.55),
    ]);
    const shot5Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.0, 1.0, -0.25),
      new THREE.Vector3(0.92, 1.0, -0.2),
      new THREE.Vector3(0.85, 1.0, -0.15),
    ]);

    return [
      {
        id: 'shot-1',
        name: 'SHOT 1 — 85mm Tight OTS Standoff',
        startFrame: 0,
        endFrame: 104,
        fov: 24,
        positionCurve: shot1Pos,
        lookAtCurve: shot1Look,
        easing: 'power2.inOut',
        handheldAmp: 0.0028,
        impactSpikes: [
          { frame: 77, decayFrames: 6, pitchAmp: 0.0055, rollAmp: 0.0045, frequency: 2.2 },
        ],
        evaluateFocus: (_easedT, _localT, frame, out) => {
          // Tack-sharp on distant white-cloaked antagonist (f0..76), shallow f/2.0 bokeh on near cheek/pauldron;
          // at f78 sixth-sense beat, snap rack-focus cleanly onto his tensing cheek & pauldron!
          const rackToHero = smoothstep(77, 88, frame);
          const xFocus = THREE.MathUtils.lerp(-0.95, 0.62, rackToHero);
          const yFocus = THREE.MathUtils.lerp(1.42, 1.75, rackToHero);
          const zFocus = THREE.MathUtils.lerp(-16.5, -0.04, rackToHero);
          out.set(xFocus, yFocus, zFocus);
          return {
            target: out,
            bokehScale: THREE.MathUtils.lerp(2.7, 3.1, rackToHero),
            focusRange: THREE.MathUtils.lerp(8.2, 1.8, rackToHero),
          };
        },
      },
      {
        id: 'shot-2',
        name: 'SHOT 2 — Turn Around: Copy Behind',
        startFrame: SHOT2_START,
        endFrame: SHOT3_START,
        fov: 34,
        positionCurve: shot2Pos,
        lookAtCurve: shot2Look,
        easing: 'power2.inOut',
        handheldAmp: 0.0036,
        impactSpikes: [
          { frame: 104, decayFrames: 5, pitchAmp: 0.012, rollAmp: 0.014, yawAmp: 0.012, frequency: 2.4 },
          { frame: 124, decayFrames: 6, pitchAmp: 0.008, rollAmp: 0.01, frequency: 2.8 },
        ],
        evaluateFocus: (_easedT, _localT, frame, out) => {
          // Warrior sharp through the turn, then rack onto copy A as he sees it
          const rack = smoothstep(118, 128, frame);
          out.set(
            THREE.MathUtils.lerp(0, COPY_A_POS.x, rack),
            THREE.MathUtils.lerp(1.2, 1.3, rack),
            THREE.MathUtils.lerp(0, COPY_A_POS.z, rack)
          );
          return { target: out, bokehScale: 1.8, focusRange: THREE.MathUtils.lerp(4.0, 7.0, rack) };
        },
      },
      {
        id: 'shot-3',
        name: 'SHOT 3 — Turn Back: Original Still There',
        startFrame: SHOT3_START,
        endFrame: SHOT4_START,
        fov: 34,
        positionCurve: shot3Pos,
        lookAtCurve: shot3Look,
        easing: 'expo.out',
        handheldAmp: 0.004,
        impactSpikes: [
          { frame: 168, decayFrames: 5, pitchAmp: 0.014, rollAmp: 0.016, yawAmp: 0.012, frequency: 2.6 },
        ],
        evaluateFocus: (_easedT, _localT, frame, out) => {
          const rack = easeExpoOut(clamp01((frame - 182) / 10));
          out.set(
            THREE.MathUtils.lerp(0, ORIGINAL_POS.x, rack),
            THREE.MathUtils.lerp(1.2, 1.42, rack),
            THREE.MathUtils.lerp(0, ORIGINAL_POS.z, rack)
          );
          return { target: out, bokehScale: 2.2, focusRange: THREE.MathUtils.lerp(4.0, 9.0, rack) };
        },
      },
      {
        id: 'shot-4',
        name: 'SHOT 4 — Ambush: Copy Sprints In',
        startFrame: SHOT4_START,
        endFrame: SHOT5_START,
        fov: 34,
        positionCurve: shot4Pos,
        lookAtCurve: shot4Look,
        easing: 'power2.inOut',
        handheldAmp: 0.0045,
        impactSpikes: [
          { frame: 214, decayFrames: 5, pitchAmp: 0.012, rollAmp: 0.012, yawAmp: 0.01, frequency: 2.6 },
        ],
        evaluateFocus: (_easedT, _localT, frame, out) => {
          // Track copy B, pulled toward the warrior as it closes in
          this.copyBPosition(frame, out);
          out.y = 1.1;
          return { target: out, bokehScale: 1.6, focusRange: 6.5 };
        },
      },
      {
        id: 'shot-5',
        name: 'SHOT 5 — Swing & Shatter',
        startFrame: SHOT5_START,
        endFrame: TOTAL_FRAMES,
        fov: 30,
        positionCurve: shot5Pos,
        lookAtCurve: shot5Look,
        easing: 'power2.inOut',
        handheldAmp: 0.003,
        impactSpikes: [
          { frame: 226, decayFrames: 5, pitchAmp: 0.01, rollAmp: 0.01, frequency: 2.6 },
          { frame: IMPACT_FRAME, decayFrames: 7, pitchAmp: 0.02, rollAmp: 0.018, yawAmp: 0.014, frequency: 2.2 },
        ],
        evaluateFocus: (_easedT, _localT, frame, out) => {
          // Follow copy B in, then hold the cut point
          if (frame < IMPACT_FRAME) this.copyBPosition(frame, out).lerp(this.tmpVecB.set(0.85, 0, -0.25), 0.4);
          else out.set(0.85, 0, -0.25);
          out.y = 1.1;
          return { target: out, bokehScale: 2.0, focusRange: 5.0 };
        },
      },
    ];
  }

  public update(frameIndex: number, timeSec: number): SceneFrameState {
    // === 1. WIND FIELD & SPEED-WAKE IMPULSE ===
    this.windField.setTime(timeSec);

    let dustFreezeFactor = 0;
    let wakeSurge = 0;

    if (frameIndex < 72) {
      this.windField.setWind(new THREE.Vector3(0.32, 0, -0.94), 0.48);
      this.windField.clearWake();
    } else if (frameIndex >= 72 && frameIndex <= 76) {
      // Sixth-sense 4-frame dust freeze!
      dustFreezeFactor = 1.0;
      this.windField.setWind(new THREE.Vector3(0.05, 0, -0.99), 0.08);
      this.windField.clearWake();
    } else if (frameIndex > 76 && frameIndex < SHOT2_START) {
      // Ominous rear wind surge (+Z -> -Z)
      const gustT = smoothstep(76, 92, frameIndex);
      this.windField.setWind(new THREE.Vector3(0.14, 0, -0.99), THREE.MathUtils.lerp(0.3, 1.95, gustT));
      this.windField.clearWake();
    } else if (frameIndex < SHOT3_START) {
      this.windField.setWind(new THREE.Vector3(-0.35, 0, -0.93), 1.2);
      this.windField.clearWake();
    } else if (frameIndex < SHOT4_START) {
      this.windField.setWind(new THREE.Vector3(-0.48, 0, -0.88), 1.3);
      this.windField.clearWake();
    } else if (frameIndex <= IMPACT_FRAME) {
      // Copy B's sprint drags a wind-shear wake behind it
      this.windField.setWind(new THREE.Vector3(-0.3, 0, -0.95), 1.1);
      const p = this.copyBPosition(frameIndex, this.tmpVecA);
      const wakeEnv = smoothstep(206, 212, frameIndex) * (1 - smoothstep(244, 250, frameIndex));
      wakeSurge = wakeEnv * 1.4;
      this.windField.setWake(
        this.tmpVecB.copy(p).addScaledVector(RUN_HEADING, -1.0).setY(0.9),
        new THREE.Vector3(RUN_HEADING.x, 0.15, RUN_HEADING.z),
        3.6 * wakeEnv,
        3.6
      );
    } else {
      // Shatter blast along the swing, decaying
      const decel = Math.exp(-(frameIndex - IMPACT_FRAME) / 8.5);
      this.windField.setWind(new THREE.Vector3(-0.25, 0, -0.96), 0.55 + decel * 1.65);
      this.windField.clearWake();
      wakeSurge = decel * 1.2;
    }

    // === 2. WARRIOR PROTAGONIST KINEMATICS ===
    this.updateWarrior(frameIndex);

    // === 3. ORIGINAL + 2 COPIES (full AntagonistRig instances) & SHATTER ===
    this.updateOriginal(frameIndex);
    this.updateCopyA(frameIndex);
    this.updateCopyB(frameIndex);
    this.shatter.update(frameIndex, FPS);

    // === 4. NOLAN CAMERA RIG & DEPTH OF FIELD ===
    const camResult = this.cameraRig.evaluate(frameIndex, timeSec, this.camera);

    // === 5. ENVIRONMENT ===
    this.env.update(timeSec, this.camera.position, dustFreezeFactor, wakeSurge);

    // === 6. CINEMA SUBTITLE ("Long time no see." on f40-78) ===
    let subtitle = '';
    let subtitleOpacity = 0;
    if (frameIndex >= 40 && frameIndex <= 78) {
      subtitle = 'Long time no see.';
      const fadeIn = smoothstep(40, 45, frameIndex);
      const fadeOut = 1 - smoothstep(73, 78, frameIndex);
      subtitleOpacity = fadeIn * fadeOut;
    }

    return {
      shotIndex: camResult.shotIndex,
      shotName: camResult.shot.name,
      subtitle,
      subtitleOpacity,
      focusTarget: camResult.focusTarget,
      bokehScale: camResult.bokehScale,
      focusRange: camResult.focusRange,
    };
  }

  /** Fills the warrior's two foot targets from a step sequence and returns swing weights. */
  private warriorFeet(seq: StepSequence, frame: number): { swingL: number; swingR: number } {
    evaluateStepFoot(seq, 'left', frame, WARRIOR_ANKLE_HEIGHT, this.leftFoot);
    evaluateStepFoot(seq, 'right', frame, WARRIOR_ANKLE_HEIGHT, this.rightFoot);
    return { swingL: stepSwingAmount(seq, 'left', frame), swingR: stepSwingAmount(seq, 'right', frame) };
  }

  /** Pelvis weight shift: sits over the planted foot while the other one swings. */
  private weightShift(swingL: number, swingR: number, out: THREE.Vector3): THREE.Vector3 {
    // Root-local: shift toward the stance foot (+X = right) and dip slightly at mid-swing
    return out.set((swingL - swingR) * 0.05, -Math.max(swingL, swingR) * 0.025, 0);
  }

  private updateWarrior(frame: number): void {
    const breath = Math.sin((frame / FPS) * 1.8) * 0.015;

    if (frame < 104) {
      // SHOT 1: Tight right-border OTS stance — bladed torso so cheek/jaw/helm & upper pauldron
      // frame the right border cleanly while his gaze locks straight down the bright street at -Z.
      // Hierarchical grip tighten on f48-76 (shoulder +0f -> elbow +3f -> wrist +6f -> fingers +8f)
      const gShoulder = easePower2InOut(laggedFrameProgress(frame, 48, 66, 0));
      const gElbow = easePower2InOut(laggedFrameProgress(frame, 48, 66, 3));
      const gWrist = easePower2InOut(laggedFrameProgress(frame, 48, 66, 6));
      const gFingers = easePower2InOut(laggedFrameProgress(frame, 48, 66, 8));

      const coil = easePower2InOut(clamp01((frame - 94) / 10));
      const rearSense = smoothstep(76, 92, frame);

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(0.72, 0, 0),
          rootYaw: -0.68 - coil * 0.05,
          torsoTwist: 0.14 - coil * 0.06 + rearSense * 0.03,
          torsoPitch: 0.02 + breath + coil * 0.06,
          headYaw: 0.66 - rearSense * 0.08 - coil * 0.06,
          headPitch: -0.01 + coil * 0.02,
          // Greatsword angled cleanly behind right shoulder catching a rim highlight without blocking open street
          rightShoulderPitch: 0.56 + gShoulder * 0.08 - coil * 0.1,
          rightShoulderRoll: 0.08 + gShoulder * 0.03,
          rightShoulderYaw: -0.22,
          rightElbowPitch: 1.42 + gElbow * 0.1 - coil * 0.12,
          rightWristPitch: -1.26 - gWrist * 0.1,
          rightWristRoll: 0.22 - gWrist * 0.04,
          rightGripTightness: 0.35 + gFingers * 0.65,
          leftShoulderPitch: 0.16 + gShoulder * 0.04 + coil * 0.1,
          leftShoulderRoll: -0.02 - coil * 0.03,
          leftElbowPitch: 0.28 + coil * 0.16,
          stanceCrouch: 0.12 + coil * 0.14,
          windImpulse: rearSense * 1.4,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    if (frame < SHOT3_START) {
      // BEAT 2: real footwork turn around (planted pivot steps), reveal copy A, scared recoil.
      const turnT = clamp01((frame - 105) / 18);
      const turnCurve = sakugaSnapWithOvershoot(turnT, 0.08, 0.04, 0.74, 0.06);
      const swordLag = sakugaSnapWithOvershoot(clamp01((frame - 111) / 18), 0.0, 0.0, 0.76, 0.1);
      const dragDelta = (turnCurve - swordLag) * 1.0;
      const recoil = easePower2InOut(clamp01((frame - 133) / 9));
      const tremble = Math.sin(frame * 2.3) * 0.006 * smoothstep(128, 136, frame);
      const { swingL, swingR } = this.warriorFeet(TURN_AROUND_STEPS, frame);

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(0, 0, RECOIL_Z * recoil),
          rootYaw: THREE.MathUtils.lerp(TURN_START_YAW, TURNED_YAW, turnCurve),
          torsoTwist: -dragDelta * 0.3,
          torsoPitch: 0.1 + breath - recoil * 0.1 + tremble,
          headYaw: -dragDelta * 0.2 + tremble,
          headPitch: 0.02 - recoil * 0.04,
          rightShoulderPitch: 0.32 + dragDelta * 0.28 + recoil * 0.12,
          rightShoulderRoll: 0.34 + dragDelta * 0.18,
          rightShoulderYaw: -0.12 - dragDelta * 0.35,
          rightElbowPitch: 0.85 - dragDelta * 0.25 + recoil * 0.2,
          rightWristPitch: -0.95 + dragDelta * 0.3,
          rightWristRoll: -0.45 + dragDelta * 0.25,
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.22 + recoil * 0.2,
          leftShoulderRoll: -0.24,
          leftElbowPitch: 0.52 + recoil * 0.3,
          stanceCrouch: 0.3 + recoil * 0.12,
          windImpulse: 1.4,
          leftFoot: this.leftFoot,
          rightFoot: this.rightFoot,
          pelvisOffset: this.weightShift(swingL, swingR, this.tmpVecA).add(new THREE.Vector3(0, 0, recoil * 0.03)),
          pelvisRoll: (swingR - swingL) * 0.04,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    if (frame < SHOT4_START) {
      // BEAT 3: scared turn back with footwork; freezes staring at the original down the street.
      const turnT = clamp01((frame - 166) / 18);
      const turnCurve = sakugaSnapWithOvershoot(turnT, 0.1, 0.05, 0.72, 0.07);
      const swordLag = easeExpoOut(clamp01((frame - 171) / 16));
      const dragDelta = (turnCurve - swordLag) * 0.85;
      const dread = smoothstep(184, 200, frame);
      const tremble = Math.sin(frame * 2.7) * 0.007 * dread;
      const { swingL, swingR } = this.warriorFeet(TURN_BACK_STEPS, frame);

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(0, 0, RECOIL_Z * (1 - easePower2InOut(clamp01((frame - 168) / 16)))),
          rootYaw: THREE.MathUtils.lerp(TURNED_YAW, TURN_BACK_YAW, turnCurve),
          torsoTwist: dragDelta * 0.22,
          torsoPitch: 0.04 + breath - dread * 0.04 + tremble,
          headYaw: dragDelta * 0.18 + tremble,
          headPitch: -0.02 + dread * 0.03,
          rightShoulderPitch: 0.44 - dragDelta * 0.12,
          rightShoulderRoll: 0.26,
          rightShoulderYaw: -0.15 + dragDelta * 0.25,
          rightElbowPitch: 1.0,
          rightWristPitch: -1.05,
          rightWristRoll: -0.3,
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.24,
          leftShoulderRoll: -0.18,
          leftElbowPitch: 0.5,
          stanceCrouch: 0.32 + dread * 0.06,
          windImpulse: 1.1,
          leftFoot: this.leftFoot,
          rightFoot: this.rightFoot,
          pelvisOffset: this.weightShift(swingL, swingR, this.tmpVecA),
          pelvisRoll: (swingR - swingL) * 0.04,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    // BEATS 4-5: senses the ambush (head snap right), braced pivot toward copy B, raise, swing.
    const sense = easeExpoOut(clamp01((frame - 212) / 5));
    const pivotT = easePower2InOut(clamp01((frame - 220) / 13));
    const lungeT = easePower2InOut(clamp01((frame - 243) / 5));
    const { swingL, swingR } = this.warriorFeet(BRACE_AND_SWING_STEPS, frame);
    const pose = this.swordPose(frame);

    this.warrior.applyPose(
      {
        rootPos: new THREE.Vector3(0.12 * lungeT, 0, -0.06 * lungeT),
        rootYaw: THREE.MathUtils.lerp(TURN_BACK_YAW, FACE_COPY_YAW, pivotT),
        torsoTwist: pose.torsoTwist,
        torsoPitch: pose.torsoPitch + breath * (1 - lungeT),
        headYaw: THREE.MathUtils.lerp(0, -0.7, sense) * (1 - pivotT) + pose.headYaw * pivotT,
        headPitch: 0.02,
        rightShoulderPitch: pose.rightShoulderPitch,
        rightShoulderRoll: pose.rightShoulderRoll,
        rightShoulderYaw: pose.rightShoulderYaw,
        rightElbowPitch: pose.rightElbowPitch,
        rightWristPitch: pose.rightWristPitch,
        rightWristRoll: pose.rightWristRoll,
        rightGripTightness: 1.0,
        leftShoulderPitch: pose.leftShoulderPitch,
        leftShoulderRoll: pose.leftShoulderRoll,
        leftElbowPitch: pose.leftElbowPitch,
        stanceCrouch: 0.3 + pivotT * 0.08 + lungeT * 0.1,
        windImpulse: 1.0 + lungeT * 0.8,
        leftFoot: this.leftFoot,
        rightFoot: this.rightFoot,
        pelvisOffset: this.weightShift(swingL, swingR, this.tmpVecA),
        pelvisRoll: (swingR - swingL) * 0.04,
      },
      frame,
      FPS,
      this.windField
    );
  }

  /**
   * Greatsword raise + swing on the existing right-arm chain (no sheath, no draw):
   * guard (f204-224) -> raise over the right shoulder (f224-243) -> diagonal cut through copy B
   * (f243-251, contact f249) -> follow-through low-left with overshoot settle (f251-312).
   */
  private swordPose(frame: number): Pick<
    WarriorPose,
    | 'torsoTwist'
    | 'torsoPitch'
    | 'headYaw'
    | 'rightShoulderPitch'
    | 'rightShoulderRoll'
    | 'rightShoulderYaw'
    | 'rightElbowPitch'
    | 'rightWristPitch'
    | 'rightWristRoll'
    | 'leftShoulderPitch'
    | 'leftShoulderRoll'
    | 'leftElbowPitch'
  > {
    type K = [number, number, number, number, number, number, number, number, number, number, number, number];
    // [twist, pitch, head, rShP, rShR, rShY, rEl, rWrP, rWrR, lShP, lShR, lEl]
    const GUARD: K = [0.0, 0.08, 0.0, 0.44, 0.26, -0.15, 1.0, -1.05, -0.3, 0.24, -0.18, 0.5];
    // Wound up: blade high over the right shoulder, chest turned to the right
    const RAISED: K = [-0.3, 0.16, 0.25, 2.3, -0.28, 1.0, 1.23, -1.4, -1.79, 1.3, 0.1, 1.2];
    // Contact: mid-blade on copy B's chest (solved offline with FK against the rig's joint offsets)
    const CONTACT: K = [0.64, -0.1, -0.35, 0.92, -0.1, 0.44, 0.13, -0.38, -1.8, 0.75, -0.05, 0.7];
    // Follow-through: blade carried across to his low left
    const FOLLOW: K = [0.7, -0.1, -0.45, 0.2, -0.5, 1.0, 1.38, -0.3, -1.8, 0.55, -0.1, 0.6];

    const raise = easePower2InOut(clamp01((frame - 224) / 19));
    // Explosive strike: tiny hitch at the top then expo snap into contact (f243 -> f249)
    const strike = sakugaSnapWithOvershoot(clamp01((frame - 243) / 6), 0.18, 0.04, 1.0, 0.0);
    // Follow-through with overshoot settle (f249 -> f262)
    const follow = sakugaSnapWithOvershoot(clamp01((frame - IMPACT_FRAME) / 13), 0.0, 0.0, 0.5, 0.08);
    const out: number[] = [];
    for (let i = 0; i < GUARD.length; i++) {
      let v = THREE.MathUtils.lerp(GUARD[i], RAISED[i], raise);
      v = THREE.MathUtils.lerp(v, CONTACT[i], strike);
      v = THREE.MathUtils.lerp(v, FOLLOW[i], follow);
      out.push(v);
    }
    return {
      torsoTwist: out[0],
      torsoPitch: out[1],
      headYaw: out[2],
      rightShoulderPitch: out[3],
      rightShoulderRoll: out[4],
      rightShoulderYaw: out[5],
      rightElbowPitch: out[6],
      rightWristPitch: out[7],
      rightWristRoll: out[8],
      leftShoulderPitch: out[9],
      leftShoulderRoll: out[10],
      leftElbowPitch: out[11],
    };
  }

  private hiddenAfterimages(): AfterimagePose[] {
    const hidden = (): AfterimagePose => ({
      visible: false,
      position: this.tmpVecA,
      yaw: 0,
      leanSide: 0,
      smearDir: this.tmpVecB,
      smearStretch: 0,
      opacity: 0,
    });
    return [hidden(), hidden(), hidden()];
  }

  private updateOriginal(frame: number): void {
    const emptyAfterimages = this.hiddenAfterimages();
    if (frame < 104) {
      // SHOT 1: Distant slim white-cloaked antagonist down the bright street (left-of-center rule-of-thirds)
      const chinLift = smoothstep(42, 54, frame) * (1 - smoothstep(74, 86, frame));
      const breathWave = smoothstep(44, 52, frame) * (1 - smoothstep(70, 78, frame));

      this.antagonist.applyPose(
        {
          position: new THREE.Vector3(-0.95, 0, -16.5),
          yaw: 0.08,
          chinTilt: chinLift * THREE.MathUtils.degToRad(4.5),
          leanForward: 0.02,
          leanSide: 0,
          visible: true,
          breathAmount: breathWave,
          clothFlare: frame >= 77 ? smoothstep(77, 94, frame) * 0.45 : 0.08,
          velocity: this.tmpVel.set(0, 0, 0),
        },
        frame,
        FPS,
        this.windField
      );
      this.antagonist.applyAfterimages(emptyAfterimages);
      return;
    }

    // Beats 2-5: still standing down the street, cloak breathing in the wind
    const idle = Math.sin((frame / FPS) * 1.3) * 0.01;
    this.antagonist.applyPose(
      {
        position: ORIGINAL_POS,
        yaw: 0.08,
        chinTilt: 0.04 + idle,
        leanForward: 0.02,
        leanSide: 0,
        visible: true,
        breathAmount: 0,
        clothFlare: 0.2,
        velocity: this.tmpVel.set(0, 0, 0),
      },
      frame,
      FPS,
      this.windField
    );
    this.antagonist.applyAfterimages(emptyAfterimages);
  }

  /** Copy A: silently standing behind the warrior from the turn onward. */
  private updateCopyA(frame: number): void {
    const visible = frame >= SHOT2_START;
    const idle = Math.sin((frame / FPS) * 1.1 + 1.3) * 0.01;
    this.copyA.applyPose(
      {
        position: COPY_A_POS,
        yaw: Math.PI + 0.04,
        chinTilt: 0.06 + idle,
        leanForward: 0.02,
        leanSide: 0,
        visible,
        breathAmount: 0,
        clothFlare: 0.15,
        velocity: this.tmpVel.set(0, 0, 0),
      },
      frame,
      FPS,
      this.windField
    );
    this.copyA.applyAfterimages(this.hiddenAfterimages());
  }

  /** Copy B: real run cycle (planted feet) along a diagonal sprint line, afterimage smears, then shattered. */
  private updateCopyB(frame: number): void {
    const visible = frame >= RUN_FRAME_START && frame < IMPACT_FRAME;
    const s = copyRunDistance(frame);
    const pos = this.copyBPosition(frame, new THREE.Vector3());
    const speed = this.copyBVelocity(frame, this.tmpVel).length();
    const sprint = clamp01(speed / 9);

    // Lean and pelvis height make the stance legs reach the ground under the hip
    const lean = RUN_LEAN * (0.55 + 0.45 * sprint);
    const footOrigin = RUN_START.clone().addScaledVector(RUN_HEADING, Math.sin(lean) * 0.8);
    const l = evaluateRunFoot('left', s, footOrigin, RUN_HEADING, RUN_YAW, ANTAGONIST_ANKLE_HEIGHT, RUN_CYCLE, this.copyLeftFoot);
    const r = evaluateRunFoot('right', s, footOrigin, RUN_HEADING, RUN_YAW, ANTAGONIST_ANKLE_HEIGHT, RUN_CYCLE, this.copyRightFoot);
    // Body is lowest at mid-stance and highest in flight
    const bob = -0.1 + 0.04 * Math.max(l.swing, r.swing) * Math.min(l.swing, r.swing) * 4 - 0.02 * (1 - Math.min(l.swing, r.swing));

    this.copyB.applyPose(
      {
        position: pos,
        yaw: RUN_YAW,
        chinTilt: -0.05,
        leanForward: lean,
        leanSide: 0,
        visible,
        breathAmount: 0,
        clothFlare: 0.9,
        clothFlareAtFrame: (f) => (f >= RUN_FRAME_START ? 0.95 : 0.0),
        velocity: this.copyBVelocity(frame, new THREE.Vector3()),
        leftFoot: this.copyLeftFoot,
        rightFoot: this.copyRightFoot,
        bodyOffsetY: bob,
      },
      frame,
      FPS,
      this.windField,
      (f) => this.copyBVelocity(f, new THREE.Vector3())
    );

    // 3 trailing afterimage smears while it is at sprint speed
    const opacities = [0.5, 0.24, 0.08];
    const lagFrames = [1.6, 3.4, 5.6];
    const stretches = [0.36, 0.62, 0.92];
    const ghosts: AfterimagePose[] = [];
    const smearDir = RUN_HEADING.clone().negate();
    for (let i = 0; i < 3; i++) {
      const gf = frame - lagFrames[i];
      const gVisible = visible && gf >= RUN_FRAME_START && frame <= IMPACT_FRAME - 4;
      ghosts.push({
        visible: gVisible,
        position: this.copyBPosition(gf, new THREE.Vector3()),
        yaw: RUN_YAW,
        leanSide: 0.06,
        smearDir,
        smearStretch: stretches[i] * sprint,
        opacity: opacities[i] * (0.4 + 0.6 * sprint),
      });
    }
    this.copyB.applyAfterimages(ghosts);
  }

  public dispose(): void {
    this.env.dispose();
    this.warrior.dispose();
    this.antagonist.dispose();
    this.copyA.dispose();
    this.copyB.dispose();
    this.shatter.dispose();
  }
}
