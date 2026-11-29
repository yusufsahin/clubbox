'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const {
  mainWindowPrefs,
  signInWindowPrefs,
  signInPopupPrefs,
  assertSecurePrefs,
} = require('./windowPrefs.cjs');

const PRELOAD = path.join(__dirname, 'preload.cjs');
const SIGNIN_PRELOAD = path.join(__dirname, 'signinPreload.cjs');

test('main window prefs are isolated, no node, sandboxed', () => {
  const prefs = mainWindowPrefs(PRELOAD);
  assert.equal(assertSecurePrefs(prefs), true);
  assert.equal(prefs.preload, PRELOAD);
});

test('sign-in window prefs are isolated, no node, sandboxed', () => {
  const prefs = signInWindowPrefs(SIGNIN_PRELOAD, {});
  assert.equal(assertSecurePrefs(prefs), true);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.backgroundThrottling, false);
});

test('sign-in popup prefs are isolated, no node, sandboxed', () => {
  const prefs = signInPopupPrefs(SIGNIN_PRELOAD, {});
  assert.equal(assertSecurePrefs(prefs), true);
  assert.equal(prefs.sandbox, true);
});

test('assertSecurePrefs rejects nodeIntegration or missing isolation', () => {
  assert.equal(assertSecurePrefs({ contextIsolation: true, nodeIntegration: true, sandbox: true }), false);
  assert.equal(assertSecurePrefs({ contextIsolation: false, nodeIntegration: false, sandbox: true }), false);
  assert.equal(assertSecurePrefs({ contextIsolation: true, nodeIntegration: false, sandbox: false }), false);
});
