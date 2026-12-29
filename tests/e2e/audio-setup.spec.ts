import { test, expect, _electron as electron, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

const shotDir = path.join(process.cwd(), 'reports', 'theme');

function launch() {
  return electron.launch({
    args: ['.'],
    env: cleanElectronEnv(process.env, {
      CLUBBOX_FORCE_SANDBOX: '1',
      CLUBBOX_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-audio-')),
    }),
  });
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

/** Fixed devices and a generated tone, so the check does not depend on this machine. */
async function fakeDevices(page: Page) {
  await page.evaluate(() => {
    const device = (kind: string, deviceId: string, label: string, groupId: string) => ({ kind, deviceId, label, groupId });
    const devices = [
      device('audioinput', 'default', 'Default - USB Mic', 'usb'),
      device('audioinput', 'mic', 'USB Mic', 'usb'),
      device('audioinput', 'cable-out', 'CABLE Output (VB-Audio Virtual Cable)', 'vb'),
      device('audioinput', 'broken', 'Broken Input', 'broken'),
      device('audioinput', 'line-in', 'Line In (USB Interface)', 'iface'),
      device('audiooutput', 'line-out', 'Line Out (USB Interface)', 'iface'),
      device('audiooutput', 'default', 'Default - Speakers', 'sp'),
      device('audiooutput', 'speakers', 'Speakers', 'sp'),
      device('audiooutput', 'phones', 'Headphones', 'hp'),
      device('audiooutput', 'cable-in', 'CABLE Input (VB-Audio Virtual Cable)', 'vb'),
    ];
    navigator.mediaDevices.enumerateDevices = async () => devices as MediaDeviceInfo[];
    // Under Playwright a real sink switch stalls an AudioContext that has a worklet loaded.
    (AudioContext.prototype as AudioContext & { setSinkId: (id: string) => Promise<void> }).setSinkId = async () => {};
    const keep: unknown[] = [];
    (window as unknown as { keep: unknown[] }).keep = keep;
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const id = ((constraints?.audio as MediaTrackConstraints).deviceId as ConstrainDOMStringParameters | undefined)?.exact;
      if (id === 'broken') throw new DOMException('busy', 'NotReadableError');
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const dest = ctx.createMediaStreamDestination();
      osc.connect(dest);
      osc.start();
      keep.push(ctx, osc, dest);
      const track = dest.stream.getAudioTracks()[0];
      track.getSettings = () => ({ channelCount: 2, sampleRate: 48000 });
      return dest.stream;
    };
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: music setup wizard guards loops, checks the cable and reports failures`, async () => {
    fs.mkdirSync(shotDir, { recursive: true });
    const app = await launch();
    try {
      const page = await app.firstWindow();
      await ready(page, theme);
      page.on('dialog', (dialog) => void dialog.dismiss());
      await fakeDevices(page);
      await page.locator('[data-action="open-audio-setup"]').first().click();

      const modal = page.locator('.audio-setup-modal');
      const external = page.locator('#audio-setup-external');
      const speakers = page.locator('#audio-setup-speakers');
      const apply = page.locator('[data-action="apply-audio-setup"]');
      const block = page.locator('[data-audio-setup-block]');
      await page.locator('#audio-setup-mic').selectOption('mic');

      if (process.platform === 'win32') {
        await external.selectOption('__system_audio__');
        await apply.click();
        await expect(block).toContainText('echo');
      }

      const warning = page.locator('[data-audio-setup-warning]');
      await external.selectOption('line-in');
      await speakers.selectOption('line-out');
      await expect(warning).toContainText('same device');
      await expect(block).toHaveCount(0);
      await page.screenshot({ path: path.join(shotDir, `${theme}-audio-setup-warning.png`), animations: 'disabled' });

      await external.selectOption('cable-out');
      await expect(warning).toBeHidden();
      await speakers.selectOption('cable-in');
      await apply.click();
      await expect(block).toContainText('same cable');

      await external.selectOption('broken');
      await speakers.selectOption('phones');
      await apply.click();
      await expect(block).toContainText('Broken Input');
      await expect(modal).toBeVisible();

      await external.selectOption('cable-out');
      await page.locator('[data-action="run-vb-cable-check"]').click();
      await expect(page.locator('[data-vb-cable-checking]')).toBeVisible();
      await expect(page.locator('[data-check="signal"]')).toHaveClass(/is-ok/, { timeout: 8000 });
      await expect(page.locator('[data-check="format"]')).toHaveClass(/is-ok/);
      await expect(page.locator('[data-check="send-path"]')).toContainText('will be tested in a room');
      await page.screenshot({ path: path.join(shotDir, `${theme}-audio-setup.png`), animations: 'disabled' });

      await page.locator('[data-kind="mixer-as-mic"]').click();
      await expect(page.locator('#audio-setup-music')).toBeChecked();
      await page.screenshot({ path: path.join(shotDir, `${theme}-audio-setup-mixer.png`), animations: 'disabled' });
      await apply.click();
      await expect(modal).toHaveCount(0);
      await expect(page.locator('.toast', { hasText: 'Audio setup applied' })).toBeVisible();
    } finally {
      await app.close();
    }
  });
}
