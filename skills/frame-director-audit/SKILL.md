---
name: frame-director-audit
description: Headless Playwright visual inspection of rendered key frames to audit composition, hex palette accuracy, rim separation, and clipping before final export. Trigger at the end of Phase 2 before final sign-off.
---

# Frame-by-Frame Director Audit Protocol

1. **Scrub & Capture Contact Sheet:**
   - Launch the `project` dev server and open it in headless Chromium via Playwright at exact target cinema resolution (e.g., `1920x803` for `2.39:1`).
   - Step the deterministic clock (`window.__PESTO_SET_FRAME__(f)`) and capture PNG screenshots at `0%`, `20%`, `40%`, `60%`, `80%`, and `100%` of the timeline into `project/.audit/`.
2. **Visual Direction Checklist (Inspect Every Captured PNG):**
   - **Rule of Thirds / Golden Ratio:** Is the hero subject anchored on a power point with intentional negative space?
   - **Figure-Ground Separation:** Does the rim light cleanly separate the silhouette from the background fog?
   - **Color Script Fidelity:** Do sky, shadow, and highlight tones match the approved Phase 1 `#HEX` codes without washed-out ACES clipping?
   - **Artifact Check:** Zero z-fighting, zero detached limbs, zero floating grass roots.
3. **Self-Correction Loop:**
   - If any frame fails visual inspection, adjust camera framing, light intensity, or shader thresholds in code and re-capture until all 6 audit frames pass cinema standards. Delete temporary `.audit/` PNGs only after final `.mp4` export succeeds.
