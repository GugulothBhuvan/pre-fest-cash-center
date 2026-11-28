import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../state/store';
import { useAuth } from '../auth/AuthContext';
import { addDays, snapshot } from '../engine/engine';
import type { Task } from '../engine/types';
import { Card, Tag } from '../components/ui';
import { shortDate } from '../lib/format';

export default function Tasks() {
  const { tasks, addTask, updateTask, removeTask, live, asOf, openDeal } = useStore();
  const { role, ownerName } = useAuth();
  const isAssociate = role === 'associate';
  const isHead = role === 'head';
  const snap = useMemo(() => snapshot(live, asOf), [live, asOf]);
  const owners = useMemo(() => [...new Set([...live.tables.opp_history.map((h) => h.owner_name), ...tasks.map((t) => t.owner)])].filter(Boolean).sort(), [live, tasks]);
  const [filter, setFilter] = useState<'open' | 'done' | 'all'>('open');
  const [editing, setEditing] = useState<string | null>(null);
  const blank = { title: '', owner: isAssociate ? (ownerName ?? owners[0] ?? '') : (owners[0] ?? ''), deadline: addDays(asOf, 3), deal_id: '' };
  const [form, setForm] = useState(blank);

  // Associates only see their own tasks
  const shown = tasks
    .filter((t) => filter === 'all' || t.status === filter)
    .filter((t) => isAssociate ? t.owner === ownerName : true)
    .sort((a, b) => a.deadline.localeCompare(b.deadline));

  const submit = () => {
    if (!form.title.trim()) return;
    if (editing) {
      updateTask(editing, { title: form.title.trim(), owner: form.owner, deadline: form.deadline, deal_id: form.deal_id || null });
      setEditing(null);
    } else addTask({ title: form.title.trim(), owner: form.owner, deadline: form.deadline, deal_id: form.deal_id || null, source: 'manual' });
    setForm({ ...blank });
  };
  const startEdit = (t: Task) => {
    setEditing(t.id);
    setForm({ title: t.title, owner: t.owner, deadline: t.deadline, deal_id: t.deal_id ?? '' });
  };

  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Card title={editing ? 'Edit task' : 'New task'} subtitle="Tasks persist in this browser, per dataset." className="lg:col-span-1">
        <form
          className="grid gap-2.5 text-[13px]"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="grid gap-1">
            <span className="muted text-xs">Title</span>
            <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Call Mosaic Mobility about the unpaid advance" required />
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="muted text-xs">Owner</span>
              <input className="input" list="owners" value={form.owner} onChange={(e) => !isAssociate && setForm({ ...form, owner: e.target.value })} disabled={isAssociate} />
              <datalist id="owners">
                {owners.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </label>
            <label className="grid gap-1">
              <span className="muted text-xs">Deadline</span>
              <input type="date" className="input" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} required />
            </label>
          </div>
          <label className="grid gap-1">
            <span className="muted text-xs">Linked deal</span>
            <select className="input" value={form.deal_id} onChange={(e) => setForm({ ...form, deal_id: e.target.value })}>
              <option value="">None</option>
              {snap.opps
                .slice()
                .sort((a, b) => a.opportunity_id.localeCompare(b.opportunity_id))
                .map((o) => (
                  <option key={o.opportunity_id} value={o.opportunity_id}>
                    {o.opportunity_id} · {o.brand_name}
                  </option>
                ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button className="btn btn-primary" type="submit">
              {editing ? <Check size={14} /> : <Plus size={14} />} {editing ? 'Save' : 'Add task'}
            </button>
            {editing && (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm({ ...blank });
                }}
              >
                <X size={14} /> Cancel
              </button>
            )}
          </div>
        </form>
      </Card>

      <Card
        className="lg:col-span-2"
        title={`Tasks (${tasks.filter((t) => t.status === 'open').length} open)`}
        right={
          <div className="flex overflow-hidden rounded-md border text-xs" style={{ borderColor: 'var(--border)' }}>
            {(['open', 'done', 'all'] as const).map((f) => (
              <button key={f} className="px-2.5 py-1" style={filter === f ? { background: 'var(--surface-2)', fontWeight: 600 } : { color: 'var(--text-2)' }} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
        }
        pad={false}
      >
        {shown.length === 0 ? (
          <p className="muted px-4 pb-4 text-sm">No {filter === 'all' ? '' : filter} tasks. Create one here, from the Stall Drawer, or ask the Copilot.</p>
        ) : (
          <ul>
            {shown.map((t) => {
              const overdue = t.status === 'open' && t.deadline < asOf;
              const opp = t.deal_id ? snap.oppById.get(t.deal_id) : undefined;
              return (
                <li key={t.id} className="flex items-start gap-3 border-t px-4 py-2.5" style={{ borderColor: 'var(--border)' }}>
                  <input type="checkbox" className="mt-1" checked={t.status === 'done'} onChange={(e) => updateTask(t.id, { status: e.target.checked ? 'done' : 'open' })} aria-label={`Complete ${t.title}`} />
                  <div className="min-w-0 flex-1">
                    <div className={`text-[13px] ${t.status === 'done' ? 'faint line-through' : 'font-medium'}`}>{t.title}</div>
                    <div className="faint mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
                      <span>{t.owner}</span>
                      <span className="num" style={overdue ? { color: 'var(--critical)', fontWeight: 600 } : undefined}>
                        due {shortDate(t.deadline)}
                        {overdue ? ' · overdue' : ''}
                      </span>
                      {t.deal_id && (
                        <button className="chip" onClick={() => openDeal(t.deal_id)}>
                          {t.deal_id}
                          {opp ? ` · ${opp.brand_name}` : ''}
                        </button>
                      )}
                      {t.source !== 'manual' && <Tag>{t.source === 'copilot' ? 'from copilot' : 'from deal check'}</Tag>}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button className="btn" onClick={() => startEdit(t)} aria-label="Edit task">
                      <Pencil size={13} />
                    </button>
                    {/* Only head can delete others' tasks; associate/core can delete own */}
                    {(isHead || t.owner === ownerName) && (
                      <button className="btn" onClick={() => removeTask(t.id)} aria-label="Delete task">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
