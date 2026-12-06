import { VARIANT_GROUPS, VARIANT_GROUP_BY_ID, effectiveDesign } from '../../../shared/src/design';
import { activeOf, closeProto, openProto, savedVariantIndex, applyProtoVariant, useStudio } from './store';
import { Empty, Section } from './ui';

export function Prototypes() {
  const proto = useStudio((s) => s.proto);
  const design = useStudio(activeOf);
  const eff = effectiveDesign(design);
  const group = proto ? VARIANT_GROUP_BY_ID.get(proto.group) : undefined;
  const saved = group ? savedVariantIndex(group.id) : 0;

  return (
    <div className="panel-pad">
      <Section title="Variants">
        <p className="muted small">Each group has genuinely different designs of one piece, all running in the real app. Previewing never changes your saved design.</p>
        <ul className="grouplist">
          {VARIANT_GROUPS.map((g) => {
            const cur = g.variants.find((v) => v.id === eff.variants[g.id]);
            const open = proto?.group === g.id;
            return (
              <li key={g.id}>
                <button type="button" className={`grouprow${open ? ' on' : ''}`} aria-pressed={open} onClick={() => (open ? closeProto() : openProto(g.id))}>
                  <span className="gname">{g.name}</span>
                  <span className="muted small">{cur?.name ?? '?'} · {g.variants.length} variants</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>

      {group && proto ? (
        <Section title={`${group.name}: comparison`}>
          <p className="muted small">Keys 1 to {group.variants.length} or the arrow keys switch variants in the canvas.</p>
          <div className="rowbtns">
            <button type="button" className="btn primary" disabled={proto.index === saved} onClick={applyProtoVariant}>
              {proto.index === saved ? 'In use' : 'Use this variant'}
            </button>
            <button type="button" className="btn" onClick={closeProto}>Close preview</button>
          </div>
          <div className="tablewrap">
            <table className="variants">
              <thead><tr><th>Variant</th><th>Axis</th><th>When it wins</th><th>Cost</th></tr></thead>
              <tbody>
                {group.variants.map((v, i) => (
                  <tr key={v.id} className={i === proto.index ? 'cur' : ''} onClick={() => openProto(group.id, i)}>
                    <th scope="row">{v.name}{i === saved ? <span className="badge">saved</span> : null}</th>
                    <td>{v.axis}</td><td>{v.wins}</td><td>{v.cost}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : <Empty>Open a group to compare its variants in the canvas.</Empty>}
    </div>
  );
}
