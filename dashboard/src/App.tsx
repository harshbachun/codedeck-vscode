import { memo, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { client, useClient, type AppState } from './client';
import { CodeViewer } from './Code';
import { EditTab, RunTab, StatementsTab, StructuresTab, runLabel } from './Controls';
import { OutputDrawer } from './Output';
import { Ribbon } from './Ribbon';
import { folderName } from './ui';
import { reportTab, useDesignLayout } from './design/useDesignLayout';
import type { TabId } from '../../shared/src/design/variants';

type Tab = TabId;

// Tab icons: inline SVG, 20px, stroke 1.75, currentColor. Hidden (display: none) unless the chosen
// navigation variant shows them (design/variants.css), so the original tab bar is unchanged.
const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="tab-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
const TAB_META: Record<Tab, { label: string; icon: ReactNode }> = {
  structures: { label: 'Structures', icon: <Icon><path d="M8 4C6 4 5 5 5 7v2c0 1.5-1 3-2 3 1 0 2 1.5 2 3v2c0 2 1 3 3 3" /><path d="M16 4c2 0 3 1 3 3v2c0 1.5 1 3 2 3-1 0-2 1.5-2 3v2c0 2-1 3-3 3" /></Icon> },
  statements: { label: 'Statements', icon: <Icon><path d="M4 6h16M4 12h12M4 18h8" /></Icon> },
  edit: { label: 'Edit', icon: <Icon><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></Icon> },
  run: { label: 'Run', icon: <Icon><path d="M7 5l12 7-12 7z" /></Icon> },
};

function PairScreen({ state }: { state: AppState }) {
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{6}$/.test(code)) void client.pair(code); };
  return (
    <main className="pair">
      <form className="card pair-card" onSubmit={submit}>
        <h1>Pair with VS Code</h1>
        <p>In VS Code, run <b>Tablet Companion: Start</b>. A 6-digit code appears in a notification. Enter it here.</p>
        <input className="input mono code-input" inputMode="numeric" pattern="\d{6}" maxLength={6} autoFocus autoComplete="one-time-code"
          aria-label="6-digit pairing code" placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <button type="submit" className="btn primary big" disabled={state.pairing || !/^\d{6}$/.test(code)}>
          {state.pairing ? 'Pairing...' : 'Pair'}
        </button>
        {state.pairError && <p className="status error" role="alert">{state.pairError}</p>}
        <p className="evidence">The code expires after two minutes. Or open the link from the VS Code notification, which pairs automatically.</p>
      </form>
    </main>
  );
}

function TopBar({ state }: { state: AppState }) {
  const ed = state.editor;
  const connText = state.conn === 'connected' ? 'Connected'
    : state.conn === 'connecting' ? 'Connecting...'
    : state.conn === 'reconnecting' ? `Reconnecting${state.countdown !== null ? ` in ${state.countdown} s` : '...'}` : 'Not paired';
  return (
    <header className="topbar">
      <span className="brand">Tablet Companion</span>
      <span className={`pill conn-${state.conn}`}><i className="dot" />{connText}</span>
      <span className="crumbs">
        {state.workspace && <span className="crumb" title={state.workspace}>{folderName(state.workspace)}</span>}
        {ed && (
          <span className="crumb file mono" title={ed.uri}>
            {ed.relativePath}
            {ed.isDirty && <span className="dirty" title="Unsaved changes" aria-label="Unsaved changes"> {'●'}</span>}
          </span>
        )}
        {ed && <span className={ed.languageId === 'python' ? 'pill' : 'pill warn'}>{ed.languageId}</span>}
      </span>
      <span className="spacer" />
      <span className={`pill run-${state.runState}`}>{runLabel(state)}</span>
    </header>
  );
}

function Banner({ state }: { state: AppState }) {
  if (state.conn === 'reconnecting') {
    return (
      <div className="banner warn" role="alert">
        Disconnected from VS Code. Reconnecting{state.countdown !== null ? ` in ${state.countdown} s` : ''}. Any request in flight has an unknown outcome; check the code.
        <button type="button" className="btn ghost" onClick={() => client.retryNow()}>Retry now</button>
      </div>
    );
  }
  if (state.conn === 'connecting') return <div className="banner" role="status">Connecting to VS Code...</div>;
  if (state.notice) return <div className="banner warn" role="alert">{state.notice}</div>;
  return null;
}

// Only the output drawer shows program output. The other parts get a view of the state that keeps
// its identity while only `output` changes, so a running print loop does not re-render the code
// viewer and all four control tabs on every frame.
const CodeViewerM = memo(CodeViewer);
const StructuresTabM = memo(StructuresTab);
const StatementsTabM = memo(StatementsTab);
const EditTabM = memo(EditTab);
const RunTabM = memo(RunTab);
const TopBarM = memo(TopBar);
const BannerM = memo(Banner);
const RibbonM = memo(Ribbon);

function useWithoutOutput(s: AppState): AppState {
  const ref = useRef(s);
  const prev = ref.current;
  if (prev !== s) {
    for (const k of Object.keys(s) as (keyof AppState)[]) {
      if (k !== 'output' && s[k] !== prev[k]) { ref.current = s; break; }
    }
  }
  return ref.current;
}

export function App() {
  const state = useClient();
  const view = useWithoutOutput(state);
  const [tab, setTab] = useState<Tab>('structures');
  // Design studio only: custom tab order, tab reporting and show-tab. Outside the studio frame the
  // layout stays the default and nothing is listening.
  const layout = useDesignLayout();
  useEffect(() => { if (layout.tabRequest) setTab(layout.tabRequest.tab); }, [layout.tabRequest]);
  useEffect(() => { if (layout.active) reportTab(state.conn === 'unpaired' ? null : tab); }, [layout.active, tab, state.conn]);
  // Read by the Android shell so Back can ask before leaving while a program runs.
  useEffect(() => { (window as unknown as { __tcRunning?: boolean }).__tcRunning = state.runState === 'running'; }, [state.runState]);

  if (state.conn === 'unpaired') return <PairScreen state={state} />;

  return (
    <div className="app">
      <TopBarM state={view} />
      <RibbonM state={view} />
      <BannerM state={view} />
      <div className="main">
        <section className="left" aria-label="Code"><CodeViewerM state={view} /></section>
        <section className="right" aria-label="Controls">
          <nav className="tabs" role="tablist">
            {layout.tabOrder.map((id) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} aria-label={TAB_META[id].label} className={tab === id ? 'tab on' : 'tab'}
                onClick={() => setTab(id)}>{TAB_META[id].icon}<span className="tab-label">{TAB_META[id].label}</span></button>
            ))}
          </nav>
          <div className="panel" hidden={tab !== 'structures'}><StructuresTabM state={view} /></div>
          <div className="panel" hidden={tab !== 'statements'}><StatementsTabM state={view} /></div>
          <div className="panel" hidden={tab !== 'edit'}><EditTabM state={view} /></div>
          <div className="panel" hidden={tab !== 'run'}><RunTabM state={view} /></div>
        </section>
      </div>
      <OutputDrawer state={state} />
    </div>
  );
}
