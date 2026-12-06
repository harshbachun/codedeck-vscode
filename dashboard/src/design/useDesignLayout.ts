// Tiny design-layout store read by App.tsx. It has no heavy imports on purpose: the production
// dashboard only ever needs `inStudioFrame()` (false), the default tab order and this hook. The real
// runtime (runtime.ts, which pulls in the design CSS generator) is loaded lazily and only inside the
// design studio frame, so a normal tablet session never fetches or runs it.
import { useSyncExternalStore } from 'react';
import { TAB_IDS, type TabId } from '../../../shared/src/design/variants';

export interface DesignLayoutState {
  /** True only inside the studio frame. */
  active: boolean;
  tabOrder: readonly TabId[];
  /** Set by the studio's `show-tab`; `seq` changes on every request so the same tab can be re-requested. */
  tabRequest: { tab: TabId; seq: number } | null;
}

const DEFAULT_STATE: DesignLayoutState = Object.freeze({ active: false, tabOrder: Object.freeze([...TAB_IDS]) as readonly TabId[], tabRequest: null });

let state: DesignLayoutState = DEFAULT_STATE;
const listeners = new Set<() => void>();
let currentTab: TabId | null = null;
let tabListener: (() => void) | null = null;

/** Inert unless framed by a same-origin parent whose path is under /__studio/. */
export function inStudioFrame(): boolean {
  try {
    if (window.parent === window) return false;
    const p = window.parent;
    // The tablet preview (/__studio/tablet.html) frames the app too, but shows it exactly as the tablet does.
    return p.location.origin === location.origin && p.location.pathname.startsWith('/__studio/')
      && !p.location.pathname.startsWith('/__studio/tablet');
  } catch { return false; }
}

export function setLayoutState(patch: Partial<DesignLayoutState>): void {
  state = { ...state, ...patch };
  for (const l of [...listeners]) l();
}
export function getLayoutState(): DesignLayoutState { return state; }

function subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

export function useDesignLayout(): DesignLayoutState {
  return useSyncExternalStore(subscribe, getLayoutState, getLayoutState);
}

/** App reports its active tab (null while no tab bar is shown); the runtime includes it in layout reports. */
export function reportTab(tab: TabId | null): void {
  currentTab = tab;
  tabListener?.();
}
export function getReportedTab(): TabId | null { return currentTab; }
export function onTabReported(fn: (() => void) | null): void { tabListener = fn; }
