import * as THREE from 'three';

export interface AfterimageMaterialOptions {
  baseColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  opacity?: number;
  smearStretch?: number;
}

/**
 * Translucent motion-smear Fresnel shader for the antagonist's super-speed
 * white-cloak ghost trails (Shot 2 left-to-right apparition at opacity 0.55 / 0.25 / 0.08).
 */
export function createAfterimageMaterial(opts: AfterimageMaterialOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uBaseColor: { value: new THREE.Color(opts.baseColor ?? '#EDEFF5') },
      uRimColor: { value: new THREE.Color(opts.rimColor ?? '#FFF0D6') },
      uOpacity: { value: opts.opacity ?? 0.45 },
      uSmearDir: { value: new THREE.Vector3(-1, 0, 0) },
      uSmearStretch: { value: opts.smearStretch ?? 0.35 },
    },
    vertexShader: /* glsl */ `
      uniform vec3 uSmearDir;
      uniform float uSmearStretch;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vSmearFactor;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 wn = normalize(mat3(modelMatrix) * normal);

        // Trailing-edge directional smear along inverse travel vector
        float trailDot = max(dot(wn, normalize(uSmearDir)), 0.0);
        vSmearFactor = trailDot;
        wp.xyz += normalize(uSmearDir) * trailDot * uSmearStretch;

        vWorldPos = wp.xyz;
        vWorldNormal = wn;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying float vSmearFactor;

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.2);
        vec3 col = mix(uBaseColor, uRimColor, fresnel * 0.72);
        float alpha = uOpacity * (0.42 + 0.58 * fresnel) * (1.0 - vSmearFactor * 0.28);

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}
