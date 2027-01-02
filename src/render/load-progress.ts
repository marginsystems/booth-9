type LoadAsync<T> = (url: string, onProgress?: (event: ProgressEvent) => void) => Promise<T>;

const stem = (file: string) => file.replace(/\.\w+$/, '');

/**
 * The files this device loads. On a phone each counts with the size of its copy in phone/, under the name of the
 * original, because that is the name the game asks for. Its models hold all their pictures, so it skips shared/.
 */
export function filesToLoad(sizes: Readonly<Record<string, number>>, phone: boolean): Record<string, number> {
  const copies = new Map<string, number>();
  const originals: Array<[string, number]> = [];
  for (const [file, size] of Object.entries(sizes)) {
    if (file.startsWith('phone/')) copies.set(stem(file.slice('phone/'.length)), size);
    else if (!(phone && file.startsWith('shared/'))) originals.push([file, size]);
  }
  return Object.fromEntries(originals.map(([file, size]) => [file, phone ? (copies.get(stem(file)) ?? size) : size]));
}

/** How much of the boot download is in, counted in bytes of the unpacked files. */
export class DownloadProgress {
  private readonly sizes: Readonly<Record<string, number>>;
  private readonly onShare: (share: number) => void;
  private readonly total: number;
  private readonly received = new Map<string, number>();
  private sum = 0;

  constructor(sizes: Readonly<Record<string, number>>, onShare: (share: number) => void) {
    this.sizes = sizes;
    this.onShare = onShare;
    this.total = Object.values(sizes).reduce((a, b) => a + b, 0);
  }

  get share(): number {
    return this.total > 0 ? this.sum / this.total : 0;
  }

  receive(url: string, bytes: number): void {
    const file = url.replace(/^\.\//, '');
    const size = this.sizes[file] ?? 0;
    const before = this.received.get(file) ?? 0;
    const now = Math.max(before, Math.min(size, bytes));
    if (now === before) return;
    this.received.set(file, now);
    this.sum += now - before;
    this.onShare(this.share);
  }

  finish(url: string): void {
    this.receive(url, Number.POSITIVE_INFINITY);
  }
}

/**
 * Counts everything a Three.js loader fetches. Picture loaders only report the end of a file.
 * `onArrival` is the part of a file that counts while it downloads. The rest counts when the loader is done with it,
 * so the bar keeps moving where unpacking takes as long as the download.
 */
export function trackDownloads<T>(
  loader: { loadAsync: LoadAsync<T> },
  progress: DownloadProgress,
  onArrival = 1,
): void {
  const load = loader.loadAsync.bind(loader) as LoadAsync<T>;
  loader.loadAsync = async (url, onProgress) => {
    const result = await load(url, (event) => {
      progress.receive(url, event.loaded * onArrival);
      onProgress?.(event);
    });
    progress.finish(url);
    return result;
  };
}
