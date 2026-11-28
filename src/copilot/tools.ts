// Deterministic copilot tools over the LIVE (edited) state. The LLM never computes numbers itself:
// it calls these, and every numeric result carries the row ids it was computed from.
import { projection, cashCurve, planShare, weeksToT, bankedGoal, type ProjectionAssumptions } from '../engine/cash';
import { bandFor, PROJECTION } from '../config/thresholds';
import raw2025 from '../data/campusfest2025.json';
import { DELIVERABLES, PLAYBOOK_TOPICS, PLAYS, SOURCE as PLAYBOOK_SOURCE, playbook, seasonPhase, type PersonaKey, type PlaybookTopic } from './playbook';
import {
  applyEdits,
  brandFunnel,
  clean,
  addDays,
  cashPosition,
  channelTable,
  festDate,
  funnelSummary,
  headline,
  pipeline,
  snapshot,
  staleDeals,
  warmCold,
  type PipelineFilter,
} from '../engine/engine';
import { diagnose, stallRule } from '../engine/stall';
import { fmtSignal, signalReadings } from '../engine/alerts';
import { ALL_STAGES, type CleanDataset, type DealEdit, type RawDataset, type Stage, type Task } from '../engine/types';

export interface ToolContext {
  ds: CleanDataset;
  asOf: string;
  tasks: Task[];
  /** Who is asking (from the "I am" picker); "" or "Sponsorship lead" means the whole team. */
  me?: string;
}

export interface TaskProposal {
  title: string;
  owner: string;
  deadline: string;
  deal_id: string | null;
}

export interface ToolResult {
  ok: boolean;
  data: unknown;
  cite: string[];
  not_in_data?: boolean;
  not_found?: boolean;
  proposal?: TaskProposal;
  error?: string;
}

export type ToolName =
  | 'get_funnel'
  | 'get_channel_performance'
  | 'get_pipeline'
  | 'list_stalled_deals'
  | 'diagnose_stall_and_prescribe_pivot'
  | 'get_cash_projection'
  | 'get_signals'
  | 'what_if'
  | 'create_task'
  | 'lookup_brand'
  | 'get_timeline'
  | 'get_playbook'
  | 'get_payments'
  | 'get_no_reply'
  | 'get_my_day'
  | 'get_deliverables'
  | 'get_last_season'
  | 'plan_targets'
  | 'team_workload'
  | 'not_in_data';

/** What each known season's dataset records, so a question about another year is answered honestly. */
export const SEASONS: Record<string, { label: string; payments_recorded: boolean }> = {
  '2025': { label: 'CampusFest 2025 (source data)', payments_recorded: false },
  '2026': { label: 'Bengaluru Fest 2026 (synthetic plan data)', payments_recorded: true },
};

/** Resolve "T−4" / "T-4" (weeks before the fest) or a YYYY-MM-DD date. */
export function resolveDate(v: unknown, ds: CleanDataset): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.match(/^\s*T\s*[−–-]\s*(\d+(?:\.\d+)?)\s*(w|wk|weeks?)?\s*$/i);
  if (t) return addDays(festDate(ds), -Math.round(Number(t[1]) * 7));
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return undefined;
}

