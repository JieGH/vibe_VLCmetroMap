import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { Search, X, MapPin, Navigation, Landmark, Signpost } from 'lucide-react';
import metroData from '../data/metro_lines.json';
import gtfsData from '../data/gtfs_expanded.json';
import { buildSearchResults, selectResult } from '../utils/searchResults';
import { useTranslation } from '../i18n';
import { COMMON_STOPS, resolveCommonStops } from '../utils/commonStops';
import { lineColor } from '../utils/lineColor';
import { getRealBusLines, getAllBusStops } from '../data/emtData';
import BusBadge from './BusBadge';
import { MetrobusMark } from './ModeMarks';
import { useMetrobus } from '../data/useMetrobus';
import { mergeMetrobusStops, metrobusSearchLines } from '../data/metrobusData';
import popular from '../data/popular_places.json';
import { useLandmarks, searchLandmarks } from '../utils/landmarks';
import { cleanSearchText } from '../utils/fuzzySearch';
import { searchAddresses } from '../services/geocoder';
import WaveDots from './WaveDots';
import { buildAddressPing } from '../utils/centrePin';
import { nearestFeature } from '../utils/geoUtils';
import { reportUsage } from '../utils/telemetry';

const ADDRESS_MIN_CHARS = 3;
const ADDRESS_DEBOUNCE_MS = 300;
const PLACE_CAP = 4;
// How long a query stays empty, with every source answered, before it counts as a search without results (not a key press).
const NO_RESULTS_SETTLE_MS = 1500;

// Dropdown fit: it reaches the viewport bottom minus this margin (and the safe-area inset); the gap is its offset below the field.
const BOTTOM_MARGIN = 12;
const DROPDOWN_GAP = 10;
// shortcut: row heights are estimated constants (one-line row, two-line row, group heading, divider, list padding);
// a real font scale that differs only leaves a little slack or a small inner scroll. Upgrade to measuring if rows stop being uniform.
const ROW_ONE = 38;
const ROW_TWO = 54;
const GROUP_HEAD = 30;
const GROUP_SEP = 9;
const LIST_PAD = 12;

/** Keeps whole rows, group by group in order, while they fit in `avail` px; stops at the first group that is cut. */
const fitGroups = (groups, avail) => {
  let left = avail - LIST_PAD;
  let first = true;
  let cut = false;
  return groups.map(({ rows, rowH }) => {
    if (!rows.length || cut) return [];
    const need = GROUP_HEAD + (first ? 0 : GROUP_SEP);
    const n = Math.min(rows.length, Math.floor((left - need) / rowH));
    if (n < rows.length) cut = true;
    if (n <= 0) return [];
    left -= need + n * rowH;
    first = false;
    return rows.slice(0, n);
  });
};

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
      padding: '8px 14px',
      cursor: 'pointer',
      background: highlighted ? 'var(--bg-hover)' : 'transparent',
      transition: 'background 0.1s',
    }}
  >
    {children}
  </div>
);

