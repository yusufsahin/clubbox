import { test, expect, _electron as electron, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

const shotDir = path.join(process.cwd(), 'reports', 'theme');

/** 0.2 s of silent 8 kHz mono PCM. */
function wav(): Buffer {
  const data = Buffer.alloc(3200);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(16000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

async function ready(page: Page, theme: string) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.brand-title')).toContainText('Clubbox', { timeout: 30_000 });
  const guidelines = page.locator('[data-action="accept-guidelines"]');
  if (await guidelines.isVisible().catch(() => false)) await guidelines.click();
  await page.evaluate((next) => {
    localStorage.setItem('clubbox_app_prefs', JSON.stringify({ theme: next }));
    document.documentElement.dataset.theme = next;
  }, theme);
}

async function hostRoom(page: Page) {
  await page.locator('[data-action="create-room"]').first().click();
  await page.locator('#new-room-topic').fill('Audio check');
  await page.locator('[data-action="confirm-create"]').click();
  await expect(page.locator('[data-action="toggle-music"]')).toBeVisible({ timeout: 15_000 });
}

async function openSounds(page: Page) {
  await page.locator('[data-action="toggle-sounds"]').first().click();
  return page.locator('#soundpad-vol-slider');
}

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: music mode and pad volume survive a restart; uploads report their result`, async () => {
    fs.mkdirSync(shotDir, { recursive: true });
    const app = await electron.launch({
      args: ['.'],
      env: cleanElectronEnv(process.env, {
        CLUBBOX_FORCE_SANDBOX: '1',
        CLUBBOX_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-persist-')),
      }),
    });
    try {
      const page = await app.firstWindow();
      page.on('dialog', (dialog) => void dialog.accept());
      await ready(page, theme);

      await page.locator('[data-action="open-settings"]').click();
      const upload = page.locator('#sound-upload-input');
      await upload.setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not audio') });
      const failed = page.locator('.toast', { hasText: 'Could not add "broken.mp3"' });
      await expect(failed).toBeVisible();
      const [fg, bg] = await failed.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
      expect(fg).not.toBe(bg);
      await expect(upload).toHaveValue('');
      await page.screenshot({ path: path.join(shotDir, `${theme}-sound-upload-failed.png`), animations: 'disabled' });
      await upload.setInputFiles({ name: 'chime.wav', mimeType: 'audio/wav', buffer: wav() });
      await expect(page.locator('.toast', { hasText: '🎵 Uploaded sound: chime.wav' })).toBeVisible();

      await page.locator('[data-action="nav"]').first().click();
      await hostRoom(page);
      const warning = page.locator('.toast', { hasText: 'Use headphones in music mode' });
      await expect(warning).toHaveCount(0);
      await page.locator('[data-action="toggle-music"]').click();
      // The button can turn active before the preference is saved; this toast comes after.
      await expect(page.locator('.toast', { hasText: 'Music Mode ON' })).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('[data-action="toggle-music"]')).toHaveClass(/active/);
      await (await openSounds(page)).fill('0.4');

      await page.reload();
      await ready(page, theme);
      await hostRoom(page);
      await expect(warning).toBeVisible();
      await expect(page.locator('[data-action="toggle-music"]')).toHaveClass(/active/);
      await expect(await openSounds(page)).toHaveValue('0.4');
      await page.screenshot({ path: path.join(shotDir, `${theme}-music-mode-restored.png`), animations: 'disabled' });
    } finally {
      await app.close();
    }
  });
}
