// Offline mode: a deterministic intent router over the SAME tools the LLM uses. No model, no key.
// It keeps a small memory (topic, last tool, args, deals, recommendation) so follow-ups like "why?",
// "what should we do?", "and cold?" or "create a task for that" bind to the previous answer.
import { lakh, inr, pct, STAGE_LABEL, shortDate } from '../lib/format';
import { snapshot, addDays } from '../engine/engine';
import type { Diagnosis } from '../engine/stall';
import { BAND_ACTIONS, type Band } from '../config/thresholds';
import { runTool, SEASONS, matchBrands, type TaskProposal, type ToolContext, type ToolName, type ToolResult } from './tools';
import type { ToolCallLog } from './online';
import { routeNewIntents } from './offlineIntents';

export type Topic = 'cash' | 'behind' | 'signals' | 'stalled' | 'funnel' | 'channels' | 'pipeline' | 'deal' | 'what_if' | 'timeline';

export interface RouterMemory {
  lastTool?: ToolName;
  lastArgs?: Record<string, unknown>;
  lastDealId?: string;
  topic?: Topic;
  /** Deals the last answer was about (e.g. the stalled deals behind a cash gap). */
  lastDealIds?: string[];
  /** The action the last answer recommended; "create a task for that" uses it. */
  recommendation?: { title: string; owner?: string; deal_id?: string; deadline_days?: number };
}

