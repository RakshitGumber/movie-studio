---
name: living-atmosphere-foliage
description: GPU-instanced wind-swept foliage, drifting particles, volumetric light shafts, and strict VRAM/draw-call budgets. Trigger when building environments, weather, fog, or vegetation.
---

# Living Atmosphere & Instanced Foliage Rules

Target machine: a lightweight laptop with ~128 MB GPU memory. Heavy scenes must render without crashing WebGL.

1. **Single-Draw-Call Instancing (VRAM Safe):**
   - Always use `THREE.InstancedMesh` or `THREE.Points` for grass, reeds, petals, rain, and dust—never individual `THREE.Mesh` objects.
   - Cap total scene triangles under `250k` and keep shadow map resolution at `1024x1024` (with tight frustum bounds around the hero) to stay fast on lightweight/integrated GPUs.
2. **Unified Wind Field Vertex Shader:**
   - Pass global `uTime`, `uWindDir`, and `uWindStrength` into foliage shaders.
   - Combine a low-frequency primary gust wave (`sin(worldPos.x * 0.4 + uTime * 1.8)`) with high-frequency tip flutter weighted by `uv.y * uv.y` so roots stay anchored while tips whip naturally.
3. **Layered Depth Fog & Light Shafts:**
   - Pair `THREE.FogExp2` with translucent, depth-faded additive light-shaft planes angled along the key light vector.
   - Spawn `400–1,200` soft depth-blurred dust motes / embers / rain streaks drifting across the camera's focal plane for immediate parallax depth.
