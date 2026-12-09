---
name: cinema-export-audio-mux
description: Deterministic 24fps PNG sequence export via Playwright, procedural Tone.js OfflineAudioContext soundscape synthesis, and FFmpeg final MP4 muxing. Trigger when exporting the finished scene.
---

# Deterministic 24fps Render & Audio Mux Pipeline

1. **Deterministic Frame Hook:**
   - Expose `window.__PESTO_SET_FRAME__ = (frameIndex) => { const t = frameIndex / 24; updateScene(t); renderer.render(scene, camera); }` and disable `requestAnimationFrame` auto-loop when `?export=1` is present in the URL.
2. **Lossless Frame Sequence Capture:**
   - Run `project/scripts/render.mjs` using Playwright to step `frameIndex` from `0` to `totalFrames - 1`, saving `frame_0000.png` ... `frame_NNNN.png` into `project/out/frames/`.
3. **Procedural Cinema Audio Bed (`Tone.js` + `OfflineAudioContext`):**
   - Read the Phase 1 Audio Cue Sheet (`project/src/audio-cues.json`).
   - Synthesize a sample-accurate stereo `48kHz` WAV (`project/out/audio.wav`) combining:
     - **Nolan Sub-Bass Tension Drone:** Filtered sawtooth/sine sub (`38Hz–55Hz`) with slow LFO swell.
     - **Zelva Wind & Foliage Bed:** Pink noise routed through dual resonant bandpass filters (`320Hz` and `900Hz`) modulated by the scene's wind gust curve.
     - **Timestamped Foley Triggers:** Filtered transient bursts/chimes locked to exact frame timestamps.
4. **FFmpeg Cinema Mastering:**
   - Execute:
     ```bash
     ffmpeg -y -framerate 24 -i out/frames/frame_%04d.png -i out/audio.wav \
       -c:v libx264 -pix_fmt yuv420p -crf 16 -preset slow \
       -c:a aac -b:a 320k -shortest out/final_cut.mp4
     ```
