import * as THREE from 'three';

export interface WindFieldUniforms {
  uTime: { value: number };
  uWindDir: { value: THREE.Vector3 };
  uWindStrength: { value: number };
  uWakePos: { value: THREE.Vector3 };
  uWakeDir: { value: THREE.Vector3 };
  uWakeStrength: { value: number };
  uWakeRadius: { value: number };
}

/**
 * Global wind uniform bus shared across foliage, cloth, particles, and atmosphere.
 * Supports ambient directional gusts plus a traveling Gaussian speed-wake impulse.
 */
export class WindField {
  public readonly uniforms: WindFieldUniforms;

  constructor(initialDir = new THREE.Vector3(0.25, 0.0, -0.97).normalize(), initialStrength = 0.45) {
    this.uniforms = {
      uTime: { value: 0 },
      uWindDir: { value: initialDir.clone().normalize() },
      uWindStrength: { value: initialStrength },
      uWakePos: { value: new THREE.Vector3(0, -100, 0) },
      uWakeDir: { value: new THREE.Vector3(1, 0, 0) },
      uWakeStrength: { value: 0 },
      uWakeRadius: { value: 3.2 },
    };
  }

  public setTime(timeSec: number): void {
    this.uniforms.uTime.value = timeSec;
  }

  public setWind(dir: THREE.Vector3, strength: number): void {
    this.uniforms.uWindDir.value.copy(dir).normalize();
    this.uniforms.uWindStrength.value = strength;
  }

  public setWake(pos: THREE.Vector3, dir: THREE.Vector3, strength: number, radius = 3.2): void {
    this.uniforms.uWakePos.value.copy(pos);
    this.uniforms.uWakeDir.value.copy(dir).normalize();
    this.uniforms.uWakeStrength.value = strength;
    this.uniforms.uWakeRadius.value = radius;
  }

  public clearWake(): void {
    this.uniforms.uWakeStrength.value = 0;
  }

  /**
   * Evaluates combined wind + Gaussian speed-wake velocity vector at a given world position.
   * Useful for CPU spring-damped cloth and deterministic particle advection.
   */
  public sampleForce(worldPos: THREE.Vector3, target = new THREE.Vector3()): THREE.Vector3 {
    const t = this.uniforms.uTime.value;
    const baseDir = this.uniforms.uWindDir.value;
    const strength = this.uniforms.uWindStrength.value;

    const gust =
      0.72 +
      0.28 * Math.sin(worldPos.x * 0.4 + worldPos.z * 0.22 + t * 1.8) +
      0.14 * Math.sin(worldPos.z * 0.85 - t * 3.1);

    target.copy(baseDir).multiplyScalar(strength * gust);

    const wakeStrength = this.uniforms.uWakeStrength.value;
    if (wakeStrength > 0.001) {
      const dx = worldPos.x - this.uniforms.uWakePos.value.x;
      const dy = worldPos.y - this.uniforms.uWakePos.value.y;
      const dz = worldPos.z - this.uniforms.uWakePos.value.z;
      const distSq = dx * dx + dy * dy * 0.35 + dz * dz;
      const r = this.uniforms.uWakeRadius.value;
      const gaussian = Math.exp(-distSq / (2 * r * r));
      if (gaussian > 0.002) {
        target.addScaledVector(this.uniforms.uWakeDir.value, wakeStrength * gaussian);
        target.y += wakeStrength * gaussian * 0.35;
      }
    }

    return target;
  }
}
