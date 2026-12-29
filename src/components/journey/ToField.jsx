// The editable "To" of the journey list (#177): local Metro / EMT matches at once, CartoCiudad addresses once they arrive.
// The geocoder is only called while the field is open and holds 3+ characters (ADR-0015).
import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, Landmark } from 'lucide-react';
import gtfsData from '../../data/gtfs_expanded.json';
import { getAllBusStops } from '../../data/emtData';
import { buildSearchResults } from '../../utils/searchResults';
import { searchAddresses } from '../../services/geocoder';
import { useLandmarks, searchLandmarks } from '../../utils/landmarks';
import { cleanSearchText, searchFuzzy } from '../../utils/fuzzySearch';
import { useTranslation } from '../../i18n';
import { ResultOption } from '../SearchBar';
import { useNoResultsReport } from '../../utils/useNoResultsReport';
import { renfeRouteOn } from '../../utils/renfeRouteSwitch';
import { renfeServedStations } from '../../utils/renfeStationsNear';
import { MetroMark, EmtMark, RenfeMark } from '../ModeMarks';
import { quiet, CARD_BG } from './journeyStyles';

const stations = gtfsData.features.filter((f) => f.geometry.type === 'Point');
const MIN_CHARS = 3;
const DEBOUNCE_MS = 300;
const LOCAL_CAP = 3; // per kind, places included
const title = { fontSize: '0.88rem', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const sub = { fontSize: '0.7rem', color: 'var(--text-secondary)' };

export default function ToField({ destination, onPick }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState(null); // null = closed
  const [hl, setHl] = useState(-1);
  const [addr, setAddr] = useState({ q: '', status: 'idle', places: [] });
  const q = (query ?? '').trim();

  const landmarks = useLandmarks(query !== null);
  const local = useMemo(() => {
    if (!q) return { st: [], renfe: [], stops: [], places: [] };
    const r = buildSearchResults({ query: q, lines: [], busLines: [], stations, busStops: getAllBusStops() });
    const renfe = renfeRouteOn() ? searchFuzzy(renfeServedStations(), q, (s) => s.name).slice(0, LOCAL_CAP) : [];
    return { st: r.filteredStations.slice(0, LOCAL_CAP), renfe, stops: r.filteredBusStops.slice(0, LOCAL_CAP), places: searchLandmarks(landmarks, q, LOCAL_CAP) };
  }, [q, landmarks]);

  useEffect(() => {
    if (query === null || q.length < MIN_CHARS) return undefined;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      searchAddresses(q, { signal: ac.signal })
        .then((places) => setAddr({ q, status: 'ok', places }))
        .catch((e) => { if (e?.name !== 'AbortError') setAddr({ q, status: 'error', places: [] }); });
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [q, query === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (place) => { setQuery(null); setHl(-1); onPick(place); };
  const wantsAddr = query !== null && q.length >= MIN_CHARS;
  const addrState = addr.q === q ? addr.status : 'pending';
  const placeNames = new Set(local.places.map((r) => cleanSearchText(r.place.name)));
  const places = (addr.q === q ? addr.places : []).filter((p) => !placeNames.has(cleanSearchText(p.name)));

  const rows = [
    ...local.st.map((s) => ({ key: `s-${s.properties.stop_id}`, place: { kind: 'station', id: s.properties.stop_id, name: s.properties.name, coordinates: s.geometry.coordinates }, mark: <MetroMark size={16} />, sub: t('searchBar.stationLines', { lines: (s.properties.lines || []).join(', ') }) })),
    ...local.renfe.map((s) => ({ key: `r-${s.id}`, place: { kind: 'station', network: 'renfe', id: s.id, name: s.name, coordinates: [s.lon, s.lat] }, mark: <RenfeMark size={16} />, sub: t('searchBar.stationLines', { lines: s.lines.join(', ') }) })),
    ...local.stops.map((s) => ({ key: `b-${s.stopCode}`, place: { kind: 'busStop', id: s.stopCode, name: s.stopName, coordinates: s.coordinates }, mark: <EmtMark size={14} />, sub: t('bus.stopResult', { code: s.stopCode, lines: (s.lines || []).join(', ') }) })),
    ...local.places.map((r, i) => ({ key: `p-${i}`, place: r.place, mark: <Landmark size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />, sub: t(`searchBar.placeCategory.${r.category}`) })),
    ...places.map((p, i) => ({ key: `a-${i}`, place: p, mark: <MapPin size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} /> })),
  ];

  // A second search (ADR-0029): empty only when the addresses answered, and the places file is in.
  useNoResultsReport(q, rows.length > 0 ? 'results' : wantsAddr && addrState === 'ok' && landmarks.length > 0 ? 'empty' : 'waiting');

  const listOpen = query !== null && rows.length + (wantsAddr ? 1 : 0) > 0;

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setQuery(null); e.currentTarget.blur(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(h + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && rows[hl]) pick(rows[hl].place);
  };

  return (
    <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <input
        type="text"
        data-testid="to-field"
        data-list-open={listOpen} // Android Back closes the list first (App.jsx)
        aria-label={t('journey.toField')}
        placeholder={t('journey.toField')}
        value={query ?? destination.name}
        onFocus={(e) => { setQuery(''); e.target.select?.(); }}
        onChange={(e) => { setQuery(e.target.value); setHl(-1); }}
        onBlur={() => setQuery(null)}
        onKeyDown={onKeyDown}
        style={{ width: '100%', boxSizing: 'border-box', padding: '6px 14px', borderRadius: 'var(--radius-control)', border: `1px solid ${query !== null ? 'var(--accent-ui)' : 'var(--border-color)'}`, outline: 'none', background: CARD_BG, color: 'var(--text-primary)', font: 'inherit', fontWeight: 700, fontSize: '.85rem' }}
      />
      {listOpen && (
        <div role="listbox" onMouseDown={(e) => e.preventDefault()} style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 4, zIndex: 5, background: 'var(--bg-panel-solid)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius)', padding: '4px 0', maxHeight: 280, overflowY: 'auto', boxShadow: '0 4px 14px rgba(0,0,0,.3)' }}>
          {rows.map((r, i) => (
            <ResultOption key={r.key} idx={i} highlighted={hl === i} onPick={() => pick(r.place)} onHover={setHl}>
              <span style={{ width: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{r.mark}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={title}>{r.place.name}</div>
                {r.sub && <div style={sub}>{r.sub}</div>}
              </div>
            </ResultOption>
          ))}
          {wantsAddr && addrState === 'pending' && <div role="status" style={{ ...quiet, padding: '6px 14px' }}>{t('journey.searchingAddresses')}</div>}
          {wantsAddr && addrState === 'error' && <div role="status" style={{ ...quiet, padding: '6px 14px' }}>{t('journey.addressesUnavailable')}</div>}
        </div>
      )}
    </div>
  );
}
