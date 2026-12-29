import assert from 'node:assert/strict';
import test from 'node:test';
import { GATES, runGates } from '../scripts/release-check.mjs';

const meta = { platform: 'win32', commit: 'abc', dirty: false };
const status = (report: { gates: Array<{ name: string; status: string }> }) =>
  Object.fromEntries(report.gates.map((g) => [g.name, g.status]));

test('a clean run passes and leaves manual checks NOT RUN', () => {
  const report = runGates(GATES, () => ({ code: 0, output: '' }), meta);
  assert.equal(report.result, 'PASS');
  assert.equal(report.platform, 'win32');
  assert.equal(report.commit, 'abc');
  assert.equal(status(report)['live-check'], 'NOT RUN');
  assert.equal(status(report).ci, 'NOT RUN');
});

test('a skipped API check and a fallback launcher are visible', () => {
  const report = runGates(GATES, (gate: { name: string }) => ({
    code: 0,
    output: gate.name === 'api-check' ? '[Clubbox] API docs check skipped: no local capture lines' : '[packaged] fallback: electron + app.asar',
  }), meta);
  assert.equal(status(report)['api-check'], 'SKIPPED');
  assert.match(report.gates.find((g: { name: string }) => g.name === 'packaged-smoke').note, /fallback/);
});

test('after a failure the remaining gates are NOT RUN', () => {
  const ran: string[] = [];
  const report = runGates(GATES, (gate: { name: string }) => {
    ran.push(gate.name);
    return { code: gate.name === 'test' ? 1 : 0, output: '' };
  }, meta);
  assert.equal(report.result, 'FAIL');
  assert.equal(status(report).test, 'FAIL');
  assert.equal(status(report).build, 'NOT RUN');
  assert.ok(!ran.includes('build'));
});
