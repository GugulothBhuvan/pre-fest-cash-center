import { useMemo } from 'react';
import { useStore } from '../state/store';
import { channelTable, staleDeals, warmCold } from '../engine/engine';
import { computeAlerts } from '../engine/alerts';
import { diagnose } from '../engine/stall';
import { Badge, Card, Cites, Tag } from '../components/ui';
import { lakh, pct, STAGE_LABEL } from '../lib/format';

export default function Channels() {
  const { live, asOf, openDeal } = useStore();
  const rows = useMemo(() => channelTable(live, asOf), [live, asOf]);
  const wc = useMemo(() => warmCold(live, asOf), [live, asOf]);
  const stale = useMemo(() => staleDeals(live, asOf), [live, asOf]);
  const alerts = useMemo(() => Object.fromEntries(computeAlerts(live, asOf).filter((a) => a.area === 'Channel').map((a) => [a.id.slice(3), a])), [live, asOf]);

  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <OriginCard title="Warm origin" sub="introduction · web inbound · renewal" d={wc.warm} />
        <OriginCard title="Cold origin" sub="email · LinkedIn · other outbound" d={wc.cold} />
      </div>

      <Card title="Per-campaign performance" subtitle={`As of ${asOf}. Deals attributed by originating campaign (observational, not causal). Brands by first touch.`} pad={false}>
        <div className="scroll-x">
          <table className="tbl">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Signal</th>
                <th className="r">Brands 1st touch</th>
                <th className="r">Met</th>
                <th className="r">Attempts</th>
                <th className="r">Opps</th>
                <th className="r">Won</th>
                <th className="r">Lost</th>
                <th className="r">Open</th>
                <th className="r">Win rate</th>
                <th className="r">Conf. cash</th>
                <th className="r">In-kind</th>
                <th className="r">Open value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sponsor_campaign_id}>
                  <td>
                    <div className="font-medium">{r.campaign_name}</div>
                    <div className="faint text-[11px]">
                      {r.sponsor_campaign_id} · {r.channel} · {r.owner_name} · <span style={{ color: r.warm ? 'var(--good)' : 'var(--text-3)' }}>{r.warm ? 'warm' : 'cold'}</span>
                    </div>
                  </td>
                  <td>{alerts[r.sponsor_campaign_id] ? <Badge level={alerts[r.sponsor_campaign_id].level} /> : <span className="faint text-xs">n &lt; 3</span>}</td>
                  <td className="r num">{r.brands_first_touch}</td>
                  <td className="r num">{r.meetings}</td>
                  <td className="r num">{r.attempts}</td>
                  <td className="r num">{r.opps}</td>
                  <td className="r num font-medium">{r.confirmed}</td>
                  <td className="r num">{r.lost}</td>
                  <td className="r num">{r.open}</td>
                  <td className="r num">{r.win_rate === null ? '—' : pct(r.win_rate)}</td>
                  <td className="r num">{lakh(r.confirmed_cash)}</td>
                  <td className="r num">{lakh(r.confirmed_inkind)}</td>
                  <td className="r num">{lakh(r.open_value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="faint px-4 py-2 text-[11.5px]">Win rate = won ÷ (won + lost + withdrawn). Signal rules: Stop if ≥5 opps and 0 won; Scale if ≥50% of ≥3 resolved won; otherwise Change.</p>
      </Card>

      <Card
        title={`Stalled deals (${stale.length})`}
        subtitle="Open and (negotiating > 10 days or no stage move > 14 days). Pre-registered 14-day rule."
        right={stale.length ? <span className="num muted text-xs">{lakh(stale.reduce((t, o) => t + o.proposed_value_inr, 0))} at risk</span> : undefined}
        pad={false}
      >
        {stale.length === 0 ? (
          <p className="muted px-4 pb-4 text-sm">No stalled deals on this date.</p>
        ) : (
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Deal</th>
                  <th>Stage</th>
                  <th className="r">Days</th>
                  <th className="r">Value</th>
                  <th>Owner</th>
                  <th>Root cause</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {stale.map((o) => {
                  const d = diagnose(live, asOf, o.opportunity_id)!;
                  return (
                    <tr key={o.opportunity_id}>
                      <td>
                        <span className="chip mr-1.5">{o.opportunity_id}</span>
                        {o.brand_name}
                        <div className="faint text-[11px]">{o.originating_campaign_name}</div>
                      </td>
                      <td>{STAGE_LABEL[o.stage]}</td>
                      <td className="r num">{o.days_in_stage}</td>
                      <td className="r num">{lakh(o.proposed_value_inr)}</td>
                      <td className="whitespace-nowrap">{o.owner_name}</td>
                      <td className="whitespace-nowrap">
                        {d.cause_label} <Tag tone={d.basis === 'recorded' ? 'accent' : 'neutral'}>{d.basis}</Tag>
                      </td>
                      <td>
                        <button className="btn" onClick={() => openDeal(o.opportunity_id)}>
                          Diagnose
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function OriginCard({ title, sub, d }: { title: string; sub: string; d: ReturnType<typeof warmCold>['warm'] }) {
  const resolved = d.confirmed + d.lost;
  return (
    <Card title={title} subtitle={sub}>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <div>
          <span className="num text-[26px] font-semibold">
            {d.confirmed}/{d.opps}
          </span>
          <span className="muted ml-1.5 text-xs">opportunities confirmed</span>
        </div>
        <div className="num text-[13px]">
          <span className="muted">win rate (resolved) </span>
          <b>{resolved ? pct(d.confirmed / resolved) : '—'}</b>
        </div>
        <div className="num text-[13px]">
          <span className="muted">cash </span>
          <b>{lakh(d.confirmed_cash)}</b>
        </div>
        <div className="num text-[13px]">
          <span className="muted">open </span>
          <b>
            {d.open} · {lakh(d.open_value)}
          </b>
        </div>
      </div>
      <Cites ids={d.ids} max={8} />
    </Card>
  );
}
