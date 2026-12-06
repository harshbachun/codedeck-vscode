// Component registry and property schemas for the design studio.
// A component is a design-system unit (all primary buttons, all cards), matched in the dashboard by a
// fixed CSS selector. Only the properties listed for a component are editable, so the inspector shows
// relevant controls only and generated CSS can never restyle something structural by accident.
import type { ValueSpec } from './values';

export type PropGroup = 'appearance' | 'typography' | 'layout' | 'interaction';
export type StateId = 'hover' | 'pressed' | 'selected';

export interface PropDef {
  key: string;
  label: string;
  group: PropGroup;
  spec: ValueSpec;
  /** CSS declarations for a value (already validated). */
  css: (v: string) => string;
}

const colorRefs = ['color'] as const;
const pxRefsSpacing = ['spacing'] as const;
const pxRefsRadius = ['radius'] as const;

export const PROPS: readonly PropDef[] = [
  // appearance
  { key: 'background', label: 'Fill', group: 'appearance', spec: { kind: 'fill', tokenRefs: colorRefs }, css: (v) => `background: ${v};` },
  { key: 'color', label: 'Text colour', group: 'appearance', spec: { kind: 'color', tokenRefs: colorRefs }, css: (v) => `color: ${v};` },
  { key: 'opacity', label: 'Opacity', group: 'appearance', spec: { kind: 'number', min: 0.3, max: 1, step: 0.05 }, css: (v) => `opacity: ${v};` },
  { key: 'borderColor', label: 'Border colour', group: 'appearance', spec: { kind: 'color', tokenRefs: colorRefs }, css: (v) => `border-color: ${v};` },
  { key: 'borderWidth', label: 'Border width', group: 'appearance', spec: { kind: 'length', units: ['px'], min: 0, max: 4, step: 1 },
    css: (v) => `border-width: ${v}; border-style: solid;` },
  { key: 'radius', label: 'Corner radius', group: 'appearance', spec: { kind: 'length', units: ['px'], min: 0, max: 40, step: 1, tokenRefs: pxRefsRadius },
    css: (v) => `border-radius: ${v};` },
  { key: 'shadow', label: 'Shadow', group: 'appearance', spec: { kind: 'shadow', tokenRefs: ['shadow'] }, css: (v) => `box-shadow: ${v};` },
  { key: 'blur', label: 'Background blur', group: 'appearance', spec: { kind: 'length', units: ['px'], min: 0, max: 40, step: 1 },
    css: (v) => `-webkit-backdrop-filter: blur(${v}) saturate(var(--material-saturate, 1)); backdrop-filter: blur(${v}) saturate(var(--material-saturate, 1));` },
  // typography
  { key: 'fontFamily', label: 'Font', group: 'typography', spec: { kind: 'font' }, css: () => '' /* resolved by css.ts */ },
  { key: 'fontSize', label: 'Size', group: 'typography', spec: { kind: 'length', units: ['px'], min: 10, max: 32, step: 1 }, css: (v) => `font-size: ${v};` },
  { key: 'fontWeight', label: 'Weight', group: 'typography', spec: { kind: 'number', min: 300, max: 800, step: 100 }, css: (v) => `font-weight: ${v};` },
  { key: 'lineHeight', label: 'Line height', group: 'typography', spec: { kind: 'number', min: 1, max: 2, step: 0.05 }, css: (v) => `line-height: ${v};` },
  { key: 'letterSpacing', label: 'Letter spacing', group: 'typography', spec: { kind: 'length', units: ['em'], min: -0.05, max: 0.2, step: 0.005 },
    css: (v) => `letter-spacing: ${v};` },
  { key: 'textAlign', label: 'Alignment', group: 'typography', spec: { kind: 'enum', options: ['left', 'center', 'right'] }, css: (v) => `text-align: ${v};` },
  // layout
  { key: 'minHeight', label: 'Height', group: 'layout', spec: { kind: 'length', units: ['px'], min: 44, max: 120, step: 1 }, css: (v) => `min-height: ${v};` },
  { key: 'paddingX', label: 'Padding (sides)', group: 'layout', spec: { kind: 'length', units: ['px'], min: 0, max: 40, step: 1, tokenRefs: pxRefsSpacing },
    css: (v) => `padding-left: ${v}; padding-right: ${v};` },
  { key: 'paddingY', label: 'Padding (top/bottom)', group: 'layout', spec: { kind: 'length', units: ['px'], min: 0, max: 40, step: 1, tokenRefs: pxRefsSpacing },
    css: (v) => `padding-top: ${v}; padding-bottom: ${v};` },
  { key: 'gap', label: 'Gap', group: 'layout', spec: { kind: 'length', units: ['px'], min: 0, max: 32, step: 1, tokenRefs: pxRefsSpacing }, css: (v) => `gap: ${v};` },
  { key: 'marginY', label: 'Outer spacing', group: 'layout', spec: { kind: 'length', units: ['px'], min: 0, max: 24, step: 1 },
    css: (v) => `margin-top: ${v}; margin-bottom: ${v};` },
  { key: 'justify', label: 'Distribute', group: 'layout', spec: { kind: 'enum', options: ['flex-start', 'center', 'flex-end', 'space-between'] },
    css: (v) => `justify-content: ${v};` },
  { key: 'align', label: 'Align items', group: 'layout', spec: { kind: 'enum', options: ['stretch', 'flex-start', 'center', 'flex-end'] },
    css: (v) => `align-items: ${v};` },
  { key: 'direction', label: 'Direction', group: 'layout', spec: { kind: 'enum', options: ['row', 'column'] }, css: (v) => `flex-direction: ${v};` },
  { key: 'columns', label: 'Grid columns', group: 'layout', spec: { kind: 'number', min: 1, max: 4, step: 1 },
    css: (v) => `grid-template-columns: repeat(${v}, minmax(0, 1fr));` },
];

