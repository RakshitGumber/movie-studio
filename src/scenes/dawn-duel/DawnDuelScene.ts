import * as THREE from 'three';
import { CameraRig, type CameraShotSpec } from '../../engine/CameraRig';
import { WindField } from '../../engine/WindField';
import type { SceneFrameState, StudioScene } from '../../engine/types';
import { WarriorRig } from '../../rigging/WarriorRig';
import { AntagonistRig } from '../../rigging/AntagonistRig';
import {
  clamp01,
  easeCubicOut,
  easeExpoOut,
  easePower2InOut,
  laggedFrameProgress,
  sakugaSnapWithOvershoot,
  smoothstep,
} from '../../rigging/SakugaTiming';
import type { OnionSkinSample } from '../../vfx/OnionSkinTrail';
import { SlashArcMesh } from '../../vfx/SlashArcMesh';
import {
  ArcaneProjectile,
  CombatParticles,
  RuneCircle,
  type ShatterBurstEvent,
  type SparkBurstEvent,
} from '../../vfx/ArcaneSpellVFX';
import { buildDawnDuelEnvironment, type DawnDuelEnvironment } from './environment';
import { DUEL_PALETTE, DUEL_RIM_DIR, DUEL_SUN_DIR } from './palette';

const FPS = 24;
const TOTAL_FRAMES = 336; // 14.0s exact cinema fight sequence

/**
 * Phase 2 Production Spec — "Dawn Street Duel" (14.0s | 336 frames @ 24fps)
 * - Shot 1 (0–72):   85mm (fov 22°) f/2.0 Dark tight right-cheek OTS standoff, distant voice ("It's been a long time."), rune split
 * - Shot 2 (72–144): 35mm (fov 44°) f/2.4 Low-angle 3/4 wide (+10° tilt): Warrior left, Duplicate #1 right ("Which one is real?"), Duplicate #2 sprinting down center avenue with 5-layer onion-skin trail
 * - Shot 3 (144–204): 50mm (fov 34°) f/2.0 Unobstructed 3/4 kinetic tracking push-in: Warrior deflects 2 arcane lances with molten steel sparks & cleaves right through Duplicate #1 (f178 hitstop + shatter dissolve)
 * - Shot 4 (204–276): 35mm (fov 46°) f/2.2 Low-angle whip-pan: Duplicate #2 super-speed 5-layer onion-skin zigzag, twin rune rings, 3-bolt volley, warrior parries & charges head-on
 * - Shot 5 (276–336): 75mm (fov 26°) f/1.4 Compressed telephoto side-angle hero silhouette clash (f296 4f freeze + shockwave + warm-vs-cyan sparks -> slow-mo hold -> cut to black f335)
 */
export class DawnDuelScene implements StudioScene {
  public readonly id = 'dawn-duel';
  public readonly title = 'Dawn Street Duel';
  public readonly fps = FPS;
  public readonly totalFrames = TOTAL_FRAMES;

  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly windField: WindField;

  private readonly env: DawnDuelEnvironment;
  private readonly warrior: WarriorRig;
  private readonly cloneFront: AntagonistRig; // Duplicate #1 (front caster -> cleaved in Shot 3)
  private readonly cloneRunner: AntagonistRig; // Duplicate #2 (closing speed-runner -> Shot 5 climax opponent)
  private readonly cameraRig: CameraRig;

  // Reusable Combat VFX instances
  private readonly runeMain: RuneCircle;
  private readonly runeTwinLeft: RuneCircle;
  private readonly runeTwinRight: RuneCircle;
  private readonly projectiles: ArcaneProjectile[] = [];
  private readonly slashParry: SlashArcMesh;
  private readonly slashCleave: SlashArcMesh;
  private readonly slashClimax: SlashArcMesh;
  private readonly particles: CombatParticles;

  // Deterministic spark & shatter event catalog
  private readonly sparkEvents: SparkBurstEvent[];
  private readonly shatterEvents: ShatterBurstEvent[];

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();

  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(22, 1920 / 803, 0.15, 240);
    this.windField = new WindField(new THREE.Vector3(0.18, 0, 0.96), 0.65);

    this.env = buildDawnDuelEnvironment(this.scene, this.windField);

    // === PROTAGONIST: Heavy Matte Obsidian Mortal Warrior (NO magic!) ===
    this.warrior = new WarriorRig({
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      armorBase: DUEL_PALETTE.armorBase,
      armorLit: DUEL_PALETTE.armorLit,
      armorPenumbra: DUEL_PALETTE.armorPenumbra,
      armorShadow: DUEL_PALETTE.armorShadow,
      armorTrim: DUEL_PALETTE.armorTrim,
      rimColor: DUEL_PALETTE.armorRim,
      capeColor: DUEL_PALETTE.capeBase,
      capeShadow: DUEL_PALETTE.capeShadow,
      rimIntensity: 0.95,
    });
    this.scene.add(this.warrior.root);

    // === ANTAGONIST DUPLICATES (Blinding Alabaster White + Spectral Cyan Magic) ===
    const phantomOpts = {
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      cloakBase: DUEL_PALETTE.cloakBase,
      cloakLit: DUEL_PALETTE.cloakLit,
      cloakPenumbra: DUEL_PALETTE.cloakPenumbra,
      cloakShadow: DUEL_PALETTE.cloakShadow,
      cloakRim: DUEL_PALETTE.cloakRim,
      rimIntensity: 1.65,
      hoodInterior: DUEL_PALETTE.hoodInterior,
      enableCastingArms: true,
      enableOnionSkin: true,
      onionSkinLayers: 5,
      onionSkinRimColor: DUEL_PALETTE.magicCyan,
      disableLegacyAfterimages: true,
    };

    this.cloneFront = new AntagonistRig({ ...phantomOpts, name: 'CloneFront_Dup1' });
    this.scene.add(this.cloneFront.root);
    if (this.cloneFront.onionSkin) this.scene.add(this.cloneFront.onionSkin.group);

    this.cloneRunner = new AntagonistRig({ ...phantomOpts, name: 'CloneRunner_Dup2' });
    this.scene.add(this.cloneRunner.root);
    if (this.cloneRunner.onionSkin) this.scene.add(this.cloneRunner.onionSkin.group);

    // === REUSABLE COMBAT VFX ===
    this.runeMain = new RuneCircle(0.76, '#60E2FF', '#E8FCFF');
    this.runeTwinLeft = new RuneCircle(0.72, '#60E2FF', '#E8FCFF');
    this.runeTwinRight = new RuneCircle(0.72, '#60E2FF', '#E8FCFF');
    this.scene.add(this.runeMain.mesh, this.runeTwinLeft.mesh, this.runeTwinRight.mesh);

    for (let i = 0; i < 4; i++) {
      const proj = new ArcaneProjectile(2.3, '#62E4FF');
      this.projectiles.push(proj);
      this.scene.add(proj.group);
    }

    this.slashParry = new SlashArcMesh({
      innerRadius: 0.58,
      outerRadius: 2.15,
      arcSpanRad: Math.PI * 0.95,
      material: {
        innerColor: '#482F22',
        midColor: '#FF9A3C',
        edgeColor: '#FFF2C2',
        emissiveBoost: 2.25,
      },
    });
    this.slashCleave = new SlashArcMesh({
      innerRadius: 0.65,
      outerRadius: 2.48,
      arcSpanRad: Math.PI * 1.12,
      material: {
        innerColor: '#523020',
        midColor: '#FF8C28',
        edgeColor: '#FFF5CC',
        emissiveBoost: 2.55,
      },
    });
    this.slashClimax = new SlashArcMesh({
      innerRadius: 0.62,
      outerRadius: 2.35,
      arcSpanRad: Math.PI * 0.98,
      material: {
        innerColor: '#4D2C1C',
        midColor: '#FF922E',
        edgeColor: '#FFF4C4',
        emissiveBoost: 2.65,
      },
    });
    this.scene.add(this.slashParry.mesh, this.slashCleave.mesh, this.slashClimax.mesh);

    this.particles = new CombatParticles();
    this.scene.add(this.particles.group);

    // === DETERMINISTIC SPARK & SHATTER EVENT TIMELINE ===
    const hotOrange = new THREE.Color('#FFE8A6');
    const moltenOrange = new THREE.Color('#FF6A14');
    const hotCyan = new THREE.Color('#E8FAFF');
    const coolCyan = new THREE.Color('#54D8FF');

