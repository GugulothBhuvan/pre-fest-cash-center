// Every decision threshold in the app lives here. Change a number, every view and the copilot follow.
// Source of truth: strategy v6 (Bhuvan Raj Guguloth), outputs/model_results_v6.json and
// outputs/slides_content_v6.json (Slide 3: thresholds table and cash curve).
// Tags: DATA = measured in the 2025 source, PRIMARY = organiser interviews, ASSUMPTION = untested.

export type Band = 'Scale' | 'Hold' | 'Change' | 'Stop';

/** v6 scenarios (₹). Banked = cash in the bank before T; signed = confirmed cash. */
export const SCENARIOS = {
  do_nothing: { label: 'Do nothing', banked: 500_020, signed: 2_000_090, deals: 24 },
  commit: { label: 'Commit', banked: 550_020, signed: 2_200_080, deals: null as number | null },
  plan: { label: 'Plan', banked: 1_587_880, signed: 3_476_750, deals: 45.3 },
  stretch: { label: 'Stretch', banked: 2_846_140, signed: 4_667_380, deals: 62.4 },
};

/** Five ideas (engines) and three backward cash windows, v6. */
export const IDEAS: Record<string, string> = {
  E1: 'E1 Renewals with proof',
  E2: 'E2 Referral + alumni intros (warm supply)',
  E3: 'E3 Funded-startup pilot (40 accounts)',
  E4: 'E4 Paid-at-booking slots',
  E5: 'E5 Advance-gated terms (50% advance)',
};
export const WINDOWS: Record<string, string> = {
  W1: 'W1 early close, T−12 to T−7: sign early so Net 30 clears before T',
  W2: 'W2 advance gate, T−8 to T−3: 50% advance, benefits released on receipt',
  W3: 'W3 paid at booking, T−5 to T−1: turnkey stalls and micro-events',
};

/** Master cash line: cumulative banked (₹L) by weeks-to-T, v6 Plan, Stretch and Do-nothing. */
const WEEKS = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const PLAN_L = [0, 0, 0, 0.5, 2.6907, 4.8813, 7.072, 9.2626, 11.4533, 14.0555, 14.9671, 15.8788, 15.8788];
const STRETCH_L = [0, 0, 0, 0.8889, 4.8974, 8.906, 12.9145, 16.923, 20.9316, 25.5213, 26.9913, 28.4614, 28.4614];
const DO_NOTHING_L = [0, 0, 0, 0, 0, 0.625, 1.2501, 1.8751, 2.5001, 3.1251, 3.7502, 4.3752, 5.0002];
export const PLAN_CURVE = WEEKS.map((w, i) => ({ weeksToT: w, inr: Math.round(PLAN_L[i] * 100_000) }));
export const STRETCH_CURVE = WEEKS.map((w, i) => ({ weeksToT: w, inr: Math.round(STRETCH_L[i] * 100_000) }));
export const DO_NOTHING_CURVE = WEEKS.map((w, i) => ({ weeksToT: w, inr: Math.round(DO_NOTHING_L[i] * 100_000) }));

/** Plan banked goal by T (₹15.88L). */
export const DEFAULT_BANKED_GOAL_INR = 1_587_880;
/** Share of the goal needed by weeks-to-T (derived from PLAN_CURVE). */
export const CASH_PLAN_CURVE = PLAN_CURVE.map((p) => ({ weeksToT: p.weeksToT, share: p.inr / DEFAULT_BANKED_GOAL_INR }));

/** Cash-curve bands as a ratio of the master line (v6: ₹10.19L / ₹8.34L / ₹5.56L around ₹9.26L at T−5). */
export const CASH_BANDS = {
  scale: 1.1, // > 110% → Scale
  hold: 0.9, // 90–110% → Hold
  change: 0.6, // 60–90% → Change; ≤ 60% → Stop
};

export const BAND_ACTIONS: Record<Band, string> = {
  Scale: 'Pull Stretch pilots forward (E3 to 80 accounts, more E4 slots).',
  Hold: 'Hold the plan; weekly collections and UTR review.',
  Change: 'Collections sprint: chase every invoice due before T and every receipt without a UTR.',
  Stop: 'Escalate to the fest head; invoice pre-fest deliverables now (60% milestone at T−6).',
};

/** Projection of pre-fest banked cash (v6 window realisation). */
export const PROJECTION = {
  collectDueBeforeFest: 0.6, // ASSUMPTION: invoices due before T clear on time (v6 renewal_on_time 0.6)
  prefestShareNormal: 0.25, // PRIMARY: under 25% of sponsor money arrives pre-fest on normal terms
  prefestShareAdvance: 0.75, // DERIVED: 50% advance accepters bank 0.5 + 0.5 × 0.5 before T
  openRealisation: 0.2625, // ASSUMPTION: W2 new-deal realisation (0.35 × 0.75)
  winRateWarm: 0.5182, // DATA-based: v6 warm conversion used for E2
  winRateCold: 0.0, // DATA: cold 0 of 33 opportunities in 2025
  winRateIntent: 0.1, // ASSUMPTION: E3 meeting → cash deal
  slotFill: 0.3, // ASSUMPTION: E4 slots sold and paid at booking
};

/** Channels that count as warm access (originating campaign channel). */
export const WARM_CHANNELS = ['introduction', 'web_inbound', 'renewal', 'referral'];

