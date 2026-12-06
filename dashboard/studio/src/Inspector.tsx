// Schema-driven inspector: only the selected component's properties, states and transition.
import { useMemo } from 'react';
import {
  COMPONENT_BY_ID, EASINGS, PRESS_SCALE_SPEC, PROP_BY_KEY, STATE_PROPS, TRANSITION_DURATION_SPEC, VARIANT_GROUP_BY_ID, checkValue,
  effectiveDesign, tokenGroupOf, type ComponentDef, type DesignConfig, type PropDef, type PropGroup, type ValueSpec,
} from '../../../shared/src/design';
import {
  SOURCE_LABEL, ownValue, scopeOf, setComponentValue, setHidden, setTransition, resetComponent, sourceOf, starterValue, textContrast, themeValue,
  type Scope, type StateScope,
} from './edit';
import { activeOf, commit, endLive, live, openProto, setStateScope, useStudio } from './store';
import { Empty, Icon, Section, Segmented, Switch } from './ui';
import { ValueControl, type Phase } from './ValueControl';

const GROUPS: { id: PropGroup; label: string }[] = [
  { id: 'appearance', label: 'Appearance' }, { id: 'typography', label: 'Typography' }, { id: 'layout', label: 'Layout' },
];
const STATE_LABEL: Record<StateScope, string> = { default: 'Default', hover: 'Hover', pressed: 'Pressed', selected: 'Selected' };

function useDesign(): DesignConfig { return useStudio(activeOf); }

function write(phase: Phase, mut: (d: DesignConfig) => DesignConfig): void {
  if (phase === 'live') live(mut);
  else if (phase === 'end') endLive();
  else commit(mut);
}

export function Inspector() {
  const design = useDesign();
  const selection = useStudio((s) => s.selection);
  const stateScope = useStudio((s) => s.stateScope);
  const eff = useMemo(() => effectiveDesign(design), [design]);

  const defs = selection.map((id) => COMPONENT_BY_ID.get(id)).filter((d): d is ComponentDef => !!d);
  if (defs.length === 0) return <div className="panel-pad"><Empty>Turn on Design Mode, then tap a part of the app (or a row in Layers) to edit it.</Empty></div>;

  const states = (['hover', 'pressed', 'selected'] as const).filter((s) => defs.some((d) => d.states?.includes(s)));
  const scope: Scope = scopeOf(stateScope);
  const title = defs.length === 1 ? defs[0].name : `${defs.length} components`;
  const hideable = defs.filter((d) => d.hideable);
  const groups = [...new Set(defs.map((d) => d.variantGroup).filter((g): g is string => !!g))];

  return (
    <div className="inspector">
      <header className="insp-head">
        <div>
          <h2>{title}</h2>
          {defs.length === 1 && defs[0].description ? <p className="muted">{defs[0].description}</p> : null}
          {defs.length > 1 ? <p className="muted">{defs.map((d) => d.name).join(', ')}. Edits apply to each component that has the property.</p> : null}
        </div>
        <button type="button" className="btn small" onClick={() => defs.forEach((d) => commit((x) => resetComponent(x, d.id)))}>
          <Icon name="reset" size={14} /> Reset component
        </button>
      </header>

      {states.length > 0 ? (
        <Segmented value={stateScope} label="State"
          options={[{ id: 'default' as StateScope, label: 'Default' }, ...states.map((s) => ({ id: s as StateScope, label: STATE_LABEL[s] }))]}
          onChange={setStateScope} />
      ) : null}

      {hideable.length > 0 ? (
        <div className="row inline">
          <Switch label="Visible" on={hideable.every((d) => !design.components[d.id]?.hidden)}
            onChange={(on) => hideable.forEach((d) => commit((x) => setHidden(x, d.id, !on)))}>
            <span className="switch-label">Visible</span>
          </Switch>
        </div>
      ) : null}

      {groups.map((g) => {
        const grp = VARIANT_GROUP_BY_ID.get(g)!;
        const cur = grp.variants.find((v) => v.id === eff.variants[g]);
        return (
          <div className="row inline" key={g}>
            <span className="muted">{grp.name} variant: <strong>{cur?.name ?? '?'}</strong></span>
            <button type="button" className="btn small" onClick={() => openProto(g)}>Compare</button>
          </div>
        );
      })}

      {scope === 'props'
        ? GROUPS.map((g) => <PropGroupSection key={g.id} group={g.id} label={g.label} defs={defs} design={design} tokens={eff.tokens} />)
        : <StateSection scope={scope} defs={defs} design={design} tokens={eff.tokens} />}

      {scope === 'props' ? <InteractionSection defs={defs} design={design} tokens={eff.tokens} /> : null}
    </div>
  );
}

// ------------------------------------------------------------------ rows

interface RowDef { key: string; label: string; spec: ValueSpec }

function PropGroupSection({ group, label, defs, design, tokens }: { group: PropGroup; label: string; defs: ComponentDef[]; design: DesignConfig; tokens: Record<string, string> }) {
  const keys: PropDef[] = [];
  const seen = new Set<string>();
  for (const d of defs) for (const k of d.props) {
    const p = PROP_BY_KEY.get(k);
    if (p && p.group === group && !seen.has(k)) { seen.add(k); keys.push(p); }
  }
  if (!keys.length) return null;
  return (
    <Section title={label}>
      {keys.map((p) => <PropRow key={p.key} row={{ key: p.key, label: p.label, spec: p.spec }} scope="props" defs={defs} design={design} tokens={tokens} />)}
    </Section>
  );
}

