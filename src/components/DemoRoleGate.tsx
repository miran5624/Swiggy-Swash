import { useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../lib/auth';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { NamePromptModal } from './NamePromptModal';
import { BrutalButton, BrutalCard, BrutalInput, BrutalSkeleton } from './ui';

export interface DemoRoleGateProps {
  requiredRole: 'rider' | 'admin';
  title: string;
  children: ReactNode;
}

export function DemoRoleGate({ requiredRole, title, children }: DemoRoleGateProps) {
  const { session, profile, loading, nameModalOpen, openNameModal, closeNameModal } = useAuth();
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unlockedRole, setUnlockedRole] = useState<'rider' | 'admin' | null>(null);

  if (!isSupabaseConfigured) {
    return (
      <BrutalCard className="bd-stack">
        <p className="nb-eyebrow">{title}</p>
        <p style={{ margin: 0, fontWeight: 700 }}>
          Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to
          .env.local.
        </p>
      </BrutalCard>
    );
  }

  if (loading) {
    return (
      <div className="bd-stack">
        <BrutalSkeleton height={120} />
        <BrutalSkeleton height={100} />
      </div>
    );
  }

  const hasAccess = profile?.role === requiredRole || unlockedRole === requiredRole;
  if (hasAccess) {
    return <>{children}</>;
  }

  async function handleClaim(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setSubmitting(true);

    const { error: rpcErr } = await supabase.rpc('claim_demo_role', {
      p_passcode: passcode,
      p_role: requiredRole,
    });

    setSubmitting(false);

    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }

    setPasscode('');
    setUnlockedRole(requiredRole);
    // Refresh session profile via full auth sync so subsequent RLS checks reflect new role cleanly
    window.location.reload();
  }

  return (
    <>
      <BrutalCard className="bd-stack">
        <p className="nb-eyebrow">Protected demo view · {requiredRole.toUpperCase()} role</p>
        <h2 style={{ margin: 0 }}>{title}</h2>

        {!session?.user ? (
          <>
            <p className="nb-muted" style={{ margin: 0 }}>
              Sign in anonymously first, then enter the demo {requiredRole} passcode set in your
              Supabase database.
            </p>
            <BrutalButton variant="primary" fullWidth onClick={openNameModal}>
              Sign in with your name
            </BrutalButton>
          </>
        ) : (
          <form onSubmit={(e) => void handleClaim(e)} className="bd-stack">
            <p className="nb-muted" style={{ margin: 0 }}>
              Signed in as <strong>{profile?.name ?? 'Student'}</strong> (current role:{' '}
              <code>{profile?.role ?? 'student'}</code>). Enter the demo {requiredRole} passcode
              configured in Supabase SQL.
            </p>
            <BrutalInput
              label={`Demo ${requiredRole} passcode`}
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              error={error ?? undefined}
              placeholder="Enter passcode"
              autoComplete="off"
              required
            />
            <BrutalButton type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? 'Verifying...' : `Unlock ${requiredRole} view`}
            </BrutalButton>
          </form>
        )}
      </BrutalCard>

      <NamePromptModal
        open={nameModalOpen}
        onClose={closeNameModal}
        title={`Sign in for ${title}`}
      />
    </>
  );
}
