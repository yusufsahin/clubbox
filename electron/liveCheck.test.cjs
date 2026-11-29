'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateLiveCheck, formatLiveCheckTable, LIVE_CHECK_ROWS } = require('./liveCheck.cjs');

test('LIVE_CHECK_ROWS covers listener host mod social ids', () => {
  const ids = LIVE_CHECK_ROWS.map((r) => r.id);
  assert.ok(ids.includes('L1'));
  assert.ok(ids.includes('H1'));
  assert.ok(ids.includes('M1'));
  assert.ok(ids.includes('S3'));
});

test('evaluateLiveCheck marks PASS FAIL NOT SEEN from records', () => {
  const rows = evaluateLiveCheck([
    { endpoint: 'join_channel', status: 200, kind: 'web_api' },
    { endpoint: 'agora_join', status: 200, ok: true, error: 'source=config', kind: 'audio' },
    { endpoint: 'invite_speaker', status: 404, kind: 'web_api', error: 'missing' },
  ]);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId.L1.result, 'PASS');
  assert.equal(byId.L3.result, 'NOT SEEN');
  assert.equal(byId.M1.result, 'FAIL');
  assert.equal(byId.L2.result, 'NOT SEEN');
});

test('formatLiveCheckTable includes Result column', () => {
  const md = formatLiveCheckTable(evaluateLiveCheck([]));
  assert.match(md, /\| Result \|/);
  assert.match(md, /NOT SEEN/);
});
