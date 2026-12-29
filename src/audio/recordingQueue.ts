/** Backpressure: only one asynchronous writer, bounded pending bytes. */
export const MAX_RECORD_CHUNK = 8 * 1024 * 1024;
export const MAX_RECORD_PENDING = 16 * 1024 * 1024;
export const MAX_MEMORY_RECORD = 64 * 1024 * 1024;
export class RecordingQueue {
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private failed = false;
  private closed = false;
  constructor(privateWrite: (blob: Blob) => Promise<void>, maxPending = MAX_RECORD_PENDING) {
    this.write = privateWrite; this.maxPending = maxPending;
  }
  private write: (blob: Blob) => Promise<void>;
  private maxPending: number;
  enqueue(blob: Blob): boolean {
    if (this.closed || this.failed || blob.size > MAX_RECORD_CHUNK || this.pending + blob.size > this.maxPending) { this.failed = true; return false; }
    if (!blob.size) return true;
    this.pending += blob.size;
    this.chain = this.chain.then(async () => {
      try { if (!this.failed) await this.write(blob); }
      catch { this.failed = true; }
      finally { this.pending -= blob.size; }
    });
    return true;
  }
  hasFailed(): boolean { return this.failed; }
  async finish(): Promise<boolean> { this.closed = true; await this.chain; return !this.failed; }
}
