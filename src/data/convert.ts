// Converts the CampusFest source workbook (or CSV copies of its tables) into a RawDataset.
// Used by scripts/convert-xlsx.ts at build time and by the in-app upload. Never mutates the source.
import { ALL_STAGES, type EventInfo, type RawDataset, type TableKey, type Tables } from '../engine/types';
import { DataIntegrityError, dedupe, ID_COLUMNS, ts } from '../engine/engine';

export const SHEET_TO_TABLE: Record<string, TableKey> = {
  Targets: 'targets',
  Brands: 'brands',
  'Sponsor contacts': 'contacts',
  'Sponsor campaigns': 'campaigns',
  'Sponsor interactions': 'interactions',
  'Brand qualification': 'qualification',
  'Partner opportunities': 'opportunities',
  'Opportunity history': 'opp_history',
  'Sponsor activations': 'activations',
};

/** CSV file names used by the source pack's CSV copy. */
export const CSV_TO_TABLE: Record<string, TableKey | 'event'> = {
  'event.csv': 'event',
  'targets.csv': 'targets',
  'brands.csv': 'brands',
  'contacts.csv': 'contacts',
  'sponsor_contacts.csv': 'contacts',
  'sponsor_campaigns.csv': 'campaigns',
  'sponsor_interactions.csv': 'interactions',
  'brand_qualification_history.csv': 'qualification',
  'brand_qualification.csv': 'qualification',
  'opportunities.csv': 'opportunities',
  'partner_opportunities.csv': 'opportunities',
  'opportunity_history.csv': 'opp_history',
  'sponsor_activations.csv': 'activations',
};

export const REQUIRED_COLUMNS: Record<TableKey, string[]> = {
  targets: ['effective_at', 'qualified_brands_goal', 'confirmed_partnerships_goal', 'target_version'],
  brands: ['brand_name', 'industry', 'owner_name', 'created_at', 'brand_id', 'owner_id'],
  contacts: ['contact_name', 'job_title', 'brand_name', 'created_at', 'contact_id', 'brand_id'],
  campaigns: ['campaign_name', 'channel', 'owner_name', 'created_at', 'sponsor_campaign_id'],
  interactions: ['brand_name', 'campaign_name', 'channel', 'event_type', 'outcome', 'occurred_at', 'interaction_id', 'attempt_id', 'origin_interaction_id', 'brand_id', 'contact_id', 'sponsor_campaign_id'],
  qualification: ['brand_name', 'qualification_status', 'effective_at', 'history_id', 'brand_id'],
  opportunities: ['opportunity_name', 'brand_name', 'originating_campaign_name', 'support_type', 'created_at', 'opportunity_id', 'brand_id', 'sponsor_campaign_id'],
  opp_history: ['opportunity_name', 'brand_name', 'stage', 'proposed_value_inr', 'confirmed_value_inr', 'owner_name', 'effective_at', 'history_id', 'opportunity_id', 'brand_id'],
  activations: ['brand_name', 'opportunity_name', 'linked_at', 'activation_id', 'brand_id', 'opportunity_id'],
};

const NUMERIC = new Set(['qualified_brands_goal', 'confirmed_partnerships_goal', 'proposed_value_inr', 'confirmed_value_inr', 'banked_cash_goal_inr']);
const ID_LIKE = /(_id|_version)$/;

/** Excel serial (days since 1899-12-30, wall clock) → ISO string in IST. */
export function excelSerialToIso(serial: number, dateOnly = false): string {
  const ms = Math.round((serial - 25569) * 86_400_000 / 1000) * 1000;
  const iso = new Date(ms).toISOString(); // UTC components == wall-clock components
  return dateOnly ? iso.slice(0, 10) : `${iso.slice(0, 19)}+05:30`;
}

