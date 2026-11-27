import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import raw2025 from '../data/campusfest2025.json';
import raw2026 from '../data/bengaluru2026.json';
import { applyEdits, clean, defaultAsOf } from '../engine/engine';
import type { CleanDataset, DealEdit, RawDataset, Task } from '../engine/types';
import type { UserRole } from '../lib/supabase';

export type DatasetId = 'campusfest2025' | 'bengaluru2026';

export const ORIGINALS: Record<DatasetId, RawDataset> = {
  campusfest2025: raw2025 as unknown as RawDataset,
  bengaluru2026: raw2026 as unknown as RawDataset,
};

interface Persisted {
  edits: DealEdit[];
  tasks: Task[];
  asOf?: string;
  uploaded?: RawDataset | null;
}

const KEY = (id: string) => `growth-center:v1:${id}`;

function load(id: DatasetId): Persisted {
  try {
    const s = localStorage.getItem(KEY(id));
    if (!s) return { edits: [], tasks: [] };
    const p = JSON.parse(s) as Persisted;
    return { edits: Array.isArray(p.edits) ? p.edits : [], tasks: Array.isArray(p.tasks) ? p.tasks : [], asOf: p.asOf, uploaded: p.uploaded ?? null };
  } catch {
    return { edits: [], tasks: [] };
  }
}

function save(id: DatasetId, p: Persisted): string | null {
  try {
    localStorage.setItem(KEY(id), JSON.stringify(p));
    return null;
  } catch (e) {
    // Quota or privacy mode: keep working in memory.
    try {
      localStorage.setItem(KEY(id), JSON.stringify({ ...p, uploaded: null }));
      return p.uploaded ? 'Uploaded dataset is too large for browser storage; it will last for this session only.' : null;
    } catch {
      return `Could not save to browser storage (${String(e).slice(0, 60)}). Changes last for this session only.`;
    }
  }
}

export interface Toast {
  id: number;
  text: string;
  tone?: 'good' | 'neutral' | 'warn';
  action?: { label: string; run: () => void };
}

interface Store {
  datasetId: DatasetId;
  setDatasetId: (id: DatasetId) => void;
  raw: RawDataset;
  base: CleanDataset;
  live: CleanDataset;
  isUploaded: boolean;
  asOf: string;
  setAsOf: (d: string) => void;
  edits: DealEdit[];
  editDeal: (e: Omit<DealEdit, 'seq' | 'at'>) => void;
  undoLastEdit: () => void;
  tasks: Task[];
  addTask: (t: Omit<Task, 'id' | 'created_at' | 'status'> & { status?: Task['status'] }) => Task;
  updateTask: (id: string, patch: Partial<Task>) => void;
  removeTask: (id: string) => void;
  resetDataset: () => void;
  uploadDataset: (ds: RawDataset) => void;
  storageWarning: string | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  focusDeal: string | null;
  openDeal: (id: string | null) => void;
  tab: string;
  setTab: (t: string) => void;
  toasts: Toast[];
  notify: (text: string, opts?: { tone?: Toast['tone']; action?: Toast['action'] }) => void;
  dismissToast: (id: number) => void;
  copilotOpen: boolean;
  setCopilotOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  /** Open the copilot and ask a question (used by Overview / Alerts buttons). */
  askCopilot: (q: string) => void;
  pendingAsk: string | null;
  consumeAsk: () => string | null;
  /** Who is using the app ("" = not chosen yet). "Sponsorship lead" sees the whole team. */
  me: string;
  setMe: (name: string) => void;
  /** Simple hides model detail for the team; Analyst shows everything. */
  mode: 'simple' | 'analyst';
  setMode: (m: 'simple' | 'analyst') => void;
  tourStep: number | null;
  startTour: () => void;
  setTourStep: (n: number | null) => void;
  helpOpen: boolean;
  setHelpOpen: (v: boolean) => void;
  /** Auth-driven RBAC fields (injected by StoreProvider when AuthProvider is present). */
  role: UserRole;
  authOwnerName: string | null;
  setAuthRole: (role: UserRole, ownerName: string | null) => void;
}

export const LEAD = 'Sponsorship lead';

