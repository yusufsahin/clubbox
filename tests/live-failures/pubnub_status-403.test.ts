import assert from 'node:assert/strict';
import test from 'node:test';
import fixture from './pubnub_status-403.json' with { type: 'json' };
import { ClubhouseApiClient } from '../../src/api/client.ts';
import { RealtimeRoomCoordinator } from '../../src/api/realtimeRoomCoordinator.ts';
import type { CHChannelDetail } from '../../src/api/types.ts';
import { FakePubNub } from '../../features/support/fakePubnub.ts';
import { FakeTransport } from '../../features/support/fakeTransport.ts';

/**
 * From api:triage. The live 403s (2026-12-24 … 12-29) came from non-production PubNub keys,
 * fixed in cd1f4ee (see electron/bundleCrawler.test.cjs). This pins the recovery behaviour.
 */
test('live failure pubnub_status 403 stops retrying and keeps the Agora session', async () => {
  assert.equal(fixture.error, 'auth');
  const transport = new FakeTransport();
  const hub = new FakePubNub();
  const client = new ClubhouseApiClient({ useSandbox: false, webSession: true, userId: 42, transport });
  const messages: string[] = [];
  const coordinator = new RealtimeRoomCoordinator({
    client, hub, myUserId: 42, callbacks: { onUiMessage: (message) => messages.push(message) },
  });
  await coordinator.enter({ channel: 'abc123', topic: 'Room', users: [], pubnub_token: 'first' } as unknown as CHChannelDetail);
  hub.simulateAuthFailureOnce();
  hub.simulateAuthFailureOnce();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(coordinator.reconnecting, true);
  assert.equal(messages.filter((m) => m === 'realtime-auth-refresh').length, 1);
  assert.equal(transport.requestsNamed('join_channel').length, 0);

  coordinator.rememberToken('second');
  assert.equal(hub.getLastSubscribe()?.token, 'second');
  coordinator.dispose();
});
