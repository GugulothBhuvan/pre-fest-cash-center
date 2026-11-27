// Sponsor metrics engine: TypeScript port of engine/sponsor_engine.py.
// One source of truth for the dashboard, the alerts and every copilot tool.
//
// Rules (dataset read-me):
// - Drop exact duplicate rows (import retries); stable IDs must then be unique.
// - A selected date means the end of that day, Asia/Kolkata. Nothing after it is visible.
// - Histories are full-state versions: use the latest version <= cutoff per entity; never sum versions.
// - Brands, contacts, attempts and opportunities are different populations.
// - Confirmed value is not cash; in-kind is not cash; a positive reply is not qualification.
// - Banked = received with a bank reference (UTR). Only the 2026 synthetic plan records payments.

import {
  CLOSED,
  STAGE_ORDER,
  type CleanDataset,
  type DealEdit,
  type OppVersion,
  type Opportunity,
  type PaymentTerms,
  type RawDataset,
  type Stage,
  type TableAudit,
  type TableKey,
  type Tables,
  type Target,
} from './types';
import { STALL, WARM_CHANNELS } from '../config/thresholds';

export const ID_COLUMNS: Record<TableKey, string> = {
  targets: 'target_version',
  brands: 'brand_id',
  contacts: 'contact_id',
  campaigns: 'sponsor_campaign_id',
  interactions: 'interaction_id',
  qualification: 'history_id',
  opportunities: 'opportunity_id',
  opp_history: 'history_id',
  activations: 'activation_id',
};

const DAY = 86_400_000;

// ---------- time ----------
const tsCache = new Map<string, number>();
/** Parse an ISO timestamp (with +05:30) or a YYYY-MM-DD date (read as 12:00 IST) to epoch ms. */
export function ts(s: string | null | undefined): number {
  if (!s) return NaN;
  let v = tsCache.get(s);
  if (v === undefined) {
    v = s.length === 10 ? Date.parse(`${s}T12:00:00+05:30`) : Date.parse(s);
    tsCache.set(s, v);
  }
  return v;
}

/** End of the selected day in Asia/Kolkata. */
export function cutoff(asOf: string): number {
  return Date.parse(`${asOf.slice(0, 10)}T23:59:59.999+05:30`);
}

/** YYYY-MM-DD in IST for an epoch ms. */
export function istDate(ms: number): string {
  return new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return istDate(ts(date) + n * DAY);
}

export function daysBetween(fromMs: number, toMs: number): number {
  return Math.floor((toMs - fromMs) / DAY);
}

// ---------- cleaning ----------
export class DataIntegrityError extends Error {}

export function dedupe<T extends object>(rows: T[], idCol: string): { rows: T[]; audit: TableAudit } {
  const seen = new Set<string>();
  const out: T[] = [];
  const dupIds: string[] = [];
  for (const r of rows) {
    const key = JSON.stringify(Object.keys(r).sort().map((k) => [k, (r as Record<string, unknown>)[k]]));
    if (seen.has(key)) {
      dupIds.push(String((r as Record<string, unknown>)[idCol]));
      continue;
    }
    seen.add(key);
    out.push(r);
  }
  const ids = new Set<string>();
  const conflicts: string[] = [];
  for (const r of out) {
    const id = String((r as Record<string, unknown>)[idCol]);
    if (ids.has(id)) conflicts.push(id);
    ids.add(id);
  }
  if (conflicts.length)
    throw new DataIntegrityError(`${conflicts.length} ${idCol} values repeat with different payloads: ${conflicts.slice(0, 5).join(', ')}`);
  return {
    rows: out,
    audit: { raw_rows: rows.length, exact_duplicates_dropped: rows.length - out.length, rows: out.length, duplicate_ids: dupIds },
  };
}

