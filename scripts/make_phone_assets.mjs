/**
 * Makes public/phone/: smaller copies of the models and textures for phones and tablets, where Safari
 * closes a page that takes too much memory. The originals stay as they are and are what a computer loads.
 *
 * - Every picture becomes a KTX2 (ETC1S) picture that stays packed on the graphics card, at the size SIDE gives it.
 *   A picture that already is one loses its largest mips and is not encoded again.
 * - Pictures no material of the game shows are left out.
 * - Shapes are packed with meshopt, positions rounded to 1/32768 of the mesh.
 *
 * Needs the `basisu` command (brew install basisu). Run: node scripts/make_phone_assets.mjs [part of a file name]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const OUT = path.join(PUBLIC, 'phone');
const only = process.argv[2] ?? '';

// The longest side of each picture on a phone: [file, picture name, side]. The first match counts, 512 if none does.
// Booth pictures keep 1024 where a phone's screen shows more than 512 of them at the closest a camera gets.
const SIDE = [
  [/booth_world/, /glass|paper|lighter|emissive/, 256],
  [/booth_world/, /_arm_/, 512],
  [/booth_world/, /green_metal|plaster_wall|metal_shutter|painted_metal|rust_coarse|television|toolbox|utility_box|trash_can_(nor|diff)/, 1024],
  [/doctor/, /Image_(1|3|5|7|9|11)$/, 512],
  [/civilians|character|doctor|hollow/, /./, 1024],
  [/traffic\/(police|sedan|coupe)/, /./, 1024],
  [/coastal_(fir|cliff)/, /_diff_/, 1024],
  [/asphalt/, /./, 1024],
  [/lm_booth/, /./, 2048],
];
const sideOf = (file, name) => SIDE.find(([f, n]) => f.test(file) && n.test(name))?.[2] ?? 512;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'booth9-phone-'));

/** A KTX2 (ETC1S) picture without its `drop` largest mips. The mips that stay keep their exact bytes. */
function dropMips(ktx, drop) {
  const u32 = (at) => ktx.readUInt32LE(at);
  const levels = u32(40);
  const sgdAt = Number(ktx.readBigUInt64LE(64));
  const sgd = ktx.subarray(sgdAt, sgdAt + Number(ktx.readBigUInt64LE(72)));
  if (u32(44) !== 1) throw new Error('Only ETC1S pictures can lose mips');
  const keep = levels - drop;
  const slices = Array.from({ length: keep }, (_, i) => {
    const at = 80 + 24 * (i + drop);
    return ktx.subarray(Number(ktx.readBigUInt64LE(at)), Number(ktx.readBigUInt64LE(at)) + Number(ktx.readBigUInt64LE(at + 8)));
  });
  // Between the level index and the pictures: format, notes, then the codebooks behind one 20-byte entry per mip
  const meta = ktx.subarray(u32(48), Math.max(u32(48) + u32(52), u32(56) + u32(60)));
  const newSgd = Buffer.concat([sgd.subarray(0, 20), sgd.subarray(20 + 20 * drop)]);
  const metaAt = 80 + 24 * keep;
  const newSgdAt = Math.ceil((metaAt + meta.length) / 8) * 8;
  const head = Buffer.alloc(newSgdAt);
  ktx.copy(head, 0, 0, 80);
  head.writeUInt32LE(Math.max(1, u32(20) >> drop), 20);
  head.writeUInt32LE(Math.max(1, u32(24) >> drop), 24);
  head.writeUInt32LE(keep, 40);
  head.writeUInt32LE(metaAt, 48);
  if (u32(60)) head.writeUInt32LE(metaAt + u32(56) - u32(48), 56);
  head.writeBigUInt64LE(BigInt(newSgdAt), 64);
  head.writeBigUInt64LE(BigInt(newSgd.length), 72);
  meta.copy(head, metaAt);
  let at = newSgdAt + newSgd.length;
  const body = [];
  for (let i = keep - 1; i >= 0; i--) {
    head.writeBigUInt64LE(BigInt(at), 80 + 24 * i);
    head.writeBigUInt64LE(BigInt(slices[i].length), 88 + 24 * i);
    head.writeBigUInt64LE(0n, 96 + 24 * i);
    body.push(slices[i]);
    at += slices[i].length;
  }
  return Buffer.concat([head, newSgd, ...body]);
}

