import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { client, useClient, type AppState } from './client';
import { CodeViewer } from './Code';
import { EditTab, RunTab, StatementsTab, StructuresTab } from './Controls';
import { OutputDrawer } from './Output';
import { Ribbon } from './Ribbon';
import { OneTimeCode } from './OneTimeCode';
import { TabRibbon, usePanelEntrance, type TabHow } from './TabRibbon';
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

const panelProps = (id: Tab, current: Tab) => ({
  id: `panel-${id}`, role: 'tabpanel', 'aria-labelledby': `tab-${id}`, 'data-panel': id, hidden: current !== id,
});

/** How long the "Connected" capsule stays before the app replaces the pairing screen: the fuse settles in
 *  ~600 ms, then the word gets about half a second to be read. */
const VERIFIED_HOLD_MS = 1100;

// Pairing: one 6-digit field (OneTimeCode) that pairs by itself when the sixth digit lands; no Pair
// button. A right code fuses into a green "Connected", a wrong one shivers and clears for another try.
function PairScreen({ state, verify }: { state: AppState; verify: (code: string) => Promise<boolean> }) {
  return (
    <main className="pair">
      <section className="pair-card" aria-labelledby="pair-title">
        <h1 id="pair-title">Pair with VS Code</h1>
        <p className="pair-lead">In VS Code, run <b>Tablet Companion: Start</b>. Type the 6-digit code from its notification.</p>
        <OneTimeCode length={6} verify={verify} autoFocus label="6-digit pairing code" okText="Connected" />
        <p className={state.pairError ? 'pair-msg error' : 'pair-msg'} role="status" aria-live="polite">{state.pairError ?? ''}</p>
        <p className="evidence">The code expires after two minutes. Opening the link from the VS Code notification pairs automatically.</p>
      </section>
    </main>
  );
}

function TopBar({ state }: { state: AppState }) {
  const connText = state.conn === 'connected' ? 'Connected'
    : state.conn === 'connecting' ? 'Connecting...'
    : state.conn === 'reconnecting' ? `Reconnecting${state.countdown !== null ? ` in ${state.countdown} s` : '...'}` : 'Not paired';
  return (
    <header className="topbar">
      <span className="brand">Tablet Companion</span>
      <span className={`pill conn-${state.conn}`}><i className="dot" />{connText}</span>
      {/* Just the brand and the connection. The file (and its unsaved dot) is named in the code card's
          header, a non-Python file gets its own banner, and the run state sits by the Run button. */}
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
  const [tab, setTabState] = useState<Tab>('structures');
  // Keeps the pairing screen up for the "Connected" capsule after a right code (pairing connects at once).
  const [pairHold, setPairHold] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);
  const verify = async (code: string) => {
    setPairHold(true); // before pairing, so the screen cannot unmount mid-answer
    const ok = await client.pair(code);
    window.clearTimeout(holdTimer.current);
    if (ok) holdTimer.current = window.setTimeout(() => setPairHold(false), VERIFIED_HOLD_MS);
    else setPairHold(false);
    return ok;
  };
  const tabHow = useRef<TabHow>('program');
  const setTab = (id: Tab, how: TabHow = 'program') => { tabHow.current = how; setTabState(id); };
  const panels = useRef<HTMLElement>(null);
  // Design studio only: custom tab order, tab reporting and show-tab. Outside the studio frame the
  // layout stays the default and nothing is listening.
  const layout = useDesignLayout();
  useEffect(() => { if (layout.tabRequest) setTab(layout.tabRequest.tab); }, [layout.tabRequest]);
  usePanelEntrance(panels, layout.tabOrder, tab, tabHow);
  useEffect(() => { if (layout.active) reportTab(state.conn === 'unpaired' ? null : tab); }, [layout.active, tab, state.conn]);
  // Read by the Android shell so Back can ask before leaving while a program runs.
  useEffect(() => { (window as unknown as { __tcRunning?: boolean }).__tcRunning = state.runState === 'running'; }, [state.runState]);

  if (state.conn === 'unpaired' || pairHold) return <PairScreen state={state} verify={verify} />;

  return (
    <div className="app">
      <TopBarM state={view} />
      <TabRibbon order={layout.tabOrder} tab={tab} meta={TAB_META} onChange={setTab} how={tabHow} />
      <RibbonM state={view} />
      <BannerM state={view} />
      <div className="main">
        <section className="left" aria-label="Code"><CodeViewerM state={view} /></section>
        <section className="right" aria-label="Controls" ref={panels}>
          <div className="panel" {...panelProps('structures', tab)}><StructuresTabM state={view} /></div>
          <div className="panel" {...panelProps('statements', tab)}><StatementsTabM state={view} /></div>
          <div className="panel" {...panelProps('edit', tab)}><EditTabM state={view} /></div>
          <div className="panel" {...panelProps('run', tab)}><RunTabM state={view} /></div>
        </section>
      </div>
      <OutputDrawer state={state} />
    </div>
  );
}
