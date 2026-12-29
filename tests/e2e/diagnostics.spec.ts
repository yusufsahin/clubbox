import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readRtcSnapshot } from '../../src/audio/rtcStats';
import { markup } from '../../src/ui/html';
import { rtcStatsRows } from '../../src/ui/views/settings';
import { cleanElectronEnv } from './electronEnv';

const shotDir = path.join(process.cwd(), 'reports', 'theme');

async function open(): Promise<{ app: ElectronApplication; page: Page }> {
  fs.mkdirSync(shotDir, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-diag-'));
  const app = await electron.launch({
    args: ['.'],
    env: cleanElectronEnv(process.env, { CLUBBOX_FORCE_SANDBOX: '1', CLUBBOX_USER_DATA: dir }),
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.brand-title')).toContainText('Clubbox', { timeout: 30_000 });
  const guidelines = page.locator('[data-action="accept-guidelines"]');
  if (await guidelines.isVisible().catch(() => false)) await guidelines.click();
  return { app, page };
}

test('copying a link reaches the clipboard', async () => {
  const { app, page } = await open();
  const before = await app.evaluate(({ clipboard }) => clipboard.readText());
  try {
    await app.evaluate(({ clipboard, BrowserWindow }) => {
      clipboard.writeText('clubbox-e2e');
      BrowserWindow.getAllWindows()[0].focus();
    });
    await page.locator('.nav-item[data-tab="explore"]').click();
    const copy = page.locator('[data-action="copy-room-link"]').first();
    await copy.waitFor({ state: 'attached' });
    await copy.evaluate((el) => (el as HTMLElement).click());
    await expect(page.locator('.toast', { hasText: 'Room link copied' })).toBeVisible();
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^https:\/\//);
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before);
    await app.close();
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: API Health warns that names can remain`, async () => {
    const { app, page } = await open();
    try {
      await page.evaluate((next) => {
        localStorage.setItem('clubbox_app_prefs', JSON.stringify({ theme: next }));
        document.documentElement.dataset.theme = next;
      }, theme);
      await page.locator('[data-action="open-settings"]').first().click();
      await page.locator('details[data-settings-section="advanced"] > summary').click();
      const help = page.getByText('names in the error text can remain');
      await help.scrollIntoViewIfNeeded();
      await expect(help).toBeVisible();
      await page.screenshot({ path: path.join(shotDir, `${theme}-api-health.png`), animations: 'disabled' });
    } finally {
      await app.close();
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: RTC stats rows`, async () => {
    const { app, page } = await open();
    try {
      await page.evaluate((next) => {
        localStorage.setItem('clubbox_app_prefs', JSON.stringify({ theme: next }));
        document.documentElement.dataset.theme = next;
      }, theme);
      await page.locator('[data-action="open-settings"]').first().click();
      await page.locator('details[data-settings-section="advanced"] > summary').click();
      const panel = page.locator('[data-connection-status]');
      await expect(panel).toBeVisible();
      await expect(panel.locator('[data-rtc-stats]')).toHaveCount(0);
      // Sandbox has no Agora session, so mount the real rows with sample values.
      const rows = markup(rtcStatsRows(readRtcSnapshot({ SendBitrate: 64000, RecvBitrate: 0, Duration: 75 }, {
        1001: { receivePackets: 980, receivePacketsLost: 20, end2EndDelay: 140 },
        1002: {},
      })));
      await panel.locator('.profile-settings').evaluate((el, content) => {
        el.insertAdjacentHTML('beforeend', `<div data-rtc-stats>${content}</div>`);
      }, rows);
      await expect(panel).toContainText('64 kbps');
      await expect(panel).toContainText('loss 2%');
      await panel.screenshot({ path: path.join(shotDir, `${theme}-rtc-stats.png`), animations: 'disabled' });
    } finally {
      await app.close();
    }
  });
}