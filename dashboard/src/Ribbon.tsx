// Tool ribbon: the editor commands in one row under the top bar, always one tap away.
// apple-design: grouped by what they act on (the file | history | the line), the destructive action
// set apart at the far end, feedback on touch-down (shared press tint + scale), 44 px targets,
// labels that fold away to icons when the ribbon is narrow (portrait).
// An attached keyboard reaches every button too (shortcuts.ts); the key is in the tooltip.
import type { ReactNode } from 'react';
import type { EditCommand } from '../../shared/src';
import type { AppState } from './client';
import { EDIT_LABEL, useEditCommand } from './edit';
import { SHORTCUTS, useShortcuts } from './shortcuts';

// Filled icons supplied by the user (Material Symbols Rounded style), drawn in the button's colour.
const Fill = ({ d }: { d: string }) => (
  <svg className="rib-svg" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d={d} /></svg>
);

const ICONS: Record<EditCommand, ReactNode> = {
  save: <Fill d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3H16.18q0.4,0 0.76,0.15t0.64,0.43l2.85,2.85Q20.7,6.7 20.85,7.06T21,7.82V19q0,0.82-0.59,1.41T19,21H5ZM19,7.85L16.15,5H5V19H19V7.85Zm-4.88,9.28Q15,16.25 15,15t-0.88-2.13T12,12T9.88,12.88T9,15t0.88,2.13T12,18t2.13-0.88ZM7,10h7q0.43,0 0.71-0.29T15,9V7q0-0.43-0.29-0.71T14,6H7Q6.58,6 6.29,6.29T6,7V9Q6,9.42 6.29,9.71T7,10ZM5,7.85V19V5V7.85Z" />,
  undo: <Fill d="M8,19q-0.42,0-0.71-0.29Q7,18.43 7,18t0.29-0.71T8,17h6.1q1.57,0 2.74-1T18,13.5T16.84,11T14.1,10H7.8l1.9,1.9q0.28,0.28 0.28,0.7q0,0.42-0.28,0.7T9,13.58q-0.42,0-0.7-0.28L4.7,9.7Q4.55,9.55 4.49,9.38T4.43,9T4.49,8.63T4.7,8.3L8.3,4.7Q8.58,4.42 9,4.42q0.43,0 0.7,0.28Q9.98,4.97 9.98,5.4T9.7,6.1L7.8,8h6.3q2.43,0 4.16,1.57T20,13.5t-1.74,3.93Q16.53,19 14.1,19H8Z" />,
  redo: <Fill d="M16.2,10H9.9q-1.57,0-2.74,1T6,13.5T7.16,16T9.9,17H16q0.43,0 0.71,0.29T17,18t-0.29,0.71T16,19H9.9q-2.42,0-4.16-1.57T4,13.5T5.74,9.57T9.9,8h6.3L14.3,6.1q-0.28-0.27-0.28-0.7T14.3,4.7Q14.58,4.42 15,4.42T15.7,4.7l3.6,3.6q0.15,0.15 0.21,0.33T19.58,9T19.51,9.38T19.3,9.7l-3.6,3.6q-0.28,0.28-0.7,0.28T14.3,13.3t-0.28-0.7t0.28-0.7L16.2,10Z" />,
  outdent: <Fill d="M4,21q-0.42,0-0.71-0.29Q3,20.43 3,20t0.29-0.71T4,19H20q0.43,0 0.71,0.29T21,20t-0.29,0.71T20,21H4Zm8-4q-0.42,0-0.71-0.29Q11,16.43 11,16t0.29-0.71T12,15h8q0.43,0 0.71,0.29T21,16t-0.29,0.71T20,17H12Zm0-4q-0.42,0-0.71-0.29Q11,12.43 11,12t0.29-0.71T12,11h8q0.43,0 0.71,0.29T21,12t-0.29,0.71T20,13H12Zm0-4q-0.42,0-0.71-0.29T11,8q0-0.43 0.29-0.71T12,7h8q0.43,0 0.71,0.29T21,8q0,0.42-0.29,0.71T20,9H12ZM4,5Q3.58,5 3.29,4.71T3,4Q3,3.57 3.29,3.29T4,3H20q0.43,0 0.71,0.29T21,4q0,0.42-0.29,0.71T20,5H4ZM6.15,15.15l-2.8-2.8Q3.2,12.2 3.2,12t0.15-0.35l2.8-2.8Q6.4,8.6 6.7,8.73T7,9.2v5.6q0,0.35-0.3,0.48T6.15,15.15Z" />,
  indent: <Fill d="M4,21q-0.42,0-0.71-0.29Q3,20.43 3,20t0.29-0.71T4,19H20q0.43,0 0.71,0.29T21,20t-0.29,0.71T20,21H4Zm8-4q-0.42,0-0.71-0.29Q11,16.43 11,16t0.29-0.71T12,15h8q0.43,0 0.71,0.29T21,16t-0.29,0.71T20,17H12Zm0-4q-0.42,0-0.71-0.29Q11,12.43 11,12t0.29-0.71T12,11h8q0.43,0 0.71,0.29T21,12t-0.29,0.71T20,13H12Zm0-4q-0.42,0-0.71-0.29T11,8q0-0.43 0.29-0.71T12,7h8q0.43,0 0.71,0.29T21,8q0,0.42-0.29,0.71T20,9H12ZM4,5Q3.58,5 3.29,4.71T3,4Q3,3.57 3.29,3.29T4,3H20q0.43,0 0.71,0.29T21,4q0,0.42-0.29,0.71T20,5H4ZM3.85,15.15Q3.6,15.4 3.3,15.28T3,14.8V9.2Q3,8.85 3.3,8.73T3.85,8.85l2.8,2.8Q6.8,11.8 6.8,12T6.65,12.35l-2.8,2.8Z" />,
  nextField: <Fill d="M20.29,17.71Q20,17.43 20,17V7q0-0.43 0.29-0.71T21,6q0.43,0 0.71,0.29T22,7V17q0,0.43-0.29,0.71T21,18t-0.71-0.29ZM14.18,13H3q-0.42,0-0.71-0.29Q2,12.43 2,12t0.29-0.71T3,11H14.18L11.3,8.1q-0.28-0.28-0.29-0.69T11.3,6.7Q11.58,6.43 12,6.43T12.7,6.7l4.6,4.6q0.15,0.15 0.21,0.33T17.58,12t-0.06,0.38T17.3,12.7l-4.6,4.6q-0.28,0.27-0.69,0.27T11.3,17.3Q11,17 11,16.59q0-0.41 0.3-0.71L14.18,13Z" />,
  deleteLine: <Fill d="M7,21q-0.82,0-1.41-0.59T5,19V6Q4.58,6 4.29,5.71Q4,5.43 4,5T4.29,4.29T5,4H9Q9,3.57 9.29,3.29Q9.58,3 10,3h4q0.43,0 0.71,0.29T15,4h4q0.43,0 0.71,0.29T20,5T19.71,5.71T19,6V19q0,0.82-0.59,1.41T17,21H7ZM17,6H7V19H17V6ZM10.71,16.71Q11,16.43 11,16V9q0-0.43-0.29-0.71T10,8Q9.58,8 9.29,8.29T9,9v7q0,0.43 0.29,0.71Q9.58,17 10,17t0.71-0.29Zm4,0Q15,16.43 15,16V9q0-0.43-0.29-0.71T14,8T13.29,8.29T13,9v7q0,0.43 0.29,0.71T14,17t0.71-0.29ZM7,6V19V6Z" />,
};

