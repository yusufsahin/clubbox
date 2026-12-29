import assert from 'node:assert/strict';
import test from 'node:test';
import { PubNubRoomSource } from '../src/api/pubnubRoomSource.ts';
import { parseRealtimeMessage } from '../src/api/realtimeEvents.ts';
import type { CHChannelDetail } from '../src/api/types.ts';
import { applyLiveRoomTitle, showLiveReaction } from '../src/app/roomCtl.ts';
import { t } from '../src/i18n/index.ts';
import { FakePubNub } from '../features/support/fakePubnub.ts';
import { fakeApp } from './support/fakeApp.ts';

function live() {
  const ui = fakeApp();
  const room = { channel: 'abc123', topic: 'Old', users: [] } as unknown as CHChannelDetail;
  const unknown: string[][] = [];
  const source = new PubNubRoomSource({
    hub: new FakePubNub(),
    myUserId: 42,
    onTitleChange: (title) => applyLiveRoomTitle(ui.app, title),
    onReaction: (emoji, target, from) => showLiveReaction(ui.app, emoji, target, from),
    onUnknownMessage: ({ keys }) => unknown.push(keys),
  });
  Object.assign(ui.app, { currentChannel: room, renderTopBar: () => ui.renders.push('topbar') });
  source.setChannel({ ...room });
  const send = (raw: Record<string, unknown>) => source.handleMessage({ channel: 'abc123', ...raw });
  return { ...ui, send, unknown };
}

const reaction = (extra: Record<string, unknown>) => ({
  action: 'new_channel_reaction',
  message_id: 'r1',
  action_user_profile: { id: 7, name: 'Ali' },
  target_user_profile: { id: 8, name: 'Ayse' },
  message: 'Ali reacted',
  reaction: { id: 4, emoji: '👏' },
  ...extra,
});

test('set_channel_title updates the room title everywhere', () => {
  const r = live();
  r.send({ action: 'set_channel_title', title: 'New title', from_name: 'Mod', from_user_id: 1 });
  assert.equal(r.app.currentChannel?.topic, 'New title');
  assert.deepEqual(r.renders.sort(), ['cockpit', 'topbar']);
  r.send({ action: 'set_channel_title', title: 'New title' });
  assert.equal(r.renders.length, 2);
});

test('empty or foreign title changes are ignored', () => {
  const r = live();
  r.send({ action: 'set_channel_title', title: '  ' });
  r.send({ action: 'set_channel_title', title: 5 });
  r.send({ action: 'set_channel_title', title: 'Other', channel: 'zzz' });
  assert.equal(r.app.currentChannel?.topic, 'Old');
});

test('new_channel_reaction reads string, object and paid reactions', () => {
  const emoji = (value: unknown) => {
    const parsed = parseRealtimeMessage(reaction({ reaction: value }));
    return parsed.kind === 'channel_reaction' ? parsed.emoji : parsed.kind;
  };
  assert.equal(emoji('❤️'), '❤️');
  assert.equal(emoji({ id: 4, emoji: '👏' }), '👏');
  assert.equal(emoji({ id: 9, title: 'Rose', image_url: 'https://x' }), 'Rose');
});

test('a live reaction is shown once', () => {
  const r = live();
  r.send(reaction({}));
  r.send(reaction({}));
  assert.deepEqual(r.toasts, [{ message: t('liveReactionTo', { from: 'Ali', target: 'Ayse' }), icon: '👏' }]);
});

test('a reaction without a target names only the sender', () => {
  const r = live();
  r.send(reaction({ target_user_profile: null }));
  assert.deepEqual(r.messages(), [t('liveReaction', { from: 'Ali' })]);
});

test('my own echoed reaction is not shown again', () => {
  const r = live();
  r.send(reaction({ action_user_profile: { id: 42, name: 'Me' } }));
  assert.deepEqual(r.toasts, []);
});

test('an unreadable reaction is logged with its nested key names', () => {
  const r = live();
  r.send(reaction({ reaction: { glyph: 'x' } }));
  assert.deepEqual(r.toasts, []);
  assert.ok(r.unknown[0].includes('reaction.glyph'));
});
