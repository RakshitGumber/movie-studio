import * as THREE from 'three';
import { createPainterlyMaterial } from '../shaders/PainterlyMaterial';
import { DAWN_PALETTE, DAWN_RIM_DIR, DAWN_SUN_DIR } from '../scenes/dawn-ambush/palette';
import { evaluateDeterministicSpring } from './SakugaTiming';
import type { WindField } from '../engine/WindField';

export interface WarriorPose {
  rootPos?: THREE.Vector3;
  rootYaw: number;
  torsoTwist: number;
  torsoPitch: number;
  headYaw: number;
  headPitch: number;
  headRoll?: number;
  // Hierarchical right-arm & greatsword controls
  rightShoulderPitch: number;
  rightShoulderRoll: number;
  rightShoulderYaw: number;
  rightElbowPitch: number;
  rightWristPitch: number;
  rightWristRoll: number;
  rightGripTightness: number;
  // Left arm balance / two-handed support
  leftShoulderPitch: number;
  leftShoulderRoll: number;
  leftShoulderYaw?: number;
  leftElbowPitch: number;
  leftWristPitch?: number;
  leftWristRoll?: number;
  // Stance bend & dynamic combat stride
  stanceCrouch: number;
  strideSpread?: number; // 0 = neutral, >0 = heroic forward combat lunge stride!
  windImpulse?: number;
  // Sakuga impact rim flash
  flashAmount?: number;
  flashColor?: THREE.ColorRepresentation;
}

export interface WarriorRigOptions {
  keyLightDir?: THREE.Vector3;
  rimLightDir?: THREE.Vector3;
  armorBase?: THREE.ColorRepresentation;
  armorLit?: THREE.ColorRepresentation;
  armorPenumbra?: THREE.ColorRepresentation;
  armorShadow?: THREE.ColorRepresentation;
  armorTrim?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  capeColor?: THREE.ColorRepresentation;
  capeShadow?: THREE.ColorRepresentation;
  rimIntensity?: number;
}

/**
 * Heavy black-armored dark-fantasy warrior protagonist:
 * - Sculpted tapered V-cuirass, flush overlapping solid pauldrons (zero gaps), armored gauntlets/greaves
 * - Sleek open-jaw dark-steel war-helm with swept dark hair & wind-animated weathered mantle/cape
 * - Hierarchical right-arm chain (shoulder -> elbow -> wrist -> fingers) wielding a broad beveled greatsword
 */
export class WarriorRig {
  public readonly root = new THREE.Group();
  public readonly pelvis = new THREE.Group();
  public readonly torso = new THREE.Group();
  public readonly neck = new THREE.Group();
  public readonly head = new THREE.Group();

  // Hierarchical right arm chain holding the greatsword
  public readonly rightShoulder = new THREE.Group();
  public readonly rightElbow = new THREE.Group();
  public readonly rightWrist = new THREE.Group();
  public readonly rightFingers: THREE.Group[] = [];
  public readonly greatsword = new THREE.Group();

  // Left arm chain
  public readonly leftShoulder = new THREE.Group();
  public readonly leftElbow = new THREE.Group();
  public readonly leftWrist = new THREE.Group();

  // Legs
  public readonly leftHip = new THREE.Group();
  public readonly leftKnee = new THREE.Group();
  public readonly rightHip = new THREE.Group();
  public readonly rightKnee = new THREE.Group();

