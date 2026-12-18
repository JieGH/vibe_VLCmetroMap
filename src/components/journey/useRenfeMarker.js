import { useLayoutEffect, useRef } from 'react';
import { renfeMarkerNumbers, waitedTrain } from '../../services/journeyPlanner/renfeMarkerTarget';
import { startRenfeTrains } from '../../utils/renfeTrainLayer';
import { renfeRouteOn } from '../../utils/renfeRouteSwitch';

/**
 * The Renfe train of the Journey Overlay (#238): the one live train the user will board, while previewing, walking to or waiting for
 * its Renfe Ride Leg. It is the train layer of the main map with `onlyTrains`, so it draws and glides as those do and polls the same
 * 30 s feed (fetchRenfeTrains caches it, one request for both). No live match in the feed: no marker. Off with the Renfe routing switch.
 * One run per followed number set; a hand-over to the next departure starts afresh.
 */
export function useRenfeMarker(mapRef, overlay) {
  const numbers = renfeRouteOn() && overlay ? renfeMarkerNumbers({ live: overlay.journey, view: overlay.view, step: overlay.step }) : null;
  const key = numbers?.join('|') ?? null;
  const run = useRef(null);
  // As the bus marker: the map exists later than the first render, so every commit asks.
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (key && map && run.current?.key !== key) {
      run.current?.layer.stop();
      run.current = { key, layer: startRenfeTrains(map, { onlyTrains: (trains) => [waitedTrain(trains, numbers)].filter(Boolean) }) };
    }
  });
  useLayoutEffect(() => { if (!key) { run.current?.layer.stop(); run.current = null; } }, [key]);
  useLayoutEffect(() => () => { run.current?.layer.stop(); run.current = null; }, []);
}
