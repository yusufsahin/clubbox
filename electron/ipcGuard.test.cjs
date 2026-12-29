const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isAllowedEndpoint,
  isPlainPayload,
  pickHeaders,
  isAllowedShellChannel,
  isTrustedChannel,
  sanitizeNotificationPayload,
  sanitizeApiLogAppend,
  TRUSTED_CHANNELS,
  allowsClipboardWrite,
} = require('./ipcGuard.cjs');

test('shell channel allowlist covers api-log open/stats only', () => {
  assert.equal(isAllowedShellChannel('clubbox:open-api-log-folder'), true);
  assert.equal(isAllowedShellChannel('clubbox:api-log-stats'), true);
  assert.equal(isAllowedShellChannel('clubbox:open-arbitrary'), false);
  assert.equal(isAllowedShellChannel(''), false);
});

test('trusted channel catalog includes ch:request and pubnub', () => {
  assert.equal(isTrustedChannel('ch:request'), true);
  assert.equal(isTrustedChannel('clubbox:pubnub-subscribe'), true);
  assert.equal(isTrustedChannel('clubbox:evil'), false);
  assert.ok(TRUSTED_CHANNELS.size >= 20);
});

test('notification payload is length-capped', () => {
  const long = 'x'.repeat(1000);
  const out = sanitizeNotificationPayload({ title: long, body: long });
  assert.equal(out.title.length, 120);
  assert.equal(out.body.length, 500);
});

test('api-log append sanitizes keys and lengths', () => {
  const out = sanitizeApiLogAppend({
    endpoint: 'join_channel' + 'x'.repeat(100),
    status: 404,
    error: 'e'.repeat(500),
    kind: 'web_api',
    bodyKeys: ['channel', 1, 'a'.repeat(80)],
  });
  assert.ok(out.endpoint.length <= 80);
  assert.equal(out.error.length, 200);
  assert.deepEqual(out.bodyKeys.map((k) => k.length <= 64), [true, true]);
});

test('request allowlist rejects unknown endpoints and unsafe payloads', () => {
  assert.equal(isAllowedEndpoint('me'), true);
  assert.equal(isAllowedEndpoint('join_channel'), true);
  assert.equal(isAllowedEndpoint('get_channel'), false);
  assert.equal(isAllowedEndpoint('get_social_club_members'), true);
  assert.equal(isAllowedEndpoint('get_followers'), false);
  assert.equal(isAllowedEndpoint('start_phone_number_web_auth'), true);
  assert.equal(isPlainPayload({ channel: 'room', raise_hands: true }, 0), true);
  assert.equal(isPlainPayload({ token: 'x'.repeat(5000) }, 0), false);
  const headers = pickHeaders({
    Authorization: 'Token secret',
    Cookie: 'session=1',
    Accept: 'application/json',
    'X-Clubbox-Web-Session': '1',
  });
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers.Cookie, undefined);
  assert.equal(headers.Accept, 'application/json');
  assert.equal(headers['X-Clubbox-Web-Session'], '1');
});

test('only the main window may write to the clipboard', () => {
  assert.equal(allowsClipboardWrite('clipboard-sanitized-write', true), true);
  assert.equal(allowsClipboardWrite('clipboard-sanitized-write', false), false);
  assert.equal(allowsClipboardWrite('clipboard-read', true), false);
});
