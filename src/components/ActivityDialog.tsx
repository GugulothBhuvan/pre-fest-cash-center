// Log a touchpoint on a deal, or add a brand-new lead. Both write rows into the dataset overlay, so the funnel,
// bet signals, pipeline and copilot all see them straight away.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MessageSquarePlus, Plus, X } from 'lucide-react';
import { ACTIVITY_TYPES, LEAD, useStore, type ActivityTypeId } from '../state/store';
import { pipeline } from '../engine/engine';
import { STAGE_ORDER, type Stage } from '../engine/types';
import { lakh, STAGE_LABEL } from '../lib/format';
import { plainCampaign } from '../lib/terms';

export function ActivityDialog() {
  const s = useStore();
  const st = s.activity;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!st) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && s.setActivity(null);
    window.addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [st, s]);
  if (!st) return null;
  const close = () => s.setActivity(null);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={st.kind === 'lead' ? 'Add a new lead' : 'Log activity'}>
      <div className="absolute inset-0 bg-slate-900/40" onClick={close} />
      <div ref={ref} className="card relative max-h-[92vh] w-full overflow-y-auto rounded-b-none p-5 sm:max-w-[520px] sm:rounded-b-2xl">
        <div className="mb-4 flex items-start gap-3">
          <span className="grad-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]">{st.kind === 'lead' ? <Plus size={18} /> : <MessageSquarePlus size={18} />}</span>
          <div className="min-w-0 flex-1">
            <h2 className="display text-[18px] font-semibold">{st.kind === 'lead' ? 'Add a new lead' : 'Log activity'}</h2>
            <p className="muted text-[12.5px]">
              {st.kind === 'lead' ? 'Creates the brand, contact and a deal at Prospecting.' : 'Every touch you log feeds the funnel and the bet signals.'} Dated {s.asOf}.
            </p>
          </div>
          <button className="btn !px-2" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {st.kind === 'lead' ? <LeadForm onDone={close} /> : <LogForm dealId={st.dealId ?? null} brandId={st.brandId ?? null} onDone={close} />}
      </div>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid min-w-0 gap-1 text-[13px] [&>select]:w-full [&>select]:min-w-0">
      <span className="font-semibold">{label}</span>
      {children}
      {hint && <span className="faint text-[12px]">{hint}</span>}
    </label>
  );
}

function useDefaultOwner() {
  const s = useStore();
  return s.me && s.me !== LEAD && s.people.includes(s.me) ? s.me : (s.people[0] ?? '');
}