function normDate(v: unknown, dateOnly: boolean): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return excelSerialToIso(v, dateOnly);
  if (v instanceof Date) return excelSerialToIso(v.getTime() / 86_400_000 + 25569, dateOnly);
  const s = String(v).trim();
  if (dateOnly) return s.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00+05:30`;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (m) return `${m[1]}T${m[2]}${m[3] ?? ':00'}${m[5] ? (m[5] === 'Z' ? 'Z' : m[5].length === 5 ? `${m[5].slice(0, 3)}:${m[5].slice(3)}` : m[5]) : '+05:30'}`;
  return s; // left as-is; validation reports it
}

export function normaliseRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k0, v] of Object.entries(row)) {
    const k = k0.trim();
    if (!k || k.startsWith('__EMPTY')) continue;
    if (k.endsWith('_at')) out[k] = normDate(v, false);
    else if (k === 'history_start' || k === 'history_end') out[k] = normDate(v, true);
    else if (NUMERIC.has(k)) out[k] = v === null || v === '' || v === undefined ? 0 : Number(v);
    else if (k === 'fictional') out[k] = v === true || String(v).toLowerCase() === 'true';
    else if (v === '' || v === undefined) out[k] = null;
    else if (ID_LIKE.test(k) && v !== null) out[k] = String(v);
    else out[k] = v;
  }
  return out;
}

function isBlank(r: Record<string, unknown>) {
  return Object.values(r).every((v) => v === null || v === undefined || v === '');
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function validateTables(tables: Partial<Tables>, event?: EventInfo): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const key of Object.keys(REQUIRED_COLUMNS) as TableKey[]) {
    const rows = tables[key] as Record<string, unknown>[] | undefined;
    if (!rows) {
      errors.push(`Missing table "${key}"`);
      continue;
    }
    if (!rows.length && key !== 'activations') warnings.push(`Table "${key}" is empty`);
    const cols = new Set(rows.flatMap((r) => Object.keys(r)));
    const missing = REQUIRED_COLUMNS[key].filter((c) => !cols.has(c));
    if (rows.length && missing.length) errors.push(`${key}: missing columns ${missing.join(', ')}`);
    try {
      dedupe(rows, ID_COLUMNS[key]);
    } catch (e) {
      if (e instanceof DataIntegrityError) errors.push(`${key}: ${e.message}`);
      else throw e;
    }
    rows.forEach((r, i) => {
      for (const [k, v] of Object.entries(r)) {
        if (k.endsWith('_at') && v !== null && Number.isNaN(ts(String(v)))) errors.push(`${key} row ${i + 2}: ${k} "${v}" is not a date`);
        if (NUMERIC.has(k) && Number.isNaN(Number(v))) errors.push(`${key} row ${i + 2}: ${k} "${v}" is not a number`);
      }
    });
  }
  const oh = (tables.opp_history ?? []) as Tables['opp_history'];
  const oppIds = new Set((tables.opportunities ?? []).map((o) => o.opportunity_id));
  const brandIds = new Set((tables.brands ?? []).map((b) => b.brand_id));
  oh.forEach((h, i) => {
    if (!ALL_STAGES.includes(h.stage)) errors.push(`opp_history row ${i + 2}: unknown stage "${h.stage}"`);
    if (oppIds.size && !oppIds.has(h.opportunity_id)) errors.push(`opp_history row ${i + 2}: opportunity_id ${h.opportunity_id} not in opportunities`);
  });
  (tables.opportunities ?? []).forEach((o, i) => {
    if (brandIds.size && !brandIds.has(o.brand_id)) errors.push(`opportunities row ${i + 2}: brand_id ${o.brand_id} not in brands`);
    if (o.support_type && !['cash', 'in_kind'].includes(o.support_type)) warnings.push(`opportunities row ${i + 2}: support_type "${o.support_type}" is neither cash nor in_kind`);
  });
  if (event && Number.isNaN(ts(event.event_starts_at))) errors.push('event: event_starts_at is not a date');
  return { errors: dedupeMsgs(errors), warnings };
}

function dedupeMsgs(m: string[]) {
  const seen = new Set<string>();
  return m.filter((x) => (seen.has(x) ? false : (seen.add(x), true)));
}

/** Build a RawDataset from sheet-name → rows (rows as produced by SheetJS sheet_to_json with raw values). */
export function buildDataset(
  sheets: Record<string, Record<string, unknown>[]>,
  meta: { id: string; label: string; source: string },
): { dataset: RawDataset | null; validation: ValidationResult } {
  const tables: Partial<Tables> = {};
  let event: EventInfo | undefined;
  for (const [name, rows0] of Object.entries(sheets)) {
    const rows = rows0.map(normaliseRow).filter((r) => !isBlank(r));
    const key: TableKey | 'event' | undefined = (SHEET_TO_TABLE as Record<string, TableKey | undefined>)[name] ?? (CSV_TO_TABLE[name.toLowerCase()] as TableKey | 'event' | undefined) ?? (name === 'Event' ? 'event' : undefined);
    if (key === 'event') event = rows[0] as unknown as EventInfo;
    else if (key) (tables as Record<string, unknown>)[key] = rows;
  }
  if (!tables.activations) tables.activations = [];
  const validation = validateTables(tables, event);
  if (!event) validation.errors.push('Missing "Event" sheet / event.csv (event_name, history_start, history_end, event_starts_at, ...)');
  if (validation.errors.length) return { dataset: null, validation };
  const dataset: RawDataset = {
    id: meta.id,
    label: meta.label,
    synthetic: Boolean(event!.fictional),
    source: meta.source,
    payments_recorded: false,
    event: event!,
    tables: tables as Tables,
    payments: [],
    stall_reasons: {},
  };
  return { dataset, validation };
}
