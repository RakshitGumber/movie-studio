import type { SceneRenderMetrics } from './types';

declare global {
  interface Window {
    __PESTO_SET_FRAME__?: (frameIndex: number) => void;
    __PESTO_STUDIO__?: {
      ready: boolean;
      fps: number;
      totalFrames: number;
      getMetrics: () => SceneRenderMetrics;
      setFrame: (frameIndex: number) => void;
    };
  }
}

export interface ClockOptions {
  fps: number;
  totalFrames: number;
  isExportMode: boolean;
  onRenderFrame: (frameIndex: number, timeSec: number) => { shotName: string };
  getMetrics: () => SceneRenderMetrics;
}

/**
 * Deterministic 24fps frame-stepped studio clock.
 * - In `?export=1` mode: disables requestAnimationFrame auto-loop and renders strictly on
 *   `window.__PESTO_SET_FRAME__(frameIndex)`.
 * - In interactive preview mode: provides a minimal cinema transport bar with play/pause,
 *   frame stepping, scrubbing, timecode, and shot readout.
 */
export class StudioClock {
  public readonly fps: number;
  public readonly totalFrames: number;
  public readonly isExportMode: boolean;

  private readonly onRenderFrame: ClockOptions['onRenderFrame'];
  private readonly getMetrics: ClockOptions['getMetrics'];

  private currentFrame = 0;
  private isPlaying = true;
  private rafId: number | null = null;
  private lastRafMs = 0;
  private accumulatorSec = 0;

  // Interactive DOM controls
  private btnPlay: HTMLButtonElement | null = null;
  private btnPrev: HTMLButtonElement | null = null;
  private btnNext: HTMLButtonElement | null = null;
  private scrubber: HTMLInputElement | null = null;
  private timecodeEl: HTMLElement | null = null;
  private shotEl: HTMLElement | null = null;

  constructor(opts: ClockOptions) {
    this.fps = opts.fps;
    this.totalFrames = opts.totalFrames;
    this.isExportMode = opts.isExportMode;
    this.onRenderFrame = opts.onRenderFrame;
    this.getMetrics = opts.getMetrics;

    if (this.isExportMode) {
      document.body.classList.add('export-mode');
      this.isPlaying = false;
    } else {
      this.bindTransportControls();
    }

    // Expose deterministic frame hook required by audit & render pipelines
    window.__PESTO_SET_FRAME__ = (frameIndex: number) => {
      this.setFrame(frameIndex);
    };

    window.__PESTO_STUDIO__ = {
      ready: true,
      fps: this.fps,
      totalFrames: this.totalFrames,
      getMetrics: () => this.getMetrics(),
      setFrame: (frameIndex: number) => this.setFrame(frameIndex),
    };
  }

  public start(): void {
    this.setFrame(0);
    if (!this.isExportMode) {
      this.lastRafMs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  public setFrame(frameIndex: number): void {
    const clamped = Math.max(0, Math.min(this.totalFrames - 1, Math.round(frameIndex)));
    this.currentFrame = clamped;
    const timeSec = clamped / this.fps;
    const { shotName } = this.onRenderFrame(clamped, timeSec);
    this.updateTransportUI(clamped, shotName);
  }

  public getFrame(): number {
    return this.currentFrame;
  }

  private readonly tick = (nowMs: number): void => {
    const dt = Math.min(0.1, (nowMs - this.lastRafMs) / 1000);
    this.lastRafMs = nowMs;

    if (this.isPlaying) {
      this.accumulatorSec += dt;
      const frameDuration = 1 / this.fps;
      if (this.accumulatorSec >= frameDuration) {
        const steps = Math.floor(this.accumulatorSec / frameDuration);
        this.accumulatorSec -= steps * frameDuration;
        const nextFrame = (this.currentFrame + steps) % this.totalFrames;
        this.setFrame(nextFrame);
      }
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  private bindTransportControls(): void {
    this.btnPlay = document.getElementById('btn-play') as HTMLButtonElement | null;
    this.btnPrev = document.getElementById('btn-prev') as HTMLButtonElement | null;
    this.btnNext = document.getElementById('btn-next') as HTMLButtonElement | null;
    this.scrubber = document.getElementById('frame-scrubber') as HTMLInputElement | null;
    this.timecodeEl = document.getElementById('timecode-readout');
    this.shotEl = document.getElementById('shot-readout');

    if (this.scrubber) {
      this.scrubber.max = String(this.totalFrames - 1);
      this.scrubber.addEventListener('input', () => {
        this.isPlaying = false;
        if (this.btnPlay) this.btnPlay.textContent = 'Play';
        this.setFrame(Number(this.scrubber!.value));
      });
    }

    this.btnPlay?.addEventListener('click', () => {
      this.isPlaying = !this.isPlaying;
      if (this.btnPlay) this.btnPlay.textContent = this.isPlaying ? 'Pause' : 'Play';
    });

    this.btnPrev?.addEventListener('click', () => {
      this.isPlaying = false;
      if (this.btnPlay) this.btnPlay.textContent = 'Play';
      this.setFrame((this.currentFrame - 1 + this.totalFrames) % this.totalFrames);
    });

    this.btnNext?.addEventListener('click', () => {
      this.isPlaying = false;
      if (this.btnPlay) this.btnPlay.textContent = 'Play';
      this.setFrame((this.currentFrame + 1) % this.totalFrames);
    });

    window.addEventListener('keydown', this.handleKeyDown);
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space') {
      e.preventDefault();
      this.isPlaying = !this.isPlaying;
      if (this.btnPlay) this.btnPlay.textContent = this.isPlaying ? 'Pause' : 'Play';
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      this.isPlaying = false;
      if (this.btnPlay) this.btnPlay.textContent = 'Play';
      this.setFrame(Math.min(this.totalFrames - 1, this.currentFrame + 1));
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      this.isPlaying = false;
      if (this.btnPlay) this.btnPlay.textContent = 'Play';
      this.setFrame(Math.max(0, this.currentFrame - 1));
    }
  };

  private updateTransportUI(frame: number, shotName: string): void {
    if (this.isExportMode) return;
    if (this.scrubber) this.scrubber.value = String(frame);
    if (this.timecodeEl) {
      const totalSec = Math.floor(frame / this.fps);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      const remF = frame % this.fps;
      const tc = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(remF).padStart(2, '0')}`;
      this.timecodeEl.textContent = `${tc} | F${String(frame).padStart(3, '0')} / ${this.totalFrames - 1}`;
    }
    if (this.shotEl) {
      this.shotEl.textContent = shotName;
    }
  }

  public dispose(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.handleKeyDown);
  }
}
