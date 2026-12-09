import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  DepthOfFieldEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';

export interface PostStackOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  bloomThreshold?: number;
  bloomIntensity?: number;
  vignetteDarkness?: number;
  vignetteOffset?: number;
}

/**
 * Reusable Zelva + Nolan cinema post-processing stack:
 * RenderPass -> EffectPass(DepthOfFieldEffect, BloomEffect, ToneMappingEffect(ACES_FILMIC), VignetteEffect, NoiseEffect)
 */
export class PostStack {
  public readonly composer: EffectComposer;
  public readonly dof: DepthOfFieldEffect;
  public readonly bloom: BloomEffect;
  public readonly toneMapping: ToneMappingEffect;
  public readonly vignette: VignetteEffect;
  public readonly noise: NoiseEffect;

  private readonly focusTarget = new THREE.Vector3(0, 1.5, -18);

  constructor({
    renderer,
    scene,
    camera,
    bloomThreshold = 0.85,
    bloomIntensity = 0.58,
    vignetteDarkness = 0.52,
    vignetteOffset = 0.26,
  }: PostStackOptions) {
    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 4,
    });

    const renderPass = new RenderPass(scene, camera);

    this.dof = new DepthOfFieldEffect(camera, {
      worldFocusDistance: 12.0,
      worldFocusRange: 7.5,
      bokehScale: 2.2,
      resolutionScale: 0.65,
    });
    this.dof.target = this.focusTarget;

    this.bloom = new BloomEffect({
      luminanceThreshold: bloomThreshold,
      luminanceSmoothing: 0.25,
      intensity: bloomIntensity,
      mipmapBlur: true,
      radius: 0.72,
    });

    this.toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    this.vignette = new VignetteEffect({
      eskil: false,
      offset: vignetteOffset,
      darkness: vignetteDarkness,
    });

    this.noise = new NoiseEffect({
      blendFunction: BlendFunction.OVERLAY,
      premultiply: true,
    });
    this.noise.blendMode.opacity.value = 0.035;

    const effectPass = new EffectPass(
      camera,
      this.dof,
      this.bloom,
      this.toneMapping,
      this.vignette,
      this.noise
    );

    this.composer.addPass(renderPass);
    this.composer.addPass(effectPass);
  }

  public setFocus(targetWorldPos: THREE.Vector3, bokehScale: number, worldFocusRange = 6.0): void {
    this.focusTarget.copy(targetWorldPos);
    this.dof.target = this.focusTarget;
    this.dof.bokehScale = bokehScale;
    if (this.dof.cocMaterial) {
      this.dof.cocMaterial.worldFocusRange = worldFocusRange;
    }
  }

  public setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false);
  }

  public render(deltaSec = 1 / 24): void {
    this.composer.render(deltaSec);
  }

  public dispose(): void {
    this.composer.dispose();
  }
}
