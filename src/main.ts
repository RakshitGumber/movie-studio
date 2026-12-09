import './style.css';
import * as THREE from 'three';
import { StudioClock } from './engine/Clock';
import { PostStack } from './engine/PostStack';
import { SubtitleOverlay } from './engine/SubtitleOverlay';
import { Viewport } from './engine/Viewport';
import type { SceneRenderMetrics, StudioScene } from './engine/types';
import { DawnAmbushScene } from './scenes/dawn-ambush/DawnAmbushScene';
import { DawnDuelScene } from './scenes/dawn-duel/DawnDuelScene';

function createActiveScene(sceneId: string | null): StudioScene {
  if (sceneId === 'dawn-ambush') {
    return new DawnAmbushScene();
  }
  return new DawnDuelScene();
}

function bootstrapStudio(): void {
  const params = new URLSearchParams(window.location.search);
  const isExportMode = params.get('export') === '1';
  const sceneParam = params.get('scene');

  const canvas = document.getElementById('cinema-canvas') as HTMLCanvasElement;
  const frameEl = document.getElementById('canvas-frame') as HTMLElement;
  const subtitleEl = document.getElementById('cinema-subtitle');

  // Lightweight cinema fade-to-black matte inside canvas-frame
  const blackoutEl = document.createElement('div');
  blackoutEl.style.position = 'absolute';
  blackoutEl.style.inset = '0';
  blackoutEl.style.background = '#000000';
  blackoutEl.style.opacity = '0';
  blackoutEl.style.pointerEvents = 'none';
  blackoutEl.style.zIndex = '15';
  frameEl.appendChild(blackoutEl);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // PostStack EffectComposer handles multisampling + bloom + ACES
    powerPreference: 'high-performance',
    preserveDrawingBuffer: isExportMode, // ensures crisp lossless screenshot capture
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Tone mapping is handled inside PostStack (ToneMappingEffect ACES_FILMIC)
  renderer.toneMapping = THREE.NoToneMapping;
  // Accumulate full multi-pass metrics (shadow + RenderPass + EffectPass) per frame
  renderer.info.autoReset = false;

  const activeScene = createActiveScene(sceneParam);
  document.title = `Pesto Cinema Studio — ${activeScene.title}`;

  const isDuel = activeScene.id === 'dawn-duel';
  const postStack = new PostStack({
    renderer,
    scene: activeScene.scene,
    camera: activeScene.camera,
    bloomThreshold: isDuel ? 0.78 : 0.85,
    bloomIntensity: isDuel ? 0.72 : 0.58,
    vignetteDarkness: isDuel ? 0.64 : 0.52,
    vignetteOffset: isDuel ? 0.24 : 0.26,
  });
  const subtitleOverlay = new SubtitleOverlay(subtitleEl);
  const viewport = new Viewport(frameEl, subtitleEl, isExportMode);

  viewport.onResize((size) => {
    viewport.applyToCamera(activeScene.camera);
    renderer.setPixelRatio(size.pixelRatio);
    renderer.setSize(size.width, size.height, false);
    postStack.setSize(size.width, size.height);
  });

  let lastFrame = 0;
  let lastShotName = '';

  const clock = new StudioClock({
    fps: activeScene.fps,
    totalFrames: activeScene.totalFrames,
    isExportMode,
    onRenderFrame: (frameIndex, timeSec) => {
      const state = activeScene.update(frameIndex, timeSec);
      postStack.setFocus(state.focusTarget, state.bokehScale, state.focusRange ?? 6.0);
      subtitleOverlay.set(state.subtitle, state.subtitleOpacity);
      blackoutEl.style.opacity = String(Math.max(0, Math.min(1, state.fadeToBlack ?? 0)));

      renderer.info.reset();
      postStack.render(1 / activeScene.fps);
      if (isExportMode) {
        renderer.getContext().finish();
      }

      lastFrame = frameIndex;
      lastShotName = state.shotName;
      return { shotName: state.shotName };
    },
    getMetrics: (): SceneRenderMetrics => ({
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      frame: lastFrame,
      shotName: lastShotName,
    }),
  });

  clock.start();

  window.addEventListener('beforeunload', () => {
    clock.dispose();
    viewport.dispose();
    postStack.dispose();
    activeScene.dispose();
    renderer.dispose();
  });
}

bootstrapStudio();
