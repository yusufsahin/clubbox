import assert from 'node:assert/strict';
import test from 'node:test';
import { aiNoisePlan } from '../src/audio/aiNoisePlan.ts';

test('aiNoisePlan defaults to disable when preferred is off', () => {
  assert.equal(aiNoisePlan({ preferred: false, musicMode: false }), 'disable');
});

test('aiNoisePlan enables when preferred and not music mode', () => {
  assert.equal(aiNoisePlan({ preferred: true, musicMode: false }), 'enable');
});

test('aiNoisePlan music mode bypasses preferred on', () => {
  assert.equal(aiNoisePlan({ preferred: true, musicMode: true }), 'disable');
});

test('aiNoisePlan music mode stays disable when preferred off', () => {
  assert.equal(aiNoisePlan({ preferred: false, musicMode: true }), 'disable');
});
