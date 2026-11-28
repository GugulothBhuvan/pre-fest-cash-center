// People helpers: role labels, initials and a stable avatar colour per person.
import type { UserRole } from './supabase';

export const ROLE_LABEL: Record<UserRole, string> = {
  head: 'Head of Spons',
  core_member: 'Core',
  associate: 'Coordinator',
};

export const ROLE_SCOPE: Record<UserRole, string> = {
  head: 'Sees the whole team, sets targets, reassigns deals',
  core_member: 'Owns a set of brands and deals, sees team numbers',
  associate: 'Works their own to-dos and logs activity',
};

const FIXED: Record<string, string> = {
  'Kabir Shah': '#0369A1',
  'Riya Kapoor': '#BE185D',
  'Nisha Rao': '#B45309',
  'Meera Iyer': '#4D7C0F',
  'Sponsorship lead': '#7C3AED',
};
const PALETTE = ['#2563EB', '#0F766E', '#9333EA', '#C2410C', '#0E7490', '#4338CA', '#A21CAF', '#15803D'];

export function personColor(name: string | null | undefined): string {
  const n = (name ?? '').trim();
  if (FIXED[n]) return FIXED[n];
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function initials(name: string | null | undefined): string {
  const n = (name ?? '').replace(/@.*/, '').trim();
  if (!n) return '?';
  const parts = n.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}
