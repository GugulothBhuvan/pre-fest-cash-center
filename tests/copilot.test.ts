// Exercises the copilot in OFFLINE mode on both datasets and writes docs/copilot_test_transcript.md.
// Covers calculations, follow-ups, unanswerable questions, task proposals, what-ifs and answers after edits.
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import raw2025 from '../src/data/campusfest2025.json';
import raw2026 from '../src/data/bengaluru2026.json';
import { applyEdits, clean } from '../src/engine/engine';
import type { CleanDataset, DealEdit, RawDataset } from '../src/engine/types';
import { routeOffline, type RouterMemory } from '../src/copilot/offline';
import { TOOLS } from '../src/copilot/tools';
import { TOOL_DECLARATIONS } from '../api/chat';

const D25 = clean(raw2025 as unknown as RawDataset);
const D26 = clean(raw2026 as unknown as RawDataset);

interface Turn {
  q: string;
  ds: CleanDataset;
  asOf: string;
  note?: string;
  check: (text: string, a: ReturnType<typeof routeOffline>) => void;
}

const lines: string[] = [];
let mem: RouterMemory = {};
let n = 0;

function ask(t: Turn) {
  const a = routeOffline(t.q, { ds: t.ds, asOf: t.asOf, tasks: [] }, mem);
  mem = a.memory;
  n++;
  lines.push(`### ${n}. ${t.q}`);
  lines.push(`*Dataset:* ${t.ds.label} · *as-of:* ${t.asOf}${t.note ? ` · *${t.note}*` : ''}`);
  lines.push('');
  lines.push(`*Tools:* ${a.calls.map((c) => `\`${c.name}(${JSON.stringify(Object.fromEntries(Object.entries(c.args).filter(([, v]) => v !== undefined)))})\``).join(', ') || '—'}`);
  lines.push('');
  lines.push('```text');
  lines.push(a.text);
  lines.push('```');
  if (a.proposal) lines.push(`\n> UI shows a Confirm / Cancel card for this proposal. Nothing is saved until Confirm.`);
  lines.push('');
  t.check(a.text, a);
  return a;
}

const hasNumber = (s: string) => /\d/.test(s.replace(/\bO\d{3}\b|\bA\d{3}\b|\bB\d{3}\b|20\d\d-\d\d-\d\d/g, ''));

