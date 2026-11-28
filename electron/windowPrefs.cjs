'use strict';

/**
 * Shared BrowserWindow webPreferences (27.1).
 * Every surface: contextIsolation:true, nodeIntegration:false, sandbox !== false.
 */

function mainWindowPrefs(preloadPath) {
  return {
    preload: preloadPath,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  };
}

function signInWindowPrefs(preloadPath, sess) {
  return {
    session: sess,
    preload: preloadPath,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    backgroundThrottling: false,
  };
}

function signInPopupPrefs(preloadPath, sess) {
  return {
    session: sess,
    preload: preloadPath,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  };
}

function assertSecurePrefs(prefs) {
  return !!(
    prefs
    && prefs.contextIsolation === true
    && prefs.nodeIntegration === false
    && prefs.sandbox !== false
  );
}

module.exports = {
  mainWindowPrefs,
  signInWindowPrefs,
  signInPopupPrefs,
  assertSecurePrefs,
};
