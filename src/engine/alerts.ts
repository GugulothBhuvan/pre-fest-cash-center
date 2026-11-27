// Alerts: Scale / Hold / Change / Stop badges computed from src/config/thresholds.ts.
import { BAND_ACTIONS, CHANNEL_RULES, SIGNALS, signalBand, type Band, type Signal } from '../config/thresholds';
import { cashCurve } from './cash';
import { brandFunnel, cashPosition, channelTable, cutoff, headline, snapshot, staleDeals, ts } from './engine';
import type { CleanDataset } from './types';

export type AlertLevel = Band | 'Pending' | 'Info';

export interface Alert {
  id: string;
  level: AlertLevel;
  area: 'Cash' | 'Channel' | 'Signal' | 'Pipeline' | 'Target';
  title: string;
  detail: string;
  action: string;
  cite: string[];
}

const DAY = 86_400_000;

export function weekNumber(ds: CleanDataset, asOf: string): number | null {
  const start = ds.plan?.campaign_start;
  if (!start) return null;
  return Math.floor((cutoff(asOf) - ts(`${start}T00:00:00+05:30`)) / (7 * DAY)) + 1;
}

export interface SignalReading {
  rule: Signal;
  value: number;
  display: string;
  band: Band;
  level: AlertLevel; // Pending before the decision week
  early: boolean;
  cite: string[];
}

