import { useMemo, useState } from 'react';
import { Bot, Check, ClipboardPlus, Columns3, List, MessageSquarePlus, Pencil, Search, Stethoscope, Undo2, UserPlus } from 'lucide-react';
import { LEAD, useStore } from '../state/store';
import { useAuth } from '../auth/AuthContext';
import { addDays } from '../engine/engine';
import { Term } from '../components/Guide';
import { isStalled, snapshot } from '../engine/engine';
import { CAUSE_LABEL } from '../engine/stall';
import { ALL_STAGES, STAGE_ORDER, STALL_CAUSES, type PaymentTerms, type StallCause } from '../engine/types';
import { NotRecorded } from '../components/ui';
import { inr, lakh, shortDate, STAGE_LABEL } from '../lib/format';
import { initials, personColor } from '../lib/people';
import type { OppSnap } from '../engine/engine';

export default function Deals() {
  const { live, asOf, editDeal, edits, undoLastEdit, openDeal, me, addTask, askCopilot, notify, setActivity } = useStore();
  const { role, ownerName } = useAuth();
  const isAssociate = role === 'associate';
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<'board' | 'list'>(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 'list' : 'board'));
  const snap = useMemo(() => snapshot(live, asOf), [live, asOf]);
  const owners = useMemo(() => [...new Set(live.tables.opp_history.map((h) => h.owner_name))].sort(), [live]);
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('open');
  // Associates: locked to their own owner, can't change filter
  const [owner, setOwner] = useState(() => (me && me !== LEAD ? me : ''));
  const [staleOnly, setStaleOnly] = useState(false);
  const [showPay, setShowPay] = useState(false);
  const rec = live.payments_recorded;
  const edited = useMemo(() => new Set(edits.map((e) => e.opportunity_id)), [edits]);

  const rows = snap.opps
    .filter((o) => (stage === 'all' ? true : stage === 'open' ? o.open : o.stage === stage))
    .filter((o) => isAssociate ? o.owner_name === (ownerName ?? me) : (!owner || o.owner_name === owner))
    .filter((o) => !staleOnly || isStalled(o))
    .filter((o) => !q || `${o.opportunity_id} ${o.brand_name} ${o.originating_campaign_name}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.opportunity_id.localeCompare(b.opportunity_id));

  const pay = (id: string): PaymentTerms | undefined => snap.payments.get(id);
  const setPay = (id: string, patch: Partial<Omit<PaymentTerms, 'opportunity_id'>>) => editDeal({ opportunity_id: id, changes: {}, payment: patch });

  return (
    <div className="grid gap-3">
      <div className="card flex flex-wrap items-center gap-2 px-3 py-2">
        <label className="relative w-full sm:w-auto">
          <Search size={14} className="faint absolute left-2 top-2.5 sm:top-2" />
          <input className="input w-full pl-7 sm:w-48" placeholder="Search id, brand, campaign" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search deals" />
        </label>
        <select className="input min-w-[120px] flex-1 sm:flex-none" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage filter">
          <option value="all">All stages</option>
          <option value="open">Open only</option>
          {ALL_STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]}
            </option>
          ))}
        </select>
        <select className="input min-w-[120px] flex-1 sm:flex-none" value={owner} onChange={(e) => !isAssociate && setOwner(e.target.value)} aria-label="Owner filter" disabled={isAssociate}>
          <option value="">All owners</option>
          {owners.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[13px]">
          <input type="checkbox" checked={staleOnly} onChange={(e) => setStaleOnly(e.target.checked)} /> Stuck only
        </label>
        {rec && editing && (
          <label className="flex items-center gap-1.5 text-[13px]">
            <input type="checkbox" checked={showPay} onChange={(e) => setShowPay(e.target.checked)} /> Payment fields
          </label>
        )}
        {!editing && (
          <div role="group" aria-label="View" className="flex overflow-hidden rounded-[10px] border" style={{ borderColor: 'var(--border-strong)' }}>
            {(['board', 'list'] as const).map((v) => (
              <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className="inline-flex min-h-[38px] items-center gap-1.5 px-3 text-[13px] font-semibold" style={view === v ? { background: 'var(--accent-soft)', color: 'var(--accent-ink)' } : { color: 'var(--text-2)' }}>
                {v === 'board' ? <Columns3 size={14} /> : <List size={14} />} {v === 'board' ? 'Board' : 'List'}
              </button>
            ))}
          </div>
        )}
        <span className="muted num ml-auto text-xs">
          {rows.length} deals{editing ? ` · changes apply from ${shortDate(asOf)}` : ''}
        </span>
        {editing && (
          <button className="btn" disabled={!edits.length} onClick={undoLastEdit} title="Undo the last change">
            <Undo2 size={14} /> Undo ({edits.length})
          </button>
        )}
        <button className="btn" onClick={() => setActivity({ kind: 'log' })} title="Log a reply, meeting or intro">
          <MessageSquarePlus size={14} /> <span className="hidden sm:inline">Log activity</span>
        </button>
        <button className="btn btn-primary" onClick={() => setActivity({ kind: 'lead' })}>
          <UserPlus size={14} /> <span className="hidden sm:inline">New lead</span>
        </button>
        {/* Associates cannot edit deals */}
        {!isAssociate && (
          <button className={`btn ${editing ? 'btn-primary' : ''}`} onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
            {editing ? (
              <>
                <Check size={14} /> Done editing
              </>
            ) : (
              <>
                <Pencil size={14} /> Edit deals
              </>
            )}
          </button>
        )}
      </div>

      {!editing && view === 'board' && <Board rows={rows} stage={stage} onOpen={openDeal} edited={edited} />}

      {!editing && view === 'list' && (
        <ul className="grid gap-2" aria-label="Deals">
          {rows.length === 0 && <li className="card muted px-4 py-6 text-center text-[13px]">No deals match. Try "All owners" or "All stages".</li>}
          {rows.map((o) => {
            const p = pay(o.opportunity_id);
            const stuck = isStalled(o);
            const value = o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr;
            const received = p?.received_inr ?? 0;
            const needsRef = rec && received > 0 && !p?.utr_recorded;
            const owed = rec && o.stage === 'partner_confirmed' && o.support_type === 'cash' ? Math.max(0, (p?.invoiced_inr || value) - received) : 0;
            return (
              <li key={o.opportunity_id} className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-[13px]">
                <div className="min-w-[200px] flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{o.brand_name}</span>
                    <span className="faint num text-[11px]">{o.opportunity_id}</span>
                    {edited.has(o.opportunity_id) && <EditedDot />}
                  </div>
                  <div className="muted text-[12px]">
                    {STAGE_LABEL[o.stage]}
                    {o.support_type !== 'cash' ? <> · <Term k="inkind">in-kind</Term></> : ''}
                    {stuck ? (
                      <>
                        {' · '}
                        <span style={{ color: 'var(--serious)', fontWeight: 600 }}>stuck {o.days_in_stage} days</span>
                      </>
                    ) : (
                      ` · ${o.days_in_stage} days in this stage`
                    )}
                    {` · ${o.owner_name}`} · {o.warm ? <Term k="warm">warm</Term> : 'cold'}
                  </div>
                  {rec && o.stage === 'partner_confirmed' && o.support_type === 'cash' && (
                    <div className="text-[12px]" style={{ color: needsRef ? 'var(--serious)' : owed ? 'var(--text-2)' : 'var(--good)' }}>
                      {needsRef
                        ? `${lakh(received)} received, needs the bank reference`
                        : owed
                          ? `${lakh(owed)} still to come${p?.due_date ? `, due ${shortDate(p.due_date)}` : p?.invoice_date ? '' : ', not invoiced yet'}`
                          : 'Paid and bank-confirmed'}
                    </div>
                  )}
                </div>
                <span className="num w-20 text-right text-[14px] font-semibold">{lakh(value)}</span>
                <div className="flex flex-wrap gap-1.5">
                  {o.open && (
                    <button className="btn !min-h-0 !py-1 text-[12px]" onClick={() => openDeal(o.opportunity_id)}>
                      <Stethoscope size={13} /> {stuck ? 'Why stuck?' : 'Next step'}
                    </button>
                  )}
                  {needsRef && (
                    <button
                      className="btn btn-primary !min-h-0 !py-1 text-[12px]"
                      onClick={() => {
                        setPay(o.opportunity_id, { utr_recorded: true });
                        notify(`${o.brand_name}: marked bank-confirmed`, { tone: 'good', action: { label: 'Undo', run: undoLastEdit } });
                      }}
                    >
                      <Check size={13} /> Got bank reference
                    </button>
                  )}
                  <button
                    className="btn !min-h-0 !py-1 text-[12px]"
                    onClick={() => {
                      addTask({ title: `Follow up ${o.brand_name}`, owner: o.owner_name, deadline: addDays(asOf, 2), deal_id: o.opportunity_id, source: 'manual' });
                      notify(`Task added for ${o.brand_name}`, { tone: 'good' });
                    }}
                  >
                    <ClipboardPlus size={13} /> Task
                  </button>
                  <button
                    className="btn !min-h-0 !py-1 text-[12px]"
                    onClick={() =>
                      askCopilot(
                        owed && rec ? `Draft a payment reminder for ${o.opportunity_id}` : o.open ? `Draft a WhatsApp pitch for ${o.opportunity_id}` : `Tell me about ${o.opportunity_id}`,
                      )
                    }
                  >
                    <Bot size={13} /> {owed && rec ? 'Draft reminder' : o.open ? 'Draft message' : 'Ask'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <p className="card px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--accent)' }}>
          Editing: change a stage, value, owner or payment and every number updates. Each change is saved as a dated record and can be undone.
        </p>
      )}

      {editing && (
      <>
      <ul className="grid gap-2 sm:hidden" aria-label="Deals (editing)">
        {rows.map((o) => (
          <li key={o.opportunity_id} className="card px-3 py-2.5 text-[13px]">
            <div className="flex items-center gap-2">
              <button className="chip" onClick={() => openDeal(o.opportunity_id)}>
                {o.opportunity_id}
              </button>
              <span className="min-w-0 flex-1 truncate font-medium">{o.brand_name}</span>
              {edited.has(o.opportunity_id) && <EditedDot />}
              <span className="num font-semibold">{lakh(o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr)}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <select
                className="input flex-1"
                value={o.stage}
                aria-label={`Stage for ${o.opportunity_id}`}
                onChange={(e) => editDeal({ opportunity_id: o.opportunity_id, changes: { stage: e.target.value as typeof o.stage } })}
              >
                {ALL_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {STAGE_LABEL[st]}
                  </option>
                ))}
              </select>
              <span className="num text-xs" style={isStalled(o) ? { color: 'var(--serious)', fontWeight: 600 } : undefined}>
                {o.days_in_stage} d{isStalled(o) ? ' · stalled' : ''}
              </span>
            </div>
            <div className="faint mt-1 truncate text-[11.5px]">
              {o.owner_name} · {o.originating_campaign_name} · {o.warm ? 'warm' : 'cold'}
            </div>
          </li>
        ))}
      </ul>

      <div className="card scroll-x hidden max-h-[72vh] overflow-y-auto sm:block">
        <table className="tbl">
          <thead>
            <tr>
              <th className="sticky left-0 z-[2]" style={{ background: 'var(--surface)' }}>
                Deal
              </th>
              <th>Stage</th>
              <th className="r">Value</th>
              <th>Type</th>
              <th>Owner</th>
              <th className="r">Days</th>
              {live.plan && <th>Window</th>}
              {(showPay || !rec) && (
                <>
                  <th>Adv %</th>
                  <th>Invoice date</th>
                  <th className="r">Invoiced</th>
                  <th>Due</th>
                  <th className="r">Received</th>
                  <th>Receipt</th>
                </>
              )}
              {rec && <th>UTR</th>}
              <th>Stall reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => {
              const p = pay(o.opportunity_id);
              const stalled = isStalled(o);
              return (
                <tr key={o.opportunity_id} style={edited.has(o.opportunity_id) ? { background: 'var(--accent-soft)' } : undefined}>
                  <td className="sticky left-0 z-[1] min-w-[170px]" style={{ background: edited.has(o.opportunity_id) ? 'var(--accent-soft)' : 'var(--surface)' }}>
                    <button className="chip mr-1.5" onClick={() => openDeal(o.opportunity_id)} title="Open stall diagnostic">
                      {o.opportunity_id}
                    </button>
                    <span className="font-medium">{o.brand_name}</span>
                    {edited.has(o.opportunity_id) && <EditedDot />}
                    <div className="faint truncate text-[11px]" style={{ maxWidth: 220 }}>
                      {o.originating_campaign_name} · {o.warm ? 'warm' : 'cold'}
                    </div>
                  </td>
                  <td>
                    <select
                      className="input"
                      value={o.stage}
                      aria-label={`Stage for ${o.opportunity_id}`}
                      onChange={(e) => editDeal({ opportunity_id: o.opportunity_id, changes: { stage: e.target.value as typeof o.stage } })}
                    >
                      {ALL_STAGES.map((s) => (
                        <option key={s} value={s}>
                          {STAGE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="r">
                    <NumCell
                      money
                      value={o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr}
                      label={`Value for ${o.opportunity_id}`}
                      onCommit={(v) =>
                        editDeal({ opportunity_id: o.opportunity_id, changes: o.stage === 'partner_confirmed' ? { confirmed_value_inr: v, proposed_value_inr: v } : { proposed_value_inr: v } })
                      }
                    />
                  </td>
                  <td>
                    <select className="input" value={o.support_type} aria-label={`Support type for ${o.opportunity_id}`} onChange={(e) => editDeal({ opportunity_id: o.opportunity_id, changes: { support_type: e.target.value } })}>
                      <option value="cash">cash</option>
                      <option value="in_kind">in-kind</option>
                    </select>
                  </td>
                  <td>
                    <select className="input" value={o.owner_name} aria-label={`Owner for ${o.opportunity_id}`} onChange={(e) => editDeal({ opportunity_id: o.opportunity_id, changes: { owner_name: e.target.value } })}>
                      {[...new Set([...owners, o.owner_name])].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </td>
                  <td className="r num" style={stalled ? { color: 'var(--serious)', fontWeight: 600 } : undefined} title={stalled ? 'Stalled' : undefined}>
                    {o.days_in_stage}
                  </td>
                  {live.plan && <td className="num">{o.window ?? '—'}</td>}
                  {rec && showPay ? (
                    <>
                      <td>
                        <NumCell small value={p?.advance_pct ?? 0} label={`Advance % for ${o.opportunity_id}`} onCommit={(v) => setPay(o.opportunity_id, { advance_pct: Math.max(0, Math.min(100, v)) })} />
                      </td>
                      <td>
                        <DateCell value={p?.invoice_date ?? null} label={`Invoice date for ${o.opportunity_id}`} onCommit={(v) => setPay(o.opportunity_id, { invoice_date: v })} />
                      </td>
                      <td className="r">
                        <NumCell money value={p?.invoiced_inr ?? 0} label={`Invoiced amount for ${o.opportunity_id}`} onCommit={(v) => setPay(o.opportunity_id, { invoiced_inr: v })} />
                      </td>
                      <td>
                        <DateCell value={p?.due_date ?? null} label={`Due date for ${o.opportunity_id}`} onCommit={(v) => setPay(o.opportunity_id, { due_date: v })} />
                      </td>
                      <td className="r">
                        <NumCell money value={p?.received_inr ?? 0} label={`Received amount for ${o.opportunity_id}`} onCommit={(v) => setPay(o.opportunity_id, { received_inr: v, ...(v && !p?.receipt_date ? { receipt_date: asOf } : {}) })} />
                      </td>
                      <td>
                        <DateCell value={p?.receipt_date ?? null} label={`Receipt date for ${o.opportunity_id}`} onCommit={(v) => setPay(o.opportunity_id, { receipt_date: v })} />
                      </td>
                    </>
                  ) : !rec ? (
                    <td colSpan={6}>
                      <NotRecorded>payment fields not recorded in 2025 data</NotRecorded>
                    </td>
                  ) : null}
                  {rec && (
                    <td className="text-center">
                      <input type="checkbox" aria-label={`UTR recorded for ${o.opportunity_id}`} checked={Boolean(p?.utr_recorded)} disabled={!p?.received_inr} title={p?.received_inr ? `${inr(p.received_inr)} received` : 'Nothing received yet'} onChange={(e) => setPay(o.opportunity_id, { utr_recorded: e.target.checked })} />
                    </td>
                  )}
                  <td>
                    <select
                      className="input"
                      value={live.stall_reasons[o.opportunity_id] ?? ''}
                      aria-label={`Stall reason for ${o.opportunity_id}`}
                      onChange={(e) => editDeal({ opportunity_id: o.opportunity_id, changes: {}, stall_reason: (e.target.value || null) as StallCause | null })}
                    >
                      <option value="">— (heuristic)</option>
                      {STALL_CAUSES.map((c) => (
                        <option key={c} value={c}>
                          {CAUSE_LABEL[c]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </>
      )}
      {editing && <p className="faint text-[11.5px]">
        Every edit is stored as a dated change (localStorage, per dataset) and appended as a new history version effective at the as-of date, so earlier snapshots are unaffected and all metrics recompute
        immediately. Values shown: {lakh(rows.reduce((t, o) => t + (o.open ? o.proposed_value_inr : 0), 0))} open in this view.
      </p>}
    </div>
  );
}

function EditedDot() {
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 align-middle text-[10.5px] font-semibold" style={{ color: 'var(--accent)' }} title="Edited in this browser">
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} /> edited
    </span>
  );
}

function NumCell({ value, onCommit, label, small, money }: { value: number; onCommit: (v: number) => void; label: string; small?: boolean; money?: boolean }) {
  const [v, setV] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const commit = () => {
    if (v === null) return;
    const t = v.replace(/[,₹\s]/g, '').toLowerCase();
    const m = t.match(/^(\d+(?:\.\d+)?)(l|lakh|k)?$/);
    const n = m ? Number(m[1]) * (m[2]?.startsWith('l') ? 100_000 : m[2] === 'k' ? 1000 : 1) : NaN;
    if (!Number.isNaN(n) && n !== value) onCommit(n);
    setV(null);
  };
  return (
    <input
      className={`input num text-right ${small ? 'w-14' : 'w-24'}`}
      inputMode="numeric"
      aria-label={label}
      title={money ? `${inr(value)} (${lakh(value, 2)})` : undefined}
      value={v ?? (money && !focused ? (value ? lakh(value, 2) : '—') : String(value ?? 0))}
      onFocus={() => setFocused(true)}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setV(null);
      }}
    />
  );
}

function DateCell({ value, onCommit, label }: { value: string | null; onCommit: (v: string | null) => void; label: string }) {
  return <input type="date" className="input num w-[132px]" aria-label={label} value={value ?? ''} onChange={(e) => onCommit(e.target.value || null)} />;
}

function Board({ rows, stage, onOpen, edited }: { rows: OppSnap[]; stage: string; onOpen: (id: string) => void; edited: Set<string> }) {
  const cols = stage === 'all' ? [...STAGE_ORDER, 'lost' as const] : stage === 'open' ? STAGE_ORDER.filter((x) => x !== 'partner_confirmed') : [stage];
  return (
    <div className="scroll-x no-scrollbar -mx-4 snap-x snap-mandatory px-4 sm:mx-0 sm:px-0">
      <div className="grid auto-cols-[minmax(260px,1fr)] grid-flow-col gap-3 pb-2">
        {cols.map((st) => {
          const list = rows.filter((o) => o.stage === st).sort((a, b) => Number(isStalled(b)) - Number(isStalled(a)) || b.proposed_value_inr - a.proposed_value_inr);
          const total = list.reduce((n, o) => n + (o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr), 0);
          return (
            <section key={st} className="flex min-w-0 snap-start flex-col rounded-2xl p-2.5" style={{ background: 'var(--surface-3)' }} aria-label={STAGE_LABEL[st] ?? st}>
              <header className="flex items-center justify-between gap-2 px-1.5 pb-2 pt-1">
                <span className="text-[13.5px] font-semibold">
                  {STAGE_LABEL[st] ?? st} <span className="faint num font-medium">{list.length}</span>
                </span>
                <span className="num faint text-[12px] font-semibold">{lakh(total)}</span>
              </header>
              <ul className="grid max-h-[68vh] content-start gap-2 overflow-y-auto pr-0.5">
                {list.length === 0 && <li className="faint rounded-xl border border-dashed px-3 py-4 text-center text-[12.5px]" style={{ borderColor: 'var(--border-strong)' }}>Nothing here</li>}
                {list.map((o) => {
                  const stuck = isStalled(o);
                  const value = o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr;
                  return (
                    <li key={o.opportunity_id}>
                      <button onClick={() => onOpen(o.opportunity_id)} className="card w-full px-3 py-2.5 text-left transition hover:-translate-y-px" style={stuck ? { borderColor: 'var(--serious)' } : undefined}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 truncate text-[13.5px] font-semibold">{o.brand_name}</span>
                          <span className="num shrink-0 text-[13px] font-semibold">{lakh(value)}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="avatar !h-5 !w-5 !text-[9px]" style={{ background: personColor(o.owner_name) }} title={o.owner_name}>
                            {initials(o.owner_name)}
                          </span>
                          <span className="faint min-w-0 flex-1 truncate text-[12px]">
                            {o.warm ? 'Warm' : 'Cold'}{o.window ? ` · ${o.window}` : ''}{o.support_type !== 'cash' ? ' · in kind' : ''}
                          </span>
                          {edited.has(o.opportunity_id) && <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} title="Edited" />}
                        </div>
                        <div className="mt-1.5 text-[11.5px] font-semibold" style={{ color: stuck ? 'var(--serious)' : 'var(--text-3)' }}>
                          {stuck ? `Stuck ${o.days_in_stage} days` : `${o.days_in_stage} days in stage`}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
