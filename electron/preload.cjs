const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  forceSandbox: process.env.CLUBBOX_FORCE_SANDBOX === '1',
  platform: process.platform,
  version: process.versions.electron,
  request: (endpoint, body, headers) => ipcRenderer.invoke('ch:request', { endpoint, body, headers }),
  getGlobalShortcuts: () => ipcRenderer.invoke('clubbox:shortcuts-get'),
  setGlobalShortcuts: (shortcuts) => ipcRenderer.invoke('clubbox:shortcuts-set', shortcuts),
  onGlobalShortcut: (callback) => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('clubbox:global-shortcut', listener);
    return () => ipcRenderer.removeListener('clubbox:global-shortcut', listener);
  },
  openOfficialSignIn: (bounds) => ipcRenderer.invoke('clubbox:open-signin', bounds),
  closeOfficialSignIn: () => ipcRenderer.invoke('clubbox:close-signin'),
  showEmbeddedSignIn: (bounds) => ipcRenderer.invoke('clubbox:embedded-signin-show', bounds),
  hideEmbeddedSignIn: () => ipcRenderer.invoke('clubbox:embedded-signin-hide'),
  setEmbeddedSignInBounds: (bounds) => ipcRenderer.invoke('clubbox:embedded-signin-set-bounds', bounds),
  hasWebSession: () => ipcRenderer.invoke('clubbox:has-web-session'),
  onWebSessionMaybe: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('clubbox:web-session-maybe', listener);
    return () => ipcRenderer.removeListener('clubbox:web-session-maybe', listener);
  },
  onSignInProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('clubbox:signin-progress', listener);
    return () => ipcRenderer.removeListener('clubbox:signin-progress', listener);
  },
  onAgoraAppId: (callback) => {
    const listener = (_event, appId) => callback(appId);
    ipcRenderer.on('clubbox:agora-app-id', listener);
    return () => ipcRenderer.removeListener('clubbox:agora-app-id', listener);
  },
  clearWebSession: () => ipcRenderer.invoke('clubbox:clear-web-session'),
  setZoomFactor: (factor) => ipcRenderer.invoke('clubbox:set-zoom', factor),
  setNativeThemeSource: (source) => ipcRenderer.invoke('clubbox:set-native-theme', source),
  showDesktopNotification: (payload) => ipcRenderer.invoke('clubbox:desktop-notification', payload),
  appendApiLog: (record) => ipcRenderer.invoke('clubbox:api-log-append', record),
  apiLogStats: () => ipcRenderer.invoke('clubbox:api-log-stats'),
  openApiLogFolder: () => ipcRenderer.invoke('clubbox:open-api-log-folder'),
  runApiTriage: () => ipcRenderer.invoke('clubbox:run-api-triage'),
  pubnubSubscribe: (params) => ipcRenderer.invoke('clubbox:pubnub-subscribe', params),
  pubnubResubscribe: () => ipcRenderer.invoke('clubbox:pubnub-resubscribe'),
  pubnubUnsubscribe: () => ipcRenderer.invoke('clubbox:pubnub-unsubscribe'),
  pubnubSetPaused: (paused) => ipcRenderer.invoke('clubbox:pubnub-set-paused', paused),
  ensureRealtimeConfig: () => ipcRenderer.invoke('clubbox:ensure-realtime-config'),
  connectionStatus: () => ipcRenderer.invoke('clubbox:connection-status'),
  micAccessStatus: () => ipcRenderer.invoke('clubbox:mic-access-status'),
  openMicrophoneSettings: () => ipcRenderer.invoke('clubbox:open-mic-settings'),
  onPubNubMessage: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('clubbox:pubnub-message', listener);
    return () => ipcRenderer.removeListener('clubbox:pubnub-message', listener);
  },
  onPubNubStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('clubbox:pubnub-status', listener);
    return () => ipcRenderer.removeListener('clubbox:pubnub-status', listener);
  },
  onRealtimeConfig: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('clubbox:realtime-config', listener);
    return () => ipcRenderer.removeListener('clubbox:realtime-config', listener);
  },
  recordingStart: (name) => ipcRenderer.invoke('clubbox:recording-start', name),
  recordingAppend: (id, seq, chunk) => ipcRenderer.invoke('clubbox:recording-append', id, seq, chunk),
  recordingChapters: (id, text) => ipcRenderer.invoke('clubbox:recording-chapters', id, text),
  recordingFinish: (id) => ipcRenderer.invoke('clubbox:recording-finish', id),
  recordingRecovered: () => ipcRenderer.invoke('clubbox:recording-recovered'),
  openRecordingsFolder: () => ipcRenderer.invoke('clubbox:recording-open-folder'),
  onLifecycle: (callback) => {
    const listener = (_event, payload) => {
      void Promise.resolve(callback(payload)).then(
        (ok) => ipcRenderer.send('clubbox:lifecycle-done', { ok: ok !== false }),
        () => ipcRenderer.send('clubbox:lifecycle-done', { ok: false }),
      );
    };
    ipcRenderer.on('clubbox:lifecycle', listener);
    return () => ipcRenderer.removeListener('clubbox:lifecycle', listener);
  },
});
