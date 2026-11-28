// Home (scope "team") and My day (scope "me"). A cash hero that says where we stand and what to do, the numbers that
// matter, then each person's to-dos in the order that brings cash in fastest, their stuck deals and the money to chase.
import { useMemo } from 'react';
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight, Bot, Check, ClipboardPlus, MessageSquarePlus, MessageSquareText, Stethoscope, UserPlus } from 'lucide-react';
import { ACTIVITY_TYPES, LEAD, useStore } from '../state/store';
import { addDays, cashPosition, headline, snapshot, staleDeals, sum, ts } from '../engine/engine';
import { cashCurve } from '../engine/cash';
import { signalReadings } from '../engine/alerts';
import { diagnose } from '../engine/stall';
import { TOOLS, ownerMatch, paymentRows } from '../copilot/tools';
import { BAND_ACTION_PLAIN, BAND_PLAIN, BET_PLAIN, CAUSE_PLAIN } from '../lib/terms';
import { Term } from '../components/Guide';
import { lakh, shortDate, STAGE_LABEL } from '../lib/format';
import { firstName, initials, personColor } from '../lib/people';

interface Priority {
  rank: number;
  action: string;
  why: string;
  deal_ids: string[];
  inr: number;
}

const BAND_STYLE: Record<string, { bg: string; fg: string; bar: string }> = {
  Scale: { bg: 'var(--good-soft)', fg: 'var(--good)', bar: 'var(--good)' },
  Hold: { bg: 'var(--accent-soft)', fg: 'var(--accent-ink)', bar: 'var(--accent)' },
  Change: { bg: 'var(--serious-soft)', fg: 'var(--serious-ink)', bar: 'var(--serious)' },
  Stop: { bg: 'var(--critical-soft)', fg: 'var(--critical)', bar: 'var(--critical)' },
  Pending: { bg: 'var(--surface-3)', fg: 'var(--text-2)', bar: 'var(--text-3)' },
};