export function fmtSignal(rule: Signal, v: number): string {
  if (rule.unit === 'share') return `${Math.round(v * 100)}%`;
  if (rule.unit === 'inr') return `₹${(v / 100_000).toFixed(1)}L`;
  if (rule.unit === 'per_week') return `${v.toFixed(1)}/wk`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** The six v6 leading signals, read on the live state as of a date. */
export function signalReadings(ds: CleanDataset, asOf: string): SignalReading[] {
  const wk = weekNumber(ds, asOf);
  if (wk === null) return [];
  const s = snapshot(ds, asOf);
  const brandEngine = new Map(ds.tables.brands.map((b) => [b.brand_id, b.engine ?? '']));
  const firsts = new Map<string, string>();
  for (const i of [...s.interactions].sort((a, b) => ts(a.occurred_at) - ts(b.occurred_at)))
    if (!i.origin_interaction_id && !firsts.has(i.brand_id)) firsts.set(i.brand_id, i.occurred_at);
  return SIGNALS.map((rule) => {
    let value = 0;
    let cite: string[] = [];
    let display = '';
    if (rule.id === 'warm_leads') {
      const from = s.cut - 21 * DAY;
      const leads = [...firsts.entries()].filter(([b, t]) => brandEngine.get(b) === 'E2' && ts(t) > from);
      value = leads.length / 3;
      cite = leads.map(([b]) => b);
      display = `${value.toFixed(1)}/wk (${leads.length} new E2 leads, trailing 3 weeks)`;
    } else if (rule.id === 'renewal_lois') {
      const os = s.opps.filter((o) => o.engine === 'E1' && o.max_stage_rank >= 3 && o.stage !== 'lost' && o.stage !== 'withdrawn');
      value = os.length;
      cite = os.map((o) => o.opportunity_id);
      display = `${value} of 24 (negotiating or signed)`;
    } else if (rule.id === 'advance_accepted') {
      const offered = s.opps
        .filter((o) => o.terms_offer && o.proposal_at && ts(o.proposal_at) <= s.cut)
        .sort((a, b) => ts(a.proposal_at!) - ts(b.proposal_at!) || a.opportunity_id.localeCompare(b.opportunity_id))
        .slice(0, 15);
      const acc = offered.filter((o) => (s.payments.get(o.opportunity_id)?.advance_pct ?? 0) >= 50);
      value = offered.length ? acc.length / Math.max(offered.length, Math.min(15, offered.length)) : 0;
      cite = offered.map((o) => o.opportunity_id);
      display = `${Math.round(value * 100)}% (${acc.length} of first ${offered.length} offered)`;
    } else if (rule.id === 'intent_engaged') {
      const bf = brandFunnel(ds, asOf).filter((b) => b.engine === 'E3');
      const eng = bf.filter((b) => b.engaged);
      value = eng.length;
      cite = eng.map((b) => b.brand_id);
      display = `${value} of ${bf.length} accounts`;
    } else if (rule.id === 'slots_paid') {
      const offered = s.opps
        .filter((o) => o.engine === 'E4')
        .sort((a, b) => ts(a.created_at) - ts(b.created_at) || a.opportunity_id.localeCompare(b.opportunity_id))
        .slice(0, 15);
      const paid = offered.filter((o) => {
        const p = s.payments.get(o.opportunity_id);
        return o.stage === 'partner_confirmed' && p?.utr_recorded && p.receipt_date && ts(p.receipt_date) <= s.cut;
      });
      value = paid.length;
      cite = paid.map((o) => o.opportunity_id);
      display = `${value} paid of first ${offered.length} offered`;
    } else {
      const c = cashPosition(ds, asOf);
      value = c.banked ?? 0;
      cite = c.ids.banked;
      display = `₹${(value / 100_000).toFixed(2)}L banked with UTR`;
    }
    const band = signalBand(rule, value);
    const early = wk < rule.decisionWeek;
    return { rule, value, display, band, level: early ? 'Pending' : band, early, cite };
  });
}

export function computeAlerts(ds: CleanDataset, asOf: string): Alert[] {
  const out: Alert[] = [];
  // Cash line
  const curve = cashCurve(ds, asOf);
  if (curve.payments_recorded && curve.band && curve.ratio !== null) {
    out.push({
      id: 'cash-band',
      level: curve.band,
      area: 'Cash',
      title: `Banked cash at ${Math.round(curve.ratio * 100)}% of the plan line`,
      detail: `Banked ₹${fmt(curve.asOfPoint.banked)} vs plan ₹${fmt(curve.asOfPoint.plan)} at ${curve.asOfPoint.weeksToT.toFixed(1)} weeks before the fest.`,
      action: BAND_ACTIONS[curve.band],
      cite: [],
    });
  } else {
    out.push({
      id: 'cash-band',
      level: 'Info',
      area: 'Cash',
      title: 'Banked cash not recorded',
      detail: 'This dataset has no invoices, receipts or UTRs, so the cash bands cannot be evaluated. Confirmed value is not cash collected.',
      action: 'Record payment terms and receipts (2026 schema) to activate cash alerts.',
      cite: [],
    });
  }
  // Target pacing
  const h = headline(ds, asOf);
  if (h.confirmed_goal) {
    // Before the fest, pace against a straight line from campaign start to fest day.
    const start = ts(`${ds.plan?.campaign_start ?? ds.event.history_start}T00:00:00+05:30`);
    const fest = ts(ds.event.event_starts_at);
    const elapsed = Math.min(1, Math.max(0.05, (cutoff(asOf) - start) / (fest - start)));
    const expected = h.confirmed_goal * elapsed;
    const r = h.confirmed_opps / expected;
    out.push({
      id: 'target',
      level: r >= 1.1 ? 'Scale' : r >= 0.85 ? 'Hold' : r >= 0.7 ? 'Change' : 'Stop',
      area: 'Target',
      title: `${h.confirmed_opps} of ${h.confirmed_goal} confirmed partnerships (${h.target_version})`,
      detail: `${elapsed < 1 ? `Pace: ${Math.round(elapsed * 100)}% of the campaign elapsed → ${expected.toFixed(1)} expected by now (${Math.round(r * 100)}%). ` : `Final: ${Math.round(r * 100)}% of goal. `}Qualified brands ${h.qualified_brands} of ${h.qualified_goal}. Target version in force at ${asOf}.`,
      action: r >= 1 ? 'Ahead of pace; shift closer time to collections.' : 'Close the gap with warm-origin deals; cold pipeline converted 0 of 33 in 2025.',
      cite: snapshot(ds, asOf).opps.filter((o) => o.stage === 'partner_confirmed').map((o) => o.opportunity_id),
    });
  }
  // Channels
  for (const c of channelTable(ds, asOf)) {
    let level: AlertLevel | null = null;
    let action = '';
    if (c.opps >= CHANNEL_RULES.stopMinOpps && c.confirmed === 0) {
      level = 'Stop';
      action = `Stop: ${c.opps} opportunities, 0 confirmed. Move hours to warm channels; keep a capped tripwire only.`;
    } else if (c.resolved >= CHANNEL_RULES.minResolved && (c.win_rate ?? 0) >= CHANNEL_RULES.scaleWinRate) {
      level = 'Scale';
      action = `Scale: ${Math.round((c.win_rate ?? 0) * 100)}% of resolved deals won. Add supply to this channel.`;
    } else if (c.resolved >= CHANNEL_RULES.minResolved) {
      level = 'Change';
      action = 'Change: conversion below the scale bar. Rework the offer or targeting.';
    }
    if (level)
      out.push({
        id: `ch-${c.sponsor_campaign_id}`,
        level,
        area: 'Channel',
        title: `${c.campaign_name} (${c.channel})`,
        detail: `${c.opps} opps · ${c.confirmed} confirmed · ${c.lost} lost · ${c.open} open · confirmed cash ₹${fmt(c.confirmed_cash)}`,
        action,
        cite: c.opp_ids,
      });
  }
  // v6 leading signals
  for (const b of signalReadings(ds, asOf)) {
    out.push({
      id: `sig-${b.rule.id}`,
      level: b.level,
      area: 'Signal',
      title: `${b.rule.idea}: ${b.rule.signal}`,
      detail: `${b.display}. Plan ${fmtSignal(b.rule, b.rule.plan)} · Scale > ${fmtSignal(b.rule, b.rule.scaleAbove)} · Hold ≥ ${fmtSignal(b.rule, b.rule.holdFrom)} · Stop ≤ ${fmtSignal(b.rule, b.rule.stopAtOrBelow)}. Read in Wk ${b.rule.decisionWeek}${b.early ? ` (early read: ${b.band})` : ''}.`,
      action: b.rule.actions[b.band],
      cite: b.cite,
    });
  }
  // Stale deals
  const stale = staleDeals(ds, asOf);
  if (stale.length)
    out.push({
      id: 'stale',
      level: 'Change',
      area: 'Pipeline',
      title: `${stale.length} stalled deals worth ₹${fmt(stale.reduce((t, o) => t + o.proposed_value_inr, 0))}`,
      detail: 'Open with >14 days without a stage move or >10 days in negotiating. Open the Stall Drawer for the pivot.',
      action: 'Diagnose each and create a pivot task (pre-registered 14-day rule).',
      cite: stale.map((o) => o.opportunity_id),
    });
  const rank: Record<AlertLevel, number> = { Stop: 0, Change: 1, Pending: 2, Hold: 3, Scale: 4, Info: 5 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

function fmt(n: number | null): string {
  if (n === null) return '—';
  return n.toLocaleString('en-IN');
}
