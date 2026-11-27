import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPlus, X } from 'lucide-react';
import { useStore } from '../state/store';
import { addDays, snapshot } from '../engine/engine';
import { CAUSE_LABEL, diagnose, PIVOTS } from '../engine/stall';
import { STALL_CAUSES, type StallCause } from '../engine/types';
import { Badge, Cites, NotRecorded, Tag } from './ui';
import { inr, lakh, STAGE_LABEL } from '../lib/format';

/** Stall Diagnostic & Mitigation Drawer. Opens for any deal; diagnosis applies to stalled deals. */
export default function StallDrawer() {
  const { focusDeal, openDeal, live, asOf, addTask, editDeal, setTab } = useStore();
  const d = useMemo(() => (focusDeal ? diagnose(live, asOf, focusDeal) : null), [focusDeal, live, asOf]);
  const snap = useMemo(() => snapshot(live, asOf), [live, asOf]);
  const o = focusDeal ? snap.oppById.get(focusDeal) : undefined;
  const pay = focusDeal ? snap.payments.get(focusDeal) : undefined;
  const [task, setTask] = useState({ title: '', owner: '', deadline: '' });
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (d) setTask({ title: d.suggested_task.title, owner: d.suggested_task.owner, deadline: addDays(asOf, d.suggested_task.deadline_days) });
    setSaved(null);
  }, [d?.opportunity_id, d?.cause, asOf]); // eslint-disable-line react-hooks/exhaustive-deps

  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const isOpen = Boolean(focusDeal);

  // Dialog focus: move focus in on open, trap Tab inside, return focus on close.
  useEffect(() => {
    if (!isOpen) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        openDeal(null);
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const els = [...panelRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hasAttribute('disabled'));
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', k);
    return () => {
      window.removeEventListener('keydown', k);
      returnTo.current?.focus?.();
    };
  }, [isOpen, openDeal]);

  if (!focusDeal) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="stall-drawer-title">
      <div className="absolute inset-0 bg-black/30" onClick={() => openDeal(null)} />
      <div ref={panelRef} className="relative flex h-full w-full max-w-[480px] flex-col overflow-y-auto border-l shadow-2xl" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b px-4 py-3" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
          <div className="min-w-0">
            <div className="faint text-[11px] uppercase tracking-wide">Stall diagnostic &amp; mitigation</div>
            <h2 id="stall-drawer-title" className="truncate text-[15px] font-semibold">
              <span className="chip mr-1.5 align-middle">{focusDeal}</span>
              {o?.brand_name ?? 'Not visible on this date'}
            </h2>
          </div>
          <button ref={closeRef} className="btn" onClick={() => openDeal(null)} aria-label="Close stall diagnostic">
            <X size={14} />
          </button>
        </div>

        {!d || !o ? (
          <p className="muted p-4 text-sm">{focusDeal} has no version on or before {asOf}.</p>
        ) : (
          <div className="grid gap-4 p-4 text-[13px]">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              <Field k="Stage" v={STAGE_LABEL[o.stage]} />
              <Field k="Days in stage" v={<span className="num">{o.days_in_stage}</span>} />
              <Field k={o.stage === 'partner_confirmed' ? 'Confirmed value' : 'Proposed value'} v={inr(o.stage === 'partner_confirmed' ? o.confirmed_value_inr : o.proposed_value_inr)} />
              <Field k="Support" v={o.support_type} />
              <Field k="Owner" v={o.owner_name} />
              <Field k="Origin" v={`${o.originating_campaign_name} (${o.warm ? 'warm' : 'cold'})`} />
              {o.window && <Field k="Plan window" v={o.window} />}
              <Field
                k="Payment"
                v={
                  !live.payments_recorded ? (
                    <NotRecorded />
                  ) : pay ? (
                    `${pay.advance_pct}% adv · inv ${lakh(pay.invoiced_inr ?? 0)} · rcvd ${lakh(pay.received_inr)}${pay.received_inr ? (pay.utr_recorded ? ' (UTR)' : ' (no UTR)') : ''}`
                  ) : (
                    'no terms yet'
                  )
                }
              />
            </dl>

            <div className="rounded-lg border p-3" style={{ borderColor: d.stalled ? 'var(--serious)' : 'var(--border)' }}>
              <div className="flex flex-wrap items-center gap-2">
                {d.stalled ? <Badge level="Change">Stalled</Badge> : <Badge level="Hold">Not stalled</Badge>}
                <span className="muted text-xs">{d.stall_rule}</span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-semibold">{d.cause_label}</span>
                <Tag tone={d.basis === 'recorded' ? 'accent' : 'neutral'}>{d.basis === 'recorded' ? 'recorded stall_reason' : 'heuristic'}</Tag>
              </div>
              <ul className="muted mt-1.5 list-disc space-y-0.5 pl-4 text-[12.5px]">
                {d.evidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              <label className="mt-2.5 flex items-center gap-2 text-xs">
                <span className="faint">Set stall reason</span>
                <select
                  className="input"
                  value={live.stall_reasons[o.opportunity_id] ?? ''}
                  onChange={(e) => editDeal({ opportunity_id: o.opportunity_id, changes: {}, stall_reason: (e.target.value || null) as StallCause | null })}
                >
                  <option value="">— use heuristic</option>
                  {STALL_CAUSES.map((c) => (
                    <option key={c} value={c}>
                      {CAUSE_LABEL[c]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <div className="faint text-[11px] uppercase tracking-wide">Prescribed pivot</div>
              <p className="mt-1 text-[13.5px] font-medium">{d.pivot}</p>
              <ol className="muted mt-1.5 list-decimal space-y-1 pl-4 text-[12.5px]">
                {d.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <details className="mt-2 text-xs">
                <summary className="faint cursor-pointer">All four playbooks</summary>
                <ul className="mt-1 space-y-1">
                  {STALL_CAUSES.map((c) => (
                    <li key={c}>
                      <b>{CAUSE_LABEL[c]}:</b> <span className="muted">{PIVOTS[c].pivot}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>

            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
              <div className="mb-2 text-[12.5px] font-semibold">Create task from this pivot</div>
              <div className="grid gap-2">
                <label className="grid gap-1 text-[11.5px]">
                  <span className="faint">Task</span>
                  <input className="input" value={task.title} onChange={(e) => { setTask({ ...task, title: e.target.value }); setSaved(null); }} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 text-[11.5px]">
                    <span className="faint">Owner</span>
                    <input className="input" value={task.owner} onChange={(e) => { setTask({ ...task, owner: e.target.value }); setSaved(null); }} />
                  </label>
                  <label className="grid gap-1 text-[11.5px]">
                    <span className="faint">Due</span>
                    <input type="date" className="input" value={task.deadline} onChange={(e) => { setTask({ ...task, deadline: e.target.value }); setSaved(null); }} />
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    className="btn btn-primary"
                    disabled={Boolean(saved) || !task.title.trim()}
                    onClick={() => {
                      addTask({ title: task.title, owner: task.owner, deadline: task.deadline, deal_id: o.opportunity_id, source: 'stall_drawer' });
                      setSaved(task.title);
                    }}
                  >
                    {saved ? (
                      <>
                        <Check size={14} /> Task created
                      </>
                    ) : (
                      <>
                        <ClipboardPlus size={14} /> Create task
                      </>
                    )}
                  </button>
                  {saved && (
                    <button
                      className="text-xs underline"
                      style={{ color: 'var(--good)' }}
                      onClick={() => {
                        openDeal(null);
                        setTab('tasks');
                      }}
                    >
                      View tasks
                    </button>
                  )}
                </div>
              </div>
            </div>
            <Cites ids={d.cite} label="Evidence rows" />
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="faint text-[11px]">{k}</dt>
      <dd className="truncate">{v}</dd>
    </div>
  );
}