export function clean(raw: RawDataset): CleanDataset {
  const tables = {} as Tables;
  const audit = {} as Record<TableKey, TableAudit>;
  for (const key of Object.keys(ID_COLUMNS) as TableKey[]) {
    const { rows, audit: a } = dedupe(raw.tables[key] as object[], ID_COLUMNS[key]);
    (tables as unknown as Record<string, object[]>)[key] = rows;
    audit[key] = a;
  }
  return { ...raw, tables, audit, payments: [...(raw.payments ?? [])], stall_reasons: { ...(raw.stall_reasons ?? {}) } };
}

export function totalDuplicatesDropped(ds: CleanDataset): number {
  return Object.values(ds.audit).reduce((s, a) => s + a.exact_duplicates_dropped, 0);
}

// ---------- edits overlay ----------
/** Apply user edits on top of a clean dataset. Stage/value/owner edits append a version at edit.at. */
export function applyEdits(ds: CleanDataset, edits: DealEdit[]): CleanDataset {
  if (!edits.length) return ds;
  const history = [...ds.tables.opp_history];
  const opportunities = ds.tables.opportunities.map((o) => ({ ...o }));
  const payments = new Map(ds.payments.map((p) => [p.opportunity_id, { ...p }]));
  const stall = { ...ds.stall_reasons };
  const sorted = [...edits].sort((a, b) => a.seq - b.seq);
  for (const e of sorted) {
    const opp = opportunities.find((o) => o.opportunity_id === e.opportunity_id);
    if (!opp) continue;
    const { support_type, ...vChanges } = e.changes ?? {};
    if (support_type) opp.support_type = support_type;
    if (Object.keys(vChanges).length) {
      const cut = ts(e.at);
      const prev = latestBy(history.filter((h) => h.opportunity_id === e.opportunity_id), (h) => h.effective_at, cut);
      const base: OppVersion =
        prev ??
        ({
          history_id: '',
          opportunity_id: opp.opportunity_id,
          opportunity_name: opp.opportunity_name,
          brand_id: opp.brand_id,
          brand_name: opp.brand_name,
          stage: 'prospecting',
          proposed_value_inr: 0,
          confirmed_value_inr: 0,
          owner_name: '',
          owner_id: '',
          effective_at: e.at,
        } as OppVersion);
      const next: OppVersion = { ...base, ...vChanges, history_id: `EDIT-${e.seq}`, effective_at: e.at };
      if (vChanges.stage && vChanges.stage !== 'partner_confirmed') next.confirmed_value_inr = 0;
      if (next.stage === 'partner_confirmed' && !next.confirmed_value_inr) next.confirmed_value_inr = next.proposed_value_inr;
      if (vChanges.confirmed_value_inr !== undefined && next.stage !== 'partner_confirmed') next.confirmed_value_inr = 0;
      if (vChanges.owner_name && vChanges.owner_name !== base.owner_name) next.owner_id = `edit:${vChanges.owner_name}`;
      history.push(next);
    }
    if (e.payment && ds.payments_recorded) {
      const cur =
        payments.get(e.opportunity_id) ??
        ({
          opportunity_id: e.opportunity_id,
          advance_pct: 0,
          invoice_date: null,
          invoiced_inr: null,
          due_date: null,
          received_inr: 0,
          receipt_date: null,
          utr_recorded: false,
        } as PaymentTerms);
      payments.set(e.opportunity_id, { ...cur, ...e.payment });
    }
    if (e.stall_reason !== undefined) {
      if (e.stall_reason === null) delete stall[e.opportunity_id];
      else stall[e.opportunity_id] = e.stall_reason;
    }
  }
  return {
    ...ds,
    tables: { ...ds.tables, opp_history: history, opportunities },
    payments: [...payments.values()],
    stall_reasons: stall,
  };
}

