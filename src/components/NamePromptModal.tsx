import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../lib/auth';
import { BrutalButton, BrutalInput, BrutalModal } from './ui';

export interface NamePromptModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  allowDismiss?: boolean;
}

export function NamePromptModal({
  open,
  onClose,
  title = 'What should we call you?',
  allowDismiss = true,
}: NamePromptModalProps) {
  const { profile, submitName } = useAuth();
  const [name, setName] = useState(profile?.name && profile.name !== 'Student' ? profile.name : '');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open && profile?.name && profile.name !== 'Student') {
      setName(profile.name);
    }
  }, [open, profile?.name]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setSubmitting(true);
    const result = await submitName(name);
    setSubmitting(false);
    if (!result.ok) {
      setLocalError(result.error ?? 'Could not save your name.');
      return;
    }
    onClose();
  }

  return (
    <BrutalModal
      open={open}
      onClose={allowDismiss ? onClose : () => undefined}
      badge="Anonymous Sign-In"
      title={title}
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <p className="nb-muted" style={{ margin: '0 0 8px' }}>
          No password needed for this concept prototype. Your name helps the rider confirm your
          hostel-gate order.
        </p>
        <BrutalInput
          label="Your name"
          placeholder="e.g. Aarav Kumar"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={localError ?? undefined}
          autoComplete="name"
          maxLength={60}
          required
        />
        <div className="bd-stack" style={{ marginTop: 12 }}>
          <BrutalButton type="submit" variant="primary" fullWidth disabled={submitting}>
            {submitting ? 'Signing in...' : 'Continue'}
          </BrutalButton>
        </div>
      </form>
    </BrutalModal>
  );
}
