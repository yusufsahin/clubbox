const routes = require('./webApiRoutes.json');

const WEB_AUTH = new Set([
  'start_phone_number_web_auth',
  'complete_phone_number_web_auth',
  'resend_phone_number_auth',
]);

const HEADER_NAMES = new Set([
  'content-type',
  'accept',
  'user-agent',
  'ch-languages',
  'ch-locale',
  'ch-appversion',
  'ch-appbuild',
  'ch-deviceid',
  'ch-web-appversion',
  'ch-web-version',
  'x-clubbox-web-session',
]);

function isAllowedEndpoint(name) {
  if (WEB_AUTH.has(name)) return true;
  const route = routes[name];
  if (!route) return false;
  return route.evidence !== 'in-bundle';
}

function isPlainPayload(value, depth) {
  if (value == null) return true;
  if (typeof value === 'string') return value.length <= 4000;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (depth > 5) return false;
  if (Array.isArray(value)) {
    if (value.length > 40) return false;
    return value.every((entry) => isPlainPayload(entry, depth + 1));
  }
  if (typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const keys = Object.keys(value);
  if (keys.length > 40) return false;
  return keys.every((key) => key !== '__proto__' && key !== 'constructor' && key !== 'prototype' && isPlainPayload(value[key], depth + 1));
}

function pickHeaders(incoming) {
  const headers = {};
  if (!incoming || typeof incoming !== 'object') return headers;
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof value !== 'string' || value.length > 512) continue;
    if (!HEADER_NAMES.has(key.toLowerCase())) continue;
    headers[key] = value;
  }
  return headers;
}

/** Main-process IPC channels that open paths or shells with no renderer-supplied path (25.4). */
const SHELL_CHANNELS = new Set([
  'clubbox:open-api-log-folder',
  'clubbox:api-log-stats',
  'clubbox:recording-open-folder',
]);

/** All invoke/on channels the renderer may use (27.2). */
const TRUSTED_CHANNELS = new Set([
  'clubbox:shortcuts-get',
  'clubbox:shortcuts-set',
  'clubbox:has-web-session',
  'clubbox:open-signin',
  'clubbox:embedded-signin-show',
  'clubbox:embedded-signin-hide',
  'clubbox:embedded-signin-set-bounds',
  'clubbox:set-zoom',
  'clubbox:set-native-theme',
  'clubbox:desktop-notification',
  'clubbox:close-signin',
  'clubbox:api-log-append',
  'clubbox:api-log-stats',
  'clubbox:open-api-log-folder',
  'clubbox:run-api-triage',
  'clubbox:clear-web-session',
  'clubbox:ensure-realtime-config',
  'clubbox:connection-status',
  'clubbox:mic-access-status',
  'clubbox:open-mic-settings',
  'clubbox:pubnub-subscribe',
  'clubbox:pubnub-resubscribe',
  'clubbox:pubnub-set-paused',
  'clubbox:pubnub-unsubscribe',
  'clubbox:recording-start',
  'clubbox:recording-append',
  'clubbox:recording-chapters',
  'clubbox:recording-finish',
  'clubbox:recording-recovered',
  'clubbox:recording-open-folder',
  'ch:request',
  'clubbox:lifecycle-done',
]);

function isAllowedShellChannel(channel) {
  return typeof channel === 'string' && SHELL_CHANNELS.has(channel);
}

function isTrustedChannel(channel) {
  return typeof channel === 'string' && TRUSTED_CHANNELS.has(channel);
}

function clampString(value, max) {
  if (typeof value !== 'string') return '';
  return value.length > max ? value.slice(0, max) : value;
}

function sanitizeNotificationPayload(payload) {
  return {
    title: clampString(payload && payload.title, 120) || 'Clubbox',
    body: clampString(payload && payload.body, 500),
  };
}

function sanitizeApiLogAppend(record) {
  const bodyKeys = Array.isArray(record?.bodyKeys)
    ? record.bodyKeys.filter((k) => typeof k === 'string').slice(0, 40).map((k) => clampString(k, 64))
    : [];
  return {
    endpoint: clampString(record?.endpoint, 80),
    status: Number(record?.status) || 0,
    ok: record?.ok !== false,
    error: clampString(record?.error, 200),
    kind: clampString(record?.kind, 40) || 'web_api',
    appVersion: clampString(record?.appVersion, 32),
    bodyKeys,
    timestamp: typeof record?.timestamp === 'string' ? clampString(record.timestamp, 40) : undefined,
  };
}

/** Copy buttons need write-only clipboard access, and only in the main window. */
function allowsClipboardWrite(permission, isMainWindow) {
  return permission === 'clipboard-sanitized-write' && isMainWindow === true;
}

module.exports = {
  allowsClipboardWrite,
  isAllowedEndpoint,
  isPlainPayload,
  pickHeaders,
  isAllowedShellChannel,
  isTrustedChannel,
  clampString,
  sanitizeNotificationPayload,
  sanitizeApiLogAppend,
  SHELL_CHANNELS,
  TRUSTED_CHANNELS,
};
