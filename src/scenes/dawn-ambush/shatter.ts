import * as THREE from 'three';
import { createPainterlyMaterial } from '../../shaders/PainterlyMaterial';
import { DAWN_PALETTE, DAWN_RIM_DIR, DAWN_SUN_DIR } from './palette';
import { clamp01 } from '../../rigging/SakugaTiming';

/** Fixed-seed PRNG so every shard's spawn point, velocity and spin are identical on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Shard {
  origin: THREE.Vector3; // spawn offset in the copy's body volume (relative to its feet)
  velocity: THREE.Vector3;
  spinAxis: THREE.Vector3;
  spinRate: number;
  scale: THREE.Vector3;
  delay: number; // frames after impact before this shard breaks free (cut line propagates)
  life: number; // frames until fully shrunk
}

export interface ShatterParams {
  /** Frame on which the blade passes through the copy. */
  impactFrame: number;
  /** World position of the copy's feet at impact. */
  origin: THREE.Vector3;
  /** Copy yaw at impact (shard volume follows the body). */
  yaw: number;
  /** Normalised swing direction of the blade at contact (fragments fly along it). */
  swingDir: THREE.Vector3;
  /** Frames until every fragment has faded out (~24 = 1 s). */
  fadeFrames: number;
}

const SHARD_COUNT = 96;
const GRAVITY = -5.5; // m/s^2, slightly floaty anime fall

/**
 * Deterministic shatter of a clone: white cloak fragments seeded once (fixed seed) and then
 * positioned purely from (frame - impactFrame). Ballistic flight along the swing direction,
 * per-shard spin, shrink + global opacity fade within `fadeFrames`.
 */
export class CloneShatter {
  public readonly mesh: THREE.InstancedMesh;
  private readonly shards: Shard[] = [];
  private readonly material: THREE.Material & { opacity: number };
  private readonly geometry: THREE.BufferGeometry;
  private readonly params: ShatterParams;

  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpS = new THREE.Vector3();

  constructor(params: ShatterParams, seed = 0x5eed_c10e) {
    this.params = params;
    this.geometry = new THREE.TetrahedronGeometry(0.075, 0);
    this.material = createPainterlyMaterial({
      color: DAWN_PALETTE.cloakBase,
      litColor: DAWN_PALETTE.cloakLit,
      penumbraColor: DAWN_PALETTE.cloakPenumbra,
      shadowColor: DAWN_PALETTE.cloakShadow,
      rimColor: '#FFF6E0',
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 1.45,
      rimPower: 2.9,
      painterlyWeight: 0.62,
      roughness: 0.78,
      metalness: 0.03,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
    }) as unknown as THREE.Material & { opacity: number };

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, SHARD_COUNT);
    this.mesh.name = 'CloneShatter';
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;

    const rand = mulberry32(seed);
    const cosY = Math.cos(params.yaw);
    const sinY = Math.sin(params.yaw);
    const dir = params.swingDir.clone().normalize();

    for (let i = 0; i < SHARD_COUNT; i++) {
      // Spawn inside the copy's silhouette: bell cloak (wide at hem) up to the hood
      const h = 0.05 + rand() * 1.72;
      const bellR = h < 1.5 ? 0.15 + 0.26 * Math.pow(1 - h / 1.5, 1.3) : 0.13;
      const ang = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * bellR;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      const origin = new THREE.Vector3(lx * cosY + lz * sinY, h, -lx * sinY + lz * cosY);

      // Fly along the swing, faster near the cut line (~1.0 m), plus radial burst and lift
      const cutProximity = Math.exp(-Math.pow((h - 1.0) / 0.45, 2));
      const speed = 2.4 + rand() * 3.2 + cutProximity * 2.8;
      const radial = new THREE.Vector3(origin.x, 0, origin.z).normalize().multiplyScalar(0.6 + rand() * 1.2);
      const velocity = dir
        .clone()
        .multiplyScalar(speed)
        .add(radial)
        .add(new THREE.Vector3((rand() - 0.5) * 1.1, 0.8 + rand() * 1.8, (rand() - 0.5) * 1.1));

      const spinAxis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const s = 0.55 + rand() * 1.0;
      this.shards.push({
        origin,
        velocity,
        spinAxis,
        spinRate: 6 + rand() * 16,
        scale: new THREE.Vector3(s * (0.7 + rand() * 0.6), s * (0.5 + rand() * 0.9), s * (0.3 + rand() * 0.4)),
        delay: Math.abs(h - 1.0) * 2.2 + rand() * 1.2,
        life: params.fadeFrames * (0.65 + rand() * 0.35),
      });
    }
  }

  /** Pure function of the frame index. Returns true while fragments are on screen. */
  public update(frame: number, fps: number): boolean {
    const p = this.params;
    const local = frame - p.impactFrame;
    if (local < 0 || local > p.fadeFrames) {
      this.mesh.visible = false;
      return false;
    }
    this.mesh.visible = true;
    this.material.opacity = 1 - clamp01((local - p.fadeFrames * 0.45) / (p.fadeFrames * 0.55));

    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      const tf = Math.max(0, local - sh.delay);
      const t = tf / fps;
      this.tmpP.copy(p.origin).add(sh.origin).addScaledVector(sh.velocity, t);
      this.tmpP.y += 0.5 * GRAVITY * t * t;
      this.tmpP.y = Math.max(0.03, this.tmpP.y);
      this.tmpQ.setFromAxisAngle(sh.spinAxis, sh.spinRate * t);
      const shrink = 1 - clamp01(local / sh.life);
      this.tmpS.copy(sh.scale).multiplyScalar(Math.max(0.0001, shrink));
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.mesh.setMatrixAt(i, this.tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