// ---------- snapshots ----------
/** Latest row with time <= cut. Ties: the later row in array order wins (edits are appended last). */
function latestBy<T>(rows: T[], time: (r: T) => string, cut: number): T | undefined {
  let best: T | undefined;
  let bestT = -Infinity;
  for (const r of rows) {
    const t = ts(time(r));
    if (t <= cut && t >= bestT) {
      best = r;
      bestT = t;
    }
  }
  return best;
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const arr = m.get(k);
    if (arr) arr.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export interface OppSnap extends Opportunity {
  history_id: string;
  stage: Stage;
  proposed_value_inr: number;
  confirmed_value_inr: number;
  owner_name: string;
  owner_id: string;
  effective_at: string;
  max_stage_rank: number;
  proposal_at: string | null; // first version at proposal_sent or later
  stage_since: string; // effective_at of the version that entered the current stage
  days_in_stage: number; // whole days from stage_since to the cutoff
  origin_channel: string;
  warm: boolean;
  open: boolean;
  versions: string[]; // history ids visible, oldest first
}

export interface Snapshot {
  asOf: string;
  cut: number;
  opps: OppSnap[];
  oppById: Map<string, OppSnap>;
  interactions: CleanDataset['tables']['interactions'];
  qual: Map<string, CleanDataset['tables']['qualification'][number]>;
  brands: CleanDataset['tables']['brands'];
  target: Target | undefined;
  payments: Map<string, PaymentTerms>;
}

const snapCache = new WeakMap<CleanDataset, Map<string, Snapshot>>();

export function snapshot(ds: CleanDataset, asOf: string): Snapshot {
  let perDs = snapCache.get(ds);
  if (!perDs) snapCache.set(ds, (perDs = new Map()));
  const hit = perDs.get(asOf);
  if (hit) return hit;

  const t = ds.tables;
  const cut = cutoff(asOf);
  const campaignChannel = new Map(t.campaigns.map((c) => [c.sponsor_campaign_id, c.channel]));
  const campaignByName = new Map(t.campaigns.map((c) => [c.campaign_name, c.channel]));
  const rank = new Map(STAGE_ORDER.map((s, i) => [s, i]));
  const histByOpp = groupBy(
    t.opp_history.filter((h) => ts(h.effective_at) <= cut),
    (h) => h.opportunity_id,
  );
  const opps: OppSnap[] = [];
  for (const o of t.opportunities) {
    const vis = histByOpp.get(o.opportunity_id);
    if (!vis?.length) continue;
    // stable sort by time; array order breaks ties (edits last)
    const ordered = vis.map((v, i) => ({ v, i })).sort((a, b) => ts(a.v.effective_at) - ts(b.v.effective_at) || a.i - b.i).map((x) => x.v);
    const last = ordered[ordered.length - 1];
    let maxRank = -1;
    for (const v of ordered) maxRank = Math.max(maxRank, rank.get(v.stage) ?? -1);
    const firstProp = ordered.find((v) => (rank.get(v.stage) ?? -1) >= 2);
    let since = last.effective_at;
    for (let i = ordered.length - 1; i >= 0 && ordered[i].stage === last.stage; i--) since = ordered[i].effective_at;
    const channel = campaignChannel.get(o.sponsor_campaign_id) ?? campaignByName.get(o.originating_campaign_name) ?? 'unknown';
    opps.push({
      ...o,
      history_id: last.history_id,
      stage: last.stage,
      proposed_value_inr: Number(last.proposed_value_inr) || 0,
      confirmed_value_inr: Number(last.confirmed_value_inr) || 0,
      owner_name: last.owner_name,
      owner_id: last.owner_id,
      effective_at: last.effective_at,
      max_stage_rank: maxRank,
      proposal_at: firstProp?.effective_at ?? null,
      stage_since: since,
      days_in_stage: daysBetween(ts(since), cut),
      origin_channel: channel,
      warm: WARM_CHANNELS.includes(channel),
      open: !CLOSED.has(last.stage),
      versions: ordered.map((v) => v.history_id),
    });
  }
  const qual = new Map<string, CleanDataset['tables']['qualification'][number]>();
  for (const [bid, rows] of groupBy(t.qualification, (q) => q.brand_id)) {
    const l = latestBy(rows, (q) => q.effective_at, cut);
    if (l) qual.set(bid, l);
  }
  const target = latestBy(t.targets, (x) => x.effective_at, cut);
  const payments = new Map<string, PaymentTerms>();
  if (ds.payments_recorded) for (const p of ds.payments) payments.set(p.opportunity_id, p);
  const snap: Snapshot = {
    asOf,
    cut,
    opps,
    oppById: new Map(opps.map((o) => [o.opportunity_id, o])),
    interactions: t.interactions.filter((i) => ts(i.occurred_at) <= cut),
    qual,
    brands: t.brands.filter((b) => ts(b.created_at) <= cut),
    target,
    payments,
  };
  perDs.set(asOf, snap);
  return snap;
}

// ---------- brand funnel ----------
export interface BrandRow {
  brand_id: string;
  brand_name: string;
  industry: string;
  owner_name: string;
  pool: string | null;
  engine: string | null;
  first_campaign: string | null;
  first_channel: string | null;
  first_touch_at: string | null;
  contacted: boolean;
  engaged: boolean;
  meeting_held: boolean;
  opted_out_contact: boolean;
  qualification: string;
  proposal_reached: boolean;
  confirmed: boolean;
  confirmed_value: number;
  confirmed_cash: number;
  open_pipeline: number;
}

export function brandFunnel(ds: CleanDataset, asOf: string): BrandRow[] {
  const s = snapshot(ds, asOf);
  const roots = s.interactions.filter((i) => !i.origin_interaction_id).sort((a, b) => ts(a.occurred_at) - ts(b.occurred_at));
  const first = new Map<string, (typeof roots)[number]>();
  for (const r of roots) if (!first.has(r.brand_id)) first.set(r.brand_id, r);
  const engaged = new Set<string>();
  const met = new Set<string>();
  const optout = new Set<string>();
  for (const i of s.interactions) {
    if (i.outcome === 'positive' || i.event_type === 'introduction_received' || i.event_type === 'web_inbound') engaged.add(i.brand_id);
    if (i.event_type === 'meeting_held') met.add(i.brand_id);
    if (i.event_type === 'opt_out') optout.add(i.brand_id);
  }
  const byBrand = groupBy(s.opps, (o) => o.brand_id);
  return s.brands.map((b) => {
    const os = byBrand.get(b.brand_id) ?? [];
    const conf = os.filter((o) => o.stage === 'partner_confirmed');
    const f = first.get(b.brand_id);
    return {
      brand_id: b.brand_id,
      brand_name: b.brand_name,
      industry: b.industry,
      owner_name: b.owner_name,
      pool: b.pool ?? null,
      engine: b.engine ?? null,
      first_campaign: f?.campaign_name ?? null,
      first_channel: f?.channel ?? null,
      first_touch_at: f?.occurred_at ?? null,
      contacted: first.has(b.brand_id),
      engaged: engaged.has(b.brand_id),
      meeting_held: met.has(b.brand_id),
      opted_out_contact: optout.has(b.brand_id),
      qualification: s.qual.get(b.brand_id)?.qualification_status ?? 'none',
      proposal_reached: os.some((o) => o.max_stage_rank >= 2),
      confirmed: conf.length > 0,
      confirmed_value: sum(conf.map((o) => o.confirmed_value_inr)),
      confirmed_cash: sum(conf.filter((o) => o.support_type === 'cash').map((o) => o.confirmed_value_inr)),
      open_pipeline: sum(os.filter((o) => o.open).map((o) => o.proposed_value_inr)),
    };
  });
}

export interface FunnelSummary {
  key: string;
  brands: number;
  contacted: number;
  engaged: number;
  meeting_held: number;
  qualified: number;
  proposal: number;
  confirmed: number;
  confirmed_value: number;
  confirmed_cash: number;
  open_pipeline: number;
  win_rate_of_meetings: number | null;
  brand_ids: Record<'contacted' | 'engaged' | 'meeting_held' | 'qualified' | 'proposal' | 'confirmed', string[]>;
}

export function funnelSummary(rows: BrandRow[], by?: (r: BrandRow) => string | null): FunnelSummary[] {
  const groups = by ? groupBy(rows, (r) => by(r) ?? '(none)') : new Map([['all', rows]]);
  return [...groups.entries()].map(([key, rs]) => {
    const ids = {
      contacted: rs.filter((r) => r.contacted).map((r) => r.brand_id),
      engaged: rs.filter((r) => r.engaged).map((r) => r.brand_id),
      meeting_held: rs.filter((r) => r.meeting_held).map((r) => r.brand_id),
      qualified: rs.filter((r) => r.qualification === 'qualified').map((r) => r.brand_id),
      proposal: rs.filter((r) => r.proposal_reached).map((r) => r.brand_id),
      confirmed: rs.filter((r) => r.confirmed).map((r) => r.brand_id),
    };
    const met = ids.meeting_held.length;
    return {
      key,
      brands: rs.length,
      contacted: ids.contacted.length,
      engaged: ids.engaged.length,
      meeting_held: met,
      qualified: ids.qualified.length,
      proposal: ids.proposal.length,
      confirmed: ids.confirmed.length,
      confirmed_value: sum(rs.map((r) => r.confirmed_value)),
      confirmed_cash: sum(rs.map((r) => r.confirmed_cash)),
      open_pipeline: sum(rs.map((r) => r.open_pipeline)),
      win_rate_of_meetings: met ? round(ids.confirmed.length / met, 3) : null,
      brand_ids: ids,
    };
  });
}

// ---------- headline & cash ----------
export interface CashPosition {
  payments_recorded: boolean;
  confirmed_value: number;
  confirmed_cash: number;
  in_kind: number;
  invoiced: number | null;
  banked: number | null; // received with UTR, receipt_date <= cutoff
  received_unverified: number | null; // received but no UTR → not counted
  ids: { confirmed: string[]; cash: string[]; in_kind: string[]; invoiced: string[]; banked: string[]; unverified: string[] };
}

export function cashPosition(ds: CleanDataset, asOf: string): CashPosition {
  const s = snapshot(ds, asOf);
  const conf = s.opps.filter((o) => o.stage === 'partner_confirmed');
  const cash = conf.filter((o) => o.support_type === 'cash');
  const kind = conf.filter((o) => o.support_type !== 'cash');
  const base = {
    payments_recorded: ds.payments_recorded,
    confirmed_value: sum(conf.map((o) => o.confirmed_value_inr)),
    confirmed_cash: sum(cash.map((o) => o.confirmed_value_inr)),
    in_kind: sum(kind.map((o) => o.confirmed_value_inr)),
  };
  const idsBase = { confirmed: conf.map((o) => o.opportunity_id), cash: cash.map((o) => o.opportunity_id), in_kind: kind.map((o) => o.opportunity_id) };
  if (!ds.payments_recorded)
    return { ...base, invoiced: null, banked: null, received_unverified: null, ids: { ...idsBase, invoiced: [], banked: [], unverified: [] } };
  let invoiced = 0,
    banked = 0,
    unverified = 0;
  const inv: string[] = [],
    bk: string[] = [],
    uv: string[] = [];
  for (const o of s.opps) {
    const p = s.payments.get(o.opportunity_id);
    if (!p) continue;
    if (p.invoice_date && ts(p.invoice_date) <= s.cut && p.invoiced_inr) {
      invoiced += p.invoiced_inr;
      inv.push(o.opportunity_id);
    }
    if (p.receipt_date && ts(p.receipt_date) <= s.cut && p.received_inr) {
      if (p.utr_recorded) {
        banked += p.received_inr;
        bk.push(o.opportunity_id);
      } else {
        unverified += p.received_inr;
        uv.push(o.opportunity_id);
      }
    }
  }
  return { ...base, invoiced, banked, received_unverified: unverified, ids: { ...idsBase, invoiced: inv, banked: bk, unverified: uv } };
}

export interface Headline {
  as_of: string;
  target_version: string | null;
  confirmed_goal: number | null;
  qualified_goal: number | null;
  banked_goal: number | null;
  confirmed_opps: number;
  qualified_brands: number;
  confirmed_value: number;
  confirmed_cash: number;
  in_kind: number;
  open_pipeline_value: number;
  open_opps: number;
  brands_contacted: number;
  brands_engaged: number;
  brands_meeting_held: number;
}

export function headline(ds: CleanDataset, asOf: string): Headline {
  const s = snapshot(ds, asOf);
  const f = funnelSummary(brandFunnel(ds, asOf))[0];
  const c = cashPosition(ds, asOf);
  const open = s.opps.filter((o) => o.open);
  return {
    as_of: asOf,
    target_version: s.target?.target_version ?? null,
    confirmed_goal: s.target ? Number(s.target.confirmed_partnerships_goal) : null,
    qualified_goal: s.target ? Number(s.target.qualified_brands_goal) : null,
    banked_goal: s.target?.banked_cash_goal_inr ?? null,
    confirmed_opps: c.ids.confirmed.length,
    qualified_brands: f.qualified,
    confirmed_value: c.confirmed_value,
    confirmed_cash: c.confirmed_cash,
    in_kind: c.in_kind,
    open_pipeline_value: sum(open.map((o) => o.proposed_value_inr)),
    open_opps: open.length,
    brands_contacted: f.contacted,
    brands_engaged: f.engaged,
    brands_meeting_held: f.meeting_held,
  };
}

// ---------- channels ----------
export interface ChannelRow {
  sponsor_campaign_id: string;
  campaign_name: string;
  channel: string;
  owner_name: string;
  warm: boolean;
  brands_first_touch: number;
  engaged: number;
  meetings: number;
  events: number;
  attempts: number;
  opps: number;
  confirmed: number;
  lost: number;
  open: number;
  resolved: number;
  win_rate: number | null;
  confirmed_value: number;
  confirmed_cash: number;
  confirmed_inkind: number;
  open_value: number;
  opp_ids: string[];
}

export function channelTable(ds: CleanDataset, asOf: string): ChannelRow[] {
  const s = snapshot(ds, asOf);
  const bf = brandFunnel(ds, asOf);
  return ds.tables.campaigns.map((c) => {
    const touch = bf.filter((b) => b.first_campaign === c.campaign_name);
    const ev = s.interactions.filter((i) => i.sponsor_campaign_id === c.sponsor_campaign_id);
    const os = s.opps.filter((o) => o.sponsor_campaign_id === c.sponsor_campaign_id);
    const conf = os.filter((o) => o.stage === 'partner_confirmed');
    const lost = os.filter((o) => o.stage === 'lost' || o.stage === 'withdrawn');
    const resolved = conf.length + lost.length;
    return {
      sponsor_campaign_id: c.sponsor_campaign_id,
      campaign_name: c.campaign_name,
      channel: c.channel,
      owner_name: c.owner_name,
      warm: WARM_CHANNELS.includes(c.channel),
      brands_first_touch: touch.length,
      engaged: touch.filter((b) => b.engaged).length,
      meetings: touch.filter((b) => b.meeting_held).length,
      events: ev.length,
      attempts: new Set(ev.map((i) => i.attempt_id)).size,
      opps: os.length,
      confirmed: conf.length,
      lost: lost.length,
      open: os.filter((o) => o.open).length,
      resolved,
      win_rate: resolved ? round(conf.length / resolved, 3) : null,
      confirmed_value: sum(conf.map((o) => o.confirmed_value_inr)),
      confirmed_cash: sum(conf.filter((o) => o.support_type === 'cash').map((o) => o.confirmed_value_inr)),
      confirmed_inkind: sum(conf.filter((o) => o.support_type !== 'cash').map((o) => o.confirmed_value_inr)),
      open_value: sum(os.filter((o) => o.open).map((o) => o.proposed_value_inr)),
      opp_ids: os.map((o) => o.opportunity_id),
    };
  });
}

export interface WarmCold {
  warm: { opps: number; confirmed: number; lost: number; open: number; confirmed_cash: number; open_value: number; ids: string[] };
  cold: { opps: number; confirmed: number; lost: number; open: number; confirmed_cash: number; open_value: number; ids: string[] };
}

export function warmCold(ds: CleanDataset, asOf: string): WarmCold {
  const s = snapshot(ds, asOf);
  const agg = (os: OppSnap[]) => ({
    opps: os.length,
    confirmed: os.filter((o) => o.stage === 'partner_confirmed').length,
    lost: os.filter((o) => o.stage === 'lost' || o.stage === 'withdrawn').length,
    open: os.filter((o) => o.open).length,
    confirmed_cash: sum(os.filter((o) => o.stage === 'partner_confirmed' && o.support_type === 'cash').map((o) => o.confirmed_value_inr)),
    open_value: sum(os.filter((o) => o.open).map((o) => o.proposed_value_inr)),
    ids: os.map((o) => o.opportunity_id),
  });
  return { warm: agg(s.opps.filter((o) => o.warm)), cold: agg(s.opps.filter((o) => !o.warm)) };
}

// ---------- pipeline & stale ----------
export interface PipelineFilter {
  stage?: Stage | 'open' | 'all';
  owner?: string;
  origin?: 'warm' | 'cold';
  campaign?: string;
  min_value?: number;
  stale_only?: boolean;
  window?: string;
}

export function pipeline(ds: CleanDataset, asOf: string, f: PipelineFilter = {}): OppSnap[] {
  const s = snapshot(ds, asOf);
  return s.opps
    .filter((o) => {
      const st = f.stage ?? 'open';
      if (st === 'open' && !o.open) return false;
      if (st !== 'open' && st !== 'all' && o.stage !== st) return false;
      if (f.owner && !o.owner_name.toLowerCase().includes(f.owner.toLowerCase())) return false;
      if (f.origin === 'warm' && !o.warm) return false;
      if (f.origin === 'cold' && o.warm) return false;
      if (f.campaign && !o.originating_campaign_name.toLowerCase().includes(f.campaign.toLowerCase())) return false;
      if (f.min_value && o.proposed_value_inr < f.min_value) return false;
      if (f.window && o.window !== f.window) return false;
      if (f.stale_only && !isStalled(o)) return false;
      return true;
    })
    .sort((a, b) => b.proposed_value_inr - a.proposed_value_inr || a.opportunity_id.localeCompare(b.opportunity_id));
}

export function isStalled(o: OppSnap): boolean {
  if (!o.open) return false;
  return (o.stage === 'negotiating' && o.days_in_stage > STALL.negotiatingDays) || o.days_in_stage > STALL.noMoveDays;
}

export function staleDeals(ds: CleanDataset, asOf: string): OppSnap[] {
  return snapshot(ds, asOf)
    .opps.filter(isStalled)
    .sort((a, b) => b.days_in_stage - a.days_in_stage || b.proposed_value_inr - a.proposed_value_inr);
}

// ---------- helpers ----------
export function sum(xs: number[]): number {
  let t = 0;
  for (const x of xs) t += Number(x) || 0;
  return t;
}
export function round(x: number, d = 0): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Default as-of for a dataset: the last date that carries data. */
export function defaultAsOf(ds: RawDataset): string {
  return ds.event.history_end;
}

export function festDate(ds: RawDataset): string {
  return ds.event.event_starts_at.slice(0, 10);
}
