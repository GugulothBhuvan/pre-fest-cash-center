// Screenshots of key views at 1280 and 390 widths + console error capture.
// Usage: npm run build && npx vite preview --port 4173 & node scripts/screenshots.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome'), args: ['--no-sandbox'] });
const errors = [];

async function page(width, theme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 860 }, deviceScaleFactor: width < 500 ? 2 : 1 });
  await ctx.addInitScript((t) => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.clear();
        localStorage.setItem('growth-center:theme', t);
        sessionStorage.setItem('seeded', '1');
      }
    } catch {}
  }, theme);
  const p = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && errors.push(`[${width}] ${m.text()}`));
  p.on('pageerror', (e) => errors.push(`[${width}] pageerror ${e.message}`));
  return p;
}

async function shot(p, name, full = true) {
  await p.waitForTimeout(350);
  await p.screenshot({ path: `${OUT}${name}.png`, fullPage: full });
  console.log('saved', name);
}

const views = ['overview', 'cash', 'channels', 'deals', 'tasks', 'alerts'];
for (const width of [1280, 390]) {
  const p = await page(width);
  for (const ds of ['bengaluru2026', 'campusfest2025']) {
    for (const v of views) {
      if (ds === 'campusfest2025' && !['overview', 'cash', 'channels', 'deals'].includes(v)) continue;
      await p.goto(`${BASE}/?dataset=${ds}&tab=${v}&copilot=0`, { waitUntil: 'networkidle' });
      await shot(p, `${width}-${ds}-${v}`, width >= 1280 || v !== 'deals');
    }
  }
  // stall drawer
  await p.goto(`${BASE}/?dataset=bengaluru2026&tab=channels&copilot=0`, { waitUntil: 'networkidle' });
  await p.getByRole('button', { name: 'Diagnose' }).nth(2).click();
  await shot(p, `${width}-bengaluru2026-stall-drawer`, false);
  await p.getByRole('button', { name: 'Create task' }).click();
  await p.keyboard.press('Escape');
  // copilot
  await p.goto(`${BASE}/?dataset=bengaluru2026&tab=overview&copilot=1`, { waitUntil: 'networkidle' });
  const box = p.getByLabel('Ask the copilot');
  for (const q of ['Show the six leading signals', 'Why is O113 stuck?', 'Create a task for O113 in 2 days']) {
    await box.fill(q);
    await box.press('Enter');
    await p.waitForTimeout(250);
  }
  await p.getByRole('button', { name: 'Confirm' }).last().click();
  await shot(p, `${width}-bengaluru2026-copilot`, false);
  await p.goto(`${BASE}/?dataset=campusfest2025&tab=overview&copilot=1`, { waitUntil: 'networkidle' });
  for (const q of ['How much cash was collected before the fest?', 'Warm vs cold channels']) {
    await box.fill(q);
    await box.press('Enter');
    await p.waitForTimeout(250);
  }
  await shot(p, `${width}-campusfest2025-copilot`, false);
  await p.context().close();
}
// dark mode
const d = await page(1280, 'dark');
for (const v of ['overview', 'cash']) {
  await d.goto(`${BASE}/?dataset=bengaluru2026&tab=${v}&copilot=1`, { waitUntil: 'networkidle' });
  await shot(d, `1280-dark-bengaluru2026-${v}`, false);
}
const d2 = await page(390, 'dark');
await d2.goto(`${BASE}/?dataset=bengaluru2026&tab=overview&copilot=0`, { waitUntil: 'networkidle' });
await shot(d2, `390-dark-bengaluru2026-overview`, false);
await browser.close();
const relevant = errors.filter((e) => !/api\/chat/.test(e));
console.log(`console errors: ${relevant.length}`);
for (const e of errors) console.log('  ', e);
process.exit(relevant.length ? 1 : 0);
