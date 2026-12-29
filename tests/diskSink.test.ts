import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { setupDiskRecording } from '../src/app/studioCtl.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { DiskSink, type DiskSinkApi } from '../src/audio/diskSink.ts';
import { Recorder, type RecordingEvent } from '../src/audio/recorder.ts';
import { t } from '../src/i18n/index.ts';
import { FakeMediaRecorder } from './support/fakeRecorder.ts';
import { deferred, roomHarness, settle } from './support/roomHarness.ts';

const h = roomHarness();
let events: RecordingEvent[];
let log: string[];
let stored: number;
let api: DiskSinkApi & Record<string, any>;

beforeEach(() => {
  FakeMediaRecorder.install();
  events = [];
  log = [];
  stored = 0;
  let expected = 0;
  api = {
    recordingStart: async (name) => { expected = 0; log.push('start'); return { ok: true, id: 'r1', name }; },
    recordingAppend: async (_id, seq, chunk) => {
      assert.equal(seq, expected++);
      assert.ok(chunk.byteLength <= 1024 * 1024);
      stored += chunk.byteLength;
      return { ok: true };
    },
    recordingChapters: async (_id, text) => { log.push(`chapters:${text}`); return { ok: true }; },
    recordingFinish: async () => { log.push('finish'); return { ok: true, name: 'saved.webm' }; },
  };
});

async function record() {
  const r = new Recorder({
    createMediaRecorder: () => new FakeMediaRecorder(null) as unknown as MediaRecorder,
    createSink: (onFailure) => new DiskSink(api, onFailure),
    emit: (event) => events.push(event),
  });
  r.start('clubbox-recording-a-20261229-1930.webm');
  await settle();
  return r;
}
const problems = () => events.flatMap((e) => (e.type === 'error' ? [e.problem] : []));

test('hours of chunks stream to disk in order', async () => {
  const r = await record();
  const chunk = new Blob([new Uint8Array(4096)]);
  for (let i = 0; i < 2000; i++) {
    FakeMediaRecorder.last().emit(chunk);
    if (i % 100 === 99) await settle(20);
  }
  FakeMediaRecorder.last().emit(new Uint8Array(2.5 * 1024 * 1024));
  await r.stop();
  assert.equal(stored, 2000 * 4096 + 2.5 * 1024 * 1024 + 4);
  assert.deepEqual(problems(), []);
  const last = events[events.length - 1];
  assert.ok(last.type === 'stopped');
  assert.deepEqual(last.output, { savedName: 'saved.webm' });
});

test('a write error stops the recording and keeps the file', async () => {
  api.recordingAppend = async () => ({ ok: false, reason: 'write-failed' });
  const r = await record();
  FakeMediaRecorder.last().emit();
  FakeMediaRecorder.last().emit();
  await settle(30);
  assert.equal(r.state, 'idle');
  assert.deepEqual(problems(), ['write']);
  assert.equal(log[log.length - 1], 'finish');
});

test('more than 8 MB waiting stops the recording', async () => {
  const gate = deferred();
  const append = api.recordingAppend;
  api.recordingAppend = async (...args) => { await gate.promise; return append(...args); };
  const r = await record();
  const mb = new Blob([new Uint8Array(1024 * 1024)]);
  for (let i = 0; i < 9; i++) FakeMediaRecorder.last().emit(mb);
  assert.equal(r.state, 'stopping');
  gate.resolve();
  await r.stop();
  assert.deepEqual(problems(), ['write']);
  assert.equal(stored, 8 * 1024 * 1024);
});

test('an unwritable folder has its own error', async () => {
  api.recordingStart = async () => ({ ok: false, reason: 'unwritable' });
  const r = await record();
  assert.equal(r.state, 'idle');
  assert.deepEqual(problems(), ['storage']);
});

test('in the desktop app chapters are written at once and quitting waits for the file', async () => {
  (globalThis as any).window.electronAPI = api;
  clubhouseClient.getConfig().allowLocalRecording = true;
  await h.app.joinRoom('a');
  await settle();
  setupDiskRecording(h.app);
  const off = audioEngine.onRecordingEvent((event) => h.app.handleRecordingEvent(event));
  try {
    h.app.toggleRecording();
    await settle();
    assert.match(log[1], /^chapters:.*Intro/s);
    audioEngine.saveRecordingChapters('later');
    FakeMediaRecorder.last().emit();
    const gate = deferred();
    h.leave = () => gate.promise;
    const quitting = h.app.handleLifecycleEvent({ action: 'close' });
    await settle(30);
    gate.resolve();
    assert.deepEqual(log.slice(-2), ['chapters:later', 'finish']);
    await quitting;
    assert.ok(h.ui.messages().includes(t('recordingSavedToDisk')));
  } finally {
    off();
    audioEngine.setRecordingSink(null);
    delete (globalThis as any).window.electronAPI;
  }
});
