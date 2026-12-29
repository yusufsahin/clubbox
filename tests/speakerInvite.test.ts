import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pendingSpeakerInvite } from '../src/api/speakerInvite.ts';
import { cockpitBar } from '../src/ui/components/cockpitBar.ts';

function source(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8');
}

function exportedFn(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}`);
  const startSync = src.indexOf(`export function ${name}`);
  const from = start >= 0 ? start : startSync;
  assert.ok(from >= 0, `missing ${name}`);
  const next = src.indexOf('\nexport ', from + 1);
  return src.slice(from, next >= 0 ? next : src.length);
}

test('pending invite is detected from the join snapshot even when ids are strings', () => {
  assert.equal(pendingSpeakerInvite([
    { user_id: 42, is_invited_to_speak: true, is_speaker: false },
  ], '42'), true);
  assert.equal(pendingSpeakerInvite([
    { user_id: 42, is_invited_to_speak: true, is_speaker: true },
  ], 42), false);
  assert.equal(pendingSpeakerInvite([
    { user_id: 7, is_invited_to_speak: true, is_speaker: false },
  ], 42), false);
});

test('room bar keeps Accept after the invite overlay is missed', () => {
  const html = String(cockpitBar({
    muted: true,
    musicMode: false,
    recording: false,
    handRaised: true,
    handDisabled: false,
    canRaiseHand: true,
    showAudioRetry: false,
    isSpeaker: false,
    inRoom: true,
    roomTitle: 'Morning show',
    effects: [],
    latestChat: '',
    unreadChat: 0,
    chatOpen: false,
    canChat: true,
    canClip: false,
    canRecord: false,
    recordHint: '',
    micVolume: 0.6,
    monitorEnabled: false,
    reactionsOpen: false,
    soundsOpen: false,
    canReact: false,
    canGifReact: false,
    overflowOpen: false,
    showMusicMute: false,
    musicMuted: false,
    soundpadVolume: 0.8,
    onStage: true,
    invitePending: true,
  }));
  assert.match(html, /data-action="accept-invite"/);
  assert.doesNotMatch(html, /data-action="toggle-hand"/);
});

test('joining a room shows the speaker invite from the snapshot', () => {
  const join = exportedFn(source('src/app/roomCtl.ts'), 'joinRoom');
  assert.match(join, /maybeShowSpeakerInvite\(/);
});

test('web room refresh re-reads the join snapshot when get_channel is missing', () => {
  const hallway = source('src/app/hallwayCtl.ts');
  const refresh = exportedFn(hallway, 'refreshCurrentRoom');
  const snapshot = exportedFn(hallway, 'refreshJoinSnapshot');
  assert.match(refresh, /refreshJoinSnapshot\(/);
  assert.match(snapshot, /joinChannel\(/);
});
