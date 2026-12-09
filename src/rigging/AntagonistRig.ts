import * as THREE from 'three';
import { createPainterlyMaterial } from '../shaders/PainterlyMaterial';
import { createAfterimageMaterial } from '../shaders/AfterimageMaterial';
import { OnionSkinTrail, type OnionSkinSample } from '../vfx/OnionSkinTrail';
import { DAWN_PALETTE, DAWN_RIM_DIR, DAWN_SUN_DIR } from '../scenes/dawn-ambush/palette';
import { evaluateDeterministicSpring } from './SakugaTiming';
import type { WindField } from '../engine/WindField';

export interface AntagonistPose {
  position: THREE.Vector3;
  yaw: number;
  chinTilt: number;
  leanForward: number;
  leanSide: number;
  visible: boolean;
  breathAmount: number;
  clothFlare: number;
  velocity: THREE.Vector3;
  // Phase 2 combat extensions (all optional for 100% dawn-ambush compatibility)
  dissolve?: number; // 0..1 spectral cleave dissolve
  cutBandY?: number;
  flashAmount?: number;
  rightArmRaise?: number; // 0..1 outstretched casting arm
  leftArmRaise?: number; // 0..1 twin casting arm
  armYawBias?: number;
  energyBladeOpacity?: number; // 0..1 conjured cyan spectral blade/lance
  energyBladePitch?: number;
  energyBladeLength?: number;
}

export interface AntagonistRigOptions {
  name?: string;
  keyLightDir?: THREE.Vector3;
  rimLightDir?: THREE.Vector3;
  cloakBase?: THREE.ColorRepresentation;
  cloakLit?: THREE.ColorRepresentation;
  cloakPenumbra?: THREE.ColorRepresentation;
  cloakShadow?: THREE.ColorRepresentation;
  cloakRim?: THREE.ColorRepresentation;
  rimIntensity?: number;
  hoodInterior?: THREE.ColorRepresentation;
  enableCastingArms?: boolean;
  enableOnionSkin?: boolean;
  onionSkinLayers?: number;
  onionSkinRimColor?: THREE.ColorRepresentation;
  disableLegacyAfterimages?: boolean;
}

export interface AfterimagePose {
  visible: boolean;
  position: THREE.Vector3;
  yaw: number;
  leanSide: number;
  smearDir: THREE.Vector3;
  smearStretch: number;
  opacity: number;
}

/**
 * Slim, eerie white-cloaked antagonist with:
 * - Sculpted deep overhanging pointed hood with shadowed interior (#232638) & subtle pale chin
 * - Continuous, seamless pleated white cloak mesh deformed directly by a deterministic damped
 *   spring solver (vel += (target - pos) * stiffness - vel * damping) coupled to velocity & windField
 * - Luminous dawn breath wisp (Shot 1 f42-76)
 * - 3 translucent motion-smear Fresnel afterimage ghost instances (Shot 2 L->R apparition)
 */
export class AntagonistRig {
  public readonly root = new THREE.Group();
  public readonly bodyGroup = new THREE.Group();
  public readonly upperSplitGroup = new THREE.Group();
  public readonly headGroup = new THREE.Group();

  // Articulated casting arms & conjured cyan energy blade
  public readonly rightArmGroup = new THREE.Group();
  public readonly leftArmGroup = new THREE.Group();
  public readonly rightCastHand = new THREE.Object3D();
  public readonly leftCastHand = new THREE.Object3D();
  private energyBladeGroup: THREE.Group | null = null;
  private energyBladeCoreMat: THREE.MeshBasicMaterial | null = null;
  private energyBladeGlowMat: THREE.MeshBasicMaterial | null = null;

  // Seamless spring-deformed white cloak + shoulder mantle
  private cloakMesh!: THREE.Mesh;
  private cloakRestPositions!: Float32Array;
  private mantleMesh!: THREE.Mesh;
  private mantleRestPositions!: Float32Array;

