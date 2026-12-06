import { canRedo, canUndo, FIXTURES, redo, retrySave, setActiveDesign, setFixture, setMode, setZoom, undo, useStudio } from './store';
import { frameUrl } from './Canvas';
import { IconButton, Segmented, Switch } from './ui';
import { downloadJson } from './transfer';

const ZOOMS = [{ v: 'fit', l: 'Fit' }, { v: '0.5', l: '50%' }, { v: '0.75', l: '75%' }, { v: '1', l: '100%' }];

function SaveStatus() {
  const save = useStudio((s) => s.save);
  if (save.kind === 'saving') return <span className="save" role="status">Saving…</span>;
  if (save.kind === 'saved') return <span className="save ok" role="status">Saved {new Date(save.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}</span>;
  if (save.kind === 'error') return <span className="save err" role="status">Not saved: {save.reason} <button type="button" className="linkbtn" onClick={retrySave}>Retry</button></span>;
  return <span className="save" role="status">No changes yet</span>;
}

export function Toolbar() {
  const mode = useStudio((s) => s.mode);
  const undoable = useStudio(canUndo);
  const redoable = useStudio(canRedo);
  const store = useStudio((s) => s.store);
  const zoom = useStudio((s) => s.zoom);
  const fixture = useStudio((s) => s.fixture);
  return (
    <header className="toolbar">
      <div className="tb-group">
        <Switch on={mode} onChange={setMode} label="Design Mode (D)"><span className="switch-label">Design Mode <kbd>D</kbd></span></Switch>
      </div>
      <div className="tb-group">
        <IconButton icon="undo" label="Undo (Ctrl+Z)" disabled={!undoable} onClick={undo} />
        <IconButton icon="redo" label="Redo (Ctrl+Shift+Z)" disabled={!redoable} onClick={redo} />
      </div>
      <div className="tb-group">
        <select className="select" aria-label="Design" value={store.activeId} onChange={(e) => setActiveDesign(e.target.value)}>
          {store.designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <SaveStatus />
      </div>
      <div className="tb-group">
        <IconButton icon="export" label="Export all designs (active design: Designs panel)" onClick={() => downloadJson('tablet-companion-designs.json', store)} />
      </div>
      <div className="tb-spacer" />
      <div className="tb-group">
        <span className="tb-label">Data</span>
        <Segmented value={fixture} label="Demo data" options={FIXTURES.map((f) => ({ id: f.id, label: f.label }))} onChange={(v) => { void setFixture(v); }} />
      </div>
      <div className="tb-group">
        <select className="select" aria-label="Zoom" value={zoom === 'fit' ? 'fit' : String(zoom)} onChange={(e) => setZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}>
          {ZOOMS.map((z) => <option key={z.v} value={z.v}>{z.l}</option>)}
        </select>
        <a className="linkbtn" href={frameUrl()} target="_blank" rel="noreferrer">Open app only</a>
      </div>
    </header>
  );
}
