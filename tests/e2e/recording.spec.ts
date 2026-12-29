import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

const require = createRequire(import.meta.url);
const shotDir = path.join(process.cwd(), 'reports', 'theme');

type Session = { app: ElectronApplication; page: Page; dir: string; downloads: string };

async function open(theme: string): Promise<Session> {
  fs.mkdirSync(shotDir, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-rec-'));
  const downloads = path.join(dir, 'downloads');
  fs.mkdirSync(downloads);
  const app = await electron.launch({
    args: ['.'],
    env: cleanElectronEnv(process.env, { CLUBBOX_FORCE_SANDBOX: '1', CLUBBOX_USER_DATA: dir }),
  });
  await app.evaluate(({ session }, target) => {
    session.defaultSession.on('will-download', (_event, item) => {
      item.setSavePath(`${target}/${item.getFilename()}`);
    });
  }, downloads);
  const page = await app.firstWindow();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.brand-title')).toContainText('Clubbox', { timeout: 30_000 });
  const guidelines = page.locator('[data-action="accept-guidelines"]');
  if (await guidelines.isVisible().catch(() => false)) await guidelines.click();
  await page.evaluate((next) => {
    localStorage.setItem('clubbox_app_prefs', JSON.stringify({ theme: next }));
    document.documentElement.dataset.theme = next;
  }, theme);
  return { app, page, dir, downloads };
}

async function allowRecording(page: Page, on: boolean) {
  await page.locator('[data-action="open-settings"]').first().click();
  const advanced = page.locator('details[data-settings-section="advanced"]');
  if (!(await advanced.evaluate((el) => (el as HTMLDetailsElement).open))) await advanced.locator('summary').click();
  await page.locator('#cfg-allow-recording').setChecked(on);
  await page.locator('[data-action="save-settings"]').click();
  await expect(page.locator('#cfg-allow-recording')).toBeChecked({ checked: on });
}

async function enterRoom(page: Page) {
  await allowRecording(page, true);
  await page.locator('.nav-item[data-tab="explore"]').click();
  await page.locator('.room-card[data-room-topic^="Lo-Fi"]').click();
  await expect(page.locator('#record-btn')).toBeAttached({ timeout: 15_000 });
}

async function startRecording(page: Page) {
  await page.keyboard.press('r');
  await expect(page.locator('#rec-banner')).toBeVisible();
  await page.waitForTimeout(1500);
}

function files(dir: string, ext: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(ext)).map((name) => path.join(dir, name)) : [];
}

async function waitForFile(dir: string, ext: string): Promise<string> {
  await expect.poll(() => files(dir, ext).filter((file) => fs.statSync(file).size > 0).length, { timeout: 10_000 }).toBe(1);
  return files(dir, ext)[0];
}

test('turning local recording off stops and keeps the recording', async () => {
  const s = await open('dark');
  try {
    await enterRoom(s.page);
    await startRecording(s.page);
    await allowRecording(s.page, false);
    await expect(s.page.locator('.toast', { hasText: 'no longer allowed' })).toBeVisible();
    await expect(s.page.locator('#rec-banner')).toBeHidden();
    await waitForFile(s.downloads, '.webm');
  } finally {
    await s.app.close();
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: speaker volume explains that recordings are unaffected`, async () => {
    const s = await open(theme);
    try {
      await enterRoom(s.page);
      await s.page.locator('.speaker-card').first().click();
      await expect(s.page.locator('#profile-vol-note')).toContainText('original level');
      await s.page.screenshot({ path: path.join(shotDir, `${theme}-speaker-volume-note.png`), animations: 'disabled' });
    } finally {
      await s.app.close();
    }
  });
}

test('a clip needs 5 seconds and survives a room update', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-clip-'));
  const child = spawn(require('electron') as string, [path.join(process.cwd(), 'tests/e2e/clipDriver.cjs')], {
    env: cleanElectronEnv(process.env, { CLUBBOX_FORCE_SANDBOX: '1', CLUBBOX_USER_DATA: dir }),
    stdio: 'ignore',
  });
  try {
    const result = path.join(dir, 'result.txt');
    await expect.poll(() => (fs.existsSync(result) ? fs.readFileSync(result, 'utf8') : ''), { timeout: 60_000 }).toBe('completed');
    const wav = fs.readFileSync(await waitForFile(dir, '.wav'));
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect((wav.length - 44) / wav.readUInt32LE(28)).toBeGreaterThanOrEqual(5);
  } finally {
    child.kill();
  }
});
test('Ctrl+T adds a chapter through the in-app prompt', async () => {
  const s = await open('dark');
  try {
    await enterRoom(s.page);
    await startRecording(s.page);
    const prompt = s.page.locator('#text-prompt');
    await s.page.keyboard.press('Control+t');
    await expect(prompt).toBeVisible();
    await prompt.locator('[data-prompt="cancel"]').focus();
    await s.page.keyboard.press('r');
    await s.page.keyboard.press('Escape');
    await expect(prompt).toHaveCount(0);
    await expect(s.page.locator('#rec-banner')).toBeVisible();
    await expect(s.page.locator('#record-btn')).toBeAttached();

    await s.page.keyboard.press('Control+t');
    await s.page.keyboard.type('Second topic');
    await s.page.keyboard.press('Enter');
    await expect(prompt).toHaveCount(0);
    await s.page.keyboard.press('r');
    const chapters = fs.readFileSync(await waitForFile(s.downloads, '.txt'), 'utf8');
    expect(chapters).toContain('Second topic');
  } finally {
    await s.app.close();
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: the text prompt renames a conversation`, async () => {
    const s = await open(theme);
    try {
      await s.page.locator('.nav-item[data-tab="messages"]').click();
      const threads = s.page.locator('[data-action="open-conversation"]');
      const rename = s.page.locator('[data-permission="rename"]');
      await threads.first().waitFor();
      for (let i = 0; i < await threads.count() && !(await rename.isVisible()); i++) {
        await threads.nth(i).click();
        await s.page.waitForTimeout(300);
      }
      await rename.click();
      await expect(s.page.locator('#text-prompt-input')).toBeFocused();
      await s.page.locator('#text-prompt-input').fill('Renamed chat');
      await s.page.screenshot({ path: path.join(shotDir, `${theme}-text-prompt.png`), animations: 'disabled' });
      await s.page.locator('[data-prompt="save"]').click();
      await expect(s.page.locator('#app')).toContainText('Renamed chat');
    } finally {
      await s.app.close();
    }
  });
}

test('going to sleep stops and keeps the recording', async () => {
  const s = await open('dark');
  try {
    await enterRoom(s.page);
    await startRecording(s.page);
    await s.app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend'); });
    await expect(s.page.locator('.toast', { hasText: 'went to sleep' })).toBeVisible();
    await expect(s.page.locator('#rec-banner')).toBeHidden();
    await waitForFile(s.downloads, '.webm');
  } finally {
    await s.app.close();
  }
});
