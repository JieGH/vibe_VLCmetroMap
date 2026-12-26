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

// A name may break after a slash.
const breakable = (name) => name.split(/(?<=\/)/).map((part, i) => <React.Fragment key={i}>{i > 0 && <wbr />}{part}</React.Fragment>);

/**
 * Three cells (ADR-0030): destination, place, time. Line 1 of the destination is node (the identity: a logo, a badge) and name; line 2 is number (quiet plain text), the labels and note (a Service Note).
 * fullName: the long spelling when name is a short one; a screen reader hears it instead.
 * nameProps: when given, the name is a button with these props. place: { text, word }, the number (with its sector, "3C") alone on yellow; word is the heading ("Platform"), read by a screen reader but not shown.
 * labels: [{ role, text, hidden }] in reading order; only role 'hurry' is filled, the other roles are coloured text, no role is plain text. hidden words ("On time") stay for a screen reader.
 * time: { before, big, bigWord, below, belowRole, belowWord }. Line 1 is the scheduled clock (big) in normal text, with the live mark (before) in front of it; bigWord is its hidden word ("Scheduled").
 * Line 2 is below (the new time, a countdown, or "Arriving"), or nothing; belowWord is its hidden word ("Expected"). belowRole is 'change' (orange) or 'hurry' (red digits); none is quiet text.
 * past: the whole row goes quiet. cancelled: the name and the time are struck through, the row is not quiet.
 */
export default function BoardRow({ rowKey, open, onToggle, past, cancelled, node, name, fullName, nameProps, number, place, labels = [], time, note }) {
  const quiet = 'var(--text-secondary)';
  const ink = past ? quiet : 'var(--text-primary)';
  const belowColour = past ? quiet : time.belowRole === 'hurry' ? fill('hurry') : time.belowRole ? text(time.belowRole) : quiet; // red digits are the fill: its text is for labels on it
  const nameStyle = { fontWeight: 600, fontSize: '.98rem', lineHeight: 1.25, color: ink, flex: '1 1 auto', width: 'min-content', minWidth: 0, overflowWrap: 'break-word', ...(cancelled && CANCELLED_NAME_STYLE) }; // as wide as its longest word, then it grows: a word that does not fit beside the badge goes below it, not in two
  const shownName = fullName && fullName !== name ? <><span aria-hidden="true">{breakable(name)}</span><span className="visually-hidden">{fullName}</span></> : breakable(name);
  const shown = labels.filter((l) => !l.hidden);
  return (
    <tr className="station-arrival-row board-row" data-key={rowKey} data-open={open || undefined} onClick={onToggle} style={{ ...ROW_STYLE, cursor: onToggle ? 'pointer' : undefined, ...(open && { background: 'var(--bg-hover)' }) }}>
      <td style={{ padding: '4px 0 4px 10px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px' }}>
          <span style={past ? { opacity: 0.6, display: 'block', flexShrink: 0 } : { flexShrink: 0 }}>{node}</span>
          {nameProps ? <button type="button" className="fb-open" style={nameStyle} {...nameProps}>{shownName}</button> : <span style={nameStyle}>{shownName}</span>}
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
          <Label role={past ? 'past' : 'place'} style={{ minWidth: 32, boxSizing: 'border-box', padding: '2px 4px', fontSize: place.text.length > 3 ? '.72rem' : place.text.length > 2 ? '.85rem' : '1.05rem', fontWeight: 700, lineHeight: 1.1 }}>
            {place.word && <span className="visually-hidden">{place.word} </span>}{place.text}
          </Label>
        )}
      </td>
      <td className="station-arrival-due" style={{ padding: '4px 10px 4px 0', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        <div style={{ fontSize: '1.05rem', fontWeight: 700, lineHeight: 1.2, color: ink, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 5, ...(cancelled && CANCELLED_NAME_STYLE) }}>
          {time.before}
          {time.bigWord && <span className="visually-hidden">{time.bigWord} </span>}
          {time.big}
        </div>
        {time.below && (
          <div style={{ fontSize: '.88rem', fontWeight: 700, lineHeight: 1.2, color: belowColour, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 5 }}>
            {time.belowWord && <span className="visually-hidden">{time.belowWord} </span>}
            {time.below}
          </div>
        )}
      </td>
    </tr>
  );
}
