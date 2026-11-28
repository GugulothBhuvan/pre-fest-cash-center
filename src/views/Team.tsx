// Team: who holds what. Confirmed money, open pipeline, stuck deals and open tasks per person, with a flag when one
// person carries far more open deals than the rest. The head can hand a stuck deal to someone with room.
import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, MessageSquarePlus, UserPlus } from 'lucide-react';
import { useStore } from '../state/store';
import { cashPosition, isStalled, snapshot, sum, ts } from '../engine/engine';
import { lakh, STAGE_LABEL } from '../lib/format';
import { initials, personColor, firstName } from '../lib/people';

interface Row {
  name: string;
  confirmed: number;
  confirmedValue: number;
  open: number;
  openValue: number;
  stuck: Array<{ id: string; brand: string; stage: string; days: number; value: number }>;
  banked: number | null;
  tasks: number;
  touches7: number;
}

export default function Team() {
  const s = useStore();
  const isHead = s.role === 'head';
  const rows = useMemo<Row[]>(() => {
    const snap = snapshot(s.live, s.asOf);
    const c = cashPosition(s.live, s.asOf);
    const banked = new Set(c.ids.banked);
    const weekAgo = snap.cut - 7 * 86_400_000;
    const idByOwner = new Map<string, string>();
    for (const b of s.live.tables.brands) idByOwner.set(b.owner_name, b.owner_id);
    const out: Row[] = s.people.map((name) => {
      const mine = snap.opps.filter((o) => o.owner_name === name);
      const conf = mine.filter((o) => o.stage === 'partner_confirmed');
      const open = mine.filter((o) => o.open);
      const oid = idByOwner.get(name);
      return {
        name,
        confirmed: conf.length,
        confirmedValue: sum(conf.map((o) => o.confirmed_value_inr)),
        open: open.length,
        openValue: sum(open.map((o) => o.proposed_value_inr)),
        stuck: open
          .filter(isStalled)
          .sort((a, b) => b.proposed_value_inr - a.proposed_value_inr)
          .map((o) => ({ id: o.opportunity_id, brand: o.brand_name, stage: o.stage, days: o.days_in_stage, value: o.proposed_value_inr })),
        banked: s.live.payments_recorded ? sum(mine.filter((o) => banked.has(o.opportunity_id)).map((o) => snap.payments.get(o.opportunity_id)?.received_inr ?? 0)) : null,
        tasks: s.tasks.filter((t) => t.status === 'open' && t.owner === name).length,
        touches7: oid ? snap.interactions.filter((i) => i.owner_id === oid && ts(i.occurred_at) > weekAgo).length : 0,
      };
    });
    return out.filter((r) => r.open + r.confirmed > 0).sort((a, b) => b.confirmedValue - a.confirmedValue);
  }, [s.live, s.asOf, s.people, s.tasks]);

  const avgOpen = rows.length ? sum(rows.map((r) => r.open)) / rows.length : 0;
  const maxOpen = Math.max(1, ...rows.map((r) => r.open));
  const overloaded = (r: Row) => r.open >= Math.max(4, avgOpen * 1.4) || r.stuck.length >= 3;
  const lightest = [...rows].sort((a, b) => a.open - b.open)[0];
  const totals = {
    confirmed: sum(rows.map((r) => r.confirmedValue)),
    open: sum(rows.map((r) => r.openValue)),
    stuck: sum(rows.map((r) => r.stuck.length)),
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="muted max-w-[640px] text-[13.5px]">
          {rows.length} people hold {lakh(totals.open)} of open asks and {lakh(totals.confirmed)} confirmed. {totals.stuck} deal{totals.stuck === 1 ? '' : 's'} have not moved in too long.
        </p>
        <div className="flex gap-2">
          <button className="btn" onClick={() => s.setActivity({ kind: 'log' })}>
            <MessageSquarePlus size={15} /> Log activity
          </button>
          <button className="btn btn-primary" onClick={() => s.setActivity({ kind: 'lead' })}>
            <UserPlus size={15} /> New lead
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {rows.map((r) => (
          <PersonCard key={r.name} r={r} maxOpen={maxOpen} flag={overloaded(r)} isHead={isHead} suggest={lightest && lightest.name !== r.name ? lightest.name : null} />
        ))}
      </div>
      {rows.length === 0 && <p className="card muted p-6 text-center text-[13.5px]">No owners found in this dataset at this date.</p>}
    </div>
  );
}