async function toKtx2(image, side, { color, uastc = false, flip = false }) {
  if (image.readUInt32BE(0) === 0xab4b5458) {
    const drop = Math.max(0, Math.round(Math.log2(Math.max(image.readUInt32LE(20), image.readUInt32LE(24)) / side)));
    return drop ? dropMips(image, drop) : image;
  }
  const png = path.join(tmp, 'in.png');
  const ktx = path.join(tmp, 'out.ktx2');
  const src = sharp(image);
  const { width, height, hasAlpha: alpha } = await src.metadata();
  const scale = Math.min(1, side / Math.max(width, height));
  const four = (n) => Math.max(4, Math.round((n * scale) / 4) * 4);
  const opaque = alpha && (await src.stats()).isOpaque;
  await (opaque ? src.removeAlpha() : src).flip(flip).resize(four(width), four(height), { fit: 'fill', kernel: 'lanczos3' }).png().toFile(png);
  const quality = uastc ? ['-uastc', '-uastc_level', '2', '-uastc_rdo_l', '1'] : ['-q', '128', '-comp_level', '2'];
  execFileSync('basisu', ['-ktx2', '-mipmap', ...(color ? [] : ['-linear']), ...quality, '-output_file', ktx, png], { stdio: 'ignore' });
  return fs.readFileSync(ktx);
}

function round(array) {
  let size = 0;
  for (const v of array) size = Math.max(size, Math.abs(v));
  const step = 2 ** Math.ceil(Math.log2(size / 32768 || 1));
  return array.map((v) => Math.round(v / step) * step);
}

async function makeModel(io, file) {
  const doc = await io.read(path.join(PUBLIC, file));
  const root = doc.getRoot();
  for (const m of root.listMaterials()) {
    // The game gives car glass its own material, the walkers no roughness picture, and a specular picture
    // without alpha changes nothing (glTF reads its alpha)
    const specular = m.getExtension('KHR_materials_specular');
    const map = specular?.getSpecularTexture();
    if (map && !(await hasAlpha(map))) specular.setSpecularTexture(null);
    if (file.includes('traffic/') && m.getName() === 'Glass') m.setBaseColorTexture(null).setMetallicRoughnessTexture(null).setNormalTexture(null).setOcclusionTexture(null);
    if (file.includes('hollow_walker')) m.setMetallicRoughnessTexture(null);
  }
  await doc.transform(dedup({ propertyTypes: [PropertyType.TEXTURE] }), prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true }));

  const colors = new Set(root.listMaterials().flatMap((m) => [m.getBaseColorTexture(), m.getEmissiveTexture()]));
  for (const t of root.listTextures()) {
    const image = Buffer.from(t.getImage());
    const side = sideOf(file, t.getName());
    const color = colors.has(t);
    t.setImage(await toKtx2(image, side, { color })).setMimeType('image/ktx2');
    // The same name in two models means the same picture, which the game then keeps once (src/render/asset-loaders.ts)
    t.setName(createHash('sha1').update(image).update(`${side} ${color}`).digest('hex').slice(0, 12));
  }
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'EXT_texture_webp') e.dispose();
  if (root.listTextures().length > 0) doc.createExtension(KHRTextureBasisu).setRequired(true);

  const rounded = new Set();
  for (const p of root.listMeshes().flatMap((m) => m.listPrimitives())) {
    for (const s of p.listSemantics()) {
      if (/^COLOR_[1-9]/.test(s)) p.setAttribute(s, null);
      const a = p.getAttribute(s);
      if (!a || rounded.has(a) || !/^(POSITION|TEXCOORD)/.test(s) || !(a.getArray() instanceof Float32Array)) continue;
      rounded.add(a.setArray(round(a.getArray())));
    }
  }
  await doc.transform(
    prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true }),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ pattern: /^(NORMAL|TANGENT|TEXCOORD|COLOR|WEIGHTS|JOINTS)/, quantizeNormal: 10, quantizeTexcoord: 14 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path.join(OUT, file), doc);
}

async function hasAlpha(texture) {
  const image = Buffer.from(texture.getImage());
  // KTX2: the format block lists one sample per slice, and ETC1S alpha is a second slice
  if (texture.getMimeType() === 'image/ktx2') return image.readUInt32LE(52) > 28 + 16;
  return (await sharp(image).metadata()).hasAlpha;
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const files = fs.readdirSync(PUBLIC, { recursive: true }).map(String).filter((f) => /^(models|textures)\/.*\./.test(f) && f.includes(only));
for (const file of files.toSorted()) {
  const model = file.endsWith('.glb');
  const out = path.join(OUT, model ? file : file.replace(/\.\w+$/, '.ktx2'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (model) await makeModel(io, file);
  else {
    // Blocks of the smaller ETC1S show up in the smooth baked light, so that gets UASTC. The road and hillside
    // pictures are drawn upside down (three.js flipY), which a packed picture cannot be at load time.
    const light = file.includes('lm_');
    const picture = fs.readFileSync(path.join(PUBLIC, file));
    fs.writeFileSync(out, await toKtx2(picture, sideOf(file, file), { color: /diff|color|lm_/.test(file), uastc: light, flip: !light }));
  }
  const mb = (f) => (fs.statSync(f).size / 1e6).toFixed(2);
  console.log(`${file}  ${mb(path.join(PUBLIC, file))} MB -> ${mb(out)} MB`);
}
