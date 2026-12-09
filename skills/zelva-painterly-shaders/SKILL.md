---
name: zelva-painterly-shaders
description: Custom GLSL shaders for luminous anime-cinema lighting, painted shadow terminators, crisp rim highlights, and atmospheric sky domes in Three.js. Trigger whenever creating materials, lighting, or skies in Phase 2.
---

# Zelva Painterly & Cinema Shader Rules

1. **Ban Default Flat PBR:** Never leave hero characters, architecture, or terrain on raw `MeshStandardMaterial` without light-response modification (`three-custom-shader-material` or `onBeforeCompile`).
2. **Painted Shadow Terminator (3-Band Ramp):**
   - Compute `NdotL = dot(normal, keyLightDir)`.
   - Split lighting into three artistically controlled bands using `smoothstep` (never hard 1-bit toon steps):
     - **Lit Core (`NdotL > 0.35`):** Warm key tint from Phase 1 `#HEX`.
     - **Penumbra Transition (`-0.15` to `0.35`):** Saturated chromatic shift (warm-to-cool hue bend, simulating subsurface/painterly bounce).
     - **Deep Shadow (`NdotL < -0.15`):** Rich ambient fill `#HEX`—never muddy pure `#000000`.
3. **Anamorphic Rim Separation:**
   - Add a view-dependent Fresnel rim term (`pow(1.0 - max(dot(N, V), 0.0), 3.5)`) masked by `max(dot(N, rimLightDir), 0.0)` so hero silhouettes pop cleanly against dense fog.
4. **Custom Sky & Horizon Gradient Shader:**
   - Render skies on a back-face sphere using a multi-stop vertical gradient (`zenithHex` → `midSkyHex` → `horizonGlowHex`) with a soft Mie-scattering sun/moon halo.
5. **Post-Processing Stack (`postprocessing`):**
   - Always chain: `RenderPass` → `EffectPass(DepthOfFieldEffect, BloomEffect(luminanceThreshold: 0.85, mipmapBlur: true), ToneMappingEffect(ACES_FILMIC), VignetteEffect, NoiseEffect(premultiply: true, opacity: 0.035))`.
