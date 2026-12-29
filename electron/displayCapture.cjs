'use strict';

/**
 * Windows loopback for External audio (ST-11). Only the trusted main window may request it.
 * Electron rejects a getDisplayMedia answer without video, so a screen source goes along;
 * the renderer stops that video track at once.
 */
function createDisplayCaptureHandler({ platform, mainFrame, getScreens }) {
  return async (request, callback) => {
    const frame = mainFrame();
    if (!frame || !request || request.frame !== frame || platform !== 'win32') {
      callback(null);
      return;
    }
    let screen = null;
    try {
      [screen] = await getScreens();
    } catch (err) {
      console.warn('[Electron] screen lookup failed:', err && err.message);
    }
    if (!screen) {
      callback(null);
      return;
    }
    try {
      callback({ video: screen, audio: 'loopback' });
    } catch (err) {
      console.warn('[Electron] loopback capture failed:', err && err.message);
    }
  };
}

module.exports = { createDisplayCaptureHandler };
