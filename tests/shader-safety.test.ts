import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LuminosityHighPassShader } from 'three/examples/jsm/shaders/LuminosityHighPassShader.js';
import { guardBloomInput } from '../src/render/post-pipeline.ts';

const RENDER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'render');

test('bloom drops NaN and Inf texels before its blur can spread them', () => {
  const guarded = guardBloomInput(LuminosityHighPassShader.fragmentShader);
  const tap = guarded.indexOf('texture2D( tDiffuse');
  const guard = guarded.indexOf('isnan( texel )');
  const use = guarded.indexOf('luminance( texel');
  assert.ok(tap >= 0 && tap < guard && guard < use, 'the guard must sit between the tap and its first use');
  assert.throws(() => guardBloomInput('void main() {}'), /no input tap/);
});

test('fresnel terms never raise an unclamped 1.0 - dot() to a power', () => {
  const files = fs.readdirSync(RENDER_DIR).filter((f) => f.endsWith('.ts'));
  const unsafe = files.filter((f) =>
    /pow\(\s*(?:1\.0\s*-|sin\(|cos\(|dot\()/.test(fs.readFileSync(path.join(RENDER_DIR, f), 'utf8')),
  );
  assert.deepEqual(unsafe, []);
});
