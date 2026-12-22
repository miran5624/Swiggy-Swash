// Adapted from Aashray (RaahatSetu) — MIT License. See THIRD_PARTY_NOTICES.md.
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { CloseIcon, MinusIcon, PlusIcon } from './Icons';

export function BrutalCard({
  children,
  variant = 'cream',
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & { variant?: 'cream' | 'parchment' | 'dashed' }) {
  const v =
    variant === 'parchment'
      ? 'nb-card--parchment'
      : variant === 'dashed'
        ? 'nb-card--dashed'
        : '';
  return (
    <div className={`nb-card ${v} ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

export type BrutalButtonVariant = 'primary' | 'success' | 'pine' | 'secondary' | 'danger';

export function BrutalButton({
  children,
  variant = 'primary',
  fullWidth = false,
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BrutalButtonVariant;
  fullWidth?: boolean;
}) {
  const cls = ['nb-btn', `nb-btn--${variant}`, fullWidth ? 'nb-btn--full' : '', className]
    .filter(Boolean)
    .join(' ');
  return (
    <button type={type} className={cls} {...props}>
      {children}
    </button>
  );
}

export function BrutalInput({
  label,
  error,
  className = '',
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }) {
  return (
    <label className="nb-field">
      {label && <span>{label}</span>}
      <input id={id} className={className} {...props} />
      {error && <span className="nb-field-error">{error}</span>}
    </label>
  );
}

export function BrutalTextarea({
  label,
  error,
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; error?: string }) {
  return (
    <label className="nb-field">
      {label && <span>{label}</span>}
      <textarea className={className} {...props} />
      {error && <span className="nb-field-error">{error}</span>}
    </label>
  );
}

export function BrutalSelect({
  label,
  children,
  className = '',
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="nb-field">
      {label && <span>{label}</span>}
      <select className={className} {...props}>
        {children}
      </select>
    </label>
  );
}

export interface BrutalStepperProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
  decrementLabel?: string;
  incrementLabel?: string;
}

export function BrutalStepper({
  label,
  value,
  min = 1,
  max = 20,
  onChange,
  decrementLabel = 'Decrease',
  incrementLabel = 'Increase',
}: BrutalStepperProps) {
  return (
    <div className="nb-stepper" role="group" aria-label={label}>
      <span className="nb-stepper-label">{label}</span>
      <div className="nb-stepper-controls">
        <button
          type="button"
          className="nb-stepper-btn"
          aria-label={decrementLabel}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <MinusIcon />
        </button>
        <output className="nb-stepper-val" aria-live="polite">
          {value}
        </output>
        <button
          type="button"
          className="nb-stepper-btn"
          aria-label={incrementLabel}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}

export function SectionHeaderBox({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="nb-section-header-wrap">
      <h1 className={`nb-section-header ${className}`.trim()}>{children}</h1>
    </div>
  );
}

export interface BrutalModalProps {
  open: boolean;
  onClose: () => void;
  badge?: string;
  title?: string;
  children: ReactNode;
}

export function BrutalModal({ open, onClose, badge, title, children }: BrutalModalProps) {
  if (!open) return null;
  return (
    <div className="nb-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="nb-modal" onClick={(e) => e.stopPropagation()}>
        {badge && <span className="nb-modal-badge">{badge}</span>}
        <div className="nb-overlay-head">
          {title ? <h2 className="nb-overlay-title">{title}</h2> : <span />}
          <button
            type="button"
            className="nb-pill nb-close-pill"
            aria-label="Close modal"
            onClick={onClose}
          >
            <CloseIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

export function BottomSheet({ open, onClose, title, children }: BottomSheetProps) {
  if (!open) return null;
  return (
    <div
      className="nb-backdrop nb-backdrop--sheet"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div className="nb-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="nb-overlay-head">
          {title ? <h2 className="nb-overlay-title">{title}</h2> : <span />}
          <button
            type="button"
            className="nb-pill nb-close-pill"
            aria-label="Close sheet"
            onClick={onClose}
          >
            <CloseIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function BrutalSkeleton({
  height = 80,
  className = '',
}: {
  height?: number | string;
  className?: string;
}) {
  return (
    <div className={`nb-skeleton ${className}`.trim()} style={{ height }} aria-hidden="true" />
  );
}

export interface BrutalToastProps {
  message: string | null;
  tone?: 'error' | 'success' | 'neutral';
  onDismiss?: () => void;
}

export function BrutalToast({ message, tone = 'neutral', onDismiss }: BrutalToastProps) {
  if (!message) return null;
  const toneClass =
    tone === 'error' ? 'nb-toast--error' : tone === 'success' ? 'nb-toast--success' : '';
  return (
    <div className={`nb-toast ${toneClass}`.trim()} role={tone === 'error' ? 'alert' : 'status'}>
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="nb-toast-dismiss"
        >
          <CloseIcon size={16} />
        </button>
      )}
    </div>
  );
}
