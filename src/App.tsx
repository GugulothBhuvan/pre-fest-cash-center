import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Bot,
  ChevronDown,
  ClipboardList,
  Database,
  Handshake,
  HelpCircle,
  House,
  LayoutDashboard,
  LineChart,
  ListTodo,
  LogOut,
  Menu,
  Moon,
  RotateCcw,
  Sun,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useStore, type DatasetId } from './state/store';
import { useAuth } from './auth/AuthContext';
import { computeAlerts } from './engine/alerts';
import { totalDuplicatesDropped } from './engine/engine';
import Overview from './views/Overview';
import Today from './views/Today';
import { HelpPanel, Tour, Welcome } from './components/Guide';
import CashCurveView from './views/CashCurve';
import Channels from './views/Channels';
import Deals from './views/Deals';
import Tasks from './views/Tasks';
import Alerts from './views/Alerts';
import StallDrawer from './components/StallDrawer';
import Copilot from './components/Copilot';
import UploadDialog from './components/UploadDialog';

type Icon = LucideIcon;
interface NavItem {
  id: string;
  label: string;
  icon: Icon;
  hint: string;
}

const MAIN_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: House, hint: 'Where the team stands today' },
  { id: 'todo', label: 'My to-dos', icon: ListTodo, hint: 'Your to-dos for today, most urgent first' },
  { id: 'deals', label: 'Deals', icon: Handshake, hint: 'Every sponsor deal, with quick actions' },
  { id: 'tasks', label: 'Tasks', icon: ClipboardList, hint: 'Follow-ups with an owner and a due date' },
  { id: 'alerts', label: 'Alerts', icon: Bell, hint: 'What needs action, and the lead\'s signals' },
];
const ANALYST_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, hint: 'Funnel, cash and projections' },
  { id: 'cash', label: 'Cash curve', icon: LineChart, hint: 'Money in the bank against the plan, week by week' },
  { id: 'channels', label: 'What works', icon: BarChart3, hint: 'Which channels and campaigns convert' },
];

const DATASETS: Array<{ id: DatasetId; short: string; long: string }> = [
  { id: 'bengaluru2026', short: '2026 live (synthetic)', long: 'Bengaluru Fest 2026 — Live Campaign (synthetic plan data)' },
  { id: 'campusfest2025', short: 'CampusFest 2025', long: 'CampusFest 2025 source data' },
];

const ROLE_BADGE: Record<string, { label: string; color: string }> = {
  head: { label: 'Head', color: '#7c3aed' },
  core_member: { label: 'Core Team', color: '#0284c7' },
  associate: { label: 'Associate', color: '#059669' },
};

