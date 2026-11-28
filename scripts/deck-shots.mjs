// Deck screenshots per role, desktop and phone, using the dev-only ?preview=<role> mode (no login).
// Usage: npm run dev, then: node scripts/deck-shots.mjs   (BASE_URL defaults to http://localhost:5173)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = fileURLToPath(new URL('../docs/deck-shots/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const CHROME =
  process.env.CHROME ??
  (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath: CHROME });
const errors = [];

async function open(role, { phone = false, tab, copilot = false, full = false, name, before }) {
  const ctx = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  );
  await ctx.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.clear();
        localStorage.setItem('growth-center:theme', 'light');
        localStorage.setItem('growth-center:toured', '1');
        sessionStorage.setItem('seeded', '1');
      }
    } catch {}
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
  await p.goto(`${BASE}/?preview=${role}&tab=${tab}&copilot=${copilot ? 1 : 0}`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(900);
  // Close the first-run welcome if it shows.
  for (const label of ['Skip', 'Close', 'Got it', 'Not now']) {
    const b = p.getByRole('button', { name: label, exact: true });
    if (await b.count()) await b.first().click().catch(() => {});
  }
  if (before) await before(p);
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}${name}.png`, fullPage: full });
  console.log('saved', name);
  await ctx.close();
}

const shots = [
  // Head of Spons
  { role: 'head', tab: 'home', name: '01-head-home', full: false },
  { role: 'head', tab: 'home', name: '01b-head-home-full', full: true },
  { role: 'head', tab: 'deals', name: '02-head-pipeline-board' },
  { role: 'head', tab: 'team', name: '03-head-team' },
  { role: 'head', tab: 'cash', name: '04-head-cash-curve' },
  { role: 'head', tab: 'alerts', name: '05-head-alerts' },
  { role: 'head', tab: 'home', copilot: true, name: '06-head-copilot' },
  {
    role: 'head',
    tab: 'home',
    copilot: true,
    name: '07-head-copilot-answer',
    before: async (p) => {
      await p.getByRole('button', { name: 'force offline' }).click().catch(() => {});
      await p.getByLabel('Ask the copilot').fill("We're behind on cash: what now?");
      await p.keyboard.press('Enter');
      await p.waitForTimeout(1200);
    },
  },
  { role: 'head', tab: 'home', name: '08-new-lead-dialog', before: async (p) => p.getByRole('button', { name: 'New lead' }).first().click() },
  { role: 'head', tab: 'home', name: '09-log-activity-dialog', before: async (p) => p.getByRole('button', { name: 'Log activity' }).first().click() },
  // Core member
  { role: 'core', tab: 'todo', name: '10-core-my-day' },
  // Coordinator
  { role: 'associate', tab: 'todo', name: '11-coordinator-my-day' },
  { role: 'associate', tab: 'deals', name: '12-coordinator-pipeline' },
  // Phone
  { role: 'head', tab: 'home', phone: true, name: '20-phone-head-home' },
  { role: 'associate', tab: 'todo', phone: true, name: '21-phone-coordinator-my-day' },
  { role: 'head', tab: 'deals', phone: true, name: '22-phone-pipeline-board' },
  { role: 'head', tab: 'home', phone: true, copilot: true, name: '23-phone-copilot' },
  { role: 'head', tab: 'team', phone: true, name: '24-phone-team' },
];

for (const s of shots) await open(s.role, s);
await browser.close();
if (errors.length) {
  console.log('\nConsole errors:\n' + [...new Set(errors)].join('\n'));
  process.exitCode = 1;
} else console.log('\nNo console errors.');
