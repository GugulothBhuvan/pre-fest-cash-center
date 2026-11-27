// Cash curve (Confirmed → Invoiced → Banked by week to T) and the pre-fest banked projection.
import { CASH_BANDS, CASH_PLAN_CURVE, DEFAULT_BANKED_GOAL_INR, DO_NOTHING_CURVE, PROJECTION, STRETCH_CURVE, bandFor, type Band } from '../config/thresholds';
import { addDays, cashPosition, cutoff, festDate, snapshot, ts } from './engine';
import type { CleanDataset } from './types';

const DAY = 86_400_000;

export function planShare(weeksToT: number): number {
  const pts = CASH_PLAN_CURVE;
  if (weeksToT >= pts[0].weeksToT) return pts[0].share;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1];
    if (weeksToT <= a.weeksToT && weeksToT >= b.weeksToT) {
      const f = (a.weeksToT - weeksToT) / (a.weeksToT - b.weeksToT);
      return a.share + f * (b.share - a.share);
    }
  }
  return 1;
}

/** Interpolate an absolute v6 curve (₹) at fractional weeks-to-T. */
export function curveAt(curve: Array<{ weeksToT: number; inr: number }>, w: number): number {
  if (w >= curve[0].weeksToT) return curve[0].inr;
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i],
      b = curve[i + 1];
    if (w <= a.weeksToT && w >= b.weeksToT) return Math.round(a.inr + ((a.weeksToT - w) / (a.weeksToT - b.weeksToT)) * (b.inr - a.inr));
  }
  return curve[curve.length - 1].inr;
}

export function bankedGoal(ds: CleanDataset, asOf: string): number {
  const s = snapshot(ds, asOf);
  return s.target?.banked_cash_goal_inr ?? ds.tables.targets.find((t) => t.banked_cash_goal_inr)?.banked_cash_goal_inr ?? DEFAULT_BANKED_GOAL_INR;
}

export function weeksToT(ds: CleanDataset, date: string): number {
  return (ts(`${festDate(ds)}T10:00:00+05:30`) - cutoff(date)) / (7 * DAY);
}

export interface CurvePoint {
  date: string;
  label: string;
  weeksToT: number;
  confirmed: number | null;
  invoiced: number | null;
  banked: number | null;
  plan: number | null;
  stretch: number | null;
  doNothing: number | null;
  bandStop: number | null; // stacked band thicknesses for the chart
  bandChange: number | null;
  bandHold: number | null;
  bandScale: number | null;
  isAsOf: boolean;
}

export interface CashCurve {
  points: CurvePoint[];
  goal: number;
  payments_recorded: boolean;
  asOfPoint: CurvePoint;
  ratio: number | null;
  band: Band | null;
  dataEnd: string;
}

export function cashCurve(ds: CleanDataset, asOf: string): CashCurve {
  const fest = festDate(ds);
  const start = ds.plan?.campaign_start ?? ds.event.history_start;
  const totalWeeks = Math.ceil((ts(fest) - ts(start)) / (7 * DAY));
  const goal = bankedGoal(ds, asOf);
  const dataEnd = ds.event.history_end;
  const visibleEnd = asOf < dataEnd ? asOf : dataEnd; // no leakage beyond as-of, no extrapolation beyond data
  const dates = new Set<string>();
  const grid = new Map<string, number>();
  for (let k = totalWeeks; k >= 0; k--) {
    const d = addDays(fest, -7 * k);
    dates.add(d);
    grid.set(d, k);
  }
  if (asOf >= start && asOf <= fest) dates.add(asOf);
  const sorted = [...dates].sort();
  const points = sorted.map((d) => {
    // grid dates sit exactly on T−k; other dates (an off-grid as-of) use end-of-day fractional weeks
    const w = grid.has(d) ? grid.get(d)! : Math.max(0, weeksToT(ds, d));
    const visible = d <= visibleEnd;
    const c = visible ? cashPosition(ds, d) : null;
    const plan = ds.payments_recorded ? Math.round(goal * planShare(w)) : null;
    return {
      date: d,
      label: grid.has(d) ? (grid.get(d) === 0 ? 'T' : `T−${grid.get(d)}`) : 'as-of',
      weeksToT: w,
      confirmed: c ? c.confirmed_cash : null,
      invoiced: c && c.invoiced !== null ? c.invoiced : null,
      banked: c && c.banked !== null ? c.banked : null,
      plan,
      stretch: ds.payments_recorded ? curveAt(STRETCH_CURVE, w) : null,
      doNothing: ds.payments_recorded ? curveAt(DO_NOTHING_CURVE, w) : null,
      bandStop: plan === null ? null : plan * CASH_BANDS.change,
      bandChange: plan === null ? null : plan * (CASH_BANDS.hold - CASH_BANDS.change),
      bandHold: plan === null ? null : plan * (CASH_BANDS.scale - CASH_BANDS.hold),
      bandScale: plan === null ? null : plan * 0.4,
      isAsOf: d === asOf,
    } satisfies CurvePoint;
  });
  const asOfPoint = points.find((p) => p.isAsOf) ?? points.filter((p) => p.date <= asOf).slice(-1)[0] ?? points[0];
  let ratio: number | null = null;
  let band: Band | null = null;
  if (ds.payments_recorded && asOfPoint.plan && asOfPoint.banked !== null) {
    ratio = asOfPoint.banked / asOfPoint.plan;
    band = bandFor(ratio);
  }
  return { points, goal, payments_recorded: ds.payments_recorded, asOfPoint, ratio, band, dataEnd };
}

