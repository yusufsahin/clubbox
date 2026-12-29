import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { ClubhouseApiError } from '../src/api/client.ts';
import type { CHChannelDetail } from '../src/api/types.ts';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { FakeMediaTrack, internals } from './support/fakeAudio.ts';
import { deferred, room, roomHarness, settle } from './support/roomHarness.ts';

const h = roomHarness();

async function enter(id = 'a') {
  await h.app.joinRoom(id);
  await settle();
  assert.equal(agoraVoice.getIsJoined(), true);
  h.calls = [];
}

function holdJoins() {
  const held: Array<{ id: string; ok: () => void; fail: (err: unknown) => void }> = [];
  h.join = (id) => {
    const d = deferred<CHChannelDetail>();
    held.push({ id, ok: () => d.resolve(room(id)), fail: d.reject });
    return d.promise;
  };
  return held;
}

test('PubNub down starts one chat poller, owned by roomCtl', async () => {
  await enter();
  h.hub.simulateDisconnect();
  await settle();
  assert.equal(h.timersEvery(15_000).length, 1);
  assert.equal(h.count('chat'), 1);
  h.app.pollsPaused = true;
  h.app.stopChatPolling();
  h.hub.simulateDisconnect();
  assert.equal(h.timersEvery(15_000).length, 0);
  assert.equal(h.timersEvery(30_000).length, 1);
});

test('overlapping rejoins send one join_channel', async () => {
  await enter();
  await Promise.all([
    h.app.rejoinAgoraAfterDrop(true),
    h.app.renewAgoraToken(),
    h.app.handleLifecycleEvent({ action: 'resume' }),
    h.app.rejoinAgoraAfterDrop(false),
  ]);
  await settle();
  assert.equal(h.count('join:a'), 1);
  assert.equal(agoraVoice.getIsJoined(), true);
  await h.app.rejoinAgoraAfterDrop(true);
  assert.equal(h.count('join:a'), 2);
});

test('a fresh-token rejoin still runs after a plain rejoin', async () => {
  await enter();
  await Promise.all([h.app.rejoinAgoraAfterDrop(false), h.app.rejoinAgoraAfterDrop(true), h.app.rejoinAgoraAfterDrop(true)]);
  assert.equal(h.count('join:a'), 1);
  assert.equal(agoraVoice.getIsJoined(), true);
});

test('concurrent leaves share one exit', async () => {
  await enter();
  await Promise.all([
    h.app.leaveRoom({ silent: true }),
    h.app.handleLifecycleEvent({ action: 'close' }),
    h.app.releaseRoomLocally(),
  ]);
  assert.equal(h.count('leave:a'), 1);
  assert.equal(h.exits, 1);
  assert.equal(h.app.currentChannel, null);
});

test('a stale Agora join does not drop the next room', async () => {
  const client = h.sdk.sdk.createClient();
  const gate = deferred();
  const join = client.join;
  client.join = async (app: string, channel: string, token: string) => {
    if (channel === 'a') await gate.promise;
    return join(app, channel, token);
  };
  await h.app.joinRoom('a');
  await settle();
  const next = h.app.joinRoom('b');
  gate.resolve();
  await next;
  await settle();
  assert.equal(internals(agoraVoice).currentChannel, 'b');
  assert.equal(h.app.audioConnected, true);
});

test('A, B, A: the first A response does not leave A', async () => {
  const held = holdJoins();
  const all = [h.app.joinRoom('a'), h.app.joinRoom('b'), h.app.joinRoom('a')];
  held[2].ok();
  held[1].ok();
  held[0].ok();
  await Promise.all(all);
  await settle();
  assert.equal(h.app.currentChannel?.channel, 'a');
  assert.equal(h.count('leave:a'), 0);
  assert.equal(h.count('leave:b'), 1);
});

test('leaving while joining drops the late response', async () => {
  const held = holdJoins();
  const joining = h.app.joinRoom('a');
  await h.app.leaveRoom({ silent: true });
  held[0].ok();
  await joining;
  await settle();
  assert.equal(h.app.currentChannel, null);
  assert.equal(h.count('leave:a'), 1);
  assert.equal(h.timers.size, 0);
});

test('a late failure is ignored', async () => {
  const held = holdJoins();
  const first = h.app.joinRoom('a');
  const second = h.app.joinRoom('b');
  held[1].ok();
  await second;
  held[0].fail(new ClubhouseApiError(500, 'join_channel', 'late', 'network'));
  await first;
  assert.deepEqual(h.ui.apiErrors, []);
  assert.equal(h.app.currentChannel?.channel, 'b');
});

test('leaving during a rejoin keeps Agora closed', async () => {
  await enter();
  const held = holdJoins();
  const rejoin = h.app.rejoinAgoraAfterDrop(true);
  await settle();
  await h.app.leaveRoom({ silent: true });
  held[0].ok();
  await rejoin;
  assert.equal(agoraVoice.getIsJoined(), false);
  assert.equal(h.app.currentChannel, null);
});

test('late audio events during a leave are ignored', async () => {
  await enter();
  const gate = deferred();
  h.leave = () => gate.promise;
  const leaving = h.app.leaveRoom({ silent: true });
  await settle();
  await h.app.rejoinAgoraAfterDrop(true);
  await h.app.connectRoomAudio(h.app.roomSession.generation);
  assert.equal(h.count('join:a'), 0);
  assert.equal(agoraVoice.getIsJoined(), false);
  gate.resolve();
  await leaving;
});

test('an expired session releases the room', async () => {
  await enter();
  Object.assign(h.app, { stopActivityRefresh() {}, stopAdoptRetry() {}, guidelinesAccepted: () => false });
  h.app.handleAuthExpired();
  await settle();
  assert.equal(h.app.currentChannel, null);
  assert.equal(agoraVoice.getIsJoined(), false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.app.currentTab, 'login');
});

test('the host ending the room releases it without leave_channel', async () => {
  await enter();
  h.hub.emit({ action: 'end_channel', channel: 'a' });
  await settle();
  assert.equal(h.ended, 1);
  assert.equal(h.count('leave:a'), 0);
  assert.equal(h.app.currentChannel, null);
  assert.equal(agoraVoice.getIsJoined(), false);
});

test('100 joins and leaves return to the baseline', async () => {
  mock.method(console, 'error', () => {});
  for (let i = 0; i < 100; i += 1) {
    await h.app.joinRoom(`r${i}`);
    await new Promise((resolve) => setImmediate(resolve));
    audioEngine.addRemoteTrack(7, new FakeMediaTrack() as unknown as MediaStreamTrack);
    assert.equal(agoraVoice.getIsJoined(), true);
    assert.equal(h.timersEvery(30_000).length, 1);
    await h.app.leaveRoom({ silent: true });
  }
  assert.equal(h.timers.size, 0);
  assert.equal(internals(audioEngine).remoteNodes.size, 0);
  assert.equal(internals(agoraVoice).speakingTimer, null);
  assert.equal(h.hub.getLastSubscribe(), null);
});
