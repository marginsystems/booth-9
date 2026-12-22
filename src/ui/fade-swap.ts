const FADE_OUT_MS = 150;

/**
 * Changes an element's content without a one-frame jump: it fades out, `apply` runs, it fades back in.
 * Calls with an unchanged key are free, so it is safe to call every frame.
 */
export class FadeSwap {
  private readonly el: HTMLElement;
  private key: string | null = null;
  private pending: (() => void) | null = null;

  constructor(el: HTMLElement) {
    this.el = el;
    el.classList.add('fade-swap');
  }

  set(key: string, apply: () => void): void {
    if (key === this.key) return;
    const first = this.key === null;
    this.key = key;
    if (first) {
      apply();
      return;
    }
    const waiting = this.pending !== null;
    this.pending = apply;
    if (waiting) return;
    this.el.classList.add('swapping');
    window.setTimeout(() => {
      this.pending?.();
      this.pending = null;
      this.el.classList.remove('swapping');
    }, FADE_OUT_MS);
  }

  text(value: string): void {
    this.set(value, () => {
      this.el.textContent = value;
    });
  }
}
