import * as THREE from 'three';
import { CameraRig, type CameraShotSpec } from '../../engine/CameraRig';
import { WindField } from '../../engine/WindField';
import type { SceneFrameState, StudioScene } from '../../engine/types';
import { WarriorRig } from '../../rigging/WarriorRig';
import { AntagonistRig, type AfterimagePose } from '../../rigging/AntagonistRig';
import {
  clamp01,
  easeExpoOut,
  easePower2InOut,
  laggedFrameProgress,
  sakugaSnapWithOvershoot,
  smoothstep,
} from '../../rigging/SakugaTiming';
import { buildDawnEnvironment, type DawnEnvironment } from './environment';

const FPS = 24;
const TOTAL_FRAMES = 240; // 10.0s exact cinema sequence

/**
 * Approved Shot Bible Implementation: "Dawn Street Ambush"
 * - Shot 1 (0-104):   85mm f/2.0 low-angle over-right-shoulder standoff + subtitle + grip + sixth-sense freeze + coil
 * - Shot 2 (104-152): 35mm f/2.8 180-deg whip-turn + super-speed L->R apparition (3 afterimages) + Gaussian wind-shear wake
 * - Shot 3 (152-180): 50mm f/2.0 violent head-jolt snap back + whip-pan + rack-focus to empty bright street
 * - Shot 4 (180-240): 75mm f/1.4 hard smash-cut razor-bokeh two-shot: antagonist 0.55m at warrior's left-rear shoulder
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
  private readonly antagonist: AntagonistRig;
  private readonly cameraRig: CameraRig;

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();

  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, 1920 / 803, 0.15, 240);
    this.windField = new WindField(new THREE.Vector3(0.22, 0, -0.97), 0.45);

    this.env = buildDawnEnvironment(this.scene, this.windField);

    this.warrior = new WarriorRig();
    this.scene.add(this.warrior.root);

    this.antagonist = new AntagonistRig();
    this.scene.add(this.antagonist.root);
    for (const ghost of this.antagonist.afterimages) {
      this.scene.add(ghost.group);
    }

    this.cameraRig = new CameraRig(this.buildShotSpecs());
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

    // SHOT 2 (104..152): 35mm (fov 46) f/2.8 180-deg whip-turn behind to rear sunlit corridor (+Z)
    const shot2Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.96, 1.4, -3.15),
      new THREE.Vector3(-0.82, 1.43, -3.22),
      new THREE.Vector3(-0.68, 1.45, -2.96),
      new THREE.Vector3(-0.58, 1.46, -2.76),
    ]);
    const shot2Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.95, 1.38, 9.0),
      new THREE.Vector3(0.35, 1.38, 9.0),
      new THREE.Vector3(-0.15, 1.38, 9.0),
      new THREE.Vector3(-0.35, 1.38, 9.0),
    ]);

    // SHOT 3 (152..180): Tight matching cheek-as-right-border OTS jolt back to the EMPTY sunlit front street
    const shot3Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.1, 1.77, 1.18),
      new THREE.Vector3(0.2, 1.785, 1.04),
      new THREE.Vector3(0.245, 1.79, 0.96),
    ]);

    // SHOT 4 (180..240): 75mm (fov 25) f/1.4 razor-bokeh front two-shot
    // Slightly angled from front-right so warrior (frame-left) & antagonist (frame-right, 0.55m at his
    // left-rear shoulder) have a razor-sharp sliver of golden dawn air separating both silhouettes!
    const shot4Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.78, 1.48, -3.72),
      new THREE.Vector3(-0.72, 1.49, -3.52),
      new THREE.Vector3(-0.66, 1.50, -3.32),
    ]);
    const shot4Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.18, 1.50, 0.12),
      new THREE.Vector3(-0.18, 1.51, 0.12),
      new THREE.Vector3(-0.17, 1.52, 0.12),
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
        name: 'SHOT 2 — 35mm Whip-Turn & Apparition',
        startFrame: 104,
        endFrame: 152,
        fov: 46,
        positionCurve: shot2Pos,
        lookAtCurve: shot2Look,
        easing: 'expo.out',
        handheldAmp: 0.0042,
        impactSpikes: [
          { frame: 104, decayFrames: 5, pitchAmp: 0.014, rollAmp: 0.018, yawAmp: 0.016, frequency: 2.4 },
          { frame: 124, decayFrames: 6, pitchAmp: 0.008, rollAmp: 0.012, frequency: 2.8 },
        ],
        evaluateFocus: (_easedT, _localT, frame, out) => {
          const xTrack = this.computeShot2AntagonistX(frame);
          out.set(THREE.MathUtils.clamp(xTrack, -3.0, 3.0), 1.35, 9.0);
          return {
            target: out,
            bokehScale: 1.7,
            focusRange: 11.5,
          };
        },
      },
      {
        id: 'shot-3',
        name: 'SHOT 3 — Tight OTS Empty Street Jolt',
        startFrame: 152,
        endFrame: 180,
        fov: 26,
        positionCurve: shot3Pos,
        easing: 'expo.out',
        handheldAmp: 0.004,
        impactSpikes: [
          { frame: 155, decayFrames: 5, pitchAmp: 0.017, rollAmp: 0.019, yawAmp: 0.014, frequency: 2.6 },
        ],
        evaluateLookAt: (_easedT, _localT, frame, out) => {
          const panProgress = clamp01((frame - 152) / 14);
          const snap = sakugaSnapWithOvershoot(panProgress, 0.21, 0.08, 0.68, 0.12);
          const xLook = THREE.MathUtils.lerp(-3.5, -0.32, snap);
          out.set(xLook, 1.56, -16.5);
          return out;
        },
        evaluateFocus: (_easedT, _localT, frame, out) => {
          const rackT = easeExpoOut(clamp01((frame - 155) / 8));
          const xFocus = THREE.MathUtils.lerp(0.62, -0.95, rackT);
          const yFocus = THREE.MathUtils.lerp(1.75, 1.42, rackT);
          const zFocus = THREE.MathUtils.lerp(-0.04, -16.5, rackT);
          out.set(xFocus, yFocus, zFocus);
          return {
            target: out,
            bokehScale: 2.7,
            focusRange: 8.5,
          };
        },
      },
      {
        id: 'shot-4',
        name: 'SHOT 4 — 75mm Smash-Cut Two-Shot',
        startFrame: 180,
        endFrame: 240,
        fov: 25,
        positionCurve: shot4Pos,
        lookAtCurve: shot4Look,
        easing: 'power2.inOut',
        handheldAmp: 0.0026,
        impactSpikes: [
          { frame: 180, decayFrames: 5, pitchAmp: 0.015, rollAmp: 0.013, frequency: 2.5 },
        ],
        evaluateFocus: (_easedT, _localT, _frame, out) => {
          out.set(-0.2, 1.54, 0.12);
          return {
            target: out,
            bokehScale: 4.4,
            focusRange: 2.4,
          };
        },
      },
    ];
  }

  /**
   * Computes Shot 2 antagonist X coordinate along z = +9.0 (rear corridor).
   * Looking toward +Z: +X is screen-LEFT, -X is screen-RIGHT.
   * Bursts L->R at super-speed from f114..148 so at f144 he is cleanly at screen right-third (x ~ -2.05)
   * with all 3 translucent afterimages streaking dead-center across the sunlit street!
   */
  private computeShot2AntagonistX(frame: number): number {
    if (frame < 114) return 5.6;
    const t = clamp01((frame - 114) / 36);
    const e = 0.55 * easePower2InOut(t) + 0.45 * easeExpoOut(t);
    return THREE.MathUtils.lerp(4.4, -3.15, e);
  }

  private computeAntagonistVelocityAtFrame(frame: number, out = new THREE.Vector3()): THREE.Vector3 {
    if (frame >= 113 && frame <= 150) {
      const x0 = this.computeShot2AntagonistX(frame - 0.5);
      const x1 = this.computeShot2AntagonistX(frame + 0.5);
      return out.set((x1 - x0) * FPS, 0, 0);
    }
    if (frame >= 180 && frame <= 198) {
      const decel = Math.exp(-(frame - 180) / 5.5);
      return out.set(decel * 9.5, 0, decel * 6.5);
    }
    return out.set(0, 0, 0);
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
    } else if (frameIndex > 76 && frameIndex < 104) {
      // Ominous rear wind surge (+Z -> -Z)
      const gustT = smoothstep(76, 92, frameIndex);
      this.windField.setWind(new THREE.Vector3(0.14, 0, -0.99), THREE.MathUtils.lerp(0.3, 1.95, gustT));
      this.windField.clearWake();
    } else if (frameIndex >= 104 && frameIndex < 152) {
      this.windField.setWind(new THREE.Vector3(-0.35, 0, -0.93), 1.35);
      if (frameIndex >= 114 && frameIndex <= 150) {
        const ax = this.computeShot2AntagonistX(frameIndex);
        const wakeEnv = smoothstep(114, 119, frameIndex) * (1 - smoothstep(146, 151, frameIndex));
        wakeSurge = wakeEnv * 1.5;
        this.windField.setWake(
          new THREE.Vector3(ax + 1.0, 0.9, 9.0),
          new THREE.Vector3(-1, 0.15, -0.2),
          3.8 * wakeEnv,
          3.8
        );
      } else {
        this.windField.clearWake();
      }
    } else if (frameIndex >= 152 && frameIndex < 180) {
      this.windField.setWind(new THREE.Vector3(-0.48, 0, -0.88), 1.45);
      this.windField.clearWake();
    } else {
      const decel = Math.exp(-(frameIndex - 180) / 8.5);
      this.windField.setWind(new THREE.Vector3(-0.25, 0, -0.96), 0.55 + decel * 1.65);
      this.windField.clearWake();
    }

    // === 2. WARRIOR PROTAGONIST KINEMATICS ===
    this.updateWarrior(frameIndex);

    // === 3. WHITE-CLOAKED ANTAGONIST & 3 AFTERIMAGES ===
    this.updateAntagonist(frameIndex);

    // === 4. NOLAN CAMERA RIG & DEPTH OF FIELD ===
    const camResult = this.cameraRig.evaluate(frameIndex, timeSec, this.camera);

    // === 5. ENVIRONMENT ===
    this.env.update(timeSec, this.camera.position, dustFreezeFactor, wakeSurge);

    // === 6. CINEMA SUBTITLE ("It's been a long time." on f42-76) ===
    let subtitle = '';
    let subtitleOpacity = 0;
    if (frameIndex >= 40 && frameIndex <= 78) {
      subtitle = "It's been a long time.";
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

    if (frame < 152) {
      // SHOT 2: 180-deg whip-turn behind (expo.out + 3f overshoot settle) with +7f greatsword follow-through!
      const turnT = clamp01((frame - 104) / 14);
      const turnCurve = sakugaSnapWithOvershoot(turnT, 0.06, 0.04, 0.72, 0.07);
      const swordLagT = clamp01((frame - 104 - 7) / 16);
      const swordLag = sakugaSnapWithOvershoot(swordLagT, 0.0, 0.0, 0.76, 0.11);

      const trackT = smoothstep(116, 144, frame);
      const headTrackYaw = THREE.MathUtils.lerp(0.28, -0.34, trackT);

      const yaw = THREE.MathUtils.lerp(0.14, Math.PI, turnCurve);
      const dragDelta = (turnCurve - swordLag) * 1.1;

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(0, 0, 0),
          rootYaw: yaw,
          torsoTwist: -dragDelta * 0.34 + (trackT - 0.5) * 0.16,
          torsoPitch: 0.12 + breath,
          headYaw: headTrackYaw,
          headPitch: 0.02,
          // Combat low-ready diagonal guard with massive greatsword gleaming out to his right side
          rightShoulderPitch: 0.32 + dragDelta * 0.28,
          rightShoulderRoll: 0.34 + dragDelta * 0.18,
          rightShoulderYaw: -0.12 - dragDelta * 0.35,
          rightElbowPitch: 0.85 - dragDelta * 0.25,
          rightWristPitch: -0.95 + dragDelta * 0.3,
          rightWristRoll: -0.45 + dragDelta * 0.25,
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.22,
          leftShoulderRoll: -0.24,
          leftElbowPitch: 0.52,
          stanceCrouch: 0.32 * (1 - 0.3 * easeExpoOut(turnT)),
          windImpulse: 1.5,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    if (frame < 180) {
      // SHOT 3: Violent head-jolt snap back to -Z matching Shot 1's tight cheek-as-right-border OTS!
      const snapT = clamp01((frame - 152) / 13);
      const snapCurve = sakugaSnapWithOvershoot(snapT, 0.22, 0.07, 0.68, 0.11);
      const swordLagT = clamp01((frame - 155 - 5) / 14);
      const swordLag = easeExpoOut(swordLagT);
      const dragDelta = (snapCurve - swordLag) * 0.85;

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(0.72, 0, 0),
          rootYaw: THREE.MathUtils.lerp(Math.PI * 0.55, -0.68, snapCurve),
          torsoTwist: 0.14 + dragDelta * 0.2,
          torsoPitch: 0.03 + breath,
          headYaw: THREE.MathUtils.lerp(-0.45, 0.66, snapCurve),
          headPitch: -0.01,
          rightShoulderPitch: 0.56,
          rightShoulderRoll: 0.08,
          rightShoulderYaw: -0.22 + dragDelta * 0.25,
          rightElbowPitch: 1.38,
          rightWristPitch: -1.26,
          rightWristRoll: 0.22,
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.16,
          leftShoulderRoll: -0.02,
          leftElbowPitch: 0.3,
          stanceCrouch: 0.14,
          windImpulse: 1.1,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    // SHOT 4 (180..240): Hard smash-cut two-shot. Heavy black-armored warrior anchored on frame-left (+X),
    // massive beveled greatsword rising diagonally behind his right shoulder on far left edge,
    // frozen dread as his head slowly begins turning toward his left-rear shoulder (antagonist 0.55m away!).
    const dreadTurn = easePower2InOut(clamp01((frame - 196) / 36));
    const microShudder = Math.exp(-(frame - 180) / 4.5) * 0.04;

    this.warrior.applyPose(
      {
        rootPos: new THREE.Vector3(0.12, 0, 0.0),
        rootYaw: 0.14,
        torsoTwist: -0.06 + dreadTurn * 0.06,
        torsoPitch: 0.04 + breath + microShudder,
        headYaw: 0.04 + dreadTurn * 0.24,
        headPitch: -0.02 + dreadTurn * 0.03,
        headRoll: -dreadTurn * 0.025,
        // Greatsword poised diagonally up-and-left behind his right shoulder (clear of antagonist!)
        rightShoulderPitch: 0.5,
        rightShoulderRoll: 0.22,
        rightShoulderYaw: -0.15,
        rightElbowPitch: 1.4,
        rightWristPitch: -1.36,
        rightWristRoll: -0.36,
        rightGripTightness: 1.0,
        leftShoulderPitch: 0.12,
        leftShoulderRoll: -0.16,
        leftElbowPitch: 0.36,
        stanceCrouch: 0.14,
        windImpulse: Math.exp(-(frame - 180) / 7) * 1.4,
      },
      frame,
      FPS,
      this.windField
    );
  }

  private updateAntagonist(frame: number): void {
    const emptyAfterimages: AfterimagePose[] = [
      { visible: false, position: this.tmpVecA, yaw: 0, leanSide: 0, smearDir: this.tmpVecB, smearStretch: 0, opacity: 0 },
      { visible: false, position: this.tmpVecA, yaw: 0, leanSide: 0, smearDir: this.tmpVecB, smearStretch: 0, opacity: 0 },
      { visible: false, position: this.tmpVecA, yaw: 0, leanSide: 0, smearDir: this.tmpVecB, smearStretch: 0, opacity: 0 },
    ];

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

    if (frame < 152) {
      // SHOT 2: Super-speed L->R apparition across rear corridor (z = +9.0)
      const isActive = frame >= 114 && frame <= 150;
      const xNow = this.computeShot2AntagonistX(frame);
      const vel = this.computeAntagonistVelocityAtFrame(frame, this.tmpVel);

      this.antagonist.applyPose(
        {
          position: new THREE.Vector3(xNow, 0, 9.0),
          yaw: -Math.PI * 0.5,
          chinTilt: 0,
          leanForward: 0.22,
          leanSide: 0.14,
          visible: isActive,
          breathAmount: 0,
          clothFlare: isActive ? 0.95 : 0,
          velocity: vel,
        },
        frame,
        FPS,
        this.windField,
        (f) => this.computeAntagonistVelocityAtFrame(f, new THREE.Vector3())
      );

      // 3 trailing translucent ghost afterimages at opacity 0.55 / 0.25 / 0.08
      const opacities = [0.55, 0.25, 0.08];
      const lagFrames = [2.4, 5.2, 8.4];
      const stretches = [0.36, 0.62, 0.92];
      const ghostPoses: AfterimagePose[] = [];

      for (let i = 0; i < 3; i++) {
        const gf = frame - lagFrames[i];
        const gVisible = isActive && gf >= 113.5;
        const gx = this.computeShot2AntagonistX(gf);
        ghostPoses.push({
          visible: gVisible,
          position: new THREE.Vector3(gx, 0, 9.0),
          yaw: -Math.PI * 0.5,
          leanSide: 0.16,
          smearDir: new THREE.Vector3(1, 0, 0),
          smearStretch: stretches[i],
          opacity: opacities[i],
        });
      }
      this.antagonist.applyAfterimages(ghostPoses);
      return;
    }

    if (frame < 180) {
      // SHOT 3: Street is COMPLETELY EMPTY!
      this.antagonist.applyPose(
        {
          position: new THREE.Vector3(0, -10, -18),
          yaw: 0,
          chinTilt: 0,
          leanForward: 0,
          leanSide: 0,
          visible: false,
          breathAmount: 0,
          clothFlare: 0,
          velocity: this.tmpVel.set(0, 0, 0),
        },
        frame,
        FPS,
        this.windField
      );
      this.antagonist.applyAfterimages(emptyAfterimages);
      return;
    }

    // SHOT 4 (180..240): Standing RIGHT NEXT TO HIM (0.58m at his left-rear shoulder: x=-0.44, z=+0.22)!
    // White cloak settles smoothly over 16 frames (f180-196) from supersonic deceleration!
    const settleFrames = frame - 180;
    const decelFlare = settleFrames <= 22 ? Math.pow(1 - clamp01(settleFrames / 16), 1.65) : 0;
    const subtleIdle = Math.sin((frame / FPS) * 1.4) * 0.012;

    this.antagonist.applyPose(
      {
        position: new THREE.Vector3(-0.44, 0, 0.22), // dist from warrior (0.12, 0, 0) = 0.59m right at left-rear shoulder
        yaw: Math.PI - 0.18, // facing -Z toward camera, eerie hood opening & pale chin angled slightly toward warrior's ear
        chinTilt: 0.07 + subtleIdle,
        leanForward: 0.03 + decelFlare * 0.07,
        leanSide: -decelFlare * 0.05,
        visible: true,
        breathAmount: 0,
        clothFlare: decelFlare * 1.1 + 0.03,
        velocity: this.computeAntagonistVelocityAtFrame(frame, this.tmpVel),
      },
      frame,
      FPS,
      this.windField,
      (f) => this.computeAntagonistVelocityAtFrame(f, new THREE.Vector3())
    );
    this.antagonist.applyAfterimages(emptyAfterimages);
  }

  public dispose(): void {
    this.env.dispose();
    this.warrior.dispose();
    this.antagonist.dispose();
  }
}