export default function App() {
  const s = useStore();
  const { profile, role, signOut } = useAuth();
  const { copilotOpen, setCopilotOpen } = s;
  const [uploadOpen, setUploadOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const alerts = useMemo(() => computeAlerts(s.live, s.asOf), [s.live, s.asOf]);
  const urgent = alerts.filter((a) => (a.level === 'Stop' || a.level === 'Change') && (a.area === 'Cash' || a.area === 'Pipeline' || a.area === 'Target')).length;
  const mainRef = useRef<HTMLDivElement>(null);
  const analyst = s.mode === 'analyst';
  const isAssociate = role === 'associate';
  const isHead = role === 'head';

  // Associates skip 'home' (team view) — land on 'todo'
  const visibleMain = isAssociate ? MAIN_NAV.filter((n) => n.id !== 'home') : MAIN_NAV;
  const visible = [...visibleMain, ...(analyst ? ANALYST_NAV : [])];
  const tab = visible.some((t) => t.id === s.tab) ? s.tab : (isAssociate ? 'todo' : 'home');

  useEffect(() => {
    window.scrollTo?.({ top: 0 });
    setNavOpen(false);
  }, [s.tab]);
  useEffect(() => {
    if (!navOpen) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [navOpen]);

  const fest = s.raw.event.event_starts_at.slice(0, 10);
  const daysToFest = Math.round((Date.parse(`${fest}T12:00:00Z`) - Date.parse(`${s.asOf}T12:00:00Z`)) / 86_400_000);
  const current = visible.find((t) => t.id === tab);
  const badge = ROLE_BADGE[role] ?? ROLE_BADGE.associate;

  const navButton = (t: NavItem) => {
    const active = tab === t.id;
    const I = t.icon;
    return (
      <li key={t.id}>
        <button
          onClick={() => s.setTab(t.id)}
          aria-current={active ? 'page' : undefined}
          title={t.hint}
          data-tour={t.id === 'todo' ? 'nav-todo' : undefined}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13.5px] font-medium transition-colors"
          style={active ? { background: 'var(--accent-soft)', color: 'var(--accent)' } : { color: 'var(--text-2)' }}
        >
          <I size={16} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t.label}</span>
          {t.id === 'alerts' && urgent > 0 && (
            <span className="num rounded-full px-1.5 text-[10.5px] font-semibold text-white" style={{ background: 'var(--critical)' }} aria-label={`${urgent} need action`}>
              {urgent}
            </span>
          )}
        </button>
      </li>
    );
  };

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col gap-1 p-2.5">
      <ul className="grid gap-0.5">{visibleMain.map(navButton)}</ul>
      <ul className="mt-0.5 grid gap-0.5">
        <li>
          <button
            onClick={() => { setCopilotOpen((o) => !o); setNavOpen(false); }}
            aria-pressed={copilotOpen}
            data-tour="copilot"
            title="Ask questions in plain English; it answers from our data"
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13.5px] font-medium"
            style={copilotOpen ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-2)' }}
          >
            <Bot size={16} className="shrink-0" />
            <span className="flex-1">Copilot</span>
            <span className="text-[10.5px] opacity-70">{copilotOpen ? 'open' : 'ask'}</span>
          </button>
        </li>
      </ul>
      {analyst && (
        <>
          <div className="faint mt-3 px-2.5 text-[10.5px] font-semibold uppercase tracking-wider">Analyst</div>
          <ul className="grid gap-0.5">{ANALYST_NAV.map(navButton)}</ul>
        </>
      )}
      <div className="mt-auto grid gap-0.5 border-t pt-2" style={{ borderColor: 'var(--border)' }}>
        <button
          onClick={() => { s.setHelpOpen(true); setNavOpen(false); }}
          data-tour="help"
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13.5px] font-medium"
          style={{ color: 'var(--text-2)' }}
        >
          <HelpCircle size={16} /> Help and tour
        </button>
        <div className="faint px-2.5 pt-1 text-[11px] leading-snug">{daysToFest > 0 ? `${daysToFest} days to the fest` : 'Fest has started'}</div>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-4">
          <button className="btn !px-2 lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen}>
            <Menu size={16} />
          </button>
          <div className="mr-auto flex min-w-0 items-center gap-2">
            <img src="/favicon.svg" alt="" className="h-7 w-7 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[14px] font-semibold tracking-tight">Pre-Fest Cash Center</div>
              <div className="faint hidden truncate text-[11px] sm:block">
                {current ? current.label : ''} · {daysToFest > 0 ? `${daysToFest} days to fest (${new Date(`${fest}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })})` : 'fest has started'}
              </div>
            </div>
          </div>
          <div className="order-3 flex w-full flex-wrap items-center gap-2 sm:order-2 sm:w-auto">
            {/* Dataset switcher & as-of: head only */}
            {isHead && analyst && (
              <>
                <div role="group" aria-label="Dataset" className="flex shrink-0 overflow-hidden rounded-md border text-[12.5px]" style={{ borderColor: 'var(--border)' }}>
                  {DATASETS.map((d) => (
                    <button
                      key={d.id}
                      aria-pressed={s.datasetId === d.id}
                      title={d.long}
                      onClick={() => s.setDatasetId(d.id)}
                      className="px-2.5 py-1.5 font-medium"
                      style={s.datasetId === d.id ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-2)' }}
                    >
                      <span className="hidden sm:inline">{d.short}</span>
                      <span className="sm:hidden">{d.id === 'bengaluru2026' ? '2026 live' : '2025'}</span>
                    </button>
                  ))}
                </div>
                <label className="flex min-w-0 items-center gap-1.5 text-[12px]">
                  <span className="muted">As of</span>
                  <input
                    type="date"
                    className="input num w-[138px]"
                    value={s.asOf}
                    min={s.raw.event.history_start}
                    max={s.raw.event.history_end > fest ? s.raw.event.history_end : fest}
                    onChange={(e) => s.setAsOf(e.target.value)}
                    aria-label="As-of date (end of day IST)"
                  />
                </label>
              </>
            )}
          </div>
          <div className="order-2 flex items-center gap-1.5 sm:order-3">
            {/* Upload & Reset: head only */}
            {isHead && analyst && (
              <>
                <button className="btn !px-2 md:!px-2.5" onClick={() => setUploadOpen(true)} title="Upload CSV / XLSX of the same schema" aria-label="Upload data">
                  <Upload size={14} />
                  <span className="hidden md:inline">Upload</span>
                </button>
                <button
                  className="btn !px-2 md:!px-2.5"
                  title="Discard edits, tasks and uploads for this dataset"
                  aria-label="Reset to original data"
                  onClick={() => {
                    if (window.confirm(`Reset "${s.raw.label}" to the original data? Edits (${s.edits.length}), tasks (${s.tasks.length}) and any upload for this dataset are discarded.`)) s.resetDataset();
                  }}
                >
                  <RotateCcw size={14} />
                  <span className="hidden md:inline">Reset</span>
                </button>
              </>
            )}
            <button className="btn !px-2" onClick={s.toggleTheme} aria-label="Toggle light/dark">
              {s.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            {/* User badge + sign out */}
            <div className="flex items-center gap-1.5">
              <span className="hidden rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-white sm:inline" style={{ background: badge.color }}>
                {badge.label}
              </span>
              <span className="faint hidden text-[12px] sm:inline">{profile?.full_name || profile?.email}</span>
              <button className="btn !px-2" onClick={() => signOut()} title="Sign out" aria-label="Sign out">
                <LogOut size={14} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        <aside
          className="sticky top-[53px] hidden h-[calc(100vh-53px)] w-[208px] shrink-0 border-r lg:block"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
          aria-label="Sidebar"
        >
          {sidebar}
        </aside>
        {navOpen && (
          <div className="fixed inset-0 z-[65] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="absolute inset-0 bg-black/40" onClick={() => setNavOpen(false)} />
            <div className="relative flex h-full w-[260px] max-w-[85vw] flex-col border-r shadow-2xl" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-between border-b px-3 py-2.5" style={{ borderColor: 'var(--border)' }}>
                <span className="text-[14px] font-semibold">Menu</span>
                <button className="btn !px-2" onClick={() => setNavOpen(false)} aria-label="Close menu">
                  <X size={14} />
                </button>
              </div>
              <div className="min-h-0 flex-1">{sidebar}</div>
            </div>
          </div>
        )}
        <div className={`min-w-0 flex-1 px-3 pb-8 pt-3 sm:px-4 ${copilotOpen ? 'xl:pr-[432px]' : ''}`}>
          <main ref={mainRef} className="mx-auto min-w-0 max-w-[1360px]">
            <DatasetBanner key={s.datasetId} />
            {tab === 'home' && !isAssociate && <Today scope="team" />}
            {tab === 'todo' && <Today scope="me" />}
            {tab === 'overview' && <Overview />}
            {tab === 'cash' && <CashCurveView />}
            {tab === 'channels' && <Channels />}
            {tab === 'deals' && <Deals />}
            {tab === 'tasks' && <Tasks />}
            {tab === 'alerts' && <Alerts alerts={alerts} />}
          </main>
        </div>
      </div>
      {copilotOpen && (
        <aside
          className="copilot-dock fixed inset-0 z-40 flex flex-col xl:inset-auto xl:bottom-3 xl:right-3 xl:top-[64px] xl:w-[400px]"
          style={{ background: 'var(--bg)' }}
          aria-label="AI Cash Copilot"
        >
          <Copilot onClose={() => setCopilotOpen(false)} />
        </aside>
      )}
      <StallDrawer />
      <Welcome />
      <Tour />
      <HelpPanel />
      <Toasts />
      {uploadOpen && <UploadDialog onClose={() => setUploadOpen(false)} />}
    </div>
  );
}


function Toasts() {
  const { toasts, dismissToast } = useStore();
  return (
    <div className="pointer-events-none fixed bottom-3 left-3 right-3 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:w-[380px]" aria-live="polite" role="status">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] shadow-lg"
          style={{ background: 'var(--surface)', borderColor: t.tone === 'good' ? 'var(--good)' : t.tone === 'warn' ? 'var(--serious)' : 'var(--border)' }}
        >
          <span className="min-w-0 flex-1">{t.text}</span>
          {t.action && (
            <button
              className="btn !min-h-0 !py-1 text-xs font-semibold"
              onClick={() => { t.action!.run(); dismissToast(t.id); }}
            >
              {t.action.label}
            </button>
          )}
          <button className="faint" onClick={() => dismissToast(t.id)} aria-label="Dismiss notification">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

function DatasetBanner() {
  const s = useStore();
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const dups = totalDuplicatesDropped(s.base);
  const synthetic = s.datasetId === 'bengaluru2026' && !s.isUploaded;
  return (
    <>
      {!hidden && (
        <div
          className="mb-3 flex items-start gap-2.5 rounded-lg border px-3 py-2 text-[12.5px]"
          style={synthetic ? { borderColor: 'var(--serious)', background: 'color-mix(in srgb, var(--serious) 7%, var(--surface))' } : { borderColor: 'var(--border)', background: 'var(--surface)' }}
        >
          <Database size={14} className="mt-0.5 shrink-0" style={{ color: synthetic ? 'var(--serious)' : 'var(--text-2)' }} />
          <div className="min-w-0 flex-1">
          {synthetic ? (
            <span>
              <b style={{ color: 'var(--serious)' }}>Synthetic plan data</b>
              <span className="hidden sm:inline"> · an illustrative 2026 scenario, not real sponsor records · data through {fmtDay(s.raw.event.history_end)}</span>
              <button className="faint ml-1.5 inline-flex items-center text-[11.5px] underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {open ? 'less' : 'about the data'} <ChevronDown size={11} className={open ? 'rotate-180' : ''} />
              </button>
              {open && (
                <span className="muted mt-1 block text-[12px]">
                  Generated from the editable plan config (src/data/plan2026.config.json) to show a mid-campaign week. Every account, deal and payment is illustrative. Data runs to {fmtDay(s.raw.event.history_end)}; the fest
                  starts {fmtDay(s.raw.event.event_starts_at.slice(0, 10))}. T−N means N weeks before the fest. Banked counts only receipts with a bank reference (UTR).
                </span>
              )}
            </span>
          ) : (
            <span>
              <b>{s.raw.label}</b>
              {s.isUploaded ? ' (uploaded, replaces the original until Reset)' : ''} · fictional source records {s.raw.event.history_start} → {s.raw.event.history_end} · {dups} exact duplicate rows
              removed · {s.raw.payments_recorded ? 'payments recorded' : <b>payments, invoices and receipts are not recorded</b>}.
            </span>
          )}
          {s.edits.length > 0 && <span className="chip ml-2">{s.edits.length} local edit{s.edits.length > 1 ? 's' : ''}</span>}
          {s.storageWarning && <span className="ml-2" style={{ color: 'var(--serious)' }}>{s.storageWarning}</span>}
          </div>
          <button className="shrink-0 opacity-60 hover:opacity-100" onClick={() => setHidden(true)} aria-label="Hide banner">
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}

function fmtDay(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
