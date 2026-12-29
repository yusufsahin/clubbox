export type RecorderState = 'idle' | 'starting' | 'recording' | 'stopping';
export type RecordingProblem = 'start' | 'storage' | 'recorder' | 'write' | 'timeout';
export type RecordingOutput = { blobUrl?: string; savedName?: string };

export class RecordingStartError extends Error {
  readonly problem: RecordingProblem;

  constructor(problem: RecordingProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** Where one recording's bytes go. */
export interface RecordingSink {
  open(name: string): void | Promise<void>;
  write(chunk: Blob): void;
  writeChapters?(text: string): void;
  close(): RecordingOutput | Promise<RecordingOutput>;
}

export type RecordingEvent =
  | { type: 'started'; id: number; name: string }
  | { type: 'stopped'; id: number; name: string; output: RecordingOutput }
  | { type: 'error'; problem: RecordingProblem };

export class MemorySink implements RecordingSink {
  private chunks: Blob[] = [];

  private readonly releaseAfterMs: number;

  /** The delay leaves time for the download to pick up the URL. */
  constructor(releaseAfterMs = 60_000) {
    this.releaseAfterMs = releaseAfterMs;
  }

  open(): void {}

  write(chunk: Blob): void {
    this.chunks.push(chunk);
  }

  close(): RecordingOutput {
    const blob = new Blob(this.chunks, { type: 'audio/webm' });
    this.chunks = [];
    const blobUrl = URL.createObjectURL(blob);
    const timer = setTimeout(() => URL.revokeObjectURL(blobUrl), this.releaseAfterMs);
    (timer as unknown as { unref?: () => void }).unref?.();
    return { blobUrl };
  }
}

type RecorderDeps = {
  createMediaRecorder: () => MediaRecorder;
  createSink: (onFailure: () => void) => RecordingSink;
  emit: (event: RecordingEvent) => void;
  /** Return a promise only when something has to be awaited first. */
  prepare?: () => void | Promise<void>;
  now?: () => number;
  startTimeoutMs?: number;
  stopTimeoutMs?: number;
};

type Session = {
  id: number;
  name: string;
  sink: RecordingSink;
  media: MediaRecorder | null;
  startedAt: number;
  stopRequested: boolean;
  finish: () => void;
  armTimeout: () => void;
  done: Promise<void>;
  resolveDone: () => void;
};

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export class Recorder {
  state: RecorderState = 'idle';
  private session: Session | null = null;
  private nextId = 0;
  private readonly now: () => number;
  private readonly startTimeoutMs: number;
  private readonly stopTimeoutMs: number;

  private readonly deps: RecorderDeps;

  constructor(deps: RecorderDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.startTimeoutMs = deps.startTimeoutMs ?? 5000;
    this.stopTimeoutMs = deps.stopTimeoutMs ?? 5000;
  }

  /** True from the start request until a stop begins. */
  get active(): boolean {
    return this.state === 'starting' || this.state === 'recording';
  }

  elapsedSeconds(): number {
    return this.session && this.state === 'recording' ? Math.max(0, Math.floor((this.now() - this.session.startedAt) / 1000)) : 0;
  }

  toggle(name: string): boolean {
    switch (this.state) {
      case 'idle':
        return this.start(name);
      case 'recording':
        void this.stop();
        return false;
      case 'starting':
      case 'stopping':
        return false;
      default: {
        const unreachable: never = this.state;
        return unreachable;
      }
    }
  }

  /** False when the request was refused or failed at once. */
  start(name: string): boolean {
    if (this.state !== 'idle') return false;
    let resolveDone = () => {};
    const done = new Promise<void>((resolve) => { resolveDone = resolve; });
    const session: Session = {
      id: ++this.nextId,
      name,
      sink: this.deps.createSink(() => {
        if (this.session !== session) return;
        this.deps.emit({ type: 'error', problem: 'write' });
        void this.stop();
      }),
      media: null,
      startedAt: 0,
      stopRequested: false,
      finish: () => {},
      armTimeout: () => {},
      done,
      resolveDone,
    };
    this.session = session;
    this.state = 'starting';
    try {
      const prepared = this.deps.prepare?.();
      if (prepared) {
        void this.startLater(session, prepared, true);
        return true;
      }
      const opened = session.sink.open(name);
      if (opened) {
        void this.startLater(session, opened, false);
        return true;
      }
      this.begin(session);
      return true;
    } catch (err) {
      this.failStart(session, err);
      return false;
    }
  }

  writeChapters(text: string): void {
    if (this.state === 'recording') this.session?.sink.writeChapters?.(text);
  }

  stop(): Promise<void> {
    const session = this.session;
    if (!session) return Promise.resolve();
    if (this.state === 'starting') session.stopRequested = true;
    else if (this.state === 'recording') this.halt(session);
    return session.done;
  }

  private async startLater(session: Session, pending: Promise<void>, needsOpen: boolean): Promise<void> {
    const ready = (async () => {
      await pending;
      if (needsOpen) await session.sink.open(session.name);
    })();
    try {
      await withTimeout(ready, this.startTimeoutMs);
    } catch (err) {
      // Release whatever a late open still produces.
      void ready.then(() => session.sink.close()).catch(() => undefined);
      this.failStart(session, err, false);
      return;
    }
    if (session.stopRequested) {
      await this.release(session);
      this.reset(session);
      return;
    }
    try {
      this.begin(session);
    } catch (err) {
      this.failStart(session, err);
    }
  }

  private begin(session: Session): void {
    const media = this.deps.createMediaRecorder();
    session.media = media;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    session.finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      this.detach(media);
      this.state = 'stopping';
      void this.complete(session);
    };
    media.ondataavailable = (event) => {
      if (event.data.size > 0) session.sink.write(event.data);
    };
    media.onstop = () => session.finish();
    media.onerror = (event) => {
      console.error('[Clubbox] MediaRecorder error:', event);
      this.deps.emit({ type: 'error', problem: 'recorder' });
      if (this.state === 'recording') this.halt(session);
    };
    session.armTimeout = () => {
      timer = setTimeout(() => {
        this.deps.emit({ type: 'error', problem: 'timeout' });
        session.finish();
      }, this.stopTimeoutMs);
    };
    media.start(250);
    session.startedAt = this.now();
    this.state = 'recording';
    this.deps.emit({ type: 'started', id: session.id, name: session.name });
  }

  private halt(session: Session): void {
    this.state = 'stopping';
    session.armTimeout();
    try {
      if (session.media && session.media.state !== 'inactive') session.media.stop();
    } catch (err) {
      console.error('[Clubbox] MediaRecorder stop failed:', err);
      session.finish();
    }
  }

  private async complete(session: Session): Promise<void> {
    const output = await this.release(session);
    this.reset(session, { type: 'stopped', id: session.id, name: session.name, output });
  }

  private async release(session: Session): Promise<RecordingOutput> {
    try {
      return await session.sink.close();
    } catch (err) {
      console.error('[Clubbox] closing the recording failed:', err);
      this.deps.emit({ type: 'error', problem: 'recorder' });
      return {};
    }
  }

  private failStart(session: Session, err: unknown, release = true): void {
    console.error('[Clubbox] MediaRecorder start failed:', err);
    if (session.media) this.detach(session.media);
    if (release) void this.release(session);
    this.reset(session, { type: 'error', problem: err instanceof RecordingStartError ? err.problem : 'start' });
  }

  private detach(media: MediaRecorder): void {
    media.ondataavailable = null;
    media.onstop = null;
    media.onerror = null;
  }

  private reset(session: Session, event?: RecordingEvent): void {
    if (this.session === session) {
      this.session = null;
      this.state = 'idle';
    }
    try {
      if (event) this.deps.emit(event);
    } catch (err) {
      console.error('[Clubbox] recording listener failed:', err);
    } finally {
      session.resolveDone();
    }
  }
}
