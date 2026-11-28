import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Cpu, MessageSquarePlus, Send, Sparkles, Trash2, UserPlus, X } from 'lucide-react';
import { useStore } from '../state/store';
import { routeOffline, type RouterMemory } from '../copilot/offline';
import { seasonPhase } from '../copilot/playbook';
import { askOnline, checkOnline, type GeminiContent, type ToolCallLog } from '../copilot/online';
import type { TaskProposal } from '../copilot/tools';
import { Cites, Tag } from './ui';

interface Msg {
  role: 'user' | 'assistant';
  text: string;
  calls?: ToolCallLog[];
  cite?: string[];
  proposal?: TaskProposal & { state: 'pending' | 'saved' | 'cancelled' };
  mode?: 'online' | 'offline';
  error?: string;
  followups?: string[];
}

const CHAT_KEY = (id: string) => `growth-center:v1:chat:${id}`;
const STARTERS: Record<string, string[]> = {
  bengaluru2026: ['What should I do today?', 'Who owes us money before the fest?', "We're behind on cash: what now?", 'Who is overloaded on the team?', 'A sponsor says no budget. What do I say?'],
  campusfest2025: ['Show the funnel as of 15 Mar', 'Warm vs cold channels', 'Which deals are stalled?', 'When did 2025 sponsors pay?'],
};

interface Saved {
  msgs: Msg[];
  memory: RouterMemory;
  history: GeminiContent[];
}

/** Persist the conversation per dataset; tool results are dropped (they are recomputed on demand) to keep storage small. */
function loadChat(id: string): Saved {
  try {
    const raw = localStorage.getItem(CHAT_KEY(id));
    if (!raw) return { msgs: [], memory: {}, history: [] };
    const p = JSON.parse(raw) as Partial<Saved>;
    return { msgs: Array.isArray(p.msgs) ? p.msgs : [], memory: p.memory ?? {}, history: Array.isArray(p.history) ? p.history : [] };
  } catch {
    return { msgs: [], memory: {}, history: [] };
  }
}
function saveChat(id: string, v: Saved) {
  const slim: Saved = {
    msgs: v.msgs.slice(-60).map((m) => ({ ...m, calls: m.calls?.map((c) => ({ name: c.name, args: c.args, result: { ok: c.result.ok, data: null, cite: [] } })) })),
    memory: v.memory,
    history: v.history.slice(-24),
  };
  try {
    localStorage.setItem(CHAT_KEY(id), JSON.stringify(slim));
  } catch {
    try {
      localStorage.setItem(CHAT_KEY(id), JSON.stringify({ ...slim, history: [] }));
    } catch {
      /* storage full: keep the chat in memory only */
    }
  }
}

const SUGGEST: Record<string, string[]> = {
  bengaluru2026: ['Who owes us money?', 'Draft a payment reminder', "Which deals haven't replied in 7 days?"],
  campusfest2025: ['Warm vs cold channels', 'Which deals are stalled?', 'How much cash was collected?'],
};

