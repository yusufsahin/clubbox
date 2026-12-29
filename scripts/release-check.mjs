// Runs the release gates in order and writes reports/release.json. Never publishes.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const GATES = [
  { name: 'typecheck', command: 'npx tsc --noEmit' },
  { name: 'lint', command: 'npx eslint .' },
  { name: 'api-check', command: 'npm run api:check', skipWhen: /API docs check skipped/ },
  { name: 'test', command: 'npm test' },
  { name: 'build', command: 'npm run build' },
  { name: 'audit-runtime', command: 'npm audit --omit=dev' },
  { name: 'e2e', command: 'npx playwright test --grep-invert @packaged' },
  { name: 'package', command: 'npx install-electron && npx electron-builder --dir --publish never' },
  { name: 'packaged-smoke', command: 'npx playwright test -g @packaged', noteWhen: /\[packaged\] fallback[^\r\n]*/ },
  { name: 'ci', manual: 'Runs on GitHub after a push' },
  { name: 'live-check', manual: 'Owner runs docs/product/LIVE-CHECK.md' },
];

function evaluate(gate, { code, output }) {
  if (code !== 0) return { status: 'FAIL', note: `exit code ${code}` };
  if (gate.skipWhen?.test(output)) return { status: 'SKIPPED', note: output.match(gate.skipWhen)[0] };
  const note = gate.noteWhen ? output.match(gate.noteWhen)?.[0] : undefined;
  return note ? { status: 'PASS', note } : { status: 'PASS' };
}

export function runGates(gates, run, meta) {
  let failed = false;
  const results = gates.map((gate) => {
    if (gate.manual) return { name: gate.name, status: 'NOT RUN', note: gate.manual };
    if (failed) return { name: gate.name, status: 'NOT RUN', note: 'An earlier gate failed' };
    const started = Date.now();
    const outcome = evaluate(gate, run(gate));
    if (outcome.status === 'FAIL') failed = true;
    return { name: gate.name, ...outcome, seconds: Math.round((Date.now() - started) / 1000) };
  });
  return { result: failed ? 'FAIL' : 'PASS', ...meta, finishedAt: new Date().toISOString(), gates: results };
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function runCommand(gate) {
  console.log(`\n[release] ${gate.name}: ${gate.command}`);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawnSync(gate.command, { shell: true, encoding: 'utf8', env, maxBuffer: 256 * 1024 * 1024 });
  const output = `${child.stdout ?? ''}${child.stderr ?? ''}`;
  fs.writeFileSync(path.join('reports', `release-${gate.name}.log`), output);
  const code = child.status ?? 1;
  console.log(code === 0 ? `[release] ${gate.name} ok` : output.slice(-4000));
  return { code, output };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync('reports', { recursive: true });
  const report = runGates(GATES, runCommand, {
    version: JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
    platform: `${process.platform}-${process.arch}`,
    node: process.version,
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
  });
  fs.writeFileSync(path.join('reports', 'release.json'), `${JSON.stringify(report, null, 2)}\n`);
  for (const gate of report.gates) console.log(`${gate.status.padEnd(8)} ${gate.name}${gate.note ? ` (${gate.note})` : ''}`);
  console.log(`[release] ${report.result} -> reports/release.json`);
  process.exit(report.result === 'PASS' ? 0 : 1);
}
