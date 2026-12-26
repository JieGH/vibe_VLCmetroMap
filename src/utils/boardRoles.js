// The Status Colour rules of a train, shared by the board rows and the small places (docs/design/board-colours.md).
import { showsClock } from './countdownHeat';
import { LATE_MIN } from './delay';

export const HURRY_SEC = 120; // a train leaving within this many seconds is red
export const COUNTDOWN_MIN = 10; // a train on time shows its countdown from this many minutes (the boards of ADR-0030; showsClock keeps the 60 for the other boards)

/** True when the minutes the row would show are 10 or fewer: 629 s reads "10 min", 630 s does not. */
export const showsCountdown = (sec) => Math.round(sec / 60) <= COUNTDOWN_MIN;

// The role of the time under a train's clock, and of the countdown on the other boards: 'hurry' within 2 minutes, else 'change' from 5 minutes late, else none. Red wins over orange.
export const timeRole = (dueSec, delayMin) => (!showsClock(dueSec) && dueSec <= HURRY_SEC ? 'hurry' : delayMin >= LATE_MIN ? 'change' : undefined);

// The words of the place label. Adif writes BUS as the platform when a bus replaces the train.
export const placeText = (platform, t) => (platform === 'BUS' ? platform : t('renfe.platform', { platform }));
