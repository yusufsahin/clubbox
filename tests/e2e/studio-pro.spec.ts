import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanElectronEnv } from './electronEnv';

test('sandbox Studio Pro: secure-context AudioWorklet, local benchmark and recording guard', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'clubbox-pro-'));
  const app = await electron.launch({args:['.'],env:cleanElectronEnv(process.env,{CLUBBOX_FORCE_SANDBOX:'1',CLUBBOX_USER_DATA:userData})});
  try {
    const page=await app.firstWindow();
    await expect(page.locator('.brand-title')).toContainText('Clubbox',{timeout:30_000});
    const guidelines=page.locator('[data-action="accept-guidelines"]');
    if(await guidelines.isVisible().catch(()=>false))await guidelines.click();
    await page.locator('[data-action="open-settings"]').click();
    await page.locator('[data-action="open-studio-tools"]').click();
    const dialog=page.locator('#studio-tools-dialog');await expect(dialog).toBeVisible();
    await dialog.locator('[data-studio-tab="recording"]').click();
    await expect(dialog.locator('[data-stem-start]')).toBeVisible();
    await expect(dialog.locator('[data-stem-start]')).toBeDisabled();
    await dialog.locator('[data-studio-tab="processing"]').click();
    await dialog.locator('[data-pro-preset]').selectOption('broadcast');
    await dialog.locator('[data-pro-apply]').click();
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('clubbox_studio_pro_v1')||'null'));
    expect(stored.preset).toBe('broadcast');expect(stored.gate).toBe(true);expect(stored.limiter).toBe(true);
    await dialog.locator('[data-studio-tab="benchmark"]').click();
    await dialog.locator('[data-bench-run]').click();
    const report=dialog.locator('[data-bench-out]');
    await expect(dialog.locator('[data-bench-run]')).toBeEnabled({timeout:30_000});
    await expect(report).toContainText('"worklet": true');
    const parsed=JSON.parse(await report.innerText());expect(parsed.rmsDb).toBeGreaterThan(-65);expect(parsed.clippedSamples).toBe(0);expect(parsed.peakDb).toBeLessThanOrEqual(-3);expect(parsed.sampleRate).toBe(48000);
    await dialog.locator('[data-studio-tab="diagnostics"]').click();
    await expect(dialog.locator('[data-doctor-message]')).not.toBeEmpty();
    await dialog.locator('[data-studio-tab="benchmark"]').click();
    await expect(report).toContainText('"worklet": true');
    await dialog.locator('[data-studio-close]').click();await expect(dialog).toHaveCount(0);
  }finally{await app.close();fs.rmSync(userData,{recursive:true,force:true});}
});
