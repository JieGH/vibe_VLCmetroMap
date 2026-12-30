import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { Search, X, MapPin, Navigation, Landmark, Signpost } from 'lucide-react';
import metroData from '../data/metro_lines.json';
import gtfsData from '../data/gtfs_expanded.json';
import { buildSearchResults, selectResult, groupOrder } from '../utils/searchResults';
import { useTranslation } from '../i18n';
import { COMMON_STOPS, resolveCommonStops } from '../utils/commonStops';
import { lineColor } from '../utils/lineColor';
import { getRealBusLines, getAllBusStops } from '../data/emtData';
import BusBadge from './BusBadge';
import { busNetworkOf } from '../services/journeyPlanner/legMode';
import { MetroMark, EmtMark, RenfeMark, MetrobusMark } from './ModeMarks';
import { useMetrobus } from '../data/useMetrobus';
import { mergeMetrobusStops, metrobusSearchLines } from '../data/metrobusData';
import popular from '../data/popular_places.json';
import { useLandmarks, searchLandmarks } from '../utils/landmarks';
import { cleanSearchText, searchFuzzy } from '../utils/fuzzySearch';
import { renfeRouteOn } from '../utils/renfeRouteSwitch';
import { renfeServedStations } from '../utils/renfeStationsNear';
import { searchAddresses } from '../services/geocoder';
import WaveDots from './WaveDots';
import { buildAddressPing } from '../utils/centrePin';
import { nearestFeature } from '../utils/geoUtils';
import { reportUsage } from '../utils/telemetry';
import { useNoResultsReport } from '../utils/useNoResultsReport';

const ADDRESS_MIN_CHARS = 3;
const ADDRESS_DEBOUNCE_MS = 300;
const PLACE_CAP = 4;
const RENFE_CAP = 4;

// Dropdown fit: it reaches the viewport bottom minus this margin (and the safe-area inset). The gap is the space under the
// bar's outer edge; the lists are placed 1px further because they anchor to the bar's padding box, inside its 1px border.
const BOTTOM_MARGIN = 12;
const DROPDOWN_GAP = 8;

// gtfs_expanded.json is the canonical station set for the whole network; the
// handful of points in metro_lines.json are a much older subset.
const stations = gtfsData.features.filter(f => f.geometry.type === 'Point');
const lines    = metroData.features.filter(f => f.geometry.type === 'LineString');

// One selectable row in the results list: shared option wiring and look, the content is the caller's.
export const ResultOption = ({ idx, highlighted, onPick, onHover, children }) => (
  <div
    id={`search-bar-option-${idx}`}
    className="search-bar-option"
    role="option"
    aria-selected={highlighted}
    onClick={onPick}
    onMouseEnter={() => onHover(idx)}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      minHeight: 44,
      padding: '8px 14px',
      cursor: 'pointer',
      background: highlighted ? 'var(--bg-hover)' : 'transparent',
      transition: 'background 0.1s',
    }}
  >
    {children}
  </div>
);

// Using the search: its first character, or a pick from the suggestions shown before one. Once per Session; no text is sent.
const openSearch = () => reportUsage('feature_open', { feature: 'search' });

