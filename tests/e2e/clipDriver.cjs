// Runs Clubbox without a debugger attached: Playwright's worker auto-attach
// leaves AudioWorklet.addModule() pending forever.
const { app, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const out = process.env.CLUBBOX_USER_DATA;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function drive(js) {
  const wait = async (what, probe, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const value = await probe();
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`timed out: ${what}`);
  };
  const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const find = (selector) => wait(selector, () => js(`!!${q(selector)}`));
  const click = async (selector) => { await find(selector); await js(`${q(selector)}.click()`); };
  const key = (k, ctrlKey = false) => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ctrlKey: ${ctrlKey}, bubbles: true }))`);
  const toast = (text) => wait(text, () => js(`[...document.querySelectorAll('.toast')].some((el) => el.textContent.includes(${JSON.stringify(text)}))`));
  const saveSettings = async () => {
    await click('[data-action="open-settings"]');
    await find('#cfg-allow-recording');
    await js(`${q('#cfg-allow-recording')}.checked = true`);
    await click('[data-action="save-settings"]');
    await sleep(300);
  };

  await find('.brand-title');
  await sleep(500);
  await js(`${q('[data-action="accept-guidelines"]')}?.click()`);
  await saveSettings();
  await click('.nav-item[data-tab="explore"]');
  await click('.room-card[data-room-topic^="Lo-Fi"]');
  await find('#clip-armed-badge:not([hidden])');
  await sleep(1000);
  await key('c');
  await toast('A clip must be at least 5 seconds');
  await sleep(3500);
  await key('p', true);
  await saveSettings();
  await sleep(1000);
  await key('c');
  await toast('Saved the last');
  await wait('download', () => fs.existsSync(path.join(out, 'result.txt')));
  app.exit(0);
}

require(path.join(__dirname, '../../electron/main.cjs'));

app.whenReady().then(() => {
  session.defaultSession.on('will-download', (_event, item) => {
    item.setSavePath(path.join(out, item.getFilename()));
    item.once('done', (_e, state) => fs.writeFileSync(path.join(out, 'result.txt'), state));
  });
});

app.once('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', () => {
    const js = (code) => win.webContents.executeJavaScript(code, true);
    drive(js).catch((err) => {
      fs.writeFileSync(path.join(out, 'result.txt'), String(err));
      app.exit(1);
    });
  });
});