export interface ProjectionComponent {
  key: string;
  label: string;
  basis_inr: number;
  factor: string;
  expected_inr: number;
  tag: 'DATA' | 'PRIMARY' | 'ASSUMPTION' | 'SYNTHETIC';
  ids: string[];
}

export interface Projection {
  as_of: string;
  fest_date: string;
  payments_recorded: boolean;
  banked_to_date: number | null;
  components: ProjectionComponent[];
  projected_prefest_banked: number;
  goal: number;
  note: string;
}

export interface ProjectionAssumptions {
  prefestShareNormal?: number;
  prefestShareAdvance?: number;
  collectDueBeforeFest?: number;
  winRateWarm?: number;
  winRateCold?: number;
  slotFill?: number;
  /** What-if only: share (0–1) of deals without an advance that accept the 50% advance from now on. */
  advanceAcceptRate?: number;
}

export function projection(ds: CleanDataset, asOf: string, a: ProjectionAssumptions = {}): Projection {
  const P = { ...PROJECTION, ...a };
  const r = typeof a.advanceAcceptRate === 'number' ? Math.max(0, Math.min(1, a.advanceAcceptRate)) : null;
  const blend = (base: number) => (r === null ? base : r * P.prefestShareAdvance + (1 - r) * base);
  const s = snapshot(ds, asOf);
  const fest = festDate(ds);
  const festCut = ts(`${fest}T10:00:00+05:30`);
  const comps: Record<string, ProjectionComponent> = {};
  const add = (key: string, label: string, factor: string, tag: ProjectionComponent['tag'], basis: number, exp: number, id: string) => {
    const c = (comps[key] ??= { key, label, basis_inr: 0, factor, expected_inr: 0, tag, ids: [] });
    c.basis_inr += basis;
    c.expected_inr += exp;
    if (!c.ids.includes(id)) c.ids.push(id);
  };
  for (const o of s.opps) {
    if (o.support_type !== 'cash') continue;
    const p = ds.payments_recorded ? s.payments.get(o.opportunity_id) : undefined;
    const adv = (p?.advance_pct ?? 0) >= 50;
    const share = adv ? P.prefestShareAdvance : P.prefestShareNormal;
    if (o.stage === 'partner_confirmed') {
      const value = o.confirmed_value_inr;
      if (!ds.payments_recorded) {
        add('confirmed_normal', 'Confirmed cash, receipts not recorded', `× ${pct(P.prefestShareNormal)} pre-fest share`, 'PRIMARY', value, value * P.prefestShareNormal, o.opportunity_id);
        continue;
      }
      const received = p && p.receipt_date && ts(p.receipt_date) <= s.cut && ts(p.receipt_date) <= festCut ? p.received_inr : 0;
      const bankedAmt = p?.utr_recorded ? received : 0;
      if (bankedAmt) add('banked', 'Banked (UTR recorded)', '× 1.00', 'SYNTHETIC', bankedAmt, bankedAmt, o.opportunity_id);
      if (received && !p?.utr_recorded)
        add('unverified', 'Received, no UTR yet', `× ${pct(P.collectDueBeforeFest)} (verify UTR)`, 'ASSUMPTION', received, received * P.collectDueBeforeFest, o.opportunity_id);
      const invoiced = p && p.invoice_date && ts(p.invoice_date) <= s.cut ? p.invoiced_inr ?? 0 : 0;
      const outstanding = Math.max(0, invoiced - received);
      if (outstanding) {
        if (p?.due_date && ts(p.due_date) <= festCut)
          add('invoiced_due_prefest', 'Invoiced, due before fest', `× ${pct(P.collectDueBeforeFest)} on time`, 'ASSUMPTION', outstanding, outstanding * P.collectDueBeforeFest, o.opportunity_id);
        else add('invoiced_due_postfest', 'Invoiced, due after fest', '× 0 (lands post-fest)', 'DATA', outstanding, 0, o.opportunity_id);
      }
      const uninvoiced = Math.max(0, value - Math.max(invoiced, received));
      if (uninvoiced) {
        const sh = invoiced || received ? P.prefestShareNormal : adv ? share : blend(share);
        add(
          sh === P.prefestShareAdvance ? 'confirmed_advance' : 'confirmed_normal',
          sh === P.prefestShareAdvance ? 'Confirmed, not invoiced (50% advance accepted)' : 'Confirmed, not invoiced / balance',
          `× ${pct(sh)} pre-fest share`,
          sh === P.prefestShareNormal ? 'PRIMARY' : 'ASSUMPTION',
          uninvoiced,
          uninvoiced * sh,
          o.opportunity_id,
        );
      }
    } else if (o.open) {
      if (o.engine === 'E4') {
        add('open_slots', 'Open slot offers (E4, paid at booking)', `× ${pct(P.slotFill)} fill × 100%`, 'ASSUMPTION', o.proposed_value_inr, o.proposed_value_inr * P.slotFill, o.opportunity_id);
      } else if (o.engine === 'E3') {
        add('open_intent', 'Open pipeline, intent pilot (E3)', `× ${pct(P.winRateIntent)} win × ${pct(P.openRealisation)} pre-fest`, 'ASSUMPTION', o.proposed_value_inr, o.proposed_value_inr * P.winRateIntent * P.openRealisation, o.opportunity_id);
      } else {
        const win = o.warm ? P.winRateWarm : P.winRateCold;
        const sh = adv ? P.prefestShareAdvance : blend(ds.payments_recorded ? P.openRealisation : P.prefestShareNormal);
        add(
          o.warm ? 'open_warm' : 'open_cold',
          o.warm ? 'Open pipeline, warm origin' : 'Open pipeline, cold origin',
          `× ${pct(win)} win × ${pct(sh)} pre-fest`,
          'DATA',
          o.proposed_value_inr,
          o.proposed_value_inr * win * sh,
          o.opportunity_id,
        );
      }
    }
  }
  const order = ['banked', 'unverified', 'invoiced_due_prefest', 'invoiced_due_postfest', 'confirmed_advance', 'confirmed_normal', 'open_warm', 'open_slots', 'open_intent', 'open_cold'];
  const components = order.filter((k) => comps[k]).map((k) => ({ ...comps[k], expected_inr: Math.round(comps[k].expected_inr) }));
  const c = cashPosition(ds, asOf);
  return {
    as_of: asOf,
    fest_date: fest,
    payments_recorded: ds.payments_recorded,
    banked_to_date: c.banked,
    components,
    projected_prefest_banked: components.reduce((t, x) => t + x.expected_inr, 0),
    goal: bankedGoal(ds, asOf),
    note: ds.payments_recorded
      ? 'Banked counts only receipts with a UTR. Other rows are expectations, each weighted by the factor shown.'
      : 'Payments are not recorded in this dataset. The projection applies the PRIMARY 25% pre-fest share to confirmed cash; it is an estimate, not banked cash.',
  };
}

function pct(x: number): string {
  return `${Math.round(x * 1000) / 10}%`;
}
