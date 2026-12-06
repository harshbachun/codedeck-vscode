import { useMemo } from 'react';
import {
  THEMES, THEME_BY_ID, TOKENS, TOKEN_GROUP_LABELS, checkValue, compositeOver, contrastRatio, effectiveDesign, isHexColor, resolveTokenValue,
  type DesignConfig, type TokenGroup,
} from '../../../shared/src/design';
import { setToken, tokenSource } from './edit';
import { activeOf, commit, endLive, live, useStudio } from './store';
import { Icon, Section } from './ui';
import { ValueControl, type Phase } from './ValueControl';

const GROUP_ORDER: TokenGroup[] = ['color', 'typography', 'spacing', 'radius', 'shadow', 'elevation', 'border', 'material', 'motion', 'layout'];
const SRC_LABEL = { own: 'This design', theme: 'Theme', baseline: 'Original' } as const;

function ThemeCards({ design }: { design: DesignConfig }) {
  return (
    <div className="themecards" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => {
        const tokens = { ...effectiveDesign({ ...design, theme: t.id, tokens: {} }).tokens };
        const c = (k: string) => { const r = resolveTokenValue(tokens[k] ?? '', tokens); return isHexColor(r) ? r : '#000000'; };
        return (
          <button key={t.id} type="button" role="radio" aria-checked={design.theme === t.id} className={`themecard${design.theme === t.id ? ' on' : ''}`}
            onClick={() => commit((d) => ({ ...d, theme: t.id }))}>
            <span className="themeswatch" aria-hidden="true">
              <i style={{ background: c('color.bg') }} /><i style={{ background: compositeOver(c('color.surface'), c('color.bg')) }} /><i style={{ background: c('color.accent') }} /><i style={{ background: c('color.text') }} />
            </span>
            <span className="themename">{t.name}</span>
            <span className="themedesc">{t.description}</span>
          </button>
        );
      })}
    </div>
  );
}

function ContrastChecks({ design }: { design: DesignConfig }) {
  const eff = effectiveDesign(design);
  const solid = (k: string, over = '#000000') => {
    const r = resolveTokenValue(eff.tokens[k] ?? '', eff.tokens);
    return isHexColor(r) ? compositeOver(r, over) : '#000000';
  };
  const bg = solid('color.bg');
  const surface = solid('color.surface', bg);
  const pairs: { label: string; fg: string; bg: string }[] = [
    { label: 'Text on background', fg: solid('color.text', bg), bg },
    { label: 'Secondary text on surface', fg: solid('color.muted', surface), bg: surface },
    { label: 'Text on accent', fg: solid('color.accent-text', solid('color.accent', bg)), bg: solid('color.accent', bg) },
    { label: 'Accent on surface', fg: solid('color.accent', surface), bg: surface },
  ];
  return (
    <Section title="Contrast checks (WCAG AA 4.5)">
      <ul className="checks">
        {pairs.map((p) => {
          const r = contrastRatio(p.fg, p.bg);
          const ok = r >= 4.5;
          return (
            <li key={p.label} className={ok ? 'pass' : 'fail'}>
              <span className="chip" style={{ background: p.bg, color: p.fg }}>Aa</span>
              <span className="grow">{p.label}</span>
              <span className="num">{r.toFixed(2)}:1</span>
              <span className="badge">{ok ? 'AA pass' : 'AA fail'}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function ThemePanel() {
  const design = useStudio(activeOf);
  const eff = useMemo(() => effectiveDesign(design), [design]);
  const theme = THEME_BY_ID.get(design.theme);
  const write = (key: string, v: string, phase: Phase, spec: (typeof TOKENS)[number]['spec']) => {
    if (phase === 'end') { endLive(); return; }
    if (!checkValue(v, spec).ok) return;
    if (phase === 'live') live((d) => setToken(d, key, v)); else commit((d) => setToken(d, key, v));
  };
  return (
    <div className="panel-pad">
      <Section title="Theme"><ThemeCards design={design} />{theme ? <p className="muted small">Your own token and component overrides stay when you change theme.</p> : null}</Section>
      <ContrastChecks design={design} />
      {GROUP_ORDER.map((g) => {
        const tokens = TOKENS.filter((t) => t.group === g);
        const own = tokens.filter((t) => design.tokens[t.key] !== undefined).length;
        return (
          <details className="tokengroup" key={g}>
            <summary><span>{TOKEN_GROUP_LABELS[g]}</span>{own ? <span className="badge src design">{own} changed</span> : null}</summary>
            {tokens.map((t) => {
              const src = tokenSource(design, t.key);
              return (
                <div className={`row src-${src}`} key={t.key}>
                  <div className="rowhead">
                    <span className="rowlabel">{t.label}</span>
                    <span className={`badge src ${src === 'own' ? 'design' : src === 'theme' ? 'theme' : 'original'}`}>{SRC_LABEL[src]}</span>
                    <button type="button" className="ibtn small" aria-label={`Reset ${t.label}`} disabled={src !== 'own'} onClick={() => commit((d) => setToken(d, t.key, null))}><Icon name="reset" size={14} /></button>
                  </div>
                  <ValueControl spec={t.spec} value={eff.tokens[t.key] ?? t.baseline} tokens={eff.tokens} label={t.label} onChange={(v, ph) => write(t.key, v, ph, t.spec)} />
                  {t.hint ? <div className="msg">{t.hint}</div> : null}
                </div>
              );
            })}
          </details>
        );
      })}
    </div>
  );
}
