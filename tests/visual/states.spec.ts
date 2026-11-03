// Deterministic visual baselines for critical app/site views and launch-specific states.
// Live states use the production build with a mocked local API, a fixed clock and fixed
// data, so only rendering can change a screenshot. Run with `pnpm test:visual`.
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parseReport, type CaptureEntry, type Report } from '../../packages/contracts';

const sample = parseReport(JSON.parse(readFileSync('packages/contracts/demo.json', 'utf8')));
const app = 'http://127.0.0.1:4173/';
const site = 'http://127.0.0.1:4174/rebuildlens/';
type Theme = 'light' | 'dark';
const started = Date.UTC(2026, 9, 26, 9, 30);
const recording = {
  program: 'pnpm',
  argumentCount: 4,
  commandFingerprint: '0123456789abcdef',
  revision: '9da27ca1f0e2b3c4d5e6f708192a3b4c5d6e7f80',
  dirty: false,
  startedAtMs: started,
  endedAtMs: started + 61_000,
  exitCode: 0,
  signal: null,
  status: 'completed',
  stdoutBytes: 18_204,
  stderrBytes: 0,
  logsTruncated: false,
} as const;
const captures: CaptureEntry[] = [
  {
    id: 'after',
    state: { state: 'ready', capture: { ...sample.after.capture, origin: 'recorded' }, recording },
  },
  {
    id: 'before',
    state: {
      state: 'ready',
      capture: { ...sample.before.capture, origin: 'recorded' },
      recording: { ...recording, startedAtMs: started - 3_600_000, endedAtMs: started - 3_540_000 },
    },
  },
  {
    id: 'cancelled-build',
    state: {
      state: 'empty',
      recording: { ...recording, status: 'cancelled', exitCode: null, signal: 2 },
      reason: 'The build was cancelled before Turbo wrote a summary.',
    },
  },
  {
    id: 'imported-from-ci',
    state: {
      state: 'ready',
      capture: {
        ...sample.before.capture,
        completeness: {
          ...sample.before.capture.completeness,
          inputFingerprints: 'partial',
          globalInputs: 'missing',
        },
      },
      recording: null,
    },
  },
  {
    id: 'interrupted',
    state: {
      state: 'invalid',
      error:
        'No manifest.json: the capture was interrupted or is not a RebuildLens capture. Record it again.',
    },
  },
];

async function open(page: Page, url: string, theme: Theme) {
  await page.clock.setFixedTime(new Date('2026-10-26T12:00:00Z'));
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript((t) => localStorage.setItem('rebuildlens-theme', t), theme);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
}
const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });

interface Live {
  report?: Report | 'none' | 'down';
  entries?: CaptureEntry[];
  compare?: Report | { error: string };
}
async function live(page: Page, theme: Theme, options: Live) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname === '/api/report') {
      if (options.report === 'down') return json({ error: 'Session unavailable' }, 503);
      if (!options.report || options.report === 'none')
        return json({ error: 'No comparison yet. Choose two captures to compare.' }, 404);
      return json(options.report);
    }
    if (url.pathname === '/api/captures')
      return json(
        options.entries
          ? { folder: 'captures', entries: options.entries, limited: false }
          : { folder: null, entries: [], limited: false },
      );
    if (url.pathname === '/api/captures/compare') {
      const result = options.compare ?? sample;
      return 'error' in result ? json(result, 422) : json(result);
    }
    return route.fulfill({ status: 404, json: { error: 'Not mocked' } });
  });
  await open(page, `${app}#session=visual-test`, theme);
}

for (const theme of ['light', 'dark'] as const) {
  test(`recorded inspector (${theme})`, async ({ page }) => {
    await open(page, app, theme);
    await expect(
      page.getByRole('heading', { name: 'Declared file inputs changed.' }),
    ).toBeVisible();
    await shot(page, `app-recorded-${theme}`);
  });
  test(`project site (${theme})`, async ({ page }) => {
    await open(page, site, theme);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await shot(page, `site-${theme}`);
  });
  test(`capture folder before a comparison (${theme})`, async ({ page }) => {
    await live(page, theme, { report: 'none', entries: captures });
    await expect(page.getByRole('heading', { name: 'No comparison yet' })).toBeVisible();
    await page.getByText('5 captures in this folder').click();
    await shot(page, `captures-${theme}`);
  });
}

test('recorded inspector on a phone (dark)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, 'dark');
  await expect(page.getByRole('heading', { name: 'Declared file inputs changed.' })).toBeVisible();
  await shot(page, 'app-mobile-dark');
});

test('empty capture folder offers the record command (dark)', async ({ page }) => {
  await live(page, 'dark', { report: 'none', entries: [] });
  await expect(
    page.getByText('This folder needs two comparable captures.', { exact: false }),
  ).toBeVisible();
  await shot(page, 'captures-empty-dark');
});

test('comparison refused keeps the previous state (light)', async ({ page }) => {
  await live(page, 'light', {
    report: 'none',
    entries: captures,
    compare: {
      error: 'Capture after was modified: its summary has 18 bytes, the manifest recorded 4096',
    },
  });
  await page.getByRole('button', { name: /Compare captures/ }).click();
  await expect(page.getByRole('alert')).toContainText('was modified');
  await shot(page, 'compare-refused-light');
});

test('comparison from captures (dark)', async ({ page }) => {
  await live(page, 'dark', { report: 'none', entries: captures });
  await page.getByRole('button', { name: /Compare captures/ }).click();
  await expect(page.getByRole('heading', { name: 'Declared file inputs changed.' })).toBeVisible();
  await shot(page, 'compared-dark');
});

test('local session unavailable (light)', async ({ page }) => {
  await live(page, 'light', { report: 'down' });
  await expect(page.getByRole('alert')).toContainText('Session unavailable');
  await shot(page, 'session-down-light');
});

test('long identifiers wrap instead of overflowing (dark)', async ({ page }) => {
  const long = (s: string) => `@acme-platform/${'observability-instrumentation-'.repeat(4)}${s}`;
  const report: Report = {
    ...sample,
    tasks: sample.tasks.map((t) => ({
      ...t,
      id: `${long(t.package.replace('@fixture/', ''))}#${t.name}`,
      package: long(t.package.replace('@fixture/', '')),
      changes: t.changes.map((c) => ({
        ...c,
        field: `apps/${'deeply/nested/'.repeat(10)}${c.field}`,
      })),
    })),
  };
  await page.setViewportSize({ width: 1024, height: 900 });
  await live(page, 'dark', { report });
  await expect(page.getByRole('heading', { name: 'Declared file inputs changed.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, 'long-identifiers-dark');
});

test('empty search (light)', async ({ page }) => {
  await open(page, app, 'light');
  await page.getByRole('textbox', { name: 'Search tasks' }).fill('no-such-task');
  await expect(page.getByRole('heading', { name: 'No matching tasks' })).toBeVisible();
  await shot(page, 'empty-search-light');
});

test('export review dialog (dark)', async ({ page }) => {
  await open(page, app, 'dark');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveScreenshot('export-dialog-dark.png');
});

test('saved report as offline evidence (light)', async ({ page }) => {
  await open(page, app, 'light');
  await page.locator('input[type=file][aria-label="Saved report file"]').setInputFiles({
    name: 'saved-comparison.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sample)),
  });
  await expect(page.getByText('Saved report · offline evidence.')).toBeVisible();
  await shot(page, 'saved-report-light');
});
