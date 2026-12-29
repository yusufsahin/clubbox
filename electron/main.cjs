const {
  app,
  BrowserWindow,
  session,
  ipcMain,
  globalShortcut,
  shell,
  Notification,
  nativeTheme,
  systemPreferences,
  powerMonitor,
  desktopCapturer,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const {
  isAllowedEndpoint,
  isPlainPayload,
  pickHeaders,
  isAllowedShellChannel,
  sanitizeNotificationPayload,
  sanitizeApiLogAppend,
  allowsClipboardWrite,
} = require('./ipcGuard.cjs');
const { appendApiLog, apiLogDir, summarizeApiLog } = require('./apiLog.cjs');
const { runStartupTriage } = require('./apiTriage.cjs');
const { createBundleCrawler, repairStaleRealtimeConfig } = require('./bundleCrawler.cjs');
const { createPubNubClient } = require('./pubnubClient.cjs');
const { cookieLooksLikeSession, pathLooksSignedIn, urlLooksSignedIn } = require('./webSessionSignals.cjs');
const { mainWindowPrefs, signInWindowPrefs, signInPopupPrefs } = require('./windowPrefs.cjs');
const { createDisplayCaptureHandler } = require('./displayCapture.cjs');
const { createRecordingWriter, recordingsDir } = require('./recordingWriter.cjs');

const REQUEST_TIMEOUT_MS = 20000;
const DEV_SERVER_ORIGIN = 'http://localhost:5173';

const CH_WEB_APP_VERSION = '22.2.0';
/** Same browser UA as the API recorder — Electron's default UA often gets 403 from Clubhouse web_api. */
// Use the real Chromium major so the UA agrees with Sec-CH-UA / navigator.userAgentData;
// reCAPTCHA on the SMS step scores mismatched client hints as a bot.
const PAGE_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${String(process.versions.chrome || '131').split('.')[0]}.0.0.0 Safari/537.36`;

app.setName('Clubbox');
if (process.platform === 'win32') {
  app.setAppUserModelId('app.clubbox.desktop');
}
if (process.env.CLUBBOX_USER_DATA) {
  app.setPath('userData', process.env.CLUBBOX_USER_DATA);
}

// Chromium renames Cache to old_Cache_* on startup. On Windows that rename
// fails with ACCESS_DENIED (0x5) when another process still has the folder
// open, and the window then never finishes loading. Keep the cache somewhere
// that is not the locked user-data Cache directory.
app.commandLine.appendSwitch('disk-cache-dir', path.join(os.tmpdir(), 'clubbox-disk-cache'));
// Optional Chromium net log for voice/DNS diagnosis (see docs/history/agora-voice-dns-fix.md).
if (process.env.CLUBBOX_NETLOG === '1') {
  try {
    app.commandLine.appendSwitch('enable-logging');
    app.commandLine.appendSwitch(
      'log-file',
      path.join(app.getPath('userData'), 'chromium-net.log'),
    );
  } catch {
    // ignore
  }
}

let mainWindow = null;

/** One-shot cleanup of abandoned Agora edge-map / net-log experiments. */
function purgeAbandonedAgoraDnsArtifacts() {
  const dir = app.getPath('userData');
  const names = ['agora-edge-maps.json'];
  // Keep the file when the operator explicitly asked for a net log this run.
  if (process.env.CLUBBOX_NETLOG !== '1') names.push('chromium-net.log');
  for (const name of names) {
    try {
      fs.unlinkSync(path.join(dir, name));
    } catch {
      // missing or locked — fine
    }
  }
}

function appIndexUrl() {
  return pathToFileURL(path.join(__dirname, '../dist/index.html'));
}

function isAppDocumentUrl(target) {
  if (typeof target !== 'string' || !target) return false;
  let url;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (!app.isPackaged && url.origin === DEV_SERVER_ORIGIN) return true;
  const index = appIndexUrl();
  return url.protocol === 'file:' && decodeURIComponent(url.pathname) === decodeURIComponent(index.pathname);
}

function isClubhouseHttps(target) {
  let url;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === 'clubhouse.com' || host.endsWith('.clubhouse.com');
}

/** Google / reCAPTCHA hosts the SMS step may open (iframes + rare full navigations). */
function isSignInAuxHttps(target) {
  let url;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === 'google.com' || host.endsWith('.google.com')
    || host === 'gstatic.com' || host.endsWith('.gstatic.com')
    || host === 'recaptcha.net' || host.endsWith('.recaptcha.net')
    || host === 'google.com.tr' || host.endsWith('.google.com.tr');
}

function isSignInAllowedHttps(target) {
  return isClubhouseHttps(target) || isSignInAuxHttps(target);
}

/** Profile social links + Clubhouse pages — opened via shell.openExternal. */
function isAllowedExternalHttps(target) {
  if (isClubhouseHttps(target)) return true;
  let url;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return host === 'x.com' || host === 'www.x.com'
    || host === 'twitter.com' || host === 'www.twitter.com'
    || host === 'instagram.com' || host === 'www.instagram.com';
}

function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const contents = mainWindow.webContents;
  if (!contents || contents.isDestroyed()) return false;
  if (event.sender !== contents) return false;
  const frame = event.senderFrame;
  if (!frame) return false;
  if (contents.mainFrame && frame !== contents.mainFrame) return false;
  if (!isAppDocumentUrl(frame.url)) return false;
  return true;
}
let recorderWebContentsId = -1;

function recorderRequested(argv) {
  if (app.isPackaged) return false;
  const args = Array.isArray(argv) ? argv : process.argv;
  return process.env.CLUBBOX_API_RECORDER === '1' || args.includes('--api-recorder');
}

function recorderFlag(argv, name) {
  const args = Array.isArray(argv) ? argv : process.argv;
  const prefix = `--${name}=`;
  const hit = args.find((arg) => typeof arg === 'string' && arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : '';
}

function startRecorderIfAllowed(argv) {
  if (!recorderRequested(argv)) return;
  const roleArg = recorderFlag(argv, 'role');
  const role = roleArg === 'host' || roleArg === 'listener' ? roleArg : 'solo';
  const profile = recorderFlag(argv, 'profile') === 'b' ? 'b' : 'a';
  const { startApiRecorder } = require('./apiRecorder.cjs');
  startApiRecorder({ onWindow: watchRecorderWindow, role, profile });
}

function watchRecorderWindow(win) {
  recorderWebContentsId = win.webContents.id;
  win.on('closed', () => {
    if (recorderWebContentsId === win.webContents.id) recorderWebContentsId = -1;
  });
}

function recordingFolder() {
  const userDataOverride = process.env.CLUBBOX_USER_DATA;
  return recordingsDir({ userDataOverride, music: userDataOverride ? '' : app.getPath('music') });
}
const recordingWriter = createRecordingWriter({ dir: recordingFolder });

function createWindow() {
  lifecycleAllowClose = false;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1040,
    minHeight: 680,
    title: 'Clubbox',
    icon: path.join(__dirname, '../build/icon.ico'),
    backgroundColor: '#080a0f',
    frame: true,
    autoHideMenuBar: true,
    center: true,
    show: true,
    webPreferences: mainWindowPrefs(path.join(__dirname, 'preload.cjs')),
  });

  const allowMediaFor = (webContents) => {
    const mainId = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.id : -1;
    return !!(webContents && (webContents.id === mainId || webContents.id === recorderWebContentsId));
  };
  const isMainContents = (webContents) =>
    !!(webContents && mainWindow && !mainWindow.isDestroyed() && webContents.id === mainWindow.webContents.id);
  // Chromium asks both check + request for getUserMedia. Request-only leaves mic denied.
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    if (permission === 'media' || permission === 'microphone' || permission === 'audioCapture') {
      return allowMediaFor(webContents);
    }
    return allowsClipboardWrite(permission, isMainContents(webContents));
  });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (allowsClipboardWrite(permission, isMainContents(webContents))) return callback(true);
    if (
      (permission === 'media' || permission === 'microphone' || permission === 'audioCapture')
      && allowMediaFor(webContents)
    ) {
      return callback(true);
    }
    callback(false);
  });

  if (typeof session.defaultSession.setDisplayMediaRequestHandler === 'function') {
    session.defaultSession.setDisplayMediaRequestHandler(createDisplayCaptureHandler({
      platform: process.platform,
      mainFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      getScreens: () => desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }),
    }), { useSystemPicker: false });
  }

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error('[Electron] Failed to load URL:', validatedURL, errorCode, errorDescription);
  });

  // Surface Agora / audio diagnostics in the desktop terminal (renderer console).
  mainWindow.webContents.on('console-message', (event) => {
    const text = String(event?.message || '');
    if (!/\[AgoraRTC\]|\[Clubbox\]/i.test(text)) return;
    const line = `[renderer] ${text}`;
    if (Number(event?.level) >= 2) console.warn(line);
    else console.log(line);
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppDocumentUrl(url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalHttps(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const distPath = path.join(__dirname, '../dist/index.html');

  if (fs.existsSync(distPath)) {
    console.log('[Electron] Loading dist file:', distPath);
    mainWindow.loadFile(distPath).catch(() => {
      if (!app.isPackaged) mainWindow.loadURL(DEV_SERVER_ORIGIN);
    });
  } else if (!app.isPackaged) {
    console.log('[Electron] Loading dev server:', DEV_SERVER_ORIGIN);
    mainWindow.loadURL(DEV_SERVER_ORIGIN);
  } else {
    console.error('[Electron] Packaged app is missing dist/index.html');
  }

  // Force window to appear on top and gain focus immediately
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.show();
  mainWindow.focus();

  // Await renderer Agora leave (2 s cap) so quit/close does not leave ghost speakers (24.6).
  mainWindow.on('close', (event) => {
    if (lifecycleAllowClose) return;
    event.preventDefault();
    // A second click waits for the shutdown already running.
    if (lifecycleBusy) return;
    void runLifecycleLeave('close').then(() => {
      lifecycleAllowClose = true;
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
    });
  });

  mainWindow.webContents.on('render-process-gone', () => recordingWriter.finalizeOpen({ recovered: true }));
  mainWindow.webContents.on('did-navigate', () => recordingWriter.finalizeOpen({ recovered: true }));

  mainWindow.on('closed', () => {
    recordingWriter.finalizeOpen();
    mainWindow = null;
  });
}

const LIFECYCLE_LEAVE_CAP_MS = 2000;
let lifecycleAllowClose = false;
let lifecycleBusy = false;
let lifecycleQuitting = false;
let lifecycleQuitPending = false;
let lifecycleRun = null;

function askRendererLifecycle(action) {
  return new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      resolve({ ok: false, reason: 'no-window' });
      return;
    }
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ipcMain.removeListener('clubbox:lifecycle-done', onDone);
      resolve(result);
    };
    const onDone = (event, payload) => {
      if (!isTrustedSender(event)) return;
      finish(payload && typeof payload === 'object' ? payload : { ok: true });
    };
    const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), LIFECYCLE_LEAVE_CAP_MS);
    ipcMain.on('clubbox:lifecycle-done', onDone);
    try {
      mainWindow.webContents.send('clubbox:lifecycle', { action });
    } catch {
      finish({ ok: false, reason: 'send-failed' });
    }
  });
}

function runLifecycleLeave(action) {
  if (lifecycleRun) return lifecycleRun;
  lifecycleBusy = true;
  lifecycleRun = askRendererLifecycle(action).finally(() => {
    recordingWriter.finalizeOpen();
    lifecycleBusy = false;
    lifecycleRun = null;
  });
  return lifecycleRun;
}

const SHORTCUT_ACTIONS = ['mute', 'clip', 'pad1', 'pad2', 'pad3', 'pad4', 'pad5', 'pad6', 'pad7', 'pad8', 'pad9'];
const SHORTCUT_MODIFIERS = new Set(['Command', 'Cmd', 'Control', 'Ctrl', 'CommandOrControl', 'Alt', 'Option', 'AltGr', 'Shift', 'Super', 'Meta']);
const SHORTCUT_KEYS = new Set(['Plus', 'Space', 'Tab', 'Backspace', 'Delete', 'Insert', 'Return', 'Enter', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown']);

function isShortcutAccelerator(value) {
  if (typeof value !== 'string' || value.length > 64) return false;
  const parts = value.split('+');
  if (parts.length < 1 || parts.length > 5) return false;
  const key = parts[parts.length - 1];
  const functionKey = /^F([1-9]|1\d|2[0-4])$/.test(key);
  const keyOk = /^[A-Z0-9]$/.test(key) || SHORTCUT_KEYS.has(key) || functionKey;
  if (!keyOk) return false;
  const mods = parts.slice(0, -1);
  if (mods.length === 0) return functionKey;
  return mods.every((mod) => SHORTCUT_MODIFIERS.has(mod));
}

function shortcutsFile() {
  return path.join(app.getPath('userData'), 'clubbox-shortcuts.json');
}

function readShortcutFile() {
  try {
    if (!fs.existsSync(shortcutsFile())) return null;
    const parsed = JSON.parse(fs.readFileSync(shortcutsFile(), 'utf8'));
    return sanitizeShortcuts(parsed);
  } catch {
    return null;
  }
}

function sanitizeShortcuts(input) {
  if (!input || typeof input !== 'object') return {};
  const out = {};
  const seen = new Set();
  for (const action of SHORTCUT_ACTIONS) {
    if (!Object.prototype.hasOwnProperty.call(input, action)) continue;
    const value = input[action];
    if (value === '') {
      out[action] = '';
      continue;
    }
    if (!isShortcutAccelerator(value) || seen.has(value)) continue;
    seen.add(value);
    out[action] = value;
  }
  return out;
}

let registeredAccelerators = [];

function sendGlobalShortcut(action) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('clubbox:global-shortcut', action);
}

// globalShortcut has no keyup, so these are toggle-to-talk presses.
function applyGlobalShortcuts(map) {
  for (const accelerator of registeredAccelerators) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      // The shortcut was already released.
    }
  }
  registeredAccelerators = [];
  const failed = [];
  for (const action of SHORTCUT_ACTIONS) {
    const accelerator = map[action];
    if (!accelerator) continue;
    try {
      const ok = globalShortcut.register(accelerator, () => sendGlobalShortcut(action));
      if (!ok) failed.push(action);
      else registeredAccelerators.push(accelerator);
    } catch {
      failed.push(action);
    }
  }
  return failed;
}

ipcMain.handle('clubbox:shortcuts-get', (event) => {
  if (!isTrustedSender(event)) return null;
  return readShortcutFile();
});

ipcMain.handle('clubbox:shortcuts-set', (event, shortcuts) => {
  if (!isTrustedSender(event)) return { ok: false, failed: [] };
  const clean = sanitizeShortcuts(shortcuts);
  try {
    const file = shortcutsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(clean));
  } catch {
    // Registration can still apply for this session.
  }
  return { ok: true, failed: applyGlobalShortcuts(clean) };
});

ipcMain.handle('clubbox:has-web-session', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, hasSession: false };
  const hasSession = await hasClubhouseSessionCookie();
  return { ok: true, hasSession, authReady: signInAuthReady };
});

ipcMain.handle('clubbox:open-signin', async (event, bounds) => {
  if (!isTrustedSender(event)) return { ok: false };
  return showEmbeddedSignIn(normalizeBounds(bounds));
});

ipcMain.handle('clubbox:embedded-signin-show', async (event, bounds) => {
  if (!isTrustedSender(event)) return { ok: false };
  return showEmbeddedSignIn(normalizeBounds(bounds));
});

ipcMain.handle('clubbox:embedded-signin-hide', (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  hideEmbeddedSignIn();
  return { ok: true };
});

ipcMain.handle('clubbox:embedded-signin-set-bounds', (event, bounds) => {
  if (!isTrustedSender(event)) return { ok: false };
  setEmbeddedSignInBounds(normalizeBounds(bounds));
  return { ok: true };
});

ipcMain.handle('clubbox:set-zoom', (event, factor) => {
  if (!isTrustedSender(event)) return { ok: false };
  const value = typeof factor === 'number' && Number.isFinite(factor) ? factor : 1;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(Math.max(0.5, Math.min(2, value)));
  }
  return { ok: true };
});

ipcMain.handle('clubbox:set-native-theme', (event, source) => {
  if (!isTrustedSender(event)) return { ok: false };
  const next = source === 'light' || source === 'dark' || source === 'system' ? source : 'system';
  nativeTheme.themeSource = next;
  return { ok: true };
});

ipcMain.handle('clubbox:desktop-notification', (event, payload) => {
  if (!isTrustedSender(event)) return { ok: false };
  if (!Notification.isSupported()) return { ok: false };
  const { title, body } = sanitizeNotificationPayload(payload);
  const note = new Notification({ title, body });
  note.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });
  note.show();
  return { ok: true };
});

ipcMain.handle('clubbox:close-signin', (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  hideEmbeddedSignIn();
  return { ok: true };
});

ipcMain.handle('clubbox:api-log-append', (event, record) => {
  if (!isTrustedSender(event)) return { ok: false };
  try {
    const safe = sanitizeApiLogAppend(record);
    appendApiLog(app.getPath('userData'), {
      endpoint: safe.endpoint,
      body: Object.fromEntries(safe.bodyKeys.map((key) => [key, 'redacted'])),
      status: safe.status,
      ok: safe.ok,
      responseBody: safe.error ? JSON.stringify({ error_message: safe.error }) : '{}',
      appVersion: safe.appVersion || CH_WEB_APP_VERSION,
      kind: safe.kind,
      timestamp: safe.timestamp,
    });
    return { ok: true };
  } catch (err) {
    console.warn('[Clubbox] api-log-append failed:', err);
    return { ok: false };
  }
});

ipcMain.handle('clubbox:api-log-stats', (event) => {
  if (!isTrustedSender(event)) return { ok: false, days: 0, bytes: 0 };
  if (!isAllowedShellChannel('clubbox:api-log-stats')) return { ok: false, days: 0, bytes: 0 };
  try {
    const summary = summarizeApiLog(app.getPath('userData'));
    return { ok: true, days: summary.days, bytes: summary.bytes };
  } catch (err) {
    console.warn('[Clubbox] api-log-stats failed:', err);
    return { ok: false, days: 0, bytes: 0 };
  }
});

ipcMain.handle('clubbox:open-api-log-folder', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, reason: 'unauthorized' };
  if (!isAllowedShellChannel('clubbox:open-api-log-folder')) return { ok: false, reason: 'denied' };
  try {
    const dir = apiLogDir(app.getPath('userData'));
    fs.mkdirSync(dir, { recursive: true });
    const result = await shell.openPath(dir);
    return { ok: !result, reason: result || undefined };
  } catch (err) {
    console.warn('[Clubbox] open-api-log-folder failed:', err);
    return { ok: false, reason: 'failed' };
  }
});

function handleRecording(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) return { ok: false, reason: 'unauthorized' };
    return handler(...args);
  });
}
handleRecording('clubbox:recording-start', (name) => (
  lifecycleBusy || lifecycleAllowClose ? { ok: false, reason: 'closing' } : recordingWriter.start(name)
));
handleRecording('clubbox:recording-append', (id, seq, chunk) => recordingWriter.append(id, seq, chunk));
handleRecording('clubbox:recording-chapters', (id, text) => recordingWriter.writeChapters(id, text));
handleRecording('clubbox:recording-finish', (id) => recordingWriter.finish(id));
handleRecording('clubbox:recording-recovered', () => ({ ok: true, names: recordingWriter.takeRecovered() }));
handleRecording('clubbox:recording-open-folder', async () => {
  if (!isAllowedShellChannel('clubbox:recording-open-folder')) return { ok: false, reason: 'denied' };
  try {
    const dir = recordingFolder();
    if (!fs.existsSync(dir)) return { ok: false, reason: 'missing' };
    const result = await shell.openPath(dir);
    return { ok: !result, reason: result || undefined };
  } catch {
    return { ok: false, reason: 'failed' };
  }
});

ipcMain.handle('clubbox:run-api-triage', (event) => {
  if (!isTrustedSender(event)) return { ok: false, promotions: [], failures: [] };
  try {
    return runStartupTriage(app.getPath('userData'));
  } catch (err) {
    console.warn('[Clubbox] run-api-triage failed:', err);
    return { ok: false, promotions: [], failures: [] };
  }
});

ipcMain.handle('clubbox:clear-web-session', async (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  hideEmbeddedSignIn();
  try {
    await session.defaultSession.clearStorageData({
      origin: 'https://www.clubhouse.com',
    });
    const cookies = await session.defaultSession.cookies.get({ domain: '.clubhouse.com' });
    await Promise.all(cookies.map((cookie) => session.defaultSession.cookies.remove(
      `https://${cookie.domain.replace(/^\./, '')}${cookie.path || '/'}`,
      cookie.name,
    )));
    try {
      fs.unlinkSync(path.join(app.getPath('userData'), 'web-session-ok'));
    } catch {
      // ignore
    }
  } catch (err) {
    console.warn('[Clubbox] clear-web-session failed:', err);
  }
  return { ok: true };
});

