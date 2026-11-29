import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyAgoraError,
  planConnectionDrop,
  reconnectPolicy,
  type AgoraErrorKind,
} from '../src/audio/agoraErrors.ts';

test('classifyAgoraError: network-block codes', () => {
  assert.equal(classifyAgoraError('CAN_NOT_GET_GATEWAY_SERVER'), 'network-block');
  assert.equal(classifyAgoraError('WS_ERR'), 'network-block');
  assert.equal(classifyAgoraError('NETWORK_ERROR'), 'network-block');
  assert.equal(classifyAgoraError('NETWORK_TIMEOUT'), 'network-block');
  assert.equal(classifyAgoraError('WS_ABORT', 'timeout'), 'network-block');
});

test('classifyAgoraError: WS_ABORT caused by LEAVE is left', () => {
  assert.equal(classifyAgoraError('WS_ABORT', 'LEAVE'), 'left');
  assert.equal(classifyAgoraError(undefined, 'WS_ABORT:LEAVE'), 'left');
  assert.equal(classifyAgoraError('LEAVE'), 'left');
});

test('classifyAgoraError: auth codes including DYNAMIC_KEY_*', () => {
  assert.equal(classifyAgoraError('INVALID_TOKEN'), 'auth');
  assert.equal(classifyAgoraError('TOKEN_EXPIRED'), 'auth');
  assert.equal(classifyAgoraError('INVALID_VENDOR_KEY'), 'auth');
  assert.equal(classifyAgoraError('INVALID_APP_ID'), 'auth');
  assert.equal(classifyAgoraError('DYNAMIC_KEY_TIMEOUT'), 'auth');
  assert.equal(classifyAgoraError('DYNAMIC_KEY_EXPIRED'), 'auth');
});

test('classifyAgoraError: banned codes', () => {
  assert.equal(classifyAgoraError('UID_BANNED'), 'banned');
  assert.equal(classifyAgoraError('CHANNEL_BANNED'), 'banned');
  assert.equal(classifyAgoraError('IP_BANNED'), 'banned');
  assert.equal(classifyAgoraError(undefined, 'UID_BANNED'), 'banned');
});

test('classifyAgoraError: device codes', () => {
  assert.equal(classifyAgoraError('NOT_READABLE'), 'device');
  assert.equal(classifyAgoraError('PERMISSION_DENIED'), 'device');
  assert.equal(classifyAgoraError('DEVICE_NOT_FOUND'), 'device');
  assert.equal(classifyAgoraError('MEDIA_OPTION_INVALID'), 'device');
});

test('classifyAgoraError: unknown and empty', () => {
  assert.equal(classifyAgoraError(undefined), 'unknown');
  assert.equal(classifyAgoraError(''), 'unknown');
  assert.equal(classifyAgoraError('SOMETHING_NEW'), 'unknown');
});

test('reconnectPolicy: backoff 2s / 5s / 15s then stop', () => {
  assert.deepEqual(reconnectPolicy('network-block', 0), { action: 'rejoin', delayMs: 2000 });
  assert.deepEqual(reconnectPolicy('network-block', 1), { action: 'rejoin', delayMs: 5000 });
  assert.deepEqual(reconnectPolicy('network-block', 2), { action: 'rejoin', delayMs: 15000 });
  assert.deepEqual(reconnectPolicy('network-block', 3), { action: 'stop', delayMs: 0 });
  assert.deepEqual(reconnectPolicy('unknown', 0), { action: 'rejoin', delayMs: 2000 });
});

test('reconnectPolicy: auth uses fresh-token-rejoin; banned/device/left stop or none', () => {
  assert.deepEqual(reconnectPolicy('auth', 0), { action: 'fresh-token-rejoin', delayMs: 2000 });
  assert.deepEqual(reconnectPolicy('auth', 2), { action: 'fresh-token-rejoin', delayMs: 15000 });
  assert.deepEqual(reconnectPolicy('auth', 3), { action: 'stop', delayMs: 0 });
  assert.deepEqual(reconnectPolicy('banned', 0), { action: 'stop', delayMs: 0 });
  assert.deepEqual(reconnectPolicy('device', 1), { action: 'stop', delayMs: 0 });
  assert.deepEqual(reconnectPolicy('left', 0), { action: 'none', delayMs: 0 });
});

test('reconnectPolicy covers every AgoraErrorKind', () => {
  const kinds: AgoraErrorKind[] = [
    'network-block',
    'auth',
    'banned',
    'device',
    'left',
    'unknown',
  ];
  for (const kind of kinds) {
    const policy = reconnectPolicy(kind, 0);
    assert.ok(policy.action);
    assert.equal(typeof policy.delayMs, 'number');
  }
});

test('voice failure INVALID_TOKEN classifies as auth (unit stand-in for missing BDD)', () => {
  // room_listener.feature has no "voice failure shows its reason" scenario —
  // this unit test covers INVALID_TOKEN until the owner adds one.
  assert.equal(classifyAgoraError('INVALID_TOKEN'), 'auth');
  assert.deepEqual(reconnectPolicy(classifyAgoraError('INVALID_TOKEN'), 0), {
    action: 'fresh-token-rejoin',
    delayMs: 2000,
  });
});

test('planConnectionDrop: network drop schedules rejoin; banned stops (stand-in for missing BDD)', () => {
  // room_listener.feature has no "network drop reconnects" scenario yet.
  const drop = planConnectionDrop('NETWORK_ERROR', undefined, 0);
  assert.equal(drop.kind, 'network-block');
  assert.equal(drop.policy.action, 'rejoin');
  assert.equal(drop.policy.delayMs, 2000);
  const banned = planConnectionDrop('UID_BANNED', undefined, 0);
  assert.equal(banned.kind, 'banned');
  assert.equal(banned.policy.action, 'stop');
});