export interface OfflineAnswer {
  text: string;
  calls: ToolCallLog[];
  cite: string[];
  proposal?: TaskProposal;
  memory: RouterMemory;
  /** Contextual follow-up prompts the UI can show as chips. */
  followups?: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function parseDate(q: string, year: string): string | undefined {
  const iso = q.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];
  const m = q.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i) ?? q.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/i);
  if (!m) return undefined;
  const [day, mon] = /\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  const mi = MONTHS.indexOf(mon.slice(0, 3).toLowerCase()) + 1;
  return `${year}-${String(mi).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseMoney(s: string): number | undefined {
  const m = s.match(/₹?\s*(\d+(?:\.\d+)?)\s*(cr|crore|l|lakh|lakhs|k)\b/i) ?? s.match(/₹\s*([\d,]+)/);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(/,/g, ''));
  const u = (m[2] ?? '').toLowerCase();
  return u.startsWith('c') ? n * 10_000_000 : u.startsWith('l') ? n * 100_000 : u === 'k' ? n * 1000 : n;
}

function parseStage(q: string): string | undefined {
  const l = q.toLowerCase();
  if (/negotiat/.test(l)) return 'negotiating';
  if (/proposal/.test(l)) return 'proposal_sent';
  if (/prospect/.test(l)) return 'prospecting';
  if (/\bcontacted\b/.test(l)) return 'contacted';
  if (/\b(lost|loses|lose)\b/.test(l)) return 'lost';
  if (/\b(confirm\w*|closes?|closed|signs?|signed|won|wins)\b/.test(l)) return 'partner_confirmed';
  return undefined;
}

function findDeal(q: string, ctx: ToolContext): string | undefined {
  const id = q.match(/\bO\d{3}\b/i);
  if (id) return id[0].toUpperCase();
  const l = q.toLowerCase();
  const s = snapshot(ctx.ds, ctx.asOf);
  const hits = s.opps.filter((o) => l.includes(o.brand_name.toLowerCase()));
  if (!hits.length) return undefined;
  hits.sort((a, b) => b.brand_name.length - a.brand_name.length || Number(b.open) - Number(a.open));
  return hits[0].opportunity_id;
}

function ownerNames(ctx: ToolContext): string[] {
  return [...new Set(ctx.ds.tables.opp_history.map((h) => h.owner_name))];
}

function findOwner(q: string, ctx: ToolContext): string | undefined {
  const l = q.toLowerCase();
  for (const n of ownerNames(ctx)) {
    const first = n.split(' ')[0].toLowerCase();
    if (first.length > 2 && new RegExp(`\\b${first}\\b`).test(l)) return n.split(' ')[0];
  }
  return undefined;
}

// Words that start a question or are domain vocabulary, never a brand name.
const NOT_A_NAME = new Set(
  (
    'what which who whom whose how is are was were why when where show status create tell the and do does did can could should would will i we our us my me give list please ' +
    'hi hello hey ok okay thanks thank yes no a an of for to in on at by vs and or but if any all some ' +
    'cash bank banked funnel pipeline deal deals sponsor sponsors brand brands campaign campaigns channel channels stage stages task tasks owner owners ' +
    'change hold stop scale plan stretch commit overview alerts tasks copilot gemini utr cac nps inr rs lakh lakhs crore t fest festival bengaluru campusfest ' +
    'draft write send reminder message email whatsapp pitch update unpaid owes owe mark ' +
    'warm cold signal signals gate gates master line week weeks today tomorrow e1 e2 e3 e4 e5 w1 w2 w3 ai offline online growth center risa'
  ).split(' '),
);
for (const m of MONTHS) NOT_A_NAME.add(m);
for (const m of ['january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']) NOT_A_NAME.add(m);

// Phrases that ask about one named entity.
const ENTITY_CUE =
  /\b(status of|update on|news on|tell me about|what about|how about|how is|how's|details (of|on|for)|deal with|did|has|have|is|are)\b[^?]*\b(confirmed|signed|paid|pay|stuck|stalled|on board|onboard|closed|close|interested|doing|going|status|sponsoring|in)\b|\b(status of|update on|tell me about|details (of|on|for)|deal with)\b/i;

/** A capitalised name in the question that is not a known brand, owner, campaign or vocabulary word. */
function unknownEntity(q: string, ctx: ToolContext): string | undefined {
  if (!ENTITY_CUE.test(q)) return undefined;
  const owners = ownerNames(ctx).flatMap((n) => n.toLowerCase().split(' '));
  const campaigns = ctx.ds.tables.campaigns.map((c) => c.campaign_name.toLowerCase());
  const seqs = q.match(/\b[A-Z][\w&'.-]*(?:\s+(?:[A-Z][\w&'.-]*|&|of|and))*\b/g) ?? [];
  for (const raw of seqs) {
    const words = raw.split(/\s+/).filter((w) => !NOT_A_NAME.has(w.toLowerCase().replace(/[^a-z0-9]/g, '')));
    while (words.length && /^(of|and|&)$/i.test(words[words.length - 1])) words.pop();
    while (words.length && /^(of|and|&)$/i.test(words[0])) words.shift();
    if (!words.length) continue;
    const name = words.join(' ').replace(/[?.!,]+$/, '');
    if (/^O\d{3}$/i.test(name) || /^SC\d/i.test(name) || /^\d/.test(name)) continue;
    const lower = name.toLowerCase();
    if (owners.includes(lower) || campaigns.some((c) => c.includes(lower))) continue;
    if (matchBrands(ctx.ds, name).exact.length) continue;
    return name;
  }
  return undefined;
}

function citeLine(ids: string[], max = 15): string {
  if (!ids.length) return '';
  const u = [...new Set(ids)];
  return `\n\nSources: ${u.slice(0, max).join(', ')}${u.length > max ? ` +${u.length - max} more` : ''}`;
}

/** Evidence tag for answers built from the active dataset (spec: DATA / ASSUMPTION / SYNTHETIC). */
function evidence(ctx: ToolContext, asOf: string | undefined, extra?: string): string {
  const tag = ctx.ds.payments_recorded ? 'SYNTHETIC (2026 plan data)' : 'DATA (2025 source records)';
  return `\nEvidence: ${tag}${extra ? ` · ${extra}` : ''} · as of ${shortDate(asOf ?? ctx.asOf)}.`;
}

const NOT_RECORDED_PATTERNS: Array<[RegExp, string]> = [
  [/\b(city|cities|location|located|where (is|are) .*based|geograph|region)\b/i, 'city / location'],
  [/\b(cac|acquisition cost|cost per (lead|deal|brand)|marketing spend|ad spend|spend per|how much did we spend|budget spent)\b/i, 'CAC / spend'],
  [/\b(revenue|turnover|employees|headcount|company size|funding)\b/i, 'brand revenue / company size'],
  [/\b(tier|title sponsor tier|gold|platinum)\b/i, 'sponsor tier'],
  [/\b(nps|satisfaction|rating)\b/i, 'NPS / satisfaction'],
  [/\b(footfall|visitor uplift|visitors? at (the )?stalls?|stall traffic)\b/i, 'activation footfall'],
  [/\b(competitor|other fests?|rival fests?)\b/i, 'competitor fests'],
  [/\b(demographic\w*|student profile|hometown|which branch)\b/i, 'student demographics'],
  [/\b(weather|rain)\b/i, 'weather'],
  [/\b(churn\w*|retention rate|lifetime value|ltv|likely to (renew|return|come back))\b/i, 'churn / renewal likelihood'],
];
const PAYMENT_WORDS = /\b(banked|bank|received|receipts?|collect\w*|invoic\w*|utr|advance|paid|pay|pays|payments?|wired|in the bank)\b/i;
const FOLLOW_WHY = /^(why|how come|what('| i)?s (causing|behind) (it|this|that)|what caused|reason\w*|explain)\b/i;
const FOLLOW_DO = /^(what should (we|i) do|what now|what next|now what|fix it|how do (we|i) fix|next steps?|recommend\w*|what do (we|i) do|so what|and (the )?pivot|pivot\??|diagnose it)\b/i;

function call(name: ToolName, args: Record<string, unknown>, ctx: ToolContext, calls: ToolCallLog[]): ToolResult {
  const result = runTool(name, args, ctx);
  calls.push({ name, args, result });
  return result;
}

const STARTERS = [
  '"What should I do today?"',
  '"Who owes us money before the fest?"',
  '"Draft a payment reminder" · "Draft today\'s team update"',
  '"A sponsor says no budget. What do I say?"',
  '"Pitch plan for funded startups" · "Which 2025 sponsors should we renew first?"',
  '"We\'re behind on cash: what now?" · "Why is O113 stuck?"',
];

export function routeOffline(question: string, ctx: ToolContext, memory: RouterMemory = {}): OfflineAnswer {
  const q = question.trim();
  const l = q.toLowerCase();
  const calls: ToolCallLog[] = [];
  const year = ctx.asOf.slice(0, 4);
  const asOf = parseDate(q, year);
  const dealId = findDeal(q, ctx);
  const owner = findOwner(q, ctx);
  const hasCold = /\bcold\b/.test(l),
    hasWarm = /\bwarm\b/.test(l);
  const origin = hasCold && !hasWarm ? 'cold' : hasWarm && !hasCold ? 'warm' : undefined;
  const mem: RouterMemory = { ...memory };
  const done = (text: string, extra: Partial<OfflineAnswer> = {}): OfflineAnswer => {
    const cite = [...new Set(calls.flatMap((c) => c.result.cite))];
    return { text, calls, cite, memory: mem, ...extra };
  };

  // 0. Greetings and empty prompts
  if (!q || /^(hi|hello|hey|yo|good (morning|afternoon|evening)|help|\?)\W*$/i.test(q)) {
    return done(`Hi. I answer from the live ${ctx.ds.label} data through deterministic tools and cite row ids. Try:\n• ${STARTERS.join('\n• ')}`, { followups: ["We're behind on cash: what now?", 'Which deals are stalled?'] });
  }

  // 1. A question about another season: never answer it with the active season's numbers.
  const yearsAsked = [...q.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, '').matchAll(/\b(20\d{2})\b/g)].map((m) => m[1]);
  const otherYear = yearsAsked.find((y) => y !== year);
  if (otherYear && !/\b(compare|vs|versus|than|last year|previous|renew\w*|last season|converted|worked best)\b/i.test(q)) {
    const season = SEASONS[otherYear];
    if (!season || (!season.payments_recorded && PAYMENT_WORDS.test(q))) {
      const field = season ? `payment / receipt dates for ${otherYear}` : `data for ${otherYear}`;
      const r = call('not_in_data', { field }, ctx, calls);
      mem.topic = undefined;
      mem.lastTool = 'not_in_data';
      const extra = season
        ? `\n${season.label} records confirmations only: no invoices, receipt dates or UTRs. I will not infer when sponsors paid. To answer this next season, record invoice date, receipt date and UTR on every deal from Week 0 (the 2026 schema does).`
        : `\nThe app holds two seasons: 2025 (source) and 2026 (synthetic plan).`;
      void r;
      const what = season ? `Payment and receipt dates are not recorded for ${otherYear}` : `There is no ${otherYear} dataset in this app`;
      return done(`Not in data: ${what}. I will not estimate them.${extra}`);
    }
    return done(`That question is about ${season.label}, but the active dataset is ${ctx.ds.label}. Switch the dataset toggle in the header to ${otherYear} and ask again; I won't answer it with ${year} numbers.`);
  }

  // 2. Fields no dataset records → not_in_data
  for (const [re, field] of NOT_RECORDED_PATTERNS) {
    if (re.test(q)) {
      const r = call('not_in_data', { field }, ctx, calls);
      mem.lastTool = 'not_in_data';
      mem.topic = undefined;
      return done(fmtNotInData(r));
    }
  }
  if (!ctx.ds.payments_recorded && PAYMENT_WORDS.test(q) && !/\b(what if|if we)\b/i.test(q)) {
    const r = call('not_in_data', { field: 'payments / receipts / banked cash' }, ctx, calls);
    const c = call('get_cash_projection', { as_of: asOf }, ctx, calls);
    const d = c.data as Record<string, number>;
    mem.lastTool = 'get_cash_projection';
    mem.topic = 'cash';
    return done(
      `${fmtNotInData(r)}\n\nWhat is recorded: confirmed cash ${lakh(d.confirmed_cash_inr)} (${inr(d.confirmed_cash_inr)}) across ${d.confirmed_cash_deals} confirmed cash deals — a commitment, not money received. An assumption-based estimate of pre-fest cash (25% pre-fest share, PRIMARY) is ${lakh(d.projected_prefest_banked_inr)}; it is not banked cash.` +
        evidence(ctx, asOf, 'estimate tagged PRIMARY') +
        citeLine(runTool('get_funnel', { as_of: asOf }, ctx).cite),
    );
  }

  // 3. Create task → proposal only (Confirm in the UI saves it)
  if (/\b(create|add|make|log|set up|open|schedule|raise)\b.*\b(task|follow-?up|reminder|to-?do)\b|\bremind\b|\bassign\b.*\bto\b/i.test(q)) {
    const refersBack = /\b(that|this|it|them|those)\b/i.test(q) && !dealId;
    const rec = refersBack || !dealId ? mem.recommendation : undefined;
    const id = dealId ?? rec?.deal_id ?? mem.lastDealId;
    const deadlineDays = l.match(/\bin (\d+) days?\b/);
    let deadline: string | undefined;
    if (deadlineDays) deadline = addDays(ctx.asOf, Number(deadlineDays[1]));
    else if (/\btomorrow\b/.test(l)) deadline = addDays(ctx.asOf, 1);
    else if (rec?.deadline_days) deadline = addDays(ctx.asOf, rec.deadline_days);
    let title: string | undefined = q
      .replace(/^.*?\b(create|add|make|log|set up|open|schedule|raise)\b\s+(a\s+|an\s+|the\s+)?(follow-?up\s+)?(task|follow-?up|reminder|to-?do)?\s*(to|for|:|on)?\s*/i, '')
      .replace(/\bO\d{3}\b/gi, '')
      .replace(/\bin \d+ days?\b|\btomorrow\b|\bby \d{4}-\d{2}-\d{2}\b/gi, '')
      .replace(owner ? new RegExp(`\\b(for|to|owned by|assign(ed)? to)?\\s*${owner}\\w*\\b`, 'i') : /$^/, '')
      .replace(/\b(that|this|it|them|those)\b/gi, '')
      .replace(/\b(for|on|to)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (title.split(' ').filter((w) => w.length > 2).length < 2) title = undefined;
    let ownerName = owner;
    if (!title && rec && (!dealId || rec.deal_id === dealId)) {
      title = rec.title;
      ownerName ??= rec.owner;
    }
    if (!title && id) {
      const diag = runTool('diagnose_stall_and_prescribe_pivot', { deal_id: id }, ctx).data as Diagnosis | undefined;
      if (diag?.suggested_task) {
        title = diag.suggested_task.title;
        ownerName ??= diag.suggested_task.owner;
        deadline ??= addDays(ctx.asOf, diag.suggested_task.deadline_days);
      }
    }
    if (!title) {
      mem.topic = undefined;
      return done('A task for what? Name a deal or an action, e.g. "Create a task for O113" or "Create a task to chase UTRs on received payments, owner Riya, in 2 days".', {
        followups: ['Which deals are stalled?', 'Create a task for O113'],
      });
    }
    const r = call('create_task', { title, owner: ownerName, deadline, deal_id: id }, ctx, calls);
    const p = r.proposal!;
    if (id) mem.lastDealId = id;
    mem.lastTool = 'create_task';
    return done(`Task proposed (not saved yet): "${p.title}" · owner ${p.owner} · due ${shortDate(p.deadline)}${p.deal_id ? ` · linked to ${p.deal_id}` : ''}.\nPress Confirm to save it to Tasks.`, { proposal: p });
  }

  // 3b. Everyday team questions: drafts, pitch plans, objections, money owed, my day, quiet deals, deliverables,
  //     last season, targets, edit requests and off-topic questions.
  if (!/\b(what if|if we|suppose|simulate)\b/i.test(q)) {
    const meIs = q.match(/\bi'?m\s+([A-Z][a-z]+)/);
    const who = owner ?? (meIs && findOwner(meIs[1], ctx)) ?? undefined;
    const hit = routeNewIntents(q, ctx, calls, mem, asOf, who, dealId, done);
    if (hit) return hit;
  }

  // 4. What-if (never saved)
  if (/\bwhat if\b|\bif we\b|\bsuppose\b|\bassume\b|\bscenario\b|\bsimulate\b/i.test(q)) return whatIf(q, l, ctx, calls, mem, asOf, dealId, done);

  // 5. A named entity the data doesn't have → not_found (never a generic answer)
  if (!dealId) {
    const name = unknownEntity(q, ctx);
    if (name) {
      const r = call('lookup_brand', { name }, ctx, calls);
      const d = r.data as { answer: string; did_you_mean: string[] };
      mem.topic = undefined;
      mem.lastTool = 'lookup_brand';
      return done(`Not found: ${d.answer}${d.did_you_mean.length ? `\nClosest brand names: ${d.did_you_mean.join(', ')}.` : ''}\nAsk about a deal id (e.g. O113) or a brand from the Deals tab.`, {
        followups: d.did_you_mean.slice(0, 2).map((n) => `Status of ${n}?`),
      });
    }
  }

  // 6. Topic follow-ups ("why?", "what should we do?") bind to the previous answer.
  if (!dealId && (mem.topic === 'cash' || mem.topic === 'behind' || mem.topic === 'signals')) {
    if (FOLLOW_WHY.test(l)) return cashWhy(ctx, calls, mem, asOf, done);
    if (FOLLOW_DO.test(l)) return cashDo(ctx, calls, mem, asOf, done);
  }
  if (!dealId && mem.topic === 'stalled' && (FOLLOW_WHY.test(l) || FOLLOW_DO.test(l))) return cashWhy(ctx, calls, mem, asOf, done, FOLLOW_DO.test(l));

  // 7. Diagnose a specific deal (or a follow-up about the last deal)
  const followDeal = !dealId && mem.lastDealId && (mem.topic === 'deal' || mem.topic === 'pipeline' || !mem.topic) && (FOLLOW_WHY.test(l) || FOLLOW_DO.test(l));
  if (
    (dealId && /\b(why|diagnos\w*|stuck|stall\w*|pivot|what should|next step|unblock|fix|root cause|what's wrong|status|tell me about|details?|update|how is|confirmed|signed|paid)\b/i.test(q)) ||
    followDeal ||
    (dealId && q.replace(/\bO\d{3}\b/i, '').trim().length < 4)
  ) {
    const id = dealId ?? mem.lastDealId!;
    const r = call('diagnose_stall_and_prescribe_pivot', { deal_id: id, as_of: asOf }, ctx, calls);
    mem.lastDealId = id;
    mem.topic = 'deal';
    mem.lastTool = 'diagnose_stall_and_prescribe_pivot';
    if (!r.ok) return done(`Not found: there is no deal ${id} in ${ctx.ds.label} as of ${shortDate(asOf ?? ctx.asOf)}. Deal ids look like O101–O148 (2026) or O001–O058 (2025).`);
    const dg = r.data as Diagnosis;
    mem.recommendation = { title: dg.suggested_task.title, owner: dg.suggested_task.owner, deal_id: id, deadline_days: dg.suggested_task.deadline_days };
    return done(fmtDiagnosis(dg) + evidence(ctx, asOf, dg.basis === 'recorded' ? 'cause from a recorded field' : 'cause is a HEURISTIC') + citeLine(r.cite), {
      followups: [`Create a task for ${id}`, `What if ${id} closes?`],
    });
  }

  // 8. "Behind on cash / what now / summary / priorities": the full detect → diagnose → recommend chain
  if (/\b(behind|off[- ]?track|shortfall|short of|gap|what now|falling behind|catch up|on track|summar\w*|this week|call first|prioriti\w*|focus on|top priorit\w*|where do we stand|how are we doing|overall status)\b/i.test(q) || /^status\W*$/i.test(q)) {
    return behindChain(q, ctx, calls, mem, asOf, done);
  }

  // 9. Timeline
  if (/\b(days?|weeks?)\b.*\b(until|till|to|left|before|remaining)\b|\bwhen is the fest\b|\bcountdown\b|\bhow long (until|till|to|before)\b/i.test(q)) {
    const r = call('get_timeline', { as_of: asOf }, ctx, calls);
    const d = r.data as { as_of: string; fest_date: string; days_to_fest: number; t_label: string; data_runs_to: string };
    mem.topic = 'timeline';
    mem.lastTool = 'get_timeline';
    return done(`${d.days_to_fest > 0 ? `${d.days_to_fest} days to the fest` : 'The fest has started'} (${shortDate(d.fest_date)}; ${d.t_label} as of ${shortDate(d.as_of)}). Data in this dataset runs to ${shortDate(d.data_runs_to)}.` + evidence(ctx, asOf));
  }

  // 10. Week-on-week change
  if (/\b(since last week|what changed|changed since|week[- ]on[- ]week|week[- ]over[- ]week|vs last week|compared to last week)\b/i.test(q)) {
    const now = asOf ?? ctx.asOf;
    const prev = addDays(now, -7);
    const a = call('get_cash_projection', { as_of: prev }, ctx, calls).data as Record<string, number>;
    const b = call('get_cash_projection', { as_of: now }, ctx, calls).data as Record<string, number>;
    const fa = call('get_funnel', { as_of: prev }, ctx, calls).data as { confirmed_opportunities: number };
    const fb = call('get_funnel', { as_of: now }, ctx, calls).data as { confirmed_opportunities: number };
    const sa = call('list_stalled_deals', { as_of: prev }, ctx, calls).data as { count: number };
    const sb = call('list_stalled_deals', { as_of: now }, ctx, calls).data as { count: number };
    const dl = (x: unknown, y: unknown) => (typeof x === 'number' && typeof y === 'number' ? `${lakh(x)} → ${lakh(y)} (${signed(y - x)})` : 'not recorded');
    mem.topic = 'cash';
    mem.lastTool = 'get_cash_projection';
    return done(
      `Week to ${shortDate(now)} vs ${shortDate(prev)}:\n• Banked (UTR): ${dl(a.banked_inr, b.banked_inr)}\n• Confirmed cash: ${dl(a.confirmed_cash_inr, b.confirmed_cash_inr)}\n• Confirmed deals: ${fa.confirmed_opportunities} → ${fb.confirmed_opportunities}\n• Stalled deals: ${sa.count} → ${sb.count}\n• Projected pre-fest banked: ${dl(a.projected_prefest_banked_inr, b.projected_prefest_banked_inr)}` +
        evidence(ctx, now, 'projection rows tagged ASSUMPTION'),
    );
  }

  // 11. Leading signals / gates
  if (/\b(signals?|gates?|scorecard|thresholds?|bands?|leading|kpis?|ideas?|bets?|E[1-5])\b/i.test(q) || /\bwhich .* (failing|red|behind)\b/i.test(q)) {
    const r = call('get_signals', { as_of: asOf }, ctx, calls);
    mem.lastTool = 'get_signals';
    mem.lastArgs = { as_of: asOf };
    mem.topic = 'signals';
    if (r.not_in_data) return done(`Not in data: ${(r.data as { answer: string }).answer}`);
    return done(fmtSignals(r) + evidence(ctx, asOf, 'bands from the v6 strategy') + citeLine(r.cite), { followups: ['Why?', 'What should we do?'] });
  }

  // 12. Stalled list
  if (/\b(stall\w*|stale|stuck|zombie|not moving|no movement|slipping|blocked)\b/i.test(q)) {
    const r = call('list_stalled_deals', { as_of: asOf }, ctx, calls);
    mem.lastTool = 'list_stalled_deals';
    mem.lastArgs = { as_of: asOf };
    mem.topic = 'stalled';
    const d = r.data as { count: number; total_proposed_value_inr: number; deals: Array<Record<string, unknown>>; as_of: string };
    mem.lastDealIds = d.deals.map((x) => String(x.id));
    if (d.deals[0]) mem.lastDealId = String(d.deals[0].id);
    return done(
      `${d.count} stalled deals worth ${lakh(d.total_proposed_value_inr)} as of ${shortDate(d.as_of)} (negotiating >10 days, or no stage move for >14 days).\n` +
        d.deals
          .slice(0, 8)
          .map((x) => `• ${x.id} ${x.brand} — ${STAGE_LABEL[String(x.stage)]}, ${x.days_in_stage} d, ${lakh(Number(x.proposed_value_inr))}${x.recorded_stall_reason ? ` (recorded: ${String(x.recorded_stall_reason).replace(/_/g, ' ')})` : ''}`)
          .join('\n') +
        (d.deals.length > 8 ? `\n• … ${d.deals.length - 8} more` : '') +
        (d.deals[0] ? `\nAsk "why?" for the cause of each, or "why is ${d.deals[0].id} stuck?" for one deal.` : '') +
        evidence(ctx, asOf) +
        citeLine(r.cite),
      { followups: d.deals[0] ? ['Why?', `Why is ${d.deals[0].id} stuck?`] : [] },
    );
  }

  // 13. Cash / projection
  if (/\b(cash|bank\w*|collect\w*|projection|project\w*|forecast|invoice\w*|receipts?|pre-?fest|master line|plan line|band|money)\b/i.test(q) && !/\bchannels?\b|\bcampaigns?\b/i.test(q)) {
    const r = call('get_cash_projection', { as_of: asOf }, ctx, calls);
    mem.lastTool = 'get_cash_projection';
    mem.lastArgs = { as_of: asOf };
    mem.topic = 'cash';
    const band = (r.data as { band_vs_master_line: { band: Band } | string }).band_vs_master_line;
    if (typeof band === 'object') mem.recommendation = { title: `Collections sprint: chase invoices due before T and receipts without a UTR`, deadline_days: 2 };
    return done(fmtCash(r) + evidence(ctx, asOf, 'projection rows tagged per line') + citeLine(r.cite), { followups: ['Why?', 'What should we do?', 'What if we collect ₹2L by T−4?'] });
  }

  // 14. Channels (industry / owner breakdowns go to the funnel)
  if (!/\bindustr|\bper owner|\bby owner|\bcloser|\bwho\b/.test(l) && /\b(channels?|campaigns?|warm|cold|referrals?|intro\w*|linkedin|email|inbound|sources?|origins?|what works|works best|win rates?)\b/i.test(q)) {
    const r = call('get_channel_performance', { as_of: asOf, origin }, ctx, calls);
    mem.lastTool = 'get_channel_performance';
    mem.lastArgs = { as_of: asOf, origin };
    mem.topic = 'channels';
    return done(fmtChannels(r, origin) + evidence(ctx, asOf, 'attribution is observational, not causal') + citeLine(r.cite));
  }

  // 15a. "How is Riya doing?" → owner leaderboard
  if (owner && /\b(doing|perform\w*|how is|how's|track record|conversion)\b/i.test(q)) {
    const r = call('get_funnel', { as_of: asOf, by: 'owner' }, ctx, calls);
    mem.lastTool = 'get_funnel';
    mem.lastArgs = { as_of: asOf, by: 'owner' };
    mem.topic = 'funnel';
    const g = (r.data as { groups: Array<{ key: string; brands: number; meeting_held: number; confirmed: number; confirmed_cash: number; win_rate_of_meetings: number | null }> }).groups;
    const me = g.find((x) => x.key.toLowerCase().startsWith(owner.toLowerCase()));
    const rank = [...g].sort((a, b) => b.confirmed_cash - a.confirmed_cash).findIndex((x) => x === me) + 1;
    if (me)
      return done(
        `${me.key}: ${me.confirmed} of ${me.meeting_held} met brands confirmed (${me.win_rate_of_meetings === null ? '—' : pct(me.win_rate_of_meetings)}), confirmed cash ${lakh(me.confirmed_cash)}, ${me.brands} brands owned; #${rank} of ${g.length} owners by confirmed cash.\n` +
          [...g].sort((a, b) => b.confirmed_cash - a.confirmed_cash).map((x) => `• ${x.key}: cash ${lakh(x.confirmed_cash)}, ${x.confirmed}/${x.meeting_held} met confirmed`).join('\n') +
          evidence(ctx, asOf) +
          citeLine(r.cite),
        { followups: [`Open deals owned by ${owner}`] },
      );
  }

  // 15. Pipeline
  const stage = parseStage(q);
  if (/\b(pipeline|open deals?|deals?|negotiat\w*|proposal\w*|prospect\w*|biggest|largest|top|average|avg|mean)\b/i.test(q) || (owner && !/funnel|closer|best/.test(l))) {
    const args: Record<string, unknown> = { as_of: asOf, owner, origin, stage: stage && stage !== 'partner_confirmed' ? stage : /\bconfirmed|signed|won\b/.test(l) ? 'partner_confirmed' : 'open' };
    const mv = parseMoney(q);
    if (mv && /\b(over|above|more than|at least|>)\b/.test(l)) args.min_value = mv;
    const w = q.match(/\bW[123]\b/);
    if (w) args.window = w[0];
    const r = call('get_pipeline', args, ctx, calls);
    mem.lastTool = 'get_pipeline';
    mem.lastArgs = args;
    mem.topic = 'pipeline';
    const d = r.data as { count: number; total_proposed_value_inr: number; deals: Array<Record<string, unknown>> };
    if (d.deals[0]) mem.lastDealId = String(d.deals[0].id);
    return done(fmtPipeline(r, args) + evidence(ctx, asOf) + citeLine(r.cite));
  }

  // 16. Funnel, targets and owner leaderboard
  const byOwner = /\b(closer|closers|owner|owners|by person|per person|who (is|are) (our )?(best|top)|leaderboard|best performer|top performer)\b/.test(l);
  if (byOwner || /\b(funnel|leak\w*|drop\w*|industr\w*|convert\w*|conversion|contacted|engaged|meetings?|met|qualified|confirmed|target|goal|how many|signed|partners?|brands?)\b/i.test(q)) {
    const by = /\bindustr/.test(l) ? 'industry' : byOwner ? 'owner' : undefined;
    const r = call('get_funnel', { as_of: asOf, by }, ctx, calls);
    mem.lastTool = 'get_funnel';
    mem.lastArgs = { as_of: asOf, by };
    mem.topic = 'funnel';
    return done(fmtFunnel(r) + evidence(ctx, asOf, 'brands, not attempts') + citeLine(r.cite));
  }

  // 17. Follow-ups that only change a parameter ("and on 14 Mar?", "only cold", "what about Riya?")
  if (mem.lastTool && !['not_in_data', 'create_task', 'what_if', 'lookup_brand', 'get_timeline'].includes(mem.lastTool) && (asOf || origin || owner || stage || /^(and|what about|how about|only|now)\b/i.test(l))) {
    const args = { ...(mem.lastArgs ?? {}), ...(asOf ? { as_of: asOf } : {}), ...(origin ? { origin } : {}), ...(owner ? { owner } : {}), ...(stage && mem.lastTool === 'get_pipeline' ? { stage } : {}) };
    const r = call(mem.lastTool, args, ctx, calls);
    mem.lastArgs = args;
    const fmt = {
      get_funnel: fmtFunnel,
      get_channel_performance: (x: ToolResult) => fmtChannels(x, origin),
      get_pipeline: (x: ToolResult) => fmtPipeline(x, args),
      get_cash_projection: fmtCash,
      get_signals: fmtSignals,
      list_stalled_deals: (x: ToolResult) => `${(x.data as { count: number }).count} stalled deals worth ${lakh((x.data as { total_proposed_value_inr: number }).total_proposed_value_inr)}.`,
    } as Record<string, (x: ToolResult) => string>;
    return done((fmt[mem.lastTool]?.(r) ?? JSON.stringify(r.data).slice(0, 400)) + evidence(ctx, (args as { as_of?: string }).as_of) + citeLine(r.cite));
  }

  return done(`I don't have a tool that answers that in offline mode, so I won't guess. I can help with your day, money owed, drafts, pitch plans, objections, quiet or stuck deals, renewals, targets, deliverables, cash, signals and what-ifs. Try:\n• ${STARTERS.join('\n• ')}`, {
    followups: ["We're behind on cash: what now?", 'Which deals are stalled?'],
  });
}

type Done = (text: string, extra?: Partial<OfflineAnswer>) => OfflineAnswer;

interface CashData {
  as_of: string;
  payments_recorded: boolean;
  banked_inr: number | string;
  received_without_utr_inr: number | string;
  projected_prefest_banked_inr: number;
  banked_goal_inr: number | null;
  band_vs_master_line: { band: Band; ratio: number; plan_inr: number } | string;
}
interface Stalled {
  count: number;
  total_proposed_value_inr: number;
  deals: Array<{ id: string; brand: string; proposed_value_inr: number; stage: string; days_in_stage: number; owner: string; recorded_stall_reason: string | null }>;
}
interface SignalsData {
  signals: Array<{ idea: string; signal: string; reading: string; status: string; band: Band; plan: string; action: string; decision_week: number }>;
}

/** Detect → diagnose → recommend → propose (spec §2.6). */
function behindChain(q: string, ctx: ToolContext, calls: ToolCallLog[], mem: RouterMemory, asOf: string | undefined, done: Done): OfflineAnswer {
  const sig = call('get_signals', { as_of: asOf }, ctx, calls);
  const cash = call('get_cash_projection', { as_of: asOf }, ctx, calls);
  const tl = call('get_timeline', { as_of: asOf }, ctx, calls).data as { days_to_fest: number; t_label: string; fest_date: string };
  const st = call('list_stalled_deals', { as_of: asOf }, ctx, calls).data as Stalled;
  const c = cash.data as CashData;
  const top = [...st.deals].sort((a, b) => b.proposed_value_inr - a.proposed_value_inr).slice(0, 3);
  const diags = top.map((d) => call('diagnose_stall_and_prescribe_pivot', { deal_id: d.id, as_of: asOf }, ctx, calls).data as Diagnosis);
  const band = typeof c.band_vs_master_line === 'object' ? c.band_vs_master_line : null;
  const failing = sig.not_in_data ? [] : (sig.data as SignalsData).signals.filter((s) => s.band === 'Change' || s.band === 'Stop');

  let verdict: string;
  if (band && typeof c.banked_inr === 'number') {
    const behind = band.band === 'Change' || band.band === 'Stop';
    verdict = `${behind ? 'Behind plan' : band.band === 'Hold' ? 'Roughly on track' : 'Ahead of plan'}: ${lakh(c.banked_inr)} banked vs ${lakh(band.plan_inr)} on the plan line today (${pct(band.ratio)}, ${band.band} band${behind ? `, gap ${lakh(band.plan_inr - c.banked_inr)}` : ''}). ${tl.days_to_fest} days to the fest (${tl.t_label}).`;
  } else {
    verdict = `Banked cash isn't recorded in ${ctx.ds.label}, so I can't say whether you're behind the plan line.${tl.days_to_fest > 0 ? ` ${tl.days_to_fest} days to the fest.` : ''}`;
  }
  const lines: string[] = [verdict];
  lines.push(`• Projected pre-fest banked ${lakh(c.projected_prefest_banked_inr)}${c.banked_goal_inr ? ` vs goal ${lakh(c.banked_goal_inr)}` : ' (estimate)'} [ASSUMPTION-weighted].`);
  if (typeof c.received_without_utr_inr === 'number' && c.received_without_utr_inr > 0) lines.push(`• ${lakh(c.received_without_utr_inr)} received but not counted: no UTR recorded yet.`);
  if (failing.length) lines.push(`• Signals in Change/Stop: ${failing.map((s) => `${s.idea} ${s.signal} ${s.reading} vs ${s.plan}`).join('; ')}.`);
  lines.push(`• ${st.count} stalled deals hold ${lakh(st.total_proposed_value_inr)}.`);
  if (diags.length) {
    lines.push('\nWhy (largest stalled deals):');
    for (const d of diags) lines.push(`• ${d.opportunity_id} ${d.brand_name}, ${lakh(d.proposed_value_inr)}, ${d.owner_name}: ${d.cause_label} (${d.basis === 'recorded' ? 'recorded' : 'HEURISTIC'}) → ${d.pivot}`);
  }
  lines.push('\nRecommendation:');
  if (band) lines.push(`• ${band.band} band action: ${BAND_ACTIONS[band.band]}`);
  if (typeof c.received_without_utr_inr === 'number' && c.received_without_utr_inr > 0) lines.push(`• Get UTRs for the ${lakh(c.received_without_utr_inr)} already received: the fastest way to lift banked cash.`);
  if (diags[0]) lines.push(`• Unblock ${diags[0].opportunity_id} first: ${diags[0].suggested_task.title}.`);
  for (const s of failing.slice(0, 2)) lines.push(`• ${s.idea}: ${s.action}`);

  mem.topic = 'behind';
  mem.lastTool = 'get_cash_projection';
  mem.lastArgs = { as_of: asOf };
  mem.lastDealIds = diags.map((d) => d.opportunity_id);
  if (diags[0]) mem.lastDealId = diags[0].opportunity_id;
  let proposal: TaskProposal | undefined;
  if (diags[0]) {
    const t = diags[0].suggested_task;
    mem.recommendation = { title: t.title, owner: t.owner, deal_id: diags[0].opportunity_id, deadline_days: t.deadline_days };
    proposal = call('create_task', { title: t.title, owner: t.owner, deadline: addDays(ctx.asOf, t.deadline_days), deal_id: diags[0].opportunity_id }, ctx, calls).proposal;
    lines.push(`\nProposed task (not saved until you press Confirm): "${t.title}" · ${t.owner} · due ${shortDate(addDays(ctx.asOf, t.deadline_days))}.`);
  }
  void q;
  return done(lines.join('\n') + evidence(ctx, asOf, 'stall causes marked recorded/HEURISTIC') + citeLine(calls.flatMap((x) => x.result.cite)), {
    proposal,
    followups: ['Why?', 'What if we collect ₹2L by T−4?', ...(diags[1] ? [`Create a task for ${diags[1].opportunity_id}`] : [])],
  });
}

/** "Why?" after a cash / signals / stalled answer: causes per stalled deal + failing signals. */
function cashWhy(ctx: ToolContext, calls: ToolCallLog[], mem: RouterMemory, asOf: string | undefined, done: Done, recommend = false): OfflineAnswer {
  if (recommend) return cashDo(ctx, calls, mem, asOf, done);
  const cash = call('get_cash_projection', { as_of: asOf }, ctx, calls).data as CashData;
  const sig = call('get_signals', { as_of: asOf }, ctx, calls);
  const st = call('list_stalled_deals', { as_of: asOf }, ctx, calls).data as Stalled;
  const diags = st.deals.map((d) => call('diagnose_stall_and_prescribe_pivot', { deal_id: d.id, as_of: asOf }, ctx, calls).data as Diagnosis);
  const failing = sig.not_in_data ? [] : (sig.data as SignalsData).signals.filter((s) => s.band === 'Change' || s.band === 'Stop');
  const lines: string[] = [];
  const parts: string[] = [];
  if (typeof cash.received_without_utr_inr === 'number' && cash.received_without_utr_inr > 0) parts.push(`${lakh(cash.received_without_utr_inr)} has arrived without a UTR, so it doesn't count as banked`);
  parts.push(`${st.count} stalled deals hold ${lakh(st.total_proposed_value_inr)}`);
  if (failing.length) parts.push(`${failing.length} leading signal${failing.length > 1 ? 's are' : ' is'} in Change/Stop`);
  lines.push(`Main reasons: ${parts.join('; ')}.`);
  for (const s of failing) lines.push(`• ${s.idea} ${s.signal}: ${s.reading} vs plan ${s.plan} → ${s.band}.`);
  lines.push('Stalled deals and causes:');
  for (const d of diags) lines.push(`• ${d.opportunity_id} ${d.brand_name}, ${lakh(d.proposed_value_inr)}, ${STAGE_LABEL[d.stage]} ${d.days_in_stage} d: ${d.cause_label} (${d.basis === 'recorded' ? 'recorded' : 'HEURISTIC'})`);
  mem.topic = 'behind';
  mem.lastDealIds = diags.map((d) => d.opportunity_id);
  const top = [...diags].sort((a, b) => b.proposed_value_inr - a.proposed_value_inr)[0];
  if (top) {
    mem.lastDealId = top.opportunity_id;
    mem.recommendation = { title: top.suggested_task.title, owner: top.suggested_task.owner, deal_id: top.opportunity_id, deadline_days: top.suggested_task.deadline_days };
  }
  return done(lines.join('\n') + evidence(ctx, asOf, 'causes marked recorded/HEURISTIC') + citeLine(calls.flatMap((x) => x.result.cite)), { followups: ['What should we do?', ...(top ? [`Why is ${top.opportunity_id} stuck?`] : [])] });
}

/** "What should we do?" after a cash answer: band action + pivots for the largest stalled deals + a proposed task. */
function cashDo(ctx: ToolContext, calls: ToolCallLog[], mem: RouterMemory, asOf: string | undefined, done: Done): OfflineAnswer {
  const cash = call('get_cash_projection', { as_of: asOf }, ctx, calls).data as CashData;
  const st = call('list_stalled_deals', { as_of: asOf }, ctx, calls).data as Stalled;
  const top = [...st.deals].sort((a, b) => b.proposed_value_inr - a.proposed_value_inr).slice(0, 3);
  const diags = top.map((d) => call('diagnose_stall_and_prescribe_pivot', { deal_id: d.id, as_of: asOf }, ctx, calls).data as Diagnosis);
  const band = typeof cash.band_vs_master_line === 'object' ? cash.band_vs_master_line : null;
  const lines: string[] = [];
  lines.push(band ? `Do this now (${band.band} band): ${BAND_ACTIONS[band.band]}` : 'Do this now:');
  let n = 1;
  if (typeof cash.received_without_utr_inr === 'number' && cash.received_without_utr_inr > 0) lines.push(`${n++}. Get UTRs for the ${lakh(cash.received_without_utr_inr)} already received; it counts as banked the day the UTR is logged.`);
  for (const d of diags) lines.push(`${n++}. ${d.opportunity_id} ${d.brand_name} (${lakh(d.proposed_value_inr)}, ${d.owner_name}): ${d.pivot}`);
  let proposal: TaskProposal | undefined;
  if (diags[0]) {
    const t = diags[0].suggested_task;
    mem.recommendation = { title: t.title, owner: t.owner, deal_id: diags[0].opportunity_id, deadline_days: t.deadline_days };
    mem.lastDealId = diags[0].opportunity_id;
    proposal = call('create_task', { title: t.title, owner: t.owner, deadline: addDays(ctx.asOf, t.deadline_days), deal_id: diags[0].opportunity_id }, ctx, calls).proposal;
    lines.push(`\nProposed task (not saved until you press Confirm): "${t.title}" · ${t.owner} · due ${shortDate(addDays(ctx.asOf, t.deadline_days))}.`);
  }
  mem.topic = 'behind';
  mem.lastDealIds = diags.map((d) => d.opportunity_id);
  return done(lines.join('\n') + evidence(ctx, asOf, 'pivots from the stall playbook') + citeLine(calls.flatMap((x) => x.result.cite)), {
    proposal,
    followups: [...diags.slice(1).map((d) => `Create a task for ${d.opportunity_id}`), 'What if we collect ₹2L by T−4?'],
  });
}

function whatIf(q: string, l: string, ctx: ToolContext, calls: ToolCallLog[], mem: RouterMemory, asOf: string | undefined, dealId: string | undefined, done: Done): OfflineAnswer {
  const ids = [...new Set((q.match(/\bO\d{3}\b/gi) ?? []).map((x) => x.toUpperCase()))];
  if (!ids.length && dealId) ids.push(dealId);
  if (!ids.length && mem.lastDealId && /\b(it|that|this)\b/.test(l)) ids.push(mem.lastDealId);
  const args: Record<string, unknown> = { as_of: asOf };
  const assumptions: Record<string, number> = {};
  const collect = q.match(/\b(collect\w*|bank\w*|receiv\w*|get)\s+(₹?\s*[\d.,]+\s*(?:cr|crore|l|lakhs?|k)?)\s*(?:more\s+)?(?:by|before|until|at)\s+(T\s*[−–-]\s*\d+(?:\.\d+)?|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2}|the fest|fest)/i);
  if (collect) {
    args.collect_inr = parseMoney(collect[2]) ?? undefined;
    const by = collect[3];
    args.by_date = /^T/i.test(by) ? by.replace(/\s+/g, '') : /fest/i.test(by) ? 'T-0' : parseDate(by, ctx.asOf.slice(0, 4));
  }
  const share = l.match(/pre-?fest share (?:of |to |at |is )?(\d+(?:\.\d+)?)\s*%/);
  if (share) assumptions.prefest_share_normal = Number(share[1]) / 100;
  const adv = l.match(/(\d+(?:\.\d+)?)\s*%\s*(?:of\s+)?(?:the\s+)?(?:proposals?|deals?|sponsors?|brands?)?\s*(?:accept|take|agree to|sign up for)\w*\s+(?:the\s+|an?\s+)?(?:50%\s+)?advance/) ?? l.match(/advance (?:acceptance|uptake|accept\w* rate)\s*(?:of |to |at |is )?(\d+(?:\.\d+)?)\s*%/);
  if (adv) assumptions.advance_accept_rate = Number(adv[1]) / 100;
  const slot = l.match(/slots?\s*(?:fill\w*|sell\w*|sold)?\s*(?:rate\s*)?(?:of |to |at |is )?(\d+(?:\.\d+)?)\s*%/) ?? l.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(?:the\s*)?slots/);
  if (slot) assumptions.slot_fill = Number(slot[1]) / 100;
  const warmWin = l.match(/warm win rate (?:of |to |at |is )?(\d+(?:\.\d+)?)\s*%/);
  if (warmWin) assumptions.win_rate_warm = Number(warmWin[1]) / 100;
  const stage = parseStage(q) ?? 'partner_confirmed';
  const value = parseMoney(q.replace(/\bO\d{3}\b/gi, ''));
  const paid = /\b(pays?|paid|banks?|received)\b/.test(l) && ctx.ds.payments_recorded;
  const changes = collect ? [] : ids.map((id) => ({ deal_id: id, ...(paid ? { received_inr: value ?? undefined, utr_recorded: true } : { stage, ...(value ? { value_inr: value } : {}) }) }));
  if (!changes.length && !Object.keys(assumptions).length && !args.collect_inr)
    return done('Tell me what to change, e.g. "what if we collect ₹2L by T−4?", "what if O107 and O132 close?", "what if 50% of proposals accept the advance?" or "what if the pre-fest share is 30%?".');
  if (args.collect_inr && !ctx.ds.payments_recorded) {
    const r = call('not_in_data', { field: 'banked cash / receipts (needed for a collection what-if)' }, ctx, calls);
    void r;
    mem.topic = undefined;
    return done(`Not in data: ${ctx.ds.label} has no receipts or banked cash, so a "collect ₹X by a date" scenario has nothing to start from. Switch to the 2026 dataset, or ask a deal-level what-if such as "what if O053 closes?".`);
  }
  args.changes = changes;
  args.assumptions = assumptions;
  const r = call('what_if', args, ctx, calls);
  const d = r.data as {
    before: Record<string, number>;
    after: Record<string, number>;
    delta: Record<string, number>;
    warnings: string[];
    collection: null | { collect_inr: number; by_date: string; weeks_to_fest_at_by: number; plan_line_at_by_inr: number; banked_now_inr: number; banked_at_by_inr: number; ratio_at_by: number | null; band_at_by: Band | null; band_now: Band | null; sourced_from: Array<{ from: string; inr: number; already_expected: string }>; assumption: string };
  };
  if (ids[0]) mem.lastDealId = ids[0];
  mem.lastTool = 'what_if';
  mem.topic = 'what_if';
  const lines: string[] = [];
  const c = d.collection;
  if (c) {
    lines.push(
      `What-if (not saved): collecting ${lakh(c.collect_inr)} more by ${shortDate(c.by_date)} (T−${Math.round(c.weeks_to_fest_at_by)} wk) would put banked at ${lakh(c.banked_at_by_inr)} vs ${lakh(c.plan_line_at_by_inr)} on the plan line then → ${c.ratio_at_by === null ? '—' : pct(c.ratio_at_by)}, ${c.band_at_by ?? '—'} band (today: ${c.band_now ?? '—'}).`,
    );
    lines.push(`• Projected pre-fest banked ${lakh(d.before.projected_prefest_banked_inr)} → ${lakh(d.after.projected_prefest_banked_inr)} (${signed(d.delta.projected_prefest_banked_inr)}); it rises by less than ${lakh(c.collect_inr)} because part of that money was already expected.`);
    lines.push(`• Assumed source: ${c.sourced_from.map((s) => `${lakh(s.inr)} ${s.from} (already ${s.already_expected} expected)`).join('; ')}.`);
    lines.push(`• ${c.assumption}`);
    if (c.band_at_by && (c.band_at_by === 'Change' || c.band_at_by === 'Stop')) lines.push(`Recommendation: ${lakh(c.collect_inr)} isn't enough to leave the ${c.band_at_by} band; ${BAND_ACTIONS[c.band_at_by]}`);
    else if (c.band_at_by) lines.push(`Recommendation: that would reach ${c.band_at_by}; make it the collections target for the week.`);
  } else {
    const desc = [
      ...changes.map((ch) => `${ch.deal_id} → ${'received_inr' in ch ? `receives ${inr(ch.received_inr as number)} with UTR` : STAGE_LABEL[(ch as { stage: string }).stage]}`),
      ...(assumptions.prefest_share_normal !== undefined ? [`pre-fest share ${pct(assumptions.prefest_share_normal)}`] : []),
      ...(assumptions.advance_accept_rate !== undefined ? [`${pct(assumptions.advance_accept_rate)} of deals without an advance accept the 50% advance`] : []),
      ...(assumptions.slot_fill !== undefined ? [`slot fill ${pct(assumptions.slot_fill)}`] : []),
      ...(assumptions.win_rate_warm !== undefined ? [`warm win rate ${pct(assumptions.win_rate_warm)}`] : []),
    ];
    lines.push(`What-if (not saved): ${desc.join(', ')}.`);
    lines.push(`• Projected pre-fest banked ${lakh(d.before.projected_prefest_banked_inr)} → ${lakh(d.after.projected_prefest_banked_inr)} (${signed(d.delta.projected_prefest_banked_inr)})`);
    lines.push(`• Confirmed cash ${lakh(d.before.confirmed_cash_inr)} → ${lakh(d.after.confirmed_cash_inr)} (${signed(d.delta.confirmed_cash_inr)})`);
    lines.push(`• Confirmed value ${lakh(d.before.confirmed_value_inr)} → ${lakh(d.after.confirmed_value_inr)}`);
  }
  if (d.warnings.length) lines.push(`• Warnings: ${d.warnings.join('; ')}`);
  return done(lines.join('\n') + evidence(ctx, asOf, 'scenario inputs are ASSUMPTIONS') + citeLine(r.cite));
}

// ---------- formatters ----------
function signed(n: number) {
  return `${n >= 0 ? '+' : '−'}${lakh(Math.abs(n))}`;
}

function fmtNotInData(r: ToolResult): string {
  const d = r.data as { answer: string; closest_available: string | null; not_recorded: string[] };
  return `Not in data: ${d.answer}${d.closest_available ? `\n${d.closest_available}` : ''}\nNot recorded here: ${d.not_recorded.join('; ')}.`;
}

function fmtSignals(r: ToolResult): string {
  if (r.not_in_data) return `Not in data: ${(r.data as { answer: string }).answer}`;
  const d = r.data as { as_of: string } & SignalsData;
  const bad = d.signals.filter((x) => x.band === 'Change' || x.band === 'Stop');
  const head = bad.length ? `${bad.length} of 6 leading signals are failing (Change/Stop): ${bad.map((x) => `${x.idea} ${x.signal}`).join(', ')}.` : 'No leading signal is in Change or Stop.';
  return `${head}\nAll six as of ${shortDate(d.as_of)}:\n` + d.signals.map((x) => `• ${x.idea} ${x.signal} (decided in Wk ${x.decision_week}): ${x.reading} vs plan ${x.plan} → ${x.status}. ${x.action}`).join('\n');
}

function fmtFunnel(r: ToolResult): string {
  const d = r.data as {
    as_of: string;
    funnel: Record<string, number>;
    brands_total: number;
    confirmed_opportunities: number;
    target_in_force: { version: string; confirmed_partnerships_goal: number; qualified_brands_goal: number } | null;
    confirmed_value_inr: number;
    confirmed_cash_inr: number;
    in_kind_inr: number;
    groups: Array<{ key: string; brands: number; meeting_held: number; confirmed: number; confirmed_cash: number; win_rate_of_meetings: number | null }>;
  };
  const f = d.funnel;
  const steps: Array<[string, number]> = [
    ['contacted', f.contacted],
    ['engaged', f.engaged],
    ['met', f.met],
    ['qualified', f.qualified],
    ['proposal', f.proposal],
    ['confirmed', f.confirmed_brands],
  ];
  let worst: { from: string; to: string; rate: number } | null = null;
  for (let i = 1; i < steps.length; i++) {
    const [a, na] = steps[i - 1];
    const [b, nb] = steps[i];
    if (!na || nb > na) continue;
    const rate = nb / na;
    if (!worst || rate < worst.rate) worst = { from: a, to: b, rate };
  }
  let t = worst ? `Biggest leak: ${worst.from} → ${worst.to}, only ${pct(worst.rate)} move on.\n` : '';
  t +=
    `As of ${shortDate(d.as_of)}: ${f.contacted} contacted → ${f.engaged} engaged → ${f.met} met → ${f.qualified} qualified → ${f.proposal} proposal → ${f.confirmed_brands} confirmed brands (${d.brands_total} brands targeted).` +
    (f.proposal > f.qualified ? `\n• ${f.proposal - f.qualified} brands got a proposal without a logged qualification, so "proposal" exceeds "qualified".` : '') +
    `\n• ${d.confirmed_opportunities} confirmed opportunities: value ${lakh(d.confirmed_value_inr)}, of which cash ${lakh(d.confirmed_cash_inr)} and in-kind ${lakh(d.in_kind_inr)}.`;
  if (d.target_in_force)
    t += `\n• Target in force: "${d.target_in_force.version}" — ${d.target_in_force.confirmed_partnerships_goal} confirmed partnerships (actual ${d.confirmed_opportunities}), ${d.target_in_force.qualified_brands_goal} qualified brands (actual ${f.qualified}).`;
  if (d.groups.length)
    t +=
      '\nRanked by meeting → confirmed conversion:\n' +
      [...d.groups]
        .sort((a, b) => (b.win_rate_of_meetings ?? -1) - (a.win_rate_of_meetings ?? -1) || b.confirmed_cash - a.confirmed_cash)
        .map((g) => `• ${g.key}: ${g.confirmed} of ${g.meeting_held} met confirmed (${g.win_rate_of_meetings === null ? '—' : pct(g.win_rate_of_meetings)}), ${g.brands} brands, cash ${lakh(g.confirmed_cash)}`)
        .join('\n');
  return t;
}

function fmtChannels(r: ToolResult, origin?: string): string {
  const d = r.data as {
    as_of: string;
    campaigns: Array<{ sponsor_campaign_id: string; campaign_name: string; channel: string; attempts: number; opps: number; confirmed: number; lost: number; open: number; win_rate: number | null; confirmed_cash: number; open_value: number }>;
    warm_vs_cold: Record<'warm' | 'cold', { opps: number; confirmed: number; open: number; confirmed_cash_inr: number; open_value_inr: number }>;
  };
  const w = d.warm_vs_cold.warm,
    c = d.warm_vs_cold.cold;
  const best = [...d.campaigns].sort((a, b) => b.confirmed_cash - a.confirmed_cash)[0];
  const head =
    origin === 'cold'
      ? `Cold-origin deals as of ${shortDate(d.as_of)}: ${c.confirmed} of ${c.opps} confirmed, ${c.open} still open (${lakh(c.open_value_inr)}).`
      : origin === 'warm'
        ? `Warm-origin deals as of ${shortDate(d.as_of)}: ${w.confirmed} of ${w.opps} confirmed, confirmed cash ${lakh(w.confirmed_cash_inr)}.`
        : `${best ? `Best channel by cash: ${best.campaign_name} (${lakh(best.confirmed_cash)}). ` : ''}Warm-origin ${w.confirmed}/${w.opps} confirmed (cash ${lakh(w.confirmed_cash_inr)}); cold-origin ${c.confirmed}/${c.opps} confirmed (cash ${lakh(c.confirmed_cash_inr)}), as of ${shortDate(d.as_of)}.`;
  return (
    head +
    '\n' +
    d.campaigns
      .map((x) => `• ${x.campaign_name} [${x.sponsor_campaign_id}, ${x.channel}]: ${x.attempts} attempts, ${x.opps} opps, ${x.confirmed} won / ${x.lost} lost / ${x.open} open, win rate ${x.win_rate === null ? '—' : pct(x.win_rate)}, cash ${lakh(x.confirmed_cash)}`)
      .join('\n')
  );
}

function fmtPipeline(r: ToolResult, args: Record<string, unknown>): string {
  const d = r.data as { as_of: string; count: number; total_proposed_value_inr: number; deals: Array<Record<string, unknown>> };
  const label = [args.stage && args.stage !== 'open' ? STAGE_LABEL[String(args.stage)] : 'Open', args.origin ? `${args.origin}-origin` : '', 'deals', args.owner ? `owned by ${args.owner}` : '', args.window ? `in ${args.window}` : '']
    .filter(Boolean)
    .join(' ');
  return (
    `${label} as of ${shortDate(d.as_of)}: ${d.count} worth ${lakh(d.total_proposed_value_inr)}${d.count ? `, average ${lakh(d.total_proposed_value_inr / d.count)} per deal` : ''}.\n` +
    d.deals
      .slice(0, 8)
      .map((x) => `• ${x.id} ${x.brand} — ${STAGE_LABEL[String(x.stage)]}, ${lakh(Number(x.proposed_value_inr))}, ${x.owner}, ${x.days_in_stage} d in stage, ${x.warm ? 'warm' : 'cold'}`)
      .join('\n') +
    (d.deals.length > 8 ? `\n• … ${d.deals.length - 8} more` : '')
  );
}

function fmtCash(r: ToolResult): string {
  const d = r.data as Record<string, unknown> & { components: Array<{ label: string; basis_inr: number; factor: string; expected_inr: number; tag: string }> };
  const rec = d.payments_recorded as boolean;
  const band = d.band_vs_master_line as { band: Band; ratio: number; plan_inr: number } | string;
  let t = '';
  if (typeof band === 'object') {
    const behind = band.band === 'Change' || band.band === 'Stop';
    t += `${behind ? 'Behind plan' : band.band === 'Hold' ? 'Roughly on plan' : 'Ahead of plan'}: ${lakh(d.banked_inr as number)} banked is ${pct(band.ratio)} of the ${lakh(band.plan_inr)} plan line → ${band.band}.\n`;
  } else if (!rec) t += `Banked cash isn't recorded in this dataset; the figures below are commitments and an estimate.\n`;
  t += `As of ${shortDate(d.as_of as string)}: confirmed value ${lakh(d.confirmed_value_inr as number)} → confirmed cash ${lakh(d.confirmed_cash_inr as number)}`;
  t += rec ? ` → invoiced ${lakh(d.invoiced_inr as number)} → banked ${lakh(d.banked_inr as number)} (UTR only; ${lakh(d.received_without_utr_inr as number)} received without UTR is not counted).` : '. Invoices, receipts and banked cash are not recorded in this dataset.';
  t += `\n• Projected pre-fest banked: ${lakh(d.projected_prefest_banked_inr as number)}${rec ? ` vs goal ${lakh(d.banked_goal_inr as number)}` : ' (estimate, not banked)'}:`;
  t += '\n' + d.components.map((c) => `   – ${c.label}: ${lakh(c.basis_inr)} ${c.factor} = ${lakh(c.expected_inr)} [${c.tag}]`).join('\n');
  if (typeof band === 'object') t += `\nRecommendation (${band.band} band): ${BAND_ACTIONS[band.band]}`;
  return t;
}

function fmtDiagnosis(d: Diagnosis): string {
  return (
    `${d.opportunity_id} ${d.brand_name}: ${STAGE_LABEL[d.stage]} for ${d.days_in_stage} d, ${lakh(d.proposed_value_inr)}, owner ${d.owner_name}. ${d.stalled ? `Stalled (${d.stall_rule}).` : `Not stalled (${d.stall_rule}).`}\n` +
    `Root cause: ${d.cause_label} — ${d.basis === 'recorded' ? 'recorded stall_reason' : 'HEURISTIC (not a recorded field)'}.\n` +
    d.evidence.map((e) => `• ${e}`).join('\n') +
    `\nPivot: ${d.pivot}\n` +
    d.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n') +
    `\nSay "create a task for that" to propose the follow-up.`
  );
}
