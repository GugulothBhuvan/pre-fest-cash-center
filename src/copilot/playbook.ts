// The team's sponsorship playbook, taken from strategy v6. This is ADVICE, not data: every answer built
// from it is tagged [PLAYBOOK]. Numbers here are fixed strategy facts (2025 results, plan figures, prices);
// live numbers always come from the data tools.

export type PlaybookTopic =
  | 'overview'
  | 'personas'
  | 'plays'
  | 'pitch'
  | 'objections'
  | 'packages'
  | 'season_plan'
  | 'deliverables'
  | 'renewals'
  | 'payments'
  | 'messages';

export const PLAYBOOK_TOPICS: PlaybookTopic[] = ['overview', 'personas', 'plays', 'pitch', 'objections', 'packages', 'season_plan', 'deliverables', 'renewals', 'payments', 'messages'];

export type PersonaKey = 'returning' | 'startup' | 'warm' | 'local';

export const SOURCE = 'Strategy v6 (team playbook). Advice, not live data.';

export const OVERVIEW = {
  goal: 'Maximise sponsor cash IN THE BANK (bank reference noted) BEFORE the fest. A signed deal that pays after the fest does not help the fest run.',
  plan_figures: {
    plan_prefest_banked: '₹15.88L',
    commit_floor: '₹5.50L',
    stretch: '₹28.46L',
    do_nothing: '₹5.00L',
  },
  last_season_2025: {
    confirmed: '24 sponsors: ₹20.0L cash + ₹2.4L in-kind (₹83k cash per deal)',
    warm_vs_cold: 'Warm intros/renewals/inbound converted 54.5%; cold email/LinkedIn converted 0 of 33',
    proof_pack: '2,050 verified attendees; ₹976 of sponsor cash per verified attendee',
    follow_ups: '0 of 160 same-thread follow-ups got a reply',
    untouched_contacts: '68 of 90 Brand Marketing Leads were never contacted',
  },
  budget: 'Fest budget ₹30L: sponsors 47%, vendor credit 33%, fees 14%, fest-day 6%.',
  selection_rule:
    'Pick work by pre-fest cash per hour. A ₹2L deal that pays 25% before the fest = ₹50k for ~6 closer-hours; a ₹50k slot paid at booking = ₹50k for ~1.5 associate-hours. Do the cheap, fast cash first.',
  never: [
    'Never offer in-kind (goods/services) as a fix for a cash gap: in-kind never becomes cash.',
    'Never discount the price to close; shrink the scope (a slot) or add the advance perk instead.',
    'Never send another same-thread follow-up to a contact who stopped replying; change person or channel.',
  ],
};

export const PLAYS = [
  { id: 'E1', name: 'Renewals', what: 'Renew the 24 sponsors from 2025, leading with their proof report.', plan_uplift: '+₹2.95L', who: 'Returning sponsors', when: 'Contact by 12 weeks out; sign in the early-close window (12–7 weeks out).' },
  { id: 'E2', name: 'Warm intros', what: 'Alumni, creator and sponsor-referral intros plus inbound. Warm converts at 54.5%; cold at 0%.', plan_uplift: '+₹2.27L', who: 'Funded startups, referred brands', when: 'All season; target warm leads every week.' },
  { id: 'E3', name: 'Funded-startup pilot', what: 'A low-cost pilot for 40 funded startups/D2C brands: tracked student sign-ups or sampling.', plan_uplift: '+₹0.10L', who: 'Funded startups / D2C', when: 'Launch 12–8 weeks out; read engagement by 8 weeks out.' },
  { id: 'E4', name: 'Paid-at-booking slots', what: 'Fixed-price stalls or micro-events at ₹35–50k. The booking is confirmed only when payment arrives.', plan_uplift: '+₹4.50L', who: 'Local businesses; any brand with "no budget"', when: 'Final 5 weeks (5–1 weeks out).' },
  { id: 'E5', name: 'Advance terms', what: 'Every proposal asks for 50% at signing. Perk: prime booth + 10% bonus inventory, or a 60% milestone invoice at 6 weeks out.', plan_uplift: '+₹1.06L', who: 'Every new proposal', when: 'From the advance window (8–3 weeks out); read on the first 15 proposals.' },
];

