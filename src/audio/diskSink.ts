import type { RecordingReply } from '../app/electronApi.ts';
import { RecordingStartError, type RecordingOutput, type RecordingSink } from './recorder.ts';

export type DiskSinkApi = {
  recordingStart: (name: string) => Promise<RecordingReply>;
  recordingAppend: (id: string, seq: number, chunk: Uint8Array) => Promise<RecordingReply>;
  recordingChapters: (id: string, text: string) => Promise<RecordingReply>;
  recordingFinish: (id: string) => Promise<RecordingReply>;
};

const MAX_CHUNK_BYTES = 1024 * 1024;
const MAX_QUEUE_BYTES = 8 * 1024 * 1024;

/** Streams one recording to the main process, one ordered write at a time. */
export class DiskSink implements RecordingSink {
  private readonly api: DiskSinkApi;
  private readonly onFailure: () => void;
  private id = '';
  private seq = 0;
  private queued = 0;
  private failed = false;
  private broken = false;
  private tail: Promise<void> = Promise.resolve();

  constructor(api: DiskSinkApi, onFailure: () => void) {
    this.api = api;
    this.onFailure = onFailure;
  }

  async open(name: string): Promise<void> {
    const reply = await this.api.recordingStart(name);
    if (!reply.ok || !reply.id) throw new RecordingStartError(reply.reason === 'unwritable' ? 'storage' : 'start');
    this.id = reply.id;
  }

  write(chunk: Blob): void {
    if (this.failed) return;
    if (this.queued + chunk.size > MAX_QUEUE_BYTES) {
      this.fail();
      return;
    }
    this.queued += chunk.size;
    this.enqueue(async () => {
      const bytes = new Uint8Array(await chunk.arrayBuffer());
      for (let at = 0; at < bytes.byteLength; at += MAX_CHUNK_BYTES) {
        const reply = await this.api.recordingAppend(this.id, this.seq++, bytes.slice(at, at + MAX_CHUNK_BYTES));
        if (!reply.ok) throw new Error(reply.reason);
      }
      this.queued -= chunk.size;
    });
  }

  writeChapters(text: string): void {
    this.enqueue(async () => {
      const reply = await this.api.recordingChapters(this.id, text);
      if (!reply.ok) throw new Error(reply.reason);
    });
  }

  async close(): Promise<RecordingOutput> {
    if (!this.id) return {};
    await this.tail;
    const reply = await this.api.recordingFinish(this.id);
    if (!reply.ok) throw new Error(reply.reason);
    return reply.name ? { savedName: reply.name } : {};
  }

  private enqueue(work: () => Promise<void>): void {
    this.tail = this.tail.then(async () => {
      if (this.broken) return;
      try {
        await work();
      } catch (err) {
        console.warn('[Clubbox] recording write failed:', err);
        this.broken = true;
        this.fail();
      }
    });
  }

  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.onFailure();
  }
}