export const PROP_BY_KEY: ReadonlyMap<string, PropDef> = new Map(PROPS.map((p) => [p.key, p]));

/** Properties allowed inside a state (hover / pressed / selected): colour and depth only. */
export const STATE_PROPS = ['background', 'color', 'borderColor', 'shadow', 'opacity'] as const;
/** Pressed may also scale (0.94..1): feedback on pointer-down. */
export const PRESS_SCALE_SPEC: ValueSpec = { kind: 'number', min: 0.94, max: 1, step: 0.01 };
/** Transition duration/easing per component. Properties are fixed (never `transition: all`). */
export const TRANSITION_PROPERTIES = 'transform, background-color, color, border-color, box-shadow, opacity';
export const TRANSITION_DURATION_SPEC: ValueSpec = { kind: 'duration', min: 0, max: 500, step: 10 };

export type ComponentKind = 'region' | 'bar' | 'container' | 'control' | 'text';

export interface ResizeHandle {
  /** Token the handle edits (a layout token). */
  token: string;
  /** Edge of the component's first rect the handle sits on. */
  edge: 'left' | 'right' | 'top' | 'bottom';
}

export interface ComponentDef {
  id: string;
  name: string;
  parent: string | null;
  kind: ComponentKind;
  /** Fixed selector in the dashboard. Registry order matters: more specific entries come first. */
  selector: string;
  /** Selector of the "selected" state, when the component has one (tabs, chips, segments). */
  selectedSelector?: string;
  props: readonly string[];
  states?: readonly StateId[];
  /** May be hidden from the design (never essential controls such as Run, Insert, pairing). */
  hideable?: boolean;
  /** Direct-manipulation handles drawn by the studio on the canvas. */
  resize?: readonly ResizeHandle[];
  /** Variant group that restyles this component (see variants.ts). */
  variantGroup?: string;
  description?: string;
}

