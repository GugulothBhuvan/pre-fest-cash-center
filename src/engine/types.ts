// Shared schema for every dataset the app can load (2025 source, 2026 synthetic plan, uploads).
// Field names follow the CampusFest 2025 field guide exactly so uploads of the same schema just work.

export type Stage =
  | 'prospecting'
  | 'contacted'
  | 'proposal_sent'
  | 'negotiating'
  | 'partner_confirmed'
  | 'lost'
  | 'withdrawn';

export const STAGE_ORDER: Stage[] = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed'];
export const ALL_STAGES: Stage[] = [...STAGE_ORDER, 'lost', 'withdrawn'];
export const CLOSED: ReadonlySet<Stage> = new Set<Stage>(['partner_confirmed', 'lost', 'withdrawn']);

export type StallCause = 'budget_freeze' | 'roi_skepticism' | 'ghosting' | 'procurement_net60';
export const STALL_CAUSES: StallCause[] = ['budget_freeze', 'roi_skepticism', 'ghosting', 'procurement_net60'];

export interface EventInfo {
  event_name: string;
  history_start: string; // YYYY-MM-DD
  history_end: string; // YYYY-MM-DD (last date with data)
  event_starts_at: string; // ISO +05:30
  event_ends_at: string;
  timezone: string;
  currency: string;
  fictional: boolean;
}

export interface Target {
  effective_at: string;
  qualified_brands_goal: number;
  confirmed_partnerships_goal: number;
  target_version: string;
  banked_cash_goal_inr?: number | null; // 2026 plan only
}

export interface Brand {
  brand_id: string;
  brand_name: string;
  industry: string;
  owner_name: string;
  owner_id: string;
  created_at: string;
  pool?: string | null; // 2026 plan only
  engine?: string | null; // 2026 plan only
}

export interface Contact {
  contact_id: string;
  contact_name: string;
  job_title: string;
  brand_name: string;
  brand_id: string;
  created_at: string;
}

export interface Campaign {
  sponsor_campaign_id: string;
  campaign_name: string;
  channel: string;
  objective: string;
  audience: string;
  owner_name: string;
  owner_id: string;
  planned_start_at: string;
  planned_end_at: string;
  created_at: string;
}

export interface Interaction {
  interaction_id: string;
  attempt_id: string;
  origin_interaction_id: string | null;
  brand_id: string;
  brand_name: string;
  contact_id: string;
  contact_name: string;
  campaign_name: string;
  channel: string;
  event_type: string;
  outcome: string;
  summary: string;
  occurred_at: string;
  sponsor_campaign_id: string;
  owner_id: string;
}

export interface Qualification {
  history_id: string;
  brand_id: string;
  brand_name: string;
  qualification_status: string;
  reason: string;
  source_campaign_name: string;
  effective_at: string;
  sponsor_campaign_id: string;
}

export interface Opportunity {
  opportunity_id: string;
  opportunity_name: string;
  brand_id: string;
  brand_name: string;
  primary_contact_id: string;
  primary_contact_name: string;
  originating_campaign_name: string;
  sponsor_campaign_id: string;
  support_type: string; // cash | in_kind
  created_at: string;
  window?: string | null; // 2026 plan only: W1 / W2 / W3
  engine?: string | null; // 2026 plan only: E1–E4 (source idea)
  terms_offer?: boolean | null; // 2026 plan only: E5 50% advance clause offered at proposal
}

export interface OppVersion {
  history_id: string;
  opportunity_id: string;
  opportunity_name: string;
  brand_id: string;
  brand_name: string;
  stage: Stage;
  proposed_value_inr: number;
  confirmed_value_inr: number;
  owner_name: string;
  owner_id: string;
  effective_at: string;
}

export interface Activation {
  activation_id: string;
  brand_id: string;
  brand_name: string;
  opportunity_id: string;
  opportunity_name: string;
  attendee_campaign_name: string;
  attendee_campaign_id: string;
  activation_note: string;
  linked_at: string;
}

/** Payment terms exist only in the 2026 synthetic plan. 2025 source data has none. */
export interface PaymentTerms {
  opportunity_id: string;
  advance_pct: number; // 0-100
  invoice_date: string | null; // YYYY-MM-DD
  invoiced_inr: number | null;
  due_date: string | null;
  received_inr: number;
  receipt_date: string | null;
  utr_recorded: boolean; // bank reference present → counts as banked
}

export interface Tables {
  targets: Target[];
  brands: Brand[];
  contacts: Contact[];
  campaigns: Campaign[];
  interactions: Interaction[];
  qualification: Qualification[];
  opportunities: Opportunity[];
  opp_history: OppVersion[];
  activations: Activation[];
}

export type TableKey = keyof Tables;

export interface RawDataset {
  id: string;
  label: string;
  synthetic: boolean;
  synthetic_note?: string;
  source: string;
  payments_recorded: boolean;
  event: EventInfo;
  tables: Tables;
  payments: PaymentTerms[]; // empty when not recorded
  stall_reasons: Record<string, StallCause>; // opportunity_id → recorded stall reason
  plan?: { campaign_start: string; windows: Record<string, { start: string; end: string; label: string }> };
}

export interface TableAudit {
  raw_rows: number;
  exact_duplicates_dropped: number;
  rows: number;
  duplicate_ids: string[];
}

export interface CleanDataset extends RawDataset {
  audit: Record<TableKey, TableAudit>;
}

export interface Task {
  id: string;
  title: string;
  owner: string;
  deadline: string; // YYYY-MM-DD
  deal_id: string | null;
  status: 'open' | 'done';
  created_at: string;
  source: 'manual' | 'stall_drawer' | 'copilot';
}

/** One user edit to a deal. Stage/value/owner edits become a new history version effective at `at`. */
export interface DealEdit {
  seq: number;
  opportunity_id: string;
  at: string; // ISO +05:30, the as-of end of day when the edit was made
  changes: Partial<Pick<OppVersion, 'stage' | 'proposed_value_inr' | 'confirmed_value_inr' | 'owner_name'>> & {
    support_type?: string;
  };
  payment?: Partial<Omit<PaymentTerms, 'opportunity_id'>>;
  stall_reason?: StallCause | null;
}