function readPref(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function writePref(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

const Ctx = createContext<Store | null>(null);

function initialTheme(): 'light' | 'dark' {
  try {
    const t = localStorage.getItem('growth-center:theme');
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* ignore */
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialDataset(): DatasetId {
  try {
    const u = new URLSearchParams(window.location.search).get('dataset');
    if (u === 'campusfest2025' || u === 'bengaluru2026') return u;
    const d = localStorage.getItem('growth-center:dataset');
    if (d === 'campusfest2025' || d === 'bengaluru2026') return d;
  } catch {
    /* ignore */
  }
  return 'bengaluru2026';
}

export function StoreProvider({ children, role: initRole = 'head', authOwnerName: initOwner = null }: { children: ReactNode; role?: UserRole; authOwnerName?: string | null }) {
  const [role, setRole] = useState<UserRole>(initRole);
  const [authOwnerName, setAuthOwnerName] = useState<string | null>(initOwner);
  const setAuthRole = useCallback((r: UserRole, o: string | null) => { setRole(r); setAuthOwnerName(o); }, []);
  const [datasetId, setDatasetIdState] = useState<DatasetId>(initialDataset);
  const [state, setState] = useState<Record<DatasetId, Persisted>>(() => ({ campusfest2025: load('campusfest2025'), bengaluru2026: load('bengaluru2026') }));
  const [storageWarning, setWarning] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme);
  const [focusDeal, openDeal] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (text: string, opts: { tone?: Toast['tone']; action?: Toast['action'] } = {}) => {
      const id = ++toastSeq.current;
      setToasts((t) => [...t.slice(-2), { id, text, ...opts }]);
      setTimeout(() => dismissToast(id), opts.action ? 7000 : 4000);
    },
    [dismissToast],
  );
  const [copilotOpen, setCopilotOpen] = useState<boolean>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('copilot');
      if (q !== null) return q === '1';
    } catch {
      /* ignore */
    }
    return typeof window !== 'undefined' && window.innerWidth >= 1536;
  });
  const [pendingAsk, setPendingAsk] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const askCopilot = useCallback((q: string) => {
    pendingRef.current = q;
    setPendingAsk(q);
    setCopilotOpen(true);
  }, []);
  const consumeAsk = useCallback(() => {
    const q = pendingRef.current;
    pendingRef.current = null;
    setPendingAsk(null);
    return q;
  }, []);
  const [tab, setTab] = useState<string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('tab') ?? 'home';
    } catch {
      return 'home';
    }
  });
  const [me, setMeState] = useState<string>(() => {
    try {
      const u = new URLSearchParams(window.location.search).get('me');
      if (u !== null) return u;
    } catch {
      /* ignore */
    }
    return readPref('growth-center:me') ?? '';
  });
  const setMe = useCallback((name: string) => {
    setMeState(name);
    writePref('growth-center:me', name);
  }, []);
  const [mode, setModeState] = useState<'simple' | 'analyst'>(() => {
    try {
      const u = new URLSearchParams(window.location.search).get('mode');
      if (u === 'simple' || u === 'analyst') return u;
    } catch {
      /* ignore */
    }
    return readPref('growth-center:mode') === 'analyst' ? 'analyst' : 'simple';
  });
  const setMode = useCallback((m: 'simple' | 'analyst') => {
    setModeState(m);
    writePref('growth-center:mode', m);
  }, []);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const startTour = useCallback(() => {
    setHelpOpen(false);
    setTab('todo');
    setTourStep(0);
  }, []);

  // Sync role → me and mode whenever auth role changes
  useEffect(() => {
    if (role === 'head') {
      setMeState(LEAD);
      setModeState('analyst');
    } else if (role === 'core_member') {
      setMeState(authOwnerName ?? '');
      setModeState('analyst');
    } else {
      // associate
      setMeState(authOwnerName ?? '');
      setModeState('simple');
    }
  }, [role, authOwnerName]);

  const cur = state[datasetId];
  const raw = cur.uploaded ?? ORIGINALS[datasetId];
  const base = useMemo(() => {
    try {
      return clean(raw);
    } catch {
      return clean(ORIGINALS[datasetId]);
    }
  }, [raw, datasetId]);
  const live = useMemo(() => applyEdits(base, cur.edits), [base, cur.edits]);
  const asOf = cur.asOf ?? defaultAsOf(raw);

  const update = useCallback(
    (fn: (p: Persisted) => Persisted) => {
      setState((s) => {
        const next = fn(s[datasetId]);
        setWarning(save(datasetId, next));
        return { ...s, [datasetId]: next };
      });
    },
    [datasetId],
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('growth-center:theme', theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  const setDatasetId = useCallback((id: DatasetId) => {
    setDatasetIdState(id);
    openDeal(null);
    try {
      localStorage.setItem('growth-center:dataset', id);
    } catch {
      /* ignore */
    }
  }, []);

  const store: Store = {
    datasetId,
    setDatasetId,
    raw,
    base,
    live,
    isUploaded: Boolean(cur.uploaded),
    asOf,
    setAsOf: (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && update((p) => ({ ...p, asOf: d })),
    edits: cur.edits,
    editDeal: (e) => {
      update((p) => ({
        ...p,
        edits: [...p.edits, { ...e, seq: (p.edits[p.edits.length - 1]?.seq ?? 0) + 1, at: `${p.asOf ?? defaultAsOf(raw)}T23:59:00+05:30` }],
      }));
      const what = Object.keys(e.changes ?? {}).concat(e.payment ? ['payment'] : [], e.stall_reason !== undefined ? ['stall reason'] : []).join(', ').replace(/_/g, ' ');
      notify(`${e.opportunity_id} updated${what ? ` (${what})` : ''}. Every metric has been recalculated.`, { tone: 'good', action: { label: 'Undo', run: () => update((p) => ({ ...p, edits: p.edits.slice(0, -1) })) } });
    },
    undoLastEdit: () => update((p) => ({ ...p, edits: p.edits.slice(0, -1) })),
    tasks: cur.tasks,
    addTask: (t) => {
      const dup = cur.tasks.find((x) => x.status === 'open' && x.title.trim().toLowerCase() === t.title.trim().toLowerCase() && (x.deal_id ?? null) === (t.deal_id ?? null));
      if (dup) {
        notify(`Already in Tasks: "${dup.title}"`, { tone: 'neutral', action: { label: 'View', run: () => setTab('tasks') } });
        return dup;
      }
      const task: Task = { status: 'open', ...t, id: `TK${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, created_at: new Date().toISOString() };
      update((p) => ({ ...p, tasks: [task, ...p.tasks] }));
      notify(`Task created${task.deal_id ? ` for ${task.deal_id}` : ''} · ${task.owner} · due ${task.deadline}`, { tone: 'good', action: { label: 'View', run: () => setTab('tasks') } });
      return task;
    },
    updateTask: (id, patch) => update((p) => ({ ...p, tasks: p.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
    removeTask: (id) => {
      const idx = cur.tasks.findIndex((t) => t.id === id);
      const gone = cur.tasks[idx];
      update((p) => ({ ...p, tasks: p.tasks.filter((t) => t.id !== id) }));
      if (gone)
        notify(`Deleted "${gone.title}"`, {
          tone: 'neutral',
          action: { label: 'Undo', run: () => update((p) => ({ ...p, tasks: p.tasks.some((t) => t.id === gone.id) ? p.tasks : [...p.tasks.slice(0, idx), gone, ...p.tasks.slice(idx)] })) },
        });
    },
    resetDataset: () => {
      update(() => ({ edits: [], tasks: [], uploaded: null }));
      openDeal(null);
    },
    uploadDataset: (ds) => {
      update((p) => ({ ...p, uploaded: ds, edits: [], asOf: defaultAsOf(ds) }));
      openDeal(null);
    },
    storageWarning,
    theme,
    toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    focusDeal,
    openDeal,
    tab,
    setTab,
    toasts,
    notify,
    dismissToast,
    copilotOpen,
    setCopilotOpen,
    askCopilot,
    pendingAsk,
    consumeAsk,
    me,
    setMe,
    mode,
    setMode,
    tourStep,
    startTour,
    setTourStep: (n) => {
      setTourStep(n);
      if (n === null) writePref('growth-center:toured', '1');
    },
    helpOpen,
    setHelpOpen,
    role,
    authOwnerName,
    setAuthRole,
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}
