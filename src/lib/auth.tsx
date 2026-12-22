import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabase';
import type { Profile } from './types';

const NAME_SET_KEY = 'batch-drop:name-confirmed:v1';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  needsNamePrompt: boolean;
  nameModalOpen: boolean;
  openNameModal: () => void;
  closeNameModal: () => void;
  submitName: (rawName: string) => Promise<{ ok: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readNameConfirmed(userId: string): boolean {
  try {
    return localStorage.getItem(NAME_SET_KEY) === userId;
  } catch {
    return false;
  }
}

function saveNameConfirmed(userId: string): void {
  try {
    localStorage.setItem(NAME_SET_KEY, userId);
  } catch {
    // Ignore storage failures in private browsing.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
  );
  const [nameModalOpen, setNameModalOpen] = useState(false);

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return null;
    const { data, error: profErr } = await supabase
      .from('profiles')
      .select('id, name, role')
      .eq('id', userId)
      .maybeSingle();

    if (profErr) {
      setError(profErr.message);
      return null;
    }
    const row = data as Profile | null;
    setProfile(row);
    return row;
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    void supabase.auth.getSession().then(async ({ data, error: sessErr }) => {
      if (!active) return;
      if (sessErr) {
        setError(sessErr.message);
        setLoading(false);
        return;
      }
      setSession(data.session);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user) {
        void loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const needsNamePrompt = useMemo(() => {
    if (loading || !isSupabaseConfigured) return false;
    if (!session?.user) return true;
    if (!profile?.name?.trim()) return true;
    if (profile.name === 'Student' && !readNameConfirmed(session.user.id)) return true;
    return false;
  }, [loading, profile, session]);

  const submitName = useCallback(
    async (rawName: string): Promise<{ ok: boolean; error?: string }> => {
      const cleaned = rawName.trim();
      if (cleaned.length < 2) {
        return { ok: false, error: 'Please enter at least 2 characters for your name.' };
      }
      if (!supabase) {
        return { ok: false, error: 'Supabase is not configured.' };
      }

      setError(null);

      if (!session?.user) {
        const { data, error: authErr } = await supabase.auth.signInAnonymously({
          options: { data: { name: cleaned } },
        });
        if (authErr) {
          const msg = authErr.message.toLowerCase().includes('anonymous')
            ? 'Anonymous sign-ins are disabled in Supabase. Enable Authentication -> Providers -> Anonymous Sign-Ins.'
            : authErr.message;
          setError(msg);
          return { ok: false, error: msg };
        }
        const userId = data.session?.user?.id;
        if (userId) {
          saveNameConfirmed(userId);
          setSession(data.session);
          // Ensure profile name matches even if trigger ran with fallback.
          await supabase.from('profiles').update({ name: cleaned }).eq('id', userId);
          await loadProfile(userId);
        }
        setNameModalOpen(false);
        return { ok: true };
      }

      const { error: updateErr } = await supabase
        .from('profiles')
        .update({ name: cleaned })
        .eq('id', session.user.id);
      if (updateErr) {
        setError(updateErr.message);
        return { ok: false, error: updateErr.message };
      }
      saveNameConfirmed(session.user.id);
      await loadProfile(session.user.id);
      setNameModalOpen(false);
      return { ok: true };
    },
    [loadProfile, session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      loading,
      error,
      needsNamePrompt,
      nameModalOpen,
      openNameModal: () => setNameModalOpen(true),
      closeNameModal: () => setNameModalOpen(false),
      submitName,
    }),
    [error, loading, nameModalOpen, needsNamePrompt, profile, session, submitName],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
