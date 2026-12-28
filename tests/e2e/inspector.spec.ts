import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { binary, session } from '../support/session.mjs';
/** Review images, only taken with PREVIEW_DIR set. Pixel baselines live in tests/visual. */
async function shot(
  page: import('@playwright/test').Page,
  name: string,
  options: {
    fullPage?: boolean;
    clip?: { x: number; y: number; width: number; height: number };
  } = {
    fullPage: true,
  },
) {
  const dir = process.env.PREVIEW_DIR;
  if (dir) await page.screenshot({ path: path.join(dir, name), ...options });
}
async function audit(page: import('@playwright/test').Page) {
  const a = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  expect(a.violations).toEqual([]);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}
async function auditBothThemes(page: import('@playwright/test').Page) {
  for (const next of ['dark', 'light']) {
    await audit(page);
    await page.getByRole('button', { name: `Switch to ${next} theme` }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', next);
  }
}
test('recorded workflow, themes, export, and mobile', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  await expect(page.getByRole('rowheader', { name: /src\/index\.js/ })).toBeVisible();
  await audit(page);
  await shot(page, 'app-light.png');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await audit(page);
  await shot(page, 'app-dark.png');
  await page.getByRole('option', { name: /^web#build/ }).click();
  await expect(
    page.getByRole('heading', {
      name: 'A task before it has a new cache key: @fixture/shared#build',
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('row', { name: /@fixture\/shared#build ran New cache key/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: '@fixture/shared#build' }).click();
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search tasks' })).toBeFocused();
  await page.getByRole('textbox', { name: 'Search tasks' }).fill('nothingmatches');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filter' }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(
    page.getByText(
      'Package and task names, input file paths, hashes and run IDs may still be sensitive.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toBe('rebuildlens-comparison.json');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'app-mobile.png');
});
test('live Rust session and two-summary import', async ({ page }) => {
  const s = await session();
  try {
    await page.goto(s.url);
    await expect(page.getByText('Local session', { exact: true })).toBeVisible();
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
      page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
    ).toBeVisible();
  } finally {
    await s.close();
  }
});
test('reports outside the contract are rejected before rendering', async ({ page }) => {
  const s = await session();
  const recorded: unknown = JSON.parse(await readFile('packages/contracts/demo.json', 'utf8'));
  if (typeof recorded !== 'object' || recorded === null) throw new Error('Expected report');
  await page.route('**/api/report', (route) =>
    route.fulfill({ json: { ...recorded, schemaVersion: 2 } }),
  );
  await page.route('**/api/compare', (route) =>
    route.fulfill({ json: { ...recorded, tasks: [{ id: 'ghost', rule: 'evicted' }] } }),
  );
  try {
    await page.goto(s.url);
    await expect(page.getByRole('alert')).toContainText(
      'The report uses report format 2. This RebuildLens build reads format 1 only.',
    );
    await page.getByRole('button', { name: 'Compare builds' }).click();
    await page.getByLabel('Before build').setInputFiles('fixtures/turbo/before.json');
    await page.getByLabel('After build').setInputFiles('fixtures/turbo/after.json');
    await page.getByRole('button', { name: 'Analyze evidence' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
      'The report did not match the expected format at /tasks/0',
    );
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByText('ghost', { exact: true })).toHaveCount(0);
  } finally {
    await s.close();
  }
});
test('site explorer, accessibility and mobile', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/rebuildlens/');
  await expect(
    page.getByRole('heading', { name: 'Your build ran again. Find out why.' }),
  ).toBeVisible();
  await audit(page);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await shot(page, 'site-desktop.png');
  await page.getByRole('button', { name: 'Switch to dark theme' }).first().click();
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toHaveCount(2);
  await audit(page);
  await page.getByRole('link', { name: 'Try it in the browser' }).click();
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'site-mobile.png');
});
test('project site uses only bundled recorded data and states the release boundary', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('http://127.0.0.1:5174/rebuildlens/');
  await page.getByRole('link', { name: 'Try it in the browser' }).click();
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  // No visitor upload, hosted execution or local session: one origin and no API calls.
  expect(requests.filter((url) => new URL(url).origin !== 'http://127.0.0.1:5174')).toEqual([]);
  expect(requests.filter((url) => new URL(url).pathname.includes('/api/'))).toEqual([]);
  await expect(page.getByRole('link', { name: 'Download the latest release' })).toHaveAttribute(
    'href',
    /\/releases\/latest$/,
  );
});
test('install commands and agent setup work with the keyboard', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/rebuildlens/');
  const install = page.getByRole('region', { name: 'Install commands' });
  await expect(install).toContainText('npx @straumandi/rebuildlens demo');
  await page.getByRole('tab', { name: 'npm' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'macOS' })).toBeFocused();
  await expect(install).toContainText('/rebuildlens/releases/download/v');
  await expect(install).toContainText('aarch64-apple-darwin');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Linux' })).toBeFocused();
  await expect(install).toContainText('x86_64-unknown-linux-gnu');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'From source' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(install).toContainText('pnpm install --frozen-lockfile');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'npm' })).toBeFocused();
  const agents = page.getByRole('region', { name: 'Agent setup' });
  await expect(agents).toContainText(
    'claude mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp',
  );
  await page.getByRole('tab', { name: 'Codex' }).click();
  await expect(agents).toContainText(
    'codex mcp add rebuildlens -- npx -y @straumandi/rebuildlens mcp',
  );
});
async function smallestVisibleFontSize(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    let min = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const hasText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      if (!hasText || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || el.closest('.sr-only,[aria-hidden="true"]')) continue;
      min = Math.min(min, parseFloat(style.fontSize));
    }
    return min;
  });
}
test('accessibility baseline: text floor and one tab stop for the list', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
  await expect(page.getByRole('contentinfo')).toContainText('No telemetry.');
  // The list is one tab stop; arrows, Home and End move the choice.
  const first = page.getByRole('option', { name: /^shared#build/ });
  const last = page.getByRole('option', { name: /^api#test/ });
  await expect(last).toHaveAttribute('tabindex', '-1');
  await first.focus();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'This task came from the cache.' })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: /^shared#test/ })).toBeFocused();
});
test('theme follows the system and survives blocked storage', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
});
test('site keeps one heading outline and the text floor', async ({ page }) => {
  await page.goto('http://127.0.0.1:5174/rebuildlens/');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(
    page.getByRole('heading', { level: 3, name: '4 of 6 tasks ran in the second build.' }),
  ).toBeVisible();
  expect(await smallestVisibleFontSize(page)).toBeGreaterThanOrEqual(12);
});

