// Reproduces engine/test_engine.py and outputs/verified_baseline.json on the 2025 source data.
import { describe, expect, it } from 'vitest';
import raw from '../src/data/campusfest2025.json';
import { brandFunnel, cashPosition, channelTable, clean, cutoff, funnelSummary, headline, median, pipeline, snapshot, staleDeals, totalDuplicatesDropped, ts, warmCold, applyEdits } from '../src/engine/engine';
import { projection, cashCurve } from '../src/engine/cash';
import type { RawDataset } from '../src/engine/types';

const C = clean(raw as unknown as RawDataset);
const END = '2025-04-20';

describe('dedup', () => {
  it('drops 6 exact duplicate rows with audit', () => {
    expect(totalDuplicatesDropped(C)).toBe(6);
    expect(C.audit.interactions.duplicate_ids.sort()).toEqual(['SI00001', 'SI00019', 'SI00110']);
    expect(C.audit.qualification.duplicate_ids).toEqual(['BQ0003']);
    expect(C.audit.opp_history.duplicate_ids.sort()).toEqual(['OH00001', 'OH00015']);
    expect(C.audit.interactions.rows).toBe(950);
    expect(C.audit.opp_history.rows).toBe(228);
  });
  it('ids are unique after dedup', () => {
    expect(new Set(C.tables.interactions.map((i) => i.interaction_id)).size).toBe(C.tables.interactions.length);
    expect(new Set(C.tables.opp_history.map((i) => i.history_id)).size).toBe(C.tables.opp_history.length);
  });
});

