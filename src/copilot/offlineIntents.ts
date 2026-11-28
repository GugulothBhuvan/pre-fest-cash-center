// Offline answers for the team's everyday questions: drafts, pitch plans, objections, money owed,
// "my day", quiet deals, deliverables, last season, targets, and requests to edit deals.
// Facts come from the same deterministic tools the LLM uses; advice comes from the playbook and is tagged.
import { lakh, pct, shortDate, STAGE_LABEL } from '../lib/format';
import { snapshot } from '../engine/engine';
import type { Band } from '../config/thresholds';
import { MESSAGES, OBJECTIONS, PERSONAS, SEASON_PLAN, type PersonaKey } from './playbook';
import { runTool, type PayRow, type ToolContext, type ToolName, type ToolResult } from './tools';
import type { ToolCallLog } from './online';
import type { OfflineAnswer, RouterMemory } from './offline';

type Done = (text: string, extra?: Partial<OfflineAnswer>) => OfflineAnswer;

const BAND_WORD: Record<Band, string> = { Scale: 'ahead', Hold: 'on track', Change: 'behind', Stop: 'far behind' };
const PLAYBOOK_TAG = '\nEvidence: PLAYBOOK (strategy v6, advice, not live data).';

function evidence(ctx: ToolContext, asOf: string): string {
  return `\nEvidence: ${ctx.ds.payments_recorded ? 'SYNTHETIC (2026 plan data)' : 'DATA (2025 source records)'} · as of ${shortDate(asOf)}.`;
}
function sources(ids: string[], max = 12): string {
  const u = [...new Set(ids)].filter((x) => !x.startsWith('playbook:'));
  return u.length ? `\n\nSources: ${u.slice(0, max).join(', ')}${u.length > max ? ` +${u.length - max} more` : ''}` : '';
}
function fill(template: string, values: Record<string, string | undefined>): string {
  return template.replace(/<([^<>]+)>/g, (m, k: string) => {
    const v = values[k.trim()];
    return v === undefined ? m : v;
  });
}
function first(name: string | null | undefined): string | undefined {
  const f = (name ?? '').trim().split(/\s+/)[0];
  return f && !/partnerships?|team|marketing/i.test(f) ? f : undefined;
}

