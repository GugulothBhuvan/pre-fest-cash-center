const full = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** ₹22,40,000 */
export function inr(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `₹${full.format(Math.round(n))}`;
}

/** ₹22.4L (lakhs), ₹45k under one lakh */
export function lakh(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 100_000) return `${sign}₹${(a / 100_000).toFixed(digits)}L`;
  if (a >= 1000) return `${sign}₹${Math.round(a / 1000)}k`;
  return `${sign}₹${Math.round(a)}`;
}

export function pct(x: number | null | undefined, digits = 0): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  return `${(x * 100).toFixed(digits)}%`;
}

export const STAGE_LABEL: Record<string, string> = {
  prospecting: 'Prospecting',
  contacted: 'Contacted',
  proposal_sent: 'Proposal sent',
  negotiating: 'Negotiating',
  partner_confirmed: 'Confirmed',
  lost: 'Lost',
  withdrawn: 'Withdrawn',
};

export function shortDate(d: string | null | undefined): string {
  if (!d) return '—';
  const dt = new Date(`${d.slice(0, 10)}T12:00:00Z`);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
