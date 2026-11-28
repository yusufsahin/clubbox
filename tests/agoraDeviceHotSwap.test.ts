import assert from 'node:assert/strict';
import test from 'node:test';
import { planMicrophoneChange, planPlaybackChange } from '../src/audio/agoraDeviceHotSwap.ts';

test('unplugging the active mic plans a switch to default', () => {
  assert.deepEqual(
    planMicrophoneChange(
      { state: 'INACTIVE', device: { deviceId: 'usb-mic', label: 'USB Mic' } },
      'usb-mic',
    ),
    { action: 'switch-default', reason: 'active-unplugged' },
  );
});

test('a newly plugged mic does not auto-switch', () => {
  assert.deepEqual(
    planMicrophoneChange(
      { state: 'ACTIVE', device: { deviceId: 'new-mic', label: 'New Mic' } },
      'usb-mic',
    ),
    { action: 'ignore-new-device' },
  );
});

test('inactive unrelated mic is ignored', () => {
  assert.deepEqual(
    planMicrophoneChange(
      { state: 'INACTIVE', device: { deviceId: 'other' } },
      'usb-mic',
    ),
    { action: 'none' },
  );
});

test('chosen output disappearing falls back to default', () => {
  assert.deepEqual(
    planPlaybackChange(
      { state: 'INACTIVE', device: { deviceId: 'headphones' } },
      'headphones',
    ),
    { action: 'fallback-default', reason: 'chosen-gone' },
  );
});

test('default output inactive does not re-plan fallback', () => {
  assert.deepEqual(
    planPlaybackChange(
      { state: 'INACTIVE', device: { deviceId: 'default' } },
      'default',
    ),
    { action: 'none' },
  );
});
