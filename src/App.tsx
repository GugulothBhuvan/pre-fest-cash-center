import { useEffect, useMemo, useState } from 'react';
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
  Sparkles,
  Sun,
  Upload,
  Users,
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
import Team from './views/Team';
import StallDrawer from './components/StallDrawer';
import Copilot from './components/Copilot';
import UploadDialog from './components/UploadDialog';
import { ActivityDialog } from './components/ActivityDialog';
import { ROLE_LABEL, initials, personColor } from './lib/people';

type Icon = LucideIcon;
interface NavItem {
  id: string;
  label: string;
  short?: string;
  icon: Icon;
  hint: string;
}

const MAIN_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: House, hint: 'Where the team stands today' },
  { id: 'todo', label: 'My to-dos', short: 'My day', icon: ListTodo, hint: 'Your to-dos for today, most urgent first' },
  { id: 'deals', label: 'Pipeline', short: 'Deals', icon: Handshake, hint: 'Every sponsor deal, as a board or a list' },
  { id: 'tasks', label: 'Tasks', icon: ClipboardList, hint: 'Follow-ups with an owner and a due date' },
  { id: 'alerts', label: 'Alerts', icon: Bell, hint: "What needs action, and the lead's signals" },
  { id: 'team', label: 'Team', icon: Users, hint: 'Who holds what, and who is overloaded' },
];
const ANALYST_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, hint: 'Funnel, cash and projections' },
  { id: 'cash', label: 'Cash curve', icon: LineChart, hint: 'Money in the bank against the plan, week by week' },
  { id: 'channels', label: 'What works', icon: BarChart3, hint: 'Which channels and campaigns convert' },
];

const DATASETS: Array<{ id: DatasetId; short: string; long: string }> = [
  { id: 'bengaluru2026', short: '2026 plan (synthetic)', long: 'Bengaluru Fest 2026: plan scenario (synthetic data)' },
  { id: 'campusfest2025', short: 'CampusFest 2025', long: 'CampusFest 2025 source data' },
];

