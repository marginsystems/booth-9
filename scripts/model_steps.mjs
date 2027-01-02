/** Steps that the two model scripts share: make_phone_assets.mjs and pack_models.mjs. */
import sharp from 'sharp';

/** Rounds numbers to a power of two that fits `steps` times into the largest one, so they pack well. */
export function round(array, steps) {
  let size = 0;
  for (const v of array) size = Math.max(size, Math.abs(v));
  const step = 2 ** Math.ceil(Math.log2(size / steps || 1));
  return array.map((v) => Math.round(v / step) * step);
}

async function hasAlpha(texture) {
  const image = Buffer.from(texture.getImage());
  // KTX2: the format block lists one sample per slice, and ETC1S alpha is a second slice
  if (texture.getMimeType() === 'image/ktx2') return image.readUInt32LE(52) > 28 + 16;
  return (await sharp(image).metadata()).hasAlpha;
}

/**
 * Takes out the pictures no material of the game shows. The game gives car glass its own material, the walkers no
 * roughness picture, and a specular picture without alpha changes nothing (glTF reads its alpha).
 */
export async function dropUnshownPictures(doc, file) {
  // Windows paths use '\' separators, so match on a '/' form of the name
  const name = file.replaceAll('\\', '/');
  for (const m of doc.getRoot().listMaterials()) {
    const specular = m.getExtension('KHR_materials_specular');
    const map = specular?.getSpecularTexture();
    if (map && !(await hasAlpha(map))) specular.setSpecularTexture(null);
    if (name.includes('traffic/') && m.getName() === 'Glass') m.setBaseColorTexture(null).setMetallicRoughnessTexture(null).setNormalTexture(null).setOcclusionTexture(null);
    if (name.includes('hollow_walker')) m.setMetallicRoughnessTexture(null);
  }
}
