/**
 * Deterministic frame-synced cinema subtitle overlay.
 */
export class SubtitleOverlay {
  private readonly el: HTMLElement | null;
  private lastText = '';
  private lastOpacity = -1;

  constructor(el: HTMLElement | null) {
    this.el = el;
  }

  public set(text: string, opacity: number): void {
    if (!this.el) return;
    const clamped = Math.max(0, Math.min(1, opacity));
    if (text !== this.lastText) {
      this.el.textContent = text;
      this.lastText = text;
    }
    if (Math.abs(clamped - this.lastOpacity) > 0.002) {
      this.el.style.opacity = clamped.toFixed(3);
      this.lastOpacity = clamped;
    }
  }
}
