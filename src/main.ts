import './style.css';
import * as THREE from 'three';
import { StudioClock } from './engine/Clock';
import { PostStack } from './engine/PostStack';
import { SubtitleOverlay } from './engine/SubtitleOverlay';
import { Viewport } from './engine/Viewport';
import type { SceneRenderMetrics } from './engine/types';
import { DawnAmbushScene } from './scenes/dawn-ambush/DawnAmbushScene';

function bootstrapStudio(): void {
  const params = new URLSearchParams(window.location.search);
  const isExportMode = params.get('export') === '1';

  const canvas = document.getElementById('cinema-canvas') as HTMLCanvasElement;
  const frameEl = document.getElementById('canvas-frame') as HTMLElement;
  const subtitleEl = document.getElementById('cinema-subtitle');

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

  const activeScene = new DawnAmbushScene();
  const postStack = new PostStack({
    renderer,
    scene: activeScene.scene,
    camera: activeScene.camera,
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
