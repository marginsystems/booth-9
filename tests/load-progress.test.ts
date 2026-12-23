import assert from 'node:assert/strict';
import test from 'node:test';
import { DownloadProgress, trackDownloads } from '../src/render/load-progress.ts';

const SIZES = { 'models/booth.glb': 300, 'models/car.glb': 100 };

test('the loading bar follows bytes, never runs backwards and only fills when every file is in', () => {
  const seen: number[] = [];
  const progress = new DownloadProgress(SIZES, (share) => seen.push(share));

  progress.receive('./models/booth.glb', 150);
  progress.receive('./models/booth.glb', 40);
  progress.receive('./models/booth.glb', 9_999);
  assert.equal(progress.share, 0.75);

  progress.finish('./models/unlisted.glb');
  assert.equal(progress.share, 0.75);

  progress.finish('./models/car.glb');
  progress.finish('./models/car.glb');
  assert.deepEqual(seen, [0.375, 0.75, 1]);
});

test('a tracked loader reports partial bytes, passes its result on and leaves out what a failed file never sent', async () => {
  const progress = new DownloadProgress(SIZES, () => {});
  const loader = {
    async loadAsync(url: string, onProgress?: (event: ProgressEvent) => void): Promise<string> {
      onProgress?.({ loaded: 30 } as ProgressEvent);
      if (url.includes('car')) throw new Error('offline');
      return `loaded ${url}`;
    },
  };
  trackDownloads(loader, progress);

  const partial: number[] = [];
  const result = await loader.loadAsync('./models/booth.glb', () => partial.push(progress.share));
  assert.equal(result, 'loaded ./models/booth.glb');
  assert.deepEqual(partial, [0.075]);

  await assert.rejects(loader.loadAsync('./models/car.glb'), /offline/);
  assert.equal(progress.share, 330 / 400);
});