test('site links to its Serverdex page in the HTML, without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:5174/rebuildlens/');
  const link = page.getByRole('link', { name: 'RebuildLens on Serverdex' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute(
    'href',
    'https://serverdex.io/server/io-github-straumandi-rebuildlens',
  );
  await expect(link).not.toHaveAttribute('rel', /nofollow/);
  await context.close();
});

test('creator attribution is accessible on app and site with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const url of ['http://127.0.0.1:5173/', 'http://127.0.0.1:5174/rebuildlens/']) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: colorScheme === 'light' ? 390 : 1536, height: 960 });
      await page.goto(url);
      const credit = page.getByRole('link', {
        name: 'Made with love by Andreas Armanious — GitHub profile',
      });
      await expect(credit).toHaveCount(1);
      await expect(credit).toHaveAttribute('href', 'https://github.com/straumandi');
      await credit.scrollIntoViewIfNeeded();
      await expect(credit).toBeVisible();
      await credit.focus();
      await expect(credit).toBeFocused();
      await expect(credit).toHaveCSS('outline-style', 'solid');
      await credit.hover();
      await expect(credit.locator('.creator-heart')).toHaveCSS('animation-name', 'none');
      const heartRed = colorScheme === 'dark' ? 'rgb(255, 59, 59)' : 'rgb(225, 29, 46)';
      await expect(credit.locator('.creator-heart')).toHaveCSS('color', heartRed);
      await expect(credit.locator('.creator-heart')).toHaveCSS('fill', heartRed);
      const box = await credit.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`navigation and evidence stay readable across screen sizes (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const url of ['http://127.0.0.1:5173/', 'http://127.0.0.1:5174/rebuildlens/']) {
        await page.goto(url);
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
        const logo = page.locator('.brand .mark').first();
        await expect(logo).toBeVisible();
        expect(
          await logo.evaluate(
            (el) => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0,
          ),
        ).toBe(true);
        const overflow = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('body *')]
            .filter((el) => {
              const box = el.getBoundingClientRect();
              return (
                box.width > 0 &&
                (box.right > innerWidth + 1 || box.left < -1) &&
                !el.closest('.sr-only,.skip')
              );
            })
            .map((el) => ({
              element: el.tagName,
              className: el.className,
              width: el.getBoundingClientRect().width,
            })),
        );
        expect(overflow, `${colorScheme} ${width}px ${url}`).toEqual([]);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${colorScheme} ${width}px ${url}: page width`,
        ).toBeLessThanOrEqual(width);
        for (const tab of await page.getByRole('tab').all()) {
          await tab.scrollIntoViewIfNeeded();
          const fits = await tab.evaluate((el) => {
            const box = el.getBoundingClientRect();
            const detail = el.closest('.s-code')!.getBoundingClientRect();
            return (
              box.left >= detail.left &&
              box.right <= detail.right &&
              el.scrollWidth <= el.clientWidth + 1
            );
          });
          expect(fits, `${colorScheme} ${width}px ${url}: ${await tab.textContent()}`).toBe(true);
        }
        await audit(page);
      }
    }
  });
}

