import { readdirSync, statSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Sizes of the files the boot waits for, so the loading bar can follow real bytes. */
function bootAssetSizes(): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const folder of ['models', 'shared', 'textures', 'hdr', 'phone']) {
    for (const entry of readdirSync(`public/${folder}`, { recursive: true, encoding: 'utf8' })) {
      const file = `${folder}/${entry.replaceAll('\\', '/')}`;
      const info = statSync(`public/${file}`);
      if (info.isFile() && !file.endsWith('.DS_Store')) sizes[file] = info.size;
    }
  }
  return sizes;
}

export default defineConfig({
  base: './',
  define: {
    __BOOT_ASSET_SIZES__: JSON.stringify(bootAssetSizes()),
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  server: {
    host: '127.0.0.1',
    port: 5209,
    strictPort: true,
  },
});