/** Always icon-only (well-known symbols); the name stays in aria-label. The rest show a label when wide. */
const ICON_ONLY: ReadonlySet<EditCommand> = new Set<EditCommand>(['save', 'undo', 'redo', 'deleteLine']);

/** Left to right: the file | history | the line ... the destructive action. */
const GROUPS: readonly (readonly EditCommand[])[] = [['save'], ['undo', 'redo'], ['outdent', 'indent', 'nextField']];
const ALL: readonly EditCommand[] = [...GROUPS.flat(), 'deleteLine'];

export function Ribbon({ state }: { state: AppState }) {
  const { ready, busy, status, go } = useEditCommand(state);
  const dirty = !!state.editor?.isDirty;
  useShortcuts(ALL, (cmd) => { if (ready && !busy) void go(cmd as EditCommand); });
  const button = (cmd: EditCommand) => {
    const label = EDIT_LABEL[cmd];
    const unsaved = cmd === 'save' && dirty;
    return (
      <button key={cmd} type="button" className={`rib-btn${ICON_ONLY.has(cmd) ? ' icon-only' : ''}${cmd === 'deleteLine' ? ' danger' : ''}`} data-cmd={cmd}
        disabled={!ready || busy} aria-label={unsaved ? `${label} (unsaved changes)` : label} onClick={() => void go(cmd)}
        title={`${label} (${SHORTCUTS[cmd].label})`} aria-keyshortcuts={SHORTCUTS[cmd].aria}>
        <span className="rib-icon">{ICONS[cmd]}{unsaved && <i className="rib-dot" aria-hidden="true" />}</span>
        {!ICON_ONLY.has(cmd) && <span className="rib-label">{label}</span>}
      </button>
    );
  };
  return (
    <div className="ribbon" role="toolbar" aria-label="Editing tools">
      {GROUPS.map((g, i) => (
        <span key={g.join()} className="rib-group">
          {i > 0 && <span className="rib-sep" aria-hidden="true" />}
          {g.map(button)}
        </span>
      ))}
      <span className="spacer" />
      <span className={`rib-status${status ? ` ${status.tone}` : ''}`} role="status">{status?.text ?? ''}</span>
      {button('deleteLine')}
    </div>
  );
}