async function captureFolder() {
  const dir = await mkdtemp(path.join(tmpdir(), 'rebuildlens-ui-captures-'));
  for (const name of ['before', 'after'])
    spawnSync(binary, ['capture', `fixtures/turbo/${name}.json`, '--output', path.join(dir, name)]);
  await mkdir(path.join(dir, 'interrupted'));
  await mkdir(path.join(dir, 'cancelled'));
  await writeFile(
    path.join(dir, 'cancelled/manifest.json'),
    JSON.stringify({
      capture: null,
      nativeFile: null,
      nativeBytes: null,
      recording: null,
      missingReason: 'The build was cancelled before Turbo wrote a summary.',
    }),
  );
  return dir;
}

test('refreshing captures preserves unavailable selections explicitly and blocks stale IDs', async ({
  page,
}) => {
  const dir = await captureFolder();
  const created = spawnSync(binary, [
    'capture',
    'fixtures/turbo/after.json',
    '--output',
    path.join(dir, 'third'),
  ]);
  expect(created.status).toBe(0);
  const s = await session(['open', dir, '--no-browser']);
  try {
    await page.goto(s.url);
    const before = page.getByRole('combobox', { name: 'Before', exact: true });
    const after = page.getByRole('combobox', { name: 'After', exact: true });
    await before.selectOption('before');
    await after.selectOption('after');
    await rm(path.join(dir, 'before'), { recursive: true });
    await page.getByRole('button', { name: 'Refresh list' }).click();
    await expect(
      page.getByText(
        'A selected capture is no longer available. Choose two captures from the refreshed list.',
      ),
    ).toBeVisible();
    await expect(before).toHaveValue('before');
    await expect(before.locator('option:checked')).toHaveText('before · no longer available');
    await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeDisabled();
    await before.selectOption('third');
    await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeEnabled();
    const request = page.waitForRequest('**/api/captures/compare');
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    expect((await request).postDataJSON()).toEqual({ before: 'third', after: 'after' });
    await expect(page.getByText('Compared third → after', { exact: false })).toBeVisible();
    await audit(page);
  } finally {
    await s.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test('capture folder: choose, compare, keep the previous result while pending, reopen offline', async ({
  page,
}) => {
  const dir = await captureFolder();
  const s = await session(['open', dir, '--no-browser']);
  await page.emulateMedia({ colorScheme: 'light' });
  try {
    await page.goto(s.url);
    await expect(page.getByRole('heading', { name: 'Compare two builds' })).toBeVisible();
    await expect(page.getByRole('listbox', { name: 'Tasks' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Choose two builds' })).toBeVisible();
    await page.getByText('4 captures in this folder').click();
    await expect(page.getByText('Incomplete', { exact: true })).toBeVisible();
    await expect(page.getByText('No summary', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Next: Record this build again; an interrupted capture is never compared.'),
    ).toBeVisible();
    // Keyboard only: choose the pair and compare.
    const beforeSelect = page.getByRole('combobox', { name: 'Before', exact: true });
    await beforeSelect.focus();
    await beforeSelect.selectOption('before');
    await page.getByRole('combobox', { name: 'After', exact: true }).selectOption('before');
    await expect(page.getByText('Choose two different captures.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Compare', exact: true })).toBeDisabled();
    await page.getByRole('combobox', { name: 'After', exact: true }).selectOption('after');
    await page.getByRole('button', { name: 'Compare', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
    ).toBeVisible();
    await expect(page.getByText('Turborepo summary · complete').first()).toBeVisible();
    await auditBothThemes(page);
    await shot(page, 'captures.png');

    // A pending comparison keeps the previous result visible and labelled.
    let finish: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route('**/api/captures/compare', async (route) => {
      await held;
      await route.fulfill({ status: 422, json: { error: 'Capture after was modified.' } });
    });
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    await expect(page.getByText(/Comparing before → after…/)).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
    ).toBeVisible();
    finish!();
    await expect(page.getByRole('alert')).toContainText(
      'Capture after was modified. The previous comparison is unchanged.',
    );
    await expect(
      page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
    ).toBeVisible();

    // Filters show their counts; one without a match is not offered.
    await expect(page.getByRole('button', { name: /^Unknown cause/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Input changed 2' }).click();
    await expect(page.getByRole('listbox', { name: 'Tasks' }).getByRole('option')).toHaveCount(2);

    // Export, then reopen it offline.
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download JSON' }).click();
    const saved = (await (await download).path())!;
    await page.getByRole('button', { name: 'Close dialog' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Open report' }).click();
    await (await chooser).setFiles(saved);
    await expect(page.getByText('Saved report.', { exact: true })).toBeVisible();
    await expect(page.getByText('Saved report', { exact: true })).toBeVisible();
    await auditBothThemes(page);
    await page.getByRole('button', { name: 'Close report' }).click();
    await expect(page.getByText('Saved report.', { exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } finally {
    await s.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('reflow at 320 CSS pixels (400% zoom) keeps app and site usable without sideways scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const url of ['/', 'http://127.0.0.1:5174/rebuildlens/']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    // Name what overflows, so a failure on another font stack explains itself.
    const overflowing = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          const parent = el.parentElement?.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.right > innerWidth + 1 &&
            (!parent || parent.right <= innerWidth + 1) &&
            !el.closest('.sr-only,.skip')
          );
        })
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className)}`),
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `${url}: ${overflowing.join(', ')}`,
    ).toBe(true);
  }
});

test('keyboard only: find a task, follow a dependency, export and return focus', async ({
  page,
}) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to comparison' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('web');
  const web = page.getByRole('option', { name: /^web#build/ });
  // The list is one tab stop; the arrow keys move within it.
  const focused = page.locator('[role=option]:focus');
  for (let i = 0; i < 10 && !(await focused.count()); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Home');
  for (let i = 0; i < 6 && !(await web.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('ArrowDown');
  await expect(web).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', {
      name: 'A task before it has a new cache key: @fixture/shared#build',
    }),
  ).toBeVisible();
  const link = page.getByRole('button', { name: '@fixture/shared#build' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  const exportButton = page.getByRole('button', { name: 'Export', exact: true });
  await exportButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(exportButton).toBeFocused();
});

test('reduced motion: no endless decorative animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const url of ['/', 'http://127.0.0.1:5174/rebuildlens/']) {
    await page.goto(url);
    const moving = await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
          const s = getComputedStyle(el);
          return parseFloat(s.animationDuration) > 0.01 && s.animationIterationCount === 'infinite';
        }).length,
    );
    expect(moving, url).toBe(0);
  }
});

test('phone: the list and the answer take turns, and focus follows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: '4 of 6 tasks ran in the second build.' }),
  ).toBeVisible();
  const answer = page.getByRole('region', { name: 'Selected task' });
  await expect(answer).toBeHidden();
  const web = page.getByRole('option', { name: /^web#build/ });
  await web.click();
  await expect(web).toBeHidden();
  await expect(answer).toBeFocused();
  await audit(page);
  await page.getByRole('button', { name: '@fixture/shared#build' }).click();
  await expect(
    page.getByRole('heading', { name: 'An input file changed: src/index.js' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'All tasks' }).click();
  await expect(answer).toBeHidden();
  await expect(page.getByRole('option', { name: /^shared#build/ })).toBeFocused();
  // The shortcut reaches the search from an open answer as well.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('textbox', { name: 'Search tasks' })).toBeFocused();
});
