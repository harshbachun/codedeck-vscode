import { useRef, useState } from 'react';
import { COMPONENTS, childrenOf, type ComponentDef, type TabId } from '../../../shared/src/design';
import { setHidden } from './edit';
import { activeOf, commit, reorderTabs, select, setHover, showTab, swapSides, toggleSelect, useStudio } from './store';
import { Icon, IconButton } from './ui';

const TAB_LABEL: Record<TabId, string> = { structures: 'Structures', statements: 'Statements', edit: 'Edit', run: 'Run' };

function TabOrder() {
  const order = useStudio((s) => activeOf(s).layout.tabOrder);
  const current = useStudio((s) => s.frame.tab);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const move = (i: number, to: number) => {
    if (to < 0 || to >= order.length || to === i) return;
    const next = [...order]; const [x] = next.splice(i, 1); next.splice(to, 0, x);
    reorderTabs(next);
  };
  const overIndex = (y: number): number => {
    const rows = [...(list.current?.children ?? [])] as HTMLElement[];
    let best = 0;
    rows.forEach((r, i) => { const b = r.getBoundingClientRect(); if (y > b.top + b.height / 2) best = i; });
    return best;
  };
  return (
    <ul className="taborder" ref={list} aria-label="Tab order">
      {order.map((t, i) => (
        <li key={t} className={`${current === t ? 'cur' : ''}${drag && drag.over === i && drag.from !== i ? ' over' : ''}${drag?.from === i ? ' dragging' : ''}`}>
          <span className="grip" role="button" aria-label={`Drag ${TAB_LABEL[t]} to reorder`} title="Drag to reorder"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, over: i }); }}
            onPointerMove={(e) => { if (drag) { const o = overIndex(e.clientY); if (o !== drag.over) setDrag({ from: drag.from, over: o }); } }}
            onPointerUp={(e) => { e.currentTarget.releasePointerCapture(e.pointerId); if (drag) move(drag.from, drag.over); setDrag(null); }}
            onPointerCancel={() => setDrag(null)}>
            <Icon name="grip" size={16} />
          </span>
          <button type="button" className="tablabel" onClick={() => showTab(t)}>{TAB_LABEL[t]}</button>
          <IconButton icon="up" label={`Move ${TAB_LABEL[t]} earlier`} disabled={i === 0} onClick={() => move(i, i - 1)} className="small" />
          <IconButton icon="down" label={`Move ${TAB_LABEL[t]} later`} disabled={i === order.length - 1} onClick={() => move(i, i + 1)} className="small" />
        </li>
      ))}
    </ul>
  );
}

function Row({ def, depth }: { def: ComponentDef; depth: number }) {
  const count = useStudio((s) => s.frame.components[def.id]?.count ?? 0);
  const selected = useStudio((s) => s.selection.includes(def.id));
  const hidden = useStudio((s) => !!activeOf(s).components[def.id]?.hidden);
  const hovered = useStudio((s) => s.hover === def.id);
  const known = useStudio((s) => s.frame.ready);
  const kids = childrenOf(def.id);
  const none = known && count === 0;
  return (
    <>
      <div role="treeitem" aria-selected={selected} aria-level={depth + 1} className={`layer-row${selected ? ' sel' : ''}${hovered ? ' hov' : ''}${none ? ' dim' : ''}${hidden ? ' hid' : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onMouseEnter={() => setHover(def.id)} onMouseLeave={() => setHover(null)}
        onClick={(e) => { if (e.shiftKey || e.metaKey || e.ctrlKey) toggleSelect(def.id); else select([def.id]); }}>
        <span className="lname">{def.name}</span>
        {none ? <span className="lcount none" title="Not on screen right now">not on screen</span> : known ? <span className="lcount">{count}</span> : null}
        {def.hideable ? (
          <button type="button" className="ibtn small" aria-label={hidden ? `Show ${def.name}` : `Hide ${def.name}`} aria-pressed={hidden}
            onClick={(e) => { e.stopPropagation(); commit((d) => setHidden(d, def.id, !hidden)); }}>
            <Icon name={hidden ? 'eye-off' : 'eye'} size={14} />
          </button>
        ) : null}
        {def.id === 'main' ? (
          <button type="button" className="ibtn small" aria-label="Swap sides: code viewer and control panel" title="Swap sides" onClick={(e) => { e.stopPropagation(); swapSides(); }}>
            <Icon name="swap" size={14} />
          </button>
        ) : null}
      </div>
      {def.id === 'nav' ? <div className="layer-extra" style={{ paddingLeft: 8 + (depth + 1) * 14 }}><TabOrder /></div> : null}
      {kids.map((k) => <Row key={k.id} def={k} depth={depth + 1} />)}
    </>
  );
}

export function Layers() {
  const roots = COMPONENTS.filter((c) => c.parent === null);
  const ready = useStudio((s) => s.frame.ready);
  return (
    <div className="layers" role="tree" aria-label="Layers">
      {!ready ? <p className="empty">Waiting for the app in the canvas…</p> : null}
      {roots.map((r) => <Row key={r.id} def={r} depth={0} />)}
    </div>
  );
}
