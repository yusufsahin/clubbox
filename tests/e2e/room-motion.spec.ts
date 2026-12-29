import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

test('sandbox listener: raise and lower hand, aligned room roles and reduced motion', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-room-motion-'));
  const app = await electron.launch({ args: ['.'], env: cleanElectronEnv(process.env, { CLUBBOX_FORCE_SANDBOX: '1', CLUBBOX_USER_DATA: userData }) });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('.brand-title')).toContainText('Clubbox', { timeout: 30_000 });
    const accept = page.locator('[data-action="accept-guidelines"]');
    if (await accept.isVisible().catch(() => false)) await accept.click();
    await page.locator('.nav-item[data-tab="explore"]').click();
    // First mock room seeds the local user as moderator; this one joins as listener.
    const room = page.locator('.room-card').filter({ hasText: 'Lo-Fi Producers' });
    await room.locator('[data-action="join-room"]').click();
    const stageHand = page.locator('[data-action="toggle-stage-hand"]');
    const dockHand = page.locator('#hand-btn');
    await expect(stageHand).toBeVisible({ timeout: 15_000 });
    await expect(stageHand).toHaveAttribute('aria-pressed', 'false');
    await stageHand.click();
    await expect(dockHand).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-stage-group="raised"] [data-user-id="100982"]')).toBeVisible();
    await page.locator('.nav-item[data-tab="explore"]').click();
    await expect(dockHand).toHaveAttribute('aria-pressed', 'true');
    await dockHand.click();
    await expect(dockHand).toHaveAttribute('aria-pressed', 'false');
    await page.locator('[data-room-title]').click();
    await expect(stageHand).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-stage-group="raised"] [data-user-id="100982"]')).toHaveCount(0);
    await expect(page.locator('[data-stage-group="audience"] [data-user-id="100982"]')).toBeVisible();
    const search = page.locator('#audience-search');
    await search.pressSequentially('Sandbox');
    await expect(search).toHaveValue('Sandbox');
    await expect(search).toBeFocused();
    await search.fill('');
    for (const width of [1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const mod = page.locator('[data-stage-group="moderators"] .speaker-card').first();
      const speaker = page.locator('[data-stage-group="speakers"] .speaker-card').first();
      const [a, b] = await Promise.all([mod.boundingBox(), speaker.boundingBox()]);
      expect(a && b && (Math.abs(a.y - b.y) <= 1 ? b.x > a.x && b.x - (a.x + a.width) <= 180 : Math.abs(a.x - b.x) <= 1 && b.y > a.y)).toBeTruthy();
      const dock = page.locator('[data-cockpit="room"]');
      expect(await dock.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.nav-item[data-tab="explore"]').click();
    expect(await page.locator('#view-root').evaluate(el => el.getAnimations().length)).toBe(0);
  } finally { await app.close(); fs.rmSync(userData, { recursive: true, force: true }); }
});
