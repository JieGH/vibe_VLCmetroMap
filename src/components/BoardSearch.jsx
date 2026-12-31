// The row of a board's tabs with its search (#305, #473), and the offer of the other list. Used by the Flight Board and the train boards.
import React, { useRef } from 'react';
import { X, Search } from 'lucide-react';
import { useTranslation } from '../i18n';
import './BoardSearch.css';

/** `pill`: the tabs. `block`: the button of the notice block, if the board has one (#542). `label`: what the field searches, its placeholder and accessible name. */
export default function BoardSearch({ pill, block, label, query, onQuery, style }) {
  const { t } = useTranslation();
  const field = useRef(null);
  return (
    <div className="notice-row fb-row" style={style}>
      {pill}
      <label className="fb-find hit-area" data-has-text={query ? '' : undefined}>
        <Search size={20} aria-hidden="true" />
        <input ref={field} type="search" value={query} onChange={(e) => onQuery(e.target.value)} aria-label={label} placeholder={label}
          enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {query && <button type="button" className="fb-clear hit-area" aria-label={t('flights.searchClear')} onClick={() => { onQuery(''); field.current.focus(); }}><X size={18} aria-hidden="true" /></button>}
      </label>
      {block}
    </div>
  );
}

/** `kind`: the list on screen. `n`: the matches in the other one. */
export function OtherMatches({ kind, n, onClick }) {
  const { t } = useTranslation();
  return <button type="button" className="fb-other hit-area" onClick={onClick}>{t('flights.matchesIn', { board: t(`flights.${kind === 'departures' ? 'arrivals' : 'departures'}`), n })}</button>;
}
