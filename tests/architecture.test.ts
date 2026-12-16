import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

test('src/sim/ stays pure TypeScript with zero Three.js, render/UI, or DOM dependencies', () => {
  const simFiles = walkFiles(path.join(ROOT, 'src', 'sim')).filter((f) => f.endsWith('.ts'));
  assert.ok(simFiles.length > 0, 'src/sim/ must contain simulation modules');

  const violations: string[] = [];
  const badImportRe = /from\s+['"](three(?:\/[^'"]*)?|\.\.\/(?:render|ui|audio|game)\/[^'"]*)['"]/g;
  const badGlobalRe = /\b(window|document|localStorage|performance)\s*\.|\brequestAnimationFrame\s*\(/g;

  for (const file of simFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = toPosixRel(file);
    for (const m of text.matchAll(badImportRe)) {
      violations.push(`${rel}: forbidden import "${m[1]}"`);
    }
    const stripped = text
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/'(?:\\.|[^'\\])*'/g, "''")
      .replace(/"(?:\\.|[^"\\])*"/g, '""')
      .replace(/`(?:\\.|[^`\\])*`/g, '``');
    for (const m of stripped.matchAll(badGlobalRe)) {
      violations.push(`${rel}: forbidden browser global "${m[0].trim()}"`);
    }
  }

  assert.deepEqual(violations, [], `src/sim/ purity violations:\n${violations.join('\n')}`);
});

test('No hardcoded personal /Users/ paths exist in tracked src/, tests/, or scripts/', () => {
  const dirs = ['src', 'tests', 'scripts'].map((d) => path.join(ROOT, d));
  const files = dirs.flatMap(walkFiles).filter((f) => /\.(ts|mjs|js|py|css)$/.test(f));
  const hits: string[] = [];

  for (const file of files) {
    const rel = toPosixRel(file);
    if (rel === 'tests/architecture.test.ts') continue;
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('/Users/')) {
      hits.push(rel);
    }
  }

  assert.deepEqual(hits, [], `Hardcoded /Users/ paths found in: ${hits.join(', ')}`);
});

test('Every Chromium browser automation script in scripts/ launches muted (--mute-audio)', () => {
  const scripts = walkFiles(path.join(ROOT, 'scripts')).filter((f) => f.endsWith('.mjs') || f.endsWith('.ts'));
  const unmuted: string[] = [];

  for (const file of scripts) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('chromium.launch') && !text.includes('--mute-audio')) {
      unmuted.push(toPosixRel(file));
    }
  }

  assert.deepEqual(unmuted, [], `Browser test scripts missing --mute-audio: ${unmuted.join(', ')}`);
});

test('Vendored bounce-light kit version manifest stays present', () => {
  const versionPath = path.join(ROOT, 'src', 'three-kit', 'bounce-light', 'VERSION.json');
  assert.equal(fs.existsSync(versionPath), true, 'bounce-light VERSION.json must exist');
});
