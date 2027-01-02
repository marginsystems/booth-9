import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createQueue } from '../src/render/asset-loaders.ts';
import { isPhone } from '../src/render/device-look.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SRC_DIR = path.join(ROOT, 'src');

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.name !== '.DS_Store') {
      out.push(full);
    }
  }
  return out.toSorted();
}

function toPosixRel(fullPath: string): string {
  return path.relative(ROOT, fullPath).split(path.sep).join('/');
}

/** Files under public/phone/ are copies: they are used and credited as their originals. */
const isPhoneCopy = (relFromPublic: string) => relFromPublic.startsWith('phone/');
/** Files under public/shared/ are pictures out of several models: no code names them, and ASSETS.md credits the models. */
const isSharedPicture = (relFromPublic: string) => relFromPublic.startsWith('shared/');

test('Every file in public/ is actively referenced by runtime code or manifest', () => {
  const codeFiles = [
    ...walkFiles(SRC_DIR),
    path.join(ROOT, 'index.html'),
    path.join(PUBLIC_DIR, 'booth_manifest.json'),
  ];
  const corpus = codeFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

  const publicFiles = walkFiles(PUBLIC_DIR);
  assert.ok(publicFiles.length > 0, 'public/ must contain game assets');

  const unreferenced: string[] = [];
  for (const full of publicFiles) {
    const relFromPublic = path.relative(PUBLIC_DIR, full).split(path.sep).join('/');
    if (relFromPublic === 'booth_manifest.json' || isPhoneCopy(relFromPublic) || isSharedPicture(relFromPublic)) continue;

    // Traffic GLBs are loaded dynamically via `./models/traffic/${id}.glb`
    if (relFromPublic.startsWith('models/traffic/') && relFromPublic.endsWith('.glb')) {
      const id = path.basename(relFromPublic, '.glb');
      if (corpus.includes(`'${id}'`) || corpus.includes(`${id}:`)) continue;
    }

    // Audio tracks are loaded dynamically by base name without `.mp3`
    if (relFromPublic.startsWith('audio/') && relFromPublic.endsWith('.mp3')) {
      const id = path.basename(relFromPublic, '.mp3');
      if (corpus.includes(`'${id}'`)) continue;
    }

    const base = path.basename(relFromPublic);
    if (!corpus.includes(relFromPublic) && !corpus.includes(base)) {
      unreferenced.push(`public/${relFromPublic}`);
    }
  }

  assert.deepEqual(
    unreferenced,
    [],
    `Dead unreferenced files found under public/: ${unreferenced.join(', ')}`,
  );
});

test('Every file in public/ is documented in ASSETS.md and no duplicate public/basis/ exists', () => {
  assert.equal(
    fs.existsSync(path.join(PUBLIC_DIR, 'basis')),
    false,
    'public/basis/ must not duplicate Three.js Vite-bundled Basis transcoder',
  );

  const assetsMd = fs.readFileSync(path.join(ROOT, 'ASSETS.md'), 'utf8');
  const publicFiles = walkFiles(PUBLIC_DIR);
  const undocumented: string[] = [];

  for (const full of publicFiles) {
    const rel = toPosixRel(full);
    const relFromPublic = path.relative(PUBLIC_DIR, full).split(path.sep).join('/');
    if (rel === 'public/booth_manifest.json' || isPhoneCopy(relFromPublic) || isSharedPicture(relFromPublic)) continue;
    if (rel.startsWith('public/audio/voices/') && assetsMd.includes('public/audio/voices/*.mp3')) continue;
    if (rel.startsWith('public/audio/') && assetsMd.includes('public/audio/*.mp3')) continue;
    if (rel.startsWith('public/textures/asphalt_') && assetsMd.includes('public/textures/asphalt_*.jpg')) continue;
    if (rel.startsWith('public/textures/forest_') && assetsMd.includes('public/textures/forest_*.webp')) continue;

    const base = path.basename(rel);
    if (!assetsMd.includes(rel) && !assetsMd.includes(base)) {
      undocumented.push(rel);
    }
  }

  assert.deepEqual(
    undocumented,
    [],
    `Files under public/ missing attribution in ASSETS.md: ${undocumented.join(', ')}`,
  );
});

/** The pictures a model file shows but does not hold, as paths from public/. */
function picturesOutside(model: string): string[] {
  const glb = fs.readFileSync(model);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as { images?: Array<{ uri?: string }> };
  return (json.images ?? []).flatMap(({ uri }) =>
    uri === undefined ? [] : [path.relative(PUBLIC_DIR, path.join(path.dirname(model), uri)).split(path.sep).join('/')]);
}

test('public/shared/ holds exactly the pictures that models point to, and phone models hold all of theirs', () => {
  const models = walkFiles(PUBLIC_DIR).filter((f) => f.endsWith('.glb'));
  const own = models.filter((f) => !isPhoneCopy(path.relative(PUBLIC_DIR, f).split(path.sep).join('/')));
  const pointedTo = [...new Set(own.flatMap(picturesOutside))].toSorted();
  const shared = walkFiles(path.join(PUBLIC_DIR, 'shared')).map((f) => path.relative(PUBLIC_DIR, f).split(path.sep).join('/'));
  assert.deepEqual(pointedTo, shared, 'Run node scripts/pack_models.mjs after changing a model');
  assert.deepEqual(models.filter((f) => !own.includes(f)).flatMap(picturesOutside), [], 'Phones do not read public/shared/');
});

const namesIn = (dir: string) =>
  walkFiles(dir).map((f) => path.relative(dir, f).split(path.sep).join('/').replace(/\.\w+$/, ''));

test('public/phone/ holds one smaller copy of every model and texture', () => {
  const originals = namesIn(PUBLIC_DIR).filter((f) => /^(models|textures)\//.test(f));
  assert.deepEqual(
    namesIn(path.join(PUBLIC_DIR, 'phone')),
    originals,
    'Run node scripts/make_phone_assets.mjs after adding, changing or removing a model or texture',
  );
});

test('A phone is recognised by its touch screen, and ?phone= overrides it', () => {
  assert.equal(isPhone('', true), true);
  assert.equal(isPhone('', false), false);
  assert.equal(isPhone('?phone=1', false), true);
  assert.equal(isPhone('?phone=0', true), false);
});

test('The asset queue never runs more jobs at once than its limit', async () => {
  const queue = createQueue(3);
  let running = 0;
  let most = 0;
  const job = async (n: number) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, n % 4));
    running--;
    if (n === 5) throw new Error('one bad picture');
    return n;
  };
  const results = await Promise.allSettled(Array.from({ length: 20 }, (_, n) => queue(() => job(n))));
  assert.equal(most, 3);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 19);
});

test('Runtime asset URLs in src/ are relative (./) for subpath portal hosting', () => {
  const srcFiles = walkFiles(SRC_DIR).filter(
    (f) => f.endsWith('.ts') && !toPosixRel(f).startsWith('src/three-kit/'),
  );
  const badUrls: string[] = [];
  const rootAbsRe = /['"`]\/(models|textures|audio|hdr|basis|booth_manifest\.json)/g;

  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const matches = text.match(rootAbsRe);
    if (matches) {
      badUrls.push(`${toPosixRel(file)}: ${matches.join(', ')}`);
    }
  }

  assert.deepEqual(
    badUrls,
    [],
    `Found root-absolute asset URLs in src/ (use relative ./ paths): ${badUrls.join('; ')}`,
  );
});
