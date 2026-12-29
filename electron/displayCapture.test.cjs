'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDisplayCaptureHandler } = require('./displayCapture.cjs');

function run(overrides = {}) {
  const frame = {};
  const handler = createDisplayCaptureHandler({
    platform: 'win32',
    mainFrame: () => frame,
    getScreens: async () => [{ id: 'screen:0:0', name: 'Screen' }],
    ...overrides,
  });
  return new Promise((resolve) => handler({ frame: overrides.frame || frame }, resolve));
}

test('loopback capture includes a screen source', async () => {
  assert.deepEqual(await run(), { video: { id: 'screen:0:0', name: 'Screen' }, audio: 'loopback' });
});

test('loopback capture is denied outside the main window or Windows', async () => {
  assert.equal(await run({ frame: {} }), null);
  assert.equal(await run({ platform: 'darwin' }), null);
  assert.equal(await run({ mainFrame: () => null }), null);
});

test('loopback capture is denied when no screen is available', async () => {
  assert.equal(await run({ getScreens: async () => [] }), null);
  assert.equal(await run({ getScreens: async () => { throw new Error('x'); } }), null);
});