export default function Today({ scope = 'me' }: { scope?: 'team' | 'me' }) {
  const s = useStore();
  const { live, asOf, me, tasks, raw } = s;
  const team = scope === 'team' || !me || me === LEAD;
  const noName = scope === 'me' && team;
  const who = team ? '' : me;
  const first = firstName(who);
  const ctx = useMemo(() => ({ ds: live, asOf, tasks, me: who }), [live, asOf, tasks, who]);
  const day = useMemo(() => TOOLS.get_my_day({ owner: team ? 'team' : who }, ctx).data as { priorities: Priority[]; days_to_fest: number; season_phase: { phase: string; focus: string[] } }, [ctx, team, who]);
  const c = useMemo(() => cashPosition(live, asOf), [live, asOf]);
  const h = useMemo(() => headline(live, asOf), [live, asOf]);
  const curve = useMemo(() => cashCurve(live, asOf), [live, asOf]);
  const stale = useMemo(() => staleDeals(live, asOf), [live, asOf]);
  const stuck = useMemo(
    () =>
      stale
        .filter((o) => team || ownerMatch(o.owner_name, who))
        .sort((a, b) => b.proposed_value_inr - a.proposed_value_inr)
        .slice(0, 5)
        .map((o) => ({ o, d: diagnose(live, asOf, o.opportunity_id) })),
    [stale, team, who, live, asOf],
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
  const mine = useMemo(() => {
    const snap = snapshot(live, asOf);
    const opps = snap.opps.filter((o) => team || ownerMatch(o.owner_name, who));
    const conf = opps.filter((o) => o.stage === 'partner_confirmed');
    const open = opps.filter((o) => o.open);
    return { confirmed: sum(conf.map((o) => o.confirmed_value_inr)), confirmedN: conf.length, open: sum(open.map((o) => o.proposed_value_inr)), openN: open.length };
  }, [live, asOf, team, who]);
  const myTasks = tasks.filter((t) => t.status === 'open' && (team || ownerMatch(t.owner, who))).sort((a, b) => a.deadline.localeCompare(b.deadline));
  const brand = (id: string) => live.tables.opportunities.find((o) => o.opportunity_id === id)?.brand_name ?? id;
  const daysLeft = day.days_to_fest;
  const rec = live.payments_recorded && curve.band && c.banked !== null;
  const band = curve.band ?? 'Pending';
  const bs = BAND_STYLE[band];
  const expected = curve.asOfPoint.plan ?? 0;
  const short = rec && expected > (c.banked ?? 0) ? expected - (c.banked ?? 0) : 0;
  const showSignals = scope === 'team' && s.mode === 'analyst';

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="display text-[22px] font-semibold sm:text-[26px]">
            {scope === 'team' ? 'The team today' : team ? 'Team to-dos for today' : `Hi ${first}, here is your day`}
          </h2>
          <p className="muted text-[13px]">
            {shortDate(asOf)} · {daysLeft > 0 ? `${daysLeft} days to the fest` : 'fest week'} · this phase: {day.season_phase.phase.replace(/\s*\(W\d\)/, '').toLowerCase()}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => s.setActivity({ kind: 'log' })}>
            <MessageSquarePlus size={15} /> Log activity
          </button>
          <button className="btn" onClick={() => s.setActivity({ kind: 'lead' })}>
            <UserPlus size={15} /> New lead
          </button>
          <button className="btn btn-primary" onClick={() => s.askCopilot(team ? "Write today's 3-line update for the core team." : `What should I do today? I'm ${first}.`)}>
            <Bot size={15} /> {team ? 'Draft team update' : 'What do I do first?'}
          </button>
        </div>
      </div>

      {noName && (
        <p className="card px-4 py-3 text-[13px]" style={{ borderColor: 'var(--accent-line)' }}>
          Showing the whole team. Sign in with your own account to see only your to-dos.
        </p>
      )}

      {/* Cash hero */}
      <section className="card grid gap-5 p-5 sm:p-6 lg:grid-cols-[1.1fr_1fr]" data-tour="status" aria-label="Where the team stands">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="lbl">{rec ? 'Money in the bank' : 'Confirmed in cash'}</span>
            {rec && (
              <span className="pill" style={{ background: bs.bg, color: bs.fg }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: bs.bar }} />
                {BAND_PLAIN[band]}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="display num text-[44px] font-bold leading-none sm:text-[52px]">{lakh(rec ? c.banked : c.confirmed_cash)}</span>
            <span className="muted text-[14px]">
              {rec ? (
                <>
                  of {lakh(curve.goal)} goal · <Term k="expected">{lakh(expected)} expected by now</Term>
                </>
              ) : (
                `${h.confirmed_opps} confirmed partner${h.confirmed_opps === 1 ? '' : 's'}${h.confirmed_goal ? ` of ${h.confirmed_goal} goal` : ''}`
              )}
            </span>
          </div>
          {rec ? (
            <div>
              <div className="relative h-3 rounded-full" style={{ background: 'var(--surface-2)' }}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, ((c.banked ?? 0) / Math.max(1, curve.goal)) * 100)}%`, background: 'var(--grad)' }} />
                <div
                  className="absolute -top-1 h-5 w-0.5 rounded"
                  style={{ left: `${Math.min(100, (expected / Math.max(1, curve.goal)) * 100)}%`, background: 'var(--text)' }}
                  title={`Expected by now: ${lakh(expected)}`}
                />
              </div>
              <div className="faint mt-1.5 flex justify-between text-[12px]">
                <span>{short > 0 ? `${lakh(short)} short of where the plan expects` : 'At or ahead of the plan'}</span>
                <span>▲ expected now</span>
              </div>
            </div>
          ) : (
            <p className="muted text-[13px]">This season records sponsor "yes"es, not money in the bank. Payments were not tracked, so we can't say how much has arrived.</p>
          )}
          {rec && (
            <div className="rounded-xl px-4 py-3 text-[13.5px]" style={{ background: bs.bg }}>
              <span className="font-semibold" style={{ color: bs.fg }}>
                What the team does now:
              </span>{' '}
              {BAND_ACTION_PLAIN[curve.band!]}
              {c.received_unverified ? (
                <div className="muted mt-1 text-[12.5px]">
                  {lakh(c.received_unverified)} has arrived but is not counted yet: it needs the <Term k="utr">bank reference</Term>.
                </div>
              ) : null}
            </div>
          )}
        </div>
        <MiniCurve curve={curve} rec={Boolean(rec)} onOpen={s.mode === 'analyst' ? () => s.setTab('cash') : undefined} />
      </section>

      {/* Key numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={team ? 'Confirmed' : 'Your confirmed'} value={lakh(mine.confirmed)} sub={`${mine.confirmedN} deal${mine.confirmedN === 1 ? '' : 's'}`} />
        <Stat label={team ? 'Open asks' : 'Your open asks'} value={lakh(mine.open)} sub={`${mine.openN} open deal${mine.openN === 1 ? '' : 's'}`} />
        <Stat label="Stuck deals" value={String(team ? stale.length : stale.filter((o) => ownerMatch(o.owner_name, who)).length)} sub="not moving, need a next step" tone={stale.length ? 'warn' : undefined} />
        <Stat label={team ? 'Open tasks' : 'Your tasks'} value={String(myTasks.length)} sub={`${myTasks.filter((t) => t.deadline < asOf).length} overdue`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <section className="card lg:col-span-3" data-tour="todo" aria-labelledby="todo-title">
          <header className="flex items-start justify-between gap-2 px-5 pb-2 pt-4">
            <div>
              <h3 id="todo-title" className="display text-[16px] font-semibold">
                {team ? 'Priorities, most urgent first' : 'Your to-dos, most urgent first'}
              </h3>
              <p className="faint text-[12.5px]">Money already paid comes first, then money owed, then deals.</p>
            </div>
          </header>
          <ol className="grid grid-cols-[minmax(0,1fr)] gap-1 px-3 pb-3">
            {day.priorities.length === 0 && <li className="muted px-2 py-3 text-[13px]">Nothing urgent today. Use the time to ask for warm intros.</li>}
            {day.priorities.map((p) => (
              <li key={p.rank} className="flex gap-3 rounded-xl px-2.5 py-3 hover:bg-[var(--surface-3)]">
                <span
                  className="num mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[12.5px] font-bold"
                  style={p.rank === 1 ? { background: 'var(--grad)', color: '#fff' } : { background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}
                >
                  {p.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold">
                    {p.action} <span className="num muted font-normal">· {lakh(p.inr)}</span>
                  </div>
                  <div className="faint text-[12.5px]">{p.why}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {p.deal_ids.slice(0, 6).map((id) => (
                      <button key={id} className="chip" onClick={() => s.openDeal(id)} title={`Open ${id}`}>
                        {brand(id)}
                      </button>
                    ))}
                    <button
                      className="chip"
                      style={{ color: 'var(--accent-ink)', borderColor: 'var(--accent-line)', background: 'var(--accent-soft)' }}
                      onClick={() => {
                        s.addTask({ title: `${p.action}: ${p.deal_ids.slice(0, 4).map(brand).join(', ')}`.slice(0, 160), owner: team ? (snapshot(live, asOf).oppById.get(p.deal_ids[0] ?? '')?.owner_name ?? s.authOwnerName ?? 'Head of Spons') : who, deadline: addDays(asOf, 1), deal_id: p.deal_ids[0] ?? null, source: 'manual' });
                      }}
                    >
                      <ClipboardPlus size={12} className="mr-1" /> Add to tasks
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {myTasks.length > 0 && (
            <div className="border-t px-5 py-4" style={{ borderColor: 'var(--border)' }}>
              <h4 className="lbl mb-2">{team ? 'Open tasks' : 'Your tasks'}</h4>
              <ul className="grid gap-1.5">
                {myTasks.slice(0, 8).map((t) => {
                  const late = t.deadline < asOf;
                  return (
                    <li key={t.id} className="flex items-center gap-2.5 text-[13.5px]">
                      <button className="btn !min-h-0 !rounded-md !p-1" aria-label={`Mark "${t.title}" done`} onClick={() => s.updateTask(t.id, { status: 'done' })}>
                        <Check size={13} />
                      </button>
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      {team && <span className="faint hidden text-[12px] sm:inline">{t.owner}</span>}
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

        <div className="grid content-start gap-5 lg:col-span-2">
          {scope === 'me' && <QuickLog />}

          <section className="card" data-tour="stuck" aria-labelledby="stuck-title">
            <header className="px-5 pb-1 pt-4">
              <h3 id="stuck-title" className="display text-[16px] font-semibold">
                <Term k="stuck">Stuck deals</Term>
              </h3>
            </header>
            <ul className="px-3 pb-3">
              {stuck.length === 0 && <li className="muted px-2 py-2 text-[13px]">No stuck deals. Nice.</li>}
              {stuck.map(({ o, d }) => (
                <li key={o.opportunity_id} className="flex items-center gap-2 rounded-xl px-2 py-2.5 hover:bg-[var(--surface-3)]">
                  {team && (
                    <span className="avatar" style={{ background: personColor(o.owner_name) }} title={o.owner_name}>
                      {initials(o.owner_name)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold">
                      {o.brand_name} <span className="num muted font-normal">· {lakh(o.proposed_value_inr)}</span>
                    </div>
                    <div className="faint truncate text-[12px]">
                      {d ? (CAUSE_PLAIN[d.cause] ?? d.cause) : 'No progress'} · {STAGE_LABEL[o.stage]} {o.days_in_stage} days
                    </div>
                  </div>
                  <button className="btn !min-h-[32px] !px-2.5 text-[12.5px]" onClick={() => s.openDeal(o.opportunity_id)}>
                    <Stethoscope size={13} /> Next step
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {live.payments_recorded && (
            <section className="card" data-tour="money" aria-labelledby="money-title">
              <header className="px-5 pb-1 pt-4">
                <h3 id="money-title" className="display text-[16px] font-semibold">
                  Money to chase
                </h3>
                <p className="faint text-[12.5px]">Due before the fest, and payments missing a bank reference.</p>
              </header>
              <ul className="px-3 pb-3">
                {money.length === 0 && <li className="muted px-2 py-2 text-[13px]">Nothing to chase right now.</li>}
                {money.map(({ r, kind }) => {
                  const late = kind === 'owed' && r.days_overdue > 0;
                  return (
                    <li key={`${kind}${r.id}`} className="flex items-center gap-2 rounded-xl px-2 py-2.5 hover:bg-[var(--surface-3)]">
                      {late && <AlertTriangle size={14} style={{ color: 'var(--critical)' }} aria-label="Overdue" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-semibold">
                          {r.brand} <span className="num muted font-normal">· {lakh(kind === 'ref' ? r.received_inr : r.balance_inr)}</span>
                        </div>
                        <div className="faint truncate text-[12px]" style={late ? { color: 'var(--critical)' } : undefined}>
                          {kind === 'ref' ? 'Paid, needs the bank reference' : late ? `${r.days_overdue} days overdue` : `Due ${shortDate(r.due_date)}`}
                          {team ? ` · ${r.owner}` : ''} · {r.contact}
                        </div>
                      </div>
                      <button
                        className="btn !min-h-[32px] !px-2.5 text-[12.5px]"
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

      {scope === 'team' && (
        <div className={`grid gap-5 ${showSignals ? 'lg:grid-cols-2' : ''}`}>
          {showSignals && <BetSignals />}
          <TeamSnapshot />
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'warn' }) {
  return (
    <div className="card min-w-0 px-4 py-3.5">
      <div className="lbl truncate">{label}</div>
      <div className="display num mt-1 text-[26px] font-semibold leading-tight" style={tone === 'warn' ? { color: 'var(--serious)' } : undefined}>
        {value}
      </div>
      <div className="faint truncate text-[12px]">{sub}</div>
    </div>
  );
}

function MiniCurve({ curve, rec, onOpen }: { curve: ReturnType<typeof cashCurve>; rec: boolean; onOpen?: () => void }) {
  const data = curve.points.map((p) => ({ x: p.label, banked: p.banked, plan: p.plan, confirmed: p.confirmed, isAsOf: p.isAsOf }));
  const at = data.find((d) => d.isAsOf)?.x;
  return (
    <div className="flex min-w-0 flex-col rounded-xl p-3" style={{ background: 'var(--surface-3)' }}>
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <span className="lbl">Cash curve</span>
        {onOpen && (
          <button className="inline-flex items-center gap-1 text-[12.5px] font-semibold" style={{ color: 'var(--accent)' }} onClick={onOpen}>
            Full view <ArrowRight size={13} />
          </button>
        )}
      </div>
      <div className="h-[170px] w-full sm:h-[190px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="bankedFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#3b82f6" stopOpacity={0.28} />
                <stop offset="1" stopColor="#3b82f6" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="x" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
            <YAxis tickFormatter={(v) => lakh(v, 0)} width={44} tickLine={false} axisLine={false} />
            {rec && <Line dataKey="plan" name="Plan" stroke="var(--series-plan)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
            {rec ? (
              <Area dataKey="banked" name="Banked" stroke="var(--series-banked)" strokeWidth={2.5} fill="url(#bankedFill)" isAnimationActive={false} connectNulls={false} />
            ) : (
              <Area dataKey="confirmed" name="Confirmed" stroke="var(--series-banked)" strokeWidth={2.5} fill="url(#bankedFill)" isAnimationActive={false} connectNulls={false} />
            )}
            {at && <ReferenceLine x={at} stroke="var(--text-3)" strokeDasharray="2 3" />}
            <Tooltip
              formatter={(v: number, n: string) => [lakh(v), n]}
              contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }}
              labelStyle={{ color: 'var(--text-2)' }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="faint flex flex-wrap gap-x-4 gap-y-1 px-1 pt-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded" style={{ background: 'var(--series-banked)' }} /> {rec ? 'Banked' : 'Confirmed'}
        </span>
        {rec && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed" style={{ borderColor: 'var(--series-plan)' }} /> Plan
          </span>
        )}
        <span>dotted line = today</span>
      </div>
    </div>
  );
}

function QuickLog() {
  const s = useStore();
  const quick = ACTIVITY_TYPES.filter((t) => ['reply_pos', 'meeting', 'intro', 'outreach'].includes(t.id));
  const recent = useMemo(() => {
    const ids = new Set(s.added.interactions.map((i) => i.interaction_id));
    return snapshot(s.live, s.asOf)
      .interactions.filter((i) => ids.has(i.interaction_id))
      .sort((a, b) => ts(b.occurred_at) - ts(a.occurred_at))
      .slice(0, 3);
  }, [s.added, s.live, s.asOf]);
  return (
    <section className="card p-5" aria-labelledby="log-title">
      <h3 id="log-title" className="display text-[16px] font-semibold">
        Log what just happened
      </h3>
      <p className="faint mb-3 text-[12.5px]">Thirty seconds. It keeps the funnel and the bet signals honest.</p>
      <div className="grid grid-cols-2 gap-2">
        {quick.map((t) => (
          <button key={t.id} className="btn !justify-start !text-[13px]" onClick={() => s.setActivity({ kind: 'log' })}>
            <MessageSquarePlus size={14} style={{ color: 'var(--accent)' }} /> {t.label}
          </button>
        ))}
      </div>
      {recent.length > 0 && (
        <ul className="mt-3 grid gap-1 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          {recent.map((i) => (
            <li key={i.interaction_id} className="faint truncate text-[12.5px]">
              <b style={{ color: 'var(--text)' }}>{i.brand_name}</b> · {i.summary}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BetSignals() {
  const s = useStore();
  const rows = useMemo(() => signalReadings(s.live, s.asOf), [s.live, s.asOf]);
  if (!rows.length) return null;
  return (
    <section className="card" aria-labelledby="bets-title">
      <header className="flex items-start justify-between gap-2 px-5 pb-2 pt-4">
        <div>
          <h3 id="bets-title" className="display text-[16px] font-semibold">
            Bet signals
          </h3>
          <p className="faint text-[12.5px]">Each bet's early signal against its plan line.</p>
        </div>
        <button className="inline-flex items-center gap-1 text-[12.5px] font-semibold" style={{ color: 'var(--accent)' }} onClick={() => s.setTab('alerts')}>
          All alerts <ArrowRight size={13} />
        </button>
      </header>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-1 px-3 pb-3">
        {rows.map((r) => {
          const st = BAND_STYLE[r.level] ?? BAND_STYLE.Pending;
          return (
            <li key={r.rule.id} className="flex items-center gap-3 rounded-xl px-2 py-2.5">
              <span className="display num flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[12px] font-bold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}>
                {r.rule.idea}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold">
                  {BET_PLAIN[r.rule.idea] ?? r.rule.idea} · <span className="font-normal">{r.rule.signal.toLowerCase()}</span>
                </div>
                <div className="faint truncate text-[12px]">{r.display}</div>
              </div>
              <span className="pill" style={{ background: st.bg, color: st.fg }}>
                {BAND_PLAIN[r.level]}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TeamSnapshot() {
  const s = useStore();
  const rows = useMemo(() => {
    const snap = snapshot(s.live, s.asOf);
    return s.people
      .map((name) => {
        const m = snap.opps.filter((o) => o.owner_name === name);
        const conf = m.filter((o) => o.stage === 'partner_confirmed');
        const open = m.filter((o) => o.open);
        return { name, confirmed: sum(conf.map((o) => o.confirmed_value_inr)), open: open.length, openValue: sum(open.map((o) => o.proposed_value_inr)) };
      })
      .filter((r) => r.open + r.confirmed > 0)
      .sort((a, b) => b.confirmed - a.confirmed);
  }, [s.live, s.asOf, s.people]);
  const stuckBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of staleDeals(s.live, s.asOf)) m.set(o.owner_name, (m.get(o.owner_name) ?? 0) + 1);
    return m;
  }, [s.live, s.asOf]);
  return (
    <section className="card" aria-labelledby="team-title">
      <header className="flex items-start justify-between gap-2 px-5 pb-2 pt-4">
        <div>
          <h3 id="team-title" className="display text-[16px] font-semibold">
            Team
          </h3>
          <p className="faint text-[12.5px]">Who holds what right now.</p>
        </div>
        <button className="inline-flex items-center gap-1 text-[12.5px] font-semibold" style={{ color: 'var(--accent)' }} onClick={() => s.setTab('team')}>
          Open Team <ArrowRight size={13} />
        </button>
      </header>
      <div className="scroll-x px-3 pb-3">
        <table className="tbl">
          <thead>
            <tr>
              <th>Person</th>
              <th className="r">Confirmed</th>
              <th className="r">Open asks</th>
              <th className="r">Stuck</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>
                  <span className="flex items-center gap-2">
                    <span className="avatar !h-6 !w-6 !text-[10px]" style={{ background: personColor(r.name) }}>
                      {initials(r.name)}
                    </span>
                    <span className="font-medium">{r.name}</span>
                  </span>
                </td>
                <td className="r num">{lakh(r.confirmed)}</td>
                <td className="r num">
                  {lakh(r.openValue)} <span className="faint">({r.open})</span>
                </td>
                <td className="r num" style={(stuckBy.get(r.name) ?? 0) >= 3 ? { color: 'var(--serious)', fontWeight: 600 } : undefined}>
                  {stuckBy.get(r.name) ?? 0}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