export const PERSONAS: Record<PersonaKey, { name: string; plays: string[]; who: string; pitch: string[]; channel: string; timing: string; ask: string }> = {
  returning: {
    name: 'Returning sponsor (2025 sponsor)',
    plays: ['E1 Renewals', 'E5 Advance terms'],
    who: 'Brands that sponsored in 2025.',
    pitch: [
      'Open with their own 2025 results: the proof report (2,050 verified attendees, ₹976 per verified attendee).',
      'Offer to renew at last year\'s package and price, so the decision is easy.',
      'Ask for 50% at signing; the perk is the prime booth and 10% bonus inventory.',
      'Name a date: "Can we lock this by <date> so the invoice clears before the fest?"',
    ],
    channel: 'Email to last year\'s contact plus a call; if they went quiet, the Brand Marketing Lead.',
    timing: '12+ weeks out; aim to sign in the early-close window (12–7 weeks out).',
    ask: 'Renewal with a 50% advance.',
  },
  startup: {
    name: 'Funded startup / D2C brand',
    plays: ['E3 Funded-startup pilot', 'E2 Warm intros', 'E5 Advance terms'],
    who: 'Recently funded startups and direct-to-consumer brands that want student users.',
    pitch: [
      'Get in through a warm intro (alumni, investor or creator), never cold.',
      'Lead with outcomes they track: student sign-ups, app installs, sampling, with a verified-attendee floor.',
      'Start with the funded-startup pilot if they are unsure, then upsell to a partnership.',
      'Ask for 50% at signing with the prime-booth perk.',
    ],
    channel: 'Warm intro, then a 15-minute call with a one-page proof pack.',
    timing: '12–6 weeks out.',
    ask: 'Pilot or partnership with a 50% advance.',
  },
  warm: {
    name: 'Warm or referred brand',
    plays: ['E2 Warm intros', 'E5 Advance terms'],
    who: 'Brands that came through a referral, alumni, a creator or an inbound form.',
    pitch: [
      'Use the referrer\'s name in the first line.',
      'Book a meeting within a week of the intro; warm leads cool fast.',
      'Send a proposal with the 50% advance clause built in.',
    ],
    channel: 'Reply on the intro thread or WhatsApp; meeting within 7 days.',
    timing: 'All season.',
    ask: 'Partnership with a 50% advance.',
  },
  local: {
    name: 'Local business',
    plays: ['E4 Paid-at-booking slots'],
    who: 'Cafés, food brands, coaching centres, shops near campus.',
    pitch: [
      'Offer one fixed-price slot: a stall or micro-event at ₹35–50k.',
      'Make it simple: one price, one payment, booking confirmed on payment.',
      'Use scarcity honestly: limited slots, first paid first booked.',
    ],
    channel: 'WhatsApp or walk-in, with a one-page slot sheet.',
    timing: 'Final 5 weeks (5–1 weeks out).',
    ask: 'Pay now to book the slot.',
  },
};

export const OBJECTIONS: Array<{ objection: string; reply: string[]; avoid: string }> = [
  {
    objection: 'We have no budget',
    reply: [
      'Ask when their budget resets, and offer a ₹35–50k paid-at-booking slot now from discretionary spend.',
      'Keep the bigger proposal open with first right of refusal when the budget reopens.',
      'For a returning sponsor, show their 2025 proof: ₹976 per verified attendee.',
    ],
    avoid: 'Do not offer in-kind or barter, and do not cut the price.',
  },
  {
    objection: 'Send us a deck',
    reply: [
      'Send a one-page proof pack (2,050 verified attendees, ₹976 per verified attendee) with two priced options, not a long deck.',
      'Propose a 15-minute call with a specific day and time in the same message.',
    ],
    avoid: 'Do not send a deck and wait; same-thread follow-ups got 0 of 160 replies in 2025.',
  },
  {
    objection: "Let's talk after the fest / next year",
    reply: [
      'Offer a slot paid at booking now so they are in this year at low risk.',
      'For next year, lock the renewal at this year\'s price with a small advance.',
    ],
    avoid: 'Do not leave it open-ended; agree a date.',
  },
  {
    objection: "It's too expensive",
    reply: [
      'Compare cost per verified attendee (₹976 in 2025) with their other channels.',
      'Shrink the scope (a slot or a smaller package) rather than the price.',
      'If they pay 50% at signing, add the perk: prime booth and 10% bonus inventory.',
    ],
    avoid: 'Do not discount.',
  },
  {
    objection: 'Our payment terms are 60 days',
    reply: [
      'Tie 60% of the fee to pre-fest deliverables (title announcement, reel drop, launch) and invoice it 6 weeks out, so 30-day terms clear before the fest.',
      'Ask them to raise the purchase order now and introduce you to finance.',
    ],
    avoid: 'Do not accept full payment after the fest without a pre-fest milestone.',
  },
  {
    objection: 'Not sure it will work for us (ROI)',
    reply: [
      'Send the proof pack and promise a verified-attendee floor with pro-rata credit if missed.',
      'Offer the funded-startup pilot first for startups, then upsell.',
    ],
    avoid: 'Do not promise outcomes the fest cannot control (installs, sales).',
  },
  {
    objection: 'They stopped replying',
    reply: [
      'Switch person: the Brand Marketing Lead (68 of 90 were never contacted in 2025) or a founder/alumni bridge.',
      'Open with a new, specific reason (slot availability, the proof report), not a reminder.',
    ],
    avoid: 'Do not send another follow-up on the same thread.',
  },
];

