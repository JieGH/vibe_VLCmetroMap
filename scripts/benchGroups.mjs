// The bench modes the speed gate runs (#370). `reps` is the first pass, `retry` the second pass of a group with a failed measure.
export const GROUPS = {
  load: { args: ['load', '--nets', 'slow4g'], reps: 5, retry: 10 },
  tasks: { args: ['tasks', '--only', 'metroStation,renfeNord,flights,search,route,streetZoom'], reps: 5, retry: 10 },
  render: { args: ['render', '--only', 'baseline', '--cpu', '12'], reps: 3, retry: 6 },
  session: { args: ['session', '--cycles', '60'], reps: 2, retry: 3 },
};
