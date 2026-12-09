import * as THREE from 'three';

export interface VolumetricShaftSpec {
  position: THREE.Vector3;
  width: number;
  length: number;
  opacity?: number;
  yawOffset?: number;
}

/**
 * Translucent, edge-feathered additive volumetric sunbeam planes angled along the dawn sun vector.
 */
export class VolumetricShafts {
  public readonly group = new THREE.Group();
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(
    specs: VolumetricShaftSpec[],
    sunDirection: THREE.Vector3,
    shaftColor: THREE.ColorRepresentation = '#FFE4BA'
  ) {
    const sunDirNorm = sunDirection.clone().normalize();
    const baseAxis = new THREE.Vector3(0, 1, 0);
    const alignQuat = new THREE.Quaternion().setFromUnitVectors(baseAxis, sunDirNorm);

    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const geom = new THREE.PlaneGeometry(s.width, s.length, 1, 1);
      this.geometries.push(geom);

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: {
          uColor: { value: new THREE.Color(shaftColor) },
          uOpacity: { value: s.opacity ?? 0.11 },
          uTime: { value: 0 },
          uSeed: { value: i * 1.73 + 0.5 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;

          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vViewDir = normalize(cameraPosition - wp.xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uTime;
          uniform float uSeed;

          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;

          void main() {
            // Soft horizontal beam feather + vertical atmospheric fade
            float edgeX = sin(vUv.x * 3.14159265);
            edgeX = pow(max(edgeX, 0.0), 2.1);

            float fadeBottom = smoothstep(0.0, 0.32, vUv.y);
            float fadeTop = 1.0 - smoothstep(0.68, 1.0, vUv.y);
            float edgeY = fadeBottom * fadeTop;

            // Subtle shimmering air-current modulation
            float shimmer = 0.85 + 0.15 * sin(vUv.x * 11.0 + uTime * 0.9 + uSeed);

            // Fade smoothly when viewed nearly edge-on to avoid sharp plane lines
            float viewFade = smoothstep(0.05, 0.42, abs(dot(normalize(vWorldNormal), normalize(vViewDir))));

            float alpha = edgeX * edgeY * shimmer * viewFade * uOpacity;
            gl_FragColor = vec4(uColor * alpha, alpha);
          }
        `,
      });

      this.materials.push(mat);

      // Cross-pair of subtle angled planes so shafts remain visible from both Shot 1 & Shot 2 angles
      const meshA = new THREE.Mesh(geom, mat);
      meshA.position.copy(s.position);
      meshA.quaternion.copy(alignQuat);
      meshA.rotateY(s.yawOffset ?? 0.2);
      meshA.renderOrder = 4;

      const meshB = new THREE.Mesh(geom, mat);
      meshB.position.copy(s.position);
      meshB.quaternion.copy(alignQuat);
      meshB.rotateY((s.yawOffset ?? 0.2) + Math.PI * 0.42);
      meshB.renderOrder = 4;

      this.group.add(meshA, meshB);
    }
  }

  public update(timeSec: number): void {
    for (const mat of this.materials) {
      mat.uniforms.uTime.value = timeSec;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