function norm(x: string) {
  return x
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(pvt|ltd|limited|inc|corp|corporation|co|company|the|india|private)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Brands whose name matches the query (exact or contained); also near matches for "did you mean". */
export function matchBrands(ds: CleanDataset, query: string) {
  const q = norm(query);
  const words = q.split(' ').filter((w) => w.length > 2);
  const brands = ds.tables.brands;
  const exact = q ? brands.filter((b) => norm(b.brand_name) === q || (q.length > 3 && norm(b.brand_name).includes(q))) : [];
  const near = brands.filter((b) => !exact.includes(b) && words.some((w) => norm(b.brand_name).split(' ').some((bw) => bw === w || (w.length > 4 && bw.startsWith(w.slice(0, 4))))));
  return { exact, near };
}

type Args = Record<string, unknown>;

function asOfArg(a: Args, ctx: ToolContext): string {
  const v = typeof a.as_of === 'string' && /^\d{4}-\d{2}-\d{2}/.test(a.as_of) ? a.as_of.slice(0, 10) : ctx.asOf;
  return v;
}

/** Fields that exist (or not) per dataset. Used by not_in_data and by the offline router. */
export function fieldAvailability(ds: CleanDataset) {
  const always = [
    'brands (industry, owner, created_at)',
    'contacts (job_title)',
    'campaigns (channel, owner)',
    'interactions (event_type, outcome, occurred_at)',
    'qualification history',
    'opportunity stage history (proposed/confirmed value, owner)',
    'support_type (cash vs in_kind)',
    'targets (versioned goals)',
  ];
  const payments = ['payment terms (advance %, invoice, due date)', 'receipts (received ₹, receipt date, UTR flag)'];
  return {
    available: ds.payments_recorded ? [...always, ...payments, 'plan window W1/W2/W3', 'engine / pool'] : always,
    not_recorded: [
      ...(ds.payments_recorded ? [] : ['payments, invoices, receipts, banked cash, advance %, UTR']),
      'city / location of brands',
      'CAC, marketing spend, cost per lead',
      'brand revenue, company size, employee count',
      'sponsor tier',
      'NPS / sponsor satisfaction',
      'deliverable fulfilment',
      'activation visitor uplift (footfall at sponsor stalls)',
      'competitor fests and who sponsors them',
      'student demographics (year, branch, hometown)',
      'weather or event-day attendance',
    ],
  };
}

const NOT_IN_DATA_HINTS: Record<string, string> = {
  payments: 'Use confirmed cash (support_type = cash at partner_confirmed) as the closest recorded figure; it is a commitment, not money received.',
  city: 'Brands carry only a broad industry; there is no geography field.',
  cac: 'There is no spend or cost table, so CAC and cost per lead cannot be computed. Attempts per channel are available as an effort proxy.',
  revenue: 'No firmographics are recorded beyond industry.',
  tier: 'All opportunities are festival partnerships; no tier field exists.',
  footfall: 'Activations link a brand to an attendee campaign, but visitor counts at stalls are not recorded. Treat any uplift number as an ASSUMPTION.',
  competitor: 'No data on other fests. Last season (2025) is the only benchmark in the app.',
  demographic: 'No student profile data. Audience is described only at campaign level.',
  weather: 'No event-day or weather data is recorded.',
};

let prevSeason: CleanDataset | null = null;
/** Last season (2025 source records), so planning questions can use real history from the 2026 view. */
export function lastSeason(): CleanDataset {
  return (prevSeason ??= clean(raw2025 as unknown as RawDataset));
}

/** First-name or full-name match; an empty or team-wide filter matches everyone. */
export function ownerMatch(owner: string | null | undefined, filter: unknown): boolean {
  if (typeof filter !== 'string' || !filter.trim() || /^(team|all|everyone|sponsorship lead)$/i.test(filter.trim())) return true;
  const f = filter.trim().toLowerCase();
  const o = (owner ?? '').toLowerCase();
  return o === f || o.startsWith(f) || o.split(' ')[0] === f.split(' ')[0];
}

export interface PayRow {
  id: string;
  brand: string;
  owner: string;
  contact: string;
  confirmed_value_inr: number;
  advance_pct: number;
  invoiced: boolean;
  invoiced_inr: number;
  invoice_date: string | null;
  due_date: string | null;
  days_overdue: number;
  received_inr: number;
  receipt_date: string | null;
  utr_recorded: boolean;
  balance_inr: number;
  window: string | null;
}

function daysFrom(a: string, b: string): number {
  return Math.round((Date.parse(`${b.slice(0, 10)}T12:00:00Z`) - Date.parse(`${a.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
}

/** One row per confirmed CASH deal: what is invoiced, received and still owed as of the date. */
export function paymentRows(ctx: ToolContext, asOf: string): PayRow[] {
  const s = snapshot(ctx.ds, asOf);
  return s.opps
    .filter((o) => o.stage === 'partner_confirmed' && o.support_type === 'cash')
    .map((o) => {
      const p = s.payments.get(o.opportunity_id);
      const invoiced = !!(p && p.invoice_date && p.invoice_date.slice(0, 10) <= asOf && p.invoiced_inr);
      const received = p && p.receipt_date && p.receipt_date.slice(0, 10) <= asOf ? p.received_inr || 0 : 0;
      const invoicedInr = invoiced && p ? p.invoiced_inr ?? 0 : 0;
      const due = invoiced && p ? p.due_date : null;
      return {
        id: o.opportunity_id,
        brand: o.brand_name,
        owner: o.owner_name,
        contact: o.primary_contact_name,
        confirmed_value_inr: o.confirmed_value_inr,
        advance_pct: p?.advance_pct ?? 0,
        invoiced,
        invoiced_inr: invoicedInr,
        invoice_date: invoiced && p ? p.invoice_date : null,
        due_date: due,
        days_overdue: due && due < asOf ? daysFrom(due, asOf) : 0,
        received_inr: received,
        receipt_date: received && p ? p.receipt_date : null,
        utr_recorded: received > 0 && !!p?.utr_recorded,
        balance_inr: Math.max(0, (invoiced ? invoicedInr : o.confirmed_value_inr) - received),
        window: o.window ?? null,
      };
    });
}

const BRAND_SIDE = new Set(['replied', 'meeting_held', 'introduction_received', 'web_inbound']);

/** Open deals whose brand has not replied, met, introduced or come inbound in the last `days` days. */
export function noReplyRows(ctx: ToolContext, asOf: string, days: number) {
  const s = snapshot(ctx.ds, asOf);
  const lastIn = new Map<string, string>();
  const lastOut = new Map<string, string>();
  for (const i of s.interactions) {
    const m = BRAND_SIDE.has(i.event_type) ? lastIn : lastOut;
    if ((m.get(i.brand_id) ?? '') < i.occurred_at) m.set(i.brand_id, i.occurred_at);
  }
  const limit = addDays(asOf, -days);
  return s.opps
    .filter((o) => o.open && o.stage !== 'prospecting')
    .filter((o) => (lastIn.get(o.brand_id)?.slice(0, 10) ?? '0000') < limit)
    .map((o) => {
      const inAt = lastIn.get(o.brand_id);
      return {
        id: o.opportunity_id,
        brand: o.brand_name,
        owner: o.owner_name,
        contact: o.primary_contact_name,
        stage: o.stage,
        proposed_value_inr: o.proposed_value_inr,
        last_brand_reply: inAt?.slice(0, 10) ?? null,
        days_since_reply: inAt ? daysFrom(inAt, asOf) : null,
        last_outreach: lastOut.get(o.brand_id)?.slice(0, 10) ?? null,
        recorded_stall_reason: ctx.ds.stall_reasons[o.opportunity_id] ?? null,
      };
    })
    .sort((a, b) => b.proposed_value_inr - a.proposed_value_inr);
}

export function compactOpp(o: ReturnType<typeof pipeline>[number]) {
  return {
    id: o.opportunity_id,
    brand: o.brand_name,
    brand_id: o.brand_id,
    stage: o.stage,
    proposed_value_inr: o.proposed_value_inr,
    confirmed_value_inr: o.confirmed_value_inr,
    support_type: o.support_type,
    owner: o.owner_name,
    origin: o.originating_campaign_name,
    warm: o.warm,
    days_in_stage: o.days_in_stage,
    window: o.window ?? null,
  };
}

export const TOOLS: Record<ToolName, (args: Args, ctx: ToolContext) => ToolResult> = {
  get_funnel(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const rows = brandFunnel(ctx.ds, asOf);
    const by = args.by as string | undefined;
    const keyFn = by === 'industry' ? (r: (typeof rows)[number]) => r.industry : by === 'owner' ? (r: (typeof rows)[number]) => r.owner_name : by === 'first_campaign' ? (r: (typeof rows)[number]) => r.first_campaign : undefined;
    const total = funnelSummary(rows)[0];
    const groups = keyFn ? funnelSummary(rows, keyFn) : [];
    const h = headline(ctx.ds, asOf);
    const s = snapshot(ctx.ds, asOf);
    const conf = s.opps.filter((o) => o.stage === 'partner_confirmed').map((o) => o.opportunity_id);
    const strip = ({ brand_ids: _b, ...rest }: typeof total) => rest;
    return {
      ok: true,
      data: {
        as_of: asOf,
        population: 'brands (one row per brand; repeated outreach is not a new brand)',
        funnel: { contacted: total.contacted, engaged: total.engaged, met: total.meeting_held, qualified: total.qualified, proposal: total.proposal, confirmed_brands: total.confirmed },
        brands_total: total.brands,
        confirmed_opportunities: h.confirmed_opps,
        target_in_force: h.target_version ? { version: h.target_version, confirmed_partnerships_goal: h.confirmed_goal, qualified_brands_goal: h.qualified_goal, banked_cash_goal_inr: h.banked_goal } : null,
        confirmed_value_inr: h.confirmed_value,
        confirmed_cash_inr: h.confirmed_cash,
        in_kind_inr: h.in_kind,
        groups: groups.map(strip),
        confirmed_brand_ids: total.brand_ids.confirmed,
      },
      cite: [...conf, ...(h.target_version ? [`target:${h.target_version}`] : [])],
    };
  },

  get_channel_performance(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const rows = channelTable(ctx.ds, asOf);
    const wc = warmCold(ctx.ds, asOf);
    const origin = args.origin as string | undefined;
    const filtered = origin === 'warm' ? rows.filter((r) => r.warm) : origin === 'cold' ? rows.filter((r) => !r.warm) : rows;
    return {
      ok: true,
      data: {
        as_of: asOf,
        attribution: 'originating_campaign_name on the opportunity (observational, not causal)',
        campaigns: filtered.map(({ opp_ids: _i, ...r }) => r),
        warm_vs_cold: {
          warm: { opps: wc.warm.opps, confirmed: wc.warm.confirmed, lost: wc.warm.lost, open: wc.warm.open, confirmed_cash_inr: wc.warm.confirmed_cash, open_value_inr: wc.warm.open_value },
          cold: { opps: wc.cold.opps, confirmed: wc.cold.confirmed, lost: wc.cold.lost, open: wc.cold.open, confirmed_cash_inr: wc.cold.confirmed_cash, open_value_inr: wc.cold.open_value },
        },
      },
      cite: filtered.flatMap((r) => [r.sponsor_campaign_id, ...r.opp_ids]),
    };
  },

  get_pipeline(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const f: PipelineFilter = {};
    if (typeof args.stage === 'string') {
      const st = args.stage === 'confirmed' ? 'partner_confirmed' : args.stage;
      if (st === 'open' || st === 'all' || ALL_STAGES.includes(st as Stage)) f.stage = st as PipelineFilter['stage'];
    }
    if (typeof args.owner === 'string' && args.owner) f.owner = args.owner;
    if (args.origin === 'warm' || args.origin === 'cold') f.origin = args.origin;
    if (typeof args.campaign === 'string' && args.campaign) f.campaign = args.campaign;
    if (typeof args.min_value === 'number') f.min_value = args.min_value;
    if (args.stale_only === true) f.stale_only = true;
    if (typeof args.window === 'string' && args.window) f.window = args.window;
    const deals = pipeline(ctx.ds, asOf, f);
    const total = deals.reduce((t, o) => t + o.proposed_value_inr, 0);
    return {
      ok: true,
      data: { as_of: asOf, filter: { stage: 'open', ...f }, count: deals.length, total_proposed_value_inr: total, deals: deals.map(compactOpp) },
      cite: deals.map((o) => o.opportunity_id),
    };
  },

  list_stalled_deals(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const st = staleDeals(ctx.ds, asOf);
    return {
      ok: true,
      data: {
        as_of: asOf,
        rule: 'open AND (negotiating > 10 days OR no stage move > 14 days)',
        count: st.length,
        total_proposed_value_inr: st.reduce((t, o) => t + o.proposed_value_inr, 0),
        deals: st.map((o) => ({ ...compactOpp(o), rule_hit: stallRule(o), recorded_stall_reason: ctx.ds.stall_reasons[o.opportunity_id] ?? null })),
      },
      cite: st.map((o) => o.opportunity_id),
    };
  },

  diagnose_stall_and_prescribe_pivot(args, ctx) {
    const id = String(args.deal_id ?? '').toUpperCase();
    const d = diagnose(ctx.ds, asOfArg(args, ctx), id);
    if (!d) return { ok: false, data: { error: `No opportunity ${id} visible as of ${asOfArg(args, ctx)}` }, cite: [], error: 'not_found' };
    return { ok: true, data: d, cite: d.cite };
  },

  get_cash_projection(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const c = cashPosition(ctx.ds, asOf);
    const p = projection(ctx.ds, asOf);
    const cc = cashCurve(ctx.ds, asOf);
    return {
      ok: true,
      data: {
        as_of: asOf,
        payments_recorded: c.payments_recorded,
        confirmed_value_inr: c.confirmed_value,
        confirmed_cash_inr: c.confirmed_cash,
        confirmed_cash_deals: c.ids.cash.length,
        in_kind_inr: c.in_kind,
        invoiced_inr: c.invoiced ?? 'not recorded',
        banked_inr: c.banked ?? 'not recorded',
        received_without_utr_inr: c.received_unverified ?? 'not recorded',
        projected_prefest_banked_inr: p.projected_prefest_banked,
        banked_goal_inr: c.payments_recorded ? p.goal : null,
        band_vs_master_line: cc.band ? { band: cc.band, ratio: Math.round((cc.ratio ?? 0) * 1000) / 1000, plan_inr: cc.asOfPoint.plan } : 'not evaluable (no receipts recorded)',
        components: p.components.map(({ ids: _i, ...x }) => x),
        note: p.note,
      },
      cite: [...new Set([...c.ids.banked, ...c.ids.invoiced, ...p.components.flatMap((x) => x.ids)])],
    };
  },

  get_signals(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const rs = signalReadings(ctx.ds, asOf);
    if (!rs.length)
      return { ok: true, not_in_data: true, data: { as_of: asOf, answer: 'The six v6 leading signals need the 2026 plan fields (engines E1–E5, windows, payments). They are not in this dataset.' }, cite: [] };
    return {
      ok: true,
      data: {
        as_of: asOf,
        source: 'strategy v6, Slide 3 thresholds (centred on Plan)',
        signals: rs.map((r) => ({
          idea: r.rule.idea,
          signal: r.rule.signal,
          decision_week: r.rule.decisionWeek,
          reading: r.display,
          value: r.value,
          band: r.band,
          status: r.early ? `Pending (early read ${r.band})` : r.band,
          plan: fmtSignal(r.rule, r.rule.plan),
          bands: { scale_above: fmtSignal(r.rule, r.rule.scaleAbove), hold_from: fmtSignal(r.rule, r.rule.holdFrom), stop_at_or_below: fmtSignal(r.rule, r.rule.stopAtOrBelow) },
          action: r.rule.actions[r.band],
          owner: r.rule.owner,
        })),
      },
      cite: [...new Set(rs.flatMap((r) => r.cite))],
    };
  },

  what_if(args, ctx) {
    const changes = Array.isArray(args.changes) ? (args.changes as Args[]) : [];
    const asOf = asOfArg(args, ctx);
    const edits: DealEdit[] = [];
    const errs: string[] = [];
    changes.forEach((c, i) => {
      const id = String(c.deal_id ?? '').toUpperCase();
      if (!snapshot(ctx.ds, asOf).oppById.has(id)) {
        errs.push(`unknown deal ${id}`);
        return;
      }
      const e: DealEdit = { seq: 10_000 + i, opportunity_id: id, at: `${asOf}T23:59:30+05:30`, changes: {} };
      if (typeof c.stage === 'string') {
        const st = c.stage === 'confirmed' ? 'partner_confirmed' : c.stage;
        if (ALL_STAGES.includes(st as Stage)) e.changes.stage = st as Stage;
        else errs.push(`bad stage ${c.stage}`);
      }
      if (typeof c.value_inr === 'number') e.changes.proposed_value_inr = c.value_inr;
      if (ctx.ds.payments_recorded && (typeof c.received_inr === 'number' || c.utr_recorded !== undefined)) {
        e.payment = {};
        if (typeof c.received_inr === 'number') {
          e.payment.received_inr = c.received_inr;
          e.payment.receipt_date = asOf;
        }
        if (typeof c.utr_recorded === 'boolean') e.payment.utr_recorded = c.utr_recorded;
      } else if (c.received_inr !== undefined) errs.push('payments are not recorded in this dataset; received_inr ignored');
      edits.push(e);
    });
    const assumptions: ProjectionAssumptions = {};
    const a = (args.assumptions ?? {}) as Args;
    if (typeof a.prefest_share_normal === 'number') assumptions.prefestShareNormal = a.prefest_share_normal;
    if (typeof a.win_rate_warm === 'number') assumptions.winRateWarm = a.win_rate_warm;
    if (typeof a.win_rate_cold === 'number') assumptions.winRateCold = a.win_rate_cold;
    if (typeof a.collect_due_before_fest === 'number') assumptions.collectDueBeforeFest = a.collect_due_before_fest;
    if (typeof a.slot_fill === 'number') assumptions.slotFill = a.slot_fill;
    if (typeof a.advance_accept_rate === 'number') assumptions.advanceAcceptRate = a.advance_accept_rate;
    const after = applyEdits(ctx.ds, edits);
    const hb = headline(ctx.ds, asOf),
      ha = headline(after, asOf);
    const pb = projection(ctx.ds, asOf),
      pa = projection(after, asOf, assumptions);
    const pick = (h: typeof hb, p: typeof pb) => ({
      confirmed_opps: h.confirmed_opps,
      confirmed_value_inr: h.confirmed_value,
      confirmed_cash_inr: h.confirmed_cash,
      open_opps: h.open_opps,
      open_pipeline_inr: h.open_pipeline_value,
      projected_prefest_banked_inr: p.projected_prefest_banked,
      banked_inr: p.banked_to_date ?? 'not recorded',
    });
    const before = pick(hb, pb),
      aft = pick(ha, pa);
    // "Collect ₹X by <date>": extra banked cash from money already owed, read against the plan line at that date.
    let collection: Record<string, unknown> | null = null;
    const collectInr = typeof args.collect_inr === 'number' && args.collect_inr > 0 ? args.collect_inr : null;
    if (collectInr) {
      if (!ctx.ds.payments_recorded) errs.push('payments are not recorded in this dataset; collect_inr ignored');
      else {
        const by = resolveDate(args.by_date, ctx.ds) ?? asOf;
        const goal = bankedGoal(after, asOf);
        const w = Math.max(0, weeksToT(after, by));
        const planAtBy = Math.round(goal * planShare(w));
        const bankedNow = typeof pa.banked_to_date === 'number' ? pa.banked_to_date : 0;
        const bankedAtBy = bankedNow + collectInr;
        const ratioBy = planAtBy ? bankedAtBy / planAtBy : null;
        const cc = cashCurve(after, asOf);
        // Where the money comes from: received-without-UTR first, then invoices due pre-fest (each already
        // expected at collectDueBeforeFest), then confirmed-not-invoiced (pre-fest share), then new money.
        const factor = assumptions.collectDueBeforeFest ?? PROJECTION.collectDueBeforeFest;
        const bucket = (k: string) => pa.components.find((c) => c.key === k)?.basis_inr ?? 0;
        let left = collectInr,
          uplift = 0;
        const fromParts: Array<{ from: string; inr: number; already_expected: string }> = [];
        const order: Array<[string, string, number]> = [
          ['unverified', 'received, UTR pending', factor],
          ['invoiced_due_prefest', 'invoiced, due before fest', factor],
          ['confirmed_normal', 'confirmed, not yet invoiced', assumptions.prefestShareNormal ?? PROJECTION.prefestShareNormal],
        ];
        for (const [k, label, f] of order) {
          const take = Math.min(left, bucket(k));
          if (take > 0) {
            fromParts.push({ from: label, inr: take, already_expected: `${Math.round(f * 100)}%` });
            uplift += take * (1 - f);
            left -= take;
          }
        }
        if (left > 0) {
          fromParts.push({ from: 'new money beyond current commitments', inr: left, already_expected: '0%' });
          uplift += left;
        }
        aft.projected_prefest_banked_inr = Math.round(aft.projected_prefest_banked_inr + uplift);
        aft.banked_inr = bankedAtBy;
        collection = {
          collect_inr: collectInr,
          by_date: by,
          weeks_to_fest_at_by: Math.round(w * 10) / 10,
          plan_line_now_inr: cc.asOfPoint.plan,
          band_now: cc.band,
          plan_line_at_by_inr: planAtBy,
          banked_now_inr: bankedNow,
          banked_at_by_inr: bankedAtBy,
          ratio_at_by: ratioBy === null ? null : Math.round(ratioBy * 1000) / 1000,
          band_at_by: ratioBy === null ? null : bandFor(ratioBy),
          sourced_from: fromParts,
          assumption: 'ASSUMPTION: no other receipts land between the as-of date and by_date, and the money collected comes from amounts already owed in the order shown.',
        };
      }
    }
    return {
      ok: errs.length === 0 || edits.length > 0 || collection !== null,
      data: {
        as_of: asOf,
        persisted: false,
        applied: edits.map((e) => ({ deal_id: e.opportunity_id, ...e.changes, ...(e.payment ?? {}) })),
        assumptions,
        before,
        after: aft,
        delta: {
          confirmed_value_inr: ha.confirmed_value - hb.confirmed_value,
          confirmed_cash_inr: ha.confirmed_cash - hb.confirmed_cash,
          projected_prefest_banked_inr: aft.projected_prefest_banked_inr - pb.projected_prefest_banked,
        },
        collection,
        warnings: errs,
      },
      cite: edits.map((e) => e.opportunity_id),
    };
  },

  create_task(args, ctx) {
    const deal = args.deal_id ? String(args.deal_id).toUpperCase() : null;
    const opp = deal ? snapshot(ctx.ds, ctx.asOf).oppById.get(deal) : undefined;
    const d = new Date(`${ctx.asOf}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 3);
    const deadline = typeof args.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.deadline) ? args.deadline : d.toISOString().slice(0, 10);
    const proposal: TaskProposal = {
      title: String(args.title ?? (opp ? `Follow up ${opp.brand_name}` : 'New task')).slice(0, 160),
      owner: String(args.owner ?? opp?.owner_name ?? 'Unassigned'),
      deadline,
      deal_id: opp ? opp.opportunity_id : null,
    };
    return {
      ok: true,
      data: { status: 'proposed — not saved. The user must press Confirm in the UI.', proposal, deal_found: deal ? !!opp : null },
      cite: opp ? [opp.opportunity_id] : [],
      proposal,
    };
  },

  lookup_brand(args, ctx) {
    const name = String(args.name ?? '').trim();
    const asOf = asOfArg(args, ctx);
    if (!name) return { ok: false, data: { error: 'name is required' }, cite: [], error: 'bad_args' };
    const { exact, near } = matchBrands(ctx.ds, name);
    if (!exact.length)
      return {
        ok: true,
        not_found: true,
        data: {
          status: 'not_found',
          name,
          dataset: ctx.ds.label,
          brands_searched: ctx.ds.tables.brands.length,
          answer: `"${name}" is not one of the ${ctx.ds.tables.brands.length} brands in ${ctx.ds.label}. I will not guess its status.`,
          did_you_mean: near.slice(0, 5).map((b) => b.brand_name),
        },
        cite: [],
      };
    const s = snapshot(ctx.ds, asOf);
    const ids = new Set(exact.map((b) => b.brand_id));
    const opps = s.opps.filter((o) => ids.has(o.brand_id));
    return {
      ok: true,
      data: {
        status: 'found',
        as_of: asOf,
        brands: exact.map((b) => ({ brand_id: b.brand_id, brand_name: b.brand_name, industry: (b as { industry?: string }).industry ?? null })),
        opportunities: opps.map((o) => ({ ...compactOpp(o), stalled: o.open && stallRule(o) !== null })),
      },
      cite: [...exact.map((b) => b.brand_id), ...opps.map((o) => o.opportunity_id)],
    };
  },

  get_timeline(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const fest = festDate(ctx.ds);
    const days = Math.round((Date.parse(`${fest}T12:00:00Z`) - Date.parse(`${asOf}T12:00:00Z`)) / 86_400_000);
    const w = Math.round(weeksToT(ctx.ds, asOf) * 10) / 10;
    return {
      ok: true,
      data: {
        as_of: asOf,
        fest_date: fest,
        days_to_fest: days,
        weeks_to_fest: w,
        t_label: days <= 0 ? 'fest has started' : `T−${w} wk`,
        campaign_start: ctx.ds.plan?.campaign_start ?? ctx.ds.event.history_start,
        data_runs_to: ctx.ds.event.history_end,
      },
      cite: [],
    };
  },

  get_playbook(args) {
    const topic = (PLAYBOOK_TOPICS as string[]).includes(String(args.topic)) ? (args.topic as PlaybookTopic) : 'overview';
    const persona = ['returning', 'startup', 'warm', 'local'].includes(String(args.persona)) ? (args.persona as PersonaKey) : undefined;
    return { ok: true, data: { tag: 'PLAYBOOK', source: PLAYBOOK_SOURCE, topic, ...(persona ? { persona_key: persona } : {}), content: playbook(topic, persona) }, cite: ['playbook:v6'] };
  },

  get_payments(args, ctx) {
    const asOf = asOfArg(args, ctx);
    if (!ctx.ds.payments_recorded)
      return { ok: true, not_in_data: true, data: { answer: `${ctx.ds.label} records no invoices, receipts or bank references. Confirmed cash deals are the closest figure.` }, cite: [] };
    const status = String(args.status ?? 'all');
    const rows = paymentRows(ctx, asOf).filter((r) => ownerMatch(r.owner, args.owner));
    const fest = festDate(ctx.ds);
    const pick: Record<string, (r: PayRow) => boolean> = {
      signed_unpaid: (r) => r.balance_inr > 0,
      not_invoiced: (r) => !r.invoiced,
      due_before_fest: (r) => r.balance_inr > 0 && !!r.due_date && r.due_date <= fest,
      overdue: (r) => r.balance_inr > 0 && !!r.due_date && r.due_date < asOf,
      due_this_week: (r) => r.balance_inr > 0 && !!r.due_date && r.due_date >= asOf && r.due_date <= addDays(asOf, 7),
      no_bank_reference: (r) => r.received_inr > 0 && !r.utr_recorded,
      paid: (r) => r.balance_inr <= 0 && r.utr_recorded,
    };
    const list = status === 'all' ? rows : rows.filter(pick[status] ?? (() => true));
    list.sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || b.balance_inr - a.balance_inr);
    const summary = Object.fromEntries(
      Object.entries(pick).map(([k, f]) => {
        const xs = rows.filter(f);
        const amount = (r: PayRow) => (k === 'no_bank_reference' || k === 'paid' ? r.received_inr : r.balance_inr);
        return [k, { count: xs.length, inr: xs.reduce((t, r) => t + amount(r), 0) }];
      }),
    );
    return {
      ok: true,
      data: {
        as_of: asOf,
        fest_date: fest,
        status,
        owner: args.owner ?? null,
        scope: 'confirmed CASH deals only (in-kind never becomes cash)',
        summary,
        count: list.length,
        total_balance_inr: list.reduce((t, r) => t + r.balance_inr, 0),
        deals: list.slice(0, 30),
        more: Math.max(0, list.length - 30),
      },
      cite: list.map((r) => r.id),
    };
  },

  get_no_reply(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const days = typeof args.days === 'number' && args.days > 0 ? Math.round(args.days) : 7;
    const rows = noReplyRows(ctx, asOf, days).filter((r) => ownerMatch(r.owner, args.owner));
    return {
      ok: true,
      data: {
        as_of: asOf,
        rule: `open deal AND no reply, meeting, intro or inbound from the brand in the last ${days} days`,
        days,
        count: rows.length,
        total_proposed_value_inr: rows.reduce((t, r) => t + r.proposed_value_inr, 0),
        deals: rows.slice(0, 25),
        more: Math.max(0, rows.length - 25),
        next_step_rule:
          'Change person or channel (Brand Marketing Lead, founder/alumni intro). Never a same-thread follow-up: 0 of 160 got a reply in 2025. Use diagnose_stall_and_prescribe_pivot for one deal.',
      },
      cite: rows.map((r) => r.id),
    };
  },

  get_my_day(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const who = String(args.owner ?? ctx.me ?? '').trim();
    const team = !who || /lead|team|all|everyone/i.test(who);
    const mine = (o: string | null | undefined) => team || ownerMatch(o ?? '', who);
    const s = snapshot(ctx.ds, asOf);
    const open = s.opps.filter((o) => o.open && mine(o.owner_name));
    const pays = ctx.ds.payments_recorded ? paymentRows(ctx, asOf).filter((r) => mine(r.owner)) : [];
    const noRef = pays.filter((r) => r.received_inr > 0 && !r.utr_recorded);
    const overdue = pays.filter((r) => r.balance_inr > 0 && !!r.due_date && r.due_date < asOf);
    const dueSoon = pays.filter((r) => r.balance_inr > 0 && !!r.due_date && r.due_date >= asOf && r.due_date <= addDays(asOf, 7));
    const notInvoiced = pays.filter((r) => !r.invoiced);
    const stuck = staleDeals(ctx.ds, asOf)
      .filter((o) => mine(o.owner_name))
      .sort((a, b) => b.proposed_value_inr - a.proposed_value_inr);
    const stuckIds = new Set(stuck.map((o) => o.opportunity_id));
    const quiet = noReplyRows(ctx, asOf, 7).filter((r) => mine(r.owner) && !stuckIds.has(r.id));
    const tasks = ctx.tasks.filter((t) => t.status === 'open' && mine(t.owner)).sort((a, b) => a.deadline.localeCompare(b.deadline));
    const priorities: Array<{ rank: number; action: string; why: string; deal_ids: string[]; inr: number }> = [];
    const add = (action: string, why: string, ids: string[], v: number) => {
      if (ids.length) priorities.push({ rank: priorities.length + 1, action, why, deal_ids: ids.slice(0, 8), inr: v });
    };
    const total = (xs: PayRow[], k: 'received_inr' | 'balance_inr') => xs.reduce((t, r) => t + r[k], 0);
    add('Get the bank reference (UTR) for money already received', 'Fastest cash: it is already paid and only needs the reference to count.', noRef.map((r) => r.id), total(noRef, 'received_inr'));
    add('Chase overdue invoices', 'Past their due date.', overdue.map((r) => r.id), total(overdue, 'balance_inr'));
    add('Remind sponsors whose invoices are due in the next 7 days', 'Chase before the due date, not after.', dueSoon.map((r) => r.id), total(dueSoon, 'balance_inr'));
    add('Send invoices for signed deals', 'Signed but not invoiced: no invoice, no payment.', notInvoiced.map((r) => r.id), total(notInvoiced, 'balance_inr'));
    add('Unstick the biggest stuck deals (change person or channel)', 'No progress for 14+ days (10+ in negotiation).', stuck.slice(0, 5).map((o) => o.opportunity_id), stuck.slice(0, 5).reduce((t, o) => t + o.proposed_value_inr, 0));
    add('Re-open quiet deals through a new person or channel', 'No reply from the brand in 7+ days.', quiet.slice(0, 5).map((r) => r.id), quiet.slice(0, 5).reduce((t, r) => t + r.proposed_value_inr, 0));
    const tl = TOOLS.get_timeline({ as_of: asOf }, ctx).data as { weeks_to_fest: number; days_to_fest: number };
    return {
      ok: true,
      data: {
        as_of: asOf,
        person: team ? 'whole team' : who,
        days_to_fest: tl.days_to_fest,
        season_phase: seasonPhase(tl.weeks_to_fest),
        priorities,
        tasks_open: tasks.slice(0, 10).map((t) => ({ id: t.id, title: t.title, owner: t.owner, deadline: t.deadline, overdue: t.deadline < asOf, deal_id: t.deal_id })),
        open_deals: { count: open.length, proposed_value_inr: open.reduce((t, o) => t + o.proposed_value_inr, 0) },
        note: priorities.length ? 'Ordered by pre-fest cash per hour: money already paid first, then money owed, then deals.' : 'Nothing urgent in the data for this person.',
      },
      cite: [...new Set([...priorities.flatMap((p) => p.deal_ids), ...tasks.map((t) => t.deal_id).filter((x): x is string => !!x)])],
    };
  },

  get_deliverables(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const s = snapshot(ctx.ds, asOf);
    const conf = s.opps.filter((o) => o.stage === 'partner_confirmed' && ownerMatch(o.owner_name, args.owner));
    const acts = ctx.ds.tables.activations;
    const isSlot = (o: (typeof conf)[number]) => o.engine === 'E4' || o.confirmed_value_inr <= 50_000;
    return {
      ok: true,
      data: {
        as_of: asOf,
        fest_date: festDate(ctx.ds),
        fulfilment_tracked: false,
        note: DELIVERABLES.note,
        checklist: { partnership: DELIVERABLES.per_partnership, slot: DELIVERABLES.per_slot, tag: 'PLAYBOOK' },
        count: conf.length,
        sponsors: conf.map((o) => ({
          id: o.opportunity_id,
          brand: o.brand_name,
          owner: o.owner_name,
          support_type: o.support_type,
          confirmed_value_inr: o.confirmed_value_inr,
          package: isSlot(o) ? 'slot' : 'partnership',
          prime_booth_perk: (s.payments.get(o.opportunity_id)?.advance_pct ?? 0) >= 50,
          recorded_activations: acts.filter((a) => a.opportunity_id === o.opportunity_id).map((a) => ({ id: a.activation_id, campaign: a.attendee_campaign_name })),
        })),
      },
      cite: conf.map((o) => o.opportunity_id),
    };
  },

  get_last_season(args, ctx) {
    const prev = lastSeason();
    const end = prev.event.history_end;
    const h = headline(prev, end);
    const wc = warmCold(prev, end);
    const ch = channelTable(prev, end);
    const ind = funnelSummary(brandFunnel(prev, end), (r) => r.industry);
    const conf = snapshot(prev, end).opps.filter((o) => o.stage === 'partner_confirmed');
    const cashDeals = conf.filter((o) => o.support_type === 'cash');
    const rate = (c: number, l: number) => (c + l ? Math.round((c / (c + l)) * 1000) / 1000 : null);
    // The active season's renewal pool, ranked by what each brand gave last year.
    const cur = snapshot(ctx.ds, asOfArg(args, ctx));
    const byName = new Map(conf.map((o) => [o.brand_name.toLowerCase(), o]));
    const renewals = ctx.ds === prev
      ? []
      : cur.brands
          .filter((b) => byName.has(b.brand_name.toLowerCase()))
          .map((b) => {
            const last = byName.get(b.brand_name.toLowerCase())!;
            const now = cur.opps.find((o) => o.brand_id === b.brand_id);
            return {
              brand: b.brand_name,
              owner_now: now?.owner_name ?? b.owner_name,
              value_2025_inr: last.confirmed_value_inr,
              support_2025: last.support_type,
              id_2025: last.opportunity_id,
              deal_now: now ? { id: now.opportunity_id, stage: now.stage } : null,
            };
          })
          .sort((a, b) => b.value_2025_inr - a.value_2025_inr);
    return {
      ok: true,
      data: {
        season: prev.label,
        tag: 'DATA (2025 source records)',
        as_of: end,
        confirmed_deals: h.confirmed_opps,
        confirmed_cash_inr: h.confirmed_cash,
        in_kind_inr: h.in_kind,
        cash_per_cash_deal_inr: cashDeals.length ? Math.round(h.confirmed_cash / cashDeals.length) : null,
        warm: { confirmed: wc.warm.confirmed, lost: wc.warm.lost, win_rate: rate(wc.warm.confirmed, wc.warm.lost) },
        cold: { confirmed: wc.cold.confirmed, lost: wc.cold.lost, win_rate: rate(wc.cold.confirmed, wc.cold.lost) },
        channels: ch
          .filter((c) => c.opps > 0)
          .sort((a, b) => b.confirmed_cash - a.confirmed_cash)
          .map((c) => ({ campaign: c.campaign_name, channel: c.channel, warm: c.warm, opps: c.opps, confirmed: c.confirmed, win_rate: c.win_rate, confirmed_cash_inr: c.confirmed_cash })),
        industries: ind
          .filter((g) => g.confirmed > 0 || g.meeting_held > 0)
          .sort((a, b) => b.confirmed_cash - a.confirmed_cash)
          .map((g) => ({ industry: g.key, brands: g.brands, met: g.meeting_held, confirmed: g.confirmed, confirmed_cash_inr: g.confirmed_cash })),
        payments_recorded: false,
        renewal_order: renewals,
        renewal_rule: 'Biggest 2025 cash value first; contact all of them 12+ weeks out (PLAYBOOK).',
      },
      cite: [...conf.map((o) => o.opportunity_id), ...renewals.map((r) => r.deal_now?.id).filter((x): x is string => !!x)],
    };
  },

  plan_targets(args, ctx) {
    const prev = lastSeason();
    const end = prev.event.history_end;
    const h = headline(prev, end);
    const wc = warmCold(prev, end);
    const cashDeals = snapshot(prev, end).opps.filter((o) => o.stage === 'partner_confirmed' && o.support_type === 'cash').length;
    const userPerDeal = typeof args.cash_per_deal_inr === 'number' && args.cash_per_deal_inr > 0;
    const perDeal = userPerDeal ? (args.cash_per_deal_inr as number) : cashDeals ? h.confirmed_cash / cashDeals : 0;
    const userRate = typeof args.win_rate === 'number' && args.win_rate > 0 && args.win_rate <= 1;
    const resolved = wc.warm.confirmed + wc.warm.lost;
    const winRate = userRate ? (args.win_rate as number) : resolved ? wc.warm.confirmed / resolved : 0.5;
    const asOf = asOfArg(args, ctx);
    const hNow = headline(ctx.ds, asOf);
    const goalInData = hNow.banked_goal;
    const userTarget = typeof args.target_inr === 'number' && args.target_inr > 0;
    const target = userTarget ? (args.target_inr as number) : goalInData ?? 1_588_000;
    const basis = args.basis === 'season_cash' ? 'season_cash' : 'prefest_banked';
    const deals = perDeal ? Math.ceil(target / perDeal) : null;
    const proposals = deals ? Math.ceil(deals / winRate) : null;
    // Split by owner in proportion to the brands each owns (a capacity proxy).
    const owned = new Map<string, number>();
    for (const b of ctx.ds.tables.brands) owned.set(b.owner_name, (owned.get(b.owner_name) ?? 0) + 1);
    const totalOwned = [...owned.values()].reduce((t, n) => t + n, 0) || 1;
    const split = [...owned.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([owner, n]) => ({
        owner,
        brands_owned: n,
        share: Math.round((n / totalOwned) * 1000) / 1000,
        target_inr: Math.round((target * n) / totalOwned),
        deals: deals ? Math.round((deals * n) / totalOwned) : null,
        warm_proposals: proposals ? Math.round((proposals * n) / totalOwned) : null,
      }));
    return {
      ok: true,
      data: {
        formula: 'target = deals × win rate × cash per deal, so deals needed = target ÷ cash per deal and proposals needed = deals ÷ win rate',
        target_inr: target,
        target_source: userTarget ? 'user' : goalInData ? 'banked-cash goal in the data' : 'Plan figure from the playbook (₹15.88L)',
        basis,
        cash_per_deal_inr: Math.round(perDeal),
        cash_per_deal_source: userPerDeal ? 'user' : `2025: confirmed cash ÷ ${cashDeals} cash deals [DATA]`,
        win_rate: Math.round(winRate * 1000) / 1000,
        win_rate_source: userRate ? 'user' : '2025 warm win rate; cold converted 0 [DATA]',
        deals_needed: deals,
        warm_proposals_needed: proposals,
        split_by_owner: split,
        split_rule: "ASSUMPTION: split in proportion to brands owned; adjust for each person's available hours.",
        prefest_note:
          basis === 'prefest_banked'
            ? 'PLAYBOOK: a normal deal pays only about 25% before the fest, so the pre-fest goal relies on the five plays (advances, paid slots, early renewals): ' +
              PLAYS.map((p) => `${p.id} ${p.name} ${p.plan_uplift}`).join(', ') +
              '.'
            : null,
      },
      cite: ['playbook:v6', ...(goalInData && hNow.target_version ? [`target:${hNow.target_version}`] : [])],
    };
  },

  team_workload(args, ctx) {
    const asOf = asOfArg(args, ctx);
    const snap = snapshot(ctx.ds, asOf);
    const stuckIds = new Set(staleDeals(ctx.ds, asOf).map((o) => o.opportunity_id));
    const names = [...new Set(snap.opps.map((o) => o.owner_name))].filter(Boolean).sort();
    const rows = names.map((name) => {
      const m = snap.opps.filter((o) => o.owner_name === name);
      const open = m.filter((o) => o.open);
      const conf = m.filter((o) => o.stage === 'partner_confirmed');
      const stuck = open.filter((o) => stuckIds.has(o.opportunity_id));
      return {
        owner: name,
        open_deals: open.length,
        open_value_inr: open.reduce((t, o) => t + o.proposed_value_inr, 0),
        confirmed_deals: conf.length,
        confirmed_value_inr: conf.reduce((t, o) => t + o.confirmed_value_inr, 0),
        stuck_deals: stuck.map((o) => o.opportunity_id),
        open_tasks: ctx.tasks.filter((t) => t.status === 'open' && t.owner === name).length,
      };
    });
    const avg = rows.length ? rows.reduce((t, r) => t + r.open_deals, 0) / rows.length : 0;
    const overloaded = rows.filter((r) => r.open_deals >= Math.max(4, avg * 1.4) || r.stuck_deals.length >= 3).map((r) => r.owner);
    const lightest = [...rows].sort((a, b) => a.open_deals - b.open_deals)[0]?.owner ?? null;
    return {
      ok: true,
      data: {
        as_of: asOf,
        people: rows,
        average_open_deals: Math.round(avg * 10) / 10,
        overloaded,
        most_room: lightest,
        rule: 'Overloaded = at least 4 open deals and 40% above the team average, or 3+ stuck deals. The head can reassign on the Team page.',
      },
      cite: rows.flatMap((r) => r.stuck_deals),
    };
  },

  not_in_data(args, ctx) {
    const field = String(args.field ?? 'requested field');
    const f = fieldAvailability(ctx.ds);
    const key = Object.keys(NOT_IN_DATA_HINTS).find((k) => field.toLowerCase().includes(k));
    return {
      ok: true,
      not_in_data: true,
      data: {
        field,
        dataset: ctx.ds.label,
        answer: `"${field}" is not recorded in ${ctx.ds.label}. I will not estimate it.`,
        closest_available: key ? NOT_IN_DATA_HINTS[key] : null,
        not_recorded: f.not_recorded,
        available: f.available,
      },
      cite: [],
    };
  },
};

export function runTool(name: string, args: Args, ctx: ToolContext): ToolResult {
  const fn = (TOOLS as Record<string, (a: Args, c: ToolContext) => ToolResult>)[name];
  if (!fn) return { ok: false, data: { error: `unknown tool ${name}` }, cite: [], error: 'unknown_tool' };
  try {
    return fn(args ?? {}, ctx);
  } catch (e) {
    return { ok: false, data: { error: String(e) }, cite: [], error: 'tool_failed' };
  }
}
