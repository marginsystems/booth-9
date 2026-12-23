/**
 * What a phone or tablet gets. A browser there closes the page when it takes too much memory, and the full
 * booth takes over a gigabyte. So it gets the same booth with smaller pictures (public/phone/, made by
 * scripts/make_phone_assets.mjs) and lighter frames. A computer always gets the full game.
 * `?phone=1` shows the phone's version there, `?phone=0` the full one.
 */
export interface DeviceLook {
  /** Folder the models and textures come from. */
  assets: string;
  /** Most screen pixels drawn per CSS pixel. */
  pixelRatio: number;
  /** Sharpness of pictures seen at a slant. */
  anisotropy: number;
  /** The CRT and the mirror are each redrawn once in this many frames. */
  feedEvery: number;
}

const FULL: DeviceLook = { assets: '', pixelRatio: 2, anisotropy: 8, feedEvery: 2 };
const SMALL: DeviceLook = { assets: './phone/', pixelRatio: 1.5, anisotropy: 4, feedEvery: 4 };

export function isPhone(search: string, coarsePointer: boolean): boolean {
  const asked = new URLSearchParams(search).get('phone');
  return asked === null ? coarsePointer : asked !== '0';
}

export const PHONE =
  typeof matchMedia === 'function' && isPhone(location.search, matchMedia('(pointer: coarse)').matches);
export const LOOK = PHONE ? SMALL : FULL;

export function screenPixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, LOOK.pixelRatio);
}