const WEB_AUTH_ENDPOINTS = {
  start_phone_number_web_auth: '/web_api/start_phone_number_web_auth',
  complete_phone_number_web_auth: '/web_api/complete_phone_number_web_auth',
  resend_phone_number_auth: '/web_api/resend_phone_number_auth',
};

// Shared with src/api/client.ts. Chat methods stay as configured until a capture
// in docs/api/web-api.md confirms them. get_channel and unfollow are omitted, so
// web sign-in shows that live updates are unavailable instead of failing silently.
const WEB_SESSION_PATHS = require('./webApiRoutes.json');

let signInWindow = null;
let signInAuthReady = false;
let lastSignInNotice = '';
let signInOpenInFlight = false;
let signInUrlPoll = null;
let bundleCrawlInFlight = null;
let bundleCrawlAttempt = 0;
let pubnubClient = null;
let lastCookieLogSig = '';

function normalizeBounds(bounds) {
  const x = Math.max(0, Math.round(Number(bounds?.x) || 0));
  const y = Math.max(0, Math.round(Number(bounds?.y) || 0));
  const width = Math.max(120, Math.round(Number(bounds?.width) || 480));
  const height = Math.max(160, Math.round(Number(bounds?.height) || 640));
  return { x, y, width, height };
}

function markSignInAuthReady(reason) {
  if (signInAuthReady) {
    notifyWebSessionMaybe(`ready:${reason}:${Date.now()}`, { force: true });
    return;
  }
  signInAuthReady = true;
  console.log('[web] auth ready:', reason);
  notifySignInProgress('ready');
  notifyWebSessionMaybe(`ready:${reason}:${Date.now()}`, { force: true });
}

