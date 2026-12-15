import { ShaderChunk } from 'three';

export const DIRECT_LIGHT_CALL =
  'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

export const COLOR_GATED_DIRECT_CALL =
  `if ( dot( directLight.color, directLight.color ) > 1e-6 ) ${DIRECT_LIGHT_CALL}`;

/**
 * Patches Three.js's direct-lighting fragment chunk so lights kept permanently
 * `.visible = true` (invariant light count -> zero shader recompiles) but turned
 * off via `intensity = 0` (uploaded by Three.js as `color * intensity == vec3(0.0)`)
 * skip full PBR BRDF evaluation cleanly.
 */
export function skipDarkLights(chunk: string): string {
  if (chunk.includes(COLOR_GATED_DIRECT_CALL)) return chunk;
  if (!chunk.includes(DIRECT_LIGHT_CALL)) {
    throw new Error('Three.js lights_fragment_begin chunk has no RE_Direct call to guard');
  }
  return chunk.split(DIRECT_LIGHT_CALL).join(COLOR_GATED_DIRECT_CALL);
}

export function installDarkLightSkip(): void {
  ShaderChunk.lights_fragment_begin = skipDarkLights(ShaderChunk.lights_fragment_begin);
}
