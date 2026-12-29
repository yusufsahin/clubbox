import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('LIVE-CHECK lists the eight Phase 32 audio steps for the owner', () => {
  const doc = fs.readFileSync(new URL('../docs/product/LIVE-CHECK.md', import.meta.url), 'utf8');
  const rows = doc.split(/\r?\n/).filter((line) => /^\| A\d /.test(line));
  assert.deepEqual(rows.map((row) => row.split('|')[1].trim()), ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']);
});
