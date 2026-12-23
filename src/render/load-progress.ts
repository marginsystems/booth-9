type LoadAsync<T> = (url: string, onProgress?: (event: ProgressEvent) => void) => Promise<T>;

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

/** Counts everything a Three.js loader fetches. Picture loaders only report the end of a file. */
export function trackDownloads<T>(loader: { loadAsync: LoadAsync<T> }, progress: DownloadProgress): void {
  const load = loader.loadAsync.bind(loader) as LoadAsync<T>;
  loader.loadAsync = async (url, onProgress) => {
    const result = await load(url, (event) => {
      progress.receive(url, event.loaded);
      onProgress?.(event);
    });
    progress.finish(url);
    return result;
  };
}
