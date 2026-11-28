// Plain-language layer for the sponsorship team. The engine and the strategy keep their precise
// terms (bands, E1–E5, UTR); the UI shows these words instead and explains each one on demand.
import type { AlertLevel } from '../engine/alerts';

/** What each strategy band means to the team. */
export const BAND_PLAIN: Record<AlertLevel, string> = {
  Scale: 'Ahead',
  Hold: 'On track',
  Change: 'Behind',
  Stop: 'Far behind',
  Pending: 'Too early to tell',
  Info: 'Note',
};

/** The band's action, written for the people who do it. */
export const BAND_ACTION_PLAIN: Record<'Scale' | 'Hold' | 'Change' | 'Stop', string> = {
  Scale: 'We are ahead. Keep going and sell the extra slots.',
  Hold: 'Stay on plan: chase payments due this week and get the bank reference for every payment received.',
  Change: 'Run a collections sprint: invoice the pre-fest milestones (60% of the fee) now, chase every invoice due before the fest, and get the bank reference for every payment received.',
  Stop: 'Tell the fest head today and freeze discretionary spend. Move every open ask to paid-at-booking slots or a 50% advance at signing.',
};

export interface GlossaryEntry {
  term: string;
  plain: string;
}

/** Shown in the Help panel and in (?) tooltips. Keep each to one or two short sentences. */
export const GLOSSARY: Record<string, GlossaryEntry> = {
  banked: { term: 'In the bank (bank-confirmed)', plain: 'Money we can see in the fest account, with the bank reference number (UTR) noted. Only this counts towards the goal.' },
  utr: { term: 'UTR', plain: 'The bank reference number for a transfer. Ask the sponsor for it, or find it in the bank statement, then tick "bank-confirmed".' },
  expected: { term: 'Expected by now', plain: 'How much should be in the bank by this date if we are on plan. It rises week by week towards the goal.' },
  goal: { term: 'Pre-fest goal', plain: 'Cash we aim to have in the bank before the fest starts: ₹15.9L in the plan.' },
  confirmed: { term: 'Confirmed', plain: 'The sponsor said yes. A promise, not money: it still needs an invoice and a payment.' },
  inkind: { term: 'In-kind', plain: 'Support given as goods or services (food, gear, printing) instead of money. It never becomes cash.' },
  invoiced: { term: 'Invoiced', plain: 'We sent the sponsor a bill. The due date tells you when to chase it.' },
  projected: { term: 'Likely by the fest', plain: 'Our best guess of cash in the bank by fest day, if open deals close at their usual rates.' },
  stuck: { term: 'Stuck deal', plain: 'An open deal with no progress for over 14 days, or over 10 days in negotiation.' },
  advance: { term: 'Advance', plain: 'Part of the fee (usually 50%) paid when the sponsor signs, before the fest.' },
  slot: { term: 'Paid-at-booking slot', plain: 'A small, fixed-price stall or micro-event (₹35–50k). The booking is confirmed only when the payment arrives.' },
  warm: { term: 'Warm / cold', plain: 'Warm deals came through an intro, a renewal or an inbound form. Cold deals came from cold email or LinkedIn. Warm closes far more often.' },
  weeks: { term: 'T−5', plain: '"T" is fest day. T−5 means 5 weeks before the fest.' },
  window: { term: 'Payment window', plain: 'W1 = signed by 7 weeks out, so the invoice clears before the fest. W2 = signed 8 to 3 weeks out, with 50% paid at signing. W3 = slots booked 5 to 1 weeks out, paid at booking.' },
  bands: { term: 'Ahead / On track / Behind / Far behind', plain: 'How banked cash compares with "expected by now": within 10% is on track, 10–40% short is behind, more than 40% short is far behind.' },
  bets: { term: 'The five plays', plain: 'Renewals, warm intros, the funded-startup pilot, paid-at-booking slots and advance terms: the five ways this season raises pre-fest cash.' },
};

/** "E1 Renewal with proof report" → "Renewal with proof report". */
export function plainCampaign(name: string | null | undefined): string {
  return (name ?? '').replace(/^E\d\s+/, '');
}

/** Friendly names for the five plays (strategy bets). */
export const BET_PLAIN: Record<string, string> = {
  E1: 'Renewals',
  E2: 'Warm intros',
  E3: 'Funded-startup pilot',
  E4: 'Paid-at-booking slots',
  E5: 'Advance terms',
};

/** Stall causes in the team's words. */
export const CAUSE_PLAIN: Record<string, string> = {
  budget_freeze: 'Their budget is frozen',
  roi_skepticism: 'They doubt the value',
  ghosting: 'They stopped replying',
  procurement_net60: 'Stuck in their payment process (60-day terms)',
};

export function weeksPlain(weeks: number): string {
  const w = Math.round(weeks);
  return w <= 0 ? 'fest week' : `${w} week${w === 1 ? '' : 's'} to the fest`;
}

/** Rewrites engine wording into the team's words (Simple mode). Numbers are untouched. */
export function plainText(s: string): string {
  return s
    .replace(/\bUTRs?\b/g, 'bank reference')
    .replace(/\bT[−-](\d+(?:\.\d+)?)\s*(?:wk|weeks?)?\b/g, '$1 weeks before the fest')
    .replace(/\bBanked cash\b/g, 'Money in the bank')
    .replace(/\bBanked\b/g, 'In the bank')
    .replace(/\bbanked\b/g, 'in the bank')
    .replace(/\bplan line\b/g, 'expected amount')
    .replace(/\bstalled\b/g, 'stuck')
    .replace(/\bStall Drawer\b/g, 'deal panel')
    .replace(/\bpre-registered 14-day rule\b/g, 'no progress in 14 days')
    .replace(/\bopps\b/g, 'deals')
    .replace(/\bnegotiating\b/g, 'negotiation')
    .replace(/^(Scale|Hold|Change|Stop): /, (_m, b: string) => `${({ Scale: 'Ahead', Hold: 'On track', Change: 'Behind', Stop: 'Far behind' } as Record<string, string>)[b]}: `);
}