export default function App() {
  const s = useStore();
  const { profile, role, signOut } = useAuth();
  const { copilotOpen, setCopilotOpen } = s;
  const [uploadOpen, setUploadOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const alerts = useMemo(() => computeAlerts(s.live, s.asOf), [s.live, s.asOf]);
  const urgent = alerts.filter((a) => (a.level === 'Stop' || a.level === 'Change') && (a.area === 'Cash' || a.area === 'Pipeline' || a.area === 'Target')).length;
  const analyst = s.mode === 'analyst';
  const isAssociate = role === 'associate';
  const isHead = role === 'head';

  // Coordinators work from their own day: no team Home or Team page.
  const visibleMain = isAssociate ? MAIN_NAV.filter((n) => n.id !== 'home' && n.id !== 'team') : MAIN_NAV;
  const visible = [...visibleMain, ...(analyst ? ANALYST_NAV : [])];
  const tab = visible.some((t) => t.id === s.tab) ? s.tab : isAssociate ? 'todo' : 'home';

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
  const name = profile?.full_name || profile?.owner_name || profile?.email || 'You';
  const festName = s.datasetId === 'bengaluru2026' ? 'Bengaluru Fest 2026' : 'CampusFest 2025';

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
          className="nav-item"
        >
          <I size={18} className="shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{t.label}</span>
          {t.id === 'alerts' && urgent > 0 && (
            <span className="num rounded-full px-1.5 text-[11px] font-bold text-white" style={{ background: 'var(--critical)' }} aria-label={`${urgent} need action`}>
              {urgent}
            </span>
          )}
        </button>
      </li>
    );
  };

  const copilotNav = (
    <li>
      <button
        onClick={() => {
          setCopilotOpen((o) => !o);
          setNavOpen(false);
        }}
        aria-pressed={copilotOpen}
        data-tour="copilot"
        title="Ask in plain English; it answers from our data"
        className="nav-item"
        style={copilotOpen ? { background: 'var(--grad)', color: '#fff', boxShadow: 'var(--shadow-btn)' } : undefined}
      >
        <Sparkles size={18} className="shrink-0" aria-hidden style={copilotOpen ? undefined : { color: 'var(--accent)' }} />
        <span className="flex-1">AI Copilot</span>
        <span className="text-[11px] font-semibold opacity-80">{copilotOpen ? 'open' : 'ask'}</span>
      </button>
    </li>
  );

  const accountCard = (
    <div className="flex items-center gap-2.5 rounded-xl border p-2.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
      <span className="avatar !h-9 !w-9" style={{ background: personColor(name) }}>
        {initials(name)}
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-[13.5px] font-semibold">{name}</div>
        <div className="faint truncate text-[12px]">{ROLE_LABEL[role] ?? 'Coordinator'}</div>
      </div>
      <button className="btn !min-h-0 !px-2 !py-1.5" onClick={() => signOut()} title="Sign out" aria-label="Sign out">
        <LogOut size={14} />
      </button>
    </div>
  );

  const sidebar = (inDrawer: boolean) => (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 p-3">
      {inDrawer && <div className="pr-12">{accountCard}</div>}
      <div className="flex items-center gap-2.5 px-1.5 pt-1">
        <span className="grad-bg display flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[14px] font-bold">{festName.slice(0, 1)}F</span>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[14px] font-bold">{festName}</div>
          <div className="faint truncate text-[12px]">Spons desk · {daysToFest > 0 ? `${daysToFest} days to go` : 'fest week'}</div>
        </div>
      </div>
      <ul className="grid gap-0.5">
        {visibleMain.map(navButton)}
        {copilotNav}
      </ul>
      {analyst && (
        <div>
          <div className="lbl px-3 pb-1.5 !text-[10.5px]">Analyst</div>
          <ul className="grid gap-0.5">{ANALYST_NAV.map(navButton)}</ul>
        </div>
      )}
      <div className="mt-auto grid gap-2">
        {s.datasetId === 'bengaluru2026' && !s.isUploaded && (
          <span className="pill self-start" style={{ background: 'var(--serious-soft)', color: 'var(--serious-ink)' }}>
            Synthetic 2026 data
          </span>
        )}
        <button
          onClick={() => {
            s.setHelpOpen(true);
            setNavOpen(false);
          }}
          data-tour="help"
          className="nav-item"
        >
          <HelpCircle size={18} aria-hidden /> Help and tour
        </button>
        {!inDrawer && accountCard}
      </div>
    </nav>
  );

  const tabbar: NavItem[] = isAssociate
    ? [visibleMain.find((n) => n.id === 'todo')!, visibleMain.find((n) => n.id === 'deals')!, visibleMain.find((n) => n.id === 'tasks')!]
    : [visibleMain.find((n) => n.id === 'home')!, visibleMain.find((n) => n.id === 'deals')!, visibleMain.find((n) => n.id === 'tasks')!];

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[256px] shrink-0 border-r lg:block" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }} aria-label="Sidebar">
        {sidebar(false)}
      </aside>

      {navOpen && (
        <div className="fixed inset-0 z-[65] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setNavOpen(false)} />
          <div className="relative flex h-full w-[290px] max-w-[86vw] flex-col shadow-2xl" style={{ background: 'var(--surface)' }}>
            <button className="btn absolute right-3 top-3 !px-2" onClick={() => setNavOpen(false)} aria-label="Close menu">
              <X size={16} />
            </button>
            <div className="min-h-0 flex-1 overflow-y-auto">{sidebar(true)}</div>
          </div>
        </div>
      )}

      <div className={`flex min-w-0 flex-1 flex-col ${copilotOpen ? 'xl:pr-[440px]' : ''}`}>
        <header className="sticky top-0 z-30 border-b backdrop-blur" style={{ background: 'color-mix(in srgb, var(--surface) 88%, transparent)', borderColor: 'var(--border)' }}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
            <button className="btn !px-2 lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open menu" aria-expanded={navOpen}>
              <Menu size={18} />
            </button>
            <div className="mr-auto min-w-0 leading-tight">
              <div className="faint truncate text-[12px]">
                {festName} · {daysToFest > 0 ? `${daysToFest} days to the fest` : 'fest has started'}
              </div>
              <h1 className="display truncate text-[20px] font-semibold sm:text-[22px]">{current?.label ?? 'Home'}</h1>
            </div>
            {isHead && analyst && (
              <div className={`order-3 flex w-full flex-wrap items-center gap-2 ${copilotOpen ? '2xl:order-2 2xl:w-auto' : 'md:order-2 md:w-auto'}`}>
                <div role="group" aria-label="Dataset" className="flex shrink-0 overflow-hidden rounded-[10px] border text-[12.5px]" style={{ borderColor: 'var(--border-strong)' }}>
                  {DATASETS.map((d) => (
                    <button
                      key={d.id}
                      aria-pressed={s.datasetId === d.id}
                      title={d.long}
                      onClick={() => s.setDatasetId(d.id)}
                      className="min-h-[38px] px-3 font-semibold"
                      style={s.datasetId === d.id ? { background: 'var(--accent-soft)', color: 'var(--accent-ink)' } : { color: 'var(--text-2)' }}
                    >
                      {d.short}
                    </button>
                  ))}
                </div>
                <label className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
                  <span className="muted">As of</span>
                  <input
                    type="date"
                    className="input num w-[150px]"
                    value={s.asOf}
                    min={s.raw.event.history_start}
                    max={s.raw.event.history_end > fest ? s.raw.event.history_end : fest}
                    onChange={(e) => s.setAsOf(e.target.value)}
                    aria-label="As-of date (end of day IST)"
                  />
                </label>
                <button className="btn !px-2.5" onClick={() => setUploadOpen(true)} title="Upload CSV / XLSX of the same schema" aria-label="Upload data">
                  <Upload size={15} />
                  <span className="hidden xl:inline">Upload</span>
                </button>
                <button
                  className="btn !px-2.5"
                  title="Discard edits, tasks and uploads for this dataset"
                  aria-label="Reset to original data"
                  onClick={() => {
                    if (window.confirm(`Reset "${s.raw.label}" to the original data? Edits (${s.edits.length}), tasks (${s.tasks.length}) and any upload for this dataset are discarded.`)) s.resetDataset();
                  }}
                >
                  <RotateCcw size={15} />
                  <span className="hidden xl:inline">Reset</span>
                </button>
              </div>
            )}
            <div className={`order-2 flex items-center gap-2 ${copilotOpen ? '2xl:order-3' : 'md:order-3'}`}>
              <button className="btn !px-2.5" onClick={s.toggleTheme} aria-label="Toggle light or dark">
                {s.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              {!copilotOpen && (
                <button className="btn btn-primary hidden lg:inline-flex" onClick={() => setCopilotOpen(true)} aria-pressed={false}>
                  <Bot size={16} /> Ask Copilot
                </button>
              )}
            </div>
          </div>
        </header>

        <div className="has-tabbar min-w-0 flex-1 px-4 pb-10 pt-5 sm:px-6">
          <main className="mx-auto min-w-0 max-w-[1320px]">
            <DatasetBanner key={s.datasetId} />
            {tab === 'home' && !isAssociate && <Today scope="team" />}
            {tab === 'todo' && <Today scope="me" />}
            {tab === 'overview' && <Overview />}
            {tab === 'cash' && <CashCurveView />}
            {tab === 'channels' && <Channels />}
            {tab === 'deals' && <Deals />}
            {tab === 'tasks' && <Tasks />}
            {tab === 'alerts' && <Alerts alerts={alerts} />}
            {tab === 'team' && !isAssociate && <Team />}
          </main>
        </div>
      </div>

      {/* Phone and tablet tab bar: the copilot sits in the middle. */}
      <nav
        aria-label="Quick"
        className="fixed inset-x-0 bottom-0 z-40 flex items-end justify-around border-t px-2 pt-1.5 lg:hidden"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)', paddingBottom: 'calc(8px + env(safe-area-inset-bottom))' }}
      >
        {tabbar.slice(0, 2).map((t) => (
          <TabButton key={t.id} item={t} active={tab === t.id} onClick={() => s.setTab(t.id)} />
        ))}
        <button
          onClick={() => setCopilotOpen((o) => !o)}
          aria-pressed={copilotOpen}
          aria-label="AI Copilot"
          className="grad-bg -mt-5 flex h-14 w-14 flex-col items-center justify-center rounded-2xl"
          style={{ boxShadow: 'var(--shadow-btn)' }}
        >
          <Sparkles size={22} aria-hidden />
        </button>
        {tabbar.slice(2).map((t) => (
          <TabButton key={t.id} item={t} active={tab === t.id} onClick={() => s.setTab(t.id)} />
        ))}
        <TabButton item={{ id: 'more', label: 'More', icon: Menu, hint: 'All pages' }} active={false} onClick={() => setNavOpen(true)} />
      </nav>

      {copilotOpen && (
        <aside
          className="copilot-dock fixed inset-0 z-50 flex flex-col xl:inset-auto xl:bottom-0 xl:right-0 xl:top-0 xl:w-[440px] xl:border-l"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)', boxShadow: '-12px 0 32px rgba(11,18,32,.08)' }}
          aria-label="AI Cash Copilot"
        >
          <Copilot onClose={() => setCopilotOpen(false)} />
        </aside>
      )}
      <StallDrawer />
      <ActivityDialog />
      <Welcome />
      <Tour />
      <HelpPanel />
      <Toasts />
      {uploadOpen && <UploadDialog onClose={() => setUploadOpen(false)} />}
    </div>
  );
}

