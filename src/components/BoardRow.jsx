// One row of a board in the Status Colours of ADR-0028 (docs/design/board-colours.md), for flights and trains.
// The caller decides the facts (which role a status has, whether a time is late); the row decides how they look.
import React from 'react';
import { CANCELLED_NAME_STYLE } from '../utils/countdownHeat';
import './BoardRow.css';

const ROW_STYLE = { borderTop: '1px solid var(--border-color)', height: 44, userSelect: 'none', WebkitUserSelect: 'none' };
const LABEL_STYLE = { display: 'inline-block', whiteSpace: 'nowrap', padding: '1px 6px', borderRadius: 6, fontSize: '.72rem', fontWeight: 800, lineHeight: 1.35 };
const text = (role) => `var(--status-${role}-text)`;
const fill = (role) => `var(--status-${role}-fill)`;
// A label of a role: its text on its fill. style is for the few places that need another size.
export const Label = ({ role, style, ...rest }) => <span {...rest} style={{ ...LABEL_STYLE, color: text(role), background: fill(role), ...style }} />;

/**
 * node: the first column, the identity (a logo, a badge). name: the destination. nameProps: when given, the name is a button with these props.
 * number: the flight or train number. labels: [{ role, text }] in reading order; role 'place', 'go', 'change', 'hurry', 'off', 'past', 'number' or none (plain text). aside: more on the label line (codeshare turn).
 * time: { big, bigRole, before, flag, first, firstWord, delay, delayRole }. big is the time that matters (a clock, or a countdown with its unit); before sits in front of it (a live mark);
 * flag is "New time"; first is the scheduled time, firstWord its hidden word; delay is "+6 min". The roles are 'change' or 'hurry' (red digits) or none, which is normal text, or quiet text for the delay.
 * past: the whole row goes quiet. cancelled: the name and the time are struck through, the row is not quiet. note: a line under the rest (a Service Note).
 */
export default function BoardRow({ rowKey, open, onToggle, past, cancelled, node, name, nameProps, number, labels = [], aside, time, note }) {
  const quiet = 'var(--text-secondary)';
  const ink = past ? quiet : 'var(--text-primary)';
  const roleOf = (r) => (past && r === 'place' ? 'past' : r); // the place label loses its yellow
  const timeColour = (role) => (past ? quiet : role === 'hurry' ? fill('hurry') : role ? text(role) : null); // red digits are the fill: its text is for labels on it
  const big = timeColour(time.bigRole) ?? ink;
  const nameStyle = { fontWeight: 600, fontSize: '.98rem', lineHeight: 1.25, color: ink, ...(cancelled && CANCELLED_NAME_STYLE) };
  return (
    <tr className="station-arrival-row board-row" data-key={rowKey} data-open={open || undefined} onClick={onToggle} style={{ ...ROW_STYLE, cursor: onToggle ? 'pointer' : undefined, ...(open && { background: 'var(--bg-hover)' }) }}>
      <td style={{ padding: '4px 2px 4px 6px', width: 1 }}><span style={past ? { opacity: 0.6, display: 'block' } : undefined}>{node}</span></td>
      <td style={{ padding: '4px 6px 4px 8px', width: '100%', maxWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px' }}>
          {nameProps ? <button type="button" className="fb-open" style={nameStyle} {...nameProps}>{name}</button> : <span style={{ ...nameStyle, overflowWrap: 'anywhere' }}>{name}</span>}
          {number && <Label role={past ? 'past' : 'number'} style={{ fontVariantNumeric: 'tabular-nums' }}>{number}</Label>}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '3px 5px', marginTop: 2, fontSize: '.78rem', color: ink }}>
          {labels.map(({ role, text: word }, i) => (role
            ? <Label key={i} role={roleOf(role)}>{word}</Label>
            : <span key={i} style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{word}</span>))}
          {aside}
        </div>
        {note && <div style={{ fontSize: '.78rem', color: quiet }}>{note}</div>}
      </td>
      <td className="station-arrival-due" style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        <div style={{ fontSize: '1.1rem', fontWeight: 800, color: big, display: 'inline-flex', alignItems: 'center', gap: 5, ...(cancelled && CANCELLED_NAME_STYLE) }}>
          {time.before}
          {time.flag && <span style={{ width: 'min-content', whiteSpace: 'normal', fontSize: '.66rem', lineHeight: 1.05 }}>{time.flag} </span>}
          {time.big}
        </div>
        {(time.first || time.delay) && (
          <div style={{ fontSize: '.78rem', fontWeight: 700, color: quiet }}>
            {time.first && <><span className="visually-hidden">{time.firstWord} </span>{time.first}</>}
            {time.delay && <span style={{ color: timeColour(time.delayRole) ?? quiet, fontWeight: 800 }}> {time.delay}</span>}
          </div>
        )}
      </td>
    </tr>
  );
}
