// Our mode marks, one source for the sheet headers and the journey text (#176).
// Extra props (className, data-testid, aria-label, title, onClick) pass to the root element.
import React from 'react';
import { Plane } from 'lucide-react';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { CERCANIAS_RED } from '../utils/renfeMapLayers';
import { TRAIN_PATH, TRAIN_VIEWBOX } from '../utils/renfeTrainShape';

/** Red circle with the italic "m". `size` is the diameter in px; `fontSize` overrides the derived letter size. */
export const MetroMark = ({ size = 14, fontSize, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size, minWidth: size, borderRadius: '50%',
      background: '#E2001A', color: '#FFFFFF', boxShadow: 'none', flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <span style={{ fontSize: fontSize ?? size * 0.62, fontWeight: 900, fontStyle: 'italic', fontFamily: 'var(--font-ui)', lineHeight: 1, transform: 'translate(-0.5px, -0.5px)', userSelect: 'none' }}>m</span>
  </span>
);

/** Red "EMT" tag, twice as wide as `size` (its height in px). */
export const EmtMark = ({ size = 14, fontSize, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size * 2, height: size, minWidth: size * 2, borderRadius: size > 16 ? 4 : 3,
      background: '#D62828', color: '#FFFFFF', boxShadow: 'none', flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <span style={{ fontSize: fontSize ?? size * 0.5, fontWeight: 800, letterSpacing: '0.04em', lineHeight: 1, fontFamily: 'var(--font-ui)', userSelect: 'none' }}>EMT</span>
  </span>
);

/** White rounded square with a thin Cercanias red edge and the red front-view train, as the station icon on the map (#281). `size` is the side in px. */
export const RenfeMark = ({ size = 14, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size, minWidth: size, borderRadius: size * 0.25,
      background: '#FFFFFF', boxShadow: `inset 0 0 0 ${size > 20 ? 1.5 : 1}px ${CERCANIAS_RED}`, flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <svg width={size * 0.75} height={size * 0.75} viewBox={`0 0 ${TRAIN_VIEWBOX} ${TRAIN_VIEWBOX}`} aria-hidden="true">
      <path d={TRAIN_PATH} fill={CERCANIAS_RED} fillRule="evenodd" />
    </svg>
  </span>
);

// The two big stations as line drawings in the text colour, like the plane beside them in the top bar, which has no colour beside the app's own logo.
const landmark = (paths) => ({ size = 20, ...rest }) => (
  <svg {...rest} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d={paths} />
  </svg>
);
/** Estació del Nord: two towers and the arch between them. */
export const NordMark = landmark('M2 21h20M3 21V8l2-3 2 3v13M17 21V8l2-3 2 3v13M7 11a5 5 0 0 1 10 0M10 21v-5a2 2 0 0 1 4 0v5');
/** Joaquín Sorolla: the wave of its roof on columns. */
export const SorollaMark = landmark('M2 21h20M2 9c4-4 7-4 10-2s6 2 10-1M5 9v12M12 9v12M19 9v12');

/** The plane of the airport in the colours of its map marker (.airport-marker), in the box of RenfeMark. `size` is the side in px. */
export const AirportMark = ({ size = 14, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size, minWidth: size, borderRadius: size * 0.25,
      background: '#ffb224', color: '#111', flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <Plane size={size * 0.6} aria-hidden="true" />
  </span>
);

/** Yellow "MetroBus" tag: the EmtMark box with dark text, one box and size scale. */
export const MetrobusMark = ({ size = 14, fontSize, style, ...rest }) => (
  <span
    {...rest}
    style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size * 2, height: size, minWidth: size * 2, borderRadius: size > 16 ? 4 : 3,
      background: METROBUS_COLOR, color: '#1a1a1a', boxShadow: 'none', flexShrink: 0, verticalAlign: 'middle', ...style,
    }}
  >
    <span style={{ fontSize: fontSize ?? size * 0.5, fontWeight: 800, letterSpacing: '0.04em', lineHeight: 1, fontFamily: 'var(--font-ui)', userSelect: 'none' }}>MB</span>
  </span>
);

/** The walking figure, for everything on foot. `size` is its height in px; it takes the text colour. */
export const WalkMark = ({ size = 14, style, ...rest }) => (
  <svg data-testid="walk-mark" {...rest} height={size} width={size * (735 / 1236)} viewBox="0 0 735 1236" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0, ...style }}>
    <path d="M415 0A105 105 0 1 1 415 210A105 105 0 1 1 415 0ZM310 260C335 240 357 230 385 230C424 230 452 251 478 287C507 365 547 463 571 483C600 506 658 543 717 580C730 589 737 608 734 626C729 659 695 669 677 660C617 625 527 572 509 548C494 529 478 500 460 465L416 663C473 725 587 852 601 882C619 920 638 1041 655 1174C658 1212 623 1236 581 1236C543 1236 520 1214 516 1186C500 1089 479 968 465 943C452 921 380 845 316 781C305 841 290 922 281 947C267 985 199 1096 129 1205C114 1231 64 1237 38 1223C6 1204 -13 1173 11 1133L151 903C168 872 216 633 255 427C225 443 189 468 179 488C168 511 156 586 146 663C141 683 114 698 85 691C62 686 53 670 57 648C75 536 93 440 107 420C124 399 209 334 310 260Z" />
  </svg>
);
