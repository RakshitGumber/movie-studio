import * as THREE from 'three';
import type { WindField } from '../engine/WindField';

export interface FoliageMaterialOptions {
  baseColor: THREE.ColorRepresentation;
  tipColor: THREE.ColorRepresentation;
  rimColor: THREE.ColorRepresentation;
  keyLightDir: THREE.Vector3;
  windField: WindField;
}

/**
 * Unified wind-field instanced grass/weed shader:
 * - Roots strictly anchored (uv.y = 0 -> zero displacement)
 * - Low-frequency primary gust wave sin(worldPos.x * 0.4 + uTime * 1.8) + tip flutter weighted by uv.y * uv.y
 * - Strongly reactive to the traveling Gaussian speed-wake pulse (Shot 2 apparition shear)
 */
export function createFoliageMaterial(opts: FoliageMaterialOptions): THREE.ShaderMaterial {
  const wf = opts.windField.uniforms;

  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: wf.uTime,
        uWindDir: wf.uWindDir,
        uWindStrength: wf.uWindStrength,
        uWakePos: wf.uWakePos,
        uWakeDir: wf.uWakeDir,
        uWakeStrength: wf.uWakeStrength,
        uWakeRadius: wf.uWakeRadius,
        uBaseColor: { value: new THREE.Color(opts.baseColor) },
        uTipColor: { value: new THREE.Color(opts.tipColor) },
        uRimColor: { value: new THREE.Color(opts.rimColor) },
        uKeyLightDir: { value: opts.keyLightDir.clone().normalize() },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>

      uniform float uTime;
      uniform vec3 uWindDir;
      uniform float uWindStrength;
      uniform vec3 uWakePos;
      uniform vec3 uWakeDir;
      uniform float uWakeStrength;
      uniform float uWakeRadius;

      varying float vHeightT;
      varying float vWorldWave;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vHeightT = clamp(uv.y, 0.0, 1.0);
        float bendWeight = vHeightT * vHeightT; // roots anchored at uv.y == 0

        vec4 instPos = vec4(position, 1.0);
        vec3 instNorm = normal;
        #ifdef USE_INSTANCING
          instPos = instanceMatrix * instPos;
          instNorm = mat3(instanceMatrix) * instNorm;
        #endif

        vec4 worldPos = modelMatrix * instPos;

        // Primary gust wave + high-frequency tip flutter
        float primaryGust = sin(worldPos.x * 0.4 + worldPos.z * 0.25 + uTime * 1.8);
        float tipFlutter = sin(worldPos.x * 2.7 + worldPos.z * 2.1 + uTime * 7.4) * 0.25;
        float windBend = (0.55 + 0.45 * primaryGust + tipFlutter) * uWindStrength;
        vWorldWave = primaryGust;

        vec3 windOffset = normalize(uWindDir + vec3(0.0001)) * windBend * 0.28 * bendWeight;

        // Traveling Gaussian speed-wake shear impulse (Shot 2 antagonist apparition)
        vec3 toBlade = worldPos.xyz - uWakePos;
        float distSq = dot(toBlade.xz, toBlade.xz);
        float wakeGauss = exp(-distSq / max(0.2, 2.0 * uWakeRadius * uWakeRadius));
        float wakeForce = wakeGauss * uWakeStrength;

        vec3 wakeOffset = normalize(uWakeDir + vec3(0.0001)) * wakeForce * 0.38 * bendWeight;
        // Compress vertically when violently bent by shear wake so blade length stays realistic
        float flattenY = -min(0.45, (abs(windBend) * 0.14 + wakeForce * 0.26)) * bendWeight;

        worldPos.xyz += windOffset + wakeOffset + vec3(0.0, flattenY, 0.0);

        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * instNorm);

        vec4 mvPosition = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>

      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      uniform vec3 uRimColor;
      uniform vec3 uKeyLightDir;

      varying float vHeightT;
      varying float vWorldWave;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uKeyLightDir);

        // Zelva painterly blade gradient: rich deep moss base -> sunlit chartreuse tip
        vec3 bladeCol = mix(uBaseColor, uTipColor, smoothstep(0.12, 0.92, vHeightT));

        // 3-band translucent grass backlit lighting
        float ndl = dot(N, L) * 0.5 + 0.5;
        float translucentBacklight = pow(max(dot(-V, L), 0.0), 2.5) * vHeightT * 0.55;
        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.8) * vHeightT;

        vec3 lit = bladeCol * (0.52 + 0.62 * smoothstep(0.15, 0.85, ndl))
                 + uRimColor * (translucentBacklight + rim * 0.45);

        // Subtle sunlit breeze highlight variation
        lit *= 0.94 + 0.08 * vWorldWave;

        gl_FragColor = vec4(lit, 1.0);
        #include <fog_fragment>
      }
    `,
  });
}
