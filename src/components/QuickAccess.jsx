// The quick buttons in the top bar: the Flight Board and the two big Renfe stations (Nord, Sorolla), then the children (the status button), an icon over a short name.
import React from 'react';
import { Plane } from 'lucide-react';
import { useTranslation } from '../i18n';
import { NordMark, SorollaMark } from './ModeMarks';
import { renfeTapStation } from '../utils/renfeMapLayers';
import { allTrainsOn } from '../utils/allTrainsSwitch';
import renfeStations from '../data/renfe/stations.json';

const STATIONS = [['renfe:65000', 'Nord', NordMark], ['renfe:03216', 'Sorolla', SorollaMark]];

// Built like a map tap (renfeTapStation), so the board opens the same way; null leaves the station out (Sorolla with ?allTrains=0).
const tapStation = (id) => {
  const st = renfeStations.find((s) => s.id === id);
  return st && renfeTapStation({ ...st, lines: st.lines.join(',') }, [st.lon, st.lat], allTrainsOn());
};

export default function QuickAccess({ onOpenFlights, onSelectRenfe, children }) {
  const { t } = useTranslation();
  const stations = STATIONS.map(([id, label, Mark]) => ({ station: tapStation(id), label, Mark })).filter((s) => s.station);
  if (!onOpenFlights && !stations.length && !children) return null;
  return (
    <div className="quick-access glass-panel" role="group" aria-label={t('quickAccess.group')}>
      {onOpenFlights && (
        <button type="button" className="quick-btn pressable" onClick={onOpenFlights} title={t('sidebar.flights')} aria-label={t('sidebar.flights')}>
          <Plane size={20} aria-hidden="true" /><span>{t('quickAccess.airport')}</span>
        </button>
      )}
      {stations.map(({ station, label, Mark }) => (
        <button key={station.id} type="button" className="quick-btn pressable" onClick={() => onSelectRenfe(station)} title={station.name} aria-label={station.name}>
          <Mark size={20} /><span>{label}</span>
        </button>
      ))}
      {children}
    </div>
  );
}