  private readonly breathPuffs: THREE.Mesh[] = [];
  private readonly breathMat: THREE.MeshBasicMaterial;

  // 3 afterimage ghost meshes for Shot 2 super-speed apparition (dawn-ambush)
  public readonly afterimages: Array<{
    group: THREE.Group;
    material: THREE.ShaderMaterial;
  }> = [];

  // Reusable 4-5 layer onion-skin trail system (dawn-duel)
  public readonly onionSkin: OnionSkinTrail | null = null;

  private readonly materials: THREE.Material[] = [];
  private readonly painterlyMaterials: Array<THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> }> = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(opts: AntagonistRigOptions = {}) {
    this.root.name = opts.name ?? 'WhiteCloakedAntagonist';
    this.root.add(this.bodyGroup);
    this.bodyGroup.add(this.upperSplitGroup);

    const keyDir = opts.keyLightDir ?? DAWN_SUN_DIR;
    const rimDir = opts.rimLightDir ?? DAWN_RIM_DIR;
    const cloakRimCol = opts.cloakRim ?? '#FFF6E0';
    const rimMul = opts.rimIntensity ?? 1.0;

    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    const cloakMat = createPainterlyMaterial({
      color: opts.cloakBase ?? DAWN_PALETTE.cloakBase,
      litColor: opts.cloakLit ?? DAWN_PALETTE.cloakLit,
      penumbraColor: opts.cloakPenumbra ?? DAWN_PALETTE.cloakPenumbra,
      shadowColor: opts.cloakShadow ?? DAWN_PALETTE.cloakShadow,
      rimColor: cloakRimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.45 * rimMul,
      rimPower: 2.7,
      painterlyWeight: 0.66,
      roughness: 0.74,
      metalness: 0.03,
      brushScale: 3.2,
      brushStrength: 0.1,
      side: THREE.DoubleSide,
      dissolveColor: '#8CF0FF',
      flashColor: '#FFFFFF',
    });

    const cloakTrimMat = createPainterlyMaterial({
      color: opts.cloakBase ?? '#DCD5CA',
      litColor: opts.cloakLit ?? '#FFF8EA',
      penumbraColor: opts.cloakPenumbra ?? '#B8A8AE',
      shadowColor: opts.cloakShadow ?? '#484E68',
      rimColor: cloakRimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 1.3 * rimMul,
      roughness: 0.68,
      metalness: 0.1,
      side: THREE.DoubleSide,
      dissolveColor: '#8CF0FF',
      flashColor: '#FFFFFF',
    });

    const hoodInteriorMat = createPainterlyMaterial({
      color: opts.hoodInterior ?? DAWN_PALETTE.hoodInterior,
      litColor: '#363A54',
      penumbraColor: '#272A40',
      shadowColor: '#121524',
      rimColor: '#565E82',
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 0.2,
      roughness: 0.96,
      metalness: 0.0,
      dissolveColor: '#8CF0FF',
    });

    const innerTunicMat = createPainterlyMaterial({
      color: '#2A2E42',
      litColor: '#6A6C82',
      penumbraColor: '#3E4259',
      shadowColor: '#181B2B',
      rimColor: cloakRimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 0.4,
      roughness: 0.85,
      metalness: 0.05,
      dissolveColor: '#8CF0FF',
    });

    const paleSkinMat = createPainterlyMaterial({
      color: DAWN_PALETTE.paleSkin,
      litColor: '#FFF0E0',
      penumbraColor: '#C59A94',
      shadowColor: '#565169',
      rimColor: cloakRimCol,
      keyLightDir: keyDir,
      rimLightDir: rimDir,
      rimIntensity: 0.72,
      roughness: 0.62,
      metalness: 0.02,
      dissolveColor: '#8CF0FF',
    });

    this.breathMat = new THREE.MeshBasicMaterial({
      color: '#FFF8EC',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.materials.push(cloakMat, cloakTrimMat, hoodInteriorMat, innerTunicMat, paleSkinMat, this.breathMat);
    this.painterlyMaterials.push(
      cloakMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      cloakTrimMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      hoodInteriorMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      innerTunicMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> },
      paleSkinMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> }
    );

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

    // === SLENDER GROUNDED INNER SILHOUETTE (boots planted at y = 0) ===
    addMesh(this.bodyGroup, track(new THREE.CylinderGeometry(0.05, 0.044, 0.84, 10)), innerTunicMat, [-0.07, 0.42, 0]);
    addMesh(this.bodyGroup, track(new THREE.CylinderGeometry(0.05, 0.044, 0.84, 10)), innerTunicMat, [0.07, 0.42, 0]);
    addMesh(this.bodyGroup, track(new THREE.BoxGeometry(0.076, 0.055, 0.18)), innerTunicMat, [-0.07, 0.028, 0.03]);
    addMesh(this.bodyGroup, track(new THREE.BoxGeometry(0.076, 0.055, 0.18)), innerTunicMat, [0.07, 0.028, 0.03]);
    addMesh(this.bodyGroup, track(new THREE.CylinderGeometry(0.135, 0.12, 0.68, 14)), innerTunicMat, [0, 1.15, 0], [0, 0, 0], [1.04, 1, 0.78]);

    // === CONTINUOUS SEAMLESS PLEATED WHITE CLOAK (y = 0.04..1.52, ZERO stair-step seams!) ===
    const cloakHeight = 1.48;
    const cloakGeom = track(new THREE.CylinderGeometry(0.145, 0.43, cloakHeight, 36, 18, true));
    cloakGeom.translate(0, -cloakHeight * 0.5, 0); // top at y = 0, bottom hem at y = -1.48

    const cPos = cloakGeom.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i);
      const vy = cPos.getY(i);
      const vz = cPos.getZ(i);
      const u = THREE.MathUtils.clamp(-vy / cloakHeight, 0, 1); // 0 at neck, 1 at hem
      const angle = Math.atan2(vz, vx);

      // Graceful hourglass-to-bell silhouette (narrow waist, silky flared drape)
      const silhouetteR = 0.15 + 0.06 * Math.sin(u * Math.PI * 0.6) + 0.25 * Math.pow(u, 1.35);
      // Soft organic cloth pleats growing smoothly toward the hem
      const pleat =
        1.0 +
        (0.055 * Math.sin(angle * 7.0 + 0.4) +
          0.032 * Math.cos(angle * 11.0 - 0.8) +
          0.02 * Math.sin(angle * 4.0)) *
          Math.pow(u, 0.85);

      const rBase = Math.hypot(vx, vz) || 1;
      const nx = (vx / rBase) * silhouetteR * pleat;
      const nz = (vz / rBase) * silhouetteR * pleat * 0.9;
      cPos.setXYZ(i, nx, vy, nz);
    }
    cloakGeom.computeVertexNormals();
    this.cloakRestPositions = new Float32Array(cPos.array as Float32Array);

    this.cloakMesh = addMesh(this.bodyGroup, cloakGeom, cloakMat, [0, 1.52, 0]);

    // === DRAPED UPPER SHOULDER MANTLE / CAPELET (smooth continuous drape over shoulders) ===
    const mantleH = 0.54;
    const mantleGeom = track(new THREE.CylinderGeometry(0.145, 0.31, mantleH, 28, 8, true));
    mantleGeom.translate(0, -mantleH * 0.5, 0);
    const mPos = mantleGeom.attributes.position;
    for (let i = 0; i < mPos.count; i++) {
      const vx = mPos.getX(i);
      const vy = mPos.getY(i);
      const vz = mPos.getZ(i);
      const u = THREE.MathUtils.clamp(-vy / mantleH, 0, 1);
      const ang = Math.atan2(vz, vx);
      // Gentle shoulder curve flaring softly over arms
      const shoulderR = 0.145 + 0.155 * Math.pow(u, 0.72) + 0.03 * Math.sin(u * Math.PI);
      const pleat = 1.0 + 0.045 * Math.sin(ang * 6.0) * u;
      const rBase = Math.hypot(vx, vz) || 1;
      // Scalloped hem: slightly longer in back (-Z) than front (+Z)
      const backDrop = -0.08 * Math.max(0, -vz / rBase) * u;
      mPos.setXYZ(i, (vx / rBase) * shoulderR * pleat * 1.04, vy + backDrop, (vz / rBase) * shoulderR * pleat * 0.9);
    }
    mantleGeom.computeVertexNormals();
    this.mantleRestPositions = new Float32Array(mPos.array as Float32Array);
    this.mantleMesh = addMesh(this.upperSplitGroup, mantleGeom, cloakTrimMat, [0, 1.54, 0]);

    // Throat silver clasp fastening mantle
    addMesh(this.upperSplitGroup, track(new THREE.OctahedronGeometry(0.028, 0)), cloakTrimMat, [0, 1.48, 0.155], [0, 0, 0], [1.0, 1.25, 0.45]);

    // === DEEP POINTED HOOD WITH TRUE OPEN FRONT CAVITY (#232638) & SUBTLE CHIN ===
    this.headGroup.position.set(0, 1.56, 0.0);
    this.upperSplitGroup.add(this.headGroup);

    // Shadowed inner head void (deep slate-indigo #232638) cleanly recessed inside the open hood cowl
    addMesh(
      this.headGroup,
      track(new THREE.SphereGeometry(0.118, 16, 14)),
      hoodInteriorMat,
      [0, 0.105, -0.005],
      [0, 0, 0],
      [0.9, 1.12, 0.96]
    );

    // Subtle eerie tapered lower jaw/chin recessed cleanly into the lower shadow of the hood
    const jawGeom = track(new THREE.ConeGeometry(0.068, 0.115, 14));
    jawGeom.rotateX(Math.PI); // tapered anime chin pointing downward
    const shadowSkinMat = createPainterlyMaterial({
      color: '#9C8A8E',
      litColor: '#D6B8B0',
      penumbraColor: '#695C6E',
      shadowColor: '#232638',
      rimColor: '#FFE5BD',
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.45,
      painterlyWeight: 0.72,
      roughness: 0.78,
      metalness: 0.0,
    });
    this.materials.push(shadowSkinMat);
    this.painterlyMaterials.push(shadowSkinMat as THREE.MeshStandardMaterial & { uniforms?: Record<string, { value: unknown }> });
    addMesh(
      this.headGroup,
      jawGeom,
      shadowSkinMat,
      [0, 0.032, 0.035],
      [-0.14, 0, 0],
      [1.05, 1.0, 0.85]
    );

    // True open-front sculpted white cowl hood (leaves a clean dramatic shadowed oval opening facing +Z!)
    // In Three.js SphereGeometry: x = -r*cos(phi)*sin(theta), z = r*sin(phi)*sin(theta).
    // phi = PI/2 points to +Z (front face)! So starting at phi = 0.72*PI with length = 1.56*PI wraps
    // completely around left, back, and right while leaving a crisp open hood front along +Z!
    const hoodGeom = track(new THREE.SphereGeometry(0.174, 24, 18, Math.PI * 0.72, Math.PI * 1.56, 0.02, Math.PI * 0.84));
    const hPos = hoodGeom.attributes.position;
    for (let v = 0; v < hPos.count; v++) {
      let x = hPos.getX(v);
      let y = hPos.getY(v);
      let z = hPos.getZ(v);

      // Overhanging peaked brow lip projecting slightly forward over the shadowed face cavity
      if (y > 0.05) {
        const crownT = Math.min(1, (y - 0.05) / 0.12);
        z += 0.052 * crownT;
      }

      // Elegant tapered rear hood point draping softly down the back
      if (z < -0.02) {
        const backT = Math.max(0, -z / 0.175);
        z -= 0.095 * backT * (0.45 + 0.55 * Math.max(0, (y + 0.05) / 0.22));
        y += 0.025 * backT;
        x *= 1.0 - 0.2 * backT;
      }

      // Smooth flare draping onto shoulder mantle
      if (y < -0.02) {
        const lowT = Math.min(1, (-y - 0.02) / 0.12);
        x *= 1.0 + lowT * 0.24;
        z *= 1.0 + lowT * 0.16;
      }

      hPos.setXYZ(v, x * 0.94, y * 1.15, z);
    }
    hoodGeom.computeVertexNormals();
    addMesh(this.headGroup, hoodGeom, cloakMat, [0, 0.112, 0.005]);

    // Sculpted top brow canopy flap bridging over the open front top of the hood
    const browGeom = track(new THREE.SphereGeometry(0.172, 18, 10, Math.PI * 0.24, Math.PI * 0.52, 0.02, Math.PI * 0.44));
    const bPos = browGeom.attributes.position;
    for (let v = 0; v < bPos.count; v++) {
      let x = bPos.getX(v);
      let y = bPos.getY(v);
      let z = bPos.getZ(v);
      z += 0.068 * Math.max(0, y / 0.17);
      bPos.setXYZ(v, x * 0.95, y * 1.14, z);
    }
    browGeom.computeVertexNormals();
    addMesh(this.headGroup, browGeom, cloakMat, [0, 0.114, 0.008]);

    // Soft dawn breath wisp puffs (Shot 1 f42-76)
    const breathGeom = track(new THREE.SphereGeometry(0.042, 8, 8));
    for (let b = 0; b < 4; b++) {
      const puff = new THREE.Mesh(breathGeom, this.breathMat);
      puff.position.set(0, 0.02, 0.15);
      puff.visible = false;
      this.headGroup.add(puff);
      this.breathPuffs.push(puff);
    }

    // === OPTIONAL ARTICULATED CASTING ARMS & CONJURED CYAN SPECTRAL BLADE ===
    if (opts.enableCastingArms) {
      const sleeveGeom = track(new THREE.CylinderGeometry(0.058, 0.102, 0.56, 14, 2, true));
      sleeveGeom.translate(0, -0.28, 0);
      const handGeom = track(new THREE.BoxGeometry(0.055, 0.11, 0.042));

      this.rightArmGroup.position.set(-0.20, 1.44, 0.02);
      this.upperSplitGroup.add(this.rightArmGroup);
      addMesh(this.rightArmGroup, sleeveGeom, cloakMat, [0, 0, 0]);
      addMesh(this.rightArmGroup, handGeom, paleSkinMat, [0, -0.58, 0.01]);
      this.rightCastHand.position.set(0, -0.66, 0.04);
      this.rightArmGroup.add(this.rightCastHand);

      this.leftArmGroup.position.set(0.20, 1.44, 0.02);
      this.upperSplitGroup.add(this.leftArmGroup);
      addMesh(this.leftArmGroup, sleeveGeom, cloakMat, [0, 0, 0]);
      addMesh(this.leftArmGroup, handGeom, paleSkinMat, [0, -0.58, 0.01]);
      this.leftCastHand.position.set(0, -0.66, 0.04);
      this.leftArmGroup.add(this.leftCastHand);

      // Conjured spectral cyan energy blade/lance extending from right palm
      this.energyBladeGroup = new THREE.Group();
      this.energyBladeGroup.position.set(0, -0.62, 0.04);
      this.energyBladeGroup.visible = false;

      this.energyBladeCoreMat = new THREE.MeshBasicMaterial({
        color: '#FFFFFF',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.energyBladeGlowMat = new THREE.MeshBasicMaterial({
        color: '#7CE8FF',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      this.materials.push(this.energyBladeCoreMat, this.energyBladeGlowMat);

      const coreBlade = new THREE.Mesh(track(new THREE.ConeGeometry(0.036, 1.55, 8)), this.energyBladeCoreMat);
      coreBlade.position.set(0, -0.78, 0);
      coreBlade.rotation.x = Math.PI;

      const glowBlade = new THREE.Mesh(track(new THREE.ConeGeometry(0.088, 1.72, 10)), this.energyBladeGlowMat);
      glowBlade.position.set(0, -0.84, 0);
      glowBlade.rotation.x = Math.PI;

      const hiltOrb = new THREE.Mesh(track(new THREE.SphereGeometry(0.075, 10, 8)), this.energyBladeGlowMat);
      this.energyBladeGroup.add(coreBlade, glowBlade, hiltOrb);
      this.rightArmGroup.add(this.energyBladeGroup);
    }

    // === 3 TRANSLUCENT AFTERIMAGE GHOSTS (Shot 2 L->R super-speed apparition for dawn-ambush) ===
    if (!opts.disableLegacyAfterimages) {
      const ghostOpacities = [0.55, 0.25, 0.08];
      const ghostCloakGeom = track(new THREE.CylinderGeometry(0.14, 0.44, 1.5, 18, 2, true));
      const ghostHoodGeom = track(new THREE.SphereGeometry(0.17, 14, 12));
      const ghostMantleGeom = track(new THREE.CylinderGeometry(0.15, 0.3, 0.48, 16, 1, true));

      for (let i = 0; i < 3; i++) {
        const gMat = createAfterimageMaterial({
          baseColor: DAWN_PALETTE.afterimageBase,
          rimColor: DAWN_PALETTE.afterimageRim,
          opacity: ghostOpacities[i],
          smearStretch: 0.34 + i * 0.22,
        });
        this.materials.push(gMat);

        const gGroup = new THREE.Group();
        gGroup.visible = false;

        const bodyM = new THREE.Mesh(ghostCloakGeom, gMat);
        bodyM.position.set(0, 0.78, 0);
        const mantleM = new THREE.Mesh(ghostMantleGeom, gMat);
        mantleM.position.set(0, 1.32, 0);
        const hoodM = new THREE.Mesh(ghostHoodGeom, gMat);
        hoodM.position.set(0, 1.67, 0.0);
        hoodM.scale.set(0.92, 1.15, 1.18);

        gGroup.add(bodyM, mantleM, hoodM);
        this.afterimages.push({ group: gGroup, material: gMat });
      }
    }

    if (opts.enableOnionSkin) {
      this.onionSkin = new OnionSkinTrail({
        layerCount: opts.onionSkinLayers ?? 5,
        baseColor: opts.cloakBase ?? '#F2F7FF',
        rimColor: opts.onionSkinRimColor ?? '#7CE8FF',
        streakColor: opts.onionSkinRimColor ?? '#7CE8FF',
      });
    }
  }

  public applyPose(
    pose: AntagonistPose,
    frame: number,
    fps: number,
    windField: WindField,
    velocityAtFrame?: (f: number) => THREE.Vector3
  ): void {
    this.root.visible = pose.visible;
    this.root.position.copy(pose.position);
    this.root.rotation.y = pose.yaw;

    this.bodyGroup.rotation.x = pose.leanForward;
    this.bodyGroup.rotation.z = pose.leanSide;
    this.headGroup.rotation.x = -pose.chinTilt;

    // Optional spectral cleave dissolve & diagonal upper-body separation
    const dissolve = Math.max(0, Math.min(1, pose.dissolve ?? 0));
    const flash = pose.flashAmount ?? 0;
    const cutY = pose.cutBandY ?? 1.08;
    for (const pm of this.painterlyMaterials) {
      if (pm.uniforms?.uDissolve) pm.uniforms.uDissolve.value = dissolve;
      if (pm.uniforms?.uCutBandY) pm.uniforms.uCutBandY.value = cutY;
      if (pm.uniforms?.uFlashAmount) pm.uniforms.uFlashAmount.value = flash;
    }

    if (dissolve > 0.001) {
      // Diagonal cleave drift: upper hood/mantle slides slightly off the cut plane as it shatters!
      const slip = Math.pow(dissolve, 0.85);
      this.upperSplitGroup.position.set(slip * 0.38, slip * 0.16, -slip * 0.18);
      this.upperSplitGroup.rotation.set(slip * 0.12, 0, -slip * 0.24);
    } else {
      this.upperSplitGroup.position.set(0, 0, 0);
      this.upperSplitGroup.rotation.set(0, 0, 0);
    }

    // Optional articulated casting arms & conjured cyan energy blade
    const rRaise = pose.rightArmRaise ?? 0;
    const lRaise = pose.leftArmRaise ?? 0;
    const armYaw = pose.armYawBias ?? 0;
    this.rightArmGroup.rotation.set(-rRaise * 1.48, armYaw, 0.16 + rRaise * 0.12);
    this.leftArmGroup.rotation.set(-lRaise * 1.48, -armYaw, -0.16 - lRaise * 0.12);

    if (this.energyBladeGroup && this.energyBladeCoreMat && this.energyBladeGlowMat) {
      const bladeOp = Math.max(0, Math.min(1, pose.energyBladeOpacity ?? 0));
      this.energyBladeGroup.visible = bladeOp > 0.01 && pose.visible;
      if (this.energyBladeGroup.visible) {
        this.energyBladeCoreMat.opacity = bladeOp;
        this.energyBladeGlowMat.opacity = bladeOp * 0.62;
        const blLen = pose.energyBladeLength ?? 1.0;
        this.energyBladeGroup.scale.set(1, blLen, 1);
        this.energyBladeGroup.rotation.set(pose.energyBladePitch ?? 0.0, 0, 0);
      }
    }

    // Breath wisp rising from beneath hood (Shot 1 f42-76)
    const bAmt = Math.max(0, Math.min(1, pose.breathAmount));
    this.breathMat.opacity = bAmt * 0.45;
    const tSec = frame / fps;
    for (let i = 0; i < this.breathPuffs.length; i++) {
      const puff = this.breathPuffs[i];
      puff.visible = bAmt > 0.01 && pose.visible;
      if (puff.visible) {
        const phase = (bAmt * 1.4 + i * 0.22) % 1.0;
        puff.position.set(
          Math.sin(tSec * 2.5 + i) * 0.032 * phase,
          0.02 + phase * 0.26,
          0.14 + phase * 0.22
        );
        const s = 0.65 + phase * 2.1;
        puff.scale.set(s, s * 0.85, s);
      }
    }

    // === DETERMINISTIC SPRING-DAMPED SEAMLESS WHITE CLOAK DEFORMATION ===
    const sampleRelAirLocal = (f: number): THREE.Vector3 => {
      const vel = velocityAtFrame ? velocityAtFrame(f) : pose.velocity;
      const wind = windField.sampleForce(pose.position);
      const rel = wind.clone().sub(vel);
      return rel.applyAxisAngle(new THREE.Vector3(0, 1, 0), -pose.yaw);
    };

    const spX = evaluateDeterministicSpring(
      frame,
      fps,
      (f) => THREE.MathUtils.clamp(sampleRelAirLocal(f).x * 0.055, -0.42, 0.42),
      26,
      5.2,
      24
    );
    const spZ = evaluateDeterministicSpring(
      frame,
      fps,
      (f) => THREE.MathUtils.clamp(sampleRelAirLocal(f).z * 0.055, -0.42, 0.42),
      26,
      5.2,
      24
    );
    const spFlare = evaluateDeterministicSpring(
      frame,
      fps,
      (f) => {
        if (f >= 180) {
          const sf = f - 180;
          return sf <= 22 ? Math.pow(1 - Math.max(0, Math.min(1, sf / 16)), 1.6) * 0.45 : 0.02;
        }
        return pose.clothFlare * 0.35;
      },
      24,
      4.8,
      24
    );

    // Smoothly deform every vertex of the continuous white cloak mesh
    const cAttr = this.cloakMesh.geometry.attributes.position as THREE.BufferAttribute;
    const cRest = this.cloakRestPositions;
    const cloakH = 1.48;
    const flareAmt = Math.max(0, spFlare.pos);

    for (let i = 0; i < cAttr.count; i++) {
      const rx = cRest[i * 3 + 0];
      const ry = cRest[i * 3 + 1];
      const rz = cRest[i * 3 + 2];
      const u = THREE.MathUtils.clamp(-ry / cloakH, 0, 1);
      const bendW = u * u;

      const waveA = Math.sin(tSec * 4.2 - u * 4.5 + rx * 6.0) * 0.028 * (1 + flareAmt * 2.5) * bendW;
      const waveB = Math.cos(tSec * 3.4 - u * 3.8 + rz * 6.0) * 0.024 * (1 + flareAmt * 2.5) * bendW;

      const radScale = 1.0 + flareAmt * 0.48 * bendW;
      const dx = spX.pos * bendW * 0.85 + waveA;
      const dz = spZ.pos * bendW * 0.85 + waveB;
      const liftY = Math.min(0.14, (Math.hypot(dx, dz) * 0.22 + flareAmt * 0.08) * bendW);

      cAttr.setXYZ(i, rx * radScale + dx, ry + liftY, rz * radScale + dz);
    }
    cAttr.needsUpdate = true;
    this.cloakMesh.geometry.computeVertexNormals();

    // Gently deform upper shoulder mantle in sync
    const mAttr = this.mantleMesh.geometry.attributes.position as THREE.BufferAttribute;
    const mRest = this.mantleRestPositions;
    const mH = 0.54;
    for (let i = 0; i < mAttr.count; i++) {
      const rx = mRest[i * 3 + 0];
      const ry = mRest[i * 3 + 1];
      const rz = mRest[i * 3 + 2];
      const u = THREE.MathUtils.clamp(-ry / mH, 0, 1);
      const w = u * u;
      const wave = Math.sin(tSec * 5.0 - u * 3.2 + rx * 7.0) * 0.018 * (1 + flareAmt * 2.2) * w;
      const rad = 1.0 + flareAmt * 0.34 * w;
      mAttr.setXYZ(i, rx * rad + spX.pos * 0.32 * w + wave, ry + flareAmt * 0.04 * w, rz * rad + spZ.pos * 0.32 * w);
    }
    mAttr.needsUpdate = true;
    this.mantleMesh.geometry.computeVertexNormals();
    this.root.updateMatrixWorld(true);
  }

  public getCastHandWorldPosition(side: 'right' | 'left', out = new THREE.Vector3()): THREE.Vector3 {
    const obj = side === 'right' ? this.rightCastHand : this.leftCastHand;
    return obj.getWorldPosition(out);
  }

  public updateOnionSkin(
    samples: OnionSkinSample[],
    timeSec: number,
    ribbonOpacity = 0.48,
    headPosition?: THREE.Vector3
  ): void {
    this.onionSkin?.update(samples, timeSec, ribbonOpacity, headPosition);
  }

  public hideOnionSkin(): void {
    this.onionSkin?.hide();
  }

  public applyAfterimages(poses: AfterimagePose[]): void {
    for (let i = 0; i < this.afterimages.length; i++) {
      const ghost = this.afterimages[i];
      const p = poses[i];
      if (!p || !p.visible) {
        ghost.group.visible = false;
        continue;
      }
      ghost.group.visible = true;
      ghost.group.position.copy(p.position);
      ghost.group.rotation.set(0, p.yaw, p.leanSide);
      ghost.material.uniforms.uOpacity.value = p.opacity;
      ghost.material.uniforms.uSmearDir.value.copy(p.smearDir).normalize();
      ghost.material.uniforms.uSmearStretch.value = p.smearStretch;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.onionSkin?.dispose();
  }
}
