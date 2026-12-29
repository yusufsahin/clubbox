import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

const shotDir = path.join(process.cwd(), 'reports', 'theme');

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: mic button and own stage badge stay in sync`, async () => {
    fs.mkdirSync(shotDir, { recursive: true });
    const app = await electron.launch({
      args: ['.'],
      env: cleanElectronEnv(process.env, {
        CLUBBOX_FORCE_SANDBOX: '1',
        CLUBBOX_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-mic-')),
      }),
    });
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

      await page.locator('.nav-item[data-action="nav"][data-tab="explore"]').click({ force: true });
      // This sandbox room starts me as a listener.
      await page.locator('.room-card[data-channel-id="lofi-midnight-jam"]').click({ force: true });
      const mic = page.locator('#mic-toggle-btn');
      const mine = page.locator('.me-speaker');
      const badge = mine.locator('.badge-mute');
      await expect(mic).toBeVisible({ timeout: 15_000 });

      // A listener cannot open the mic.
      await mic.click();
      await expect(mic).not.toHaveClass(/unmuted/);
      await expect(mine).toHaveCount(0);

      await page.keyboard.press('Control+p');
      await page.locator('#accept-speak-btn').click();
      await expect(mine).toBeVisible();
      await expect(badge).toBeVisible();
      await expect(mic).not.toHaveClass(/unmuted/);
      await page.screenshot({ path: path.join(shotDir, `${theme}-mic-muted.png`) });

      await mic.click();
      await expect(mic).toHaveClass(/unmuted/);
      await expect(badge).toHaveCount(0);
      await page.screenshot({ path: path.join(shotDir, `${theme}-mic-live.png`) });

      // A room refresh keeps the local state.
      await page.keyboard.press('Control+p');
      await expect(badge).toHaveCount(0);

      await page.keyboard.press('Space');
      await expect(mic).not.toHaveClass(/unmuted/);
      await expect(badge).toBeVisible();
    } finally {
      await app.close();
    }
  });
}
