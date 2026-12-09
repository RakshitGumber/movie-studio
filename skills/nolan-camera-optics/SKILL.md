---
name: nolan-camera-optics
description: Cinema camera choreography, anamorphic framing, rack-focus depth of field, and physical rig inertia. Trigger whenever setting up cameras, focal lengths, or camera movement.
---

# Nolan Camera & Optical Rules

1. **Aspect Ratio & Letterbox Enforcement:**
   - Lock viewport rendering to `2.39:1` (Anamorphic Scope) or `1.43:1` (IMAX) using exact camera aspect calculation and clean black matte bars.
2. **Intentional Focal Lengths:**
   - **Environmental Scale / Tension:** `24mm–35mm` wide lens, low-angle tilt (`+8°` to `+15°`), foreground element framing the edge of the shot.
   - **Emotional / Intimate Beats:** `75mm–100mm` telephoto lens (`fov: 20°–28°`) to compress background fog and enlarge distant silhouettes.
3. **Weighted Rig Inertia (No Linear Tweens):**
   - Never use `linear` easing on camera position or lookAt targets.
   - Use `CatmullRomCurve3` splines driven by cubic-bezier easing (`power2.inOut` or `expo.out`), plus subtle multi-frequency Perlin/sine handheld breathing (`±0.004 rad` pitch/roll) so the frame feels physically operated.
4. **Narrative Rack Focus:**
   - Animate `DepthOfFieldEffect.target` smoothly between foreground foliage/particles and the hero subject to guide the viewer's eye on beat changes.
