import * as THREE from 'three';

export const SCOPE_WIDTH = 1920;
export const SCOPE_HEIGHT = 803;
export const SCOPE_ASPECT = SCOPE_WIDTH / SCOPE_HEIGHT; // 2.39103... (2.39:1 Anamorphic Scope)

export interface ViewportSize {
  width: number;
  height: number;
  pixelRatio: number;
  matteBottomHeight: number;
}

/**
 * Locks rendering to exact 2.39:1 Anamorphic Scope (1920x803) with clean black matte bars.
 */
export class Viewport {
  private readonly frameEl: HTMLElement;
  private readonly subtitleEl: HTMLElement | null;
  private readonly isExportMode: boolean;
  private onResizeCb: ((size: ViewportSize) => void) | null = null;

  constructor(frameEl: HTMLElement, subtitleEl: HTMLElement | null, isExportMode: boolean) {
    this.frameEl = frameEl;
    this.subtitleEl = subtitleEl;
    this.isExportMode = isExportMode;
    window.addEventListener('resize', this.handleResize);
  }

  public onResize(cb: (size: ViewportSize) => void): void {
    this.onResizeCb = cb;
    this.handleResize();
  }

  public computeSize(): ViewportSize {
    if (this.isExportMode) {
      return {
        width: SCOPE_WIDTH,
        height: SCOPE_HEIGHT,
        pixelRatio: 1,
        matteBottomHeight: Math.max(0, (window.innerHeight - SCOPE_HEIGHT) * 0.5),
      };
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let width = vw;
    let height = Math.round(vw / SCOPE_ASPECT);

    if (height > vh) {
      height = vh;
      width = Math.round(vh * SCOPE_ASPECT);
    }

    width = Math.max(320, width);
    height = Math.max(134, height);

    const matteBottomHeight = Math.max(0, Math.floor((vh - height) * 0.5));
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

    return { width, height, pixelRatio, matteBottomHeight };
  }

  public applyToCamera(camera: THREE.PerspectiveCamera): void {
    camera.aspect = SCOPE_ASPECT;
    camera.updateProjectionMatrix();
  }

  private readonly handleResize = (): void => {
    const size = this.computeSize();
    this.frameEl.style.width = `${size.width}px`;
    this.frameEl.style.height = `${size.height}px`;

    // Position cinema subtitle cleanly in bottom matte bar when tall enough,
    // or in lower cinema safe band when viewport matches exact 2.39:1 export frame.
    if (this.subtitleEl) {
      if (size.matteBottomHeight >= 56 && !this.isExportMode) {
        document.body.classList.add('matte-subtitles');
        const centerOffset = Math.max(52, Math.floor(size.matteBottomHeight * 0.52));
        this.subtitleEl.style.bottom = `${centerOffset}px`;
      } else {
        document.body.classList.remove('matte-subtitles');
        this.subtitleEl.style.bottom = this.isExportMode ? '22px' : '64px';
      }
    }

    if (this.onResizeCb) {
      this.onResizeCb(size);
    }
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
  }
}
