import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';

export interface PainterlyMaterialOptions {
  color: THREE.ColorRepresentation;
  litColor: THREE.ColorRepresentation;
  penumbraColor: THREE.ColorRepresentation;
  shadowColor: THREE.ColorRepresentation;
  rimColor: THREE.ColorRepresentation;
  keyLightDir: THREE.Vector3;
  rimLightDir: THREE.Vector3;
  rimIntensity?: number;
  rimPower?: number;
  painterlyWeight?: number; // balance between Zelva 3-band ramp and PBR shadow/spec response
  brushScale?: number;
  brushStrength?: number;
  roughness?: number;
  metalness?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  map?: THREE.Texture | null;
  dissolveColor?: THREE.ColorRepresentation;
  flashColor?: THREE.ColorRepresentation;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec3 vZelvaWorldPos;
  varying vec3 vZelvaWorldNormal;
  varying vec2 vZelvaUv;

  void main() {
    vZelvaUv = uv;
    vec4 localPos = vec4(position, 1.0);
    vec3 localNorm = normal;
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
      localNorm = mat3(instanceMatrix) * localNorm;
    #endif
    vec4 wp = modelMatrix * localPos;
    vZelvaWorldPos = wp.xyz;
    vZelvaWorldNormal = normalize(mat3(modelMatrix) * localNorm);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uKeyLightDir;
  uniform vec3 uRimLightDir;
  uniform vec3 uLitColor;
  uniform vec3 uPenumbraColor;
  uniform vec3 uShadowColor;
  uniform vec3 uRimColor;
  uniform float uRimIntensity;
  uniform float uRimPower;
  uniform float uPainterlyWeight;
  uniform float uBrushScale;
  uniform float uBrushStrength;
  uniform float uDissolve;
  uniform vec3 uDissolveColor;
  uniform float uCutBandY;
  uniform float uFlashAmount;
  uniform vec3 uFlashColor;

  varying vec3 vZelvaWorldPos;
  varying vec3 vZelvaWorldNormal;
  varying vec2 vZelvaUv;

  // Lightweight procedural painterly brushwork hash (no texture memory overhead)
  float zelvaHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float zelvaNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(zelvaHash(i + vec3(0,0,0)), zelvaHash(i + vec3(1,0,0)), f.x),
          mix(zelvaHash(i + vec3(0,1,0)), zelvaHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(zelvaHash(i + vec3(0,0,1)), zelvaHash(i + vec3(1,0,1)), f.x),
          mix(zelvaHash(i + vec3(0,1,1)), zelvaHash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  void main() {
    vec3 N = normalize(vZelvaWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vZelvaWorldPos);
    vec3 L = normalize(uKeyLightDir);
    vec3 R = normalize(uRimLightDir);

    // Subtle painterly brushstroke grain along world-space surface
    float brush = zelvaNoise(vZelvaWorldPos * uBrushScale + vec3(0.0, vZelvaWorldPos.y * 0.7, 0.0));
    float brushBias = (brush - 0.5) * uBrushStrength;

    // Zelva 3-Band Painted Shadow Terminator (smoothstep, never 1-bit toon)
    float NdotL = dot(N, L) + brushBias * 0.35;
    // Deep Shadow (< -0.15) -> Penumbra Transition (-0.15..0.35) -> Lit Core (> 0.35)
    float penumbraBand = smoothstep(-0.22, 0.12, NdotL);
    float litBand = smoothstep(0.24, 0.50, NdotL);

    vec3 baseAlbedo = csm_DiffuseColor.rgb * (1.0 + brushBias * 0.45);
    vec3 shadowCol = mix(uShadowColor, baseAlbedo * uShadowColor * 2.1, 0.48);
    vec3 penumbraCol = baseAlbedo * uPenumbraColor;
    vec3 litCol = baseAlbedo * uLitColor;

    vec3 ramp = mix(shadowCol, penumbraCol, penumbraBand);
    ramp = mix(ramp, litCol, litBand);

    // Anamorphic Fresnel Rim Separation masked by rimLightDir
    float fresnel = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), uRimPower);
    float rimMask = smoothstep(-0.15, 0.65, dot(N, R));
    // Slight grazing upward dawn sky bounce on silhouettes
    float skyRim = smoothstep(0.0, 0.9, N.y * 0.5 + 0.5) * 0.25;
    vec3 rimContribution = uRimColor * fresnel * (rimMask + skyRim) * uRimIntensity;

    // Keep real Three.js PBR shadow reception & metallic specular while injecting Zelva painted ramp
    csm_DiffuseColor.rgb = baseAlbedo * mix(1.0, 0.62, uPainterlyWeight);
    csm_Emissive += ramp * uPainterlyWeight + rimContribution;

    // Optional sakuga hitstop rim-flash pulse (strict Fresnel edge glint, never flat washout!)
    if (uFlashAmount > 0.001) {
      float flashFresnel = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 2.8);
      csm_Emissive += uFlashColor * uFlashAmount * (0.06 + 1.65 * flashFresnel);
    }

    // Optional spectral duplicate dissolve with glowing cyan-white edge burn + diagonal cleave seam
    if (uDissolve > 0.001) {
      float n1 = zelvaNoise(vZelvaWorldPos * 5.2 + vec3(0.0, uDissolve * 1.4, 0.0));
      float n2 = zelvaNoise(vZelvaWorldPos * 12.5);
      float dissolvePattern = n1 * 0.68 + n2 * 0.32;
      // Bias erosion to radiate outward from the diagonal sword cleave line across the torso
      float cutDist = abs((vZelvaWorldPos.y - uCutBandY) - (vZelvaWorldPos.x * 0.35));
      float pattern = clamp(dissolvePattern * 0.56 + clamp(cutDist * 0.52, 0.0, 0.58), 0.0, 1.0);
      float threshold = uDissolve * 1.18;
      if (pattern < threshold) {
        discard;
      }
      float edgeBand = 1.0 - smoothstep(threshold, threshold + 0.14, pattern);
      csm_Emissive += uDissolveColor * edgeBand * 3.2;
    }
  }
`;

export interface SharedLightingDirections {
  keyLightDir: { value: THREE.Vector3 };
  rimLightDir: { value: THREE.Vector3 };
}

/**
 * Factory for Zelva 3-Band Painterly Materials built on three-custom-shader-material.
 * Guarantees zero flat default MeshStandardMaterial surfaces while retaining PCFSoft shadows & FogExp2.
 */
export function createPainterlyMaterial(opts: PainterlyMaterialOptions): THREE.MeshStandardMaterial {
  const mat = new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    color: opts.color,
    roughness: opts.roughness ?? 0.62,
    metalness: opts.metalness ?? 0.08,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1.0,
    map: opts.map ?? null,
    uniforms: {
      uKeyLightDir: { value: opts.keyLightDir.clone().normalize() },
      uRimLightDir: { value: opts.rimLightDir.clone().normalize() },
      uLitColor: { value: new THREE.Color(opts.litColor) },
      uPenumbraColor: { value: new THREE.Color(opts.penumbraColor) },
      uShadowColor: { value: new THREE.Color(opts.shadowColor) },
      uRimColor: { value: new THREE.Color(opts.rimColor) },
      uRimIntensity: { value: opts.rimIntensity ?? 0.85 },
      uRimPower: { value: opts.rimPower ?? 3.5 },
      uPainterlyWeight: { value: opts.painterlyWeight ?? 0.58 },
      uBrushScale: { value: opts.brushScale ?? 3.4 },
      uBrushStrength: { value: opts.brushStrength ?? 0.16 },
      uDissolve: { value: 0.0 },
      uDissolveColor: { value: new THREE.Color(opts.dissolveColor ?? '#8CF0FF') },
      uCutBandY: { value: 1.08 },
      uFlashAmount: { value: 0.0 },
      uFlashColor: { value: new THREE.Color(opts.flashColor ?? '#E8FAFF') },
    },
  });

  return mat as unknown as THREE.MeshStandardMaterial;
}
