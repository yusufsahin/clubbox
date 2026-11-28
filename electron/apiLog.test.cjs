const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  appendApiLog,
  buildRecord,
  rotateLogs,
  summarizeApiLog,
  KEEP_DAYS,
  MAX_BYTES,
} = require('./apiLog.cjs');
const { outputHasLeak } = require('./redact.cjs');

test('api-log record keeps keys not values and rejects leaky lines', () => {
  const record = buildRecord({
    endpoint: 'join_channel',
    body: { channel: 'secret-channel-id' },
    status: 404,
    ok: false,
    responseBody: JSON.stringify({ success: false, error_message: 'missing' }),
    appVersion: '22.2.0',
  });
  assert.deepEqual(record.bodyKeys, ['channel']);
  assert.equal(record.bodyShape.channel, '<channel>');
  assert.equal(outputHasLeak(JSON.stringify(record)), false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-apilog-'));
  const ok = appendApiLog(dir, {
    endpoint: 'join_channel',
    body: { channel: 'x' },
    status: 200,
    ok: true,
    responseBody: '{"success":true}',
    appVersion: '22.2.0',
  });
  assert.equal(ok, true);
  const files = fs.readdirSync(path.join(dir, 'api-log'));
  assert.equal(files.length, 1);
});

test('retention constants are 14 days and 5 MB', () => {
  assert.equal(KEEP_DAYS, 14);
  assert.equal(MAX_BYTES, 5 * 1024 * 1024);
});

test('rotateLogs drops files older than KEEP_DAYS', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-apilog-rot-'));
  const oldName = '2000-01-01.jsonl';
  const newName = `${new Date().toISOString().slice(0, 10)}.jsonl`;
  fs.writeFileSync(path.join(dir, oldName), 'x\n');
  fs.writeFileSync(path.join(dir, newName), 'y\n');
  const oldPath = path.join(dir, oldName);
  const ancient = new Date(Date.now() - (KEEP_DAYS + 2) * 24 * 60 * 60 * 1000);
  fs.utimesSync(oldPath, ancient, ancient);
  rotateLogs(dir);
  assert.equal(fs.existsSync(oldPath), false);
  assert.equal(fs.existsSync(path.join(dir, newName)), true);
});

test('rotateLogs drops oldest files when total exceeds MAX_BYTES', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-apilog-size-'));
  const chunk = Buffer.alloc(Math.floor(MAX_BYTES / 2) + 1024, 0x61);
  const a = path.join(dir, '2026-01-01.jsonl');
  const b = path.join(dir, '2026-01-02.jsonl');
  const c = path.join(dir, '2026-01-03.jsonl');
  fs.writeFileSync(a, chunk);
  fs.writeFileSync(b, chunk);
  fs.writeFileSync(c, chunk);
  const t0 = Date.now() - 3000;
  fs.utimesSync(a, new Date(t0), new Date(t0));
  fs.utimesSync(b, new Date(t0 + 1000), new Date(t0 + 1000));
  fs.utimesSync(c, new Date(t0 + 2000), new Date(t0 + 2000));
  rotateLogs(dir);
  assert.equal(fs.existsSync(a), false);
  const left = [b, c].filter((p) => fs.existsSync(p));
  assert.ok(left.length >= 1);
  let total = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.jsonl')) continue;
    total += fs.statSync(path.join(dir, name)).size;
  }
  assert.ok(total <= MAX_BYTES, `total ${total} should be <= ${MAX_BYTES}`);
});

test('summarizeApiLog reports day count and bytes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-apilog-sum-'));
  const logDir = path.join(root, 'api-log');
  fs.mkdirSync(logDir);
  fs.writeFileSync(path.join(logDir, '2026-11-01.jsonl'), 'abc');
  fs.writeFileSync(path.join(logDir, '2026-11-02.jsonl'), 'defg');
  const summary = summarizeApiLog(root);
  assert.equal(summary.days, 2);
  assert.equal(summary.bytes, 7);
});
