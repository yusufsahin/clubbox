import assert from 'node:assert/strict';
import test from 'node:test';
import { SandboxBackend } from '../src/api/sandboxTransport.ts';
import { INITIAL_MOCK_CHANNELS, MOCK_ME } from '../src/api/sandboxData.ts';
import type { CHChannelDetail, CHUser } from '../src/api/types.ts';
import { cockpitBar, type CockpitState } from '../src/ui/components/cockpitBar.ts';
import { stageColumn, type StageState } from '../src/ui/views/stage.ts';
import { enterSurface } from '../src/ui/viewMotion.ts';
import { setLanguage } from '../src/i18n/index.ts';

const channelId = INITIAL_MOCK_CHANNELS[1].channel;
const handBody = (raised: boolean) => ({ channel: channelId, raise_hands: raised, unraise_hands: !raised });
const snapshot = (backend: SandboxBackend) => backend.handleRequest<CHChannelDetail>('get_channel', { channel: channelId });
const mine = (channel: CHChannelDetail) => channel.users.find(user => user.user_id === MOCK_ME.user_id);

test('sandbox hand raise and lower survive room snapshots and leave', async () => {
  const backend = new SandboxBackend();
  const joined = await backend.handleRequest<CHChannelDetail>('join_channel', { channel: channelId });
  assert.equal(mine(joined)?.is_speaker, false);
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: true });
  assert.equal(backend.isHandRaised(), true);
  assert.equal(mine(await snapshot(backend))?.is_hand_raised, true);
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(false)), { success: true });
  assert.equal(mine(await snapshot(backend))?.is_hand_raised, false);
  await backend.handleRequest('audience_reply', handBody(true));
  await backend.handleRequest('leave_channel', { channel: channelId });
  assert.equal(backend.isHandRaised(), false);
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: false });
});

test('sandbox rejects raising in a closed hand queue, supports lowering and clears on promotion', async () => {
  const backend = new SandboxBackend();
  await backend.handleRequest('join_channel', { channel: channelId });
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: true });
  await backend.handleRequest('change_handraise_settings', { channel: channelId, is_enabled: false });
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(false)), { success: true });
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: false });
  await backend.handleRequest('change_handraise_settings', { channel: channelId, is_enabled: true });
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: true });
  await backend.handleRequest('become_speaker', { channel: channelId });
  assert.equal(backend.isHandRaised(), false);
  assert.equal(mine(await snapshot(backend))?.is_hand_raised, false);
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: false });
});

test('declining a demo invitation restores the listener hand action', async () => {
  const backend = new SandboxBackend();
  await backend.handleRequest('join_channel', { channel: channelId });
  assert.equal(mine(await snapshot(backend))?.is_invited_to_speak, true);
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: false });
  assert.deepEqual(await backend.handleRequest('reject_speaker_invite', { channel: channelId, user_id: MOCK_ME.user_id }), { success: true });
  assert.equal(mine(await snapshot(backend))?.is_invited_to_speak, false);
  assert.deepEqual(await backend.handleRequest('audience_reply', handBody(true)), { success: true });
});

function fixture(raised = false): StageState {
  const me = { ...MOCK_ME, is_moderator: false, is_speaker: false, is_hand_raised: raised };
  const users: CHUser[] = [
    { ...me, user_id: 11, name: 'Speaker', is_speaker: true, is_hand_raised: false },
    { ...me, user_id: 12, name: 'Moderator', is_moderator: true, is_speaker: true, is_hand_raised: false },
    { ...me, user_id: 13, name: 'Friend', follow_status: 'following', follows_me: true, is_hand_raised: false },
    me,
  ];
  return { channel: { users } as CHChannelDetail, me, audienceSearch: '', handRequest: { available: true, disabled: false, raised, pending: false } } as StageState;
}

test('stage renders moderator first, speaker next, queue before audience and single self card', () => {
  setLanguage('tr');
  try {
    const markup = String(stageColumn(fixture(true)));
    assert.ok(markup.indexOf('data-stage-group="moderators"') < markup.indexOf('data-stage-group="speakers"'));
    assert.ok(markup.indexOf('data-stage-group="raised"') < markup.indexOf('data-stage-group="friends"'));
    assert.equal((markup.match(new RegExp(`data-action="open-profile" data-user-id="${MOCK_ME.user_id}"`, 'g')) ?? []).length, 1);
    assert.match(markup, /data-action="toggle-stage-hand" aria-pressed="true"/);
    assert.match(markup, /El indir/);
    assert.match(markup, /data-stage-group="friends"/);
    assert.match(markup, /id="audience-search"/);
  } finally { setLanguage('en'); }
});

