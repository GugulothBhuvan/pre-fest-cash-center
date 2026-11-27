// Onboarding and help for the sponsorship team: glossary terms, the Help panel,
// the first-run "who are you?" welcome, and the spotlight tour.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, HelpCircle, PlayCircle, X } from 'lucide-react';
import { LEAD, useStore } from '../state/store';
import { GLOSSARY } from '../lib/terms';

/** A word with a plain-language explanation on hover, focus or tap. */
export function Term({ k, children }: { k: keyof typeof GLOSSARY | string; children?: ReactNode }) {
  const g = GLOSSARY[k];
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!g) return <>{children}</>;
  return (
    <span className="relative inline-flex items-baseline">
      <button
        type="button"
        className="term"
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {children ?? g.term}
      </button>
      {open && (
        <span id={id} role="tooltip" className="term-tip">
          <b>{g.term}.</b> {g.plain}
        </span>
      )}
    </span>
  );
}

/** Help panel: what the app is for, a glossary, and the tour. */
export function HelpPanel() {
  const { helpOpen, setHelpOpen, startTour } = useStore();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!helpOpen) return;
    closeRef.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setHelpOpen(false);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [helpOpen, setHelpOpen]);
  if (!helpOpen) return null;
  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true" aria-labelledby="help-title">
      <div className="absolute inset-0 bg-black/30" onClick={() => setHelpOpen(false)} />
      <div className="relative flex h-full w-full max-w-[440px] flex-col overflow-y-auto border-l shadow-2xl" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
        <div className="sticky top-0 flex items-center justify-between border-b px-4 py-3" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
          <h2 id="help-title" className="text-[15px] font-semibold">
            Help
          </h2>
          <button ref={closeRef} className="btn" onClick={() => setHelpOpen(false)} aria-label="Close help">
            <X size={14} />
          </button>
        </div>
        <div className="grid gap-4 p-4 text-[13px]">
          <div>
            <p>
              <b>What this is for:</b> getting sponsor money into the fest's bank account <i>before</i> the fest. A "yes" from a sponsor is not enough; the money has to arrive.
            </p>
            <p className="muted mt-2">Each morning: open My to-dos, work from the top, fix one stuck deal, and chase the payments listed. Ask the copilot if you are unsure.</p>
            <button className="btn btn-primary mt-3" onClick={startTour}>
              <PlayCircle size={14} /> Replay the tour
            </button>
          </div>
          <div>
            <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-2)' }}>
              Words you will see
            </h3>
            <dl className="grid gap-2.5">
              {Object.values(GLOSSARY).map((g) => (
                <div key={g.term}>
                  <dt className="font-semibold">{g.term}</dt>
                  <dd className="muted">{g.plain}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HelpButton() {
  const { setHelpOpen } = useStore();
  return (
    <button className="btn !px-2 md:!px-2.5" onClick={() => setHelpOpen(true)} aria-label="Help and glossary" data-tour="help">
      <HelpCircle size={14} />
      <span className="hidden md:inline">Help</span>
    </button>
  );
}

/** First run: ask who is using the app, then offer the tour. */
export function Welcome() {
  const { me, setMe, live, startTour, tourStep } = useStore();
  const owners = useMemo(() => [...new Set(live.tables.opp_history.map((h) => h.owner_name))].filter(Boolean).sort(), [live]);
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => firstRef.current?.focus(), []);
  if (me || tourStep !== null) return null;
  const pick = (name: string) => {
    setMe(name);
    let toured = false;
    try {
      toured = localStorage.getItem('growth-center:toured') === '1';
    } catch {
      /* ignore */
    }
    if (!toured) startTour();
  };
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="card w-full max-w-[460px] p-5 shadow-2xl">
        <h2 id="welcome-title" className="text-[17px] font-semibold tracking-tight">
          Welcome to the Pre-Fest Cash Center
        </h2>
        <p className="muted mt-1.5 text-[13px]">Our job this season: get sponsor money into the bank before the fest. This app tells you what to do today to make that happen.</p>
        <p className="mt-4 text-[13px] font-medium">Who are you?</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {owners.map((o, i) => (
            <button key={o} ref={i === 0 ? firstRef : undefined} className="btn justify-center !py-2" onClick={() => pick(o)}>
              {o}
            </button>
          ))}
          <button className="btn btn-primary col-span-2 justify-center !py-2" onClick={() => pick(LEAD)}>
            {LEAD} (whole team)
          </button>
        </div>
        <p className="faint mt-3 text-[11.5px]">You can switch person any time from the top bar.</p>
      </div>
    </div>
  );
}

const STEPS: Array<{ target: string; title: string; body: string }> = [
  { target: 'status', title: 'Where the team stands', body: 'One line: is the money in the bank ahead of or behind what we expect by today, and what the team should do about it.' },
  { target: 'todo', title: 'My to-dos: most urgent first', body: 'Your page for each morning ("My to-dos" in the menu). Start at the top: money already paid, then money owed, then deals. Tap a brand to open the deal.' },
  { target: 'money', title: 'Money to chase', body: 'Invoices due before the fest, and payments that arrived without a bank reference. "Draft" writes the reminder for you.' },
  { target: 'copilot', title: 'Ask the copilot', body: 'Ask in plain English: "Who owes us money?", "Draft a reminder", "A sponsor says no budget". It answers from our data and never makes up numbers.' },
  { target: 'help', title: 'Help is always here', body: 'The menu on the left has Home (the team), My to-dos, Deals, Tasks and Alerts. Dotted words explain themselves on hover or tap; Help has every term and replays this tour.' },
];

/** Spotlight tour over elements marked with data-tour="…". Missing targets are skipped. */
export function Tour() {
  const { tourStep, setTourStep } = useStore();
  const [rect, setRect] = useState<DOMRect | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = tourStep !== null ? STEPS[tourStep] : null;

  useLayoutEffect(() => {
    if (!step) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) {
      // Skip steps whose target is not on screen (e.g. no payments in 2025).
      const n = tourStep! + 1;
      setTourStep(n < STEPS.length ? n : null);
      return;
    }
    el.scrollIntoView({ block: 'center', behavior: 'auto' });
    const measure = () => setRect(el.getBoundingClientRect());
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, tourStep, setTourStep]);

  useEffect(() => {
    if (tourStep === null) return;
    nextRef.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTourStep(null);
      if (e.key === 'ArrowRight') setTourStep(tourStep + 1 < STEPS.length ? tourStep + 1 : null);
      if (e.key === 'ArrowLeft' && tourStep > 0) setTourStep(tourStep - 1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [tourStep, setTourStep]);

  if (!step || !rect) return null;
  const pad = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cardW = Math.min(340, vw - 24);
  const below = rect.bottom + 180 < vh || rect.top < 200;
  const top = below ? Math.min(rect.bottom + pad + 10, vh - 190) : Math.max(12, rect.top - pad - 10 - 170);
  const left = Math.min(Math.max(12, rect.left), vw - cardW - 12);
  const last = tourStep === STEPS.length - 1;
  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div
        className="pointer-events-none fixed rounded-lg"
        style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: '0 0 0 9999px rgba(10,12,16,.55)', outline: '2px solid var(--accent)' }}
      />
      <div className="card fixed p-4 shadow-2xl" style={{ top, left, width: cardW }}>
        <div className="faint text-[11px] font-semibold uppercase tracking-wide">
          Step {tourStep! + 1} of {STEPS.length}
        </div>
        <h2 id="tour-title" className="mt-1 text-[15px] font-semibold">
          {step.title}
        </h2>
        <p className="muted mt-1 text-[13px]">{step.body}</p>
        <div className="mt-3 flex items-center gap-2">
          <button className="faint text-[12px] underline" onClick={() => setTourStep(null)}>
            Skip tour
          </button>
          <span className="flex-1" />
          {tourStep! > 0 && (
            <button className="btn" onClick={() => setTourStep(tourStep! - 1)}>
              <ArrowLeft size={14} /> Back
            </button>
          )}
          <button ref={nextRef} className="btn btn-primary" onClick={() => setTourStep(last ? null : tourStep! + 1)}>
            {last ? 'Done' : 'Next'} {!last && <ArrowRight size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Person switcher shown in the header. */
export function MeSwitcher() {
  const { me, setMe, live } = useStore();
  const owners = useMemo(() => [...new Set(live.tables.opp_history.map((h) => h.owner_name))].filter(Boolean).sort(), [live]);
  return (
    <label className="flex items-center gap-1.5 text-[12px]">
      <span className="muted hidden lg:inline">I am</span>
      <select className="input !py-1" value={me} onChange={(e) => setMe(e.target.value)} aria-label="I am">
        {!me && <option value="">Choose…</option>}
        {owners.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value={LEAD}>{LEAD}</option>
      </select>
    </label>
  );
}

export function ModeToggle() {
  const { mode, setMode } = useStore();
  return (
    <div role="group" aria-label="View mode" className="flex overflow-hidden rounded-md border text-[12px]" style={{ borderColor: 'var(--border)' }} data-tour="mode">
      {(['simple', 'analyst'] as const).map((m) => (
        <button
          key={m}
          aria-pressed={mode === m}
          onClick={() => setMode(m)}
          className="px-2.5 py-1.5 font-medium capitalize"
          style={mode === m ? { background: 'var(--surface-2)', color: 'var(--text)' } : { color: 'var(--text-2)' }}
          title={m === 'simple' ? 'Daily work: plain words, only what you need' : 'Everything: cash curve, channels, projections and strategy signals'}
        >
          {m}
        </button>
      ))}
    </div>
  );
}
