/** Owned bytes (not a view into a pooled Buffer), so they can be handed to `Response`. */
export type PngBytes = Uint8Array<ArrayBuffer>;

/**
 * A small in-process LRU of rendered OG images.
 *
 * Entries are promises, so concurrent requests for the same uncached card (a link pasted into
 * a busy group makes many phones fetch it at once) share one render. Failed renders are
 * dropped so the next request retries. Keys carry the row's `updatedAt`, so edits miss the
 * cache naturally and old versions age out.
 */
export class OgImageCache {
  private readonly entries = new Map<string, Promise<PngBytes>>();

  constructor(private readonly maxEntries: number) {}

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get size(): number {
    return this.entries.size;
  }

  getOrRender(key: string, render: () => Promise<PngBytes>): Promise<PngBytes> {
    const existing = this.entries.get(key);
    if (existing) {
      // Map keeps insertion order; re-inserting marks the entry as most recently used.
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }

    const pending = render();
    this.entries.set(key, pending);
    pending.catch(() => {
      if (this.entries.get(key) === pending) this.entries.delete(key);
    });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return pending;
  }
}
