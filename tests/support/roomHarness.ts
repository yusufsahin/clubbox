import { afterEach, beforeEach, mock } from 'node:test';
import { clubhouseClient } from '../../src/api/client.ts';
import { emptyRoomSession } from '../../src/api/guards.ts';
import { PubNubRoomSource } from '../../src/api/pubnubRoomSource.ts';
import type { CHChannelDetail } from '../../src/api/types.ts';
import type { ClubboxApp } from '../../src/app/clubboxApp.ts';
import { isMeSpeaker } from '../../src/app/roomCtl.ts';
import { FakePubNub } from '../../features/support/fakePubnub.ts';
import { audioHarness } from './audioHarness.ts';

export const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

export function room(id: string, extra: Partial<CHChannelDetail> = {}): CHChannelDetail {
  return {
    channel: id,
    channel_id: id,
    topic: `Room ${id}`,
    token: `tok-${id}`,
    pubnub_token: `pn-${id}`,
    is_replay_enabled: true,
    users: [{ user_id: 42, name: 'Me', username: 'me', photo_url: null, is_speaker: false }],
    num_all: 1,
    num_speakers: 0,
    ...extra,
  } as CHChannelDetail;
}

/** Real roomCtl, PubNubRoomSource and AgoraVoiceEngine with fake transports and counted timers. */
export function roomHarness() {
  const base = audioHarness();
  const h = {
    get ui() { return base.ui; },
    get sdk() { return base.sdk; },
    app: null as unknown as ClubboxApp,
    hub: new FakePubNub(),
    timers: new Map<number, { fn: () => void; ms: number }>(),
    calls: [] as string[],
    exits: 0,
    ended: 0,
    join: (async (id: string) => room(id)) as (id: string) => Promise<CHChannelDetail>,
    leave: (async () => {}) as (id: string) => Promise<void>,
    count(call: string) { return h.calls.filter((entry) => entry === call).length; },
    timersEvery(ms: number) { return [...h.timers.values()].filter((timer) => timer.ms === ms); },
  };

  beforeEach(() => {
    let seq = 0;
    h.timers.clear();
    h.calls = [];
    h.exits = 0;
    h.ended = 0;
    h.join = async (id) => room(id);
    h.leave = async () => {};
    const g = globalThis as Record<string, any>;
    const clear = g.clearInterval;
    g.window.setInterval = (fn: () => void, ms: number) => { h.timers.set(++seq, { fn, ms }); return seq; };
    g.window.clearInterval = (id: number) => { h.timers.delete(id); };
    g.window.confirm = () => true;
    mock.method(globalThis, 'clearInterval', (id: any) => {
      if (typeof id === 'number') h.timers.delete(id);
      else clear(id);
    });
    mock.method(clubhouseClient, 'getCurrentUserId', () => 42);
    mock.method(clubhouseClient, 'supports', (name: string) => name !== 'get_channel');
    mock.method(clubhouseClient, 'evidence', () => 'observed');
    mock.method(clubhouseClient, 'getChannelMessages', async () => { h.calls.push('chat'); return { messages: [] }; });
    mock.method(clubhouseClient, 'activePing', async (id: string) => { h.calls.push(`ping:${id}`); return {}; });
    mock.method(clubhouseClient, 'joinChannel', (id: string) => { h.calls.push(`join:${id}`); return h.join(id); });
    mock.method(clubhouseClient, 'leaveChannel', async (id: string) => {
      h.calls.push(`leave:${id}`);
      await h.leave(id);
      return { success: true };
    });
    mock.method(clubhouseClient, 'updateConfig', async () => {});
    base.sdk.onCall = (call) => { h.calls.push(call); };

    h.hub = new FakePubNub();
    h.app = base.ui.app;
    const afterRoomExit = h.app.afterRoomExit;
    Object.assign(h.app, {
      me: { user_id: 42 },
      currentChannel: null,
      currentTab: 'explore',
      channelsList: [],
      chatMessages: [],
      chatOpen: true,
      viewStack: [],
      pollsPaused: false,
      roomSession: emptyRoomSession(),
      joinInFlight: false,
      joiningChannelId: '',
      acceptingInvite: false,
      agoraRoleSyncing: false,
      agoraPromoteFailures: 0,
      isMeSpeaker,
      allowAction: () => true,
      pushCurrentView() {},
      renderChat() {},
      renderSidebar() {},
      closeProfileDrawer() {},
      syncSelectedProfileFromRoom() {},
      refreshConnectionStatus: async () => {},
      reloadChannels: async () => {},
      afterRoomExit(...args: Parameters<ClubboxApp['afterRoomExit']>) {
        h.exits += 1;
        afterRoomExit.apply(h.app, args);
      },
      pubnubSource: new PubNubRoomSource({
        hub: h.hub,
        myUserId: 42,
        onReconnecting: () => h.app.syncChatPolling(),
        onRoomEnded: () => {
          h.ended += 1;
          void h.app.releaseRoomLocally({ skipServer: true }).then(() => h.app.afterRoomExit(true, false, true));
        },
      }),
    });
    h.app.pubnubSource.onUpdate((detail) => h.app.applyRoomUpdate(detail));
  });

  afterEach(async () => {
    h.leave = async () => {};
    await h.app.releaseRoomLocally({ skipServer: true });
  });
  return h;
}