function StateSection({ scope, defs, design, tokens }: { scope: Scope; defs: ComponentDef[]; design: DesignConfig; tokens: Record<string, string> }) {
  const rows: RowDef[] = STATE_PROPS.map((k) => { const p = PROP_BY_KEY.get(k)!; return { key: k, label: p.label, spec: p.spec }; });
  if (scope === 'pressed') rows.push({ key: 'scale', label: 'Scale', spec: PRESS_SCALE_SPEC });
  return (
    <Section title={`${STATE_LABEL[scope === 'props' ? 'default' : scope]} state`}>
      {rows.map((r) => <PropRow key={r.key} row={r} scope={scope} defs={defs} design={design} tokens={tokens} />)}
    </Section>
  );
}

function PropRow({ row, scope, defs, design, tokens }: { row: RowDef; scope: Scope; defs: ComponentDef[]; design: DesignConfig; tokens: Record<string, string> }) {
  const targets = defs.filter((d) => (scope === 'props' ? d.props.includes(row.key) : d.states?.includes(scope)));
  if (!targets.length) return null;
  const first = targets[0];
  const own = targets.map((d) => ownValue(design, d.id, scope, row.key));
  const theme = themeValue(design, first.id, scope, row.key);
  const src = sourceOf(design, first.id, scope, row.key);
  const anyOwn = own.some((v) => v !== undefined);
  const starter = starterValue(row.key, scope, tokens, first.id);
  const value = own[0] ?? theme ?? starter;
  const mixed = targets.length > 1 && new Set(targets.map((d) => ownValue(design, d.id, scope, row.key) ?? themeValue(design, d.id, scope, row.key) ?? starter)).size > 1;
  const ratio = row.key === 'color' ? textContrast(design, first.id, scope, value) : null;

  const onChange = (v: string, phase: Phase) => {
    if (phase === 'end') { endLive(); return; }
    if (!checkValue(v, row.spec, tokenGroupOf).ok) return;
    write(phase, (d) => targets.reduce((acc, t) => setComponentValue(acc, t.id, scope, row.key, v), d));
  };
  const reset = () => commit((d) => targets.reduce((acc, t) => setComponentValue(acc, t.id, scope, row.key, null), d));

  return (
    <div className={`row src-${src}`}>
      <div className="rowhead">
        <span className="rowlabel">{row.label}</span>
        {mixed ? <span className="badge">Mixed</span> : null}
        <span className={`badge src ${src}`}>{SOURCE_LABEL[src]}</span>
        <button type="button" className="ibtn small" aria-label={`Reset ${row.label}`} title="Reset to theme / original" disabled={!anyOwn} onClick={reset}><Icon name="reset" size={14} /></button>
      </div>
      <ValueControl spec={row.spec} value={value} tokens={tokens} label={row.label} onChange={onChange} />
      {ratio !== null ? (
        <div className={`contrast ${ratio < 4.5 ? 'fail' : 'pass'}`}>
          Contrast {ratio.toFixed(2)}:1 {ratio < 4.5 ? 'fails AA (needs 4.5)' : 'passes AA'}
        </div>
      ) : null}
    </div>
  );
}

function InteractionSection({ defs, design, tokens }: { defs: ComponentDef[]; design: DesignConfig; tokens: Record<string, string> }) {
  const targets = defs.filter((d) => d.kind === 'control' || d.kind === 'bar' || d.kind === 'container' || d.kind === 'text' || d.kind === 'region');
  if (!targets.length) return null;
  const first = targets[0];
  const own = design.components[first.id]?.transition;
  const themeTr = effectiveDesign(design).components[first.id]?.transition;
  const cur = own ?? themeTr;
  const src = own ? 'design' : themeTr ? 'theme' : 'original';
  const duration = cur?.duration ?? tokens['motion.duration'] ?? '150ms';
  const easing = cur?.easing ?? 'ease-out';
  const setBoth = (dur: string, ease: string, phase: Phase) => {
    if (phase === 'end') { endLive(); return; }
    write(phase, (d) => targets.reduce((acc, t) => setTransition(acc, t.id, { duration: dur, easing: ease }), d));
  };
  return (
    <Section title="Interaction">
      <div className={`row src-${src}`}>
        <div className="rowhead">
          <span className="rowlabel">Transition duration</span>
          <span className={`badge src ${src}`}>{SOURCE_LABEL[src as 'design']}</span>
          <button type="button" className="ibtn small" aria-label="Reset transition" disabled={!own}
            onClick={() => commit((d) => targets.reduce((acc, t) => setTransition(acc, t.id, null), d))}><Icon name="reset" size={14} /></button>
        </div>
        <ValueControl spec={TRANSITION_DURATION_SPEC} value={duration} tokens={tokens} label="Transition duration" onChange={(v, ph) => setBoth(v, easing, ph)} />
      </div>
      <div className={`row src-${src}`}>
        <div className="rowhead"><span className="rowlabel">Transition easing</span></div>
        <ValueControl spec={{ kind: 'easing' }} value={easing in EASINGS ? easing : 'ease-out'} tokens={tokens} label="Transition easing" onChange={(v, ph) => setBoth(duration, v, ph)} />
      </div>
      <p className="muted small">Colour, shadow, opacity and transform transition together. Never <code>transition: all</code>.</p>
    </Section>
  );
}
