/**
 * Returns the 2D rendering context for an offscreen procedural texture canvas,
 * throwing a descriptive error instead of using a non-null assertion.
 */
export function getCanvas2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context');
  }
  return ctx;
}