test('hand actions reflect unavailable, pending and disabled states without faking success', () => {
  const state = fixture();
  const base = state.handRequest!;
  assert.match(String(stageColumn(state)), /data-action="toggle-stage-hand" aria-pressed="false"/);
  assert.doesNotMatch(String(stageColumn({ ...state, handRequest: { ...base, available: false } })), /data-action="toggle-stage-hand"/);
  assert.match(String(stageColumn({ ...state, handRequest: { ...base, pending: true } })), /data-action="toggle-stage-hand"[^>]+aria-busy="true"[^>]+disabled/);
  assert.match(String(stageColumn({ ...state, handRequest: { ...base, disabled: true } })), /data-action="toggle-stage-hand"[^>]+disabled/);
  assert.doesNotMatch(String(stageColumn({ ...state, handRequest: { ...base, raised: true, disabled: true } })), /data-action="toggle-stage-hand"[^>]+disabled/);
});

test('surface motion is interruptible and honors reduced motion', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let reduced = false;
  let starts = 0, cancels = 0;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { matchMedia: () => ({ matches: reduced }) } });
  const element = { animate() { starts++; return { cancel() { cancels++; }, onfinish: null, oncancel: null }; } } as unknown as HTMLElement;
  try {
    enterSurface(element); enterSurface(element);
    assert.equal(starts, 2); assert.equal(cancels, 1);
    reduced = true; enterSurface(element);
    assert.equal(starts, 2); assert.equal(cancels, 2);
  } finally { if (previous) Object.defineProperty(globalThis, 'window', previous); else Reflect.deleteProperty(globalThis, 'window'); }
});


test('room dock exposes translated hand action and preserves its control identity', () => {
  const state: CockpitState = {
    muted: true, musicMode: false, recording: false, handRaised: false,
    handDisabled: false, canRaiseHand: true, showAudioRetry: false,
    isSpeaker: false, inRoom: true, roomTitle: 'Test room', effects: [],
    latestChat: '', unreadChat: 0, chatOpen: false, canChat: true,
    canClip: true, canRecord: true, recordHint: '', micVolume: 0.8,
    monitorEnabled: false, reactionsOpen: false, soundsOpen: false,
    canReact: true, canGifReact: true, overflowOpen: false,
    showMusicMute: false, musicMuted: false, soundpadVolume: 0.8, onStage: true,
  };
  try {
    for (const [lang, raise, lower, pending] of [
      ['en', 'Raise Hand', 'Lower hand', 'Sending request…'],
      ['tr', 'El kaldır', 'El indir', 'İstek gönderiliyor…'],
    ] as const) {
      setLanguage(lang);
      for (const [overrides, label, pressed, busy] of [
        [{}, raise, false, false],
        [{ handRaised: true }, lower, true, false],
        [{ handPending: true }, pending, false, true],
      ] as const) {
        const rendered = String(cockpitBar({ ...state, ...overrides }));
        const button = rendered.match(/<button[^>]*id="hand-btn"[^>]*>/)?.[0];
        assert.ok(button, 'hand control must exist');
        assert.ok(button.includes('data-action="toggle-hand"'));
        assert.ok(button.includes('data-room-bar-item="hand"'));
        assert.ok(button.includes(`aria-label="${label}"`));
        assert.ok(button.includes(`aria-pressed="${pressed}"`));
        assert.ok(button.includes(`aria-busy="${busy}"`));
        assert.ok(rendered.includes(`<span class="room-hand-label">${label}</span>`));
        assert.equal(/\sdisabled(?:\s|>)/.test(button), busy);
        const order = [...rendered.matchAll(/data-room-bar-item="([^"]+)"/g)].map(match => match[1]);
        assert.deepEqual(order.filter(item => item !== 'overflow'), [
          'title', 'mic', 'hand', 'reactions', 'sounds', 'record', 'chat', 'details', 'leave',
        ]);
      }
    }
  } finally { setLanguage('en'); }
});
