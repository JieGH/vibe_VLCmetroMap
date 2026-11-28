import React from 'react';
import JourneyUI from './JourneyUI';
import GetMeHereButton from './GetMeHereButton';
import { useJourneySheet } from './useJourneySheet';

// Test stand-in for a sheet: JourneyUI plus the header pill that drives it, wired as StationPanel does.
export default function JourneyWithPill(props) {
  const sheet = useJourneySheet({ landscape: false });
  return (
    <>
      <GetMeHereButton mode={sheet.mode} onClick={sheet.go} />
      <JourneyUI {...props} onOverlayChange={sheet.onOverlay} goSignal={sheet.goSignal} />
    </>
  );
}