function LogForm({ dealId, brandId, onDone }: { dealId: string | null; brandId: string | null; onDone: () => void }) {
  const s = useStore();
  const owner = useDefaultOwner();
  const mine = s.role !== 'head' && s.me && s.me !== LEAD;
  const deals = useMemo(() => {
    const all = pipeline(s.live, s.asOf, { stage: 'all' });
    const list = mine ? all.filter((o) => o.owner_name === s.me || o.opportunity_id === dealId) : all;
    return list.sort((a, b) => Number(b.open) - Number(a.open) || a.brand_name.localeCompare(b.brand_name));
  }, [s.live, s.asOf, mine, s.me, dealId]);
  const initial = dealId ?? (brandId ? deals.find((d) => d.brand_id === brandId)?.opportunity_id : undefined) ?? deals.find((d) => d.open)?.opportunity_id ?? '';
  const [deal, setDeal] = useState(initial);
  const [type, setType] = useState<ActivityTypeId>('reply_pos');
  const [note, setNote] = useState('');
  const [move, setMove] = useState<Stage | ''>('');
  const cur = deals.find((d) => d.opportunity_id === deal);
  const nextStages = cur ? STAGE_ORDER.filter((x) => STAGE_ORDER.indexOf(x) > STAGE_ORDER.indexOf(cur.stage as Stage)) : [];
  return (
    <form
      className="grid gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!cur) return;
        s.logActivity({ brand_id: cur.brand_id, opportunity_id: cur.opportunity_id, type, summary: note, owner_name: cur.owner_name || owner, move_to: move || null });
        onDone();
      }}
    >
      <Field label="Deal">
        <select className="input" value={deal} onChange={(e) => setDeal(e.target.value)} required>
          {deals.map((d) => (
            <option key={d.opportunity_id} value={d.opportunity_id}>
              {d.brand_name} · {STAGE_LABEL[d.stage] ?? d.stage} · {lakh(d.proposed_value_inr)}
              {mine ? '' : ` · ${d.owner_name.split(' ')[0]}`}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-[13px] font-semibold">What happened</legend>
        <div className="flex flex-wrap gap-1.5">
          {ACTIVITY_TYPES.map((t) => (
            <button
              type="button"
              key={t.id}
              aria-pressed={type === t.id}
              onClick={() => setType(t.id)}
              className="pill border"
              style={
                type === t.id
                  ? { background: 'var(--accent-soft)', color: 'var(--accent-ink)', borderColor: 'var(--accent-line)' }
                  : { background: 'var(--surface)', color: 'var(--text-2)', borderColor: 'var(--border-strong)' }
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      <Field label="Note" hint="One line the next person can act on.">
        <textarea className="input min-h-[72px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Asked for last year's footfall proof; call back Thursday" maxLength={280} />
      </Field>
      {nextStages.length > 0 && s.role !== 'associate' && (
        <Field label="Also move the deal to">
          <select className="input" value={move} onChange={(e) => setMove(e.target.value as Stage | '')}>
            <option value="">Keep at {STAGE_LABEL[cur!.stage] ?? cur!.stage}</option>
            {nextStages.map((x) => (
              <option key={x} value={x}>
                {STAGE_LABEL[x] ?? x}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!cur}>
          Log activity
        </button>
      </div>
    </form>
  );
}

function LeadForm({ onDone }: { onDone: () => void }) {
  const s = useStore();
  const defOwner = useDefaultOwner();
  const industries = useMemo(() => [...new Set(s.live.tables.brands.map((b) => b.industry))].sort(), [s.live]);
  const campaigns = s.live.tables.campaigns;
  const windows = s.raw.plan ? Object.entries(s.raw.plan.windows) : [];
  const canPickOwner = s.role === 'head';
  const [f, setF] = useState({
    brand_name: '',
    industry: industries[0] ?? '',
    contact_name: '',
    job_title: 'Brand Marketing Lead',
    owner_name: defOwner,
    campaign_id: campaigns[0]?.sponsor_campaign_id ?? '',
    value: '',
    support_type: 'cash' as 'cash' | 'in_kind',
    window: windows[0]?.[0] ?? '',
    note: '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const exists = s.live.tables.brands.some((b) => b.brand_name.trim().toLowerCase() === f.brand_name.trim().toLowerCase());
  return (
    <form
      className="grid gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.brand_name.trim() || exists) return;
        s.addLead({
          brand_name: f.brand_name,
          industry: f.industry,
          contact_name: f.contact_name,
          job_title: f.job_title,
          owner_name: f.owner_name,
          campaign_id: f.campaign_id,
          proposed_value_inr: Number(f.value) * 100000,
          support_type: f.support_type,
          window: f.window || null,
          note: f.note,
        });
        onDone();
      }}
    >
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Brand" hint={exists ? 'This brand is already in the data. Log activity on its deal instead.' : undefined}>
          <input className="input" value={f.brand_name} onChange={set('brand_name')} required placeholder="e.g. Third Wave Coffee" />
        </Field>
        <Field label="Industry">
          <select className="input" value={f.industry} onChange={set('industry')}>
            {industries.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </Field>
        <Field label="Contact name">
          <input className="input" value={f.contact_name} onChange={set('contact_name')} placeholder="Who you spoke to" />
        </Field>
        <Field label="Their role">
          <input className="input" value={f.job_title} onChange={set('job_title')} />
        </Field>
        <Field label="Source">
          <select className="input" value={f.campaign_id} onChange={set('campaign_id')}>
            {campaigns.map((c) => (
              <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>
                {plainCampaign(c.campaign_name)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Owner">
          <select className="input" value={f.owner_name} onChange={set('owner_name')} disabled={!canPickOwner}>
            {s.people.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Ask (₹ lakh)">
          <input className="input num" type="number" min={0} step={0.25} value={f.value} onChange={set('value')} required placeholder="2.5" />
        </Field>
        <Field label="Support">
          <select className="input" value={f.support_type} onChange={set('support_type')}>
            <option value="cash">Cash</option>
            <option value="in_kind">In kind</option>
          </select>
        </Field>
        {windows.length > 0 && (
          <Field label="Signing window">
            <select className="input" value={f.window} onChange={set('window')}>
              {windows.map(([k, w]) => (
                <option key={k} value={k}>
                  {w.label.startsWith(k) ? w.label.replace(/\s*\(.*$/, '') : `${k} · ${w.label}`}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Field label="First note">
        <input className="input" value={f.note} onChange={set('note')} placeholder="How the lead came in" maxLength={200} />
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!f.brand_name.trim() || exists}>
          Add lead
        </button>
      </div>
    </form>
  );
}
