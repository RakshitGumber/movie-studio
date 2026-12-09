import * as THREE from 'three';

export interface SkyDomeOptions {
  zenithColor: THREE.ColorRepresentation;
  midSkyColor: THREE.ColorRepresentation;
  horizonColor: THREE.ColorRepresentation;
  sunColor: THREE.ColorRepresentation;
  sunDirection: THREE.Vector3;
  radius?: number;
}

/**
 * Custom back-face sphere sky dome with multi-stop dawn vertical gradient
 * (#1B2A4A -> #C97B63 -> #FFE3B3) and soft Mie-scattering sun halo.
 */
export class SkyDome {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  constructor(opts: SkyDomeOptions) {
    const geom = new THREE.SphereGeometry(opts.radius ?? 180, 32, 24);
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color(opts.zenithColor) },
        uMidSky: { value: new THREE.Color(opts.midSkyColor) },
        uHorizon: { value: new THREE.Color(opts.horizonColor) },
        uSunColor: { value: new THREE.Color(opts.sunColor) },
        uSunDir: { value: opts.sunDirection.clone().normalize() },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uTime;

        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, -0.15, 1.0);

          // Multi-stop dawn vertical gradient
          float lowerMix = smoothstep(-0.04, 0.24, h);
          float upperMix = smoothstep(0.16, 0.72, h);

          vec3 col = mix(uHorizon, uMidSky, lowerMix);
          col = mix(col, uZenith, upperMix);

          // Subtle painterly wispy high-altitude dawn cirrus bands
          vec2 cloudUv = dir.xz / (max(dir.y, 0.08) + 0.18) * 1.45 + vec2(uTime * 0.008, -uTime * 0.004);
          float wisp = noise2(cloudUv) * 0.6 + noise2(cloudUv * 2.3 + 4.1) * 0.4;
          float cloudMask = smoothstep(0.52, 0.84, wisp) * smoothstep(0.04, 0.25, h) * (1.0 - smoothstep(0.45, 0.85, h));
          col = mix(col, mix(uMidSky, uHorizon, 0.65) * 1.12, cloudMask * 0.35);

          // Soft Mie-scattering dawn sun halo (positioned along uSunDir)
          float cosTheta = max(dot(dir, normalize(uSunDir)), 0.0);
          float mieWide = pow(cosTheta, 5.0) * 0.38;
          float mieTight = pow(cosTheta, 36.0) * 0.65;
          float sunDisc = smoothstep(0.9965, 0.9992, cosTheta) * 1.15;

          // Warm horizon atmospheric glow band
          float horizonBand = exp(-abs(h - 0.03) * 9.5) * 0.28;

          col += uSunColor * (mieWide + mieTight + sunDisc) + uHorizon * horizonBand;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geom, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  public update(timeSec: number, cameraPos: THREE.Vector3): void {
    this.material.uniforms.uTime.value = timeSec;
    this.mesh.position.copy(cameraPos);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
