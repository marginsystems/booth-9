/**
 * Keeps a picture that several models show once, in public/shared/, instead of once in each file. Shapes and pictures
 * keep their exact bytes. pack_models.mjs runs this last.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ENDINGS = { 'image/ktx2': 'ktx2', 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
/** A smaller picture is not worth a request of its own. */
const WORTH_IT = 100_000;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export function readGlb(file) {
  const glb = fs.readFileSync(file);
  const length = glb.readUInt32LE(12);
  return { json: JSON.parse(glb.subarray(20, 20 + length).toString()), bin: glb.subarray(28 + length) };
}

const padded = (bytes, fill) => Buffer.concat([bytes, Buffer.alloc(-bytes.length & 3, fill)]);

function writeGlb(file, json, bin) {
  const chunks = [[JSON_CHUNK, padded(Buffer.from(JSON.stringify(json)), 32)], [BIN_CHUNK, padded(bin, 0)]].map(([type, bytes]) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(bytes.length, 0);
    head.writeUInt32LE(type, 4);
    return Buffer.concat([head, bytes]);
  });
  const head = Buffer.alloc(12);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + chunks[0].length + chunks[1].length, 8);
  fs.writeFileSync(file, Buffer.concat([head, ...chunks]));
}

/** Packed shapes name their bytes in the extension, everything else in the view itself. */
const place = (view) => view.extensions?.EXT_meshopt_compression ?? view;

/** Leaves out the views in `gone` and points everything else at the views that stay. */
function dropViews(json, bin, gone) {
  const parts = [];
  const moved = new Map();
  let end = 0;
  json.bufferViews = json.bufferViews.filter((view, index) => {
    if (gone.has(index)) return false;
    moved.set(index, moved.size);
    const at = place(view);
    const bytes = padded(bin.subarray(at.byteOffset ?? 0, (at.byteOffset ?? 0) + at.byteLength), 0);
    at.byteOffset = end;
    end += bytes.length;
    parts.push(bytes);
    return true;
  });
  const sparse = (json.accessors ?? []).flatMap((a) => (a.sparse ? [a.sparse.indices, a.sparse.values] : []));
  for (const user of [...(json.accessors ?? []), ...sparse, ...(json.images ?? [])]) {
    if (user.bufferView !== undefined) user.bufferView = moved.get(user.bufferView);
  }
  json.buffers[0].byteLength = end;
  return Buffer.concat(parts);
}

export function sharePictures(publicDir) {
  const shared = path.join(publicDir, 'shared');
  const models = fs.readdirSync(path.join(publicDir, 'models'), { recursive: true }).map(String)
    .filter((f) => f.endsWith('.glb')).toSorted().map((name) => path.join(publicDir, 'models', name));
  const pictures = new Map();
  for (const model of models) {
    const { json, bin } = readGlb(model);
    for (const image of json.images ?? []) {
      const view = json.bufferViews[image.bufferView];
      const bytes = view ? bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
        : fs.readFileSync(path.join(path.dirname(model), image.uri));
      const key = createHash('sha256').update(bytes).digest('hex');
      const stem = path.basename(model, '.glb');
      const title = (image.name ?? 'picture').replace(/[^\w-]+/g, '-');
      // With a part of its checksum in the name, a changed picture never lands on a file that another model still shows
      const name = `${title.startsWith(stem) ? title : `${stem}-${title}`}-${key.slice(0, 8)}.${ENDINGS[image.mimeType]}`;
      const picture = pictures.get(key) ?? { bytes, name: view ? name : path.basename(image.uri), models: new Set() };
      pictures.set(key, picture);
      picture.models.add(model);
    }
  }
  const once = new Map([...pictures].filter(([, p]) => p.models.size > 1 && p.bytes.length >= WORTH_IT));

  for (const model of models) {
    const { json, bin } = readGlb(model);
    const gone = new Set();
    for (const image of json.images ?? []) {
      const view = json.bufferViews[image.bufferView];
      if (!view) continue;
      const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
      const picture = once.get(createHash('sha256').update(bytes).digest('hex'));
      if (!picture) continue;
      fs.mkdirSync(shared, { recursive: true });
      fs.writeFileSync(path.join(shared, picture.name), picture.bytes);
      gone.add(image.bufferView);
      delete image.bufferView;
      image.uri = path.relative(path.dirname(model), path.join(shared, picture.name)).split(path.sep).join('/');
    }
    if (gone.size > 0) writeGlb(model, json, dropViews(json, bin, gone));
  }

  const used = new Set(models.flatMap((model) => (readGlb(model).json.images ?? []).flatMap((i) => (i.uri ? [path.basename(i.uri)] : []))));
  for (const name of fs.existsSync(shared) ? fs.readdirSync(shared) : []) if (!used.has(name)) fs.rmSync(path.join(shared, name));
  return used.size;
}