function TabButton({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) {
  const I = item.icon;
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="flex min-h-[52px] min-w-[60px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold"
      style={{ color: active ? 'var(--accent)' : 'var(--text-2)' }}
    >
      <I size={21} aria-hidden />
      {item.short ?? item.label}
    </button>
  );
}

function Toasts() {
  const { toasts, dismissToast, copilotOpen } = useStore();
  return (
    <div
      className={`pointer-events-none fixed bottom-24 left-3 right-3 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:w-[380px] lg:bottom-4 ${copilotOpen ? 'xl:right-[456px]' : ''}`}
      aria-live="polite"
      role="status"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-[13px] shadow-lg"
          style={{ background: 'var(--surface)', borderColor: t.tone === 'good' ? 'var(--accent-line)' : t.tone === 'warn' ? 'var(--serious)' : 'var(--border)' }}
        >
          <span className="min-w-0 flex-1">{t.text}</span>
          {t.action && (
            <button
              className="btn !min-h-0 !py-1 text-xs"
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="faint" onClick={() => dismissToast(t.id)} aria-label="Dismiss notification">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

function DatasetBanner() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const dups = totalDuplicatesDropped(s.base);
  const synthetic = s.datasetId === 'bengaluru2026' && !s.isUploaded;
  if (synthetic && s.edits.length === 0 && !s.storageWarning && !open) {
    return (
      <div className="mb-4 flex justify-end">
        <button className="faint inline-flex items-center gap-1 text-[12px] font-medium" onClick={() => setOpen(true)} aria-expanded={false}>
          <Database size={13} /> About this data <ChevronDown size={12} />
        </button>
      </div>
    );
  }
  return (
    <div className="mb-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px]" style={{ borderColor: 'var(--border)', background: 'var(--surface-3)' }}>
      <Database size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--text-2)' }} />
      <div className="muted min-w-0 flex-1">
        {synthetic ? (
          <span>
            <b style={{ color: 'var(--text)' }}>Synthetic plan data.</b> An illustrative 2026 mid-campaign week generated from the editable plan config. Data runs to {fmtDay(s.raw.event.history_end)}; the fest starts{' '}
            {fmtDay(s.raw.event.event_starts_at.slice(0, 10))}. T−N means N weeks before the fest. Banked counts only receipts with a bank reference (UTR).
          </span>
        ) : (
          <span>
            <b style={{ color: 'var(--text)' }}>{s.raw.label}</b>
            {s.isUploaded ? ' (uploaded, replaces the original until Reset)' : ''} · fictional source records {s.raw.event.history_start} → {s.raw.event.history_end} · {dups} exact duplicate rows removed ·{' '}
            {s.raw.payments_recorded ? 'payments recorded' : <b>payments, invoices and receipts are not recorded</b>}.
          </span>
        )}
        {s.edits.length > 0 && <span className="chip ml-2">{s.edits.length} saved edit{s.edits.length > 1 ? 's' : ''}</span>}
        {s.storageWarning && <span className="ml-2" style={{ color: 'var(--serious)' }}>{s.storageWarning}</span>}
      </div>
      {synthetic && (
        <button className="shrink-0 opacity-60 hover:opacity-100" onClick={() => setOpen(false)} aria-label="Hide">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function fmtDay(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