function stopSignInUrlPoll() {
  if (signInUrlPoll) {
    clearInterval(signInUrlPoll);
    signInUrlPoll = null;
  }
}

function signInWindowPath() {
  if (!signInWindow || signInWindow.isDestroyed()) return '';
  try {
    return new URL(signInWindow.webContents.getURL()).pathname;
  } catch {
    return '';
  }
}

function inspectSignInLocation(url, reason) {
  const target = url || (signInWindow && !signInWindow.isDestroyed() ? signInWindow.webContents.getURL() : '');
  if (!urlLooksSignedIn(target) || signInAuthReady) return;
  markSignInAuthReady(`${reason}:${signInWindowPath() || 'home'}`);
  notifySignInProgress('home');
}

function startSignInUrlPoll() {
  if (signInUrlPoll) return;
  signInUrlPoll = setInterval(() => {
    if (!signInWindow || signInWindow.isDestroyed()) {
      stopSignInUrlPoll();
      return;
    }
    inspectSignInLocation(signInWindow.webContents.getURL(), 'poll');
  }, 1000);
}

function hideEmbeddedSignIn() {
  signInOpenInFlight = false;
  stopSignInUrlPoll();
  if (signInWindow && !signInWindow.isDestroyed()) {
    try {
      signInWindow.close();
    } catch {
      // ignore
    }
  }
  signInWindow = null;
  signInAuthReady = false;
  lastSignInNotice = '';
}

