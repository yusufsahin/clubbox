import assert from 'node:assert/strict';
import test from 'node:test';
import { ExclusiveAsync, raceWithTimeout } from '../src/audio/agoraLifecycle.ts';

test('raceWithTimeout returns the promise result when it finishes first', async () => {
  const result = await raceWithTimeout(Promise.resolve('ok'), 50, 'timeout');
  assert.equal(result, 'ok');
});

test('raceWithTimeout returns the fallback when the promise is slow', async () => {
  const slow = new Promise<string>((resolve) => {
    setTimeout(() => resolve('late'), 80);
  });
  const result = await raceWithTimeout(slow, 20, 'timeout');
  assert.equal(result, 'timeout');
});

test('ExclusiveAsync serializes overlapping runs (join awaits previous leave)', async () => {
  const gate = new ExclusiveAsync();
  const order: string[] = [];
  const first = gate.run(async () => {
    order.push('leave-start');
    await new Promise((r) => setTimeout(r, 30));
    order.push('leave-end');
    return 'left';
  });
  const second = gate.run(async () => {
    order.push('join');
    return 'joined';
  });
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, 'left');
  assert.equal(b, 'joined');
  assert.deepEqual(order, ['leave-start', 'leave-end', 'join']);
});

test('ExclusiveAsync continues after a rejected run', async () => {
  const gate = new ExclusiveAsync();
  await assert.rejects(() => gate.run(async () => {
    throw new Error('boom');
  }), /boom/);
  const ok = await gate.run(async () => 'recovered');
  assert.equal(ok, 'recovered');
});