/** Channel alert rules on resolved opportunities (confirmed + lost + withdrawn). */
export const CHANNEL_RULES = {
  minResolved: 3,
  scaleWinRate: 0.5,
  changeWinRate: 0.2,
  stopMinOpps: 5,
};

/** Stall rules (pre-registered 14-day rule). */
export const STALL = {
  negotiatingDays: 10,
  noMoveDays: 14,
  ghostingDays: 7,
  procurementValueInr: 100_000,
  procurementNetDays: 45,
};

/** The six v6 leading signals (Slide 3). Bands: > scaleAbove Scale; ≥ holdFrom Hold; > stopAtOrBelow Change; else Stop. */
export interface Signal {
  id: 'warm_leads' | 'renewal_lois' | 'advance_accepted' | 'intent_engaged' | 'slots_paid' | 'banked_t5';
  idea: string;
  signal: string;
  decisionWeek: number; // Wk 1 = T−12
  plan: number;
  scaleAbove: number;
  holdFrom: number;
  stopAtOrBelow: number;
  unit: 'per_week' | 'count' | 'share' | 'inr';
  owner: string;
  actions: Record<Band, string>;
}

export const SIGNALS: Signal[] = [
  {
    id: 'warm_leads',
    idea: 'E2',
    signal: 'Warm leads per week',
    decisionWeek: 3,
    plan: 4.8183,
    scaleAbove: 5.7819,
    holdFrom: 4.0955,
    stopAtOrBelow: 2.4091,
    unit: 'per_week',
    owner: 'Nisha; Kabir sources',
    actions: {
      Scale: 'Add 5 alumni connectors',
      Hold: 'Hold; keep one peer-intro ask in every proof meeting',
      Change: 'Move asks to alumni at manager level or above',
      Stop: 'Run-rate only; reassign hours to E1 and E4',
    },
  },
  {
    id: 'renewal_lois',
    idea: 'E1',
    signal: 'Renewal LOIs, of 24',
    decisionWeek: 4,
    plan: 8.4,
    scaleAbove: 10.08,
    holdFrom: 7.14,
    stopAtOrBelow: 4.2,
    unit: 'count',
    owner: 'Riya, Kabir',
    actions: {
      Scale: 'Offer a 2-year rate lock for full upfront',
      Hold: 'Hold; push signed renewals to invoice by T−7',
      Change: 'Split-commitment slot pitch to the undecided',
      Stop: 'Treat remaining renewals as new prospects',
    },
  },
  {
    id: 'advance_accepted',
    idea: 'E5',
    signal: 'Advance accepted, first 15 proposals',
    decisionWeek: 4,
    plan: 0.35,
    scaleAbove: 0.42,
    holdFrom: 0.2975,
    stopAtOrBelow: 0.175,
    unit: 'share',
    owner: 'Meera',
    actions: {
      Scale: 'Make the 50% advance clause the default',
      Hold: 'Hold; keep alternating proposals with and without the clause',
      Change: 'Lead with the perk (prime booth, 10% bonus inventory) or offer the 60% milestone split',
      Stop: 'Drop the clause; switch to milestone invoicing at T−6',
    },
  },
  {
    id: 'intent_engaged',
    idea: 'E3',
    signal: 'Funded-startup pilot accounts engaged, of 40',
    decisionWeek: 4,
    plan: 8,
    scaleAbove: 9.6,
    holdFrom: 6.8,
    stopAtOrBelow: 4.0,
    unit: 'count',
    owner: 'Kabir; associates research',
    actions: {
      Scale: 'Scale the pilot to 80 accounts',
      Hold: 'Hold the capped pilot at 40',
      Change: 'Change the trigger type and second contact',
      Stop: 'Close the pilot (≈ 2025 cold rate)',
    },
  },
  {
    id: 'slots_paid',
    idea: 'E4',
    signal: 'Slots paid, of first 15 offered',
    decisionWeek: 6,
    plan: 4.5,
    scaleAbove: 5.4,
    holdFrom: 3.825,
    stopAtOrBelow: 2.25,
    unit: 'count',
    owner: 'Associates under Meera',
    actions: {
      Scale: 'Open 10 more slots',
      Hold: 'Hold; sell the remaining 15',
      Change: 'Bundle 2 events per slot; cut the price toward ₹35k',
      Stop: 'Fold slots into packages',
    },
  },
  {
    id: 'banked_t5',
    idea: 'Cash',
    signal: 'Banked by T−5 (UTR)',
    decisionWeek: 8,
    plan: 926_260,
    scaleAbove: 1_018_890,
    holdFrom: 833_630,
    stopAtOrBelow: 555_760,
    unit: 'inr',
    owner: 'Riya',
    actions: BAND_ACTIONS,
  },
];

export function signalBand(s: Signal, v: number): Band {
  if (v > s.scaleAbove) return 'Scale';
  if (v >= s.holdFrom) return 'Hold';
  if (v > s.stopAtOrBelow) return 'Change';
  return 'Stop';
}

export function bandFor(ratio: number): Band {
  if (ratio > CASH_BANDS.scale) return 'Scale';
  if (ratio >= CASH_BANDS.hold) return 'Hold';
  if (ratio > CASH_BANDS.change) return 'Change';
  return 'Stop';
}