function setEmbeddedSignInBounds() {
  // Sign-in uses a dedicated BrowserWindow (not BrowserView bounds).
}

function notifySignInProgress(step) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('clubbox:signin-progress', { step });
}

function focusSignInWindow() {
  if (!signInWindow || signInWindow.isDestroyed()) return;
  try {
    if (signInWindow.isMinimized()) signInWindow.restore();
    signInWindow.show();
    signInWindow.focus();
  } catch {
    // ignore
  }
}

async function showEmbeddedSignIn() {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, reason: 'no-main' };
  try {
    session.defaultSession.setUserAgent(PAGE_UA);
  } catch {
    // ignore
  }
  // Reloading /signin while a *working* session exists can wipe it (me → 403).
  // Only skip the window when we already adopted successfully (web-session-ok).
  // A leftover sessionid without adopt leaves the user stuck if we skip forever.
  try {
    const hasCookie = await hasClubhouseSessionCookie();
    const adopted = fs.existsSync(path.join(app.getPath('userData'), 'web-session-ok'));
    if (hasCookie && adopted) {
      console.log('[web] skip sign-in window — session already adopted');
      markSignInAuthReady('existing-session');
      notifyWebSessionMaybe('existing-session', { force: true });
      return { ok: true, reused: true, existingSession: true };
    }
  } catch {
    // fall through and open the window
  }
  if (signInWindow && !signInWindow.isDestroyed()) {
    focusSignInWindow();
    return { ok: true, reused: true };
  }
  if (signInOpenInFlight) {
    return { ok: true, reused: true, pending: true };
  }
  signInOpenInFlight = true;
  lastSignInNotice = '';
  signInAuthReady = false;
  // Independent BrowserWindow (no parent) — same shape as the API recorder.
  // A parented/narrow window hit WidgetHost errors and never reached complete_phone.
  // Concurrent showEmbeddedSignIn calls must not create a second window (render races).
  const signInPreload = path.join(__dirname, 'signinPreload.cjs');
  signInWindow = new BrowserWindow({
    show: true,
    width: 1100,
    height: 860,
    modal: false,
    title: 'Clubhouse',
    autoHideMenuBar: true,
    webPreferences: signInWindowPrefs(signInPreload, session.defaultSession),
  });
  signInWindow.webContents.setUserAgent(PAGE_UA);
  signInWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSignInAllowedHttps(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: undefined,
          autoHideMenuBar: true,
          webPreferences: signInPopupPrefs(signInPreload, session.defaultSession),
        },
      };
    }
    return { action: 'deny' };
  });
  signInWindow.webContents.on('did-create-window', (child) => {
    try {
      child.webContents.setUserAgent(PAGE_UA);
    } catch {
      // ignore
    }
    // Same navigate guard as the parent sign-in window (27.1).
    child.webContents.on('will-navigate', (event, url) => {
      if (!isSignInAllowedHttps(url)) event.preventDefault();
    });
  });
  signInWindow.webContents.on('will-navigate', (event, url) => {
    if (!isSignInAllowedHttps(url)) event.preventDefault();
  });
  signInWindow.webContents.on('console-message', (event) => {
    const text = String(event?.message || '').slice(0, 240);
    const lvl = Number(event?.level);
    if (lvl < 2) return; // warn + error only
    if (/grecaptcha|recaptcha|otp|auth|phone|credential|NotSupported/i.test(text)) {
      const src = event?.sourceId;
      const ln = event?.line;
      console.warn('[web] signin console:', text, src ? `${src}:${ln}` : '');
    }
  });
  signInWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    console.warn('[web] signin fail-load', errorCode, errorDescription, String(validatedURL || '').slice(0, 120));
  });
  const notice = (_event, url) => {
    inspectSignInLocation(url, 'navigate');
  };
  signInWindow.webContents.on('did-navigate', notice);
  signInWindow.webContents.on('did-redirect-navigation', notice);
  signInWindow.webContents.on('did-navigate-in-page', notice);
  // Do not inject scripts into the sign-in page (fetch/XHR patches, focus() on
  // inputs, synthetic clicks) — they broke the OTP auto-submit, so
  // complete_phone was never sent. Network logging below is passive.
  signInWindow.webContents.on('did-finish-load', () => {
    void extractAgoraAppIdFromSignIn(signInWindow);
    inspectSignInLocation(signInWindow.webContents.getURL(), 'load');
  });
  signInWindow.on('closed', () => {
    stopSignInUrlPoll();
    signInWindow = null;
    signInOpenInFlight = false;
    lastSignInNotice = '';
  });
  startSignInUrlPoll();
  armSignInNetworkWatch();
  attachSignInAuthDebugger(signInWindow);
  console.log('[web] sign-in window open (independent)');
  focusSignInWindow();
  notifySignInProgress('phone');
  void signInWindow.webContents.loadURL('https://www.clubhouse.com/signin', {
    userAgent: PAGE_UA,
    httpReferrer: 'https://www.clubhouse.com/',
  }).finally(() => {
    signInOpenInFlight = false;
  });
  return { ok: true, reused: false };
}

let realtimeConfigRepairChecked = false;

