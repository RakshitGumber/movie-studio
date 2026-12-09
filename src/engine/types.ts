import * as THREE from 'three';

export interface SceneFrameState {
  shotIndex: number;
  shotName: string;
  subtitle: string;
  subtitleOpacity: number;
  focusTarget: THREE.Vector3;
  bokehScale: number;
  focusRange?: number;
  fadeToBlack?: number;
}

export interface SceneRenderMetrics {
  triangles: number;
  calls: number;
  geometries: number;
  textures: number;
  frame: number;
  shotName: string;
}

export interface StudioScene {
  readonly id: string;
  readonly title: string;
  readonly fps: number;
  readonly totalFrames: number;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  update(frameIndex: number, timeSec: number): SceneFrameState;
  dispose(): void;
}
