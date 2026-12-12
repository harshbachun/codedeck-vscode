// Code block header (Animate UI's Code component: registry components/animate/code). File icon and
// name on the left; wrap and copy on the right (`ml-auto`, ghost icon buttons). No animation: the copy
// icon swaps to a check for 3 s (Animate UI's default) without the library's pop.
// Copy reads only what the viewer already shows; nothing is sent to VS Code.
// The file name is the open-file switcher (FileSwitcher.tsx) when VS Code reports its open files.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OpenFile } from '../../shared/src';
import { FileIcon, FileSwitcher } from './FileSwitcher';

const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
const WrapIcon = () => <Svg><path d="M3 6h18" /><path d="M3 12h15a3 3 0 1 1 0 6h-4" /><path d="m16 16-2 2 2 2" /><path d="M3 18h7" /></Svg>;
const CopyIcon = () => <Svg><rect x="8" y="8" width="14" height="14" rx="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></Svg>;
const CheckIcon = () => <Svg><path d="M20 6 9 17l-5-5" /></Svg>;

/** Copies text: the async clipboard where the page is a secure context, else the textarea fallback
 *  (the tablet loads the app over plain http on the PC's Wi-Fi address, where navigator.clipboard is absent). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

interface Props {
  path: string;
  /** Switcher: files open in VS Code (empty from an older extension: the name is plain text). */
  files?: readonly OpenFile[];
  uri?: string;
  workspace?: string | null;
  connected?: boolean;
  lines: readonly string[];
  truncated: boolean;
  wrap: boolean;
  onWrap: (on: boolean) => void;
  /** Unsaved changes in VS Code: a dot after the name (moved here from the top bar). */
  dirty?: boolean;
}

export function CodeHeader({ path, lines, truncated, wrap, onWrap, dirty = false, files = [], uri = '', workspace = null, connected = true }: Props) {
  const [copied, setCopied] = useState<null | 'ok' | 'fail'>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const name = path.split(/[\\/]/).pop() || path;

  const copy = async () => {
    const ok = await copyText(lines.join('\n'));
    setCopied(ok ? 'ok' : 'fail');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 3000);
  };

  const copyLabel = copied === 'ok' ? (truncated ? 'Copied the part shown' : 'Copied') : copied === 'fail' ? 'Could not copy' : 'Copy code';
  return (
    <div className="code-head">
      {files.length > 0 && uri
        ? <FileSwitcher files={files} activeUri={uri} path={path} dirty={dirty} workspace={workspace} disabled={!connected} />
        : (
          <>
            <FileIcon />
            <span className="code-name" title={path}>{name}{dirty && <span className="dirty" title="Unsaved changes" aria-label="Unsaved changes"> {'●'}</span>}</span>
          </>
        )}
      <span className="code-tools">
        <button type="button" className="code-tool" aria-pressed={wrap} title={wrap ? 'Stop wrapping lines' : 'Wrap long lines'}
          aria-label="Wrap lines" onClick={() => onWrap(!wrap)}><WrapIcon /></button>
        <button type="button" className="code-tool" title={copyLabel} aria-label={copyLabel} onClick={() => { void copy(); }}>
          {copied === 'ok' ? <CheckIcon /> : <CopyIcon />}
        </button>
      </span>
      <span className="sr-only" role="status" aria-live="polite">{copied ? copyLabel : ''}</span>
    </div>
  );
}
