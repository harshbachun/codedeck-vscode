import type { ReactNode } from 'react';
import type { Status } from './edit';

export function StatusLine({ status }: { status: Status | null }): ReactNode {
  if (!status) return null;
  return <p className={`status ${status.tone}`} role={status.tone === 'ok' ? 'status' : 'alert'}>{status.text}</p>;
}

/** Last path segment of a workspace path (the extension may send a full path). */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : path;
}
