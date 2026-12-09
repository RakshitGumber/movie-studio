import * as THREE from 'three';

export interface SmearAfterimageOptions {
  baseColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  opacity?: number;
  smearStretch?: number;
  rimPower?: number;
}

/**
 * Anisotropic directional motion-smear shader for translucent onion-skin afterimage shells.
 * Strictly D3D11 NaN-safe (all pow bases clamped >= 1e-4, zero division by zero).
 */
export function createSmearAfterimageMaterial(opts: SmearAfterimageOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uBaseColor: { value: new THREE.Color(opts.baseColor ?? '#EFF6FF') },
      uRimColor: { value: new THREE.Color(opts.rimColor ?? '#7CE8FF') },
      uOpacity: { value: opts.opacity ?? 0.45 },
      uSmearDir: { value: new THREE.Vector3(0, 0, -1) },
      uSmearStretch: { value: opts.smearStretch ?? 0.5 },
      uRimPower: { value: opts.rimPower ?? 2.0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform vec3 uSmearDir;
      uniform float uSmearStretch;
      uniform float uTime;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vTrailFactor;
      varying float vLocalY;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 wn = normalize(mat3(modelMatrix) * normal + vec3(0.00001));
        float sLen = max(length(uSmearDir), 0.0001);
        vec3 sDir = uSmearDir / sLen;

        float trailDot = max(dot(wn, sDir), 0.0);
        float heightBias = smoothstep(0.0, 1.65, position.y + 0.65);
        float wave = 0.86 + 0.14 * sin(position.y * 14.0 + uTime * 18.0);
        float stretch = pow(max(trailDot, 0.0001), 0.75) * step(0.001, trailDot) * uSmearStretch * (0.65 + 0.45 * heightBias) * wave;

        wp.xyz += sDir * stretch;

        vTrailFactor = trailDot;
        vLocalY = position.y;
        vWorldPos = wp.xyz;
        vWorldNormal = wn;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      uniform float uRimPower;
      uniform float uTime;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vTrailFactor;
      varying float vLocalY;

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(max(1.0 - ndotv, 0.0001), uRimPower);
        float streak = 0.84 + 0.16 * sin(vLocalY * 32.0 + uTime * 22.0);

        vec3 coreCol = mix(uBaseColor, uRimColor * 1.4, clamp(fresnel * 0.85 + vTrailFactor * 0.35, 0.0, 1.0));
        vec3 col = min(coreCol * (1.05 + fresnel * 0.65) * streak, vec3(3.5));

        float alpha = uOpacity * (0.40 + 0.60 * fresnel) * (1.0 - vTrailFactor * 0.22);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

export interface SlashArcMaterialOptions {
  innerColor?: THREE.ColorRepresentation;
  midColor?: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
  opacity?: number;
  emissiveBoost?: number;
}

/**
 * Curved sword-slash smear shader (strictly D3D11 NaN-safe!):
 * Warm gunmetal-to-molten-amber-gold edge streak (#FFAA44 / #FFE4A0) with alpha-tapered tail.
 */
export function createSlashArcMaterial(opts: SlashArcMaterialOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uInnerColor: { value: new THREE.Color(opts.innerColor ?? '#483428') },
      uMidColor: { value: new THREE.Color(opts.midColor ?? '#FF9A3C') },
      uEdgeColor: { value: new THREE.Color(opts.edgeColor ?? '#FFF0BE') },
      uOpacity: { value: opts.opacity ?? 0.95 },
      uProgress: { value: 1.0 },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 2.2 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldY = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uInnerColor;
      uniform vec3 uMidColor;
      uniform vec3 uEdgeColor;
      uniform float uOpacity;
      uniform float uProgress;
      uniform float uEmissiveBoost;
      uniform float uTime;

      varying vec2 vUv;
      varying float vWorldY;

      void main() {
        float groundFade = smoothstep(0.02, 0.28, vWorldY);
        float prog = max(0.05, uProgress);
        float uScaled = clamp(vUv.x / prog, 0.0, 1.0);
        float headMask = 1.0 - smoothstep(prog - 0.03, prog + 0.02, vUv.x);
        float tailFade = smoothstep(0.0, 0.78, uScaled);
        float tipTaper = 1.0 - smoothstep(0.86, 1.0, uScaled);

        float streaks =
          0.66 +
          0.22 * sin(vUv.y * 28.0 - vUv.x * 16.0 + uTime * 14.0) +
          0.12 * cos(vUv.y * 52.0 + vUv.x * 9.0);

        float outerEdge = smoothstep(0.64, 0.93, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
        float innerSoft = smoothstep(0.04, 0.38, vUv.y) * (1.0 - smoothstep(0.94, 1.0, vUv.y));

        vec3 col = mix(uInnerColor, uMidColor, smoothstep(0.18, 0.74, vUv.y));
        col = mix(col, uEdgeColor, outerEdge);
        col = min(col * streaks * uEmissiveBoost, vec3(4.5));

        float tailPow = tailFade * sqrt(max(tailFade, 0.0001));
        float alpha = headMask * tailPow * (0.45 + 0.55 * tipTaper) * (innerSoft * 0.48 + outerEdge * 0.95) * uOpacity * groundFade;
        alpha = clamp(alpha, 0.0, 1.0);
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
}
