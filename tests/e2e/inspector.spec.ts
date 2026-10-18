import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { session } from '../support/session.mjs';
const preview = (name: string) =>
  process.env.PREVIEW_DIR ? path.join(process.env.PREVIEW_DIR, name) : test.info().outputPath(name);
async function audit(page: import('@playwright/test').Page) {
  const a = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(a.violations).toEqual([]);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}
test('recorded workflow, themes, export, and mobile', async ({ page }) => {
  if (process.env.PREVIEW_DIR) await mkdir(process.env.PREVIEW_DIR, { recursive: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Declared file inputs changed.' })).toBeVisible();
  await expect(page.getByText('src/index.js', { exact: true })).toBeVisible();
  await audit(page);
  await page.screenshot({ path: preview('app-light.png'), fullPage: true });
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await audit(page);
  await page.screenshot({ path: preview('app-dark.png'), fullPage: true });
  await page.getByRole('button', { name: '@fixture/web build', exact: false }).first().click();
  await expect(page.getByRole('heading', { name: 'An upstream task hash changed.' })).toBeVisible();
  await page.getByRole('tab', { name: /Dependencies/ }).click();
  await page.getByRole('button', { name: '@fixture/shared#build Hash changed' }).click();
  await expect(page.getByRole('heading', { name: 'Declared file inputs changed.' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search tasks' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Search tasks' }).fill('nothingmatches');
  await expect(page.getByRole('heading', { name: 'No matching tasks' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toBe('rebuildlens-comparison.json');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('app-mobile.png'), fullPage: true });
});
test('live Rust session and two-summary import', async ({ page }) => {
  const s = await session();
  try {
    await page.goto(s.url);
    await expect(page.getByText('Local evidence session', { exact: true })).toBeVisible();
    expect(page.url()).not.toContain('session=');
    await page.getByRole('button', { name: 'Compare builds' }).click();
    const parsed: unknown = JSON.parse(await readFile('fixtures/turbo/before.json', 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('Expected object fixture');
    const a: Record<string, unknown> = { ...parsed };
    a.id = 'imported-before';
    await page.getByLabel('Before build').setInputFiles({
      name: 'before.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(a)),
    });
    await page.getByLabel('After build').setInputFiles('fixtures/turbo/after.json');
    await page.getByRole('button', { name: 'Analyze evidence' }).click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByText('imported-before', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Declared file inputs changed.' }),
    ).toBeVisible();
  } finally {
    await s.close();
  }
});
test('site explorer, accessibility and mobile', async ({ page }) => {
  if (process.env.PREVIEW_DIR) await mkdir(process.env.PREVIEW_DIR, { recursive: true });
  await page.goto('http://127.0.0.1:5174/rebuildlens/');
  await expect(
    page.getByRole('heading', { name: 'Your build ran again. Find out why.' }),
  ).toBeVisible();
  await audit(page);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({ path: preview('site-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Switch to dark theme' }).first().click();
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toHaveCount(2);
  await audit(page);
  await page.getByRole('link', { name: 'Explore the comparison' }).click();
  await expect(page.getByRole('heading', { name: 'Declared file inputs changed.' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: preview('site-mobile.png'), fullPage: true });
});