const SearchBar = ({
  onSelectStation,
  onSelectLine,
  selectedStation,
  onSelectBusLine,
  onSelectBusStop,
  onSelectRenfeStation,
  autoFocus = false,
  onClose,
}) => {
  const { t } = useTranslation();
  const [query,       setQuery]       = useState('');
  const [isOpen,      setIsOpen]      = useState(Boolean(autoFocus));
  const [highlighted, setHighlighted] = useState(-1);
  const dropdownRef = useRef(null);
  const inputRef    = useRef(null);
  const [addr, setAddr] = useState({ q: '', places: [] });
  const probeRef = useRef(null);
  const [avail, setAvail] = useState(null);

  // Space from the field's bottom edge to the viewport bottom, kept up to date on resize and rotation.
  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const measure = () => {
      if (!dropdownRef.current) return;
      const inset = probeRef.current?.getBoundingClientRect().height || 0;
      const bar = dropdownRef.current.closest('.search-bar-container') || dropdownRef.current;
      const top = bar.getBoundingClientRect().bottom + DROPDOWN_GAP;
      // On iOS innerHeight ignores the on-screen keyboard; the visual viewport does not.
      const vv = window.visualViewport;
      const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      setAvail(Math.max(0, bottom - top - BOTTOM_MARGIN - inset));
    };
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('scroll', measure);
    };
  }, [isOpen]);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
      setIsOpen(true);
    }
  }, [autoFocus]);

  // Filtered results with Valencian accent-insensitive fuzzy search; bus stops only when the host can open them.
  const metrobus = useMetrobus(isOpen);
  const busLines = useMemo(
    () => (metrobus ? [...getRealBusLines(), ...metrobusSearchLines(metrobus.lines)] : getRealBusLines()),
    [metrobus],
  );
  const busStops = useMemo(
    () => (onSelectBusStop ? mergeMetrobusStops(getAllBusStops(), metrobus?.split) : []),
    [metrobus, onSelectBusStop],
  );
  const found = buildSearchResults({ query, lines, busLines, stations, busStops });

  // Addresses (CartoCiudad, ADR-0015): debounced, a superseded request is aborted; a failure shows nothing extra.
  const addrQ = query.trim();
  useEffect(() => {
    if (!isOpen || addrQ.length < ADDRESS_MIN_CHARS || !onSelectStation) return undefined;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return undefined;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      searchAddresses(addrQ, { signal: ac.signal })
        .then((places) => setAddr({ q: addrQ, places }))
        .catch((e) => { if (e?.name !== 'AbortError') setAddr({ q: addrQ, places: [], failed: true }); }); // a failure ends the wait, showing nothing
    }, ADDRESS_DEBOUNCE_MS);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [addrQ, isOpen, onSelectStation]);
  const wantsAddresses = isOpen && addrQ.length >= ADDRESS_MIN_CHARS && Boolean(onSelectStation)
    && !(typeof navigator !== 'undefined' && navigator.onLine === false);
  const addressItems = wantsAddresses && addr.q === addrQ ? addr.places : [];
  const addressesPending = wantsAddresses && addr.q !== addrQ; // the debounce plus CartoCiudad take a moment: show the wave
  // Places (OSM landmarks, local) are picked like addresses, so they need the same handler.
  const landmarks = useLandmarks(isOpen && Boolean(onSelectStation));
  const renfeRows = onSelectRenfeStation && renfeRouteOn() ? searchFuzzy(renfeServedStations(), query, st => st.name).slice(0, RENFE_CAP) : [];
  const renfeNames = new Set(renfeRows.map(st => cleanSearchText(st.name)));
  const placeRows = (onSelectStation ? searchLandmarks(landmarks, query, PLACE_CAP) : []).filter(r => !renfeNames.has(cleanSearchText(r.place.name)));
  const placeNames = new Set(placeRows.map(r => cleanSearchText(r.place.name)));
  const addressRows = addressItems.filter(a => !placeNames.has(cleanSearchText(a.name)));
  const groups = {
    station: found.filteredStations, renfe: renfeRows, place: placeRows, address: addressRows,
    line: found.filteredLines, busLine: found.filteredBusLines, busStop: found.filteredBusStops,
  };
  const order = groupOrder(query);
  const items = order.flatMap(k => groups[k].map(data => ({ type: k, data })));

  // A failed address lookup or a data file that did not load is no finding.
  const answered = wantsAddresses && addr.q === addrQ && !addr.failed && Boolean(metrobus) && landmarks.length > 0;
  useNoResultsReport(addrQ, items.length > 0 ? 'results' : answered ? 'empty' : 'waiting');
  // The line under an empty list: only once every source has answered; the lookup message when addresses could not be asked.
  const lookupDown = addrQ.length >= ADDRESS_MIN_CHARS && Boolean(onSelectStation) && (!wantsAddresses || Boolean(addr.failed));
  const settled = Boolean(addrQ) && !addressesPending && Boolean(metrobus) && (landmarks.length > 0 || !onSelectStation);
  const showEmpty = isOpen && items.length === 0 && settled;

  // Close on outside click or touch
  useEffect(() => {
    const handler = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
        setHighlighted(-1);
        inputRef.current?.blur();
        if (typeof window !== 'undefined') {
          window.scrollTo(0, 0);
          document.body.scrollTop = 0;
        }
      }
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, []);

  const selectedStationNameRef = useRef('');

  // Sync search input if station focus was dismissed from outside (e.g. StationPanel close button)
  useEffect(() => {
    if (selectedStation && selectedStation.properties?.name) {
      selectedStationNameRef.current = selectedStation.properties.label || selectedStation.properties.name;
    } else if (!selectedStation && selectedStationNameRef.current) {
      if (query.trim() === selectedStationNameRef.current) {
        setQuery('');
      }
      selectedStationNameRef.current = '';
    }
  }, [selectedStation, query]);

  // What every pick does once its own callback has run: close the list, drop focus, reset the page, close the overlay.
  const finishSelection = useCallback(() => {
    setIsOpen(false);
    setHighlighted(-1);
    inputRef.current?.blur();
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
      document.body.scrollTop = 0;
    }
    if (onClose) onClose();
  }, [onClose]);

  const handleSelectStation = useCallback((station) => {
    selectedStationNameRef.current = station.properties.name;
    onSelectStation(station);
    setQuery(station.properties.name);
    finishSelection();
  }, [onSelectStation, finishSelection]);

  const handleSelectLine = useCallback((line) => {
    onSelectLine(line.properties.line);
    setQuery(t('searchBar.linePrefix', { line: line.properties.line }));
    finishSelection();
  }, [onSelectLine, t, finishSelection]);

  const handleSelectBusLine = useCallback((busLine) => {
    if (onSelectBusLine) onSelectBusLine(busLine);
    setQuery(t('bus.searchQuery', { line: busLine.id, name: busLine.name }));
    finishSelection();
  }, [onSelectBusLine, finishSelection]);

  const handleSelectBusStop = useCallback((stop) => {
    onSelectBusStop(stop);
    setQuery(stop.stopName);
    finishSelection();
  }, [onSelectBusStop, finishSelection]);

  const handleSelectRenfe = useCallback((station) => {
    onSelectRenfeStation(station);
    setQuery(station.name);
    finishSelection();
  }, [onSelectRenfeStation, finishSelection]);

  // The same ping a map tap drops, carrying the address as its label.
  const handleSelectAddress = useCallback((place) => {
    const near = nearestFeature(stations, place.coordinates)?.feature || null;
    const { station, userLocation } = buildAddressPing(place, Date.now(), near);
    selectedStationNameRef.current = place.name;
    onSelectStation(station, { userLocation });
    setQuery(place.name);
    finishSelection();
  }, [onSelectStation, finishSelection]);

  // Empties the text and shows the suggestions again; what is selected behind the overlay stays selected.
  const handleClear = () => {
    setQuery('');
    setIsOpen(true);
    setHighlighted(-1);
    inputRef.current?.focus();
  };

  const choose = (item) => selectResult(item, {
    station: handleSelectStation,
    renfe: handleSelectRenfe,
    busLine: handleSelectBusLine,
    busStop: handleSelectBusStop,
    line: handleSelectLine,
    address: handleSelectAddress,
    place: ({ place }) => handleSelectAddress(place),
  });

  const moveHighlight = (next) => {
    setHighlighted(next);
    document.getElementById(`search-bar-option-${next}`)?.scrollIntoView?.({ block: 'nearest' });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      setHighlighted(-1);
      inputRef.current?.blur();
      if (typeof window !== 'undefined') {
        window.scrollTo(0, 0);
        document.body.scrollTop = 0;
      }
      if (onClose) onClose();
      return;
    }
    if (!isOpen || items.length === 0) {
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(Math.min(highlighted + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(Math.max(highlighted - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(items[highlighted >= 0 && highlighted < items.length ? highlighted : 0]);
    }
  };

  // One look for every row: a mark, a name that wraps to two lines, an optional second line.
  const slot = (node) => <span style={{ width: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{node}</span>;
  const quietIcon = (Icon) => slot(<Icon size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />);
  const VIEWS = {
    station: (st) => ({ key: `st-${st.properties.name}`, mark: slot(<MetroMark size={16} />), name: st.properties.name, sub: t('searchBar.stationLines', { lines: (st.properties.lines || []).join(', ') }), end: <Navigation size={12} color="var(--text-secondary)" style={{ flexShrink: 0 }} /> }),
    renfe: (st) => ({ key: `renfe-${st.id}`, mark: slot(<RenfeMark size={16} />), name: st.name, sub: t('searchBar.stationLines', { lines: st.lines.join(', ') }) }),
    place: (r) => ({ key: `place-${r.place.name}-${r.place.coordinates}`, mark: quietIcon(Landmark), name: r.place.name, sub: t(`searchBar.placeCategory.${r.category}`) }),
    address: (a) => ({ key: `addr-${a.name}-${a.coordinates}`, mark: quietIcon(MapPin), name: a.name }),
    line: (l) => ({
      key: `line-${l.properties.line}`,
      mark: (
        <div style={{ width: 22, height: 22, borderRadius: '50%', background: l.properties.color, color: '#fff', fontWeight: 800, fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {l.properties.line}
        </div>
      ),
      name: l.properties.name,
    }),
    busLine: (b) => ({
      key: `bus-${b.network || 'emt'}-${b.id}`,
      mark: <BusBadge line={b.id} color={b.color} type={b.type} network={busNetworkOf(b)} size="sm" />,
      name: b.name,
      weight: 600,
      sub: b.network === 'metrobus' ? 'MetroBus' : `EMT València · ${t('journey.stops', { n: b.stops.length })}`,
    }),
    busStop: (s) => ({
      key: `stop-${s.network || 'emt'}-${s.stopCode}`,
      mark: slot(s.network === 'metrobus' ? <MetrobusMark size={12} /> : <EmtMark size={14} />),
      name: s.stopName,
      sub: t('bus.stopResult', { code: s.stopCode, lines: (s.lines || []).join(', ') }),
    }),
  };
  const HEADINGS = { station: 'searchBar.stations', renfe: 'searchBar.renfeStations', place: 'searchBar.places', address: 'searchBar.addresses', line: 'searchBar.lines', busLine: 'bus.valenciaLines', busStop: 'bus.busStops' };
  const shownTypes = order.filter(k => groups[k].length > 0);
  let itemIdx = 0; // follows the render order, so the keyboard walks the list as it is drawn

  return (
    <div ref={dropdownRef} className="search-bar" style={{ width: '100%' }}>
      <div ref={probeRef} aria-hidden="true" style={{ position: 'absolute', width: 0, height: 'env(safe-area-inset-bottom)', visibility: 'hidden', pointerEvents: 'none' }} />
      {/* Input row */}
      <div style={{ display: 'flex', alignItems: 'center', width: '100%', gap: '8px' }}>
        <Search size={18} color="var(--text-secondary)" className="search-bar-icon" aria-hidden="true" style={{ flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="text"
          className="search-bar-input"
          role="combobox"
          enterKeyHint="search"
          aria-expanded={isOpen && items.length > 0}
          aria-controls="search-bar-listbox"
          aria-autocomplete="list"
          aria-activedescendant={isOpen && highlighted >= 0 ? `search-bar-option-${highlighted}` : undefined}
          autoComplete="off"
          value={query}
          onChange={e => {
            const val = e.target.value;
            if (val.trim() && !query.trim()) openSearch();
            setQuery(val);
            setIsOpen(true);
            setHighlighted(-1);
            document.getElementById('search-bar-listbox')?.scrollTo?.(0, 0); // a new search starts at its first row
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => {
            if (typeof window !== 'undefined') {
              window.scrollTo(0, 0);
              document.body.scrollTop = 0;
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={t('searchBar.placeholder')}
          aria-label={t('searchBar.ariaLabel')}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--text-primary)',
            fontSize: '16px',
            width: '100%',
            outline: 'none',
          }}
        />
        {query && (
          <button
            type="button"
            className="search-bar-clear"
            onClick={handleClear}
            aria-label={t('searchBar.clearTitle')}
            title={t('searchBar.clearTitle')}
          >
            <span className="search-bar-clear-dot"><X size={14} /></span>
          </button>
        )}
      </div>

      {/* Before anything is typed: popular stations | popular places and streets, side by side and compact */}
      {isOpen && !query.trim() && (
        <div
          className="glass-panel search-suggest"
          style={{ maxHeight: avail === null ? undefined : `${avail}px` }}
          role="group"
          aria-label={t('searchBar.popularStations')}
        >
          <div className="search-suggest-col">
            <div className="search-suggest-title">{t('searchBar.popularStations')}</div>
            {COMMON_STOPS.map((st) => (
              <button
                key={st.properties.name}
                type="button"
                className="search-suggest-station"
                onClick={() => { openSearch(); handleSelectStation(st); }}
              >
                <span className="search-suggest-name">{st.properties.name}</span>
                <span className="search-suggest-dots" aria-hidden="true">
                  {(st.properties.lines || []).slice(0, 4).map((l) => (
                    <i key={l} style={{ background: lineColor(l) }} />
                  ))}
                </span>
              </button>
            ))}
          </div>
          <div className="search-suggest-sep" aria-hidden="true" />
          <div className="search-suggest-col">
            {[['popularPlaces', popular.places, Landmark], ['popularStreets', popular.streets, Signpost]].map(([title, rows, Icon]) => (
              <React.Fragment key={title}>
                <div className="search-suggest-title">{t(`searchBar.${title}`)}</div>
                {rows.map((row) => (
                  <button
                    key={row.name}
                    type="button"
                    className="search-suggest-station search-suggest-place"
                    onClick={() => {
                      openSearch();
                      if (row.station) handleSelectStation(resolveCommonStops([row.station])[0]);
                      else handleSelectAddress({ kind: 'pin', ...row });
                    }}
                  >
                    <Icon size={14} color="var(--text-secondary)" aria-hidden="true" style={{ flexShrink: 0 }} />
                    <span className="search-suggest-name">{row.name}</span>
                  </button>
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {/* Dropdown */}
      {isOpen && (items.length > 0 || addressesPending || showEmpty) && (
        <div
          className="glass-panel search-bar-results"
          id="search-bar-listbox"
          style={{
            position: 'absolute',
            top: `calc(100% + ${DROPDOWN_GAP + 1}px)`,
            left: -1,
            right: -1,
            maxHeight: avail === null ? '320px' : `${avail}px`,
            overflowY: 'auto',
            zIndex: 200,
            padding: '6px 0',
            background: 'var(--bg-panel-solid)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.4)',
          }}
          role="listbox"
        >
          {addressesPending && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', color: 'var(--text-secondary)', fontSize: '.8rem' }}>
              <WaveDots size={5} label={t('journey.searchingAddresses')} />
              <span aria-hidden="true">{t('journey.searchingAddresses')}</span>
            </div>
          )}
          {showEmpty && (
            <div role="status" style={{ padding: '8px 14px', color: 'var(--text-secondary)', fontSize: '.8rem' }}>
              {lookupDown ? t('journey.addressesUnavailable') : t('searchBar.noResults')}
            </div>
          )}
          {order.map((type) => groups[type].length > 0 && (
            <div key={type} style={{ padding: '4px 0' }}>
              {type !== shownTypes[0] && <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />}
              <div style={{ padding: '2px 14px 4px', fontSize: '0.68rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                {t(HEADINGS[type])}
              </div>
              {groups[type].map((data) => {
                const idx = itemIdx++;
                const v = VIEWS[type](data);
                return (
                  <ResultOption key={v.key} idx={idx} highlighted={highlighted === idx} onPick={() => choose({ type, data })} onHover={setHighlighted}>
                    {v.mark}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="search-suggest-name" style={{ fontSize: '0.88rem', fontWeight: v.weight || 500 }}>{v.name}</div>
                      {v.sub && <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{v.sub}</div>}
                    </div>
                    {v.end}
                  </ResultOption>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SearchBar;
