import assert from 'node:assert/strict';
import test from 'node:test';
import { cockpitBar } from '../src/ui/components/cockpitBar.ts';
import { icon } from '../src/ui/icons.ts';

const base = {
  muted: false,
  musicMode: false,
  recording: false,
  handRaised: false,
  handDisabled: false,
  canRaiseHand: false,
  showAudioRetry: false,
  isSpeaker: true,
  inRoom: true,
  roomTitle: 'Morning show',
  effects: [
    { id: 'applause', name: 'Applause', icon: '👏', hotkey: '1', type: 'synth' as const, synthType: 'applause' as const, volume: 1 },
  ],
  latestChat: '',
  unreadChat: 0,
  chatOpen: false,
  canChat: true,
  canClip: false,
  canRecord: true,
  recordHint: '',
  micVolume: 0.6,
  monitorEnabled: false,
  reactionsOpen: false,
  soundsOpen: false,
  canReact: true,
  canGifReact: false,
  overflowOpen: false,
  showMusicMute: true,
  musicMuted: false,
  soundpadVolume: 0.8,
  onStage: true,
};

test('studio cockpit keeps mic meter, hear myself and music mode', () => {
  const html = String(cockpitBar(base));
  assert.match(html, /id="mic-vol-slider"[^>]*value="0\.6"/);
  assert.match(html, /id="vu-meter-fill"/);
  assert.match(html, /data-action="toggle-monitor"/);
  assert.match(html, /data-action="toggle-music"/);
  assert.match(html, /data-action="toggle-sounds"/);
  assert.doesNotMatch(html, /data-action="play-sound"/);
  assert.match(html, /data-action="toggle-music-mute"/);
  assert.notEqual(String(icon('music')), String(icon('headphones')));
  assert.notEqual(String(icon('pads')), String(icon('speaker')));
  assert.notEqual(String(icon('speakerOff')), String(icon('speaker')));
  const mutedMusic = String(cockpitBar({ ...base, musicMuted: true }));
  assert.match(mutedMusic, /toggle-music-mute[\s\S]*is-muted|class="toggle-state-btn[\s\S]*is-muted[\s\S]*toggle-music-mute/);
});

test('room title returns to the stage and RH-15 items stay labeled', () => {
  const html = String(cockpitBar({ ...base, canRaiseHand: true, isSpeaker: false }));
  assert.match(html, /data-room-bar-item="title"[^>]*data-action="nav"|data-action="nav"[^>]*data-room-bar-item="title"/);
  assert.match(html, /data-tab="stage"/);
  assert.doesNotMatch(html, /class="room-bar-back"/);
  for (const item of ['mic', 'hand', 'reactions', 'sounds', 'record', 'chat', 'details', 'leave']) {
    assert.match(html, new RegExp(`data-room-bar-item="${item}"`));
  }
});

test('title shows a back-to-room affordance when not on stage', () => {
  const html = String(cockpitBar({ ...base, onStage: false }));
  assert.match(html, /room-bar-title is-away|is-away/);
  assert.match(html, /class="room-bar-back"/);
  assert.match(html, /data-action="nav"/);
  assert.match(html, /data-tab="stage"/);
});

test('chat shows unread badge and sounds slider uses engine volume', () => {
  const html = String(cockpitBar({
    ...base,
    unreadChat: 3,
    soundsOpen: true,
    soundpadVolume: 0.4,
  }));
  assert.match(html, /class="room-bar-badge">3</);
  assert.match(html, /id="soundpad-vol-slider"[^>]*value="0\.4"/);
  assert.match(html, /data-action="play-sound" data-fx-id="applause"/);
});

test('narrow layout folds clip/record/chat into a more menu', () => {
  const closed = String(cockpitBar(base));
  assert.match(closed, /room-bar-foldable/);
  assert.match(closed, /data-action="toggle-room-bar-more"/);
  assert.doesNotMatch(closed, /data-room-bar-overflow/);
  const open = String(cockpitBar({ ...base, overflowOpen: true, latestChat: 'hi' }));
  assert.match(open, /data-room-bar-overflow/);
  assert.match(open, /data-action="save-clip"/);
  assert.match(open, /data-action="toggle-record"/);
  assert.match(open, /data-action="toggle-chat"/);
});
