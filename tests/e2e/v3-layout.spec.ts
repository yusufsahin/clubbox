import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

test('sandbox V3: hallway layout, room groups and Studio navigation', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-v3-'));
  const app = await electron.launch({ args: ['.'], env: cleanElectronEnv(process.env, { CLUBBOX_FORCE_SANDBOX: '1', CLUBBOX_USER_DATA: userData }) });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('.brand-title')).toContainText('Clubbox', { timeout: 30_000 });
    const accept = page.locator('[data-action="accept-guidelines"]');
    if (await accept.isVisible().catch(() => false)) await accept.click();
    await page.locator('.nav-item[data-tab="explore"]').click();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      for (const width of [1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator('.hallway-control-panel')).toBeVisible();
        await expect(page.locator('.room-card').first()).toBeVisible();
        const fits = await page.locator('.hallway-control-panel').evaluate(el => {
          const entry = el.querySelector('.hallway-keyword-entry .btn');
          return !!entry && entry.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1;
        });
        expect(fits).toBe(true);
      }
    }
    await page.locator('[data-action="join-room"]').first().click();
    await expect(page.locator('[data-cockpit="room"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.stage-people-group').first()).toBeVisible();
    await page.locator('.stage-studio-entry').click();
    const dialog = page.locator('#studio-tools-dialog');
    await expect(dialog.locator('[data-studio-tab]')).toHaveCount(7);
    await dialog.locator('[data-studio-tab="processing"]').click();
    await dialog.locator('[data-pro-preset]').selectOption('broadcast');
    await dialog.locator('[data-studio-tab="listen"]').click();
    await expect(dialog.locator('[data-setting="spatialWidth"]')).toBeVisible();
    await dialog.locator('[data-studio-tab="processing"]').click();
    await expect(dialog.locator('[data-pro-preset]')).toHaveValue('broadcast');
    await dialog.locator('[data-studio-tab="recording"]').click();
    await expect(dialog.locator('[data-stem-start]')).toBeDisabled();
    await dialog.locator('[data-studio-close]').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-cockpit="room"]')).toBeVisible();
  } finally { await app.close(); fs.rmSync(userData, { recursive: true, force: true }); }
});
