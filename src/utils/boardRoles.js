// The Status Colour rules of a train, shared by the board rows and the small places (docs/design/board-colours.md).
import { showsClock } from './countdownHeat';
import { LATE_MIN } from './delay';

export const HURRY_SEC = 120; // a train leaving within this many seconds is red

// The role of a countdown: 'hurry' within 2 minutes, else 'change' from 5 minutes late, else none (normal text). Red wins over orange; a clock is never red.
export const timeRole = (dueSec, delayMin) => (!showsClock(dueSec) && dueSec <= HURRY_SEC ? 'hurry' : delayMin >= LATE_MIN ? 'change' : undefined);

// The words of the place label. Adif writes BUS as the platform when a bus replaces the train.
export const placeText = (platform, t) => (platform === 'BUS' ? platform : t('renfe.platform', { platform }));
