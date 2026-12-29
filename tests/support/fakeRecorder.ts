/** MediaRecorder stand-in: data and stop events arrive asynchronously, as in Chromium. */
export class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static failStart = false;
  static holdStop = false;
  state: 'inactive' | 'recording' = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;

  constructor(public stream: unknown) { FakeMediaRecorder.instances.push(this); }

  static install() {
    FakeMediaRecorder.instances = [];
    FakeMediaRecorder.failStart = false;
    FakeMediaRecorder.holdStop = false;
    (globalThis as Record<string, unknown>).MediaRecorder = FakeMediaRecorder;
  }
  static last() { return FakeMediaRecorder.instances[FakeMediaRecorder.instances.length - 1]; }

  start() {
    if (FakeMediaRecorder.failStart) throw new Error('start failed');
    this.state = 'recording';
  }
  emit(data: BlobPart = 'audio') { this.ondataavailable?.({ data: new Blob([data]) }); }
  stop() {
    this.state = 'inactive';
    if (!FakeMediaRecorder.holdStop) setTimeout(() => this.finish(), 0);
  }
  finish() {
    this.emit('tail');
    this.onstop?.();
  }
}
