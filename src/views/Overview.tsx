import { useMemo } from 'react';
import { useStore } from '../state/store';
import { brandFunnel, cashPosition, funnelSummary, headline, staleDeals, totalDuplicatesDropped } from '../engine/engine';
import { Bot, Stethoscope, TrendingUp } from 'lucide-react';
import { BAND_ACTIONS } from '../config/thresholds';
import { cashCurve, projection } from '../engine/cash';
import { Badge, Card, Cites, Kpi, NotRecorded, Progress, Tag } from '../components/ui';
import { inr, lakh, pct, shortDate } from '../lib/format';
import { SCENARIOS } from '../config/thresholds';

export default function Overview() {
  const { live, asOf, base, raw, openDeal, askCopilot, setTab, setAsOf } = useStore();
  const stalled = useMemo(() => [...staleDeals(live, asOf)].sort((a, b) => b.proposed_value_inr - a.proposed_value_inr), [live, asOf]);
  const fest = raw.event.event_starts_at.slice(0, 10);
  const daysToFest = Math.round((Date.parse(`${fest}T12:00:00Z`) - Date.parse(`${asOf}T12:00:00Z`)) / 86_400_000);
  const h = useMemo(() => headline(live, asOf), [live, asOf]);
  const f = useMemo(() => funnelSummary(brandFunnel(live, asOf))[0], [live, asOf]);
  const c = useMemo(() => cashPosition(live, asOf), [live, asOf]);
  const p = useMemo(() => projection(live, asOf), [live, asOf]);
  const curve = useMemo(() => cashCurve(live, asOf), [live, asOf]);
  const rec = live.payments_recorded;

  const steps: Array<{ key: keyof typeof f.brand_ids; label: string; n: number; hint: string }> = [
    { key: 'contacted', label: 'Contacted', n: f.contacted, hint: 'Brand has a root outreach / intro / inbound event' },
    { key: 'engaged', label: 'Engaged', n: f.engaged, hint: 'Positive reply, introduction or inbound form' },
    { key: 'meeting_held', label: 'Met', n: f.meeting_held, hint: 'meeting_held event' },
    { key: 'qualified', label: 'Qualified', n: f.qualified, hint: 'Latest qualification version = qualified' },
    { key: 'proposal', label: 'Proposal', n: f.proposal, hint: 'Any opportunity reached proposal_sent or later' },
    { key: 'confirmed', label: 'Confirmed', n: f.confirmed, hint: 'Any opportunity whose latest stage is partner_confirmed' },
  ];
  const max = Math.max(1, f.brands);

  const behind = curve.band === 'Change' || curve.band === 'Stop';
  const stripColor = curve.band === 'Stop' ? 'var(--critical)' : curve.band === 'Change' ? 'var(--serious)' : curve.band === 'Scale' ? 'var(--good)' : 'var(--accent)';
  const stalledValue = stalled.reduce((t, o) => t + o.proposed_value_inr, 0);
  const early = h.confirmed_opps === 0 && f.contacted === 0;

  if (early)
    return (
      <div className="card px-5 py-8 text-center">
        <h2 className="text-[15px] font-semibold">No campaign activity on {shortDate(asOf)} yet</h2>
        <p className="muted mt-1 text-[13px]">The first outreach in this dataset is on {shortDate(raw.event.history_start)}. Pick a later date to see the funnel and cash.</p>
        <button className="btn btn-primary mt-3" onClick={() => setAsOf(raw.event.history_end)}>
          Jump to the latest data ({shortDate(raw.event.history_end)})
        </button>
      </div>
    );

  return (
    <div className="grid gap-3">
      <section className="card overflow-hidden" style={{ borderLeft: `4px solid ${stripColor}` }} aria-label="Cash status">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-0 flex-1">
            {rec && curve.band && curve.ratio !== null ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge level={curve.band} />
                  <h2 className="text-[15px] font-semibold tracking-tight">
                    {behind ? 'Behind plan' : curve.band === 'Hold' ? 'On plan' : 'Ahead of plan'}: {lakh(c.banked)} banked vs {lakh(curve.asOfPoint.plan)} on the plan line
                    {behind && curve.asOfPoint.plan ? ` (−${lakh(curve.asOfPoint.plan - (c.banked ?? 0))})` : ''}
                  </h2>
                </div>
                <p className="muted mt-1 text-[12.5px]">
                  {pct(curve.ratio)} of plan · {daysToFest > 0 ? `${daysToFest} days to the fest (T−${Math.round(curve.asOfPoint.weeksToT)} wk)` : 'fest has started'} · projected pre-fest {lakh(p.projected_prefest_banked)} of {lakh(p.goal)} goal (
                  {pct(p.projected_prefest_banked / p.goal)}, assumption-weighted).
                </p>
                <p className="mt-1 text-[12.5px]">
                  <b>Do now:</b> {BAND_ACTIONS[curve.band]}
                  {c.received_unverified ? ` Get UTRs for the ${lakh(c.received_unverified)} already received.` : ''}
                  {stalled.length ? ` Unblock ${stalled.length} stalled deal${stalled.length > 1 ? 's' : ''} (${lakh(stalledValue)}).` : ''}
                </p>
              </>
            ) : (
              <>
                <h2 className="text-[15px] font-semibold tracking-tight">Banked cash isn't recorded for this season</h2>
                <p className="muted mt-1 text-[12.5px]">
                  {lakh(h.confirmed_cash)} confirmed cash is a commitment, not money received. Estimated pre-fest share {lakh(p.projected_prefest_banked)} (25% assumption). {stalled.length} stalled deals hold {lakh(stalledValue)}.
                </p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {stalled[0] && (
              <button className="btn btn-primary" onClick={() => openDeal(stalled[0].opportunity_id)}>
                <Stethoscope size={14} /> Diagnose top stalled deal
              </button>
            )}
            <button className="btn" onClick={() => askCopilot(rec ? "We're behind on cash: what now?" : 'Which deals are stalled?')}>
              <Bot size={14} /> Ask copilot what to do
            </button>
            {rec && (
              <button className="btn" onClick={() => setTab('cash')}>
                <TrendingUp size={14} /> Cash curve
              </button>
            )}
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 2xl:grid-cols-6">
        <Kpi label="Confirmed value" value={lakh(h.confirmed_value)} sub={`${h.confirmed_opps} opportunities · ${inr(h.confirmed_value)}`} note="Reported partnership value at partner_confirmed. Not cash." />
        <Kpi label="Confirmed cash" value={lakh(h.confirmed_cash)} sub={`excl. in-kind ${lakh(h.in_kind)}`} note="support_type = cash at partner_confirmed. A commitment, not money received." />
        <Kpi label="Invoiced" value={rec ? lakh(c.invoiced) : <NotRecorded />} sub={rec ? `${c.ids.invoiced.length} invoices` : 'no invoice field in source'} tone={rec ? undefined : 'muted'} />
        <Kpi
          label="Banked (UTR)"
          value={rec ? lakh(c.banked) : <NotRecorded />}
          sub={rec ? `${c.ids.banked.length} receipts · ${lakh(c.received_unverified)} awaiting UTR` : 'receipts not recorded'}
          tone={rec ? 'accent' : 'muted'}
          note="Only receipts with a bank reference (UTR) count as banked."
        />
        <Kpi
          label="Projected banked"
          note="Projected cash banked before the fest, weighting each bucket by an assumption (see the projection table)."
          value={lakh(p.projected_prefest_banked)}
          sub={rec ? `goal ${lakh(p.goal)} · ${pct(p.projected_prefest_banked / p.goal)}` : 'estimate: 25% pre-fest share (PRIMARY)'}
        />
        <Kpi label="Open pipeline" value={lakh(h.open_pipeline_value)} sub={`${h.open_opps} open deals`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-5">
        <Card className="lg:col-span-3" title="Brand funnel" subtitle={`Brands as of ${shortDate(asOf)}. One row per brand; repeated outreach is not a new brand.`}>
          <ol className="grid gap-1.5">
            {steps.map((st, i) => {
              const prev = i ? steps[i - 1].n : f.brands;
              return (
                <li key={st.key} className="grid grid-cols-[84px_1fr_92px] items-center gap-2 text-[13px] sm:grid-cols-[96px_1fr_120px]" title={st.hint}>
                  <span className="muted">{st.label}</span>
                  <div className="h-5 rounded" style={{ background: 'var(--surface-2)' }}>
                    <div className="h-5 rounded" style={{ width: `${(st.n / max) * 100}%`, background: i === steps.length - 1 ? 'var(--series-banked)' : 'var(--series-confirmed)', opacity: 0.35 + (0.65 * (i + 1)) / steps.length }} />
                  </div>
                  <span className="num text-right">
                    <b>{st.n}</b> <span className="faint text-xs">{i ? (prev && st.n > prev ? `+${st.n - prev}*` : pct(prev ? st.n / prev : 0)) : `of ${f.brands}`}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          {f.proposal > f.qualified && (
            <p className="faint mt-1.5 text-[11.5px]">* {f.proposal - f.qualified} brands received a proposal without a logged qualification, so Proposal exceeds Qualified.</p>
          )}
          <Cites ids={f.brand_ids.confirmed} label="Confirmed brands" max={10} />
        </Card>

        <Card className="lg:col-span-2" title="Targets vs actuals" subtitle={h.target_version ? `Version in force on ${asOf}: “${h.target_version}”` : 'No target version in force on this date'}>
          <div className="grid gap-3.5 text-[13px]">
            <TargetRow label="Confirmed partnerships" actual={h.confirmed_opps} goal={h.confirmed_goal} fmt={(n) => String(n)} />
            <TargetRow label="Qualified brands" actual={h.qualified_brands} goal={h.qualified_goal} fmt={(n) => String(n)} />
            {rec ? (
              <TargetRow label="Banked cash (UTR)" actual={c.banked ?? 0} goal={h.banked_goal ?? p.goal} fmt={lakh} color="var(--series-banked)" />
            ) : (
              <div>
                <div className="flex justify-between">
                  <span className="muted">Banked cash</span>
                  <NotRecorded />
                </div>
                <p className="faint mt-1 text-xs">The 2025 source has no cash goal and no receipts. Confirmed value is not cash collected.</p>
              </div>
            )}
            {rec && (
              <div className="grid grid-cols-3 gap-2 border-t pt-3 text-center text-xs" style={{ borderColor: 'var(--border)' }}>
                {(['commit', 'plan', 'stretch'] as const).map((k) => (
                  <div key={k} className="rounded-md px-1 py-1.5" style={{ background: k === 'plan' ? 'var(--accent-soft)' : 'var(--surface-2)' }}>
                    <div className="faint">v6 {SCENARIOS[k].label}</div>
                    <div className="num font-semibold">{lakh(SCENARIOS[k].banked, 2)}</div>
                    <div className="faint num">signed {lakh(SCENARIOS[k].signed)}</div>
                  </div>
                ))}
              </div>
            )}
            {curve.band && curve.ratio !== null && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                <Badge level={curve.band} />
                <span className="muted text-xs">
                  Banked is {pct(curve.ratio)} of the plan line ({lakh(curve.asOfPoint.plan)} at {curve.asOfPoint.weeksToT.toFixed(1)} weeks before the fest).
                </span>
              </div>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-5">
        <Card
          className="lg:col-span-3"
          title="Projection of pre-fest banked cash"
          subtitle={p.note}
          right={<Tag tone={rec ? 'warn' : 'neutral'}>{rec ? 'synthetic inputs' : 'estimate'}</Tag>}
          pad={false}
        >
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Component</th>
                  <th className="r">Basis</th>
                  <th>Factor</th>
                  <th className="r">Expected</th>
                  <th>Tag</th>
                </tr>
              </thead>
              <tbody>
                {p.components.map((x) => (
                  <tr key={x.key}>
                    <td>
                      {x.label}
                      <span className="faint ml-1 text-[11px]">({x.ids.length})</span>
                    </td>
                    <td className="r num">{lakh(x.basis_inr)}</td>
                    <td className="muted text-xs">{x.factor}</td>
                    <td className="r num font-medium">{lakh(x.expected_inr)}</td>
                    <td>
                      <Tag>{x.tag}</Tag>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="font-semibold">Projected pre-fest banked</td>
                  <td />
                  <td />
                  <td className="r num font-semibold">{lakh(p.projected_prefest_banked)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="faint px-4 py-2 text-[11.5px]">Factors come from the strategy model (one config file). Win rates are 2025 DATA (warm 24 of 44 brands; cold 0 of 33 opportunities).</p>
        </Card>

        <Card className="lg:col-span-2" title="Value is not cash" subtitle="Where the money stands, as of the selected date">
          <Waterfall
            rows={[
              { label: 'Confirmed value', v: c.confirmed_value, ids: c.ids.confirmed },
              { label: '− in-kind', v: -c.in_kind, ids: c.ids.in_kind },
              { label: 'Confirmed cash', v: c.confirmed_cash, ids: c.ids.cash, strong: true },
              ...(rec
                ? [
                    { label: 'Invoiced', v: c.invoiced ?? 0, ids: c.ids.invoiced },
                    { label: 'Banked (UTR)', v: c.banked ?? 0, ids: c.ids.banked, strong: true },
                  ]
                : []),
            ]}
            max={c.confirmed_value}
          />
          {!rec && (
            <p className="muted mt-2 text-xs">
              Invoiced and banked: <NotRecorded />. The 2025 data has no payment fields; they are never inferred.
            </p>
          )}
          <div className="faint mt-3 border-t pt-2 text-[11.5px]" style={{ borderColor: 'var(--border)' }}>
            Data audit: {totalDuplicatesDropped(base)} exact duplicate rows dropped (
            {Object.entries(base.audit)
              .filter(([, a]) => a.exact_duplicates_dropped)
              .map(([k, a]) => `${k} ${a.exact_duplicates_dropped}: ${a.duplicate_ids.join(', ')}`)
              .join('; ') || 'none'}
            ).
          </div>
        </Card>
      </div>
    </div>
  );
}

function TargetRow({ label, actual, goal, fmt, color }: { label: string; actual: number; goal: number | null; fmt: (n: number) => string; color?: string }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="muted">{label}</span>
        <span className="num">
          <b>{fmt(actual)}</b>
          <span className="faint"> / {goal === null ? '—' : fmt(goal)}</span>
          {goal ? <span className="faint ml-1.5 text-xs">{pct(actual / goal)}</span> : null}
        </span>
      </div>
      <Progress value={actual} goal={goal ?? 0} color={color} />
    </div>
  );
}

function Waterfall({ rows, max }: { rows: Array<{ label: string; v: number; ids: string[]; strong?: boolean }>; max: number }) {
  return (
    <div className="grid gap-1.5 text-[13px]">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[110px_1fr_64px] items-center gap-2" title={r.ids.join(', ')}>
          <span className={r.strong ? 'font-medium' : 'muted'}>{r.label}</span>
          <div className="h-3.5 rounded-sm" style={{ background: 'var(--surface-2)' }}>
            <div className="h-3.5 rounded-sm" style={{ width: `${max ? (Math.abs(r.v) / max) * 100 : 0}%`, background: r.v < 0 ? 'var(--text-3)' : r.label.startsWith('Banked') ? 'var(--series-banked)' : r.label === 'Invoiced' ? 'var(--series-invoiced)' : 'var(--series-confirmed)' }} />
          </div>
          <span className={`num text-right ${r.strong ? 'font-semibold' : ''}`}>{lakh(r.v)}</span>
        </div>
      ))}
    </div>
  );
}
