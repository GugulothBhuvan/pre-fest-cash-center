import { useState } from 'react';
import { useAuth } from './AuthContext';

const DEMO = [
  { label: 'Head (Full access)', email: 'head@demo.test', password: 'demo1234', badge: 'head' },
  { label: 'Core Team', email: 'core@demo.test', password: 'demo1234', badge: 'core_member' },
  { label: 'Associate', email: 'associate@demo.test', password: 'demo1234', badge: 'associate' },
] as const;

const BADGE_COLOR: Record<string, string> = {
  head: '#7c3aed',
  core_member: '#0284c7',
  associate: '#059669',
};

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const doSignIn = async (e?: string, p?: string) => {
    setBusy(true);
    setErr(null);
    const error = await signIn(e ?? email, p ?? password);
    setBusy(false);
    if (error) setErr(error);
  };

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-6 px-4"
      style={{ background: 'var(--bg)' }}
    >
      <div className="flex flex-col items-center gap-1">
        <img src="/favicon.svg" alt="" className="h-12 w-12" />
        <h1 className="text-[22px] font-bold tracking-tight">Pre-Fest Cash Center</h1>
        <p className="faint text-sm">RISA Labs · Sponsorship Dashboard</p>
      </div>

      <div className="card w-full max-w-sm p-6">
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            doSignIn();
          }}
        >
          <label className="grid gap-1 text-[13px]">
            <span className="muted">Email</span>
            <input
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="muted">Password</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {err && (
            <p className="rounded border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--critical)', color: 'var(--critical)' }}>
              {err}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          <p className="faint mb-2.5 text-center text-[11.5px] font-semibold uppercase tracking-wider">
            Demo Accounts
          </p>
          <div className="grid gap-2">
            {DEMO.map((d) => (
              <button
                key={d.badge}
                className="btn flex items-center justify-between gap-2 text-[12.5px]"
                disabled={busy}
                onClick={() => doSignIn(d.email, d.password)}
              >
                <span>{d.label}</span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-white"
                  style={{ background: BADGE_COLOR[d.badge] }}
                >
                  {d.badge.replace('_', ' ')}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