    this.sparkEvents = [
      // Shot 3: Bolt #1 deflection off warrior's greatsword flat (f152) -> warm molten steel sparks + cyan bolt shatter!
      {
        startFrame: 151,
        durationFrames: 18,
        origin: new THREE.Vector3(-0.32, 1.42, -0.95),
        direction: new THREE.Vector3(-0.25, 0.78, 0.52),
        spread: 0.95,
        speedMin: 3.8,
        speedMax: 10.5,
        count: 95,
        seed: 15201,
        lengthScale: 1.15,
        colorHot: hotOrange,
        colorCool: moltenOrange,
      },
      {
        startFrame: 151,
        durationFrames: 14,
        origin: new THREE.Vector3(-0.28, 1.40, -0.98),
        direction: new THREE.Vector3(0.45, 0.62, 0.65),
        spread: 0.95,
        speedMin: 3.2,
        speedMax: 9.2,
        count: 42,
        seed: 15202,
        lengthScale: 1.05,
        colorHot: hotCyan,
        colorCool: coolCyan,
      },
      // Shot 3: Bolt #2 deflection off greatsword (f160)
      {
        startFrame: 159,
        durationFrames: 16,
        origin: new THREE.Vector3(-0.15, 1.28, -1.08),
        direction: new THREE.Vector3(-0.52, 0.58, 0.55),
        spread: 0.95,
        speedMin: 4.0,
        speedMax: 11.2,
        count: 88,
        seed: 16001,
        lengthScale: 1.15,
        colorHot: hotOrange,
        colorCool: moltenOrange,
      },
      // Shot 3: Greatsword cleave impact sparks right through Duplicate #1 (f178) at (1.15, 1.24, -1.45)
      {
        startFrame: 177,
        durationFrames: 24,
        origin: new THREE.Vector3(1.08, 1.24, -1.42),
        direction: new THREE.Vector3(0.75, 0.42, 0.25),
        spread: 1.05,
        speedMin: 3.6,
        speedMax: 10.8,
        count: 95,
        seed: 17801,
        lengthScale: 1.18,
        colorHot: hotOrange,
        colorCool: moltenOrange,
      },
      // Shot 4: Warrior deflecting Bolt #1 of Duplicate #2's 3-bolt volley (f238)
      {
        startFrame: 237,
        durationFrames: 18,
        origin: new THREE.Vector3(-0.25, 1.38, -1.85),
        direction: new THREE.Vector3(-0.65, 0.62, 0.42),
        spread: 0.95,
        speedMin: 4.0,
        speedMax: 11.2,
        count: 95,
        seed: 23801,
        lengthScale: 1.15,
        colorHot: hotOrange,
        colorCool: moltenOrange,
      },
      {
        startFrame: 237,
        durationFrames: 14,
        origin: new THREE.Vector3(-0.2, 1.36, -1.9),
        direction: new THREE.Vector3(0.45, 0.48, 0.72),
        spread: 0.95,
        speedMin: 3.2,
        speedMax: 9.0,
        count: 38,
        seed: 23802,
        lengthScale: 1.05,
        colorHot: hotCyan,
        colorCool: coolCyan,
      },
      // Shot 4: Warrior cleaving Bolt #3 (f258)
      {
        startFrame: 257,
        durationFrames: 17,
        origin: new THREE.Vector3(-0.08, 1.38, -2.35),
        direction: new THREE.Vector3(0.68, 0.52, -0.25),
        spread: 0.95,
        speedMin: 4.0,
        speedMax: 11.0,
        count: 85,
        seed: 25801,
        lengthScale: 1.15,
        colorHot: hotOrange,
        colorCool: moltenOrange,
      },
      // Shot 5: CLIMAX POLAR-OPPOSITE CLASH (f296 — opposing warm orange left vs cold cyan right spark spray!)
      {
        startFrame: 295,
        durationFrames: 42,
        origin: new THREE.Vector3(-0.06, 1.36, -2.5),
        direction: new THREE.Vector3(-0.82, 0.48, 0.18),
        spread: 1.15,
        speedMin: 2.2,
        speedMax: 6.8,
        count: 115,
        seed: 29601,
        gravity: 2.0,
        lengthScale: 1.28,
        colorHot: hotOrange,
        colorCool: moltenOrange,
      },
      {
        startFrame: 295,
        durationFrames: 42,
        origin: new THREE.Vector3(0.08, 1.36, -2.5),
        direction: new THREE.Vector3(0.82, 0.48, 0.18),
        spread: 1.15,
        speedMin: 2.2,
        speedMax: 6.8,
        count: 105,
        seed: 29602,
        gravity: 1.5,
        lengthScale: 1.24,
        colorHot: hotCyan,
        colorCool: coolCyan,
      },
    ];

    this.shatterEvents = [
      // Duplicate #1 shattered right through the torso at (1.25, 1.18, -1.45) on f178!
      {
        startFrame: 177,
        durationFrames: 32,
        origin: new THREE.Vector3(1.25, 1.18, -1.45),
        cutNormal: new THREE.Vector3(0.76, 0.28, -0.35),
        count: 190,
        seed: 17899,
      },
    ];

