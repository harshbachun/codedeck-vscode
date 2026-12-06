import { useRef, useState } from 'react';
import { DESIGN_LIMITS, THEMES, validateDesign, type DesignIssue } from '../../../shared/src/design';
import { countOverrides } from './edit';
import {
  activeOf, addDesign, deleteDesign, duplicateDesign, importDesigns, renameDesign, resetActiveDesign, restoreActiveOriginal, setActiveDesign, useStudio,
  type ImportResult,
} from './store';
import { downloadJson, importFromText } from './transfer';
import { Icon, Section } from './ui';

export function DesignsPanel() {
  const store = useStudio((s) => s.store);
  const design = useStudio(activeOf);
  const [theme, setTheme] = useState('ipados');
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const full = store.designs.length >= DESIGN_LIMITS.designs;

  const create = () => {
    const n = name.trim() || 'New design';
    const v = validateDesign({ ...design, name: n });
    if (!v.ok) { setRenameErr(v.issues[0].message); return; }
    setRenameErr(null);
    if (addDesign(n, theme)) setName('');
  };
  const commitRename = () => {
    if (renaming === null) return;
    const err = renameDesign(renaming);
    if (err) { setRenameErr(err); return; }
    setRenameErr(null); setRenaming(null);
  };

  return (
    <div className="panel-pad">
      <Section title="Designs">
        <ul className="designlist" role="radiogroup" aria-label="Designs">
          {store.designs.map((d) => (
            <li key={d.id} className={d.id === store.activeId ? 'on' : ''}>
              <button type="button" role="radio" aria-checked={d.id === store.activeId} className="designbtn" onClick={() => setActiveDesign(d.id)}>
                <span className="dname">{d.name}</span>
                <span className="muted small">{THEMES.find((t) => t.id === d.theme)?.name ?? d.theme} · {`${countOverrides(d)} overrides`}</span>
              </button>
              {confirm === d.id ? (
                <span className="confirm">
                  <button type="button" className="btn small danger" onClick={() => { deleteDesign(d.id); setConfirm(null); }}>Delete</button>
                  <button type="button" className="btn small" onClick={() => setConfirm(null)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="ibtn small" aria-label={`Delete ${d.name}`} disabled={store.designs.length <= 1} title={store.designs.length <= 1 ? 'The last design cannot be deleted' : 'Delete'}
                  onClick={() => setConfirm(d.id)}><Icon name="trash" size={14} /></button>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Active design">
        {renaming === null ? (
          <div className="rowbtns">
            <button type="button" className="btn small" onClick={() => { setRenaming(design.name); setRenameErr(null); }}><Icon name="pencil" size={14} /> Rename</button>
            <button type="button" className="btn small" disabled={full} onClick={() => duplicateDesign()}><Icon name="copy" size={14} /> Duplicate</button>
          </div>
        ) : (
          <div className="rowbtns">
            <input className="text" aria-label="Design name" autoFocus value={renaming} maxLength={DESIGN_LIMITS.nameChars} onChange={(e) => { setRenaming(e.target.value); setRenameErr(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); else if (e.key === 'Escape') { setRenaming(null); setRenameErr(null); } }} />
            <button type="button" className="btn small primary" onClick={commitRename}>Save</button>
            <button type="button" className="btn small" onClick={() => { setRenaming(null); setRenameErr(null); }}>Cancel</button>
          </div>
        )}
        {renameErr ? <div className="msg err">{renameErr}</div> : null}
        <div className="rowbtns">
          <button type="button" className="btn small" onClick={() => resetActiveDesign()} title="Clear every override, keep the theme"><Icon name="reset" size={14} /> Reset design</button>
          {confirmRestore ? (
            <span className="confirm">
              <button type="button" className="btn small danger" onClick={() => { restoreActiveOriginal(); setConfirmRestore(false); }}>Restore</button>
              <button type="button" className="btn small" onClick={() => setConfirmRestore(false)}>Keep</button>
            </span>
          ) : (
            <button type="button" className="btn small" onClick={() => setConfirmRestore(true)} title="Theme Original, everything cleared">Restore original</button>
          )}
        </div>
        <p className="muted small">Reset and restore are undoable.</p>
      </Section>

      <Section title="New design">
        <label className="field"><span className="rl">Name</span>
          <input className="text" aria-label="New design name" placeholder="New design" value={name} maxLength={DESIGN_LIMITS.nameChars} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') create(); }} />
        </label>
        <label className="field"><span className="rl">Start from</span>
          <select className="select" aria-label="Start from theme" value={theme} onChange={(e) => setTheme(e.target.value)}>
            {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <button type="button" className="btn primary" disabled={full} onClick={create}><Icon name="plus" size={14} /> Create</button>
        {full ? <div className="msg warn">Limit of {DESIGN_LIMITS.designs} designs reached</div> : null}
      </Section>

      <Section title="Export and import">
        <div className="rowbtns">
          <button type="button" className="btn small" onClick={() => downloadJson('tablet-companion-designs.json', store)}><Icon name="export" size={14} /> Export all</button>
          <button type="button" className="btn small" onClick={() => downloadJson(`design-${design.id}.json`, design)}><Icon name="export" size={14} /> Export active</button>
          <button type="button" className="btn small" onClick={() => file.current?.click()}><Icon name="import" size={14} /> Import…</button>
        </div>
        <input ref={file} type="file" accept="application/json,.json" hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            const text = await f.text();
            const parsed = importFromText(text);
            if (!parsed.ok) { setResult({ ok: false, message: 'Not imported: the file is not a valid design', issues: parsed.issues }); return; }
            setResult(importDesigns(parsed.designs));
          }} />
        {result ? (
          <div className={`msg ${result.ok ? 'ok' : 'err'}`} role="status">
            {result.message}
            {result.issues.length ? <ul className="issues">{result.issues.slice(0, 8).map((i: DesignIssue, n) => <li key={n}><code>{i.path}</code> {i.message}</li>)}</ul> : null}
          </div>
        ) : null}
        <p className="muted small">Imported designs are added next to yours. An id that is already taken becomes <code>-2</code>, <code>-3</code>…</p>
      </Section>
    </div>
  );
}
