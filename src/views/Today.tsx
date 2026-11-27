// Home (scope "team") and My to-dos (scope "me") for the sponsorship team. One line on where we stand, then each person's
// to-dos in the order that brings cash in fastest, their stuck deals and the money they need to chase.
import { useMemo } from 'react';
import { AlertTriangle, Bot, Check, ClipboardPlus, MessageSquareText, Stethoscope } from 'lucide-react';
import { LEAD, useStore } from '../state/store';
import { addDays, cashPosition, staleDeals } from '../engine/engine';
import { cashCurve } from '../engine/cash';
import { diagnose } from '../engine/stall';
import { TOOLS, ownerMatch, paymentRows } from '../copilot/tools';
import { BAND_ACTION_PLAIN, BAND_PLAIN, CAUSE_PLAIN } from '../lib/terms';
import { Term } from '../components/Guide';
import { lakh, shortDate, STAGE_LABEL } from '../lib/format';

interface Priority {
  rank: number;
  action: string;
  why: string;
  deal_ids: string[];
  inr: number;
}

export default function Today({ scope = 'me' }: { scope?: 'team' | 'me' }) {
  const s = useStore();
  const { live, asOf, me, tasks, raw } = s;
  const team = scope === 'team' || !me || me === LEAD;
  const noName = scope === 'me' && team;
  const who = team ? '' : me;
  const firstName = who.split(' ')[0];
  const ctx = useMemo(() => ({ ds: live, asOf, tasks, me: who }), [live, asOf, tasks, who]);
  const day = useMemo(() => TOOLS.get_my_day({ owner: team ? 'team' : who }, ctx).data as { priorities: Priority[]; days_to_fest: number; season_phase: { phase: string; focus: string[] } }, [ctx, team, who]);
  const c = useMemo(() => cashPosition(live, asOf), [live, asOf]);
  const curve = useMemo(() => cashCurve(live, asOf), [live, asOf]);
  const snapOpps = useMemo(() => new Map(staleDeals(live, asOf).map((o) => [o.opportunity_id, o])), [live, asOf]);
  const stuck = useMemo(
    () =>
      [...snapOpps.values()]
        .filter((o) => team || ownerMatch(o.owner_name, who))
        .sort((a, b) => b.proposed_value_inr - a.proposed_value_inr)
        .slice(0, 5)
        .map((o) => ({ o, d: diagnose(live, asOf, o.opportunity_id) })),
    [snapOpps, team, who, live, asOf],
  );
  const fest = raw.event.event_starts_at.slice(0, 10);
  const money = useMemo(() => {
    if (!live.payments_recorded) return [];
    const rows = paymentRows(ctx, asOf).filter((r) => team || ownerMatch(r.owner, who));
    const noRef = rows.filter((r) => r.received_inr > 0 && !r.utr_recorded).map((r) => ({ r, kind: 'ref' as const }));
    const owed = rows
      .filter((r) => r.balance_inr > 0 && r.due_date && r.due_date <= fest)
      .sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''))
      .map((r) => ({ r, kind: 'owed' as const }));
    return [...noRef, ...owed].slice(0, 8);
  }, [ctx, asOf, team, who, live.payments_recorded, fest]);
  const myTasks = tasks.filter((t) => t.status === 'open' && (team || ownerMatch(t.owner, who))).sort((a, b) => a.deadline.localeCompare(b.deadline));
  const brand = (id: string) => live.tables.opportunities.find((o) => o.opportunity_id === id)?.brand_name ?? id;
  const behind = curve.band === 'Change' || curve.band === 'Stop';
  const color = curve.band === 'Stop' ? 'var(--critical)' : curve.band === 'Change' ? 'var(--serious)' : curve.band === 'Scale' ? 'var(--good)' : 'var(--accent)';
  const daysLeft = day.days_to_fest;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight">{scope === 'team' ? 'Home: the team today' : team ? 'Team to-dos for today' : `${firstName}'s to-dos for today`}</h1>
          <p className="muted text-[12.5px]">
            {shortDate(asOf)} · {daysLeft > 0 ? `${daysLeft} days to the fest` : 'fest week'} · this phase: {day.season_phase.phase.replace(/\s*\(W\d\)/, '').toLowerCase()}
          </p>
        </div>
        <button className="btn" onClick={() => s.askCopilot(team ? "Write today's 3-line update for the core team." : `What should I do today? I'm ${firstName}.`)}>
          <Bot size={14} /> {team ? 'Draft the team update' : 'Ask the copilot what to do first'}
        </button>
      </div>

      {noName && (
        <p className="card px-4 py-2.5 text-[13px]" style={{ borderColor: 'var(--accent)' }}>
          Showing the whole team. Pick your name in <b>I am</b> at the top to see only your to-dos.
        </p>
      )}
      <section className="card px-4 py-3" style={{ borderLeft: `4px solid ${color}` }} data-tour="status" aria-label="Where the team stands">
        {live.payments_recorded && curve.band && c.banked !== null ? (
          <>
            <h2 className="text-[15px] font-semibold tracking-tight">
              <span style={{ color }}>{BAND_PLAIN[curve.band]}</span>: {lakh(c.banked)} <Term k="banked">in the bank</Term>, {lakh(curve.asOfPoint.plan)} <Term k="expected">expected by now</Term>
              {behind && (curve.asOfPoint.plan ?? 0) > c.banked ? ` (${lakh((curve.asOfPoint.plan ?? 0) - c.banked)} short)` : ''}
            </h2>
            <p className="mt-1 text-[13px]">
              <b>What the team does now:</b> {BAND_ACTION_PLAIN[curve.band]}
            </p>
            {c.received_unverified ? (
              <p className="muted mt-0.5 text-[12.5px]">
                {lakh(c.received_unverified)} has arrived but is not counted yet: it needs the <Term k="utr">bank reference</Term>.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <h2 className="text-[15px] font-semibold tracking-tight">This season records sponsor "yes"es, not money in the bank</h2>
            <p className="muted mt-1 text-[12.5px]">
              {lakh(c.confirmed_cash)} <Term k="confirmed">confirmed</Term> in cash so far. Payments were not tracked, so we can't say how much has arrived.
            </p>
          </>
        )}
      </section>

      <div className="grid gap-3 lg:grid-cols-5">
        <section className="card lg:col-span-3" data-tour="todo" aria-labelledby="todo-title">
          <header className="px-4 pt-3 pb-1">
            <h2 id="todo-title" className="text-[14px] font-semibold">
              {team ? "Team to-dos, most urgent first" : 'Your to-dos, most urgent first'}
            </h2>
            <p className="faint text-[12px]">Money already paid comes first, then money owed, then deals.</p>
          </header>
          <ol className="grid gap-0 px-2 pb-2">
            {day.priorities.length === 0 && <li className="muted px-2 py-3 text-[13px]">Nothing urgent today. Use the time to ask for warm intros.</li>}
            {day.priorities.map((p) => (
              <li key={p.rank} className="flex gap-3 rounded-md px-2 py-2.5 hover:bg-[var(--surface-2)]">
                <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold text-white" style={{ background: p.rank === 1 ? 'var(--accent)' : 'var(--text-3)' }}>
                  {p.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium">
                    {p.action} <span className="num muted font-normal">· {lakh(p.inr)}</span>
                  </div>
                  <div className="faint text-[12px]">{p.why}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {p.deal_ids.slice(0, 6).map((id) => (
                      <button key={id} className="chip" onClick={() => s.openDeal(id)} title={`Open ${id}`}>
                        {brand(id)}
                      </button>
                    ))}
                    <button
                      className="btn !min-h-0 !py-0.5 text-[12px]"
                      onClick={() => {
                        s.addTask({ title: `${p.action}: ${p.deal_ids.slice(0, 4).map(brand).join(', ')}`.slice(0, 160), owner: team ? LEAD : who, deadline: addDays(asOf, 1), deal_id: p.deal_ids[0] ?? null, source: 'manual' });
                        s.notify('Added to tasks', { tone: 'good' });
                      }}
                    >
                      <ClipboardPlus size={13} /> Add to tasks
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {myTasks.length > 0 && (
            <div className="border-t px-4 py-3" style={{ borderColor: 'var(--border)' }}>
              <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-2)' }}>
                {team ? 'Open tasks' : 'Your tasks'}
              </h3>
              <ul className="grid gap-1">
                {myTasks.slice(0, 8).map((t) => {
                  const late = t.deadline < asOf;
                  return (
                    <li key={t.id} className="flex items-center gap-2 text-[13px]">
                      <button className="btn !min-h-0 !p-1" aria-label={`Mark "${t.title}" done`} onClick={() => s.updateTask(t.id, { status: 'done' })}>
                        <Check size={13} />
                      </button>
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      {team && <span className="faint text-[11.5px]">{t.owner}</span>}
                      <span className="num text-[12px]" style={late ? { color: 'var(--critical)', fontWeight: 600 } : { color: 'var(--text-2)' }}>
                        {late ? 'overdue · ' : ''}
                        {shortDate(t.deadline)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        <div className="grid content-start gap-3 lg:col-span-2">
          <section className="card" data-tour="stuck" aria-labelledby="stuck-title">
            <header className="px-4 pt-3 pb-1">
              <h2 id="stuck-title" className="text-[14px] font-semibold">
                <Term k="stuck">Stuck deals</Term>
              </h2>
            </header>
            <ul className="px-2 pb-2">
              {stuck.length === 0 && <li className="muted px-2 py-2 text-[13px]">No stuck deals. Nice.</li>}
              {stuck.map(({ o, d }) => (
                <li key={o.opportunity_id} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-[var(--surface-2)]">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">
                      {o.brand_name} <span className="num muted font-normal">· {lakh(o.proposed_value_inr)}</span>
                    </div>
                    <div className="faint truncate text-[11.5px]">
                      {d ? CAUSE_PLAIN[d.cause] ?? d.cause : 'No progress'} · {STAGE_LABEL[o.stage]} {o.days_in_stage} days{team ? ` · ${o.owner_name}` : ''}
                    </div>
                  </div>
                  <button className="btn !min-h-0 !py-1 text-[12px]" onClick={() => s.openDeal(o.opportunity_id)}>
                    <Stethoscope size={13} /> Next step
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {live.payments_recorded && (
            <section className="card" data-tour="money" aria-labelledby="money-title">
              <header className="px-4 pt-3 pb-1">
                <h2 id="money-title" className="text-[14px] font-semibold">
                  Money to chase
                </h2>
                <p className="faint text-[12px]">Due before the fest, and payments missing a bank reference.</p>
              </header>
              <ul className="px-2 pb-2">
                {money.length === 0 && <li className="muted px-2 py-2 text-[13px]">Nothing to chase right now.</li>}
                {money.map(({ r, kind }) => {
                  const late = kind === 'owed' && r.days_overdue > 0;
                  return (
                    <li key={`${kind}${r.id}`} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-[var(--surface-2)]">
                      {late && <AlertTriangle size={13} style={{ color: 'var(--critical)' }} aria-label="Overdue" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium">
                          {r.brand} <span className="num muted font-normal">· {lakh(kind === 'ref' ? r.received_inr : r.balance_inr)}</span>
                        </div>
                        <div className="faint truncate text-[11.5px]" style={late ? { color: 'var(--critical)' } : undefined}>
                          {kind === 'ref' ? 'Paid, needs the bank reference' : late ? `${r.days_overdue} days overdue` : `Due ${shortDate(r.due_date)}`}
                          {team ? ` · ${r.owner}` : ''} · {r.contact}
                        </div>
                      </div>
                      <button
                        className="btn !min-h-0 !py-1 text-[12px]"
                        onClick={() => s.askCopilot(kind === 'ref' ? `Draft a bank reference request for ${r.id}` : `Draft a payment reminder for ${r.id}`)}
                      >
                        <MessageSquareText size={13} /> Draft
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