export const PACKAGES = [
  { name: 'Paid-at-booking slot', price: '₹35–50k', detail: 'A turnkey stall or micro-event. Payment is the booking; benefits release on receipt.' },
  { name: 'Partnership', price: 'Priced per proposal (2025 average ₹83k cash per deal; larger deals around ₹2L)', detail: 'Branding, booth, stage/social mentions, verified-attendee floor, post-fest proof report.' },
  { name: 'Advance perk (any partnership)', price: '50% at signing', detail: 'Prime booth location and 10% bonus inventory, or a 60% milestone invoice 6 weeks out.' },
  { name: 'Funded-startup pilot', price: 'Low cost', detail: 'Tracked student sign-ups or sampling for funded startups; the door-opener for a partnership.' },
];

/** Week-by-week season plan, 16 weeks out to the fest. */
export const SEASON_PLAN: Array<{ weeks_out: string; phase: string; focus: string[] }> = [
  {
    weeks_out: '16–12',
    phase: 'Early planning',
    focus: [
      'Set the cash target: deals × win rate × cash per deal (ask "plan our targets").',
      'Rank the 24 renewals by 2025 value and assign owners.',
      'Build the proof pack and the one-page slot sheet.',
      'Ask alumni, creators and last year\'s sponsors for warm intros. No cold email.',
    ],
  },
  {
    weeks_out: '12–7',
    phase: 'Early close (W1)',
    focus: [
      'Close renewals and warm deals early so invoices clear before the fest.',
      'Launch the funded-startup pilot to 40 funded startups.',
      'Track warm leads every week against the plan.',
    ],
  },
  {
    weeks_out: '8–3',
    phase: 'Advance gate (W2)',
    focus: [
      'Every proposal asks for 50% at signing (prime booth + 10% bonus inventory).',
      'For 60-day payment terms, invoice a 60% milestone 6 weeks out.',
      'Fix stuck deals: change person or channel, never a same-thread follow-up.',
      '5 weeks out: check money in the bank against the plan line.',
    ],
  },
  {
    weeks_out: '5–1',
    phase: 'Final weeks (W3)',
    focus: [
      'Sell paid-at-booking slots (₹35–50k) to local businesses.',
      'Chase every invoice due before the fest; get the bank reference for every payment received.',
      'Do not start big new deals: they will not pay before the fest.',
      'Confirm the deliverables list for every signed sponsor.',
    ],
  },
  {
    weeks_out: 'Fest week',
    phase: 'Fest week',
    focus: [
      'Deliver what each sponsor bought; one owner per sponsor on the day.',
      'Capture proof: verified footfall, photos, stall traffic.',
      'Collect any slot payments still pending before set-up.',
    ],
  },
  {
    weeks_out: 'After',
    phase: 'After the fest',
    focus: ['Send each sponsor a proof report within 2 weeks.', 'Invoice post-fest balances.', 'Ask for next year\'s renewal while results are fresh.'],
  },
];

export const DELIVERABLES = {
  note: 'Standard checklist. Check each item against the signed agreement; fulfilment is not tracked in the data.',
  per_partnership: [
    'Logo on posters, website and stage backdrop (artwork received 3 weeks before).',
    'Booth or stall at the agreed spot (prime spot if they paid the advance).',
    'Social posts / reel as agreed, with the sponsor\'s approval.',
    'Stage or emcee mentions on the day.',
    'Verified-attendee count and photos for the proof report.',
    'Proof report sent within 2 weeks after the fest.',
  ],
  per_slot: ['Stall space, table and power at the booked spot.', 'Listing on the fest map and social stall list.', 'Set-up time and contact person on the day.'],
};

export const RENEWALS = {
  rule: 'Renew in order of 2025 cash value, biggest first, and contact all of them 12+ weeks out. Lead with their proof report; renew at last year\'s price; ask for 50% at signing.',
  signal: 'Renewal letters of intent from the 24 sponsors is a leading signal (E1). Ask "which renewals should we do first?" for the ranked list.',
};

