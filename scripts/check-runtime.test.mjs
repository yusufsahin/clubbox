import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { supportsNode } from './check-runtime.mjs';

const { engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));

test('package and lockfile declare the same Node contract', () => {
  assert.equal(lock.packages[''].engines.node, engines.node);
  assert.equal(readFileSync(new URL('../.nvmrc', import.meta.url), 'utf8').trim(), '24');
});

test('rejects the original incompatible Node and below-minimum versions', () => {
  for (const version of ['22.20.0', '22.22.1', '24.14.99', '20.19.0']) {
    assert.equal(supportsNode(version), false, version);
  }
});

test('accepts each minimum and compatible stable patch/minor releases', () => {
  for (const version of ['22.22.2', 'v22.22.3', '22.23.0', '24.15.0', '24.15.1', '24.16.0', '26.0.0', '27.1.0']) {
    assert.equal(supportsNode(version), true, version);
  }
});

test('does not accept unselected major versions or prereleases', () => {
  for (const version of ['23.0.0', '25.0.0', '24.15.0-rc.1', 'invalid', '24', null]) {
    assert.equal(supportsNode(version), false, String(version));
  }
});

test('fails closed if the contract changes to an unsupported range grammar', () => {
  assert.throws(() => supportsNode('24.15.0', '~24.15.0'), /Unsupported Node engine policy/);
});