function persona(l: string): PersonaKey | undefined {
  if (/\b(startup|start-up|d2c|funded|founder)s?\b/.test(l)) return 'startup';
  if (/\b(renew\w*|returning|last year'?s sponsor|2025 sponsor|existing sponsor)\b/.test(l)) return 'returning';
  if (/\b(local|cafe|café|shop|restaurant|coaching|small business)\w*\b/.test(l)) return 'local';
  if (/\b(warm|referr\w*|intro\w*|alumni|inbound)\b/.test(l)) return 'warm';
  return undefined;
}

function objection(l: string): (typeof OBJECTIONS)[number] | undefined {
  const pick = (s: string) => OBJECTIONS.find((o) => o.objection.toLowerCase().startsWith(s));
  if (/\b(no|zero|don'?t have (a|any)?|out of|tight|limited|frozen?) budget\b|\bbudget (is )?(frozen|over|done|exhausted)\b/.test(l)) return pick('we have no budget');
  if (/\b(send|share) (us |me )?(a |the )?deck\b|\bdeck\b/.test(l)) return pick('send us a deck');
  if (/\bafter the fest\b|\bnext year\b|\blater\b|\bnext quarter\b/.test(l)) return pick("let's talk");
  if (/\b(too )?(expensive|costly|pricey)\b|\bdiscount\b|\breduce the price\b|\bcheaper\b/.test(l)) return pick("it's too expensive");
  if (/\b(60|net ?60|90|net ?30)[- ]?days?\b|\bpayment terms\b|\bprocurement\b|\bpurchase order\b|\bpo\b/.test(l)) return pick('our payment terms');
  if (/\broi\b|\bwill it work\b|\bnot sure (it|about)\b|\bvalue for money\b|\bworth it\b/.test(l)) return pick('not sure');
  if (/\b(ghost\w*|stopped replying|not replying|no response|went (quiet|silent))\b/.test(l)) return pick('they stopped');
  return undefined;
}

export function routeNewIntents(
  q: string,
  ctx: ToolContext,
  calls: ToolCallLog[],
  mem: RouterMemory,
  asOfArg: string | undefined,
  owner: string | undefined,
  dealId: string | undefined,
  done: Done,
): OfflineAnswer | undefined {
  const l = q.toLowerCase();
  const asOf = asOfArg ?? ctx.asOf;
  const call = (name: ToolName, args: Record<string, unknown>): ToolResult => {
    const result = runTool(name, args, ctx);
    calls.push({ name, args, result });
    return result;
  };
  const sender = ctx.me && !/lead/i.test(ctx.me) ? ctx.me.split(' ')[0] : undefined;
  const fest = ctx.ds.event.event_name;

  // A. Requests to change data: the copilot never edits deals.
  if (/^\s*(please\s+)?(mark|set|change|update|move|edit|delete|remove|close)\b.*\b(O\d{3}|deal|stage|confirmed|lost|paid|value|owner)\b/i.test(q)) {
    mem.topic = undefined;
    return done(
      `I can't change deals, payments or owners${dealId ? ` (so ${dealId} is unchanged)` : ''}. Make the change in the Deals tab: it saves and updates every number at once.\nIf you want to see the effect first, ask "What if ${dealId ?? 'O110'} closes?" (nothing is saved).`,
      { followups: dealId ? [`What if ${dealId} closes?`, `Why is ${dealId} stuck?`] : [] },
    );
  }

  // B. Drafts: payment reminder, bank reference, team update, slot offer, pitch.
  if (/\b(draft|write|compose|prepare|craft)\b/.test(l) || /\b(message|email|whatsapp|text)\b.*\b(to|for)\b/.test(l)) {
    const name = sender ?? '<your name>';
    if (/\b(update|status|summary|standup|stand-up)\b/.test(l) && /\b(team|core|update|daily|today)\b/.test(l)) {
      const c = call('get_cash_projection', { as_of: asOf }).data as { banked_inr: number | string; band_vs_master_line: { band: Band; plan_inr: number } | string };
      const st = call('list_stalled_deals', { as_of: asOf }).data as { count: number; total_proposed_value_inr: number; deals: Array<{ id: string; brand: string; owner: string }> };
      const day = call('get_my_day', { as_of: asOf, owner: 'team' }).data as { priorities: Array<{ action: string; deal_ids: string[] }> };
      const band = typeof c.band_vs_master_line === 'object' ? c.band_vs_master_line : null;
      const top = day.priorities[0];
      const text = fill(MESSAGES.team_update.template, {
        banked: typeof c.banked_inr === 'number' ? lakh(c.banked_inr) : 'not recorded',
        expected: band ? lakh(band.plan_inr) : 'n/a',
        status: band ? BAND_WORD[band.band] : 'no receipts recorded',
        risk: st.count ? `${st.count} stuck deals worth ${lakh(st.total_proposed_value_inr)}${st.deals[0] ? `, biggest ${st.deals[0].brand} (${st.deals[0].id})` : ''}` : 'no stuck deals',
        owner: 'Team',
        action: top ? `${top.action.toLowerCase()} (${top.deal_ids.slice(0, 4).join(', ')})` : 'keep to plan',
      });
      mem.topic = 'cash';
      return done(`Draft team update:\n\n${text}` + evidence(ctx, asOf) + sources(calls.flatMap((x) => x.result.cite)));
    }
    if (/\b(utr|bank ref\w*|reference)\b/.test(l)) {
      const r = call('get_payments', { as_of: asOf, status: 'no_bank_reference', owner });
      if (r.not_in_data) return done(`Not in data: ${(r.data as { answer: string }).answer}`);
      const rows = (r.data as { deals: PayRow[] }).deals;
      const row = rows.find((x) => x.id === dealId) ?? rows[0];
      if (!row) return done(`No payments are waiting for a bank reference as of ${shortDate(asOf)}.` + evidence(ctx, asOf));
      const msg = fill(MESSAGES.bank_reference_request.template, { 'first name': first(row.contact), amount: lakh(row.received_inr) });
      return done(`Draft for ${row.brand} (${row.id}, owner ${row.owner}):\n\n${msg}${rows.length > 1 ? `\n\n${rows.length - 1} more payments need a bank reference: ${rows.slice(1, 6).map((x) => `${x.brand} (${x.id})`).join(', ')}.` : ''}` + evidence(ctx, asOf) + sources(r.cite));
    }
    if (/\b(remind\w*|payment|unpaid|owe\w*|invoice|overdue|chase|collect)\b/.test(l)) {
      const r = call('get_payments', { as_of: asOf, status: 'signed_unpaid', owner });
      if (r.not_in_data) return done(`Not in data: ${(r.data as { answer: string }).answer}`);
      const rows = (r.data as { deals: PayRow[] }).deals.filter((x) => x.invoiced);
      const row = rows.find((x) => x.id === dealId) ?? rows[0];
      if (!row) return done(`No invoiced deals have money outstanding as of ${shortDate(asOf)}.` + evidence(ctx, asOf));
      const msg = fill(MESSAGES.payment_reminder.template, {
        'first name': first(row.contact),
        'invoice ref': row.id,
        amount: lakh(row.balance_inr),
        'due date': row.due_date ? shortDate(row.due_date) : undefined,
        'your name': name,
      });
      const others = rows.filter((x) => x !== row);
      return done(
        `Draft payment reminder for ${row.brand} (${row.id}, owner ${row.owner}${row.days_overdue ? `, ${row.days_overdue} days overdue` : ''}):\n\n${msg}` +
          (others.length ? `\n\nAlso unpaid: ${others.slice(0, 6).map((x) => `${x.brand} ${lakh(x.balance_inr)} due ${x.due_date ? shortDate(x.due_date) : '—'}`).join(' · ')}. Ask "draft a reminder for <deal id>" for any of them.` : '') +
          evidence(ctx, asOf) +
          sources(r.cite),
      );
    }
    if (/\bslots?\b|\bstall\b/.test(l)) {
      const msg = fill(MESSAGES.slot_offer.template, { fest, price: '₹35–50k', 'your name': name });
      return done(`Draft slot offer:\n\n${msg}\n\nFill in the number of slots left and the date before sending.` + PLAYBOOK_TAG);
    }
    // Pitch for a named deal/brand, or a generic one.
    const s = snapshot(ctx.ds, asOf);
    const opp = dealId ? s.oppById.get(dealId) : undefined;
    const renewal = opp?.engine === 'E1' || /\brenew/.test(l);
    const local = opp?.engine === 'E4' || persona(l) === 'local';
    const tpl = renewal ? MESSAGES.email_renewal : local ? MESSAGES.slot_offer : MESSAGES.whatsapp_pitch;
    const msg = fill(tpl.template, {
      'first name': first(opp?.primary_contact_name),
      'your name': name,
      fest,
      brand: opp?.brand_name,
      offer: local ? undefined : 'a partnership with the prime booth if you pay 50% at signing',
      price: local ? '₹35–50k' : undefined,
      ', intro via referrer': opp && opp.warm && !renewal ? undefined : '',
    });
    if (opp) mem.lastDealId = opp.opportunity_id;
    return done(
      `Draft ${renewal ? 'renewal email' : local ? 'slot offer' : 'WhatsApp pitch'}${opp ? ` for ${opp.brand_name} (${opp.opportunity_id}, ${STAGE_LABEL[opp.stage]}, owner ${opp.owner_name})` : ''}:\n\n${msg}\n\nReplace anything left in <angle brackets>; those facts are not in the data.` +
        PLAYBOOK_TAG +
        (opp ? sources([opp.opportunity_id]) : ''),
      { followups: opp ? [`Why is ${opp.opportunity_id} stuck?`, `Create a task for ${opp.opportunity_id}`] : [] },
    );
  }

  // C. Objection handling.
  const obj = /\b(says?|said|saying|told|tell|reply|respond|answer|what do (i|we) say|handle|objection)\b/.test(l) ? objection(l) : undefined;
  if (obj) {
    call('get_playbook', { topic: 'objections' });
    mem.topic = undefined;
    return done(`When a sponsor says "${obj.objection}":\n${obj.reply.map((x) => `• ${x}`).join('\n')}\nAvoid: ${obj.avoid}` + PLAYBOOK_TAG, {
      followups: ['Draft a slot offer', 'Give me a pitch plan for funded startups'],
    });
  }

  // D. Pitch plans per persona.
  if (/\b(pitch|approach|sell to|how (do|should) (we|i) (pitch|approach|sell))\b/.test(l) || /\bpersonas?\b/.test(l)) {
    const p = persona(l);
    call('get_playbook', { topic: p ? 'pitch' : 'personas', persona: p });
    mem.topic = undefined;
    if (p) {
      const x = PERSONAS[p];
      return done(`Pitch plan: ${x.name} (${x.plays.join(', ')})\n${x.pitch.map((s) => `• ${s}`).join('\n')}\n• Channel: ${x.channel}\n• When: ${x.timing}\n• The ask: ${x.ask}` + PLAYBOOK_TAG, {
        followups: ['Draft a WhatsApp pitch', 'A sponsor says no budget. What do I say?'],
      });
    }
    return done(
      `Pitch plans by sponsor type:\n${Object.values(PERSONAS)
        .map((x) => `• ${x.name}: ${x.ask} ${x.timing} (${x.plays.join(', ')})`)
        .join('\n')}\nAsk "pitch plan for funded startups" (or returning sponsors, warm brands, local businesses) for the full plan.` + PLAYBOOK_TAG,
    );
  }

  // E. Season plan / what to focus on this phase.
  if (/\b(season plan|week[- ]by[- ]week|roadmap|plan for the (season|weeks)|what should we (focus|be doing)|this phase|timeline plan)\b/.test(l)) {
    call('get_playbook', { topic: 'season_plan' });
    return done(`Season plan:\n${SEASON_PLAN.map((r) => `• ${r.weeks_out === 'Fest week' || r.weeks_out === 'After' ? r.weeks_out : `${r.weeks_out} weeks out`} (${r.phase}): ${r.focus.slice(0, 2).join(' ')}`).join('\n')}` + PLAYBOOK_TAG);
  }

  // F0. Team workload.
  if (/\b(workload|overloaded|who has (the most|too many)|rebalance|reassign|who has room|team load|spread (the )?deals)\b/.test(l)) {
    const r = call('team_workload', { as_of: asOf });
    const d = r.data as { people: Array<{ owner: string; open_deals: number; open_value_inr: number; confirmed_value_inr: number; stuck_deals: string[]; open_tasks: number }>; overloaded: string[]; most_room: string | null; average_open_deals: number };
    const L = (n: number) => `₹${(n / 100000).toFixed(1)}L`;
    return done(
      `Team workload (average ${d.average_open_deals} open deals each):\n${d.people.map((p) => `• ${p.owner}: ${p.open_deals} open (${L(p.open_value_inr)}), ${L(p.confirmed_value_inr)} confirmed, ${p.stuck_deals.length} stuck, ${p.open_tasks} tasks`).join('\n')}` +
        (d.overloaded.length ? `\nOverloaded: ${d.overloaded.join(', ')}. Move their stuck deals to ${d.most_room ?? 'someone with room'} on the Team page.` : '\nNobody is overloaded.'),
    );
  }

  // F. My day.
  if (/\b(my day|what should i (do|work on|focus on)|my (priorities|tasks|to-?do)|today'?s (plan|priorities)|what('?s| is) on my plate|where do i start)\b/.test(l) || /\bi'?m [A-Z]/.test(q) && /\btoday\b/.test(l)) {
    const r = call('get_my_day', { as_of: asOf, owner: owner ?? ctx.me });
    const d = r.data as { person: string; days_to_fest: number; season_phase: { phase: string }; priorities: Array<{ rank: number; action: string; why: string; deal_ids: string[]; inr: number }>; tasks_open: Array<{ title: string; deadline: string; overdue: boolean }>; open_deals: { count: number; proposed_value_inr: number } };
    mem.topic = undefined;
    mem.lastDealIds = d.priorities.flatMap((p) => p.deal_ids);
    if (d.priorities[0]) mem.recommendation = { title: d.priorities[0].action, owner: d.person === 'whole team' ? undefined : d.person, deal_id: d.priorities[0].deal_ids[0], deadline_days: 1 };
    return done(
      `Today for ${d.person} (${d.days_to_fest > 0 ? `${d.days_to_fest} days to the fest` : 'fest week'}, ${d.season_phase.phase.toLowerCase()}):\n` +
        (d.priorities.length ? d.priorities.slice(0, 5).map((p) => `${p.rank}. ${p.action}: ${p.deal_ids.slice(0, 5).join(', ')} (${lakh(p.inr)}). ${p.why}`).join('\n') : 'Nothing urgent in the data.') +
        (d.tasks_open.length ? `\nOpen tasks: ${d.tasks_open.slice(0, 4).map((t) => `${t.title} (due ${shortDate(t.deadline)}${t.overdue ? ', overdue' : ''})`).join('; ')}.` : '') +
        `\n${d.open_deals.count} open deals worth ${lakh(d.open_deals.proposed_value_inr)}.` +
        (!owner && !ctx.me ? '\nTip: say "I\'m Nisha" to see one person\'s list.' : '') +
        evidence(ctx, asOf) +
        sources(r.cite),
      { followups: ['Create a task for that', 'Draft a payment reminder'] },
    );
  }

  // G. Money owed / payments lists.
  if (/\b(who owes|owes us|owe us|signed but (not )?(unpaid|paid)|unpaid|not (yet )?paid|outstanding|overdue|still collect|can we (still )?collect|due before the fest|due this week|payments? (due|list|pending)|without (a )?(utr|bank ref\w*)|missing (utr|bank ref\w*)|not invoiced)\b/.test(l)) {
    const status = /\bwithout|missing|utr|bank ref/.test(l) ? 'no_bank_reference' : /\boverdue\b/.test(l) ? 'overdue' : /\bthis week\b/.test(l) ? 'due_this_week' : /\bnot invoiced\b/.test(l) ? 'not_invoiced' : /\bbefore the fest|still collect|can we/.test(l) ? 'due_before_fest' : 'signed_unpaid';
    const r = call('get_payments', { as_of: asOf, status, owner });
    if (r.not_in_data) return done(`Not in data: ${(r.data as { answer: string }).answer}`);
    const d = r.data as { count: number; total_balance_inr: number; deals: PayRow[]; summary: Record<string, { count: number; inr: number }> };
    const label: Record<string, string> = { no_bank_reference: 'received but missing a bank reference', overdue: 'overdue', due_this_week: 'due in the next 7 days', not_invoiced: 'signed but not invoiced', due_before_fest: 'owed and due before the fest', signed_unpaid: 'signed but not fully paid' };
    mem.topic = 'cash';
    mem.lastDealIds = d.deals.map((x) => x.id);
    if (d.deals[0]) mem.recommendation = { title: `Chase ${label[status]} payments`, owner: d.deals[0].owner, deal_id: d.deals[0].id, deadline_days: 1 };
    const amt = (x: PayRow) => (status === 'no_bank_reference' ? x.received_inr : x.balance_inr);
    return done(
      `${d.count} deals ${label[status]}${owner ? ` for ${owner}` : ''}, ${lakh(status === 'no_bank_reference' ? d.summary.no_bank_reference.inr : d.total_balance_inr)} as of ${shortDate(asOf)}:\n` +
        d.deals
          .slice(0, 8)
          .map((x) => `• ${x.brand} (${x.id}): ${lakh(amt(x))}${x.due_date ? `, due ${shortDate(x.due_date)}` : ''}${x.days_overdue ? ` (${x.days_overdue} days late)` : ''} · ${x.owner} · contact ${x.contact}`)
          .join('\n') +
        (d.count > 8 ? `\n• … ${d.count - 8} more` : '') +
        `\nAlso: ${d.summary.no_bank_reference.count} received without a bank reference (${lakh(d.summary.no_bank_reference.inr)}), ${d.summary.overdue.count} overdue (${lakh(d.summary.overdue.inr)}).` +
        evidence(ctx, asOf) +
        sources(r.cite),
      { followups: ['Draft a payment reminder', 'Create a task for that'] },
    );
  }

  // H. No reply in N days.
  const nr = l.match(/\b(?:no reply|not replied|hasn'?t replied|haven'?t replied|no response|not responded|silent|quiet|gone quiet)\b(?:.*?\b(\d+)\s*days?\b)?/) ?? l.match(/\b(\d+)\s*days?\b.*\b(no reply|not replied|replied|no response|quiet)\b/);
  if (nr) {
    const days = Number((nr[1] && /^\d+$/.test(nr[1]) ? nr[1] : undefined) ?? l.match(/\b(\d+)\s*days?\b/)?.[1] ?? 7);
    const r = call('get_no_reply', { as_of: asOf, days, owner });
    const d = r.data as { count: number; total_proposed_value_inr: number; deals: Array<{ id: string; brand: string; owner: string; stage: string; proposed_value_inr: number; days_since_reply: number | null; last_outreach: string | null }> };
    mem.topic = 'stalled';
    mem.lastDealIds = d.deals.map((x) => x.id);
    if (d.deals[0]) mem.lastDealId = d.deals[0].id;
    return done(
      `${d.count} open deals with no reply from the brand in ${days}+ days${owner ? ` (${owner})` : ''}, worth ${lakh(d.total_proposed_value_inr)}:\n` +
        d.deals
          .slice(0, 8)
          .map((x) => `• ${x.brand} (${x.id}): ${STAGE_LABEL[x.stage]}, ${lakh(x.proposed_value_inr)}, ${x.days_since_reply === null ? 'never replied' : `last reply ${x.days_since_reply} days ago`} · ${x.owner}`)
          .join('\n') +
        (d.count > 8 ? `\n• … ${d.count - 8} more` : '') +
        `\nNext step: change person or channel (Brand Marketing Lead, or a founder/alumni intro), with a new reason to talk. Don't send another follow-up on the same thread: 0 of 160 got a reply in 2025.` +
        evidence(ctx, asOf) +
        sources(r.cite),
      { followups: d.deals[0] ? [`Why is ${d.deals[0].id} stuck?`, `Draft a WhatsApp pitch for ${d.deals[0].id}`] : [] },
    );
  }

  // I. Deliverables.
  if (/\b(deliverables?|what (did|do) we (promise|owe)|fest[- ]day checklist|activation)\b/.test(l)) {
    const r = call('get_deliverables', { as_of: asOf, owner });
    const d = r.data as { count: number; note: string; checklist: { partnership: string[]; slot: string[] }; sponsors: Array<{ id: string; brand: string; owner: string; package: string; prime_booth_perk: boolean; support_type: string }> };
    const parts = d.sponsors.filter((x) => x.package === 'partnership');
    const slots = d.sponsors.filter((x) => x.package === 'slot');
    return done(
      `${d.count} signed sponsors to deliver for: ${parts.length} partnerships, ${slots.length} slots.\n` +
        `Partnerships: ${parts.slice(0, 10).map((x) => `${x.brand}${x.prime_booth_perk ? ' (prime booth)' : ''}`).join(', ') || 'none'}.\n` +
        (slots.length ? `Slots: ${slots.slice(0, 10).map((x) => x.brand).join(', ')}.\n` : '') +
        `Partnership checklist [PLAYBOOK]:\n${d.checklist.partnership.map((x) => `• ${x}`).join('\n')}\n${d.note}` +
        evidence(ctx, asOf) +
        sources(r.cite),
    );
  }

  // J. Last season, renewals and what converted.
  if (/\b(last (year|season)|2025|renew\w*|previous (year|season)|converted best|worked last)\b/.test(l) && !/\bwhat if\b/.test(l)) {
    const r = call('get_last_season', { as_of: asOf });
    const d = r.data as { season: string; confirmed_deals: number; confirmed_cash_inr: number; in_kind_inr: number; cash_per_cash_deal_inr: number | null; warm: { confirmed: number; lost: number; win_rate: number | null }; cold: { confirmed: number; lost: number; win_rate: number | null }; channels: Array<{ campaign: string; confirmed: number; confirmed_cash_inr: number; win_rate: number | null }>; industries: Array<{ industry: string; confirmed: number; confirmed_cash_inr: number }>; renewal_order: Array<{ brand: string; owner_now: string; value_2025_inr: number; deal_now: { id: string; stage: string } | null }> };
    mem.topic = undefined;
    if (/\brenew/.test(l) && d.renewal_order.length) {
      return done(
        `Renew in this order (biggest 2025 sponsor first):\n` +
          d.renewal_order
            .slice(0, 10)
            .map((x, i) => `${i + 1}. ${x.brand}: ${lakh(x.value_2025_inr)} in 2025 · ${x.owner_now}${x.deal_now ? ` · now ${STAGE_LABEL[x.deal_now.stage]} (${x.deal_now.id})` : ' · no deal yet'}`)
            .join('\n') +
          (d.renewal_order.length > 10 ? `\n… ${d.renewal_order.length - 10} more` : '') +
          `\nLead with their proof report, renew at last year's price, ask for 50% at signing [PLAYBOOK].\nEvidence: DATA (2025 source records) for 2025 values.` +
          sources(r.cite),
      );
    }
    return done(
      `${d.season}: ${d.confirmed_deals} confirmed, ${lakh(d.confirmed_cash_inr)} cash + ${lakh(d.in_kind_inr)} in-kind (${lakh(d.cash_per_cash_deal_inr)} cash per deal).\n` +
        `• Warm: ${d.warm.confirmed} won, ${d.warm.lost} lost (${pct(d.warm.win_rate)}). Cold: ${d.cold.confirmed} won, ${d.cold.lost} lost (${pct(d.cold.win_rate)}).\n` +
        `• Best channels: ${d.channels.slice(0, 3).map((c) => `${c.campaign} ${lakh(c.confirmed_cash_inr)}`).join(', ')}.\n` +
        `• Best industries: ${d.industries.slice(0, 3).map((g) => `${g.industry} ${lakh(g.confirmed_cash_inr)}`).join(', ')}.\n` +
        `2025 recorded no payment dates, so it shows commitments, not money banked.\nEvidence: DATA (2025 source records).` +
        sources(r.cite),
      { followups: ['Which 2025 sponsors should we renew first?', 'Plan our targets'] },
    );
  }

  // K. Target planning and splits.
  if (/\b(set|plan|split|break ?down|divide)\b.*\b(target|goal)s?\b|\b(target|goal)s?\b.*\b(split|per (person|closer)|break ?down|deals? × |win rate)\b|\bplan our targets\b/.test(l)) {
    const money = l.match(/₹?\s*(\d+(?:\.\d+)?)\s*(l|lakh|lakhs)\b/);
    const r = call('plan_targets', { as_of: asOf, ...(money ? { target_inr: Number(money[1]) * 100_000 } : {}) });
    const d = r.data as { target_inr: number; target_source: string; cash_per_deal_inr: number; win_rate: number; deals_needed: number | null; warm_proposals_needed: number | null; split_by_owner: Array<{ owner: string; target_inr: number; deals: number | null; warm_proposals: number | null }>; split_rule: string; prefest_note: string | null };
    mem.topic = undefined;
    return done(
      `Target ${lakh(d.target_inr)} (${d.target_source}):\n• Cash per deal ${lakh(d.cash_per_deal_inr)} and warm win rate ${pct(d.win_rate)} (2025 data) → ${d.deals_needed} deals from about ${d.warm_proposals_needed} warm proposals.\n` +
        d.split_by_owner.map((x) => `• ${x.owner}: ${lakh(x.target_inr)}, ${x.deals} deals, ${x.warm_proposals} proposals`).join('\n') +
        `\n${d.split_rule}` +
        (d.prefest_note ? `\n${d.prefest_note}` : '') +
        evidence(ctx, asOf),
    );
  }

  // L. Clearly off-topic questions.
  if (/\b(weather|rain|joke|poem|recipe|movie|cricket score|stock price|code|python|javascript)\b/.test(l) && !/\bsponsor|deal|cash|brand\b/.test(l)) {
    return done("That's outside what I do. I help with sponsorship: cash in the bank, deals, pitching, payments, tasks and fest delivery.", {
      followups: ['What should I do today?', 'Who owes us money before the fest?'],
    });
  }
  return undefined;
}
