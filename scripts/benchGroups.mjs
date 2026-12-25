// The bench modes the speed gate runs (#370). `reps` is the first pass, `retry` the second pass of a group with a failed measure.
export const GROUPS = {
  load: { args: ['load', '--nets', 'slow4g'], reps: 5, retry: 10 },
  tasks: { args: ['tasks', '--only', 'metroStation,renfeNord,flights,search,route'], reps: 5, retry: 10 },
  render: { args: ['render', '--only', 'baseline', '--cpu', '12'], reps: 3, retry: 6 },
  session: { args: ['session', '--cycles', '60'], reps: 1, retry: 2 },
};
// Which group measures which line of scripts/speed_limits.json.
export const GROUP_OF = { usableCold: 'load', completeCold: 'load', usableWarm: 'load', tapToArrivals: 'tasks', nordBoard: 'tasks', route: 'tasks', search: 'tasks', flightBoard: 'tasks', dragLate: 'render', openLoad: 'render', growth: 'session' };
