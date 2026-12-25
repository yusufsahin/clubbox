import assert from 'node:assert/strict';
import test from 'node:test';
import { ClubhouseApiClient } from '../src/api/client.ts';
import { FakeTransport } from '../features/support/fakeTransport.ts';

test('join_channel maps is_invited_as_speaker onto is_invited_to_speak', async () => {
  const transport = new FakeTransport();
  transport.setFixture('join_channel', {
    success: true,
    channel: 'abc123',
    topic: 'Tech Talk',
    token: 'agora_rtc_token_fixture',
    pubnub_token: 'pubnub_token_fixture',
    pubnub_origin: 'clubhouse.pubnubapi.com',
    users: [
      {
        user_id: '42',
        name: 'Me',
        username: 'me',
        is_speaker: false,
        is_moderator: false,
        is_invited_as_speaker: true,
      },
    ],
    num_speakers: 0,
    num_all: 1,
  });
  const client = new ClubhouseApiClient({
    useSandbox: false,
    webSession: true,
    userId: 42,
    transport,
  });
  const joined = await client.joinChannel('abc123');
  const mine = joined.users.find((user) => user.user_id === 42);
  assert.equal(mine?.is_invited_to_speak, true);
});
