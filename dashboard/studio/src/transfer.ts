// Export (download) and import (parse + validate) of design JSON. Nothing here touches the network.
import {
  DESIGN_LIMITS, parseDesignStore, validateDesign, type DesignConfig, type DesignIssue,
} from '../../../shared/src/design';

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ImportParse = { ok: true; designs: DesignConfig[] } | { ok: false; issues: DesignIssue[] };

/** A whole store (`parseDesignStore`) or a single design (`validateDesign`). */
export function importFromText(text: string): ImportParse {
  if (new Blob([text]).size > DESIGN_LIMITS.storeBytes) return { ok: false, issues: [{ path: 'file', message: 'larger than 512 KB' }] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, issues: [{ path: 'file', message: 'not valid JSON' }] }; }
  const looksLikeStore = typeof raw === 'object' && raw !== null && Array.isArray((raw as { designs?: unknown }).designs);
  if (looksLikeStore) {
    const r = parseDesignStore(text);
    return r.ok ? { ok: true, designs: r.value.designs } : { ok: false, issues: r.issues };
  }
  const one = validateDesign(raw);
  return one.ok ? { ok: true, designs: [one.value] } : { ok: false, issues: one.issues };
}
