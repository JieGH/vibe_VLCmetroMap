// Which corner notice to show, if any. When neither the trains nor the buses load, the visitor should hear that
// the cause is most likely their connection or the transport provider, put kindly and without blame.
// Pure logic; the hook in services/useNetworkNotice.js feeds it.

/**
 * @param {{ outsideSpain: boolean, trainOk: boolean, busOk: boolean }} input
 * @returns {null | 'outsideSpain' | 'noLiveOutside'}
 *   noLiveOutside: no live data and a connection outside Spain (the address may not be reachable by the provider)
 *   outsideSpain: data still loads, but times may be wrong
 */
export function pickNetworkNotice({ outsideSpain, trainOk, busOk }) {
  const noLiveData = !trainOk && !busOk;
  if (!outsideSpain) return null; // in Spain the yellow mark and the station sheet already say it
  return noLiveData ? 'noLiveOutside' : 'outsideSpain';
}
