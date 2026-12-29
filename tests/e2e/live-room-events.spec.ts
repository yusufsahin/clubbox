import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

const shotDir = path.join(process.cwd(), 'reports', 'theme');

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: live title changes and reactions appear in the room`, async () => {
    fs.mkdirSync(shotDir, { recursive: true });
    const app = await electron.launch({
      args: ['.'],
      env: cleanElectronEnv(process.env, {
        CLUBBOX_FORCE_SANDBOX: '1',
        CLUBBOX_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-live-')),
      }),
    });
    const send = (message: Record<string, unknown>) => app.evaluate(({ BrowserWindow }, payload) => {
      BrowserWindow.getAllWindows()[0].webContents.send('clubbox:pubnub-message', payload);
    }, message);
    try {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(page.locator('.brand-title')).toContainText('Clubbox', { timeout: 30_000 });
      const guidelines = page.locator('[data-action="accept-guidelines"]');
      if (await guidelines.isVisible().catch(() => false)) await guidelines.click();
      await page.evaluate((next) => {
        localStorage.setItem('clubbox_app_prefs', JSON.stringify({ theme: next }));
        document.documentElement.dataset.theme = next;
      }, theme);

      await page.locator('[data-action="join-room"]').first().click();
      await expect(page.locator('[data-topbar-title]')).toBeVisible({ timeout: 15_000 });
      await page.locator('#chat-input').fill('half typed');

      await send({ action: 'set_channel_title', title: 'Renamed <b>live</b>' });
      await expect(page.locator('[data-topbar-title]')).toHaveText('Renamed <b>live</b>');
      await expect(page.locator('[data-room-title]')).toContainText('Renamed <b>live</b>');
      await expect(page.locator('#chat-input')).toHaveValue('half typed');

      await send({
        action: 'new_channel_reaction',
        message_id: 'r1',
        action_user_profile: { id: 900001, name: 'Ali' },
        target_user_profile: { id: 900002, name: 'Ayse' },
        reaction: { id: 4, emoji: '👏' },
      });
      await expect(page.locator('.toast', { hasText: 'Ali reacted to Ayse' })).toBeVisible();
      await page.screenshot({ path: path.join(shotDir, `${theme}-live-room-events.png`), animations: 'disabled' });

      await page.locator('.nav-item[data-tab="explore"]').click();
      await send({ action: 'set_channel_title', title: 'Second title' });
      await expect(page.locator('[data-room-title]')).toContainText('Second title');
    } finally {
      await app.close();
    }
  });
}
