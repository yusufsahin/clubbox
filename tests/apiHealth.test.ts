import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiHealthStore, type ApiHealthFailure, type RedactedRequestLogEntry } from '../src/api/apiHealth.ts';

const failure = (extra: Partial<ApiHealthFailure> = {}): ApiHealthFailure => ({
  endpoint: 'join_channel', method: 'POST', status: 500, message: 'boom', bodyKeys: [], time: 't', ...extra,
});
const success = (endpoint: string): RedactedRequestLogEntry => ({
  endpoint, method: 'POST', path: '/', status: 200, bodyKeys: [], evidence: 'bundle', appVersion: '1', timestamp: 't',
});
function stored(message: string): string {
  const store = new ApiHealthStore();
  store.recordFailure(failure({ message }));
  return store.failures[0].message;
}

test('failures and requests keep only the newest entries', () => {
  const store = new ApiHealthStore();
  for (let i = 0; i < 250; i++) store.recordFailure(failure({ endpoint: `e${i}` }));
  assert.equal(store.failures.length, 200);
  assert.equal(store.failures[0].endpoint, 'e50');
  store.recordSuccess(success('first'));
  for (let i = 0; i < 1100; i++) store.recordSuccess(success('active_ping'));
  assert.equal(store.requestLog.length, 1000);
  assert.equal(store.hasSucceeded('first'), true);
  assert.equal(store.hasSucceeded('never'), false);
});

test('repeated unknown realtime types share one row', () => {
  const store = new ApiHealthStore();
  store.recordFailure(failure());
  for (let i = 0; i < 300; i++) {
    store.recordFailure(failure({ endpoint: 'pubnub', method: 'NOTE', status: 0, message: 'Unknown realtime message type: x', time: String(i) }));
  }
  store.recordFailure(failure({ endpoint: 'pubnub', method: 'NOTE', status: 0, message: 'Unknown realtime message type: y' }));
  assert.equal(store.failures.length, 3);
  assert.equal(store.failures[1].count, 300);
  assert.equal(store.failures[1].time, '299');
});

test('secrets are masked in failure messages', () => {
  const cases: Array<[string, string]> = [
    ['no account for someone@example.com', 'someone@example.com'],
    ['cannot reach +90 555 111 22 33 now', '555 111'],
    ['cannot reach 5551112233', '5551112233'],
    ['bad eyJhbGciOiJIUzI1NiJ9.payload.sig here', 'eyJhbGci'],
    [`bad ${'a1B2'.repeat(10)}`, 'a1B2a1B2'],
    ['token=abc123 rejected', 'abc123'],
    ['{"password":"hunter2"}', 'hunter2'],
    ['Authorization: Bearer short', 'short'],
    ['sessionid=xyz; csrftoken=qqq', 'qqq'],
    ['GET https://example.com/a?foo=bar&baz=1 failed', 'foo=bar'],
    ['GET /web_api/me?foo=bar failed', 'foo=bar'],
  ];
  for (const [message, secret] of cases) {
    const out = stored(message);
    assert.ok(!out.includes(secret), `${message} -> ${out}`);
  }
});

test('ordinary messages survive, HTML and long text do not', () => {
  for (const message of ['Too many requests.', 'Unknown realtime message type: update_channel_user_status_changed', 'HTTP 404', 'Request failed at 2026-12-29']) {
    assert.equal(stored(message), message);
  }
  assert.equal(stored('<!DOCTYPE html><html><body>oops</body></html>'), 'HTTP 500');
  assert.equal(stored('word '.repeat(100)).length, 200);
  const store = new ApiHealthStore();
  store.recordFailure(failure({ message: 'a\nb' }));
  assert.match(store.copyReport(), /\nerror=a b$/);
});
