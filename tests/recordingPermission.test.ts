import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { t } from '../src/i18n/index.ts';
import { FakeMediaRecorder } from './support/fakeRecorder.ts';
import { deferred, room, roomHarness, settle } from './support/roomHarness.ts';

const h = roomHarness();

beforeEach(async () => {
  FakeMediaRecorder.install();
  clubhouseClient.getConfig().allowLocalRecording = true;
  await h.app.joinRoom('a');
  await settle();
});
afterEach(async () => {
  await audioEngine.stopRecording();
  await settle();
});

async function record() {
  h.app.toggleRecording();
  await settle();
  assert.equal(audioEngine.getIsRecording(), true);
}

test('turning replays off stops the recording and says so', async () => {
  await record();
  h.app.applyRoomUpdate(room('a'));
  assert.equal(FakeMediaRecorder.last().state, 'recording');
  h.app.applyRoomUpdate(room('a', { is_replay_enabled: false }));
  await settle(20);
  assert.equal(audioEngine.getIsRecording(), false);
  assert.ok(h.ui.messages().includes(t('recordingRevoked')));
});

test('turning local recording off in Settings stops the recording', async () => {
  await record();
  const g = globalThis as Record<string, any>;
  g.document.documentElement = { dataset: {}, setAttribute() {}, removeAttribute() {}, style: {} };
  g.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.assign(h.app, { guidelinesAccepted: () => true, updateModeBadge() {} });
  (clubhouseClient.updateConfig as any).mock.mockImplementation(async (next: object) => {
    Object.assign(clubhouseClient.getConfig(), next);
  });
  await h.app.saveSettings();
  await settle(20);
  assert.equal(audioEngine.getIsRecording(), false);
  assert.ok(h.ui.messages().includes(t('recordingRevoked')));
});

test('no new recording starts while leaving', async () => {
  const gate = deferred();
  h.leave = () => gate.promise;
  const leaving = h.app.leaveRoom({ silent: true });
  await settle();
  h.app.toggleRecording();
  await settle();
  assert.equal(FakeMediaRecorder.instances.length, 0);
  gate.resolve();
  await leaving;
});

function fakeStems() {
  const stops: string[] = [];
  Object.assign(audioEngine, { stemCapture: { stop: (status: string) => { stops.push(status); Object.assign(audioEngine, { stemCapture: null }); } } });
  return stops;
}

test('separate stems are discarded when permission is revoked', () => {
  const stops = fakeStems();
  h.app.applyRoomUpdate(room('a'));
  assert.deepEqual(stops, []);
  h.app.toggleRecording();
  assert.equal(FakeMediaRecorder.instances.length, 0);
  assert.ok(h.ui.messages().includes(t('proStemRecording')));
  h.app.applyRoomUpdate(room('a', { is_replay_enabled: false }));
  assert.deepEqual(stops, ['revoked']);
});

test('separate stems are discarded on leave and on suspend', async () => {
  const suspended = fakeStems();
  await h.app.handleLifecycleEvent({ action: 'suspend' });
  assert.deepEqual(suspended, ['revoked']);
  const left = fakeStems();
  await h.app.leaveRoom({ silent: true });
  assert.deepEqual(left, ['revoked']);
});
