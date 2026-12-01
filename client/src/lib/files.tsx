import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { IS_GITHUB } from './mode';
import { Button } from '../components/ui';
import { useToast } from '../components/Toast';

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Download an export/backup: a server URL, or a file generated in the browser (GitHub edition). */
export async function downloadFile(path: string) {
  if (!IS_GITHUB) {
    const a = document.createElement('a');
    a.href = `/api${path}`;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  const { githubFile } = await import('../github/backend');
  const { blob, filename } = await githubFile(path);
  saveBlob(blob, filename);
}

export function DownloadButton({
  path,
  children,
  icon,
  variant = 'secondary',
}: {
  path: string;
  children: ReactNode;
  icon?: ReactNode;
  variant?: 'primary' | 'secondary';
}) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Button
      variant={variant}
      icon={icon}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadFile(path);
        } catch (err) {
          toast.error('Download failed', (err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </Button>
  );
}

async function attachmentObjectUrl(id: number) {
  const { attachmentBlob } = await import('../github/backend');
  const { blob } = await attachmentBlob(id);
  return URL.createObjectURL(blob);
}

/** Opens a receipt in a new tab (or downloads it). */
export function AttachmentAnchor({ id, name, download, className, children, label }: { id: number; name: string; download?: boolean; className?: string; children: ReactNode; label?: string }) {
  const toast = useToast();
  if (!IS_GITHUB)
    return (
      <a href={`/api/attachments/${id}${download ? '?download=1' : ''}`} target={download ? undefined : '_blank'} rel="noreferrer" className={className} aria-label={label}>
        {children}
      </a>
    );
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      onClick={async () => {
        const win = download ? null : window.open('', '_blank');
        try {
          const { attachmentBlob } = await import('../github/backend');
          const { blob } = await attachmentBlob(id);
          if (download) saveBlob(blob, name);
          else if (win) win.location.href = URL.createObjectURL(blob);
          else saveBlob(blob, name);
        } catch (err) {
          win?.close();
          toast.error('Could not open receipt', (err as Error).message);
        }
      }}
    >
      {children}
    </button>
  );
}

export function AttachmentImage({ id, alt, className }: { id: number; alt: string; className?: string }) {
  const { data } = useQuery({
    queryKey: ['attachment-url', id],
    queryFn: () => attachmentObjectUrl(id),
    enabled: IS_GITHUB,
    staleTime: Infinity,
    gcTime: 10 * 60_000,
  });
  const src = IS_GITHUB ? data : `/api/attachments/${id}`;
  if (!src) return <div className={`${className ?? ''} animate-pulse`} />;
  return <img src={src} alt={alt} className={className} loading="lazy" />;
}