function PersonCard({ r, maxOpen, flag, isHead, suggest }: { r: Row; maxOpen: number; flag: boolean; isHead: boolean; suggest: string | null }) {
  const s = useStore();
  const [showAll, setShowAll] = useState(false);
  const load = r.open / maxOpen;
  const list = showAll ? r.stuck : r.stuck.slice(0, 3);
  return (
    <section className="card flex flex-col gap-4 p-5" aria-label={r.name}>
      <header className="flex items-center gap-3">
        <span className="avatar !h-10 !w-10 !text-[13px]" style={{ background: personColor(r.name) }}>
          {initials(r.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{r.name}</div>
          <div className="faint text-[12px]">
            {r.touches7} touch{r.touches7 === 1 ? '' : 'es'} logged in the last 7 days · {r.tasks} open task{r.tasks === 1 ? '' : 's'}
          </div>
        </div>
        {flag && (
          <span className="pill" style={{ background: 'var(--serious-soft)', color: 'var(--serious-ink)' }} title="Carries many more open or stuck deals than the team average">
            <AlertTriangle size={12} /> Overloaded
          </span>
        )}
      </header>

      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Confirmed" value={lakh(r.confirmedValue)} sub={`${r.confirmed} deal${r.confirmed === 1 ? '' : 's'}`} />
        <Stat label="Open asks" value={lakh(r.openValue)} sub={`${r.open} deal${r.open === 1 ? '' : 's'}`} />
        <Stat label={r.banked === null ? 'Stuck' : 'Banked'} value={r.banked === null ? String(r.stuck.length) : lakh(r.banked)} sub={r.banked === null ? 'deals' : 'with bank ref'} />
      </dl>

      <div>
        <div className="mb-1 flex justify-between text-[12px]">
          <span className="muted font-medium">Open deal load</span>
          <span className="num faint">{r.open} open</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--surface-2)' }}>
          <div className="h-full rounded-full" style={{ width: `${Math.max(4, load * 100)}%`, background: flag ? 'var(--serious)' : 'var(--grad)' }} />
        </div>
      </div>

      <div className="grid gap-2">
        <div className="lbl">Stuck deals {r.stuck.length > 0 && <span className="num">({r.stuck.length})</span>}</div>
        {r.stuck.length === 0 && <p className="faint text-[13px]">Nothing stuck. Good.</p>}
        {list.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
            <button className="min-w-0 flex-1 text-left" onClick={() => s.openDeal(d.id)}>
              <div className="truncate text-[13.5px] font-semibold">{d.brand}</div>
              <div className="faint text-[12px]">
                {STAGE_LABEL[d.stage] ?? d.stage} for {d.days} days · {lakh(d.value)}
              </div>
            </button>
            {isHead && suggest && (
              <button
                className="btn !min-h-[32px] !px-2.5 text-[12.5px]"
                title={`Hand this deal to ${suggest}, who has the fewest open deals`}
                onClick={() => {
                  if (window.confirm(`Move ${d.brand} from ${r.name} to ${suggest}?`)) s.editDeal({ opportunity_id: d.id, changes: { owner_name: suggest } });
                }}
              >
                <ArrowRightLeft size={13} /> {firstName(suggest)}
              </button>
            )}
          </div>
        ))}
        {r.stuck.length > 3 && (
          <button className="faint justify-self-start text-[12.5px] font-semibold" onClick={() => setShowAll((x) => !x)}>
            {showAll ? 'Show fewer' : `Show all ${r.stuck.length}`}
          </button>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: 'var(--surface-3)' }}>
      <dt className="faint text-[11.5px] font-semibold">{label}</dt>
      <dd className="display num text-[18px] font-semibold leading-tight">{value}</dd>
      <dd className="faint text-[11.5px]">{sub}</dd>
    </div>
  );
}
