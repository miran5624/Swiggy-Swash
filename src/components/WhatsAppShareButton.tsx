import { buildWhatsAppInviteUrl, resolvePublicSiteUrl } from '../lib/format';

export interface WhatsAppShareButtonProps {
  gateName: string;
  windowId: string;
  dropAtIso: string;
  currentFeePaise?: number;
  label?: string;
  fullWidth?: boolean;
}

export function WhatsAppShareButton({
  gateName,
  windowId,
  dropAtIso,
  currentFeePaise,
  label = 'Share on WhatsApp',
  fullWidth = false,
}: WhatsAppShareButtonProps) {
  const runtimeOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const origin = resolvePublicSiteUrl(import.meta.env.VITE_PUBLIC_SITE_URL, runtimeOrigin);
  const href = buildWhatsAppInviteUrl({
    gateName,
    windowId,
    dropAtIso,
    origin,
    currentFeePaise,
  });

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`nb-btn nb-btn--success ${fullWidth ? 'nb-btn--full' : ''}`.trim()}
    >
      {label}
    </a>
  );
}
