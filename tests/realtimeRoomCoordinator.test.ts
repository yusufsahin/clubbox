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

test('a PubNub auth failure never calls join_channel, which would kick the Agora session', async () => {
  const { transport, hub, client } = harness({ userId: 42, myUserId: 42 });
  const messages: string[] = [];
  const coordinator = new RealtimeRoomCoordinator({
    client,
    hub,
    myUserId: 42,
    callbacks: { onUiMessage: (message) => messages.push(message) },
  });
  await coordinator.enter(room('room_pubnub_token'));
  hub.simulateAuthFailureOnce();
  hub.simulateAuthFailureOnce();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(transport.requestsNamed('join_channel').length, 0);
  assert.equal(hub.getLastSubscribe()?.token, 'room_pubnub_token');
  assert.deepEqual(messages, ['realtime-auth-refresh']);
  coordinator.stop();
});

test('a PubNub auth failure retries once with a newer room token from become_speaker', async () => {
  const { transport, hub, coordinator } = harness({ userId: 42, myUserId: 42 });
  await coordinator.enter(room('room_pubnub_token'));
  coordinator.rememberToken('speaker_pubnub_token');
  assert.equal(hub.getLastSubscribe()?.token, 'room_pubnub_token', 'a working subscription is kept');
  hub.simulateAuthFailureOnce();
  assert.equal(hub.getLastSubscribe()?.token, 'speaker_pubnub_token');
  hub.simulateAuthFailureOnce();
  assert.equal(hub.subscriptions.length, 2);
  assert.equal(transport.requestsNamed('join_channel').length, 0);
  coordinator.stop();
});

test('a repeated join_channel event for me keeps my role', async () => {
  const { hub, coordinator } = harness({ userId: 42, myUserId: 42 });
  const detail = room();
  detail.users[0].is_speaker = true;
  await coordinator.enter(detail);
  hub.emit({ action: 'join_channel', channel: 'abc123', user_profile: { user_id: 42, name: 'Me', is_speaker: false } });
  assert.equal(coordinator.channel?.users[0].is_speaker, true);
  coordinator.stop();
});

test('new_channel_message reaches the room chat', async () => {
  const { hub, coordinator } = harness({ userId: 42, myUserId: 42 });
  await coordinator.enter(room());
  hub.emit({ action: 'new_channel_message', channel: 'abc123', message_id: 'm1', from_user_id: 7, from_name: 'Ali', message: 'hi' });
  assert.deepEqual(coordinator.chatMessages.map((m) => [m.id, m.message]), [['m1', 'hi']]);
  coordinator.stop();
});
