// Set by set: when the sets of an exercise were not all the same (10 at 135, 8 at 155, 6 at 175).
// The exercise keeps the list in set_list: [{ reps, weight_lbs }] (or seconds_per_set for a hold), one entry per set.
// Its own reps and weight_lbs are always those of the heaviest set, so records and older screens keep working.
const NUMBER_FIELDS = ["reps", "seconds_per_set", "weight_lbs"];

const findTopSet = (setList) => setList.reduce((top, each) => {
  const heavier = (each.weight_lbs ?? 0) - (top.weight_lbs ?? 0);
  return heavier > 0 || (heavier === 0 && (each.reps ?? each.seconds_per_set ?? 0) > (top.reps ?? top.seconds_per_set ?? 0)) ? each : top;
});

// The list, or null when every set is the same. A list that no longer fits the exercise's own numbers
// (a plan goal or the Agent changed them) doesn't count any more.
export function getSetList(exerciseSet) {
  const setList = exerciseSet?.set_list;
  if (!setList?.length || setList.length !== exerciseSet.sets) return null;
  const topSet = findTopSet(setList);
  return NUMBER_FIELDS.every((field) => (topSet[field] ?? null) === (exerciseSet[field] ?? null)) ? setList : null;
}

export function putSetList(exerciseSet, setList) {
  exerciseSet.set_list = setList.map((each) => ({ ...each }));
  exerciseSet.sets = setList.length;
  Object.assign(exerciseSet, findTopSet(setList));
}

// Three equal sets of 10 become three entries that can each be changed.
export function startSetList(exerciseSet) {
  const { reps = null, seconds_per_set: seconds, weight_lbs = null } = exerciseSet;
  const eachSet = seconds == null ? { reps, weight_lbs } : { seconds_per_set: seconds, weight_lbs };
  putSetList(exerciseSet, Array.from({ length: Math.max(exerciseSet.sets ?? 1, 1) }, () => ({ ...eachSet })));
}

// Every set on its own, for counting: "3 × 5" is three sets of 5.
export function listEverySet(exerciseSet) {
  return getSetList(exerciseSet) ?? Array(Math.max(exerciseSet.sets ?? 1, 1)).fill(exerciseSet);
}

const describeRange = (numbers) => {
  const [least, most] = [Math.min(...numbers), Math.max(...numbers)];
  return least === most ? [most] : [least, most];
};

// { eachText: "10, 8, 6", weights: [135, 175] } for a list, to write it on one line.
export function summarizeSetList(setList) {
  return {
    eachValues: setList.map((each) => each.seconds_per_set ?? each.reps ?? 0),
    isHeld: setList.some((each) => each.seconds_per_set != null),
    weights: describeRange(setList.map((each) => each.weight_lbs ?? 0)),
  };
}
