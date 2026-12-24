import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { REMIX } from '../src/remix.config.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const guide = fs.readFileSync(path.join(ROOT, 'REMIX.md'), 'utf8');
/** Everything in `code quotes`, without the blocks of code to paste. */
const quoted = [...guide.replace(/^ *```[\s\S]*?^ *```/gm, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);

/** Files the worked example tells a remixer to create. */
const NEW_FILES = new Set(['src/render/cat-costume.ts']);

test('Every file REMIX.md names exists', () => {
  const files = quoted.filter(
    (name) => /^(?:src|public|scripts|tests)\/[\w./-]+$/.test(name) || /^[\w-]+\.(?:md|html|ts|json)$/.test(name) || name === 'LICENSE',
  );
  assert.ok(files.length > 30, 'REMIX.md must name the files it talks about');
  const missing = files.filter((f) => !NEW_FILES.has(f) && f !== 'CREDITS.md' && !fs.existsSync(path.join(ROOT, f)));
  assert.deepEqual(missing, [], `REMIX.md names files that do not exist: ${missing.join(', ')}`);
});

test('The title screen says who built the game, with a link', () => {
  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const title = page.slice(page.indexOf('id="title-overlay"'), page.indexOf('id="hud"'));
  const credit = title.match(/<a id="maker"[^>]*>.*?<\/a>/)?.[0] ?? '';
  assert.equal(credit.replace(/<[^>]*>/g, ''), 'BUILT BY MERGESTORM');
  assert.match(credit, /href="https:\/\/mergestorm\.ai\//);
});

test('REMIX.md names every value of src/remix.config.ts and no other', () => {
  const values = Object.entries(REMIX).flatMap(([group, entries]) => Object.keys(entries).map((key) => `${group}.${key}`));
  const groups = Object.keys(REMIX).join('|');
  const named = new Set(quoted.filter((name) => new RegExp(`^(?:${groups})\\.\\w+$`).test(name)));
  assert.deepEqual([...named].toSorted(), values.toSorted());
});
