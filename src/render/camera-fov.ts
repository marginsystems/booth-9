/** Maximum vertical FOV (degrees) used when widening for upright portrait screens. */
export const MAX_PORTRAIT_FOV = 80;

/**
 * Returns `baseFov` unchanged on desktop/landscape (`aspect >= 1`) or invalid aspects,
 * and smoothly widens vertical FOV on portrait screens (`aspect < 1`) to preserve
 * horizontal sightlines inside the booth, clamped cleanly to `<= maxFov` (default 80 deg).
 */
export function portraitFov(baseFov: number, aspect: number, maxFov = MAX_PORTRAIT_FOV): number {
  if (!Number.isFinite(baseFov) || baseFov <= 0 || baseFov >= 180) return baseFov;
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= 1) return baseFov;
  const halfRad = (baseFov * Math.PI) / 360;
  const widened = (2 * Math.atan(Math.tan(halfRad) / aspect) * 180) / Math.PI;
  const ceiling = Number.isFinite(maxFov) ? Math.max(baseFov, maxFov) : MAX_PORTRAIT_FOV;
  return Math.min(ceiling, Math.max(baseFov, widened));
}