function readRealtimeConfig() {
  try {
    if (!realtimeConfigRepairChecked) {
      realtimeConfigRepairChecked = true;
      repairStaleRealtimeConfig(app.getPath('userData'));
    }
    const file = path.join(app.getPath('userData'), 'realtime-config.json');
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function hasRealtimeKeys() {
  const config = readRealtimeConfig();
  return typeof config.pubnubSubscribeKey === 'string' && config.pubnubSubscribeKey.length > 0
    && typeof config.agoraAppId === 'string' && /^[a-fA-F0-9]{32}$/.test(config.agoraAppId);
}

/** PubNub subscribe URLs carry the room auth token — reject non-PubNub hosts. */
function isAllowedPubNubOrigin(origin) {
  const host = String(origin || '')
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .toLowerCase();
  return /^(?:[a-z0-9-]+\.)*(?:pubnubapi|pubnub)\.com$/.test(host);
}

function pushAgoraAppIdFromConfig() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const config = readRealtimeConfig();
  const appId = typeof config.agoraAppId === 'string' ? config.agoraAppId : null;
  if (appId && /^[a-fA-F0-9]{32}$/.test(appId)) {
    mainWindow.webContents.send('clubbox:agora-app-id', appId);
  }
}

function logRealtimeShape(record) {
  try {
    appendApiLog(app.getPath('userData'), {
      endpoint: record.endpoint,
      method: 'REALTIME',
      path: record.path || record.endpoint,
      status: typeof record.status === 'number' ? record.status : (record.ok ? 200 : 0),
      ok: !!record.ok,
      body: {},
      responseBody: '',
      error: record.error || '',
      appVersion: CH_WEB_APP_VERSION,
      kind: record.kind || 'realtime',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[Clubbox] realtime log failed:', err instanceof Error ? err.message : err);
  }
}

function ensurePubNubClient() {
  if (pubnubClient) return pubnubClient;
  pubnubClient = createPubNubClient({
    fetchFn: (url, init) => session.defaultSession.fetch(url, init),
    onMessage: (message) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send('clubbox:pubnub-message', message);
    },
    onStatus: (status) => {
      if (status?.reconnecting || status?.connected === false) {
        // Shapes only — never log the subscribe URL (contains sub key + auth token).
        const httpStatus = typeof status?.httpStatus === 'number' ? status.httpStatus : 0;
        const reason = typeof status?.reason === 'string' && status.reason
          ? status.reason
          : (status?.reconnecting ? 'reconnecting' : 'disconnected');
        logRealtimeShape({
          endpoint: 'pubnub_status',
          path: 'pubnub_status',
          ok: !!status?.connected,
          status: status?.connected ? 200 : (httpStatus || 0),
          error: reason,
          kind: 'realtime',
        });
      }
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send('clubbox:pubnub-status', status);
    },
  });
  return pubnubClient;
}

function scheduleBundleCrawl(options = {}) {
  if (bundleCrawlInFlight) return bundleCrawlInFlight;
  const force = options.force === true;
  // Runtime never writes project artifacts (packaged app.asar is read-only; shipping route table must not change at runtime).
  const crawler = createBundleCrawler({
    userDataPath: app.getPath('userData'),
    projectRoot: path.join(__dirname, '..'),
    writeProjectArtifacts: false,
    fetchFn: (url, init) => session.defaultSession.fetch(url, init),
  });
  bundleCrawlInFlight = crawler.crawl({ force }).then((result) => {
    if (result.ok && result.reason === 'crawled') {
      console.log(`[Clubbox] bundle crawl done buildId=${result.buildId} chunks=${result.chunks}`);
      bundleCrawlAttempt = 0;
      // Do not write web-session-ok here — crawl works without cookies; me success owns that flag.
      logRealtimeShape({ endpoint: 'bundle_crawl', path: 'bundle_crawl', ok: true, status: 200, kind: 'realtime' });
    } else if (result.ok && result.reason === 'cache_hit') {
      console.log(`[Clubbox] bundle crawl cache hit buildId=${result.buildId}`);
      bundleCrawlAttempt = 0;
    } else {
      console.warn('[Clubbox] bundle crawl skipped:', result.reason);
      logRealtimeShape({
        endpoint: 'bundle_crawl',
        path: 'bundle_crawl',
        ok: false,
        status: 0,
        error: String(result.reason || 'skipped'),
        kind: 'realtime',
      });
      scheduleBundleCrawlRetry();
    }
    pushAgoraAppIdFromConfig();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('clubbox:realtime-config', {
        hasKeys: hasRealtimeKeys(),
        reason: result.reason || null,
      });
    }
    return result;
  }).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[Clubbox] bundle crawl failed:', message);
    logRealtimeShape({
      endpoint: 'bundle_crawl',
      path: 'bundle_crawl',
      ok: false,
      status: 0,
      error: message.slice(0, 120),
      kind: 'realtime',
    });
    scheduleBundleCrawlRetry();
    return { ok: false, reason: 'error' };
  }).finally(() => {
    bundleCrawlInFlight = null;
  });
  return bundleCrawlInFlight;
}

function scheduleBundleCrawlRetry() {
  bundleCrawlAttempt += 1;
  if (bundleCrawlAttempt > 4) return;
  const delay = Math.min(60_000, 5_000 * (2 ** (bundleCrawlAttempt - 1)));
  setTimeout(() => {
    scheduleBundleCrawl();
  }, delay);
}

function notifyWebSessionMaybe(reason, options = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const force = options.force === true;
  if (!force && reason && lastSignInNotice === reason) return;
  if (reason) lastSignInNotice = reason;
  mainWindow.webContents.send('clubbox:web-session-maybe');
  scheduleBundleCrawl();
}

let cookieNotifyTimer = null;
let cookieWatchArmed = false;
let signInNetworkWatchArmed = false;
function armWebSessionCookieWatch() {
  if (cookieWatchArmed) return;
  cookieWatchArmed = true;
  session.defaultSession.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (removed || !cookie || !signInWindow) return;
    const domain = String(cookie.domain || '').toLowerCase();
    if (!domain.includes('clubhouse.com')) return;
    const name = String(cookie.name || '');
    console.log('[web] cookie set:', name);
    if (cookieLooksLikeSession(cookie)) {
      markSignInAuthReady(`cookie:${name}`);
    }
    if (cookieNotifyTimer) clearTimeout(cookieNotifyTimer);
    cookieNotifyTimer = setTimeout(() => {
      cookieNotifyTimer = null;
      if (signInAuthReady) {
        notifyWebSessionMaybe(`cookie:${cookie.name}:${Date.now()}`, { force: true });
      }
    }, 500);
  });
}

function probeSignInDom(reason) {
  if (!signInWindow || signInWindow.isDestroyed()) return;
  void signInWindow.webContents.executeJavaScript(`
    (() => {
      const inputs = Array.from(document.querySelectorAll('input')).map((el) => ({
        type: el.type || '',
        inputMode: el.inputMode || '',
        name: el.name || '',
        maxLength: el.maxLength || 0,
        disabled: !!el.disabled,
        autocomplete: el.autocomplete || '',
      }));
      const buttons = Array.from(document.querySelectorAll('button')).map((el) => ({
        text: (el.innerText || '').trim().slice(0, 40),
        disabled: !!el.disabled,
      }));
      const bodyText = (document.body && document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 240);
      return {
        href: location.href,
        title: document.title || '',
        inputs,
        buttons: buttons.slice(0, 12),
        bodyText,
      };
    })()
  `).then((snap) => {
    console.log('[web] signin dom', reason, JSON.stringify(snap));
  }).catch((err) => {
    console.warn('[web] signin dom probe failed', reason, err instanceof Error ? err.message : err);
  });
}

const SIGNIN_AUTH_URL = /web_api\/(start|resend|complete|call)_phone/i;

/**
 * Shape of an auth request/response for the log. Phone numbers keep only the
 * dial-code prefix, codes/tokens only their length — never the values.
 */
function summarizeAuthPayload(data, depth = 0) {
  if (data == null || typeof data !== 'object') return data === undefined ? null : typeof data;
  if (Array.isArray(data)) return `array:${data.length}`;
  const out = {};
  for (const [key, value] of Object.entries(data).slice(0, 32)) {
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      out[key] = value;
    } else if (typeof value === 'string') {
      if (/phone/i.test(key)) {
        // TR mobiles are +90 + 10 digits; a typed trunk "0" (+9005…) silently gets no SMS.
        const digits = value.replace(/\D/g, '');
        const national = digits.startsWith('90') ? digits.slice(2) : '';
        out[key] = `${value.slice(0, 3)}…(chars:${value.length} digits:${digits.length}${national.startsWith('0') ? ' LEADING-0' : ''}${/\s|-/.test(value) ? ' has-space' : ''})`;
      }
      else if (/code|token|csrf|session|secret|key|auth|email/i.test(key)) out[key] = `[str:${value.length}]`;
      else out[key] = value.slice(0, 160);
    } else if (typeof value === 'object' && depth < 2) {
      out[key] = summarizeAuthPayload(value, depth + 1);
    } else {
      out[key] = typeof value;
    }
  }
  return out;
}

function parseAuthBody(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    try {
      return Object.fromEntries(new URLSearchParams(text));
    } catch {
      return { raw: `[text:${text.length}]` };
    }
  }
}

const { stripTrunkZeroFromAuthBody, headersWithContentLength } = require('./phoneAuthFix.cjs');

