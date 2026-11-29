import assert from 'node:assert/strict';
import test from 'node:test';
import {
  diffSpeakingFlags,
  SPEAKING_HOLD_MS,
  SPEAKING_THRESHOLD,
  updateSpeakingHold,
} from '../src/audio/speakingRings.ts';

test('speaking turns on above threshold', () => {
  const next = updateSpeakingHold(undefined, SPEAKING_THRESHOLD + 0.01, 1000);
  assert.equal(next.speaking, true);
});

test('speaking holds for 300 ms after level drops', () => {
  const on = updateSpeakingHold(undefined, 0.5, 1000);
  const held = updateSpeakingHold(on, 0, 1000 + SPEAKING_HOLD_MS - 1);
  assert.equal(held.speaking, true);
  const off = updateSpeakingHold(held, 0, 1000 + SPEAKING_HOLD_MS + 1);
  assert.equal(off.speaking, false);
});

test('diffSpeakingFlags returns only changes', () => {
  const prev = new Map([['1', true], ['2', false]]);
  const next = new Map([['1', true], ['2', true], ['3', true]]);
  assert.deepEqual(diffSpeakingFlags(prev, next), [
    { uid: '2', speaking: true },
    { uid: '3', speaking: true },
  ]);
});

test('diffSpeakingFlags clears removed speakers', () => {
  const prev = new Map([['1', true]]);
  const next = new Map<string, boolean>();
  assert.deepEqual(diffSpeakingFlags(prev, next), [{ uid: '1', speaking: false }]);
});
