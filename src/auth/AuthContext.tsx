import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase, type Profile, type UserRole } from '../lib/supabase';

interface AuthState {
  user: User | null;
  profile: Profile | null;
  role: UserRole;
  ownerName: string | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

/** Local dev only: `?preview=head|core|associate` renders that role without signing in (for screenshots and QA).
 * Vite strips this branch from production builds because import.meta.env.DEV is false there. */
const PREVIEW: Record<string, Profile> = {
  head: { id: 'preview-head', email: 'preview@local', full_name: 'Aarav Mehta', owner_name: 'Sponsorship lead', role: 'head' } as Profile,
  core: { id: 'preview-core', email: 'preview@local', full_name: 'Kabir Shah', owner_name: 'Kabir Shah', role: 'core_member' } as Profile,
  associate: { id: 'preview-associate', email: 'preview@local', full_name: 'Meera Iyer', owner_name: 'Meera Iyer', role: 'associate' } as Profile,
};
function previewProfile(): Profile | null {
  if (!import.meta.env.DEV) return null;
  try {
    const q = new URLSearchParams(window.location.search).get('preview');
    if (q) sessionStorage.setItem('growth-center:preview', q);
    return PREVIEW[q ?? sessionStorage.getItem('growth-center:preview') ?? ''] ?? null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const preview = previewProfile();
  if (preview) return <PreviewAuth profile={preview}>{children}</PreviewAuth>;
  return <RealAuth>{children}</RealAuth>;
}

function PreviewAuth({ profile, children }: { profile: Profile; children: ReactNode }) {
  const value: AuthState = {
    user: { id: profile.id, email: profile.email } as User,
    profile,
    role: profile.role,
    ownerName: profile.owner_name ?? null,
    loading: false,
    signIn: async () => null,
    signOut: async () => {
      sessionStorage.removeItem('growth-center:preview');
      window.location.search = '';
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function RealAuth({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async (uid: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .single();
    setProfile(data as Profile | null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id).finally(() => setLoading(false));
      else setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) fetchProfile(session.user.id);
      else setProfile(null);
    });
    return () => subscription.unsubscribe();
  }, [fetchProfile]);

  const signIn = useCallback(async (email: string, password: string): Promise<string | null> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error?.message ?? null;
  }, []);

  const signOut = useCallback(async () => {
    // Global sign-out needs the network; if it fails, still end the session on this device.
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: 'local' });
  }, []);

  const role: UserRole = profile?.role ?? 'associate';
  const ownerName = profile?.owner_name ?? null;

  return (
    <Ctx.Provider value={{ user, profile, role, ownerName, loading, signIn, signOut }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const s = useContext(Ctx);
  if (!s) throw new Error('useAuth outside AuthProvider');
  return s;
}
