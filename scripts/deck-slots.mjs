// Crop-ready shots for the strategy deck's "Growth Center" panel: Copilot panel alone (tall) and Tasks with example tasks.
// Usage: npm run dev, then: node scripts/deck-slots.mjs   (BASE_URL defaults to http://localhost:5173)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = fileURLToPath(new URL('../docs/deck-shots/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const CHROME =
  process.env.CHROME ??
  (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
const browser = await chromium.launch({ executablePath: CHROME });

// Example tasks (illustrative), as a lead would create them from alerts and stuck deals on 7 Mar.
const TASKS = [
  ['Get the bank reference (UTR) for ₹1.3L received', 'Kabir Shah', '2026-03-06', 'O103', 'manual'],
  ['Payment reminder: invoice due 10 Mar', 'Meera Iyer', '2026-03-08', 'O138', 'copilot'],
  ['Offer a paid-at-booking slot now (budget frozen)', 'Nisha Rao', '2026-03-09', 'O110', 'stall_drawer'],
  ['Multi-thread: reach the Brand Marketing Lead', 'Riya Kapoor', '2026-03-09', 'O113', 'copilot'],
  ['Send the proof pack, then ask for the 50% advance', 'Kabir Shah', '2026-03-10', 'O132', 'stall_drawer'],
  ['Offer 60% invoiced at T−6 against pre-fest deliverables', 'Nisha Rao', '2026-03-11', 'O119', 'stall_drawer'],
  ['Re-open through an alumni intro', 'Nisha Rao', '2026-03-12', 'O115', 'manual'],
].map(([title, owner, deadline, deal_id, source], i) => ({ id: `TKdemo${i}`, title, owner, deadline, deal_id, status: 'open', created_at: '2026-03-07T10:00:00+05:30', source }));

async function ctxFor() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((tasks) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.clear();
    localStorage.setItem('growth-center:theme', 'light');
    localStorage.setItem('growth-center:toured', '1');
    localStorage.setItem('growth-center:v1:bengaluru2026', JSON.stringify({ edits: [], tasks }));
    sessionStorage.setItem('seeded', '1');
  }, TASKS);
  return ctx;
}

{
  const ctx = await ctxFor();
  const p = await ctx.newPage();
  await p.goto(`${BASE}/?preview=head&tab=tasks&copilot=0`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${OUT}13-head-tasks.png` });
  await p.locator('main').screenshot({ path: `${OUT}13b-tasks-panel-only.png` });
  console.log('saved tasks');
  await ctx.close();
}
{
  const ctx = await ctxFor();
  const p = await ctx.newPage();
  await p.goto(`${BASE}/?preview=head&tab=home&copilot=1`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(900);
  await p.getByRole('button', { name: 'force offline' }).click().catch(() => {});
  await p.getByLabel('Ask the copilot').fill("We're behind on cash: what now?");
  await p.keyboard.press('Enter');
  await p.waitForTimeout(1500);
  await p.locator('aside.copilot-dock').screenshot({ path: `${OUT}07b-copilot-panel-only.png` });
  console.log('saved copilot panel');
  await ctx.close();
}
await browser.close();
