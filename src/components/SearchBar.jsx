import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Search, X, MapPin, Navigation } from 'lucide-react';
import metroData from '../data/metro_lines.json';
import gtfsData from '../data/gtfs_expanded.json';
import { buildSearchResults, selectResult } from '../utils/searchResults';
import { useTranslation } from '../i18n';
import { COMMON_STOPS } from '../utils/commonStops';
import { lineColor } from '../utils/lineColor';
import { getRealBusLines, getAllBusStops } from '../data/emtData';
import BusBadge from './BusBadge';
import { POPULAR_BUS_LINE_IDS } from '../utils/popularBus';
import { searchAddresses } from '../services/geocoder';
import { buildAddressPing } from '../utils/centrePin';
import { nearestFeature } from '../utils/geoUtils';

const ADDRESS_MIN_CHARS = 3;
const ADDRESS_DEBOUNCE_MS = 300;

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

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
      setIsOpen(true);
    }
  }, [autoFocus]);

  // The popular buses, as the real line objects a search result would hand on.
  const popularBuses = onSelectBusLine
    ? POPULAR_BUS_LINE_IDS.map(id => getRealBusLines().find(b => b.id === id)).filter(Boolean)
    : [];

  // Filtered results with Valencian accent-insensitive fuzzy search; bus stops only when the host can open them.
  const { filteredLines, filteredBusLines, filteredStations, filteredBusStops, allItems } = buildSearchResults({
    query,
    lines,
    busLines: getRealBusLines(),
    stations,
    busStops: onSelectBusStop ? getAllBusStops() : [],
  });

  // Addresses (CartoCiudad, ADR-0015): debounced, a superseded request is aborted; a failure shows nothing extra.
  const addrQ = query.trim();
  useEffect(() => {
    if (!isOpen || addrQ.length < ADDRESS_MIN_CHARS || !onSelectStation) return undefined;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return undefined;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      searchAddresses(addrQ, { signal: ac.signal })
        .then((places) => setAddr({ q: addrQ, places }))
        .catch(() => {});
    }, ADDRESS_DEBOUNCE_MS);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [addrQ, isOpen, onSelectStation]);
  const addressItems = addrQ.length >= ADDRESS_MIN_CHARS && addr.q === addrQ ? addr.places : [];
  const items = [...allItems, ...addressItems.map(data => ({ type: 'address', data }))];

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
        });
      }
    }
  };

  let itemIdx = 0; // Running counter for keyboard highlight mapping

  return (
    <div ref={dropdownRef} className="search-bar" style={{ position: 'relative', width: '100%' }}>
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

      {/* Before anything is typed: popular stations and a line grid, side by side and compact */}
      {isOpen && !query.trim() && (
        <div className="glass-panel search-suggest" style={suggestStyle} role="group" aria-label={t('searchBar.popularStations')}>
          <div className="search-suggest-col">
            <div className="search-suggest-title">{t('searchBar.popularStations')}</div>
            {COMMON_STOPS.slice(0, 6).map((st) => (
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
            <div className="search-suggest-title">{t('searchBar.popularBuses')}</div>
            <div className="search-suggest-lines">
              {popularBuses.map((bus) => (
                <button
                  key={bus.id}
                  type="button"
                  className="search-suggest-line"
                  aria-label={t('bus.searchQuery', { line: bus.id, name: bus.name })}
                  onClick={() => handleSelectBusLine(bus)}
                >
                  <BusBadge line={bus.id} color={bus.color} type={bus.type} size="md" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Dropdown */}
      {isOpen && items.length > 0 && (
        <div
          className="glass-panel search-bar-results"
          id="search-bar-listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 10px)',
            left: 0,
            right: 0,
            maxHeight: '320px',
            overflowY: 'auto',
            zIndex: 200,
            padding: '6px 0',
            background: 'var(--bg-panel-solid)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.4)',
          }}
          role="listbox"
        >
          {/* Lines section */}
          {filteredLines.length > 0 && (
            <div style={{ padding: '4px 0' }}>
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
              {(filteredLines.length > 0) && (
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
                    key={`bus-${bus.id}`}
                    idx={idx}
                    highlighted={isHl}
                    onPick={() => handleSelectBusLine(bus)}
                    onHover={setHighlighted}
                  >
                    <BusBadge line={bus.id} color={bus.color} type={bus.type} size="sm" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {bus.name}
                      </div>
                      <div style={{ fontSize: '0.70rem', color: 'var(--text-secondary)' }}>
                        {t('bus.headway', { value: bus.headway })} · {t('bus.activeBuses', { count: bus.activeVehicles })}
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
              {filteredLines.length > 0 && (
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
                    key={`stop-${stop.stopCode}`}
                    idx={idx}
                    highlighted={isHl}
                    onPick={() => handleSelectBusStop(stop)}
                    onHover={setHighlighted}
                  >
                    <MapPin size={14} color="#ff6369" style={{ flexShrink: 0 }} />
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

          {/* Addresses section */}
          {addressItems.length > 0 && (
            <div style={{ padding: '4px 0' }}>
              <div style={{ height: '1px', background: 'var(--border-color)', margin: '2px 14px 6px' }} />
              <div style={{ padding: '2px 14px 4px', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-secondary)' }}>
                {t('searchBar.addresses')}
              </div>
              {addressItems.map((place, i) => {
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
        </div>
      )}
    </div>
  );
};

export default SearchBar;