/** Read start/resend/complete phone bodies via CDP — passive, nothing runs in the page. */
function attachSignInAuthDebugger(win) {
  const dbg = win?.webContents?.debugger;
  if (!dbg) return;
  try {
    dbg.attach('1.3');
  } catch (err) {
    console.warn('[web] auth debugger attach failed', err instanceof Error ? err.message : err);
    return;
  }
  const tracked = new Map();
  dbg.on('message', (_event, method, params) => {
    if (method === 'Network.requestWillBeSent') {
      const url = String(params?.request?.url || '');
      if (!SIGNIN_AUTH_URL.test(url)) return;
      const endpoint = url.replace(/^https:\/\/[^/]+/, '').split('?')[0];
      tracked.set(params.requestId, endpoint);
      const post = params.request.postData;
      if (post) {
        console.log('[web] auth req', endpoint, JSON.stringify(summarizeAuthPayload(parseAuthBody(post))));
      } else if (params.request.hasPostData) {
        dbg.sendCommand('Network.getRequestPostData', { requestId: params.requestId })
          .then((r) => console.log('[web] auth req', endpoint, JSON.stringify(summarizeAuthPayload(parseAuthBody(r?.postData)))))
          .catch(() => {});
      }
      return;
    }
    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      const endpoint = tracked.get(params?.requestId);
      if (!endpoint) return;
      tracked.delete(params.requestId);
      if (method === 'Network.loadingFailed') {
        console.warn('[web] auth resp failed', endpoint, params?.errorText || '');
        return;
      }
      dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId })
        .then((r) => {
          const text = r?.base64Encoded ? Buffer.from(r.body || '', 'base64').toString('utf8') : r?.body;
          console.log('[web] auth resp', endpoint, JSON.stringify(summarizeAuthPayload(parseAuthBody(text))));
        })
        .catch((err) => console.warn('[web] auth resp body unavailable', endpoint, err instanceof Error ? err.message : err));
    }
  });
  dbg.on('message', (_event, method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    const requestId = params?.requestId;
    const passThrough = () => dbg.sendCommand('Fetch.continueRequest', { requestId }).catch(() => {});
    try {
      const fixed = stripTrunkZeroFromAuthBody(params?.request?.postData);
      if (!fixed) {
        void passThrough();
        return;
      }
      // Keep Content-Length in sync — a stale length after stripping +900→+90
      // was a likely reason Clubhouse returned success without sending SMS.
      console.log(
        '[web] phone_number: removed leading 0 after +90 →',
        JSON.stringify(summarizeAuthPayload(parseAuthBody(fixed))),
      );
      dbg.sendCommand('Fetch.continueRequest', {
        requestId,
        postData: Buffer.from(fixed, 'utf8').toString('base64'),
        headers: headersWithContentLength(params?.request?.headers, fixed),
      }).catch((err) => {
        console.warn('[web] phone rewrite continue failed', err instanceof Error ? err.message : err);
        void passThrough();
      });
    } catch (err) {
      console.warn('[web] phone rewrite skipped', err instanceof Error ? err.message : err);
      void passThrough();
    }
  });
  dbg.sendCommand('Network.enable').catch((err) => {
    console.warn('[web] auth debugger Network.enable failed', err instanceof Error ? err.message : err);
  });
  dbg.sendCommand('Fetch.enable', {
    patterns: [{ urlPattern: '*://*clubhouse.com/web_api/*phone_number*', requestStage: 'Request' }],
  }).catch((err) => {
    console.warn('[web] auth debugger Fetch.enable failed', err instanceof Error ? err.message : err);
  });
  win.on('closed', () => {
    try { dbg.detach(); } catch { /* ignore */ }
  });
}

function armSignInNetworkWatch() {
  if (signInNetworkWatchArmed) return;
  signInNetworkWatchArmed = true;
  session.defaultSession.webRequest.onCompleted(
    { urls: ['https://www.clubhouse.com/*', 'https://clubhouse.com/*'] },
    (details) => {
      if (!signInWindow) return;
      const type = String(details.resourceType || '');
      if (type !== 'xhr' && type !== 'fetch') return;
      const path = String(details.url || '').replace(/^https:\/\/www\.clubhouse\.com/, '');
      // Skip noisy analytics.
      if (/google-analytics|\/collect|_ga|stripe/i.test(path)) return;
      console.log('[web] xhr', details.method, path.slice(0, 120), details.statusCode);
      if (/complete_phone|verify|confirm_otp|check_waitlist|web_api\/me|start_phone|resend_phone/i.test(path)) {
        if (details.statusCode >= 400) {
          console.warn('[web] auth xhr failed', details.statusCode, path.slice(0, 120));
        }
        if (/start_phone/i.test(path) && details.statusCode >= 200 && details.statusCode < 400) {
          // HTTP 200 does NOT guarantee an SMS was sent (no account / wrong country).
          console.log('[web] phone step OK (HTTP', details.statusCode, ') — SMS only if this number already has a Clubhouse account; check +90 then Click to resend');
          notifySignInProgress('otp');
          setTimeout(() => probeSignInDom('after-start-phone'), 800);
        }
        if (/resend_phone/i.test(path) && details.statusCode >= 200 && details.statusCode < 400) {
          console.log('[web] resend OK (HTTP', details.statusCode, ') — still no SMS ⇒ wrong country or no Clubhouse account on that number');
          notifySignInProgress('otp');
          setTimeout(() => probeSignInDom('after-resend'), 800);
        }
        if (/complete_phone|verify|confirm_otp/i.test(path)) {
          setTimeout(() => probeSignInDom(`after-${path.split('/').pop()}`), 400);
        }
      }
      if (details.statusCode >= 200 && details.statusCode < 400) {
        if (/complete_phone|verify|confirm_otp|check_waitlist|web_api\/me/i.test(path) && !/start_phone|resend_phone/i.test(path)) {
          // /me 200 means the SPA itself is authenticated.
          if (/web_api\/me/i.test(path) && details.statusCode === 200) {
            markSignInAuthReady('spa-me-200');
          } else if (/complete_phone|verify|confirm_otp/i.test(path)) {
            markSignInAuthReady(`xhr:${path.split('?')[0]}`);
          }
        }
      }
    },
  );
}

async function extractAgoraAppIdFromSignIn(view) {
  if (!view?.webContents || view.webContents.isDestroyed() || !mainWindow || mainWindow.isDestroyed()) return;
  try {
    const appId = await view.webContents.executeJavaScript(`
      (() => {
        const patterns = [
          /NEXT_PUBLIC_AGORA_KEY["']?\\s*[:=]\\s*["']([a-fA-F0-9]{32})["']/,
          /agora\\s*:\\s*\\{\\s*key\\s*:\\s*["']([a-fA-F0-9]{32})["']/,
        ];
        for (const el of document.querySelectorAll('script')) {
          const text = el.textContent || '';
          for (const re of patterns) {
            const match = text.match(re);
            if (match) return match[1];
          }
        }
        return null;
      })()
    `);
    if (typeof appId === 'string' && /^[a-fA-F0-9]{32}$/.test(appId)) {
      mainWindow.webContents.send('clubbox:agora-app-id', appId);
    }
  } catch (err) {
    console.warn('[Clubbox] agora key scan failed:', err);
  }
}

function expandRoutePath(route, body) {
  const template = route.path || '';
  const pathParams = Array.isArray(route.pathParams) ? route.pathParams : [];
  const payload = body && typeof body === 'object' ? { ...body } : {};
  if (!template.includes('{')) {
    return { pathName: template, body: payload };
  }
  const pathName = template.replace(/\{(\w+)\}/g, (_, key) => {
    let value = payload[key];
    if (value == null && key === 'id') value = payload.highlight_id;
    if (value == null) {
      throw new Error(`Missing path param ${key} for ${template}`);
    }
    delete payload[key];
    if (key === 'id') delete payload.highlight_id;
    return encodeURIComponent(String(value));
  });
  for (const key of pathParams) {
    delete payload[key];
  }
  return { pathName, body: payload };
}

