// The loading mark while the location is found and a journey is planned: a metro train crossing a track.
// Motion is transform-only on a full-width wrapper (compositor-run, so it keeps moving while plan() blocks the main thread);
// under reduced motion the train stands still, centred.
import React from 'react';

const CAR = (x, nose) => (
  <g key={x}>
    <path
      d={nose
        ? `M${x} 5h22a6 6 0 0 1 6 6v6a2 2 0 0 1-2 2H${x}z`
        : `M${x + 1} 5h28v14H${x + 1}z`}
      fill="var(--accent-ui)"
    />
    {[x + 4, x + 12, x + 20].map((wx) => <rect key={wx} x={wx} y="8" width="6" height="5" rx="1" fill="var(--bg-panel-solid)" />)}
  </g>
);

export const PlanningTrain = () => (
  <div className="planning-train" aria-hidden="true">
    <div className="planning-train-run">
      <svg viewBox="0 0 92 28" width="92" height="28">
        {CAR(0, false)}
        {CAR(31, false)}
        {CAR(62, true)}
        {[6, 22, 37, 53, 68, 84].map((cx) => <circle key={cx} cx={cx} cy="22" r="2.4" fill="var(--text-primary)" />)}
      </svg>
    </div>
  </div>
);

export default PlanningTrain;
