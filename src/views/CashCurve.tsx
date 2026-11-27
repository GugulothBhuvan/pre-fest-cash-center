import { useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStore } from '../state/store';
import { cashCurve, type CurvePoint } from '../engine/cash';
import { BAND_ACTIONS, CASH_BANDS } from '../config/thresholds';
import { Badge, Card, NotRecorded } from '../components/ui';
import { lakh, pct, shortDate } from '../lib/format';

export default function CashCurveView() {
  const { live, asOf } = useStore();
  const curve = useMemo(() => cashCurve(live, asOf), [live, asOf]);
  const [table, setTable] = useState(false);
  const rec = curve.payments_recorded;
  const data = curve.points.map((p) => ({ ...p, x: p.label === 'as-of' ? `as-of ${shortDate(p.date)}` : p.label }));

  return (
    <div className="grid gap-3">
      <Card
        title="Cash curve: Confirmed → Invoiced → Banked, by week to T"
        subtitle={
          rec
            ? `Cumulative, as of each week's end (no leakage past ${asOf}; data ends ${curve.dataEnd}). Bands are relative to the master cash line toward ${lakh(curve.goal)} banked by T.`
            : 'Cumulative confirmed cash by week. Invoices, receipts and banked cash are not recorded in this dataset, so the Stop/Change/Hold/Scale bands cannot be evaluated.'
        }
        right={
          <div className="flex items-center gap-2">
            {curve.band && <Badge level={curve.band} />}
            <button className="btn" onClick={() => setTable((t) => !t)} aria-pressed={table}>
              {table ? 'Chart' : 'Table'}
            </button>
          </div>
        }
      >
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Legend">
          <LegendItem c="var(--series-confirmed)" label="Confirmed cash" />
          {rec && <LegendItem c="var(--series-invoiced)" label="Invoiced" />}
          {rec && <LegendItem c="var(--series-banked)" label="Banked (UTR)" w={3} />}
          {rec && <LegendItem c="var(--series-plan)" label="Master line: v6 Plan ₹15.88L" dashed />}
          {rec && <LegendItem c="var(--series-plan)" label="Stretch ₹28.46L" dotted />}
          {rec && <LegendItem c="var(--text-3)" label="Do nothing ₹5.0L" dotted />}
          {rec && (
            <span className="faint inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: 'var(--band-stop)' }} />
              <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: 'var(--band-change)' }} />
              <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: 'var(--band-hold)' }} />
              <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: 'var(--band-scale)' }} />
              Stop / Change / Hold / Scale bands
            </span>
          )}
          <span className="faint">dotted vertical = as-of</span>
        </div>
        {table ? (
          <CurveTable points={curve.points} rec={rec} />
        ) : (
          <div className="h-[340px] w-full sm:h-[380px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="2 4" />
                <XAxis dataKey="x" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} />
                <YAxis tickFormatter={(v) => lakh(v, 0)} width={48} tickLine={false} axisLine={false} />
                {rec && (
                  <>
                    <Area dataKey="bandStop" stackId="b" stroke="none" fill="var(--band-stop)" name="Stop band" isAnimationActive={false} legendType="none" />
                    <Area dataKey="bandChange" stackId="b" stroke="none" fill="var(--band-change)" name="Change band" isAnimationActive={false} legendType="none" />
                    <Area dataKey="bandHold" stackId="b" stroke="none" fill="var(--band-hold)" name="Hold band" isAnimationActive={false} legendType="none" />
                    <Area dataKey="bandScale" stackId="b" stroke="none" fill="var(--band-scale)" name="Scale band" isAnimationActive={false} legendType="none" />
                    <Line dataKey="plan" name="Master line (v6 Plan)" stroke="var(--series-plan)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                    <Line dataKey="stretch" name="Stretch" stroke="var(--series-plan)" strokeDasharray="1 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                    <Line dataKey="doNothing" name="Do nothing" stroke="var(--text-3)" strokeDasharray="1 4" strokeWidth={1} dot={false} isAnimationActive={false} />
                  </>
                )}
                <Line dataKey="confirmed" name="Confirmed cash" stroke="var(--series-confirmed)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                {rec && <Line dataKey="invoiced" name="Invoiced" stroke="var(--series-invoiced)" strokeWidth={2} dot={false} isAnimationActive={false} />}
                {rec && <Line dataKey="banked" name="Banked (UTR)" stroke="var(--series-banked)" strokeWidth={2.5} dot={{ r: 3, strokeWidth: 0, fill: 'var(--series-banked)' }} isAnimationActive={false} />}
                <ReferenceLine x={data.find((d) => d.isAsOf)?.x} stroke="var(--text-3)" strokeDasharray="2 3" />
                <Tooltip content={<CurveTooltip rec={rec} />} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        <Card title="Bands vs the v6 plan line" subtitle="Banked ÷ plan line at the checkpoint">
          <ul className="grid gap-2 text-[13px]">
            <BandRow level="Scale" range={`> ${pct(CASH_BANDS.scale)}`} fill="var(--band-scale)" />
            <BandRow level="Hold" range={`${pct(CASH_BANDS.hold)} – ${pct(CASH_BANDS.scale)}`} fill="var(--band-hold)" />
            <BandRow level="Change" range={`${pct(CASH_BANDS.change)} – ${pct(CASH_BANDS.hold)}`} fill="var(--band-change)" />
            <BandRow level="Stop" range={`≤ ${pct(CASH_BANDS.change)}`} fill="var(--band-stop)" />
            <li className="faint text-[11.5px]">At T−5 the v6 line is ₹9.26L: Scale &gt; ₹10.19L · Hold ₹8.34–10.19L · Change ₹5.56–8.34L · Stop ≤ ₹5.56L.</li>
          </ul>
        </Card>
        <Card title={`Position at ${asOf}`}>
          {rec && curve.ratio !== null ? (
            <div className="grid gap-1.5 text-[13px]">
              <Row k="Banked (UTR)" v={lakh(curve.asOfPoint.banked)} />
              <Row k="Master line" v={lakh(curve.asOfPoint.plan)} />
              <Row k="Ratio" v={pct(curve.ratio)} />
              <Row k="Weeks to T" v={curve.asOfPoint.weeksToT.toFixed(1)} />
              <div className="mt-1 flex items-start gap-2">
                <Badge level={curve.band!} />
                <span className="muted text-xs">{BAND_ACTIONS[curve.band!]}</span>
              </div>
            </div>
          ) : (
            <div className="grid gap-1.5 text-[13px]">
              <Row k="Confirmed cash" v={lakh(curve.asOfPoint.confirmed)} />
              <Row k="Invoiced" v={<NotRecorded />} />
              <Row k="Banked" v={<NotRecorded />} />
              <p className="faint mt-1 text-xs">Switch to the 2026 live dataset to see bands evaluated on recorded receipts.</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function LegendItem({ c, label, dashed, dotted, w = 2 }: { c: string; label: string; dashed?: boolean; dotted?: boolean; w?: number }) {
  return (
    <span className="muted inline-flex items-center gap-1.5">
      <svg width="18" height="6" aria-hidden>
        <line x1="0" y1="3" x2="18" y2="3" stroke={c} strokeWidth={w} strokeDasharray={dashed ? '4 3' : dotted ? '1 3' : undefined} />
      </svg>
      {label}
    </span>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="muted">{k}</span>
      <span className="num font-medium">{v}</span>
    </div>
  );
}

function BandRow({ level, range, fill }: { level: 'Scale' | 'Hold' | 'Change' | 'Stop'; range: string; fill: string }) {
  return (
    <li className="grid grid-cols-[22px_82px_1fr] items-start gap-x-2 gap-y-0.5 sm:grid-cols-[22px_82px_96px_1fr]">
      <span className="mt-0.5 inline-block h-4 w-5 rounded-sm border" style={{ background: fill, borderColor: 'var(--border)' }} />
      <span>
        <Badge level={level} />
      </span>
      <span className="num muted pt-0.5 text-xs">{range}</span>
      <span className="faint col-span-3 text-xs sm:col-span-1 sm:pt-0.5">{BAND_ACTIONS[level]}</span>
    </li>
  );
}

function CurveTooltip({ active, payload, rec }: { active?: boolean; payload?: Array<{ payload: CurvePoint & { x: string } }>; rec: boolean }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const ratio = p.banked !== null && p.plan ? p.banked / p.plan : null;
  return (
    <div className="card px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold">
        {p.x} · {p.date}
      </div>
      <TipRow c="var(--series-confirmed)" k="Confirmed cash" v={p.confirmed === null ? 'after as-of' : lakh(p.confirmed)} />
      {rec && <TipRow c="var(--series-invoiced)" k="Invoiced" v={p.invoiced === null ? 'after as-of' : lakh(p.invoiced)} />}
      {rec && <TipRow c="var(--series-banked)" k="Banked (UTR)" v={p.banked === null ? 'after as-of' : lakh(p.banked)} />}
      {rec && <TipRow c="var(--series-plan)" k="Master line (Plan)" v={lakh(p.plan)} />}
      {rec && <TipRow c="var(--series-plan)" k="Stretch" v={lakh(p.stretch)} />}
      {rec && <TipRow c="var(--text-3)" k="Do nothing" v={lakh(p.doNothing)} />}
      {ratio !== null && <div className="faint mt-1">Banked / plan: {pct(ratio)}</div>}
    </div>
  );
}

function TipRow({ c, k, v }: { c: string; k: string; v: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-block h-0.5 w-3" style={{ background: c }} />
      <span className="muted">{k}</span>
      <span className="num ml-auto pl-3 font-medium">{v}</span>
    </div>
  );
}

function CurveTable({ points, rec }: { points: CurvePoint[]; rec: boolean }) {
  return (
    <div className="scroll-x">
      <table className="tbl">
        <thead>
          <tr>
            <th>Week</th>
            <th>Date</th>
            <th className="r">Confirmed cash</th>
            <th className="r">Invoiced</th>
            <th className="r">Banked</th>
            <th className="r">Plan</th>
            <th className="r">Banked / plan</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.date} style={p.isAsOf ? { fontWeight: 600 } : undefined}>
              <td>{p.label}</td>
              <td className="num">{p.date}</td>
              <td className="r num">{p.confirmed === null ? '—' : lakh(p.confirmed)}</td>
              <td className="r num">{rec ? (p.invoiced === null ? '—' : lakh(p.invoiced)) : <NotRecorded />}</td>
              <td className="r num">{rec ? (p.banked === null ? '—' : lakh(p.banked)) : <NotRecorded />}</td>
              <td className="r num">{p.plan === null ? '—' : lakh(p.plan)}</td>
              <td className="r num">{p.banked !== null && p.plan ? pct(p.banked / p.plan) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