export const PAYMENTS = {
  rule: 'Only money in the fest account with the bank reference (UTR) noted counts as banked.',
  steps: [
    'Invoice the same day a sponsor signs.',
    'Chase invoices before the due date, not after.',
    'When money arrives, get the bank reference (UTR) from the sponsor or the bank statement and tick "bank-confirmed".',
    'Slots: no payment, no booking.',
  ],
};

/** Message structures the copilot fills with facts from the data tools. Placeholders are in <angle brackets>. */
export const MESSAGES: Record<string, { use: string; template: string }> = {
  whatsapp_pitch: {
    use: 'First message to a warm or local brand',
    template:
      'Hi <first name>, <your name> from <fest> here<, intro via referrer>. Last year 2,050 verified students attended and sponsors paid ₹976 per verified attendee. We have <offer> for <brand> at <price>. Can we do a 15-min call on <day>?',
  },
  email_renewal: {
    use: 'Renewal for a 2025 sponsor',
    template:
      'Subject: <brand> x <fest> 2026: renew at last year\'s terms\n\nHi <first name>,\nThank you for backing <fest> last year. Your proof report: <key result>. We\'d love to have <brand> back at the same package. If we sign by <date> with 50% at signing, you get the prime booth and 10% bonus inventory.\nCould we lock this in on a quick call this week?\n<your name>',
  },
  payment_reminder: {
    use: 'Invoice due soon or overdue',
    template:
      'Hi <first name>, a quick note on invoice <invoice ref> for <amount>, due <due date>. Could you share the expected payment date and, once paid, the bank reference (UTR)? Thank you!\n<your name>',
  },
  bank_reference_request: {
    use: 'Money received but no bank reference',
    template: 'Hi <first name>, thank you for the payment of <amount>. Could you share the bank reference (UTR) so our finance team can confirm it? Thanks!',
  },
  slot_offer: {
    use: 'Local business or "no budget" reply',
    template: 'Hi <first name>, we have <n> stall slots left at <fest> on <date>, at <price> each. The slot is booked when payment arrives. Want one for <brand>?',
  },
  team_update: {
    use: 'Daily or weekly update for the core team',
    template: '1) In the bank: <banked> vs <expected> expected by now (<status>).\n2) Biggest risk: <risk>.\n3) Today: <owner> <action>.',
  },
};

export function playbook(topic: PlaybookTopic, persona?: PersonaKey): Record<string, unknown> {
  switch (topic) {
    case 'overview':
      return { ...OVERVIEW, plays: PLAYS.map((p) => `${p.id} ${p.name}: ${p.plan_uplift}`) };
    case 'personas':
      return { personas: persona ? { [persona]: PERSONAS[persona] } : PERSONAS };
    case 'plays':
      return { plays: PLAYS, selection_rule: OVERVIEW.selection_rule };
    case 'pitch':
      return persona
        ? { persona: PERSONAS[persona], packages: PACKAGES, never: OVERVIEW.never }
        : { personas: Object.fromEntries(Object.entries(PERSONAS).map(([k, v]) => [k, { name: v.name, plays: v.plays, pitch: v.pitch, ask: v.ask, timing: v.timing }])), never: OVERVIEW.never };
    case 'objections':
      return { objections: OBJECTIONS, never: OVERVIEW.never };
    case 'packages':
      return { packages: PACKAGES };
    case 'season_plan':
      return { season_plan: SEASON_PLAN };
    case 'deliverables':
      return DELIVERABLES;
    case 'renewals':
      return { ...RENEWALS, persona: PERSONAS.returning };
    case 'payments':
      return PAYMENTS;
    case 'messages':
      return { messages: MESSAGES, rule: 'Fill every placeholder only with facts from the data tools; leave a placeholder if the fact is not in the data.' };
  }
}

/** Which phase of the season a date falls in, by weeks to the fest. */
export function seasonPhase(weeksToFest: number): { phase: string; weeks_out: string; focus: string[] } {
  const w = weeksToFest;
  const row = w > 12 ? SEASON_PLAN[0] : w > 7 ? SEASON_PLAN[1] : w > 5 ? SEASON_PLAN[2] : w > 1 ? SEASON_PLAN[3] : w > -1 ? SEASON_PLAN[4] : SEASON_PLAN[5];
  return { phase: row.phase, weeks_out: row.weeks_out, focus: row.focus };
}