  // Continuous spring-deformed dark warrior mantle/cape + collar scarf tails
  private capeMesh!: THREE.Mesh;
  private capeRestPositions!: Float32Array;
  private readonly hairLocks: THREE.Mesh[] = [];

  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly painterlyMaterials: Array<THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> }> = [];

  constructor(opts: WarriorRigOptions = {}) {
    this.root.name = 'WarriorProtagonist';
    const keyDir = opts.keyLightDir ?? DAWN_SUN_DIR;
    const rimDir = opts.rimLightDir ?? DAWN_RIM_DIR;
    const rimCol = opts.rimColor ?? DAWN_PALETTE.rimLightHex;
    const rimMul = opts.rimIntensity ?? 1.0;

    // === ZELVA PAINTERLY MATERIALS ===
    const armorMat = createPainterlyMaterial({
      color: opts.armorBase ?? '#222531',
      litColor: opts.armorLit ?? '#DFC5A6',
      penumbraColor: opts.armorPenumbra ?? '#5E5B75',
      shadowColor: opts.armorShadow ?? '#191D2E',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.4 * rimMul,
      rimPower: 3.0,
      painterlyWeight: 0.56,
      roughness: 0.34,
      metalness: 0.74,
      brushScale: 4.5,
      brushStrength: 0.14,
      side: THREE.DoubleSide,
    });

    const armorTrimMat = createPainterlyMaterial({
      color: opts.armorTrim ?? '#3A3B48',
      litColor: opts.armorLit ?? '#E8CCA6',
      penumbraColor: opts.armorPenumbra ?? '#66627A',
      shadowColor: opts.armorShadow ?? '#1E2234',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.45 * rimMul,
      rimPower: 2.8,
      painterlyWeight: 0.48,
      roughness: 0.28,
      metalness: 0.84,
      side: THREE.DoubleSide,
    });

    const underSuitMat = createPainterlyMaterial({
      color: opts.armorBase ?? '#262836',
      litColor: '#918082',
      penumbraColor: '#44425B',
      shadowColor: opts.armorShadow ?? '#1A1D2D',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 0.65 * rimMul,
      roughness: 0.82,
      metalness: 0.12,
    });

    const capeMat = createPainterlyMaterial({
      color: opts.capeColor ?? '#1E1B26',
      litColor: '#6B5C5E',
      penumbraColor: '#3B3447',
      shadowColor: opts.capeShadow ?? '#151726',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.15 * rimMul,
      rimPower: 3.1,
      painterlyWeight: 0.56,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });

    const hairMat = createPainterlyMaterial({
      color: '#191B26',
      litColor: '#70687B',
      penumbraColor: '#37394F',
      shadowColor: opts.armorShadow ?? '#151826',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.25 * rimMul,
      rimPower: 2.8,
      roughness: 0.66,
      metalness: 0.14,
      side: THREE.DoubleSide,
    });

    const skinMat = createPainterlyMaterial({
      color: '#CCA895',
      litColor: '#FFE8D2',
      penumbraColor: '#B88274',
      shadowColor: '#3A3244',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.25 * rimMul,
      rimPower: 2.5,
      painterlyWeight: 0.54,
      roughness: 0.62,
      metalness: 0.02,
    });

    const bladeCoreMat = createPainterlyMaterial({
      color: '#6C7382',
      litColor: '#FFF2DC',
      penumbraColor: '#8B92A8',
      shadowColor: '#242A3E',
      rimColor: '#FFF5DA',
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.65 * rimMul,
      rimPower: 2.4,
      painterlyWeight: 0.44,
      roughness: 0.22,
      metalness: 0.9,
    });

    const bladeEdgeMat = createPainterlyMaterial({
      color: '#D2D7E0',
      litColor: '#FFF9EE',
      penumbraColor: '#C1C9DC',
      shadowColor: '#48526D',
      rimColor: '#FFF8E4',
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.8 * rimMul,
      rimPower: 2.1,
      painterlyWeight: 0.38,
      roughness: 0.14,
      metalness: 0.95,
    });

    const hiltGoldMat = createPainterlyMaterial({
      color: '#9A7C50',
      litColor: '#FFE6AE',
      penumbraColor: '#A37B56',
      shadowColor: '#3A2E2E',
      rimColor: '#FFE8B6',
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.35 * rimMul,
      roughness: 0.28,
      metalness: 0.85,
    });

    const leatherMat = createPainterlyMaterial({
      color: '#3D2A24',
      litColor: '#B58970',
      penumbraColor: '#694740',
      shadowColor: '#261D26',
      rimColor: rimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 0.72 * rimMul,
      roughness: 0.76,
      metalness: 0.1,
    });

    this.materials.push(
      armorMat,
      armorTrimMat,
      underSuitMat,
      capeMat,
      hairMat,
      skinMat,
      bladeCoreMat,
      bladeEdgeMat,
      hiltGoldMat,
      leatherMat
    );
    this.painterlyMaterials.push(
      armorMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      armorTrimMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      capeMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      bladeCoreMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      bladeEdgeMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> }
    );

    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    const addMesh = (
      parent: THREE.Object3D,
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      pos?: [number, number, number],
      rot?: [number, number, number],
      scale?: [number, number, number]
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geom, mat);
      if (pos) m.position.set(pos[0], pos[1], pos[2]);
      if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
      if (scale) m.scale.set(scale[0], scale[1], scale[2]);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // === PELVIS & ARMORED BELT ===
    this.pelvis.position.set(0, 0.98, 0);
    this.root.add(this.pelvis);

    addMesh(this.pelvis, track(new THREE.CylinderGeometry(0.17, 0.19, 0.18, 16)), underSuitMat, [0, 0, 0], [0, 0, 0], [1.08, 1, 0.82]);
    addMesh(this.pelvis, track(new THREE.CylinderGeometry(0.195, 0.2, 0.075, 16)), leatherMat, [0, 0.055, 0], [0, 0, 0], [1.08, 1, 0.84]);
    addMesh(this.pelvis, track(new THREE.BoxGeometry(0.095, 0.085, 0.045)), hiltGoldMat, [0, 0.055, -0.175]);

    // Tapered overlapping fauld skirt plates (continuous silhouette around waist)
    addMesh(
      this.pelvis,
      track(new THREE.CylinderGeometry(0.19, 0.25, 0.25, 16, 1, false)),
      armorMat,
      [0, -0.11, 0],
      [0, 0, 0],
      [1.08, 1, 0.84]
    );
    addMesh(
      this.pelvis,
      track(new THREE.CylinderGeometry(0.242, 0.256, 0.032, 16)),
      armorTrimMat,
      [0, -0.225, 0],
      [0, 0, 0],
      [1.08, 1, 0.84]
    );

    // === LEGS (Firmly grounded at y = 0) ===
    const buildLeg = (side: -1 | 1, hipGroup: THREE.Group, kneeGroup: THREE.Group) => {
      hipGroup.position.set(side * 0.125, -0.04, 0);
      this.pelvis.add(hipGroup);

      addMesh(hipGroup, track(new THREE.CylinderGeometry(0.098, 0.08, 0.44, 14)), armorMat, [0, -0.22, 0]);
      addMesh(hipGroup, track(new THREE.BoxGeometry(0.085, 0.34, 0.045)), armorTrimMat, [0, -0.22, -0.075]);

      kneeGroup.position.set(0, -0.45, 0);
      hipGroup.add(kneeGroup);
      addMesh(kneeGroup, track(new THREE.SphereGeometry(0.082, 12, 10)), armorTrimMat, [0, 0, -0.025], [0, 0, 0], [1, 1.15, 0.9]);
      addMesh(kneeGroup, track(new THREE.CylinderGeometry(0.078, 0.064, 0.43, 14)), armorMat, [0, -0.22, 0.005]);
      addMesh(kneeGroup, track(new THREE.BoxGeometry(0.058, 0.38, 0.038)), armorTrimMat, [0, -0.22, -0.058]);

      // Sabaton grounded cleanly at y = 0
      addMesh(kneeGroup, track(new THREE.BoxGeometry(0.115, 0.085, 0.24)), armorMat, [0, -0.448, -0.045]);
      addMesh(kneeGroup, track(new THREE.ConeGeometry(0.06, 0.1, 6)), armorTrimMat, [0, -0.448, -0.195], [-Math.PI / 2, 0, 0]);
    };

    buildLeg(-1, this.leftHip, this.leftKnee);
    buildLeg(1, this.rightHip, this.rightKnee);

    // === SCULPTED ANATOMICAL V-TAPERED CUIRASS (Lathe profile, smooth bevels) ===
    this.torso.position.set(0, 0.09, 0);
    this.pelvis.add(this.torso);

    const cuirassProfile = [
      new THREE.Vector2(0.165, 0.0),
      new THREE.Vector2(0.185, 0.12),
      new THREE.Vector2(0.225, 0.26),
      new THREE.Vector2(0.265, 0.42),
      new THREE.Vector2(0.245, 0.51),
      new THREE.Vector2(0.155, 0.56),
    ];
    const cuirassGeom = track(new THREE.LatheGeometry(cuirassProfile, 20));
    addMesh(this.torso, cuirassGeom, armorMat, [0, 0, 0], [0, 0, 0], [1.14, 1.0, 0.78]);

    // Sculpted subtle beveled pectoral armor seam
    addMesh(this.torso, track(new THREE.BoxGeometry(0.32, 0.03, 0.04)), armorTrimMat, [0, 0.36, -0.188]);
    // Sculpted shoulder yoke / clavicle collar plate
    addMesh(
      this.torso,
      track(new THREE.CylinderGeometry(0.21, 0.275, 0.1, 18)),
      armorTrimMat,
      [0, 0.49, 0],
      [0, 0, 0],
      [1.14, 1.0, 0.78]
    );
    // High beveled gorget collar protecting the neck (sleek low-profile trim)
    addMesh(this.torso, track(new THREE.CylinderGeometry(0.128, 0.168, 0.105, 20)), armorMat, [0, 0.55, 0]);
    addMesh(this.torso, track(new THREE.TorusGeometry(0.13, 0.008, 10, 24)), armorTrimMat, [0, 0.598, 0], [Math.PI / 2, 0, 0]);

    // Flush diagonal leather-and-steel sword baldric hugging the front cuirass cleanly
    addMesh(this.torso, track(new THREE.BoxGeometry(0.052, 0.44, 0.024)), leatherMat, [0.0, 0.31, -0.195], [-0.08, 0, -0.52]);
    addMesh(this.torso, track(new THREE.BoxGeometry(0.064, 0.064, 0.032)), hiltGoldMat, [-0.04, 0.36, -0.205], [-0.08, 0, -0.52]);

    // === NECK & SLEEK DARK-FANTASY KNIGHT HELM + SWEPT HAIR ===
    this.neck.position.set(0, 0.59, 0);
    this.torso.add(this.neck);
    addMesh(this.neck, track(new THREE.CylinderGeometry(0.068, 0.082, 0.11, 12)), underSuitMat, [0, 0.04, 0]);

    this.head.position.set(0, 0.11, 0);
    this.neck.add(this.head);

    // === SINGLE SEAMLESS VERTEX-SCULPTED ANIME-CINEMA HEAD & SLEEK OPEN-CHEEK WAR-HELM ===
    // Build one smooth, continuous anatomical head (cranium -> cheekbone -> jawline -> chin -> nose bridge)
    // phiStart = Math.PI * 0.5 places the UV seam at +Z (hidden inside rear helm), keeping both cheeks 100% seamless!
    const headGeom = track(new THREE.SphereGeometry(0.112, 36, 28, Math.PI * 0.5));
    const hPos = headGeom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hPos.count; i++) {
      let x = hPos.getX(i);
      let y = hPos.getY(i);
      let z = hPos.getZ(i);

      // Base heroic proportions: slightly narrower width, slightly taller cranium-to-chin ratio
      x *= 0.87;
      y *= 1.12;
      z *= 0.98;

      // Smooth jawline & chin taper below cheekbone level (y < 0.01)
      if (y < 0.01) {
        const t = THREE.MathUtils.clamp((0.01 - y) / 0.135, 0, 1);
        const taper = 1.0 - 0.36 * t * t;
        x *= taper;
        // Bring front chin smoothly forward/downward, tuck rear under-skull cleanly toward neck
        if (z < 0) {
          z -= 0.016 * Math.sin(t * Math.PI * 0.72) * Math.exp(-(x * x) / 0.0038);
          y -= 0.012 * t * t * Math.exp(-(x * x) / 0.0035);
        } else {
          z *= 1.0 - 0.28 * t;
        }
      }

      // Subtle anatomical cheekbone plane catching warm dawn rim-light cleanly
      const cheekMask =
        Math.exp(-Math.pow((y - 0.002) / 0.036, 2)) *
        Math.exp(-Math.pow((Math.abs(x) - 0.068) / 0.028, 2)) *
        THREE.MathUtils.smoothstep(-z, 0.0, 0.075);
      x += Math.sign(x) * 0.008 * cheekMask;
      z -= 0.004 * cheekMask;

      // Subtle eye-socket recess beneath helm brow shadow
      if (z < -0.05) {
        const eyeMask =
          Math.exp(-Math.pow((y - 0.028) / 0.018, 2)) *
          Math.exp(-Math.pow((Math.abs(x) - 0.036) / 0.018, 2));
        z += 0.009 * eyeMask;
      }

      // Clean sculpted nose ridge along midline (-Z)
      if (z < -0.06) {
        const noseMask =
          Math.exp(-Math.pow(x / 0.014, 2)) *
          Math.exp(-Math.pow((y - 0.006) / 0.026, 2));
        z -= 0.022 * noseMask;
      }

      hPos.setXYZ(i, x, y, z);
    }
    headGeom.computeVertexNormals();
    addMesh(this.head, headGeom, skinMat, [0, 0.08, -0.006]);

    // Sleek dark-steel open-cheek war-helm / sallet dome sitting flush over upper brow & cranium
    addMesh(
      this.head,
      track(new THREE.SphereGeometry(0.122, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.54)),
      armorMat,
      [0, 0.106, 0.004],
      [0.14, 0, 0],
      [0.95, 1.06, 1.07]
    );
    // Flush thin beveled metallic rim hugging the lower edge of the helm dome (zero floating gap)
    addMesh(
      this.head,
      track(new THREE.TorusGeometry(0.119, 0.006, 10, 32)),
      armorTrimMat,
      [0, 0.098, 0.002],
      [Math.PI * 0.5 + 0.14, 0, 0],
      [0.95, 1.07, 1.0]
    );
    // Angled sleek brow visor casting heroic shadow over eyes
    addMesh(
      this.head,
      track(new THREE.CylinderGeometry(0.12, 0.127, 0.032, 24, 1, true, -Math.PI * 0.36, Math.PI * 0.72)),
      armorTrimMat,
      [0, 0.108, -0.008],
      [0.18, Math.PI, 0]
    );
    // Swept rear sallet neck-guard tightly covering back of skull while keeping cheek & jawline wide open
    addMesh(
      this.head,
      track(new THREE.CylinderGeometry(0.11, 0.132, 0.115, 24, 1, false, -Math.PI * 0.34, Math.PI * 0.68)),
      armorMat,
      [0, 0.058, 0.022],
      [0.2, 0, 0]
    );
    // Subtle raised dorsal helm keel/crest
    addMesh(this.head, track(new THREE.BoxGeometry(0.018, 0.052, 0.22)), armorTrimMat, [0, 0.218, 0.012], [0.12, 0, 0]);

    // Continuous swept dark warrior hair cowl hugging the nape beneath rear sallet (zero spiky pegs!)
    addMesh(
      this.head,
      track(new THREE.CylinderGeometry(0.088, 0.102, 0.095, 20, 1, true, -Math.PI * 0.42, Math.PI * 0.84)),
      hairMat,
      [0, 0.01, 0.034],
      [0.18, 0, 0]
    );
    const hairGeom = track(new THREE.PlaneGeometry(0.052, 0.115, 2, 4));
    hairGeom.translate(0, -0.055, 0);
    const hairSpecs: Array<{ pos: [number, number, number]; rot: [number, number, number]; s: [number, number, number] }> = [
      { pos: [0, 0.035, 0.105], rot: [0.24, 0, 0], s: [1.3, 1.0, 1] },
      { pos: [-0.048, 0.038, 0.094], rot: [0.22, -0.34, -0.08], s: [1.1, 0.95, 1] },
      { pos: [0.048, 0.038, 0.094], rot: [0.22, 0.34, 0.08], s: [1.1, 0.95, 1] },
    ];
    for (const hs of hairSpecs) {
      const lock = addMesh(this.head, hairGeom, hairMat, hs.pos, hs.rot, hs.s);
      this.hairLocks.push(lock);
    }

    // === CONTINUOUS WIND-ANIMATED DARK WARRIOR HALF-CAPE / MANTLE ===
    // Draped snugly around gorget collar (slim low-profile mantle collar, never bulky in tight close-up)
    addMesh(this.torso, track(new THREE.TorusGeometry(0.158, 0.02, 12, 24)), capeMat, [0, 0.538, 0.014], [Math.PI / 2 + 0.08, 0, 0]);

    const capeGeom = track(new THREE.PlaneGeometry(0.62, 1.08, 12, 16));
    // Anchor top edge at y = 0, drape downward to y = -1.08 with natural curved wrap around back
    capeGeom.translate(0, -0.54, 0);
    const cPos = capeGeom.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i);
      const y = cPos.getY(i);
      const u = -y / 1.08; // 0 at shoulders, 1 at hem
      // Taper slightly narrower at shoulders, wider & subtly scalloped at bottom hem
      const widthMul = 0.78 + u * 0.45;
      const sx = x * widthMul;
      // Gentle cylindrical wrap around upper backplate + natural folds
      const archZ = 0.06 * (1 - (x / 0.31) * (x / 0.31)) * (1 - u * 0.4) + 0.025 * Math.sin(x * 16.0) * u;
      cPos.setXYZ(i, sx, y, archZ);
    }
    capeGeom.computeVertexNormals();
    this.capeRestPositions = new Float32Array(cPos.array as Float32Array);

    this.capeMesh = addMesh(this.torso, capeGeom, capeMat, [-0.04, 0.53, 0.19], [0.06, 0, 0.04]);

    // === SOLID FLUSH OVERLAPPING PAULDRONS (ZERO GAPS, ZERO FLOATING RIBS!) ===
    const buildSolidPauldron = (parent: THREE.Object3D, side: -1 | 1) => {
      // Mounted flush over the upper deltoid/shoulder ball joint
      const pGroup = new THREE.Group();
      pGroup.position.set(side * 0.015, 0.025, 0);
      parent.add(pGroup);

      // Solid rounded armored shoulder dome (smooth high-res cap seated snugly on joint)
      addMesh(
        pGroup,
        track(new THREE.SphereGeometry(0.136, 22, 16)),
        armorMat,
        [side * 0.008, 0.012, 0],
        [0, 0, side * -0.18],
        [1.1, 0.84, 1.02]
      );

      // Flush subtle beveled trim ridge seated directly on the pauldron dome surface (zero gap)
      addMesh(
        pGroup,
        track(new THREE.TorusGeometry(0.134, 0.007, 8, 22, Math.PI * 0.86)),
        armorTrimMat,
        [side * 0.008, 0.012, 0],
        [0, Math.PI * 0.5, side * -0.18],
        [1.02, 0.84, 1.0]
      );

      // 2 overlapping flush curved lower shoulder lames hugging the upper arm tightly
      for (let t = 0; t < 2; t++) {
        const lame = addMesh(
          pGroup,
          track(new THREE.CylinderGeometry(0.112 + t * 0.008, 0.122 + t * 0.01, 0.072, 14)),
          t === 0 ? armorTrimMat : armorMat,
          [side * (0.018 + t * 0.006), -0.065 - t * 0.055, 0],
          [0, 0, side * (-0.12 - t * 0.05)],
          [1.04, 1, 1.0]
        );
        lame.castShadow = true;
      }
    };

    // === HIERARCHICAL RIGHT ARM (Greatsword Arm) ===
    this.rightShoulder.position.set(0.31, 0.44, 0);
    this.torso.add(this.rightShoulder);
    buildSolidPauldron(this.rightShoulder, 1);

    // Rerebrace (upper arm)
    addMesh(this.rightShoulder, track(new THREE.CylinderGeometry(0.08, 0.068, 0.3, 14)), armorMat, [0.015, -0.17, 0]);

    this.rightElbow.position.set(0.015, -0.32, 0);
    this.rightShoulder.add(this.rightElbow);
    addMesh(this.rightElbow, track(new THREE.SphereGeometry(0.072, 12, 10)), armorTrimMat, [0, 0, 0.015]);
    addMesh(this.rightElbow, track(new THREE.CylinderGeometry(0.072, 0.058, 0.28, 14)), armorMat, [0, -0.15, 0]);
    addMesh(this.rightElbow, track(new THREE.BoxGeometry(0.036, 0.22, 0.044)), armorTrimMat, [0.05, -0.15, 0.01]);

    this.rightWrist.position.set(0, -0.29, 0);
    this.rightElbow.add(this.rightWrist);
    addMesh(this.rightWrist, track(new THREE.BoxGeometry(0.082, 0.095, 0.088)), armorMat, [0, -0.04, 0]);

    // Articulated armored gauntlet fingers wrapping around greatsword hilt
    for (let f = 0; f < 4; f++) {
      const fGroup = new THREE.Group();
      fGroup.position.set(-0.025, -0.07, -0.028 + f * 0.019);
      addMesh(fGroup, track(new THREE.BoxGeometry(0.022, 0.065, 0.016)), armorTrimMat, [0, -0.03, 0]);
      this.rightWrist.add(fGroup);
      this.rightFingers.push(fGroup);
    }

    // === BROAD BEVELED GREATSWORD ===
    this.buildGreatsword(bladeCoreMat, bladeEdgeMat, hiltGoldMat, leatherMat, armorTrimMat, track);
    this.greatsword.position.set(0, -0.05, 0);
    this.rightWrist.add(this.greatsword);

    // === LEFT ARM ===
    this.leftShoulder.position.set(-0.31, 0.44, 0);
    this.torso.add(this.leftShoulder);
    buildSolidPauldron(this.leftShoulder, -1);

    addMesh(this.leftShoulder, track(new THREE.CylinderGeometry(0.08, 0.068, 0.3, 14)), armorMat, [-0.015, -0.17, 0]);

    this.leftElbow.position.set(-0.015, -0.32, 0);
    this.leftShoulder.add(this.leftElbow);
    addMesh(this.leftElbow, track(new THREE.SphereGeometry(0.072, 12, 10)), armorTrimMat, [0, 0, 0.015]);
    addMesh(this.leftElbow, track(new THREE.CylinderGeometry(0.072, 0.058, 0.28, 14)), armorMat, [0, -0.15, 0]);

    this.leftWrist.position.set(0, -0.29, 0);
    this.leftElbow.add(this.leftWrist);
    addMesh(this.leftWrist, track(new THREE.BoxGeometry(0.082, 0.1, 0.088)), armorMat, [0, -0.045, 0]);
  }

  private buildGreatsword(
    bladeCoreMat: THREE.Material,
    bladeEdgeMat: THREE.Material,
    hiltGoldMat: THREE.Material,
    leatherMat: THREE.Material,
    armorTrimMat: THREE.Material,
    track: <T extends THREE.BufferGeometry>(g: T) => T
  ): void {
    // Two-handed wrapped leather grip (-0.22..+0.14 along Y)
    const grip = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.024, 0.36, 12)), leatherMat);
    grip.position.set(0, -0.04, 0);
    grip.castShadow = true;
    this.greatsword.add(grip);

    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.025, 0.0045, 6, 12)), hiltGoldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, -0.17 + i * 0.052, 0);
      this.greatsword.add(ring);
    }

    // Faceted pommel
    const pommel = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.045, 0)), hiltGoldMat);
    pommel.position.set(0, -0.25, 0);
    pommel.scale.set(1.0, 1.25, 0.85);
    pommel.castShadow = true;
    this.greatsword.add(pommel);

    // Ornate swept steel crossguard with bronze-gold quillons
    const guardCore = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.052, 0.056)), armorTrimMat);
    guardCore.position.set(0, 0.155, 0);
    guardCore.castShadow = true;
    this.greatsword.add(guardCore);

    const guardEmblem = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.044, 0)), hiltGoldMat);
    guardEmblem.position.set(0, 0.155, 0);
    guardEmblem.scale.set(1.2, 1.1, 0.85);
    this.greatsword.add(guardEmblem);

    for (const side of [-1, 1] as const) {
      const quillon = new THREE.Mesh(track(new THREE.ConeGeometry(0.028, 0.11, 6)), hiltGoldMat);
      quillon.position.set(side * 0.205, 0.18, 0);
      quillon.rotation.z = side * -1.18;
      quillon.castShadow = true;
      this.greatsword.add(quillon);
    }

    // Massive broad beveled greatsword blade (1.56m long!)
    const bladeLength = 1.32;
    const tipLength = 0.25;

    const bladeCore = new THREE.Mesh(track(new THREE.BoxGeometry(0.118, bladeLength, 0.024)), bladeCoreMat);
    bladeCore.position.set(0, 0.18 + bladeLength * 0.5, 0);
    bladeCore.castShadow = true;
    bladeCore.receiveShadow = true;
    this.greatsword.add(bladeCore);

    // Central fuller groove
    const fuller = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, bladeLength * 0.72, 0.028)), armorTrimMat);
    fuller.position.set(0, 0.18 + bladeLength * 0.4, 0);
    this.greatsword.add(fuller);

    // Gleaming beveled cutting edges
    for (const side of [-1, 1] as const) {
      const edge = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, bladeLength, 0.011)), bladeEdgeMat);
      edge.position.set(side * 0.074, 0.18 + bladeLength * 0.5, 0);
      edge.rotation.y = side * 0.22;
      edge.castShadow = true;
      this.greatsword.add(edge);
    }

    // Tapered beveled point
    const tipShape = new THREE.Shape();
    tipShape.moveTo(-0.09, 0);
    tipShape.lineTo(0.09, 0);
    tipShape.lineTo(0, tipLength);
    tipShape.closePath();

    const tipGeom = track(
      new THREE.ExtrudeGeometry(tipShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
        bevelSegments: 2,
      })
    );
    tipGeom.translate(0, 0, -0.006);
    const tipMesh = new THREE.Mesh(tipGeom, bladeEdgeMat);
    tipMesh.position.set(0, 0.18 + bladeLength, 0);
    tipMesh.castShadow = true;
    this.greatsword.add(tipMesh);
  }

  public applyPose(pose: WarriorPose, frame: number, fps: number, windField: WindField): void {
    if (pose.rootPos) {
      this.root.position.copy(pose.rootPos);
    }
    this.root.rotation.y = pose.rootYaw;

    // Grounded combat stance (feet stay firmly planted at y = 0, optional heroic forward lunge stride!)
    const crouch = Math.max(0, pose.stanceCrouch);
    const stride = pose.strideSpread ?? 0;
    this.pelvis.position.y = 0.98 - crouch * 0.14 - Math.abs(stride) * 0.12;
    // Front leg (left) planted forward bent; rear leg (right) driven back bracing weight!
    this.leftHip.rotation.x = crouch * 0.36 + stride * 0.52;
    this.leftKnee.rotation.x = -crouch * 0.64 - stride * 0.56;
    this.rightHip.rotation.x = crouch * 0.24 - stride * 0.44 + 0.04;
    this.rightKnee.rotation.x = -crouch * 0.48 - stride * 0.14 - 0.04;
    this.leftHip.rotation.z = -0.08 - stride * 0.06;
    this.rightHip.rotation.z = 0.08 + stride * 0.06;

    // Torso & head
    this.torso.rotation.y = pose.torsoTwist;
    this.torso.rotation.x = pose.torsoPitch;
    this.head.rotation.y = pose.headYaw;
    this.head.rotation.x = pose.headPitch;
    this.head.rotation.z = pose.headRoll ?? 0;

    // Hierarchical right arm + greatsword
    this.rightShoulder.rotation.set(pose.rightShoulderPitch, pose.rightShoulderYaw, pose.rightShoulderRoll);
    this.rightElbow.rotation.set(pose.rightElbowPitch, 0, 0);
    this.rightWrist.rotation.set(pose.rightWristPitch, 0, pose.rightWristRoll);

    // Gauntlet finger grip curl
    const curl = 0.55 + pose.rightGripTightness * 0.85;
    for (let i = 0; i < this.rightFingers.length; i++) {
      this.rightFingers[i].rotation.z = curl + i * 0.04;
    }

    // Left arm
    this.leftShoulder.rotation.set(pose.leftShoulderPitch, pose.leftShoulderYaw ?? 0, pose.leftShoulderRoll);
    this.leftElbow.rotation.set(pose.leftElbowPitch, 0, 0);
    this.leftWrist.rotation.set(pose.leftWristPitch ?? 0, 0, pose.leftWristRoll ?? 0);

    // Optional sakuga impact flash rim on armor & blade
    const flash = pose.flashAmount ?? 0;
    for (const pm of this.painterlyMaterials) {
      if (pm.uniforms?.uFlashAmount) {
        pm.uniforms.uFlashAmount.value = flash;
      }
      if (pose.flashColor && pm.uniforms?.uFlashColor) {
        (pm.uniforms.uFlashColor.value as THREE.Color).set(pose.flashColor);
      }
    }

    // === DETERMINISTIC SPRING-DAMPED DARK CAPE DEFORMATION ===
    const worldAnchor = new THREE.Vector3();
    this.torso.getWorldPosition(worldAnchor);
    const windVec = windField.sampleForce(worldAnchor);
    const localWind = windVec.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -(pose.rootYaw + pose.torsoTwist));
    const impulse = pose.windImpulse ?? 0;

    const springZ = evaluateDeterministicSpring(
      frame,
      fps,
      () => THREE.MathUtils.clamp(localWind.z * 0.16 + impulse * 0.14 + 0.06, -0.35, 0.55),
      32,
      6.4,
      20
    );
    const springX = evaluateDeterministicSpring(
      frame,
      fps,
      () => THREE.MathUtils.clamp(localWind.x * 0.22, -0.45, 0.45),
      28,
      6.0,
      20
    );

    const posAttr = this.capeMesh.geometry.attributes.position as THREE.BufferAttribute;
    const tSec = frame / fps;
    const rest = this.capeRestPositions;
    for (let i = 0; i < posAttr.count; i++) {
      const rx = rest[i * 3 + 0];
      const ry = rest[i * 3 + 1];
      const rz = rest[i * 3 + 2];
      const u = THREE.MathUtils.clamp(-ry / 1.08, 0, 1);
      const w = u * u;
      const flutter = Math.sin(tSec * 6.8 - u * 4.2 + rx * 5.0) * 0.055 * (0.6 + Math.abs(impulse) * 0.7) * w;
      const ripple = Math.cos(tSec * 4.5 - u * 3.1 - rx * 4.0) * 0.03 * w;

      posAttr.setXYZ(
        i,
        rx + springX.pos * w + ripple,
        ry + Math.abs(springZ.pos) * 0.08 * w,
        rz + Math.max(0, springZ.pos) * 0.45 * w + flutter
      );
    }
    posAttr.needsUpdate = true;
    this.capeMesh.geometry.computeVertexNormals();

    // Subtle hair lock wind flutter
    const windMag = Math.min(2.0, windVec.length() + Math.abs(impulse));
    for (let i = 0; i < this.hairLocks.length; i++) {
      this.hairLocks[i].rotation.z = Math.sin(tSec * 7.8 + i * 1.3) * 0.05 * windMag;
    }

    this.root.updateMatrixWorld(true);
  }

  public getBladePointWorld(localY: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.set(0, localY, 0);
    return this.greatsword.localToWorld(out);
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