const SearchBar = ({
  onSelectStation,
  onSelectLine,
  activeLineFilter,
  selectedStation,
  onSelectBusLine,
  onSelectBusStop,
  autoFocus = false,
  onClose,
}) => {
  const { t } = useTranslation();
  const [query,       setQuery]       = useState('');
  const [isOpen,      setIsOpen]      = useState(Boolean(autoFocus));
  const [highlighted, setHighlighted] = useState(-1);
  const dropdownRef = useRef(null);
  const inputRef    = useRef(null);
  const [suggestStyle, setSuggestStyle] = useState({});
  const [addr, setAddr] = useState({ q: '', places: [] });
  const probeRef = useRef(null);
  const [avail, setAvail] = useState(null);

  // Space from the field's bottom edge to the viewport bottom, kept up to date on resize and rotation.
  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const measure = () => {
      if (!dropdownRef.current) return;
      const inset = probeRef.current?.getBoundingClientRect().height || 0;
      const top = dropdownRef.current.getBoundingClientRect().bottom + DROPDOWN_GAP;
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
        .catch((e) => { if (e?.name !== 'AbortError') setAddr({ q: addrQ, places: [] }); }); // a failure ends the wait, showing nothing
    }, ADDRESS_DEBOUNCE_MS);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [addrQ, isOpen, onSelectStation]);
  const wantsAddresses = isOpen && addrQ.length >= ADDRESS_MIN_CHARS && Boolean(onSelectStation)
    && !(typeof navigator !== 'undefined' && navigator.onLine === false);
  const addressItems = wantsAddresses && addr.q === addrQ ? addr.places : [];
  const addressesPending = wantsAddresses && addr.q !== addrQ; // the debounce plus CartoCiudad take a moment: show the wave
  // Places (OSM landmarks, local) are picked like addresses, so they need the same handler.
  const landmarks = useLandmarks(isOpen && Boolean(onSelectStation));
  const placeRows = onSelectStation ? searchLandmarks(landmarks, query, PLACE_CAP) : [];
  const placeNames = new Set(placeRows.map(r => cleanSearchText(r.place.name)));
  const addressRows = addressItems.filter(a => !placeNames.has(cleanSearchText(a.name)));
  // Places lead, as they are local and the addresses arrive late (and would fill a short list); but a station
  // named exactly or by prefix as typed stays above them.
  const stationLeads = found.filteredStations.length > 0
    && cleanSearchText(found.filteredStations[0].properties.name).startsWith(cleanSearchText(query));
  const order = stationLeads
    ? ['address', 'line', 'busLine', 'station', 'place', 'busStop']
    : ['place', 'address', 'line', 'busLine', 'station', 'busStop'];
  const groups = {
    address: { rows: addressRows, rowH: ROW_ONE },
    place: { rows: placeRows, rowH: ROW_TWO },
    line: { rows: found.filteredLines, rowH: ROW_ONE },
    busLine: { rows: found.filteredBusLines, rowH: ROW_TWO },
    station: { rows: found.filteredStations, rowH: ROW_TWO },
    busStop: { rows: found.filteredBusStops, rowH: ROW_TWO },
  };
  // Addresses lead; once they are in, every group keeps only the rows that fit the dropdown.
  const trim = addressRows.length > 0 && avail !== null;
  const fitted = trim ? fitGroups(order.map(k => groups[k]), avail) : order.map(k => groups[k].rows);
  const shown = Object.fromEntries(order.map((k, i) => [k, fitted[i]]));
  const { address: shownAddresses, place: shownPlaces, line: filteredLines, busLine: filteredBusLines, station: filteredStations, busStop: filteredBusStops } = shown;
  const items = order.flatMap(k => shown[k].map(data => ({ type: k, data })));
  const addrFirst = shownAddresses.length > 0;
  const placesFirst = !stationLeads && shownPlaces.length > 0;
  const lead = addrFirst || placesFirst; // something is listed above the lines

  // An Unmet Need (ADR-0029): once per search, never with the text. Typing on after an empty result is the same search;
  // it ends when the field is cleared or a result shows. Only the flag is kept, so the text is not stored.
  const emptyReported = useRef(false);
  const noResults = isOpen && addrQ !== '' && items.length === 0 && !addressesPending && Boolean(metrobus);
  useEffect(() => {
    if (!addrQ || items.length > 0) emptyReported.current = false;
    if (!noResults || emptyReported.current) return undefined;
    const timer = setTimeout(() => { emptyReported.current = true; reportUsage('unmet_need', { need: 'no_results' }); }, NO_RESULTS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [noResults, addrQ, items.length]);

  // The suggestions are wider than the search field, so place them inside the viewport.
  useEffect(() => {
    if (!isOpen || query.trim() || !dropdownRef.current) return;
    const rect = dropdownRef.current.getBoundingClientRect();
    const width = Math.min(540, window.innerWidth - 24);
    const left = Math.min(Math.max(rect.left, 12), window.innerWidth - 12 - width) - rect.left;
    setSuggestStyle({ width, right: 'auto', left });
  }, [isOpen, query]);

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

  // The same ping a map tap drops, carrying the address as its label.
  const handleSelectAddress = useCallback((place) => {
    const near = nearestFeature(stations, place.coordinates)?.feature || null;
    const { station, userLocation } = buildAddressPing(place, Date.now(), near);
    selectedStationNameRef.current = place.name;
    onSelectStation(station, { userLocation });
    setQuery(place.name);
    finishSelection();
  }, [onSelectStation, finishSelection]);

  const handleClear = () => {
    setQuery('');
    setIsOpen(false);
    setHighlighted(-1);
    selectedStationNameRef.current = '';
    if (activeLineFilter && activeLineFilter.length > 0) onSelectLine(null);
    if (onSelectStation) onSelectStation(null);
    if (onSelectBusLine) onSelectBusLine(null);
    inputRef.current?.blur();
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
      document.body.scrollTop = 0;
    }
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
      setHighlighted(h => Math.min(h + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted(h => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlighted >= 0 && highlighted < items.length) {
        const item = items[highlighted];
        selectResult(item, {
          station: handleSelectStation,
          busLine: handleSelectBusLine,
          busStop: handleSelectBusStop,
          line: handleSelectLine,
          address: handleSelectAddress,
          place: ({ place }) => handleSelectAddress(place),
        });
      }
    }
  };

  let itemIdx = 0; // Running counter for keyboard highlight mapping

  // Called where the group sits in `order`, so itemIdx follows the render order.
  const renderPlaces = () => shownPlaces.length > 0 && (
    <div style={{ padding: '4px 0' }}>
      {stationLeads && (
        <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
      )}
      <div style={{ padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-secondary)' }}>
        {t('searchBar.places')}
      </div>
      {shownPlaces.map((row, i) => {
        const idx = itemIdx++;
        return (
          <ResultOption
            key={`place-${i}`}
            idx={idx}
            highlighted={highlighted === idx}
            onPick={() => handleSelectAddress(row.place)}
            onHover={setHighlighted}
          >
            <Landmark size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {row.place.name}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                {t(`searchBar.placeCategory.${row.category}`)}
              </div>
            </div>
          </ResultOption>
        );
      })}
    </div>
  );

  return (
    <div ref={dropdownRef} className="search-bar" style={{ position: 'relative', width: '100%' }}>
      <div ref={probeRef} aria-hidden="true" style={{ position: 'absolute', width: 0, height: 'env(safe-area-inset-bottom)', visibility: 'hidden', pointerEvents: 'none' }} />
      {/* Input row */}
      <div style={{ display: 'flex', alignItems: 'center', width: '100%', gap: '8px' }}>
        <Search size={18} color="var(--text-secondary)" className="search-bar-icon" aria-hidden="true" style={{ flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="text"
          className="search-bar-input"
          role="combobox"
          aria-expanded={isOpen && items.length > 0}
          aria-controls="search-bar-listbox"
          aria-autocomplete="list"
          aria-activedescendant={isOpen && highlighted >= 0 ? `search-bar-option-${highlighted}` : undefined}
          autoComplete="off"
          value={query}
          onChange={e => {
            const val = e.target.value;
            if (val.trim() && !query.trim()) reportUsage('feature_open', { feature: 'search' }); // the first character; once per Session, no text
            setQuery(val);
            setIsOpen(true);
            setHighlighted(-1);
            if (!val.trim() && selectedStation && onSelectStation) {
              onSelectStation(null);
            }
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
            style={{ padding: '4px', borderRadius: '50%', background: 'var(--bg-hover)', display: 'flex', flexShrink: 0 }}
            title={t('searchBar.clearTitle')}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Before anything is typed: popular stations | popular places and streets, side by side and compact */}
      {isOpen && !query.trim() && (
        <div
          className="glass-panel search-suggest"
          style={{ ...suggestStyle, maxHeight: avail === null ? undefined : `${avail}px` }}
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
                onClick={() => handleSelectStation(st)}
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
                    onClick={() => (row.station
                      ? handleSelectStation(resolveCommonStops([row.station])[0])
                      : handleSelectAddress({ kind: 'pin', ...row }))}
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
      {isOpen && (items.length > 0 || addressesPending) && (
        <div
          className="glass-panel search-bar-results"
          id="search-bar-listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 10px)',
            left: 0,
            right: 0,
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
          {!stationLeads && renderPlaces()}
          {/* Addresses section */}
          {addrFirst && (
            <div style={{ padding: '4px 0' }}>
              {placesFirst && (
                <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
              )}
              <div style={{ padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-secondary)' }}>
                {t('searchBar.addresses')}
              </div>
              {shownAddresses.map((place, i) => {
                const idx = itemIdx++;
                return (
                  <ResultOption
                    key={`addr-${i}`}
                    idx={idx}
                    highlighted={highlighted === idx}
                    onPick={() => handleSelectAddress(place)}
                    onHover={setHighlighted}
                  >
                    <MapPin size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                    <div style={{ fontSize: '0.88rem', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {place.name}
                    </div>
                  </ResultOption>
                );
              })}
            </div>
          )}
          {/* Lines section */}
          {filteredLines.length > 0 && (
            <div style={{ padding: '4px 0' }}>
              {lead && (
                <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
              )}
              <div style={{ padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-secondary)' }}>
                {t('searchBar.lines')}
              </div>
              {filteredLines.map((line) => {
                const idx = itemIdx++;
                const isHl = highlighted === idx;
                return (
                  <ResultOption
                    key={`line-${line.properties.line}`}
                    idx={idx}
                    highlighted={isHl}
                    onPick={() => handleSelectLine(line)}
                    onHover={setHighlighted}
                  >
                    <div style={{
                      width: '22px', height: '22px', borderRadius: '50%',
                      background: line.properties.color, color: '#fff',
                      fontWeight: 800, fontSize: '10px',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                    }}>
                      {line.properties.line}
                    </div>
                    <span style={{ fontSize: '0.88rem', fontWeight: 500 }}>{line.properties.name}</span>
                  </ResultOption>
                );
              })}
            </div>
          )}

          {/* EMT Bus Lines section */}
          {filteredBusLines.length > 0 && (
            <div style={{ padding: '4px 0' }}>
              {(filteredLines.length > 0 || lead) && (
                <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: '#ff6369', fontWeight: 800 }}>
                <span style={{ fontSize: '0.54rem', fontWeight: 900, background: '#D62828', color: '#fff', padding: '1px 3px', borderRadius: 2 }}>EMT</span>
                <span>{t('bus.valenciaLines')}</span>
              </div>
              {filteredBusLines.map((bus) => {
                const idx = itemIdx++;
                const isHl = highlighted === idx;
                return (
                  <ResultOption
                    key={`bus-${bus.network || 'emt'}-${bus.id}`}
                    idx={idx}
                    highlighted={isHl}
                    onPick={() => handleSelectBusLine(bus)}
                    onHover={setHighlighted}
                  >
                    <BusBadge line={bus.id} color={bus.color} type={bus.type} network={bus.network} size="sm" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {bus.name}
                      </div>
                      <div style={{ fontSize: '0.70rem', color: 'var(--text-secondary)' }}>
                        {bus.network === 'metrobus' ? 'MetroBus' : `EMT València · ${t('journey.stops', { n: bus.stops.length })}`}
                      </div>
                    </div>
                  </ResultOption>
                );
              })}
            </div>
          )}

          {/* Stations section */}
          {filteredStations.length > 0 && (
            <div style={{ padding: '4px 0' }}>
              {(filteredLines.length > 0 || lead) && (
                <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
              )}
              <div style={{ padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-secondary)' }}>
                {t('searchBar.stations')}
              </div>
              {filteredStations.map((st) => {
                const idx = itemIdx++;
                const isHl = highlighted === idx;
                return (
                  <ResultOption
                    key={`st-${st.properties.name}`}
                    idx={idx}
                    highlighted={isHl}
                    onPick={() => handleSelectStation(st)}
                    onHover={setHighlighted}
                  >
                    <MapPin size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {st.properties.name}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {t('searchBar.stationLines', { lines: (st.properties.lines || []).join(', ') })}
                      </div>
                    </div>
                    <Navigation size={12} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                  </ResultOption>
                );
              })}
            </div>
          )}

          {stationLeads && renderPlaces()}

          {/* EMT bus stops section */}
          {filteredBusStops.length > 0 && (
            <div style={{ padding: '4px 0' }}>
              <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: '#ff6369', fontWeight: 800 }}>
                <span style={{ fontSize: '0.54rem', fontWeight: 900, background: '#D62828', color: '#fff', padding: '1px 3px', borderRadius: 2 }}>EMT</span>
                <span>{t('bus.busStops')}</span>
              </div>
              {filteredBusStops.map((stop) => {
                const idx = itemIdx++;
                const isHl = highlighted === idx;
                return (
                  <ResultOption
                    key={`stop-${stop.network || 'emt'}-${stop.stopCode}`}
                    idx={idx}
                    highlighted={isHl}
                    onPick={() => handleSelectBusStop(stop)}
                    onHover={setHighlighted}
                  >
                    {stop.network === 'metrobus'
                      ? <MetrobusMark size={12} />
                      : <MapPin size={14} color="#ff6369" style={{ flexShrink: 0 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {stop.stopName}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {t('bus.stopResult', { code: stop.stopCode, lines: (stop.lines || []).join(', ') })}
                      </div>
                    </div>
                  </ResultOption>
                );
              })}
            </div>
          )}

        </div>
      )}
    </div>
  );
};

export default SearchBar;
