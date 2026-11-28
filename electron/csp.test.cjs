'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('index.html CSP has no bare https:/wss: and no unsafe-eval', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const match = /Content-Security-Policy" content="([^"]+)"/.exec(html);
  assert.ok(match, 'CSP meta tag');
  const csp = match[1];
  assert.doesNotMatch(csp, /unsafe-eval/);
  // Reject scheme-only sources (bare `https:` / `wss:`), not `https://host`.
  assert.doesNotMatch(csp, /(?:^|;)\s*(?:img-src|connect-src|default-src)[^;]*(?:^|[\s])https:(?:\s|;|$)/);
  assert.doesNotMatch(csp, /(?:^|;)\s*(?:img-src|connect-src|default-src)[^;]*(?:^|[\s])wss:(?:\s|;|$)/);
  assert.match(csp, /img-src[^;]*cloudfront\.net/);
  assert.match(csp, /connect-src[^;]*agora\.io/);
});