function webSessionUrl(pathName, method, body) {
  const base = `https://www.clubhouse.com${pathName}`;
  if (method !== 'GET' || !body || typeof body !== 'object') return base;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) {
    if (value == null) continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

function logResponseShape(endpoint, text) {
  if (
    endpoint !== 'join_channel'
    && endpoint !== 'get_channels'
    && endpoint !== 'search_users'
    && endpoint !== 'get_edge_stories'
    && endpoint !== 'get_notifications'
  ) return;
  try {
    const parsed = JSON.parse(text);
    const keys = parsed && typeof parsed === 'object' ? Object.keys(parsed) : [];
    console.log('[web]', endpoint, 'keys', keys.join(','));
    const nested = parsed && parsed.channel;
    if (nested && typeof nested === 'object') {
      console.log('[web]', endpoint, 'channel keys', Object.keys(nested).join(','));
    }
    const first = Array.isArray(parsed?.items)
      ? parsed.items[0]
      : (Array.isArray(parsed?.activities)
        ? parsed.activities[0]
        : (Array.isArray(parsed?.notifications) ? parsed.notifications[0] : null));
    if (first && typeof first === 'object') {
      console.log('[web]', endpoint, 'item keys', Object.keys(first).join(','));
      const inner = first.channel;
      if (inner && typeof inner === 'object') {
        console.log('[web]', endpoint, 'item.channel keys', Object.keys(inner).join(','));
      }
    }
  } catch {
    // Shape logging is diagnostic only.
  }
}

function authSession() {
  if (signInWindow && !signInWindow.isDestroyed()) {
    return signInWindow.webContents.session;
  }
  return session.defaultSession;
}

async function listClubhouseCookies(sess) {
  const byUrl = await sess.cookies.get({ url: 'https://www.clubhouse.com' });
  const byDomain = await sess.cookies.get({ domain: '.clubhouse.com' });
  const map = new Map();
  for (const cookie of [...byUrl, ...byDomain]) {
    map.set(`${cookie.name}|${cookie.domain}|${cookie.path}`, cookie);
  }
  return [...map.values()];
}

async function hasClubhouseSessionCookie(sess = session.defaultSession) {
  const cookies = await listClubhouseCookies(sess);
  return cookies.some((cookie) => cookieLooksLikeSession(cookie));
}

async function syncClubhouseCookiesToDefault(sourceSession) {
  if (!sourceSession || sourceSession === session.defaultSession) return 0;
  const cookies = await listClubhouseCookies(sourceSession);
  let written = 0;
  for (const cookie of cookies) {
    const domain = cookie.domain || 'clubhouse.com';
    const host = domain.startsWith('.') ? domain.slice(1) : domain;
    try {
      await session.defaultSession.cookies.set({
        url: `https://${host}${cookie.path || '/'}`,
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        expirationDate: cookie.expirationDate,
        sameSite: cookie.sameSite,
      });
      written += 1;
    } catch (err) {
      console.warn('[Clubbox] cookie sync failed:', cookie.name, err instanceof Error ? err.message : err);
    }
  }
  return written;
}

async function probeMeInSignInPage() {
  if (!signInWindow || signInWindow.isDestroyed()) return null;
  try {
    return await signInWindow.webContents.executeJavaScript(`
      (async () => {
        const match = document.cookie.split(';').map((s) => s.trim()).find((s) => s.startsWith('csrftoken='));
        const csrf = match ? decodeURIComponent(match.slice('csrftoken='.length)) : '';
        const res = await fetch('https://www.clubhouse.com/web_api/me', {
          method: 'POST',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json; charset=utf-8',
            'X-CSRFToken': csrf,
            'CH-Web-AppVersion': ${JSON.stringify(CH_WEB_APP_VERSION)},
            'CH-Web-Version': ${JSON.stringify(CH_WEB_APP_VERSION)},
            'User-Agent': ${JSON.stringify(PAGE_UA)},
          },
          body: '{}',
        });
        return { status: res.status, ok: res.ok, body: await res.text() };
      })()
    `);
  } catch (err) {
    console.warn('[Clubbox] in-page me probe failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function postWithWebSession(endpoint, body) {
  const route = WEB_SESSION_PATHS[endpoint];
  if (!route) {
    return {
      ok: false,
      status: 0,
      body: JSON.stringify({ error_message: 'This action is not available on the web session yet.' }),
    };
  }
  const sess = authSession();
  const allCookies = await listClubhouseCookies(sess);
  const hasSession = allCookies.some((cookie) => cookieLooksLikeSession(cookie));
  const signedInSurface = pathLooksSignedIn(signInWindowPath());
  // Never call /me until we have a real session cookie, an auth-ready signal,
  // or the official window is already on Clubhouse /home (SPA may skip nav events).
  if (endpoint === 'me' && !hasSession && !signInAuthReady && !signedInSurface) {
    return {
      ok: false,
      status: 0,
      body: JSON.stringify({ error_message: 'waiting_for_signin' }),
    };
  }
  const csrf = allCookies.find((cookie) => cookie.name === 'csrftoken')?.value || '';
  // Throttle: every web_api call used to dump this line (floods the console).
  const cookieSig = `${allCookies.map((cookie) => cookie.name).join(',')}|${csrf ? 1 : 0}|${signInAuthReady ? 1 : 0}|${hasSession ? 1 : 0}`;
  if (cookieSig !== lastCookieLogSig) {
    lastCookieLogSig = cookieSig;
    console.log(
      '[web] session cookies',
      allCookies.map((cookie) => cookie.name).join(',') || '(none)',
      'csrf',
      csrf ? 'yes' : 'no',
      'authReady',
      signInAuthReady,
      'hasSession',
      hasSession,
    );
  }
  const method = route.method || 'POST';
  let pathName;
  let requestBody;
  try {
    ({ pathName, body: requestBody } = expandRoutePath(route, body));
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: JSON.stringify({ error_message: err instanceof Error ? err.message : String(err) }),
    };
  }

  let status = 0;
  let ok = false;
  let text = '';

  // Prefer an in-page fetch while the sign-in window is open — it sends
  // HttpOnly cookies the same way the Clubhouse SPA does.
  if (endpoint === 'me' && signInWindow && !signInWindow.isDestroyed() && (signInAuthReady || signedInSurface)) {
    const probed = await probeMeInSignInPage();
    if (probed && typeof probed.status === 'number') {
      status = probed.status;
      ok = !!probed.ok;
      text = typeof probed.body === 'string' ? probed.body : '';
      console.log('[web] me via sign-in page', status);
    }
  }

  if (!status) {
    const response = await sess.fetch(webSessionUrl(pathName, method, requestBody), {
      method,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json; charset=utf-8',
        'X-CSRFToken': csrf,
        'CH-Web-AppVersion': CH_WEB_APP_VERSION,
        'CH-Web-Version': CH_WEB_APP_VERSION,
        'User-Agent': PAGE_UA,
        Origin: 'https://www.clubhouse.com',
        Referer: 'https://www.clubhouse.com/home',
      },
      body: method === 'GET' ? undefined : JSON.stringify(requestBody ?? {}),
    });
    status = response.status;
    ok = response.ok;
    text = await response.text();
    console.log('[web]', endpoint, status);
  }

  if (!ok && (status === 403 || status === 401)) {
    const snippet = String(text || '').replace(/\s+/g, ' ').slice(0, 160);
    console.log('[web]', endpoint, 'error body:', snippet || '(empty)');
  }

  logResponseShape(endpoint, text);
  if (ok && endpoint === 'me') {
    const synced = await syncClubhouseCookiesToDefault(sess);
    try {
      fs.writeFileSync(path.join(app.getPath('userData'), 'web-session-ok'), '1');
    } catch {
      // ignore
    }
    console.log('[web] me ok; cookies synced to defaultSession:', synced);
  } else if (!ok && endpoint === 'me' && (status === 403 || status === 401)) {
    // Stale marker + leftover cookie made the sign-in window skip forever.
    try {
      fs.unlinkSync(path.join(app.getPath('userData'), 'web-session-ok'));
    } catch {
      // ignore
    }
  }
  try {
    appendApiLog(app.getPath('userData'), {
      endpoint,
      body: requestBody && typeof requestBody === 'object' ? Object.fromEntries(
        Object.keys(requestBody).map((key) => [key, typeof requestBody[key]]),
      ) : {},
      status,
      ok,
      responseBody: text,
      appVersion: CH_WEB_APP_VERSION,
      kind: 'web_api',
    });
  } catch (err) {
    console.warn('[Clubbox] api-log write failed:', err);
  }
  return { ok, status, body: text };
}

ipcMain.handle('clubbox:ensure-realtime-config', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, reason: 'unauthorized' };
  const pending = scheduleBundleCrawl();
  const result = pending ? await pending : { ok: hasRealtimeKeys(), reason: hasRealtimeKeys() ? 'ready' : 'missing' };
  return {
    ok: !!result?.ok || hasRealtimeKeys(),
    reason: result?.reason || (hasRealtimeKeys() ? 'ready' : 'missing_keys'),
    hasKeys: hasRealtimeKeys(),
  };
});

