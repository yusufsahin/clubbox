import assert from 'node:assert/strict';
import test from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { readRtcSnapshot } from '../src/audio/rtcStats.ts';
import { DEFAULT_SHORTCUTS } from '../src/shortcuts.ts';
import { markup } from '../src/ui/html.ts';
import { settingsView, type ConnectionStatusReadout } from '../src/ui/views/settings.ts';
import { audioHarness, joinAsSpeaker } from './support/audioHarness.ts';

const h = audioHarness();

const view = (extra: Partial<ConnectionStatusReadout>) => markup(settingsView(
  clubhouseClient.getConfig(), DEFAULT_SHORTCUTS, null, false, null, [], null, [], null,
  { webSession: true, realtimeKeys: true, pubnubConnected: true, agoraJoined: true, agoraDetail: '', extrasSending: false, ...extra },
));

test('missing or invalid values are unknown and a real zero stays', () => {
  const snap = readRtcSnapshot({ RTT: 0, SendBitrate: -1, RecvBitrate: NaN }, { 7: {} });
  assert.deepEqual(snap, {
    rtt: 0, sendBitrate: null, recvBitrate: null, duration: null,
    remotes: [{ uid: '7', packetLoss: null, delay: null }],
  });
  assert.deepEqual(readRtcSnapshot(null, null).remotes, []);
});

test('loss comes from the packet counters', () => {
  const snap = readRtcSnapshot({}, {
    1: { receivePackets: 98, receivePacketsLost: 2, packetLossRate: 0.5, end2EndDelay: 120 },
    2: { receivePackets: 50, receivePacketsLost: 0 },
    3: { receivePackets: 0, receivePacketsLost: 0 },
  });
  assert.deepEqual(snap.remotes.map((r) => r.packetLoss), [2, 0, null]);
});

test('bitrate is read from getRTCStats', async () => {
  await joinAsSpeaker();
  Object.assign((agoraVoice as any).client, {
    getRTCStats: () => ({ RTT: 40, Duration: 9, SendBitrate: 64000, RecvBitrate: 32000 }),
    getRemoteAudioStats: () => ({}),
  });
  assert.deepEqual(agoraVoice.getRtcSnapshot(), { rtt: 40, duration: 9, sendBitrate: 64000, recvBitrate: 32000, remotes: [] });
  (agoraVoice as any).client.getRTCStats = () => { throw new Error('x'); };
  assert.equal(agoraVoice.getRtcSnapshot()?.rtt, null);
});

test('the panel has its own flag and shows units', () => {
  const rtc = readRtcSnapshot({ SendBitrate: 64400, RecvBitrate: 0, Duration: 9 }, {
    7: { receivePackets: 98, receivePacketsLost: 2, end2EndDelay: 120 },
  });
  assert.ok(!view({ rtc, showRtcStats: false }).includes('data-rtc-stats'));
  const out = view({ rtc, showRtcStats: true });
  assert.ok(out.includes('data-rtc-stats'));
  assert.ok(out.includes('—'));
  assert.ok(out.includes('↑64 kbps ↓0 kbps'));
  assert.ok(out.includes('2%'));
  assert.ok(out.includes('120 ms'));
});

test('a later refresh keeps the stored values current', async () => {
  await joinAsSpeaker();
  const client = (agoraVoice as any).client;
  client.getRTCStats = () => ({ RTT: 10 });
  (globalThis as any).window.electronAPI = { connectionStatus: async () => ({}) };
  Object.assign(h.ui.app, { pubnubSource: { isConnected: () => true } });
  await h.ui.app.refreshConnectionStatus();
  client.getRTCStats = () => ({ RTT: 20 });
  await h.ui.app.refreshConnectionStatus();
  assert.equal(h.ui.app.connectionStatus?.showRtcStats, true);
  assert.equal(h.ui.app.connectionStatus?.rtc?.rtt, 20);
});