export default function Copilot({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [mode, setMode] = useState<{ online: boolean; model?: string; checked: boolean }>({ online: false, checked: false });
  const [forceOffline, setForceOffline] = useState(false);
  const [msgs, setMsgs] = useState<Record<string, Msg[]>>(() => ({ [s.datasetId]: loadChat(s.datasetId).msgs }));
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const memRef = useRef<Record<string, RouterMemory>>({ [s.datasetId]: loadChat(s.datasetId).memory });
  const histRef = useRef<Record<string, GeminiContent[]>>({ [s.datasetId]: loadChat(s.datasetId).history });
  const endRef = useRef<HTMLDivElement>(null);
  const key = s.datasetId;
  const list = msgs[key] ?? [];
  const online = mode.online && !forceOffline;

  useEffect(() => {
    let live = true;
    checkOnline().then((r) => live && setMode({ online: r.configured, model: r.model, checked: true }));
    return () => {
      live = false;
    };
  }, []);
  // Load a dataset's saved conversation the first time it is shown.
  useEffect(() => {
    if (msgs[key] === undefined) {
      const c = loadChat(key);
      memRef.current[key] = c.memory;
      histRef.current[key] = c.history;
      setMsgs((all) => ({ ...all, [key]: c.msgs }));
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (msgs[key] !== undefined) saveChat(key, { msgs: msgs[key], memory: memRef.current[key] ?? {}, history: histRef.current[key] ?? [] });
  }, [msgs, key]);
  // Questions sent from Overview / Alerts buttons.
  useEffect(() => {
    if (s.pendingAsk && mode.checked && !busy) {
      const q = s.consumeAsk();
      if (q) void ask(q);
    }
  }, [s.pendingAsk, mode.checked, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // scroll only the message list (never the page)
    const el = endRef.current?.parentElement;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, busy]);

  const push = (m: Msg) => setMsgs((all) => ({ ...all, [key]: [...(all[key] ?? []), m] }));
  const patchProposal = (idx: number, state: 'saved' | 'cancelled') =>
    setMsgs((all) => ({ ...all, [key]: (all[key] ?? []).map((m, i) => (i === idx && m.proposal ? { ...m, proposal: { ...m.proposal, state } } : m)) }));

  async function ask(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    setInput('');
    push({ role: 'user', text });
    const ctx = { ds: s.live, asOf: s.asOf, tasks: s.tasks, me: s.me };
    if (online) {
      setBusy(true);
      try {
        const r = await askOnline(histRef.current[key] ?? [], text, ctx, {
          dataset_label: s.live.label,
          as_of: s.asOf,
          payments_recorded: s.live.payments_recorded,
          fest_date: s.live.event.event_starts_at.slice(0, 10),
          user_name: s.me || '',
          user_role: !s.me || s.me === 'Sponsorship lead' ? 'sponsorship lead (whole team)' : 'closer',
          weeks_to_fest: Math.round(((Date.parse(s.live.event.event_starts_at) - Date.parse(`${s.asOf}T23:59:00+05:30`)) / 604_800_000) * 10) / 10,
          phase: seasonPhase((Date.parse(s.live.event.event_starts_at) - Date.parse(`${s.asOf}T23:59:00+05:30`)) / 604_800_000).phase,
        });
        histRef.current[key] = r.history.slice(-40);
        push({ role: 'assistant', text: r.text, calls: r.calls, cite: r.cite, mode: 'online', proposal: r.proposal ? { ...r.proposal, state: 'pending' } : undefined });
      } catch (e) {
        // Fall back to the deterministic router for this question.
        const a = routeOffline(text, ctx, memRef.current[key]);
        memRef.current[key] = a.memory;
        push({
          role: 'assistant',
          text: a.text,
          error: `Gemini didn't answer (${String((e as Error).message).slice(0, 100)}), so this answer comes from the deterministic router.`,
          calls: a.calls,
          cite: a.cite,
          mode: 'offline',
          followups: a.followups,
          proposal: a.proposal ? { ...a.proposal, state: 'pending' } : undefined,
        });
      } finally {
        setBusy(false);
      }
    } else {
      const a = routeOffline(text, ctx, memRef.current[key]);
      memRef.current[key] = a.memory;
      push({ role: 'assistant', text: a.text, calls: a.calls, cite: a.cite, mode: 'offline', followups: a.followups, proposal: a.proposal ? { ...a.proposal, state: 'pending' } : undefined });
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden" style={{ background: 'var(--surface)' }}>
      <div className="flex items-center gap-2.5 border-b px-4 py-3" style={{ borderColor: 'var(--border)', paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <span className="grad-bg flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]" style={{ boxShadow: 'var(--shadow-btn)' }}>
          <Sparkles size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="display truncate text-[15px] font-semibold">AI Copilot</div>
          <div className="faint truncate text-[11.5px]" title="Every number comes from a deterministic tool run on the live, edited data">Answers from our data, with row ids</div>
        </div>
        {online ? (
          <span title={`Gemini model: ${mode.model}`}>
            <Tag tone="accent">Gemini</Tag>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded border px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-2)', borderColor: 'var(--border)' }} title="No Gemini key on the server (or forced offline). A deterministic intent router calls the same tools.">
            <Cpu size={11} /> Offline mode
          </span>
        )}
        {mode.online && (
          <button className="faint text-[11px] underline" onClick={() => setForceOffline((f) => !f)}>
            {forceOffline ? 'use AI' : 'force offline'}
          </button>
        )}
        <button
          className="btn !min-h-0 !px-1.5 !py-1"
          title="Clear conversation"
          aria-label="Clear conversation"
          onClick={() => {
            setMsgs((m) => ({ ...m, [key]: [] }));
            memRef.current[key] = {};
            histRef.current[key] = [];
          }}
        >
          <Trash2 size={13} />
        </button>
        <button className="btn !min-h-0 !px-1.5 !py-1" onClick={onClose} aria-label="Close copilot">
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {list.length === 0 && (
          <div className="text-[13px]">
            <div className="rounded-2xl p-4" style={{ background: 'var(--accent-soft)' }}>
              <div className="display text-[17px] font-semibold" style={{ color: 'var(--accent-ink)' }}>
                {s.me && s.me !== 'Sponsorship lead' ? `Hi ${s.me.split(' ')[0]}, what do you need?` : 'What do you need?'}
              </div>
              <p className="muted mt-1 text-[12.5px]">Cash, stuck deals, payments, pitches, workload. Every number cites row ids; anything not in the data is refused, not guessed.</p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button className="btn !justify-start !text-[12.5px]" onClick={() => s.setActivity({ kind: 'log' })}>
                <MessageSquarePlus size={14} style={{ color: 'var(--accent)' }} /> Log activity
              </button>
              <button className="btn !justify-start !text-[12.5px]" onClick={() => s.setActivity({ kind: 'lead' })}>
                <UserPlus size={14} style={{ color: 'var(--accent)' }} /> New lead
              </button>
            </div>
            <div className="lbl mb-1.5 mt-4">Try asking</div>
            <div className="grid gap-1.5">
              {(STARTERS[key] ?? []).map((q) => (
                <button key={q} className="rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition hover:border-[var(--accent-line)] hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border)' }} onClick={() => ask(q)}>
                  {q}
                </button>
              ))}
            </div>
            {!mode.online && mode.checked && <p className="faint mt-3 text-[11.5px]">Offline mode: no Gemini key on the server, so a deterministic router calls the same tools.</p>}
          </div>
        )}
        {list.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : ''}>
            {m.role === 'user' ? (
              <div className="max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 text-[13px] text-white" style={{ background: 'var(--grad)' }}>
                {m.text}
              </div>
            ) : (
              <div className="rounded-2xl rounded-tl-md border px-3.5 py-2.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-3)' }}>
                {m.error && (
                  <div className="mb-1.5 flex items-start gap-1.5 text-[11.5px]" style={{ color: 'var(--serious)' }}>
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {m.error}
                  </div>
                )}
                <AnswerText text={m.text.replace(/\n\nSources: .*$/s, '')} />
                {m.proposal && (
                  <div className="mt-2 rounded-md border p-2 text-[12.5px]" style={{ borderColor: 'var(--accent)', background: 'var(--accent-soft)' }}>
                    <div className="font-medium">{m.proposal.title}</div>
                    <div className="muted text-xs">
                      {m.proposal.owner} · due {m.proposal.deadline}
                      {m.proposal.deal_id ? ` · ${m.proposal.deal_id}` : ''}
                    </div>
                    {m.proposal.state === 'pending' ? (
                      <div className="mt-1.5 flex gap-2">
                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            s.addTask({ title: m.proposal!.title, owner: m.proposal!.owner, deadline: m.proposal!.deadline, deal_id: m.proposal!.deal_id, source: 'copilot' });
                            patchProposal(i, 'saved');
                          }}
                        >
                          <Check size={13} /> Confirm
                        </button>
                        <button className="btn" onClick={() => patchProposal(i, 'cancelled')}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1 text-xs font-medium" style={{ color: m.proposal.state === 'saved' ? 'var(--good)' : 'var(--text-3)' }}>
                        {m.proposal.state === 'saved' ? 'Saved to Tasks.' : 'Cancelled. Nothing saved.'}
                      </div>
                    )}
                  </div>
                )}
                {m.cite && m.cite.length > 0 && <Cites ids={m.cite} max={10} label="Sources" />}
                {i === list.length - 1 && m.followups && m.followups.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.followups.map((f) => (
                      <button key={f} className="chip !font-sans !text-[11.5px]" onClick={() => ask(f)} disabled={busy}>
                        {f}
                      </button>
                    ))}
                  </div>
                )}
                {m.calls && m.calls.length > 0 && (
                  <details className="mt-1.5">
                    <summary className="faint flex cursor-pointer list-none items-center gap-1 text-[11px]">
                      <ChevronDown size={11} /> {m.calls.length} tool call{m.calls.length > 1 ? 's' : ''} · {m.mode === 'online' ? 'Gemini' : 'offline router'}
                    </summary>
                    <ul className="mt-1 space-y-0.5">
                      {m.calls.map((c, j) => (
                        <li key={j} className="chip block max-w-full truncate !font-mono" title={JSON.stringify(c.args)}>
                          {c.name}({Object.entries(c.args).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')})
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="faint text-xs">Running tools…</div>}
        <div ref={endRef} />
      </div>

      <div className="border-t px-4 py-3" style={{ borderColor: 'var(--border)', paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {(SUGGEST[key] ?? []).slice(0, list.length ? 3 : 0).map((q) => (
            <button key={q} className="chip shrink-0 !font-sans !text-[11.5px]" onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input className="input flex-1 !rounded-xl" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about cash, deals, payments…" aria-label="Ask the copilot" />
          <button className="btn btn-primary" type="submit" disabled={busy || !input.trim()} aria-label="Send">
            <Send size={14} />
          </button>
        </form>
      </div>
    </div>
  );
}

/** Render an answer: the first line (the conclusion) in bold, "Evidence:" lines muted. */
function AnswerText({ text }: { text: string }) {
  // Light Markdown: Gemini often answers with headings, **bold** and bullets. Render them instead of showing the symbols.
  const lines = text
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l));
  // collapse repeated blank lines
  const tidy = lines.filter((l, i) => l.trim() || (i > 0 && lines[i - 1].trim()));
  let first = true;
  return (
    <div className="text-[12.8px] leading-relaxed">
      {tidy.map((raw, i) => {
        if (!raw.trim()) return <div key={i} className="h-1.5" />;
        const heading = /^\s*#{1,6}\s+/.test(raw);
        const bullet = raw.match(/^(\s*)([*•-]|\d+\.)\s+(.*)$/);
        const body = (heading ? raw.replace(/^\s*#{1,6}\s+/, '') : bullet ? bullet[3] : raw).trim();
        const isFirst = first && !heading;
        if (!heading) first = false;
        if (/^Evidence:/.test(body))
          return (
            <div key={i} className="faint mt-1 text-[11.5px]">
              {body}
            </div>
          );
        if (heading)
          return (
            <div key={i} className="mt-1.5 text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-2)' }}>
              {inline(body.replace(/\*\*/g, ''))}
            </div>
          );
        if (bullet)
          return (
            <div key={i} className="flex gap-1.5" style={{ paddingLeft: Math.min(bullet[1].length, 4) * 6 }}>
              <span className="faint shrink-0">{/\d/.test(bullet[2]) ? bullet[2] : '•'}</span>
              <span className="min-w-0">{inline(body)}</span>
            </div>
          );
        return (
          <div key={i} className={isFirst ? 'font-semibold' : undefined}>
            {inline(body)}
          </div>
        );
      })}
    </div>
  );
}

/** **bold** → <b>; *(ids)* or *text* → plain. */
function inline(t: string) {
  const parts = t.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    /^\*\*[^*]+\*\*$/.test(part) ? <b key={i}>{part.slice(2, -2)}</b> : <span key={i}>{part.replace(/(^|\s)\*(?=\S)([^*]+?)\*(?=\s|$|[.,;:])/g, '$1$2').replace(/\*/g, '')}</span>,
  );
}