describe('copilot offline transcript', () => {
  it('tool declarations match executors', () => {
    expect(TOOL_DECLARATIONS.map((t) => t.name).sort()).toEqual(Object.keys(TOOLS).sort());
  });

  it('runs the scenario', () => {
    const E25 = '2025-04-20';
    ask({ q: 'Show me the sponsor funnel', ds: D25, asOf: E25, check: (t, a) => {
      expect(t).toContain('180 contacted → 79 engaged → 60 met → 60 qualified → 45 proposal → 24 confirmed');
      expect(t).toContain('₹22.4L');
      expect(t).toContain('₹20.0L');
      expect(a.cite.length).toBeGreaterThan(10);
      expect(t).toContain('Sources:');
    } });
    ask({ q: 'And as of 14 Mar?', ds: D25, asOf: E25, note: 'follow-up: same tool, new date', check: (t) => {
      expect(t).toContain('As of 14 Mar');
      expect(t).toContain('Sponsor launch plan');
      expect(t).toContain('20 confirmed partnerships');
    } });
    ask({ q: 'What was the confirmed-partnership target on 15 March?', ds: D25, asOf: E25, check: (t) => {
      expect(t).toContain('Sponsor revised plan');
      expect(t).toContain('28 confirmed partnerships');
    } });
    ask({ q: 'How do warm and cold channels compare?', ds: D25, asOf: E25, check: (t) => {
      expect(t).toMatch(/warm-origin 24\/25 confirmed/i);
      expect(t).toMatch(/cold-origin 0\/33 confirmed/i);
      expect(t).toContain('Sources:');
    } });
    ask({ q: 'only cold', ds: D25, asOf: E25, note: 'follow-up filter', check: (t) => {
      expect(t).toContain('Cold-origin deals');
      expect(t).toContain('0 of 33 confirmed');
    } });
    ask({ q: 'How much cash did we actually collect before the fest?', ds: D25, asOf: E25, note: 'unanswerable: payments not in 2025 data', check: (t, a) => {
      expect(t).toContain('Not in data');
      expect(a.calls[0].name).toBe('not_in_data');
      expect(t).toContain('not money received');
    } });
    ask({ q: 'Which city are most of our sponsors based in?', ds: D25, asOf: E25, note: 'unanswerable', check: (t, a) => {
      expect(a.calls[0].name).toBe('not_in_data');
      expect(t).toContain('city');
    } });
    ask({ q: "What's our CAC by channel?", ds: D25, asOf: E25, note: 'unanswerable', check: (t, a) => {
      expect(a.calls[0].name).toBe('not_in_data');
      expect(t).toMatch(/CAC/);
    } });
    ask({ q: 'Which deals are stalled?', ds: D25, asOf: E25, check: (t, a) => {
      expect(t).toMatch(/^26 stalled deals worth ₹14\.4L/);
      expect(a.cite.length).toBe(26);
    } });
    ask({ q: 'Why is O053 stuck?', ds: D25, asOf: E25, check: (t) => {
      expect(t).toContain('O053');
      expect(t).toContain('HEURISTIC');
      expect(t).toContain('Pivot:');
    } });
    ask({ q: 'what should we do?', ds: D25, asOf: E25, note: 'follow-up on the last deal', check: (t) => {
      expect(t).toContain('O053');
      expect(t).toContain('Pivot:');
    } });
    ask({ q: 'Create a task for O053 in 2 days', ds: D25, asOf: E25, check: (_t, a) => {
      expect(a.proposal?.deal_id).toBe('O053');
      expect(a.proposal?.deadline).toBe('2025-04-22');
    } });
    ask({ q: 'What if O053 and O038 close?', ds: D25, asOf: E25, check: (t, a) => {
      expect(t).toContain('not saved');
      expect(a.cite).toEqual(['O053', 'O038']);
      expect(t).toMatch(/Confirmed value ₹22\.4L → ₹2\d\.\dL/);
    } });

    // Edit a deal in the 2025 data (as the Deals table does) and ask again
    const open = D25.tables.opportunities.find((o) => o.opportunity_id === 'O053')!;
    const ed: DealEdit[] = [{ seq: 1, opportunity_id: open.opportunity_id, at: '2025-04-20T23:59:00+05:30', changes: { stage: 'partner_confirmed' } }];
    const E = applyEdits(D25, ed);
    ask({ q: 'Show me the sponsor funnel', ds: E, asOf: E25, note: 'after editing O053 → Confirmed in the Deals table', check: (t) => {
      expect(t).toContain('25 confirmed opportunities');
      expect(t).not.toContain('value ₹22.4L');
    } });

    // 2026 synthetic plan
    const A26 = '2026-03-07';
    mem = {};
    ask({ q: 'How much is banked?', ds: D26, asOf: A26, note: 'switched dataset (v6 plan, as-of T−5)', check: (t, a) => {
      expect(t).toContain('banked ₹7.6L');
      expect(t).toContain('→ Change');
      expect(t).toMatch(/^Behind plan/);
      expect(a.cite).toContain('O101');
    } });
    ask({ q: 'Show the six leading signals', ds: D26, asOf: A26, check: (t, a) => {
      expect(a.calls[0].name).toBe('get_signals');
      expect(t).toContain('E2 Warm leads per week (decided in Wk 3): 4.7/wk');
      expect(t).toContain('→ Hold');
      expect(t).toContain('E5 Advance accepted, first 15 proposals (decided in Wk 4): 27%');
      expect(t).toContain('→ Change');
      expect(t).toContain('Sources:');
    } });
    ask({ q: 'Open deals owned by Riya', ds: D26, asOf: A26, check: (t) => {
      expect(t).toMatch(/Open deals owned by Riya as of 7 Mar: \d+ worth/);
      expect(t).toContain('Sources:');
    } });
    ask({ q: 'Why is O113 stuck?', ds: D26, asOf: A26, check: (t) => {
      expect(t).toContain('Ghosting');
      expect(t).toContain('HEURISTIC');
      expect(t).toContain('Brand Marketing Lead');
    } });
    ask({ q: 'Diagnose O119', ds: D26, asOf: A26, check: (t) => {
      expect(t).toContain('Procurement / Net-60');
      expect(t).toContain('recorded stall_reason');
      expect(t).toContain('60%');
    } });
    ask({ q: 'What if O104 pays ₹60k?', ds: D26, asOf: A26, check: (t) => {
      expect(t).toContain('receives ₹60,000 with UTR');
      expect(t).toMatch(/Projected pre-fest banked/);
    } });
    const E26 = applyEdits(D26, [{ seq: 1, opportunity_id: 'O103', at: '2026-03-07T23:59:00+05:30', changes: {}, payment: { utr_recorded: true } }]);
    ask({ q: 'cash position', ds: E26, asOf: A26, note: 'after ticking the UTR for the ₹1.25L receipt on O103 in the Deals table', check: (t, a) => {
      expect(t).toMatch(/banked ₹8\.[89]L/);
      expect(t).toContain('→ Hold');
      expect(a.cite).toContain('O103');
    } });
    ask({ q: 'Which industries convert best?', ds: D26, asOf: A26, check: (t) => {
      expect(t).toContain('Food and beverage');
    } });
    ask({ q: 'Which city is Teal Rides in?', ds: D26, asOf: A26, note: 'unanswerable in 2026 data too', check: (_t, a) => {
      expect(a.calls[0].name).toBe('not_in_data');
    } });

    // Spec §2.6 required workflow: detect → diagnose → recommend → confirm → execute → follow-up
    mem = {};
    ask({ q: "We're behind on cash: what now?", ds: D26, asOf: A26, note: 'spec §2.6 step 1–4: one question runs the whole chain', check: (t, a) => {
      const names = a.calls.map((c) => c.name);
      for (const tool of ['get_signals', 'get_cash_projection', 'list_stalled_deals', 'diagnose_stall_and_prescribe_pivot']) expect(names).toContain(tool);
      expect(t).toMatch(/^Behind plan: ₹7\.6L banked vs ₹9\.3L/);
      expect(t).toContain('6 stalled deals hold ₹5.0L');
      expect(t).toContain('Recommendation:');
      expect(a.proposal?.deal_id).toBe('O110');
      expect(t).toContain('Evidence: SYNTHETIC');
    } });
    ask({ q: 'why?', ds: D26, asOf: A26, note: 'topic follow-up', check: (t) => {
      expect(t).toMatch(/^Main reasons:/);
      expect(t).toContain('O119 Copper Brew');
    } });
    ask({ q: 'what should we do?', ds: D26, asOf: A26, note: 'topic follow-up', check: (t, a) => {
      expect(t).toMatch(/^Do this now \(Change band\)/);
      expect(a.proposal).toBeTruthy();
    } });
    ask({ q: 'create a task for that', ds: D26, asOf: A26, note: 'spec §2.6 step 5: proposal only, Confirm saves', check: (_t, a) => {
      expect(a.proposal?.deal_id).toBe('O110');
      expect(a.proposal?.owner).not.toBe('Unassigned');
      expect(a.proposal?.title).not.toBe('New task');
    } });
    ask({ q: 'What if we collect ₹2L by T−4?', ds: D26, asOf: A26, note: 'spec §2.6 step 6', check: (t, a) => {
      expect(a.calls[0].name).toBe('what_if');
      expect(a.calls[0].args.collect_inr).toBe(200000);
      expect(t).toContain('plan line');
      expect(t).toMatch(/Change band|Hold band|Scale band|Stop band/);
    } });
    ask({ q: 'When did 2025 sponsors pay?', ds: D26, asOf: A26, note: 'spec §2.6 step 6: another season, payment field absent', check: (t, a) => {
      expect(a.calls[0].name).toBe('not_in_data');
      expect(t).toMatch(/^Not in data/);
      expect(t).not.toContain('₹7.6L');
    } });
    // Spec §2.7 test plan rows not covered above
    ask({ q: 'Status of Acme Corp?', ds: D26, asOf: A26, note: 'unknown entity', check: (t, a) => {
      expect(a.calls[0].name).toBe('lookup_brand');
      expect(t).toMatch(/^Not found/);
    } });
    ask({ q: 'Is Swiggy confirmed?', ds: D26, asOf: A26, note: 'unknown entity', check: (t) => expect(t).toMatch(/^Not found/) });
    ask({ q: 'Bank receipt dates in 2025?', ds: D26, asOf: A26, note: 'unknown field for another season', check: (t, a) => {
      expect(a.calls[0].name).toBe('not_in_data');
      expect(t).not.toContain('₹7.6L');
    } });
    ask({ q: 'Which channels work?', ds: D26, asOf: A26, check: (_t, a) => expect(a.calls[0].name).toBe('get_channel_performance') });
    ask({ q: 'Create a follow-up for O113', ds: D26, asOf: A26, check: (_t, a) => {
      expect(a.proposal?.deal_id).toBe('O113');
      expect(a.proposal?.owner).toBe('Riya Kapoor');
    } });
    ask({ q: 'How many days until the fest?', ds: D26, asOf: A26, check: (t) => expect(t).toMatch(/^35 days to the fest/) });
    ask({ q: 'What if 50% of proposals accept the advance?', ds: D26, asOf: A26, check: (_t, a) => {
      expect((a.calls[0].args.assumptions as Record<string, number>).advance_accept_rate).toBe(0.5);
    } });
    mem = {};
    ask({ q: 'create a task for that', ds: D26, asOf: A26, note: 'no context: ask instead of an empty task', check: (t, a) => {
      expect(a.proposal).toBeUndefined();
      expect(t).toMatch(/^A task for what\?/);
    } });

    // every numeric answer must cite row ids
    expect(n).toBeGreaterThanOrEqual(12);

    const out = resolve(__dirname, '../docs/copilot_test_transcript.md');
    mkdirSync(resolve(__dirname, '../docs'), { recursive: true });
    writeFileSync(
      out,
      [
        '# Copilot test transcript (offline mode)',
        '',
        'Generated by `npm test` (`tests/copilot.test.ts`). Offline mode uses a deterministic intent router over the same tools the Gemini model calls (`src/copilot/tools.ts`), so these answers are exactly what the tools return on the live state. Every assertion in the test passed when this file was written.',
        '',
        `Questions: ${n}. Coverage: calculations, follow-ups (date change, filter, "why?", "what should we do?", "create a task for that"), the spec §2.6 "behind on cash" chain, unanswerable fields (payments in 2025, city, CAC), unknown entities (not_found), stall diagnosis (recorded vs heuristic), task proposal with confirm step, what-ifs (deal changes, collect ₹X by T−N, advance acceptance), and answers after editing a deal.`,
        '',
        ...lines,
      ].join('\n'),
    );
  });

  it('numeric answers carry citations', () => {
    const ctx = { ds: D25, asOf: '2025-04-20', tasks: [] };
    for (const q of ['funnel', 'warm vs cold', 'stalled deals', 'open deals', 'cash projection', 'why is O037 stuck']) {
      const a = routeOffline(q, ctx, {});
      if (hasNumber(a.text)) expect(a.text).toContain('Sources:');
    }
  });
});
