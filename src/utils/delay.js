// A delay as the boards write it, for flights and trains.
export const LATE_MIN = 5; // under this a delay is noise: no orange, no "New time"

// '45 min', and from an hour '1h 10m' or '2h'; the same in the three languages.
export const delayText = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}`);
