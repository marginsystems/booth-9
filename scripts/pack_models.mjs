/**
 * Packs the models in public/models/ in place, so a computer downloads less for the same picture.
 *
 * - Shapes are packed with meshopt. Positions and texture places are rounded to 1/262144 of the mesh, directions
 *   to 12 bits: far below what a screen shows.
 * - Pictures keep their exact pixels. One stored twice in a file is kept once, PNG becomes lossless WebP, and
 *   pictures no material of the game shows are left out.
 * - A picture that several models show is kept once, in public/shared/.
 *
 * A model that is packed already, or that only holds movements, is left alone, so run it after adding or changing one:
 * node scripts/pack_models.mjs [part of a file name]
 * Then run scripts/make_phone_assets.mjs for the phone copy.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { dropUnshownPictures, round } from './model_steps.mjs';
import { sharePictures } from './share_pictures.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MODELS = path.join(PUBLIC, 'models');
const STEPS = 262144;
const only = process.argv[2] ?? '';

async function slimPng(texture) {
  const image = Buffer.from(texture.getImage());
  if (texture.getMimeType() !== 'image/png' || (await sharp(image).metadata()).depth !== 'uchar') return false;
  const slim = await sharp(image).webp({ lossless: true, exact: true, effort: 6 }).toBuffer();
  if (slim.length >= image.length) return false;
  texture.setImage(slim).setMimeType('image/webp');
  return true;
}

async function packModel(io, file) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  const packedBefore = root.listExtensionsUsed().some((e) => e.extensionName === 'EXT_meshopt_compression');
  if (packedBefore || root.listMeshes().length === 0) return false;
  await dropUnshownPictures(doc, file);
  await doc.transform(
    dedup({ propertyTypes: [PropertyType.TEXTURE] }),
    prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true }),
  );
  const slimmed = [];
  for (const texture of root.listTextures()) slimmed.push(await slimPng(texture));
  if (slimmed.includes(true)) doc.createExtension(EXTTextureWebP).setRequired(true);

  const rounded = new Set();
  for (const p of root.listMeshes().flatMap((m) => m.listPrimitives())) {
    for (const s of p.listSemantics()) {
      if (/^COLOR_[1-9]/.test(s)) p.setAttribute(s, null);
      const a = p.getAttribute(s);
      if (!a || rounded.has(a) || !/^(POSITION|TEXCOORD)/.test(s) || !(a.getArray() instanceof Float32Array)) continue;
      rounded.add(a.setArray(round(a.getArray(), STEPS)));
    }
  }
  await doc.transform(
    prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true }),
    weld(),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ pattern: /^(NORMAL|TANGENT|COLOR|WEIGHTS|JOINTS)/, quantizeNormal: 12, quantizeColor: 16, quantizeWeight: 16 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const packed = await io.writeBinary(doc);
  if (packed.length >= fs.statSync(file).size) return false;
  fs.writeFileSync(file, packed);
  return true;
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const files = fs.readdirSync(MODELS, { recursive: true }).map(String).filter((f) => f.endsWith('.glb') && f.includes(only));
for (const name of files.toSorted()) {
  const file = path.join(MODELS, name);
  const before = fs.statSync(file).size;
  if (await packModel(io, file)) console.log(`${name}: ${(before / 1e6).toFixed(2)} MB to ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
}
console.log(`${sharePictures(PUBLIC)} pictures in public/shared/`);