const SURFACE = ['background', 'borderColor', 'borderWidth', 'radius', 'shadow', 'blur', 'opacity'] as const;
const TEXT = ['color', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign'] as const;
const BOX = ['minHeight', 'paddingX', 'paddingY', 'gap'] as const;
const CONTROL_STATES: readonly StateId[] = ['hover', 'pressed'];

/**
 * The registry, outermost first within each branch. Order also decides picking: for one element
 * the first entry whose selector matches wins, so specific selectors precede generic ones.
 */
export const COMPONENTS: readonly ComponentDef[] = [
  { id: 'app', name: 'App', parent: null, kind: 'region', selector: '.app', props: ['background'],
    description: 'The whole screen' },
  { id: 'topbar', name: 'Top bar', parent: 'app', kind: 'bar', selector: '.topbar', props: [...SURFACE, 'color', 'paddingX', 'gap'],
    resize: [{ token: 'layout.topbar-h', edge: 'bottom' }], variantGroup: 'topbar' },
  { id: 'brand', name: 'App name', parent: 'topbar', kind: 'text', selector: '.brand', props: ['color', 'fontFamily', 'fontSize', 'fontWeight', 'letterSpacing'],
    hideable: true },
  { id: 'crumbs', name: 'Workspace and file', parent: 'topbar', kind: 'text', selector: '.crumbs', props: ['fontSize', 'gap'], hideable: true },
  { id: 'status-pill', name: 'Status pills', parent: 'topbar', kind: 'control', selector: '.pill', props: ['background', 'color', 'radius', 'fontSize', 'paddingX'] },
  { id: 'ribbon', name: 'Tool ribbon', parent: 'app', kind: 'bar', selector: '.ribbon', props: [...SURFACE, 'paddingX', 'gap'],
    description: 'Editing tools under the top bar' },
  { id: 'ribbon-btn', name: 'Ribbon button', parent: 'ribbon', kind: 'control', selector: '.rib-btn',
    props: ['background', 'color', 'radius', 'fontSize', 'fontWeight', 'minHeight', 'paddingX'], states: CONTROL_STATES },
  { id: 'banner', name: 'Banner', parent: 'app', kind: 'bar', selector: '.banner', props: ['background', 'color', 'fontSize', 'paddingX', 'paddingY'] },
  { id: 'main', name: 'Workspace', parent: 'app', kind: 'region', selector: '.main', props: ['background'],
    resize: [{ token: 'layout.split', edge: 'left' }], description: 'Code viewer and control panel side by side' },
  { id: 'code-pane', name: 'Code viewer', parent: 'main', kind: 'region', selector: '.left', props: ['borderColor'],
    description: 'Mirrors the VS Code editor; its colours and font come from VS Code and are not editable here' },
  { id: 'controls-pane', name: 'Control panel', parent: 'main', kind: 'region', selector: '.right', props: ['background'] },
  { id: 'nav', name: 'Navigation', parent: 'controls-pane', kind: 'bar', selector: '.tabs', props: [...SURFACE, 'gap', 'paddingX', 'paddingY'],
    variantGroup: 'nav' },
  { id: 'tab', name: 'Tab', parent: 'nav', kind: 'control', selector: '.tab', selectedSelector: '.tab.on',
    props: ['color', 'fontSize', 'fontWeight', 'letterSpacing', 'radius', 'minHeight'], states: ['hover', 'pressed', 'selected'] },
  { id: 'panel', name: 'Tab content', parent: 'controls-pane', kind: 'container', selector: '.tab-body', props: ['paddingX', 'paddingY', 'gap'] },
  { id: 'card-title', name: 'Card title', parent: 'card', kind: 'text', selector: '.card-title', props: [...TEXT] },
  { id: 'evidence', name: 'Source note', parent: 'card', kind: 'text', selector: '.evidence', props: ['color', 'fontSize'], hideable: true },
  { id: 'field-label', name: 'Field label', parent: 'card', kind: 'text', selector: '.field-label', props: ['color', 'fontSize', 'fontWeight', 'letterSpacing'] },
  { id: 'input', name: 'Text field', parent: 'card', kind: 'control', selector: '.input',
    props: ['background', 'color', 'borderColor', 'borderWidth', 'radius', 'fontSize', 'minHeight', 'paddingX'] },
  { id: 'preview', name: 'Code preview', parent: 'card', kind: 'container', selector: '.preview', props: ['borderColor', 'borderWidth', 'radius', 'paddingX', 'paddingY'] },
  { id: 'sticky-actions', name: 'Insert bar', parent: 'card', kind: 'bar', selector: '.sticky-actions', props: ['background', 'borderColor', 'paddingY', 'blur'] },
  { id: 'pair-card', name: 'Pairing card', parent: null, kind: 'container', selector: '.pair-card', props: [...SURFACE, ...BOX] },
  { id: 'card', name: 'Card', parent: 'panel', kind: 'container', selector: '.card', props: [...SURFACE, ...BOX], variantGroup: 'cards' },
  { id: 'btn-primary', name: 'Primary button', parent: 'card', kind: 'control', selector: '.btn.primary',
    props: [...SURFACE, 'color', 'fontSize', 'fontWeight', 'minHeight', 'paddingX'], states: CONTROL_STATES, variantGroup: 'buttons' },
  { id: 'btn-danger', name: 'Destructive button', parent: 'card', kind: 'control', selector: '.btn.danger',
    props: [...SURFACE, 'color', 'fontSize', 'fontWeight', 'minHeight', 'paddingX'], states: CONTROL_STATES, variantGroup: 'buttons' },
  { id: 'btn', name: 'Button', parent: 'card', kind: 'control', selector: '.btn',
    props: [...SURFACE, 'color', 'fontSize', 'fontWeight', 'minHeight', 'paddingX'], states: CONTROL_STATES, variantGroup: 'buttons' },
  { id: 'chip', name: 'Choice chip', parent: 'panel', kind: 'control', selector: '.pick', selectedSelector: '.pick.on',
    props: ['background', 'color', 'borderColor', 'borderWidth', 'radius', 'fontSize', 'minHeight', 'paddingX'], states: ['hover', 'pressed', 'selected'] },
  { id: 'segment', name: 'Segment', parent: 'card', kind: 'control', selector: '.seg', selectedSelector: '.seg.on',
    props: ['background', 'color', 'borderColor', 'borderWidth', 'radius', 'fontSize', 'minHeight', 'paddingX'], states: ['hover', 'pressed', 'selected'] },
  { id: 'key', name: 'Symbol key', parent: 'card', kind: 'control', selector: '.key',
    props: ['background', 'color', 'borderColor', 'borderWidth', 'radius', 'fontSize', 'minHeight'], states: CONTROL_STATES },
  { id: 'keys', name: 'Symbol keyboard', parent: 'card', kind: 'container', selector: '.keys', props: ['gap', 'columns'] },
  { id: 'drawer', name: 'Output drawer', parent: 'app', kind: 'bar', selector: '.drawer', props: [...SURFACE],
    resize: [{ token: 'layout.drawer-max', edge: 'top' }] },
  { id: 'run-bar', name: 'Run bar', parent: 'drawer', kind: 'bar', selector: '.drawer-bar', props: ['gap', 'paddingX', 'paddingY', 'minHeight'] },
  { id: 'output', name: 'Program output', parent: 'drawer', kind: 'container', selector: '.output',
    props: ['borderColor', 'borderWidth', 'radius', 'paddingX', 'paddingY'] },
];

export const COMPONENT_BY_ID: ReadonlyMap<string, ComponentDef> = new Map(COMPONENTS.map((c) => [c.id, c]));

export function childrenOf(id: string | null): ComponentDef[] {
  return COMPONENTS.filter((c) => c.parent === id);
}
