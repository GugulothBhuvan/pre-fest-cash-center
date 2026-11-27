// The synthetic 2026 dataset: generated from the plan config, clearly labelled, no leakage, banked = UTR only.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import raw26 from '../src/data/bengaluru2026.json';
import raw25 from '../src/data/campusfest2025.json';
import config from '../src/data/plan2026.config.json';
import { buildDataset } from '../src/data/convert';
import { cashPosition, clean, cutoff, headline, snapshot, ts } from '../src/engine/engine';
import { cashCurve } from '../src/engine/cash';
import { computeAlerts } from '../src/engine/alerts';
import type { RawDataset } from '../src/engine/types';

const D = clean(raw26 as unknown as RawDataset);
const AS = (raw26 as unknown as RawDataset).event.history_end;

describe('2026 synthetic plan dataset', () => {
  it('is labelled synthetic and generated from the config', () => {
    expect(D.synthetic).toBe(true);
    expect(D.label).toMatch(/synthetic plan data/i);
    expect(config._SYNTHETIC).toMatch(/^SYNTHETIC/);
    expect(D.tables.opportunities.length).toBe(config.deals.length);
    expect(D.tables.brands.length).toBe(config.accounts.length);
  });
  it('has no record after data_as_of', () => {
    const cut = cutoff(AS);
    expect(D.tables.opp_history.every((h) => ts(h.effective_at) <= cut)).toBe(true);
    expect(D.tables.interactions.every((i) => ts(i.occurred_at) <= cut)).toBe(true);
    expect(D.payments.every((p) => !p.receipt_date || ts(p.receipt_date) <= cut)).toBe(true);
  });
  it('banked counts only receipts with UTR; receipts are hidden before their date', () => {
    const c = cashPosition(D, AS);
    const manual = D.payments.filter((p) => p.utr_recorded && p.receipt_date).reduce((t, p) => t + p.received_inr, 0);
    expect(c.banked).toBe(manual);
    expect(c.received_unverified).toBeGreaterThan(0);
    expect(cashPosition(D, '2026-02-01').banked).toBe(0);
  });
  it('cash curve and alerts evaluate bands', () => {
    const cc = cashCurve(D, AS);
    expect(cc.band).not.toBeNull();
    expect(cc.points.filter((p) => p.date > AS).every((p) => p.banked === null)).toBe(true);
    expect(computeAlerts(D, AS).some((a) => a.area === 'Signal')).toBe(true);
  });
  it('v6 signals read a realistic mix at the default as-of (3 Hold, 3 Change)', async () => {
    const { signalReadings } = await import('../src/engine/alerts');
    const r = Object.fromEntries(signalReadings(D, AS).map((x) => [x.rule.id, x.level]));
    expect(r).toEqual({ warm_leads: 'Hold', renewal_lois: 'Hold', advance_accepted: 'Change', intent_engaged: 'Change', slots_paid: 'Hold', banked_t5: 'Change' });
    expect(headline(D, AS).banked_goal).toBe(1_587_880);
    expect(headline(D, AS).confirmed_goal).toBe(45);
    expect(D.tables.opportunities.every((o) => ['E1', 'E2', 'E3', 'E4'].includes(o.engine ?? ''))).toBe(true);
  });
  it('v6 thresholds match slides_content_v6.json', async () => {
    const { SIGNALS, PLAN_CURVE, CASH_BANDS } = await import('../src/config/thresholds');
    const t = Object.fromEntries(SIGNALS.map((x) => [x.id, [x.scaleAbove, x.holdFrom, x.stopAtOrBelow, x.decisionWeek]]));
    expect(t.warm_leads.map((v) => Math.round(v * 10) / 10)).toEqual([5.8, 4.1, 2.4, 3]);
    expect(t.renewal_lois.map((v) => Math.round(v * 10) / 10)).toEqual([10.1, 7.1, 4.2, 4]);
    expect(t.advance_accepted.slice(0, 3).map((v) => Math.round(v * 100))).toEqual([42, 30, 18]);
    expect(t.intent_engaged).toEqual([9.6, 6.8, 4.0, 4]);
    expect(t.slots_paid.map((v) => Math.round(v * 10) / 10)).toEqual([5.4, 3.8, 2.3, 6]);
    expect(t.banked_t5.slice(0, 3).map((v) => Math.round(v / 10_000) / 10)).toEqual([10.2, 8.3, 5.6]);
    expect(PLAN_CURVE.find((p) => p.weeksToT === 5)!.inr).toBe(926_260);
    expect(PLAN_CURVE.at(-1)!.inr).toBe(1_587_880);
    expect(CASH_BANDS).toEqual({ scale: 1.1, hold: 0.9, change: 0.6 });
  });
  it('a snapshot before the campaign is empty', () => {
    expect(snapshot(D, '2026-01-10').opps.length).toBe(0);
  });
});

const SRC = process.env.SPONSOR_XLSX ?? '/home/claude/in/zip/Sponsor Dataset.xlsx';
describe.skipIf(!existsSync(SRC))('build-time conversion', () => {
  it('committed campusfest2025.json matches a fresh conversion of the workbook', () => {
    const wb = XLSX.read(readFileSync(SRC), { type: 'buffer', cellDates: false });
    const sheets: Record<string, Record<string, unknown>[]> = {};
    for (const n of wb.SheetNames) if (n !== 'Read me' && n !== 'Field guide') sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null, raw: true });
    const { dataset } = buildDataset(sheets, { id: 'campusfest2025', label: 'x', source: 'x' });
    expect(dataset!.tables).toEqual((raw25 as unknown as RawDataset).tables);
    expect(dataset!.payments_recorded).toBe(false);
  });
});
