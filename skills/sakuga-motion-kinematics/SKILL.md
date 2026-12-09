---
name: sakuga-motion-kinematics
description: Expressive anime timing curves, hierarchical joint follow-through for hand waves and posture shifts, and spring-based secondary cloth/hair motion. Trigger when animating characters, limbs, cloth, or props.
---

# Sakuga Motion & Secondary Physics Rules

1. **Anime Timing (Held Poses + Snappy Transitions):**
   - Avoid uniform robotic speed. Use **anticipation** (a subtle `3–4 frame` counter-move before action), **snappy acceleration**, and **overshoot + settle** on arrival.
2. **Hierarchical Joint Wave (Shoulder → Elbow → Wrist → Fingers):**
   - Never rotate an entire arm as a rigid stick.
   - Phase-offset child joints by `3 to 5 frames` (`0.12s–0.20s` at `24fps`):
     - `shoulder.rotation.z` leads the arc.
     - `elbow.rotation.z` lags by `4 frames` and amplifies the swing.
     - `wrist.rotation.z` lags by `7 frames` with a soft flick at the apex.
3. **Secondary Drag (Hair, Coat Hems, Straps):**
   - Drive cloth/hair bones or vertex weights using a damped spring velocity solver (`vel += (target - pos) * stiffness - vel * damping`) coupled to both character velocity and `uWindDir`.