ipcMain.handle('clubbox:connection-status', async (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  const config = readRealtimeConfig();
  const hub = pubnubClient;
  return {
    ok: true,
    webSession: fs.existsSync(path.join(app.getPath('userData'), 'web-session-ok')),
    realtimeKeys: hasRealtimeKeys(),
    pubnubConnected: !!(hub && typeof hub.isConnected === 'function' ? hub.isConnected() : false),
    agoraAppIdPresent: typeof config.agoraAppId === 'string' && /^[a-fA-F0-9]{32}$/.test(config.agoraAppId),
  };
});

function microphoneAccessStatus() {
  try {
    if (typeof systemPreferences.getMediaAccessStatus === 'function') {
      return systemPreferences.getMediaAccessStatus('microphone');
    }
  } catch {
    // older Electron
  }
  return 'unknown';
}

ipcMain.handle('clubbox:mic-access-status', async (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  const status = microphoneAccessStatus();
  return { ok: true, status };
});

ipcMain.handle('clubbox:open-mic-settings', async (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  try {
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:privacy-microphone');
    } else if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone');
    } else {
      return { ok: false, reason: 'unsupported' };
    }
    return { ok: true };
  } catch (err) {
    console.warn('[Clubbox] open mic settings failed:', err instanceof Error ? err.message : err);
    return { ok: false };
  }
});

ipcMain.handle('clubbox:pubnub-subscribe', async (event, payload) => {
  if (!isTrustedSender(event)) return { ok: false, reason: 'unauthorized' };
  const config = readRealtimeConfig();
  const subscribeKey = typeof config.pubnubSubscribeKey === 'string' ? config.pubnubSubscribeKey : null;
  if (!subscribeKey) {
    scheduleBundleCrawl();
    logRealtimeShape({
      endpoint: 'pubnub_subscribe',
      path: 'pubnub_subscribe',
      ok: false,
      status: 0,
      error: 'missing_subscribe_key',
      kind: 'realtime',
    });
    return { ok: false, reason: 'missing_subscribe_key' };
  }
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'invalid_payload' };
  const channelId = String(payload.channelId || '');
  const token = String(payload.token || '');
  const origin = String(payload.origin || 'clubhouse.pubnubapi.com');
  const uuid = String(payload.uuid || 'clubbox');
  if (!channelId || !token) return { ok: false, reason: 'missing_channel_or_token' };
  if (!isAllowedPubNubOrigin(origin)) return { ok: false, reason: 'invalid_origin' };
  // Only the room's own Clubhouse channels (users.*, channel_user.*, channel_all.*, channel_speakers.*).
  const channels = Array.isArray(payload.channels)
    ? payload.channels
      .filter((name) => typeof name === 'string' && /^(users|channel_user|channel_all|channel_speakers)\.[A-Za-z0-9_.-]{1,80}$/.test(name))
      .slice(0, 6)
    : [];
  ensurePubNubClient().start({
    channelId,
    channels,
    token,
    origin,
    uuid,
    heartbeat: payload.heartbeat,
    timeToken: payload.timeToken,
  }, subscribeKey);
  logRealtimeShape({
    endpoint: 'pubnub_subscribe',
    path: 'pubnub_subscribe',
    ok: true,
    status: 200,
    kind: 'realtime',
  });
  return { ok: true, reason: 'subscribed' };
});

ipcMain.handle('clubbox:pubnub-resubscribe', async (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  ensurePubNubClient().resubscribe();
  return { ok: true };
});

ipcMain.handle('clubbox:pubnub-set-paused', async (event, paused) => {
  if (!isTrustedSender(event)) return { ok: false, reason: 'unauthorized' };
  ensurePubNubClient().setBackgroundPaused(!!paused);
  return { ok: true };
});

ipcMain.handle('clubbox:pubnub-unsubscribe', async (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  ensurePubNubClient().stop();
  return { ok: true };
});

ipcMain.handle('ch:request', async (event, payload) => {
  if (!isTrustedSender(event)) {
    return { ok: false, status: 0, body: 'Unauthorized frame' };
  }
  const endpoint = String(payload?.endpoint || '').replace(/^\//, '');
  if (!/^[a-z0-9_]+$/i.test(endpoint) || !isAllowedEndpoint(endpoint)) {
    return { ok: false, status: 0, body: 'Endpoint is not allowed' };
  }
  if (!isPlainPayload(payload?.body, 0)) {
    return { ok: false, status: 0, body: 'Invalid payload' };
  }

  const headers = pickHeaders(payload?.headers);
  const webSession = headers['X-Clubbox-Web-Session'] === '1';
  delete headers['X-Clubbox-Web-Session'];

  if (WEB_AUTH_ENDPOINTS[endpoint]) {
    return {
      ok: false,
      status: 0,
      body: JSON.stringify({
        error_message: 'Sign in on the official Clubhouse page. Clubbox does not submit the verification itself.',
      }),
    };
  }

  if (webSession) {
    try {
      return await postWithWebSession(endpoint, payload?.body);
    } catch (err) {
      return { ok: false, status: 0, body: err instanceof Error ? err.message : 'Network error' };
    }
  }

  return {
    ok: false,
    status: 0,
    body: JSON.stringify({ error_message: 'Token sign-in is not supported. Use web sign-in.' }),
  };
});

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  console.error('[Electron] Clubbox is already running. Close that window, then start again.');
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--api-recorder')) {
      startRecorderIfAllowed(argv);
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

app.on('before-quit', (event) => {
  if (lifecycleQuitting) return;
  // Window-close path already awaited leave; nothing left to flush.
  if (!mainWindow || mainWindow.isDestroyed()) return;
  event.preventDefault();
  if (lifecycleQuitPending) return;
  lifecycleQuitPending = true;
  void (lifecycleRun || runLifecycleLeave('quit')).then(() => {
    lifecycleQuitting = true;
    lifecycleAllowClose = true;
    app.quit();
  });
});

app.on('will-quit', () => {
  recordingWriter.finalizeOpen();
  globalShortcut.unregisterAll();
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  purgeAbandonedAgoraDnsArtifacts();
  recordingWriter.recover();
  console.log('[Clubbox] microphone OS access:', microphoneAccessStatus());
  const savedShortcuts = readShortcutFile();
  if (savedShortcuts) applyGlobalShortcuts(savedShortcuts);
  armWebSessionCookieWatch();
  createWindow();
  startRecorderIfAllowed(process.argv);
  // Returning signed-in users never reopen /signin — still need PubNub/Agora keys in userData.
  scheduleBundleCrawl();

  // Suspend: drop Agora only. Resume: renderer rejoins with a fresh token (24.6).
  powerMonitor.on('suspend', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.webContents.send('clubbox:lifecycle', { action: 'suspend' });
    } catch {
      // ignore
    }
  });
  powerMonitor.on('resume', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.webContents.send('clubbox:lifecycle', { action: 'resume' });
    } catch {
      // ignore
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
