'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { stripTrunkZeroFromAuthBody, headersWithContentLength } = require('./phoneAuthFix.cjs');

test('stripTrunkZeroFromAuthBody removes +900 trunk zero for TR mobiles', () => {
  const fixed = stripTrunkZeroFromAuthBody(JSON.stringify({
    phone_number: '+9005321234567',
    web_rc_token: 'x',
  }));
  assert.ok(fixed);
  assert.deepEqual(JSON.parse(fixed), {
    phone_number: '+905321234567',
    web_rc_token: 'x',
  });
});

test('stripTrunkZeroFromAuthBody leaves a correct +90 number alone', () => {
  assert.equal(
    stripTrunkZeroFromAuthBody(JSON.stringify({ phone_number: '+905321234567' })),
    null,
  );
});

test('headersWithContentLength replaces Content-Length for the new body', () => {
  const body = '{"phone_number":"+905321234567"}';
  const headers = headersWithContentLength(
    { 'Content-Type': 'application/json', 'Content-Length': '999' },
    body,
  );
  assert.deepEqual(headers, [
    { name: 'Content-Type', value: 'application/json' },
    { name: 'Content-Length', value: String(Buffer.byteLength(body, 'utf8')) },
  ]);
});