describe('as-of snapshots: no leakage', () => {
  for (const d of ['2025-02-15', '2025-03-15', '2025-04-20']) {
    it(d, () => {
      const s = snapshot(C, d);
      expect(s.interactions.every((i) => ts(i.occurred_at) <= s.cut)).toBe(true);
      expect(s.opps.every((o) => ts(o.effective_at) <= s.cut)).toBe(true);
      expect([...s.qual.values()].every((q) => ts(q.effective_at) <= s.cut)).toBe(true);
      expect(new Set(s.opps.map((o) => o.opportunity_id)).size).toBe(s.opps.length);
    });
  }
  it('end-of-day IST: a confirmation is visible on its own day, not the day before', () => {
    const conf = C.tables.opp_history.filter((h) => h.stage === 'partner_confirmed').sort((a, b) => ts(a.effective_at) - ts(b.effective_at))[0];
    const day = conf.effective_at.slice(0, 10);
    const prev = new Date(Date.parse(`${day}T12:00:00+05:30`) - 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
    expect(snapshot(C, day).oppById.get(conf.opportunity_id)?.stage).toBe('partner_confirmed');
    expect(snapshot(C, prev).oppById.get(conf.opportunity_id)?.stage).not.toBe('partner_confirmed');
    expect(cutoff('2025-03-15')).toBe(Date.parse('2025-03-15T23:59:59.999+05:30'));
  });
});

describe('targets', () => {
  it('launch plan (20) on 14 Mar, revised plan (28) on 15 Mar', () => {
    expect(headline(C, '2025-03-14').confirmed_goal).toBe(20);
    expect(headline(C, '2025-03-15').confirmed_goal).toBe(28);
    expect(headline(C, '2025-03-15').target_version).toBe('Sponsor revised plan');
  });
});

describe('reconciliation at end of history', () => {
  const h = headline(C, END);
  it('24 confirmed, ₹22.4L value, ₹20.0L cash, in-kind ₹2.4L', () => {
    expect(h.confirmed_opps).toBe(24);
    expect(h.confirmed_value).toBe(2_240_000);
    expect(h.confirmed_cash).toBe(2_000_000);
    expect(h.in_kind).toBe(240_000);
  });
  it('26 open deals worth ₹14.4L', () => {
    expect(h.open_opps).toBe(26);
    expect(h.open_pipeline_value).toBe(1_440_000);
    expect(pipeline(C, END).length).toBe(26);
  });
  it('brand funnel 180 → 180 → 79 → 60 → 60 → 45 → 24, monotonic', () => {
    const f = funnelSummary(brandFunnel(C, END))[0];
    expect([f.brands, f.contacted, f.engaged, f.meeting_held, f.qualified, f.proposal, f.confirmed]).toEqual([180, 180, 79, 60, 60, 45, 24]);
    expect(f.contacted >= f.engaged && f.engaged >= f.meeting_held).toBe(true);
  });
  it('every confirmed brand had a meeting; brand cash sums match', () => {
    const bf = brandFunnel(C, END);
    expect(bf.filter((b) => b.confirmed).every((b) => b.meeting_held)).toBe(true);
    expect(bf.reduce((t, b) => t + b.confirmed_cash, 0)).toBe(h.confirmed_cash);
  });
  it('industry split sums to total brands', () => {
    const by = funnelSummary(brandFunnel(C, END), (b) => b.industry);
    expect(by.reduce((t, r) => t + r.brands, 0)).toBe(180);
  });
  it('payments are not recorded → invoiced / banked are null, never invented', () => {
    const c = cashPosition(C, END);
    expect(c.banked).toBeNull();
    expect(c.invoiced).toBeNull();
    expect(cashCurve(C, END).points.every((p) => p.banked === null && p.invoiced === null)).toBe(true);
  });
  it('projection without receipts = 25% of confirmed cash (₹5.0L evidence floor)', () => {
    expect(projection(C, END).projected_prefest_banked).toBe(500_000);
  });
});

describe('channels', () => {
  it('warm 24/25, cold 0/33', () => {
    const wc = warmCold(C, END);
    expect([wc.warm.confirmed, wc.warm.opps]).toEqual([24, 25]);
    expect([wc.cold.confirmed, wc.cold.opps]).toEqual([0, 33]);
  });
  it('per-campaign table matches verified baseline', () => {
    const t = Object.fromEntries(channelTable(C, END).map((r) => [r.sponsor_campaign_id, r]));
    expect([t.SC01.events, t.SC01.attempts, t.SC01.opps, t.SC01.confirmed, t.SC01.open_value]).toEqual([507, 224, 11, 0, 490000]);
    expect([t.SC02.confirmed, t.SC02.confirmed_cash, t.SC02.confirmed_inkind]).toEqual([8, 640000, 145000]);
    expect([t.SC05.confirmed, t.SC05.confirmed_cash]).toEqual([9, 725000]);
    expect([t.SC04.confirmed, t.SC04.confirmed_cash]).toEqual([7, 635000]);
    expect(t.SC01.brands_first_touch).toBe(89);
  });
});

describe('stale deals', () => {
  it('all 26 open deals are stale entering fest day: median 42.5 days, max 80 (data/baseline.json)', () => {
    // end of 11 Apr == start of fest day 12 Apr, the reference used by build_baseline.py
    const st = staleDeals(C, '2025-04-11');
    expect(st.length).toBe(26);
    expect(median(st.map((o) => o.days_in_stage))).toBe(42.5);
    expect(Math.max(...st.map((o) => o.days_in_stage))).toBe(80);
  });
});

describe('edits recompute', () => {
  it('confirming an open deal moves it from pipeline to confirmed, only from the edit date on', () => {
    const open = pipeline(C, END)[0];
    const E = applyEdits(C, [{ seq: 1, opportunity_id: open.opportunity_id, at: '2025-04-20T23:59:00+05:30', changes: { stage: 'partner_confirmed' } }]);
    const h = headline(E, END);
    expect(h.confirmed_opps).toBe(25);
    expect(h.open_opps).toBe(25);
    expect(h.confirmed_value).toBe(2_240_000 + open.proposed_value_inr);
    expect(headline(E, '2025-04-19').confirmed_opps).toBe(24);
  });
});
