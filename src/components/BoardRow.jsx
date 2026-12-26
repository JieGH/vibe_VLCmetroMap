// One row of a board in the Status Colours of ADR-0028 (docs/design/board-colours.md), for flights and trains.
// The caller decides the facts (which role a status has, whether a time is late); the row decides how they look.
import React from 'react';
import { CANCELLED_NAME_STYLE } from '../utils/countdownHeat';
import './BoardRow.css';

const ROW_STYLE = { height: 44, userSelect: 'none', WebkitUserSelect: 'none' };
const LABEL_STYLE = { display: 'inline-block', whiteSpace: 'nowrap', padding: '1px 6px', borderRadius: 6, fontSize: '.72rem', fontWeight: 800, lineHeight: 1.35 };
const text = (role) => `var(--status-${role}-text)`;
const fill = (role) => `var(--status-${role}-fill)`;
// A label of a role: its text on its fill. style is for the few places that need another size.
export const Label = ({ role, style, ...rest }) => <span {...rest} style={{ ...LABEL_STYLE, color: text(role), background: fill(role), ...style }} />;

/**
 * Three cells (ADR-0030): destination, place, time. Line 1 of the destination is node (the identity: a logo, a badge) and name; line 2 is number (quiet plain text), the labels and note (a Service Note).
 * nameProps: when given, the name is a button with these props. place: { text, word }, the number alone on yellow; word is the heading ("Platform"), read by a screen reader but not shown.
 * labels: [{ role, text, hidden }] in reading order; only role 'hurry' is filled, the other roles are coloured text, no role is plain text. hidden words ("On time") stay for a screen reader.
 * time: { big, bigRole, before, flag, first, firstWord, delay, delayRole }. big is the time that matters (a clock, or a countdown with its unit); before sits in front of it (a live mark);
 * flag is "New time"; first is the scheduled time, firstWord its hidden word; delay is "+6 min". The roles are 'change' or 'hurry' (red digits) or none, which is normal text, or quiet text for the delay.
 * past: the whole row goes quiet. cancelled: the name and the time are struck through, the row is not quiet.
 */
export default function BoardRow({ rowKey, open, onToggle, past, cancelled, node, name, nameProps, number, place, labels = [], time, note }) {
  const quiet = 'var(--text-secondary)';
  const ink = past ? quiet : 'var(--text-primary)';
  const timeColour = (role) => (past ? quiet : role === 'hurry' ? fill('hurry') : role ? text(role) : null); // red digits are the fill: its text is for labels on it
  const big = timeColour(time.bigRole) ?? ink;
  const nameStyle = { fontWeight: 600, fontSize: '.98rem', lineHeight: 1.25, color: ink, ...(cancelled && CANCELLED_NAME_STYLE) };
  const shown = labels.filter((l) => !l.hidden);
  return (
    <tr className="station-arrival-row board-row" data-key={rowKey} data-open={open || undefined} onClick={onToggle} style={{ ...ROW_STYLE, cursor: onToggle ? 'pointer' : undefined, ...(open && { background: 'var(--bg-hover)' }) }}>
      <td style={{ padding: '4px 4px 4px 10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={past ? { opacity: 0.6, display: 'block', flexShrink: 0 } : { flexShrink: 0 }}>{node}</span>
          {nameProps ? <button type="button" className="fb-open" style={nameStyle} {...nameProps}>{name}</button> : <span style={{ ...nameStyle, minWidth: 0, overflowWrap: 'anywhere' }}>{name}</span>}
          {labels.filter((l) => l.hidden).map((l, i) => <span key={i} className="visually-hidden">{l.text}</span>)}
        </div>
        {(number || shown.length > 0 || note) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px', marginTop: 2, fontSize: '.78rem', color: quiet }}>
            {number && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{number}</span>}
            {shown.map(({ role, text: word }, i) => (role === 'hurry'
              ? <Label key={i} role="hurry">{word}</Label>
              : <span key={i} style={{ fontWeight: 700, whiteSpace: 'nowrap', color: role ? text(role) : ink }}>{word}</span>))}
            {note && <span>{note}</span>}
          </div>
        )}
      </td>
      <td style={{ padding: '4px 0', textAlign: 'center' }}>
        {place && (
          <Label role={past ? 'past' : 'place'} style={{ minWidth: 32, boxSizing: 'border-box', padding: '2px 4px', fontSize: place.text.length > 2 ? (place.text === 'BUS' ? '.85rem' : '.72rem') : '1.05rem', fontWeight: 700, lineHeight: 1.1 }}>
            {place.word && <span className="visually-hidden">{place.word} </span>}{place.text}
          </Label>
        )}
      </td>
      <td className="station-arrival-due" style={{ padding: '4px 10px 4px 4px', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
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
