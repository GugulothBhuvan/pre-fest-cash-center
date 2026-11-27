import type { ReactNode } from 'react';
import { CircleAlert, Clock, Info, OctagonX, PauseCircle, RefreshCw, TrendingUp } from 'lucide-react';
import type { AlertLevel } from '../engine/alerts';
import { useStore } from '../state/store';
import { BAND_PLAIN } from '../lib/terms';

export function Card({ title, subtitle, right, children, className = '', pad = true }: { title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3 pb-2">
          <div className="min-w-0">
            {title && <h2 className="text-[13px] font-semibold tracking-tight">{title}</h2>}
            {subtitle && <p className="muted mt-0.5 text-xs">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      <div className={pad ? 'px-4 pb-4' : ''}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, sub, tone, note }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'muted' | 'accent'; note?: string }) {
  return (
    <div className="card min-w-0 px-3.5 py-3" title={note}>
      <div className="muted truncate text-[11px] font-medium uppercase tracking-wide">{label}</div>
      <div className={`num mt-1 text-[22px] font-semibold leading-tight ${tone === 'muted' ? 'faint' : ''}`} style={tone === 'accent' ? { color: 'var(--accent)' } : undefined}>
        {value}
      </div>
      {sub && <div className="muted mt-0.5 text-xs leading-snug">{sub}</div>}
    </div>
  );
}

const LEVEL: Record<AlertLevel, { color: string; Icon: typeof TrendingUp }> = {
  Scale: { color: 'var(--good)', Icon: TrendingUp },
  Hold: { color: 'var(--text-2)', Icon: PauseCircle },
  Change: { color: 'var(--serious)', Icon: RefreshCw },
  Stop: { color: 'var(--critical)', Icon: OctagonX },
  Pending: { color: 'var(--text-3)', Icon: Clock },
  Info: { color: 'var(--accent)', Icon: Info },
};

export function Badge({ level, children }: { level: AlertLevel; children?: ReactNode }) {
  const { color, Icon } = LEVEL[level];
  const { mode } = useStore();
  if (children === undefined && mode === 'simple') children = BAND_PLAIN[level];
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={{ color, borderColor: color }}>
      <Icon size={12} aria-hidden />
      {children ?? level}
    </span>
  );
}

export function Tag({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'warn' | 'accent' }) {
  const style =
    tone === 'warn'
      ? { color: 'var(--serious)', borderColor: 'var(--serious)' }
      : tone === 'accent'
        ? { color: 'var(--accent)', borderColor: 'var(--accent)' }
        : { color: 'var(--text-2)', borderColor: 'var(--border)' };
  return (
    <span className="inline-flex items-center rounded border px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide" style={style}>
      {children}
    </span>
  );
}

/** Row-id citations. Opportunity ids open the deal drawer. */
export function Cites({ ids, max = 12, label = 'Rows' }: { ids: string[]; max?: number; label?: string }) {
  const { openDeal } = useStore();
  const u = [...new Set(ids)];
  if (!u.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      <span className="faint mr-0.5 text-[11px]">{label}:</span>
      {u.slice(0, max).map((id) =>
        /^O\d+/.test(id) ? (
          <button key={id} className="chip" onClick={() => openDeal(id)} title={`Open ${id}`}>
            {id}
          </button>
        ) : (
          <span key={id} className="chip">
            {id}
          </span>
        ),
      )}
      {u.length > max && (
        <span className="faint text-[11px]" title={u.slice(max).join(', ')}>
          +{u.length - max} more
        </span>
      )}
    </div>
  );
}

export function NotRecorded({ children = 'not recorded' }: { children?: ReactNode }) {
  return (
    <span className="faint inline-flex items-center gap-1 text-xs italic" title="This field does not exist in the source data. It is never estimated.">
      <CircleAlert size={12} aria-hidden />
      {children}
    </span>
  );
}

export function Progress({ value, goal, color = 'var(--accent)' }: { value: number; goal: number; color?: string }) {
  const p = goal > 0 ? Math.min(1, value / goal) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-2)' }} role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full" style={{ width: `${p * 100}%`, background: color }} />
    </div>
  );
}