    this.cameraRig = new CameraRig(this.buildShotSpecs());
  }

  private buildShotSpecs(): CameraShotSpec[] {
    // SHOT 1 (0–72): 85mm (fov 22°) f/2.0 Dark tight right-cheek OTS standoff
    const shot1Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.24, 1.79, 1.05),
      new THREE.Vector3(0.245, 1.792, 0.99),
      new THREE.Vector3(0.25, 1.794, 0.92),
    ]);
    const shot1Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.36, 1.52, -18.0),
      new THREE.Vector3(-0.32, 1.52, -18.0),
      new THREE.Vector3(-0.28, 1.50, -18.0),
    ]);

    // SHOT 2 (72–144): 35mm (fov 44°) f/2.4 Low-angle 3/4 wide (+10° upward tilt)
    // ZERO OVERLAP: Camera centered slightly left at (-0.35, 0.86, 3.25) -> Warrior cleanly on screen-LEFT (-1.55, 0, 0.55),
    // Duplicate #2 streaking straight down DEAD-CENTER avenue (-0.3..+0.4), Duplicate #1 100% UNOBSTRUCTED on screen-RIGHT (+1.35, 0, -1.45)!
    const shot2Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.35, 0.86, 3.35),
      new THREE.Vector3(-0.30, 0.89, 3.05),
      new THREE.Vector3(-0.24, 0.92, 2.72),
    ]);
    const shot2Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.05, 1.74, -4.5),
      new THREE.Vector3(0.06, 1.72, -4.6),
      new THREE.Vector3(0.08, 1.70, -4.8),
    ]);

    // SHOT 3 (144–204): 50mm (fov 34°) f/2.0 PERPENDICULAR 3/4 SIDE-ANGLE tracking push-in!
    // Camera at +Z looking toward -Z across Warrior (screen-LEFT) and Duplicate #1 (screen-RIGHT):
    // 100% UNOBSTRUCTED view of greatsword parries, sparks, AND the diagonal torso cleave through Duplicate #1!
    const shot3Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.08, 1.18, 2.75),
      new THREE.Vector3(0.24, 1.22, 2.22),
      new THREE.Vector3(0.42, 1.25, 1.78),
      new THREE.Vector3(0.52, 1.26, 1.58),
    ]);
    const shot3Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.18, 1.28, -1.25),
      new THREE.Vector3(0.32, 1.28, -1.32),
      new THREE.Vector3(0.54, 1.26, -1.42),
      new THREE.Vector3(0.62, 1.25, -1.45),
    ]);

    // SHOT 4 (204–276): 35mm (fov 46°) f/2.2 Wide low-angle 3/4 whip-pan showing BOTH Warrior parrying (right-fg) AND Duplicate #2's 5-layer onion-skin zigzag (left-mid)!
    const shot4Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.65, 1.12, 1.65),
      new THREE.Vector3(-2.35, 1.15, 0.92),
      new THREE.Vector3(-2.05, 1.18, 0.15),
      new THREE.Vector3(-1.75, 1.20, -0.55),
    ]);
    const shot4Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.35, 1.38, -4.5),
      new THREE.Vector3(0.15, 1.36, -4.2),
      new THREE.Vector3(0.10, 1.35, -3.7),
      new THREE.Vector3(0.08, 1.34, -3.2),
    ]);

    // SHOT 5 (276–336): 75mm (fov 26°) f/1.4 Compressed telephoto side-angle hero silhouette clash
    const shot5Pos = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 1.24, 4.45),
      new THREE.Vector3(0.0, 1.26, 3.85),
      new THREE.Vector3(0.0, 1.28, 3.62),
      new THREE.Vector3(0.0, 1.30, 3.48),
    ]);
    const shot5Look = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 1.32, -2.5),
      new THREE.Vector3(0.0, 1.33, -2.5),
      new THREE.Vector3(0.0, 1.34, -2.5),
    ]);

    return [
      {
        id: 'shot-1',
        name: 'SHOT 1 — 85mm Dark OTS Standoff',
        startFrame: 0,
        endFrame: 72,
        fov: 22,
        positionCurve: shot1Pos,
        lookAtCurve: shot1Look,
        easing: 'power2.inOut',
        handheldAmp: 0.0026,
        impactSpikes: [
          { frame: 54, decayFrames: 6, pitchAmp: 0.0045, rollAmp: 0.005, frequency: 2.3 },
        ],
        evaluateFocus: (_e, _l, frame, out) => {
          out.set(-0.85, 1.44, -18.0);
          const splitTighten = smoothstep(52, 68, frame);
          return {
            target: out,
            bokehScale: THREE.MathUtils.lerp(2.7, 2.3, splitTighten),
            focusRange: THREE.MathUtils.lerp(7.5, 9.5, splitTighten),
          };
        },
      },
      {
        id: 'shot-2',
        name: 'SHOT 2 — 35mm Dual-Threat Reveal',
        startFrame: 72,
        endFrame: 144,
        fov: 44,
        positionCurve: shot2Pos,
        lookAtCurve: shot2Look,
        easing: 'power2.inOut',
        handheldAmp: 0.0036,
        impactSpikes: [
          { frame: 72, decayFrames: 5, pitchAmp: 0.011, rollAmp: 0.012, frequency: 2.4 },
          { frame: 116, decayFrames: 5, pitchAmp: 0.006, rollAmp: 0.008, frequency: 2.8 },
        ],
        evaluateFocus: (_e, _l, frame, out) => {
          const shift = smoothstep(104, 138, frame);
          out.set(THREE.MathUtils.lerp(0.55, 0.1, shift), 1.38, THREE.MathUtils.lerp(-1.9, -4.8, shift));
          return {
            target: out,
            bokehScale: 1.55,
            focusRange: 11.0,
          };
        },
      },
      {
        id: 'shot-3',
        name: 'SHOT 3 — 50mm Deflection & Clone Cleave',
        startFrame: 144,
        endFrame: 204,
        fov: 34,
        positionCurve: shot3Pos,
        lookAtCurve: shot3Look,
        easing: 'cubic.inOut',
        handheldAmp: 0.0045,
        impactSpikes: [
          { frame: 152, decayFrames: 5, pitchAmp: 0.012, rollAmp: 0.014, yawAmp: 0.008, frequency: 2.8 },
          { frame: 160, decayFrames: 5, pitchAmp: 0.012, rollAmp: 0.013, yawAmp: -0.009, frequency: 2.9 },
          { frame: 178, decayFrames: 8, pitchAmp: 0.018, rollAmp: 0.016, yawAmp: 0.012, frequency: 2.6 },
        ],
        evaluateFocus: (_e, _l, frame, out) => {
          const toClone = smoothstep(168, 179, frame);
          out.set(THREE.MathUtils.lerp(-0.15, 0.72, toClone), 1.3, THREE.MathUtils.lerp(-0.7, -1.45, toClone));
          return {
            target: out,
            bokehScale: 2.1,
            focusRange: 5.5,
          };
        },
      },
      {
        id: 'shot-4',
        name: 'SHOT 4 — 35mm Speed Barrage & Lunge',
        startFrame: 204,
        endFrame: 276,
        fov: 46,
        positionCurve: shot4Pos,
        lookAtCurve: shot4Look,
        easing: 'expo.out',
        handheldAmp: 0.0048,
        impactSpikes: [
          { frame: 204, decayFrames: 5, pitchAmp: 0.013, rollAmp: 0.015, yawAmp: 0.014, frequency: 2.5 },
          { frame: 238, decayFrames: 5, pitchAmp: 0.012, rollAmp: 0.013, frequency: 2.8 },
          { frame: 258, decayFrames: 5, pitchAmp: 0.013, rollAmp: 0.012, frequency: 2.7 },
        ],
        evaluateFocus: (_e, _l, frame, out) => {
          const zFocus = THREE.MathUtils.lerp(-4.6, -3.0, clamp01((frame - 204) / 72));
          out.set(0.25, 1.35, zFocus);
          return {
            target: out,
            bokehScale: 1.7,
            focusRange: 8.5,
          };
        },
      },
      {
        id: 'shot-5',
        name: 'SHOT 5 — 75mm Polar-Opposite Climax Clash',
        startFrame: 276,
        endFrame: 336,
        fov: 26,
        positionCurve: shot5Pos,
        lookAtCurve: shot5Look,
        easing: 'expo.out',
        handheldAmp: 0.003,
        impactSpikes: [
          { frame: 296, decayFrames: 9, pitchAmp: 0.021, rollAmp: 0.018, yawAmp: 0.009, frequency: 2.5 },
        ],
        evaluateFocus: (_e, _l, _f, out) => {
          out.set(0.0, 1.34, -2.5);
          return {
            target: out,
            bokehScale: 3.9,
            focusRange: 2.8,
          };
        },
      },
    ];
  }

  /**
   * Computes Duplicate #2 (closing speed-runner) world trajectory across Shots 2, 4, and 5.
   */
  private getRunnerPositionAtFrame(frame: number, out = new THREE.Vector3()): THREE.Vector3 {
    if (frame < 78) {
      return out.set(-0.85, 0, -18.0);
    }
    if (frame < 144) {
      // Shot 2: Clearly visible running/gliding at super-speed down the OPEN CENTER dark avenue (16m -> 6.5m)
      const t = clamp01((frame - 78) / 66);
      const z = THREE.MathUtils.lerp(-16.0, -6.5, easePower2InOut(t) * 0.55 + t * 0.45);
      const x = Math.sin(t * Math.PI * 2.2 + 0.25) * 0.95 - 0.12;
      return out.set(x, 0, z);
    }
    if (frame < 204) {
      const t = clamp01((frame - 144) / 60);
      return out.set(THREE.MathUtils.lerp(0.2, 0.55, t), 0, THREE.MathUtils.lerp(-6.5, -6.2, t));
    }
    if (frame < 276) {
      // Shot 4: Midground super-speed zigzag barrage (6.5m -> 2.85m) across center-right of frame!
      const t = clamp01((frame - 204) / 72);
      const z = THREE.MathUtils.lerp(-6.5, -2.85, Math.pow(t, 0.92));
      const zigzag =
        Math.sin(t * Math.PI * 3.5 + 0.4) * (1.55 * (1 - t * 0.35)) + 0.35;
      return out.set(zigzag, 0, z);
    }

    // Shot 5: Side-angle supersonic lunge from screen-RIGHT (+X) into dead-center clash at f296!
    const effF = this.applyClimaxHitstopFrame(frame);
    const lungeT = easeExpoOut(clamp01((effF - 276) / 20));
    const pushSlow = effF > 296 ? (effF - 296) * 0.008 : 0;
    const x = THREE.MathUtils.lerp(3.15, 1.08, lungeT) - pushSlow;
    return out.set(x, 0, -2.5);
  }

  /**
   * Computes Shot 1 split-off Duplicate #1 position (f52–72) and Shot 2/3 front caster position (0.95, 0, -1.55).
   */
  private getFrontClonePositionAtFrame(frame: number, out = new THREE.Vector3()): THREE.Vector3 {
    if (frame < 52) {
      return out.set(-0.85, 0, -18.0);
    }
    if (frame < 72) {
      const t = easeExpoOut(clamp01((frame - 52) / 20));
      return out.set(
        THREE.MathUtils.lerp(-0.85, 2.25, t),
        0,
        THREE.MathUtils.lerp(-18.0, -11.5, t)
      );
    }
    if (frame < 84) {
      const t = easeExpoOut(clamp01((frame - 72) / 12));
      return out.set(
        THREE.MathUtils.lerp(2.95, 1.25, t),
        0,
        THREE.MathUtils.lerp(-3.6, -1.45, t)
      );
    }
    return out.set(1.25, 0, -1.45);
  }

  private applyCleaveHitstopFrame(frame: number): number {
    if (frame >= 178 && frame <= 180) return 178;
    if (frame > 180 && frame < 204) return 178 + (frame - 180) * 0.85;
    return frame;
  }

  private applyClimaxHitstopFrame(frame: number): number {
    if (frame >= 296 && frame <= 299) return 296;
    if (frame > 299) return 296 + (frame - 299) * 0.16;
    return frame;
  }

  public update(frameIndex: number, timeSec: number): SceneFrameState {
    const cutToBlack = frameIndex >= 334 ? 1.0 : smoothstep(332, 334, frameIndex);

    // === 1. WIND FIELD & SUPER-SPEED WAKE ===
    this.windField.setTime(timeSec);
    let dustFreezeFactor = 0;
    let wakeSurge = 0;

    if ((frameIndex >= 178 && frameIndex <= 180) || (frameIndex >= 296 && frameIndex <= 299)) {
      dustFreezeFactor = 1.0;
    }

    if (frameIndex >= 78 && frameIndex < 144) {
      const rPos = this.getRunnerPositionAtFrame(frameIndex, this.tmpVecA);
      this.windField.setWind(new THREE.Vector3(-0.15, 0, 0.98), 1.35);
      this.windField.setWake(rPos, new THREE.Vector3(0, 0.25, 1), 3.4, 3.6);
      wakeSurge = 1.35;
    } else if (frameIndex >= 204 && frameIndex < 276) {
      const rPos = this.getRunnerPositionAtFrame(frameIndex, this.tmpVecA);
      this.windField.setWind(new THREE.Vector3(0.25, 0, 0.96), 1.65);
      this.windField.setWake(rPos, new THREE.Vector3(0, 0.3, 1), 4.1, 3.8);
      wakeSurge = 1.6;
    } else if (frameIndex >= 296) {
      const swEnv = Math.exp(-(frameIndex - 296) / 14);
      this.windField.setWind(new THREE.Vector3(0, 0.2, 0.98), 1.2 + swEnv * 2.4);
      this.windField.setWake(new THREE.Vector3(0, 1.2, -2.5), new THREE.Vector3(0, 0.6, 1), 5.2 * swEnv, 5.0);
      wakeSurge = swEnv * 1.9;
    } else {
      this.windField.setWind(new THREE.Vector3(0.18, 0, 0.96), 0.72);
      this.windField.clearWake();
    }

    // === 2. WARRIOR PROTAGONIST KINEMATICS ===
    this.updateWarrior(frameIndex);

    // === 3. DUAL WHITE-CLOAKED PHANTOM DUPLICATES + ONION-SKIN TRAILS ===
    this.updateDuplicates(frameIndex, timeSec);

    // === 4. CAMERA RIG ===
    const camResult = this.cameraRig.evaluate(frameIndex, timeSec, this.camera);

    // === 5. ARCANE SPELLS, SWORD SLASH ARCS, PARTICLES & DYNAMIC LIGHT SPILL ===
    this.updateCombatVFX(frameIndex, timeSec);

    // === 6. ENVIRONMENT ===
    this.env.update(timeSec, this.camera.position, dustFreezeFactor, wakeSurge);

    // === 7. CINEMA SUBTITLES ===
    let subtitle = '';
    let subtitleOpacity = 0;
    if (frameIndex >= 14 && frameIndex <= 64) {
      subtitle = "It's been a long time.";
      subtitleOpacity = smoothstep(14, 19, frameIndex) * (1 - smoothstep(58, 64, frameIndex));
    } else if (frameIndex >= 82 && frameIndex <= 114) {
      subtitle = 'Which one is real?';
      subtitleOpacity = smoothstep(82, 86, frameIndex) * (1 - smoothstep(109, 114, frameIndex));
    }

    return {
      shotIndex: camResult.shotIndex,
      shotName: camResult.shot.name,
      subtitle,
      subtitleOpacity,
      focusTarget: camResult.focusTarget,
      bokehScale: camResult.bokehScale,
      focusRange: camResult.focusRange,
      fadeToBlack: cutToBlack,
    };
  }

  private updateWarrior(frame: number): void {
    const breath = Math.sin((frame / FPS) * 2.0) * 0.015;

    // SHOT 1 (0–72): Dark tight right-cheek OTS standoff
    if (frame < 72) {
      const tense = smoothstep(48, 68, frame);
      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(0.72, 0, 0),
          rootYaw: -0.68 - tense * 0.04,
          torsoTwist: 0.14 - tense * 0.05,
          torsoPitch: 0.02 + breath + tense * 0.04,
          headYaw: 0.66 - tense * 0.04,
          headPitch: -0.01,
          rightShoulderPitch: 0.56 + tense * 0.08,
          rightShoulderRoll: 0.08,
          rightShoulderYaw: -0.22,
          rightElbowPitch: 1.42 + tense * 0.08,
          rightWristPitch: -1.26 - tense * 0.08,
          rightWristRoll: 0.22,
          rightGripTightness: 0.45 + tense * 0.55,
          leftShoulderPitch: 0.18 + tense * 0.06,
          leftShoulderRoll: -0.04,
          leftElbowPitch: 0.34 + tense * 0.14,
          stanceCrouch: 0.12 + tense * 0.1,
          windImpulse: 0.55 + tense * 0.6,
          flashAmount: 0,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    // SHOT 2 (72–144): Grounded heavy combat stance cleanly on screen-LEFT foreground (-1.45, 0, 0.55)!
    if (frame < 144) {
      const brace = smoothstep(112, 138, frame);
      const glanceRunner = smoothstep(88, 102, frame) * (1 - smoothstep(112, 124, frame));
      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(-1.45, 0, 0.55),
          rootYaw: -0.92, // bladed cleanly toward Duplicate #1 on right (+1.25, 0, -1.45)
          torsoTwist: 0.14 + brace * 0.2,
          torsoPitch: 0.08 + breath + brace * 0.08,
          headYaw: 0.18 + glanceRunner * 0.26 - brace * 0.12,
          headPitch: 0.02,
          // Heavy greatsword poised low-ready angled backward-down on far left edge (never blocks anyone!)
          rightShoulderPitch: 0.22 - brace * 0.25,
          rightShoulderRoll: 0.44 + brace * 0.18,
          rightShoulderYaw: -0.35 - brace * 0.25,
          rightElbowPitch: 0.65 - brace * 0.18,
          rightWristPitch: -1.45 + brace * 0.22,
          rightWristRoll: -0.42 - brace * 0.2,
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.28 + brace * 0.18,
          leftShoulderRoll: -0.22,
          leftElbowPitch: 0.62 + brace * 0.18,
          stanceCrouch: 0.24 + brace * 0.16,
          strideSpread: 0.25,
          windImpulse: 1.1 + brace * 0.8,
          flashAmount: 0,
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    // SHOT 3 (144–204): PERPENDICULAR 3/4 SIDE VIEW — Warrior (screen-LEFT) parries 2 bolts (f152, f160) & lunges right across to cleave Duplicate #1 (screen-RIGHT) at f178!
    if (frame < 204) {
      const effF = this.applyCleaveHitstopFrame(frame);

      const pShoulder = easeExpoOut(laggedFrameProgress(effF, 145, 160, 0));
      const pElbow = easeExpoOut(laggedFrameProgress(effF, 145, 160, 2));
      const pWrist = easeExpoOut(laggedFrameProgress(effF, 145, 160, 4));
      const parryTwo = smoothstep(156, 164, effF);

      const coil = smoothstep(165, 169, effF) * (1 - smoothstep(169, 173, effF));
      const cleaveT = clamp01((effF - 169) / 10);
      const cleaveSnap = sakugaSnapWithOvershoot(cleaveT, 0.05, 0.04, 0.78, 0.09);
      const lungePosT = easeExpoOut(clamp01((effF - 168) / 11));

      // Lunges dynamically from screen-LEFT (-1.15, 0, -0.78) into (-0.18, 0, -1.35) right in front of Duplicate #1 (1.25, 0, -1.45)!
      const posX = THREE.MathUtils.lerp(-1.15, -0.18, lungePosT);
      const posZ = THREE.MathUtils.lerp(-0.78, -1.35, lungePosT);
      const inCleave = smoothstep(165, 168, effF);

      const torsoTwistParry = THREE.MathUtils.lerp(-0.32, 0.42, pShoulder) - parryTwo * 0.22;
      const torsoTwistCleave = THREE.MathUtils.lerp(-0.52 * coil - 0.16, 0.64, cleaveSnap);
      const torsoTwist = THREE.MathUtils.lerp(torsoTwistParry, torsoTwistCleave, inCleave);

      const rShPitchParry = THREE.MathUtils.lerp(0.15, 1.32, pShoulder) - parryTwo * 0.28;
      const rShPitchCleave = THREE.MathUtils.lerp(1.15 + coil * 0.3, 1.05, cleaveSnap);
      const rShRollParry = THREE.MathUtils.lerp(0.45, -0.22, pShoulder) + parryTwo * 0.25;
      const rShRollCleave = THREE.MathUtils.lerp(0.75, -0.58, cleaveSnap);
      const rShYawParry = THREE.MathUtils.lerp(-0.42, 0.42, pShoulder);
      const rShYawCleave = THREE.MathUtils.lerp(-0.72, 0.65, cleaveSnap);

      const rElbParry = THREE.MathUtils.lerp(0.62, 0.28, pElbow);
      const rElbCleave = THREE.MathUtils.lerp(0.58, 0.18, cleaveSnap);
      // Drive greatsword blade forward-diagonally across Duplicate #1's torso!
      const rWriPitchParry = THREE.MathUtils.lerp(-1.65, -2.15, pWrist);
      const rWriPitchCleave = THREE.MathUtils.lerp(-1.62, -2.28, cleaveSnap);
      const rWriRollParry = THREE.MathUtils.lerp(-0.45, 0.35, pWrist);
      const rWriRollCleave = THREE.MathUtils.lerp(-0.65, 0.55, cleaveSnap);

      const hitFlash =
        (frame >= 151 && frame <= 153 ? 0.42 : 0) +
        (frame >= 159 && frame <= 161 ? 0.38 : 0) +
        (frame >= 178 && frame <= 180 ? 0.52 : 0);

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(posX, 0, posZ),
          rootYaw: THREE.MathUtils.lerp(-1.28, -1.48, lungePosT), // crisp side-profile facing +X directly at Duplicate #1!
          torsoTwist,
          torsoPitch: 0.16 + lungePosT * 0.16 + coil * 0.08,
          headYaw: -torsoTwist * 0.45,
          headPitch: 0.0,
          rightShoulderPitch: THREE.MathUtils.lerp(rShPitchParry, rShPitchCleave, inCleave),
          rightShoulderRoll: THREE.MathUtils.lerp(rShRollParry, rShRollCleave, inCleave),
          rightShoulderYaw: THREE.MathUtils.lerp(rShYawParry, rShYawCleave, inCleave),
          rightElbowPitch: THREE.MathUtils.lerp(rElbParry, rElbCleave, inCleave),
          rightWristPitch: THREE.MathUtils.lerp(rWriPitchParry, rWriPitchCleave, inCleave),
          rightWristRoll: THREE.MathUtils.lerp(rWriRollParry, rWriRollCleave, inCleave),
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.55 + inCleave * 0.35,
          leftShoulderRoll: -0.25 + cleaveSnap * 0.32,
          leftShoulderYaw: 0.32,
          leftElbowPitch: 0.65,
          stanceCrouch: 0.28 + coil * 0.14 + lungePosT * 0.1,
          strideSpread: 0.35 + lungePosT * 0.52,
          windImpulse: 1.85,
          flashAmount: hitFlash,
          flashColor: '#FFBA64',
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    // SHOT 4 (204–276): Pivot through clone mist, parry Bolt #1 (f238), sidestep Bolt #2 (f248), cleave Bolt #3 (f258), charge!
    if (frame < 276) {
      const chargeT = clamp01((frame - 208) / 68);
      const dodgeWave = Math.sin(clamp01((frame - 243) / 11) * Math.PI);
      const parry1 = easeExpoOut(clamp01((frame - 233) / 9)) * (1 - smoothstep(243, 249, frame));
      const cleave3 = easeExpoOut(clamp01((frame - 253) / 9));

      const px = THREE.MathUtils.lerp(-0.45, -0.25, chargeT) - dodgeWave * 0.42;
      const pz = THREE.MathUtils.lerp(-1.25, -2.45, chargeT);

      const torsoTwist = parry1 * 0.52 - dodgeWave * 0.28 + cleave3 * 0.58 - 0.1;
      const hitFlash =
        (frame >= 237 && frame <= 239 ? 0.45 : 0) + (frame >= 257 && frame <= 259 ? 0.45 : 0);

      this.warrior.applyPose(
        {
          rootPos: new THREE.Vector3(px, 0, pz),
          rootYaw: -0.45 - dodgeWave * 0.2,
          torsoTwist,
          torsoPitch: 0.18 + dodgeWave * 0.22 + chargeT * 0.08,
          headYaw: -torsoTwist * 0.48,
          headPitch: -0.04,
          rightShoulderPitch: 0.65 + parry1 * 0.68 + cleave3 * 0.35 - dodgeWave * 0.35,
          rightShoulderRoll: 0.35 - parry1 * 0.58 - cleave3 * 0.82,
          rightShoulderYaw: -0.25 + parry1 * 0.52 + cleave3 * 0.8,
          rightElbowPitch: 0.65 - parry1 * 0.35 - cleave3 * 0.35,
          rightWristPitch: -1.68 - parry1 * 0.42 - cleave3 * 0.4,
          rightWristRoll: -0.35 + parry1 * 0.65 + cleave3 * 0.72,
          rightGripTightness: 1.0,
          leftShoulderPitch: 0.42 + dodgeWave * 0.25,
          leftShoulderRoll: -0.25,
          leftElbowPitch: 0.68,
          stanceCrouch: 0.28 + dodgeWave * 0.32,
          strideSpread: 0.45,
          windImpulse: 2.1,
          flashAmount: hitFlash,
          flashColor: '#FFBA64',
        },
        frame,
        FPS,
        this.windField
      );
      return;
    }

    // SHOT 5 (276–336): Side-angle Polar-Opposite Climax Clash!
    // Deep heroic forward combat lunge (strideSpread = 0.85), two-handed greatsword angled diagonally FORWARD colliding dead-center at (0.0, 1.36, -2.5)!
    const effF = this.applyClimaxHitstopFrame(frame);
    const chargeT = easeExpoOut(clamp01((effF - 276) / 20));
    const swingT = easeExpoOut(clamp01((effF - 284) / 12));
    const holdPush = effF > 296 ? (effF - 296) * 0.008 : 0;

    const xPos = THREE.MathUtils.lerp(-2.65, -1.14, chargeT) + holdPush;
    const clashFlash = frame >= 296 && frame <= 300 ? 0.55 : Math.max(0, 1 - (frame - 300) / 16) * 0.2;

    this.warrior.applyPose(
      {
        rootPos: new THREE.Vector3(xPos, 0, -2.5),
        rootYaw: -Math.PI * 0.5 + 0.08, // crisp side-profile facing +X directly into the white phantom!
        torsoTwist: THREE.MathUtils.lerp(-0.42, 0.28, swingT),
        torsoPitch: THREE.MathUtils.lerp(0.16, 0.34, swingT),
        headYaw: -0.14,
        headPitch: -0.12,
        // Total pitch A = rightShoulderPitch(1.18) + rightElbowPitch(0.22) + rightWristPitch(-2.36) = -0.96 rad -> blade drives diagonally FORWARD into dead-center clash!
        rightShoulderPitch: THREE.MathUtils.lerp(2.15, 1.18, swingT),
        rightShoulderRoll: THREE.MathUtils.lerp(0.18, -0.08, swingT),
        rightShoulderYaw: THREE.MathUtils.lerp(-0.28, 0.16, swingT),
        rightElbowPitch: THREE.MathUtils.lerp(0.68, 0.22, swingT),
        rightWristPitch: THREE.MathUtils.lerp(-1.25, -2.36, swingT),
        rightWristRoll: THREE.MathUtils.lerp(-0.2, 0.12, swingT),
        rightGripTightness: 1.0,
        leftShoulderPitch: THREE.MathUtils.lerp(1.75, 1.12, swingT),
        leftShoulderRoll: THREE.MathUtils.lerp(-0.15, 0.44, swingT),
        leftShoulderYaw: 0.46,
        leftElbowPitch: THREE.MathUtils.lerp(0.75, 0.42, swingT),
        stanceCrouch: 0.32,
        strideSpread: 0.85,
        windImpulse: 2.4,
        flashAmount: frame >= 296 ? clashFlash : 0,
        flashColor: '#FFAA48',
      },
      frame,
      FPS,
      this.windField
    );
  }

  private buildOnionSamples(
    frame: number,
    posFn: (f: number, out: THREE.Vector3) => THREE.Vector3,
    yawFn: (f: number) => number,
    minStartFrame: number,
    lagStep: number,
    baseStretch: number,
    opacityMul = 1.0
  ): OnionSkinSample[] {
    const opacities = [0.60, 0.38, 0.22, 0.12, 0.06];
    const samples: OnionSkinSample[] = [];

    for (let i = 0; i < 5; i++) {
      const gf = frame - (i + 1) * lagStep;
      if (gf < minStartFrame) {
        samples.push({
          visible: false,
          position: new THREE.Vector3(),
          yaw: 0,
          leanForward: 0,
          leanSide: 0,
          smearDir: new THREE.Vector3(0, 0, -1),
          smearStretch: 0,
          opacity: 0,
        });
        continue;
      }

      const pNow = posFn(gf, new THREE.Vector3());
      const pPrev = posFn(gf - 0.6, new THREE.Vector3());
      const smearDir = pPrev.clone().sub(pNow);
      const speed = smearDir.length();
      if (speed > 1e-4) {
        smearDir.divideScalar(speed);
      } else {
        smearDir.set(0, 0, -1);
      }

      samples.push({
        visible: true,
        position: pNow,
        yaw: yawFn(gf),
        leanForward: 0.24,
        leanSide: THREE.MathUtils.clamp(-smearDir.x * 0.28, -0.32, 0.32),
        smearDir,
        smearStretch: (baseStretch + i * 0.22) * Math.min(1.5, 0.65 + speed * 1.4),
        opacity: opacities[i] * opacityMul,
      });
    }

    return samples;
  }

  private updateDuplicates(frame: number, timeSec: number): void {
    // === DUPLICATE #1 (`cloneFront`) ===
    if (frame < 52) {
      const chinLift = smoothstep(14, 24, frame) * (1 - smoothstep(54, 64, frame));
      this.cloneFront.applyPose(
        {
          position: new THREE.Vector3(-0.85, 0, -18.0),
          yaw: 0.06,
          chinTilt: chinLift * THREE.MathUtils.degToRad(5.0),
          leanForward: 0.02,
          leanSide: 0,
          visible: true,
          breathAmount: chinLift * 0.65,
          clothFlare: 0.14,
          velocity: this.tmpVel.set(0, 0, 0),
          dissolve: 0,
          rightArmRaise: smoothstep(46, 54, frame) * 0.6,
          leftArmRaise: 0,
          energyBladeOpacity: 0,
        },
        frame,
        FPS,
        this.windField
      );
      this.cloneFront.hideOnionSkin();
    } else if (frame < 72) {
      const pos = this.getFrontClonePositionAtFrame(frame, this.tmpVecA);
      const prev = this.getFrontClonePositionAtFrame(frame - 0.5, this.tmpVecB);
      const vel = pos.clone().sub(prev).multiplyScalar(FPS * 2);

      this.cloneFront.applyPose(
        {
          position: pos,
          yaw: 0.35,
          chinTilt: 0,
          leanForward: 0.25,
          leanSide: -0.22,
          visible: true,
          breathAmount: 0,
          clothFlare: 0.95,
          velocity: vel,
          dissolve: 0,
          rightArmRaise: 0.45,
          leftArmRaise: 0,
          energyBladeOpacity: 0,
        },
        frame,
        FPS,
        this.windField
      );
      const samples = this.buildOnionSamples(
        frame,
        (f, o) => this.getFrontClonePositionAtFrame(f, o),
        () => 0.35,
        52,
        1.8,
        0.52,
        0.95
      );
      this.cloneFront.updateOnionSkin(samples, timeSec, 0.52, pos);
    } else if (frame < 204) {
      const pos = this.getFrontClonePositionAtFrame(frame, this.tmpVecA);
      const settleT = 1 - smoothstep(72, 86, frame);
      const castRaise = smoothstep(80, 90, frame) * (1 - smoothstep(140, 148, frame));
      const speakTilt = smoothstep(82, 90, frame) * (1 - smoothstep(110, 118, frame));

      let dissolve = 0;
      let flash = 0;
      if (frame >= 178) {
        if (frame <= 180) {
          dissolve = 0.28; // crisp glowing diagonal torso cleave during 3f hitstop!
          flash = 0.9;
        } else {
          dissolve = clamp01(0.28 + ((frame - 180) / 20) * 0.78);
          flash = Math.max(0, 1 - (frame - 180) / 8) * 0.5;
        }
      }

      const visible = dissolve < 0.98;
      this.cloneFront.applyPose(
        {
          position: pos,
          yaw: -0.82, // facing toward Warrior on front-left!
          chinTilt: speakTilt * 0.08,
          leanForward: 0.04 + settleT * 0.18,
          leanSide: settleT * 0.12,
          visible,
          breathAmount: 0,
          clothFlare: 0.14 + settleT * 0.95,
          velocity: this.tmpVel.set(-settleT * 6, 0, settleT * 7),
          dissolve,
          cutBandY: 1.16,
          flashAmount: flash,
          rightArmRaise: Math.max(castRaise, frame >= 144 && frame < 178 ? 0.75 : 0),
          leftArmRaise: frame >= 166 && frame < 178 ? 0.58 : 0,
          energyBladeOpacity: 0,
        },
        frame,
        FPS,
        this.windField
      );

      if (frame >= 72 && frame <= 92) {
        const ghostFade = 1 - smoothstep(76, 92, frame);
        const samples = this.buildOnionSamples(
          frame,
          (f, o) => this.getFrontClonePositionAtFrame(f, o),
          () => -0.75,
          71,
          1.4,
          0.42,
          ghostFade * 0.85
        );
        this.cloneFront.updateOnionSkin(samples, timeSec, ghostFade * 0.42, pos);
      } else {
        this.cloneFront.hideOnionSkin();
      }
    } else {
      this.cloneFront.root.visible = false;
      this.cloneFront.hideOnionSkin();
    }

    // === DUPLICATE #2 (`cloneRunner`) ===
    if (frame < 52) {
      this.cloneRunner.root.visible = false;
      this.cloneRunner.hideOnionSkin();
      return;
    }

    if (frame < 78) {
      this.cloneRunner.applyPose(
        {
          position: new THREE.Vector3(-0.85, 0, -18.0),
          yaw: 0.06,
          chinTilt: 0,
          leanForward: 0.05,
          leanSide: 0,
          visible: true,
          breathAmount: 0,
          clothFlare: 0.35,
          velocity: this.tmpVel.set(0, 0, 0),
          dissolve: 0,
          rightArmRaise: 0.25,
          leftArmRaise: 0.25,
          energyBladeOpacity: 0,
        },
        frame,
        FPS,
        this.windField
      );
      this.cloneRunner.hideOnionSkin();
      return;
    }

    const effF = frame >= 276 ? this.applyClimaxHitstopFrame(frame) : frame;
    const rPos = this.getRunnerPositionAtFrame(frame, this.tmpVecA);
    const rPrev = this.getRunnerPositionAtFrame(Math.max(78, frame - 0.6), this.tmpVecB);
    const rVel = rPos.clone().sub(rPrev).multiplyScalar(FPS / 0.6);

    const isShot5 = frame >= 276;
    const isShot4 = frame >= 204 && frame < 276;
    const isShot2 = frame >= 78 && frame < 144;

    const yaw = isShot5
      ? -Math.PI * 0.5 - 0.08
      : Math.atan2(-0.5 - rPos.x, 0.2 - rPos.z);

    const twinCast = isShot4 ? smoothstep(210, 218, frame) * (1 - smoothstep(254, 262, frame)) : 0;
    const lungeBlade = isShot4 ? smoothstep(250, 260, frame) : isShot5 ? 1.0 : 0;
    const climaxThrust = isShot5 ? easeExpoOut(clamp01((effF - 282) / 14)) : 0;
    const clashFlash = frame >= 296 && frame <= 300 ? 0.85 : Math.max(0, 1 - (frame - 300) / 16) * 0.25;

    this.cloneRunner.applyPose(
      {
        position: rPos,
        yaw,
        chinTilt: isShot5 ? 0.06 : 0.02,
        leanForward: isShot5 ? 0.14 + climaxThrust * 0.1 : 0.26,
        leanSide: isShot5 ? 0 : THREE.MathUtils.clamp(-rVel.x * 0.045, -0.34, 0.34),
        visible: frame < 144 || frame >= 204,
        breathAmount: 0,
        clothFlare: isShot5 ? 0.55 + Math.exp(-Math.max(0, frame - 296) / 10) * 0.65 : 0.92,
        velocity: rVel,
        dissolve: 0,
        flashAmount: frame >= 296 ? clashFlash : 0,
        rightArmRaise: isShot5 ? 0.72 + climaxThrust * 0.32 : Math.max(twinCast, lungeBlade * 0.92, isShot2 ? 0.32 : 0),
        leftArmRaise: isShot5 ? 0.58 + climaxThrust * 0.25 : twinCast,
        armYawBias: isShot5 ? 0.05 : 0.14,
        energyBladeOpacity: lungeBlade,
        energyBladePitch: isShot5 ? -0.34 : 0.05,
        energyBladeLength: isShot5 ? 0.56 : 0.85,
      },
      frame,
      FPS,
      this.windField
    );

    if (isShot2) {
      const samples = this.buildOnionSamples(
        frame,
        (f, o) => this.getRunnerPositionAtFrame(f, o),
        (f) => {
          const p = this.getRunnerPositionAtFrame(f, new THREE.Vector3());
          return Math.atan2(-0.5 - p.x, 0.2 - p.z);
        },
        78,
        3.0, // wide staggered spacing so all 5 onion-skin shells read unmistakably down the avenue!
        0.65,
        1.0
      );
      this.cloneRunner.updateOnionSkin(samples, timeSec, 0.62, rPos);
    } else if (isShot4) {
      const samples = this.buildOnionSamples(
        frame,
        (f, o) => this.getRunnerPositionAtFrame(f, o),
        (f) => {
          const p = this.getRunnerPositionAtFrame(f, new THREE.Vector3());
          return Math.atan2(-0.5 - p.x, 0.2 - p.z);
        },
        204,
        2.5,
        0.72,
        1.05
      );
      this.cloneRunner.updateOnionSkin(samples, timeSec, 0.66, rPos);
    } else if (isShot5 && frame <= 306) {
      const trailFade = 1 - smoothstep(296, 306, frame);
      const samples = this.buildOnionSamples(
        Math.min(frame, 296),
        (f, o) => this.getRunnerPositionAtFrame(f, o),
        () => -Math.PI * 0.5 - 0.08,
        276,
        2.0,
        0.55,
        trailFade * 0.95
      );
      this.cloneRunner.updateOnionSkin(samples, timeSec, trailFade * 0.55, rPos);
    } else {
      this.cloneRunner.hideOnionSkin();
    }
  }

  private updateCombatVFX(frame: number, timeSec: number): void {
    let cyanIntensityA = 0;
    let cyanIntensityB = 0;
    let warmIntensity = 0;

    // === 1. ARCANE RUNE CIRCLES ===
    this.runeMain.hide();
    this.runeTwinLeft.hide();
    this.runeTwinRight.hide();

    // Shot 1 Split Rune Ring (f52-72)
    if (frame >= 50 && frame < 72) {
      const bloom = smoothstep(50, 56, frame) * (1 - smoothstep(66, 72, frame));
      const pos = new THREE.Vector3(-0.85, 1.38, -17.35);
      this.runeMain.setTransform(pos, this.camera.position, 0.45 + bloom * 1.15, bloom * 0.95, timeSec, 1.35);
      this.env.cyanSpellLightA.position.copy(pos);
      cyanIntensityA = bloom * 14.0;
    }

    // Shot 2 & early Shot 3: Front Duplicate #1 casting crisp cyan rune ring right in front of his outstretched palm!
    if (frame >= 80 && frame <= 156) {
      const appear = smoothstep(80, 90, frame) * (1 - smoothstep(144, 156, frame));
      const handPos = this.cloneFront.getCastHandWorldPosition('right', this.tmpVecA);
      const toWarrior = this.tmpVecB.set(-1.45, 1.35, 0.55).sub(handPos).normalize();
      const ringPos = handPos.clone().addScaledVector(toWarrior, 0.35);
      const pulse = 1.0 + 0.06 * Math.sin(timeSec * 14.0);
      this.runeMain.setTransform(
        ringPos,
        this.tmpVecC.set(-1.45, 1.35, 0.55),
        (0.28 + appear * 0.65) * pulse,
        appear * 0.96,
        timeSec,
        1.5
      );
      this.env.cyanSpellLightA.position.copy(ringPos);
      cyanIntensityA = appear * 11.0;
    }

    // Shot 4: Duplicate #2 conjures TWIN spinning rune rings (f212-254)
    if (frame >= 210 && frame <= 256) {
      const envTwin = smoothstep(210, 218, frame) * (1 - smoothstep(248, 256, frame));
      const rHand = this.cloneRunner.getCastHandWorldPosition('right', this.tmpVecA);
      const lHand = this.cloneRunner.getCastHandWorldPosition('left', this.tmpVecB);
      const target = this.tmpVecC.set(-0.45, 1.32, -1.65);

      const dirR = target.clone().sub(rHand).normalize();
      const dirL = target.clone().sub(lHand).normalize();
      const posR = rHand.clone().addScaledVector(dirR, 0.42);
      const posL = lHand.clone().addScaledVector(dirL, 0.42);

      this.runeTwinRight.setTransform(posR, target, 0.34 + envTwin * 0.68, envTwin * 0.95, timeSec, 1.8);
      this.runeTwinLeft.setTransform(posL, target, 0.34 + envTwin * 0.68, envTwin * 0.95, timeSec, -1.8);
      this.env.cyanSpellLightA.position.copy(posR);
      cyanIntensityA = envTwin * 16.0;
    }

    // Shot 5: Climax Cyan Arcane Rune backing the Antagonist's ward at the clash point!
    if (frame >= 286 && frame <= 333) {
      const envC = smoothstep(286, 296, frame) * (1 - smoothstep(326, 333, frame));
      const pos = new THREE.Vector3(0.42, 1.34, -2.5);
      this.runeMain.setTransform(pos, new THREE.Vector3(-3.0, 1.34, -2.5), 0.72 + envC * 0.52, envC * 0.85, timeSec, 1.6);
      this.env.cyanSpellLightA.position.set(0.55, 1.38, -2.1);
      cyanIntensityA = envC * 12.0;
    }

    // === 2. SPECTRAL LANCE PROJECTILES ===
    for (const p of this.projectiles) p.hide();

    const evalProjectile = (
      idx: number,
      launchF: number,
      impactF: number,
      startPos: THREE.Vector3,
      impactPos: THREE.Vector3,
      ricochetDir?: THREE.Vector3,
      ricochetFrames = 8
    ) => {
      if (frame < launchF || frame > impactF + ricochetFrames) return;
      const proj = this.projectiles[idx];

      if (frame <= impactF) {
        const u = clamp01((frame - launchF) / Math.max(1, impactF - launchF));
        const pos = this.tmpVecA.copy(startPos).lerp(impactPos, u);
        const dir = this.tmpVecB.copy(impactPos).sub(startPos).normalize();
        proj.setState(pos, dir, smoothstep(launchF, launchF + 2, frame), 1.0);
        this.env.cyanSpellLightB.position.copy(pos);
        cyanIntensityB = Math.max(cyanIntensityB, 14.0);
      } else if (ricochetDir) {
        const ru = clamp01((frame - impactF) / Math.max(1, ricochetFrames));
        const pos = this.tmpVecA.copy(impactPos).addScaledVector(ricochetDir, ru * 4.8);
        proj.setState(pos, ricochetDir, (1 - ru) * 0.9, 1.0 - ru * 0.25);
        this.env.cyanSpellLightB.position.copy(pos);
        cyanIntensityB = Math.max(cyanIntensityB, (1 - ru) * 10.0);
      }
    };

    // Shot 2: Duplicate #1 fires 2 blazing point-blank cyan arcane lances toward Warrior
    if (frame >= 116 && frame < 144) {
      evalProjectile(
        0,
        116,
        145,
        new THREE.Vector3(0.85, 1.44, -1.25),
        new THREE.Vector3(-1.12, 1.42, 0.25)
      );
      evalProjectile(
        1,
        126,
        152,
        new THREE.Vector3(0.88, 1.38, -1.22),
        new THREE.Vector3(-0.98, 1.28, 0.05)
      );
    } else if (frame >= 144 && frame <= 168) {
      // Shot 3: Bolt #1 deflected off greatsword flat at f152 (ricocheting cleanly up/left on F156!)
      evalProjectile(
        0,
        142,
        152,
        new THREE.Vector3(0.98, 1.44, -1.35),
        new THREE.Vector3(-0.32, 1.42, -0.95),
        new THREE.Vector3(-0.38, 0.82, 0.42).normalize(),
        8
      );
      // Bolt #2 streaks bright cyan-white dead-center across open gap on Audit F156 toward warrior's parry at f160!
      evalProjectile(
        1,
        149,
        160,
        new THREE.Vector3(1.05, 1.36, -1.42),
        new THREE.Vector3(-0.15, 1.28, -1.08),
        new THREE.Vector3(-0.55, 0.62, 0.55).normalize(),
        8
      );
    }

    // Shot 4: Duplicate #2's 3-bolt staggered spectral volley (f226, f234, f246)
    if (frame >= 224 && frame <= 266) {
      const launchPos1 = this.getRunnerPositionAtFrame(226, new THREE.Vector3()).add(new THREE.Vector3(-0.18, 1.38, 0.35));
      const launchPos2 = this.getRunnerPositionAtFrame(234, new THREE.Vector3()).add(new THREE.Vector3(0.22, 1.35, 0.35));
      const launchPos3 = this.getRunnerPositionAtFrame(246, new THREE.Vector3()).add(new THREE.Vector3(-0.15, 1.36, 0.35));

      evalProjectile(
        0,
        226,
        238,
        launchPos1,
        new THREE.Vector3(-0.15, 1.36, -1.85),
        new THREE.Vector3(-0.65, 0.58, 0.48).normalize(),
        7
      );
      evalProjectile(
        1,
        234,
        252,
        launchPos2,
        new THREE.Vector3(-0.55, 1.42, 0.65)
      );
      evalProjectile(
        2,
        246,
        258,
        launchPos3,
        new THREE.Vector3(-0.08, 1.38, -2.35),
        new THREE.Vector3(0.72, 0.52, -0.34).normalize(),
        7
      );
    }

    // === 3. WARRIOR GREATSWORD SLASH SMEAR ARCS (WARM MOLTEN STEEL-AMBER!) ===
    if (frame >= 148 && frame <= 165) {
      const p = clamp01((frame - 148) / 10);
      const fade = 1 - smoothstep(158, 165, frame);
      this.slashParry.update({
        visible: true,
        position: new THREE.Vector3(-0.85, 1.28, -0.82),
        rotation: new THREE.Euler(Math.PI * 0.42, 0.15, -0.25),
        scale: 0.88,
        progress: easeExpoOut(p),
        opacity: fade * 0.95,
        timeSec,
      });
    } else if (frame >= 235 && frame <= 245) {
      const p = clamp01((frame - 235) / 6);
      const fade = 1 - smoothstep(240, 245, frame);
      this.slashParry.update({
        visible: true,
        position: new THREE.Vector3(-0.32, 1.32, -1.72),
        rotation: new THREE.Euler(0.45, -0.45, 0.62),
        scale: 0.92,
        progress: easeExpoOut(p),
        opacity: fade * 0.96,
        timeSec,
      });
    } else if (frame >= 255 && frame <= 265) {
      const p = clamp01((frame - 255) / 6);
      const fade = 1 - smoothstep(260, 265, frame);
      this.slashParry.update({
        visible: true,
        position: new THREE.Vector3(-0.12, 1.34, -2.18),
        rotation: new THREE.Euler(-0.25, 0.35, -0.58),
        scale: 0.95,
        progress: easeExpoOut(p),
        opacity: fade * 0.95,
        timeSec,
      });
    } else {
      this.slashParry.mesh.visible = false;
    }

    // Massive Horizontal-Diagonal Cleave Arc slicing cleanly right through Duplicate #1 (Shot 3 f170-190)!
    if (frame >= 170 && frame <= 190) {
      const effF = this.applyCleaveHitstopFrame(frame);
      const p = easeExpoOut(clamp01((effF - 170) / 8));
      const fade = frame <= 180 ? 1.0 : 1 - smoothstep(180, 190, frame);
      this.slashCleave.update({
        visible: true,
        position: new THREE.Vector3(0.05, 1.24, -1.32),
        rotation: new THREE.Euler(0.32, 0.08, -0.28),
        scale: 0.96,
        progress: p,
        opacity: fade * 0.96,
        timeSec,
      });
    } else {
      this.slashCleave.mesh.visible = false;
    }

    // Shot 5 Climax Two-Handed Overhead/Diagonal Molten Slash Arc colliding at dead-center (f286-324)!
    if (frame >= 286 && frame <= 324) {
      const effF = this.applyClimaxHitstopFrame(frame);
      const p = easeExpoOut(clamp01((effF - 286) / 10));
      const fade = frame <= 300 ? 1.0 : 1 - smoothstep(300, 324, frame);
      this.slashClimax.update({
        visible: true,
        position: new THREE.Vector3(-1.04, 1.36, -2.42),
        rotation: new THREE.Euler(Math.PI * 0.5, 0.0, -0.22),
        scale: 0.88,
        progress: p,
        opacity: fade * 0.95,
        timeSec,
      });
    } else {
      this.slashClimax.mesh.visible = false;
    }

    // === 4. GPU-INSTANCED SPARKS, DUPLICATE SHATTER & SHOT 5 CLIMAX SHOCKWAVE ===
    this.particles.updateSparks(frame, FPS, this.sparkEvents);
    this.particles.updateShatter(frame, FPS, this.shatterEvents);

    if (frame >= 288 && frame <= 334) {
      const impactPos = new THREE.Vector3(0.0, 1.36, -2.5);
      const swProg = frame < 296 ? 0 : easeCubicOut(clamp01((frame - 296) / 34));
      const wardOp = smoothstep(288, 295, frame) * (1 - smoothstep(326, 334, frame));
      const flashInt =
        frame < 295
          ? smoothstep(292, 295, frame) * 0.25
          : frame <= 300
            ? 0.68
            : Math.max(0.18, 0.65 - (frame - 300) / 34);

      this.particles.updateClimaxClash(true, impactPos, this.camera.position, swProg, flashInt, wardOp * 0.68, timeSec);
    } else {
      this.particles.updateClimaxClash(false, this.tmpVecA, this.camera.position, 0, 0, 0, timeSec);
    }

    // === 5. DYNAMIC WARM SPARK LIGHT SPILL ON WET BASALT & OBSIDIAN ARMOR ===
    const pulseLight = (hitF: number, decayF: number, peak: number, pos: THREE.Vector3) => {
      const df = frame - hitF;
      if (df >= 0 && df <= decayF) {
        const intensity = peak * Math.exp(-df / (decayF * 0.38));
        if (intensity > warmIntensity) {
          warmIntensity = intensity;
          this.env.warmSparkLight.position.copy(pos);
        }
      }
    };

    pulseLight(152, 14, 15, new THREE.Vector3(-0.32, 1.42, -0.95));
    pulseLight(160, 14, 14, new THREE.Vector3(-0.15, 1.28, -1.08));
    pulseLight(178, 20, 16, new THREE.Vector3(1.08, 1.24, -1.42));
    pulseLight(238, 14, 15, new THREE.Vector3(-0.25, 1.38, -1.85));
    pulseLight(258, 14, 14, new THREE.Vector3(-0.08, 1.38, -2.35));
    if (frame >= 295 && frame <= 334) {
      const cFade = frame <= 300 ? 1.0 : Math.max(0.32, 1 - (frame - 300) / 34);
      warmIntensity = Math.max(warmIntensity, 14 * cFade);
      this.env.warmSparkLight.position.set(-0.35, 1.36, -2.15);
    }

    if (frame >= 178 && frame <= 200) {
      const sGlow = Math.exp(-(frame - 178) / 8.5) * 14;
      this.env.cyanSpellLightA.position.set(1.25, 1.22, -1.45);
      cyanIntensityA = Math.max(cyanIntensityA, sGlow);
    }

    this.env.cyanSpellLightA.intensity = cyanIntensityA;
    this.env.cyanSpellLightB.intensity = cyanIntensityB;
    this.env.warmSparkLight.intensity = warmIntensity;
  }

  public dispose(): void {
    this.env.dispose();
    this.warrior.dispose();
    this.cloneFront.dispose();
    this.cloneRunner.dispose();
    this.runeMain.dispose();
    this.runeTwinLeft.dispose();
    this.runeTwinRight.dispose();
    for (const p of this.projectiles) p.dispose();
    this.slashParry.dispose();
    this.slashCleave.dispose();
    this.slashClimax.dispose();
    this.particles.dispose();
  }
}
