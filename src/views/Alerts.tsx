import { useMemo, useState } from 'react';
import { Bot, ClipboardPlus, Stethoscope } from 'lucide-react';
import { addDays, snapshot } from '../engine/engine';
import type { Alert } from '../engine/alerts';
import { fmtSignal, signalReadings, weekNumber } from '../engine/alerts';
import { LEAD, useStore } from '../state/store';
import { useAuth } from '../auth/AuthContext';
import { Badge, Card, Cites } from '../components/ui';
import { plainText } from '../lib/terms';

export default function Alerts({ alerts }: { alerts: Alert[] }) {
  const { live, asOf, addTask, openDeal, askCopilot, me, mode } = useStore();
  const { role } = useAuth();
  const isHead = role === 'head';
  const leadView = isHead || mode === 'analyst' || me === LEAD;
  const say = (t: string) => (mode === 'simple' ? plainText(t) : t);
  const [showTable, setShowTable] = useState(false);
  const RANK: Record<string, number> = { Stop: 0, Change: 1, Pending: 2, Info: 3, Hold: 4, Scale: 5 };
  const sorted = [...alerts].sort((a, b) => (RANK[a.level] ?? 9) - (RANK[b.level] ?? 9));
  const snap = useMemo(() => snapshot(live, asOf), [live, asOf]);
  const ownerFor = (a: Alert) => { const id = a.cite.find((x) => /^O\d+/.test(x)); return (id && snap.oppById.get(id)?.owner_name) || 'Sponsorship lead'; };
  const ask = (a: Alert) =>
    a.area === 'Cash' ? "We're behind on cash: what now?" : a.area === 'Pipeline' ? 'Which deals are stalled? why?' : a.area === 'Signal' ? `Why is the ${a.title.split(':')[0]} signal in ${a.level}?` : `Explain: ${say(a.title)}`;
  const wk = weekNumber(live, asOf);
  const bets = useMemo(() => signalReadings(live, asOf), [live, asOf]);
  const isTeam = (a: Alert) => a.area === 'Cash' || a.area === 'Pipeline' || a.area === 'Target';
  const teamAlerts = sorted.filter(isTeam);
  const leadAlerts = sorted.filter((a) => !isTeam(a));
  const counts = alerts.reduce<Record<string, number>>((m, a) => ((m[a.level] = (m[a.level] ?? 0) + 1), m), {});
  const renderCard = (a: Alert) => (
          <Card key={a.id}>
      <div className="pt-3">
        <div className="flex items-start gap-2">
          <Badge level={a.level} />
          <span className="faint text-[11px] uppercase tracking-wide">{a.area}</span>
        </div>
        <h3 className="mt-1.5 text-[13.5px] font-semibold">{say(a.title)}</h3>
        <p className="muted mt-0.5 text-[12.5px]">{say(a.detail)}</p>
        <p className="mt-1.5 text-[12.5px]">
          <span className="faint">Action: </span>
          {say(a.action)}
        </p>
        {(a.level === 'Change' || a.level === 'Stop' || a.area === 'Pipeline') && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {a.cite.some((id) => /^O\d+/.test(id)) && (
              <button className="btn btn-primary" onClick={() => openDeal(a.cite.find((id) => /^O\d+/.test(id))!)}>
                <Stethoscope size={14} /> {a.area === 'Pipeline' ? `Diagnose ${a.cite.filter((id) => /^O\d+/.test(id)).length} deals` : 'Open first deal'}
              </button>
            )}
            <button
              className="btn"
              onClick={() => addTask({ title: `${a.area}: ${a.action}`.slice(0, 160), owner: ownerFor(a), deadline: addDays(asOf, 2), deal_id: a.cite.find((id) => /^O\d+/.test(id)) ?? null, source: 'manual' })}
            >
              <ClipboardPlus size={14} /> Create task
            </button>
            <button className="btn" onClick={() => askCopilot(ask(a))}>
              <Bot size={14} /> Ask copilot
            </button>
          </div>
        )}
        <details className="mt-1.5">
          <summary className="faint cursor-pointer text-[11.5px]">{mode === 'simple' ? 'Where this comes from' : 'Evidence rows'}</summary>
          <Cites ids={a.cite} max={10} />
        </details>
      </div>
    </Card>
  );
  return (
    <div className="grid gap-3">
      <div className="card flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
        {(['Stop', 'Change', 'Pending', 'Hold', 'Scale', 'Info'] as const).map((l) =>
          counts[l] ? (
            <span key={l} className="flex items-center gap-1">
              <Badge level={l} />
              <span className="num muted">{counts[l]}</span>
            </span>
          ) : null,
        )}
        <span className="faint ml-auto text-xs">{wk !== null ? `Campaign week ${wk} (week 1 = 12 weeks before the fest)` : ''}</span>
      </div>
      <section aria-labelledby="team-actions">
        <h2 id="team-actions" className="mb-1 text-[14px] font-semibold">
          What the team should do
        </h2>
        <p className="faint mb-2 text-[12px]">Money, deals and targets. Each one has a next step you can start now.</p>
        {teamAlerts.length === 0 ? (
          <p className="card muted px-4 py-4 text-[13px]">Nothing needs action right now.</p>
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2">{teamAlerts.map(renderCard)}</div>
        )}
      </section>
      {leadAlerts.length > 0 && isHead && (
        <details className="group" open={leadView}>
          <summary className="cursor-pointer list-none">
            <h2 className="inline text-[14px] font-semibold">For the sponsorship lead: strategy signals and channels</h2>
            <span className="faint ml-2 text-[12px]">({leadAlerts.length}) · {leadView ? 'hide' : 'show'}</span>
          </summary>
          <p className="faint mb-2 mt-1 text-[12px]">Early warnings on the five plays and on which channels work. The lead decides whether to change plan.</p>
          <div className="grid gap-2.5 md:grid-cols-2">{leadAlerts.map(renderCard)}</div>
        </details>
      )}
      {bets.length > 0 && isHead && (
        <button className="btn justify-self-start" onClick={() => setShowTable((v) => !v)} aria-expanded={showTable}>
          {showTable ? 'Hide' : 'Show'} the signal bands table
        </button>
      )}
      {bets.length > 0 && isHead && showTable && (
        <Card title="Six leading signals (strategy v6)" subtitle="Bands centred on Plan. Scale above the upper band · Hold · Change · Stop at or below the lower band. Each is read in its decision week." pad={false}>
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Signal (week)</th>
                  <th>Reading</th>
                  <th>Band</th>
                  <th className="r">Plan</th>
                  <th className="r">Scale</th>
                  <th className="r">Hold</th>
                  <th className="r">Change</th>
                  <th className="r">Stop</th>
                  <th>Owner</th>
                  <th>Action now</th>
                </tr>
              </thead>
              <tbody>
                {bets.map((b) => {
                  const f = (v: number) => fmtSignal(b.rule, v);
                  return (
                    <tr key={b.rule.id}>
                      <td>
                        <div className="font-medium">
                          {b.rule.idea} · {b.rule.signal}
                        </div>
                        <div className="faint text-[11px]">Wk {b.rule.decisionWeek}</div>
                      </td>
                      <td className="num whitespace-nowrap">{b.display}</td>
                      <td>
                        <Badge level={b.level} />
                      </td>
                      <td className="r num">{f(b.rule.plan)}</td>
                      <td className="r num">&gt;{f(b.rule.scaleAbove)}</td>
                      <td className="r num whitespace-nowrap">
                        {f(b.rule.holdFrom)}–{f(b.rule.scaleAbove)}
                      </td>
                      <td className="r num whitespace-nowrap">
                        {f(b.rule.stopAtOrBelow)}–{f(b.rule.holdFrom)}
                      </td>
                      <td className="r num">≤{f(b.rule.stopAtOrBelow)}</td>
                      <td className="muted whitespace-nowrap">{b.rule.owner}</td>
                      <td className="muted text-xs">{b.rule.actions[b.band]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
