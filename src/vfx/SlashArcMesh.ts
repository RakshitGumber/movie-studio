import * as THREE from 'three';
import { createSlashArcMaterial, type SlashArcMaterialOptions } from '../shaders/SmearShader';

export interface SlashArcConfig {
  innerRadius?: number;
  outerRadius?: number;
  arcSpanRad?: number;
  segments?: number;
  material?: SlashArcMaterialOptions;
}

export interface SlashArcPose {
  visible: boolean;
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale?: number;
  progress: number; // 0..1 leading edge reveal
  opacity: number;
  timeSec: number;
}

/**
 * Reusable curved ribbon sword-slash smear arc mesh for the mortal warrior's
 * heavy greatsword deflections & cleaves (warm gunmetal-to-amber-gold edge streak).
 */
export class SlashArcMesh {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;

  constructor(cfg: SlashArcConfig = {}) {
    const innerR = cfg.innerRadius ?? 0.72;
    const outerR = cfg.outerRadius ?? 2.38;
    const arcSpan = cfg.arcSpanRad ?? Math.PI * 0.92;
    const segments = cfg.segments ?? 36;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segments; i++) {
      const u = i / segments; // 0 = tail, 1 = leading sword tip
      const angle = -arcSpan * 0.5 + u * arcSpan;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      // Slight width flare toward the leading cutting edge for sakuga smear drama
      const dynamicInner = innerR + (1 - u) * 0.34;
      const dynamicOuter = outerR * (0.72 + 0.28 * Math.pow(u, 0.45));
      // Subtle vertical scoop along the blade path
      const yLift = Math.sin(u * Math.PI) * 0.14;

      positions.push(cosA * dynamicInner, yLift * 0.5, sinA * dynamicInner);
      positions.push(cosA * dynamicOuter, yLift, sinA * dynamicOuter);

      uvs.push(u, 0);
      uvs.push(u, 1);

      if (i < segments) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    this.geometry.computeVertexNormals();

    this.material = createSlashArcMaterial(cfg.material);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  public update(pose: SlashArcPose): void {
    this.mesh.visible = pose.visible && pose.opacity > 0.005;
    if (!this.mesh.visible) return;

    this.mesh.position.copy(pose.position);
    this.mesh.rotation.copy(pose.rotation);
    const s = pose.scale ?? 1.0;
    this.mesh.scale.set(s, s, s);

    this.material.uniforms.uProgress.value = Math.max(0.02, Math.min(1.0, pose.progress));
    this.material.uniforms.uOpacity.value = pose.opacity;
    this.material.uniforms.uTime.value = pose.timeSec;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
