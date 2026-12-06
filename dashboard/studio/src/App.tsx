import { useEffect } from 'react';
import { Canvas } from './Canvas';
import { DesignsPanel } from './DesignsPanel';
import { Inspector } from './Inspector';
import { Layers } from './Layers';
import { Prototypes } from './Prototypes';
import { ThemePanel } from './ThemePanel';
import { Toolbar } from './Toolbar';
import { Segmented } from './ui';
import {
  escape, init, redo, select, selectChild, selectParent, setLeftTab, setRightTab, startWithDefaults, toggleMode, undo, useStudio, type LeftTab, type RightTab,
} from './store';

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = isTyping(e.target);
      if (mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (typing && !(e.target as HTMLElement).matches('input[type="range"], input[type="color"]')) return; // let text fields undo their own text
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
        return;
      }
      if (typing || e.altKey) return;
      if (e.key === 'Escape') { escape(); }
      else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); selectParent(); }
      else if (e.key === 'Enter') { if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return; e.preventDefault(); selectChild(); }
      else if ((e.key === 'd' || e.key === 'D') && !e.shiftKey) { e.preventDefault(); toggleMode(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function LoadGate() {
  const phase = useStudio((s) => s.phase);
  const issues = useStudio((s) => s.loadIssues);
  if (phase === 'loading') return <div className="gate"><p>Loading your designs…</p></div>;
  return (
    <div className="gate">
      <div className="gatecard">
        <h1>Could not load designs</h1>
        <ul>{issues.slice(0, 8).map((i, n) => <li key={n}>{i}</li>)}</ul>
        <p className="muted">Starting with defaults replaces the saved file the next time something is saved.</p>
        <div className="rowbtns">
          <button type="button" className="btn primary" onClick={() => { void init(); }}>Try again</button>
          <button type="button" className="btn" onClick={startWithDefaults}>Start with defaults</button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  useShortcuts();
  const phase = useStudio((s) => s.phase);
  const left = useStudio((s) => s.leftTab);
  const right = useStudio((s) => s.rightTab);
  const hasSel = useStudio((s) => s.selection.length > 0);
  useEffect(() => { document.title = 'Design Studio'; }, []);
  if (phase !== 'ready') return <LoadGate />;
  return (
    <div className="studio">
      <Toolbar />
      <div className="body">
        <aside className="panel left" aria-label="Structure and theme">
          <Segmented<LeftTab> value={left} label="Left panel" onChange={setLeftTab}
            options={[{ id: 'layers', label: 'Layers' }, { id: 'theme', label: 'Theme' }, { id: 'designs', label: 'Designs' }]} />
          <div className="panel-scroll">
            {left === 'layers' ? <Layers /> : left === 'theme' ? <ThemePanel /> : <DesignsPanel />}
          </div>
        </aside>
        <main className="center"><Canvas /></main>
        <aside className="panel right" aria-label="Inspector and prototypes">
          <Segmented<RightTab> value={right} label="Right panel" onChange={setRightTab}
            options={[{ id: 'inspect', label: 'Inspect' }, { id: 'prototypes', label: 'Prototypes' }]} />
          <div className="panel-scroll">
            {right === 'inspect' ? <Inspector /> : <Prototypes />}
          </div>
          {right === 'inspect' && hasSel ? <footer className="panel-foot"><button type="button" className="linkbtn" onClick={() => select([])}>Clear selection (Esc)</button></footer> : null}
        </aside>
      </div>
    </div>
  );
}
