import assert from 'node:assert/strict';
import test from 'node:test';
import { ClubhouseApiClient } from '../src/api/client.ts';
import { RealtimeRoomCoordinator } from '../src/api/realtimeRoomCoordinator.ts';
import { FakePubNub } from '../features/support/fakePubnub.ts';
import { FakeTransport } from '../features/support/fakeTransport.ts';
import type { CHChannelDetail } from '../src/api/types.ts';

function room(token = 'room_pubnub_token'): CHChannelDetail {
  return {
    channel: 'abc123',
    channel_id: 'abc123',
    topic: 'Test',
    users: [{ user_id: 42, name: 'Me', username: 'me', photo_url: null, is_speaker: false }],
    num_speakers: 0,
    num_all: 1,
    pubnub_token: token,
    pubnub_origin: 'clubhouse.pubnubapi.com',
  };
}

function harness(options?: { userId?: number | null; myUserId?: number }) {
  const transport = new FakeTransport();
  const hub = new FakePubNub();
  const client = new ClubhouseApiClient({
    useSandbox: false,
    webSession: true,
    userId: options?.userId === undefined ? 42 : options.userId,
    transport,
  });
  const coordinator = new RealtimeRoomCoordinator({
    client,
    hub,
    myUserId: options?.myUserId ?? 0,
  });
  return { transport, hub, client, coordinator };
}

test('subscribe uses the signed-in user id even if the coordinator started at 0', async () => {
  const { hub, coordinator } = harness({ userId: 42, myUserId: 0 });
  await coordinator.enter(room());
  const last = hub.getLastSubscribe();
  assert.equal(last?.uuid, '42');
  assert.deepEqual(last?.channels, ['users.42', 'channel_user.abc123.42', 'channel_all.abc123']);
  coordinator.stop();
});

test('PubNub auth recovery keeps the room token and does not switch to the me token', async () => {
  const { transport, hub, coordinator } = harness({ userId: 42, myUserId: 42 });
  transport.setFixture('me', {
    success: true,
    user_profile: { user_id: 42, name: 'Me', username: 'me', photo_url: null },
    pubnub_token: 'account_pubnub_token',
    pubnub_origin: 'clubhouse.pubnubapi.com',
  });
  transport.setFixture('join_channel', {
    success: true,
    channel: 'abc123',
    topic: 'Test',
    token: 'agora_rtc_token_fixture',
    pubnub_token: 'fresh_room_pubnub_token',
    pubnub_origin: 'clubhouse.pubnubapi.com',
    users: [{ user_id: 42, name: 'Me', username: 'me', is_speaker: false }],
    num_speakers: 0,
    num_all: 1,
  });
  await coordinator.enter(room('room_pubnub_token'));
  hub.simulateAuthFailureOnce();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const last = hub.getLastSubscribe();
  assert.equal(last?.token, 'fresh_room_pubnub_token');
  assert.notEqual(last?.token, 'account_pubnub_token');
  coordinator.stop();
});

test('PubNub auth recovery applies the rejoined invite flag', async () => {
  const transport = new FakeTransport();
  const hub = new FakePubNub();
  const client = new ClubhouseApiClient({
    useSandbox: false,
    webSession: true,
    userId: 42,
    transport,
  });
  const coordinator = new RealtimeRoomCoordinator({
    client,
    hub,
    myUserId: 42,
  });
  transport.setFixture('join_channel', {
    success: true,
    channel: 'abc123',
    topic: 'Test',
    token: 'agora_rtc_token_fixture',
    pubnub_token: 'fresh_room_pubnub_token',
    pubnub_origin: 'clubhouse.pubnubapi.com',
    users: [{
      user_id: 42,
      name: 'Me',
      username: 'me',
      is_speaker: false,
      is_invited_as_speaker: true,
    }],
    num_speakers: 0,
    num_all: 1,
  });
  await coordinator.enter(room('room_pubnub_token'));
  hub.simulateAuthFailureOnce();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const mine = coordinator.channel?.users.find((user) => user.user_id === 42);
  assert.equal(mine?.is_invited_to_speak, true);
  coordinator.stop();
});

