// Supersets: exercises next to each other that share a superset_id are done back to back.
// The id only means "same group as my neighbor". It is renumbered on every save, and an exercise
// whose neighbors moved away is on its own again.

const isPair = (first, second) => Boolean(first?.superset_id) && first.superset_id === second?.superset_id;

export function cleanSupersets(exerciseSets) {
  let groupNumber = 0;
  return exerciseSets.map((exerciseSet, setIndex) => {
    const { superset_id: oldId, ...plainSet } = exerciseSet;
    const isPairedAbove = isPair(exerciseSets[setIndex - 1], exerciseSet);
    const isPairedBelow = isPair(exerciseSet, exerciseSets[setIndex + 1]);
    if (!isPairedAbove && !isPairedBelow) return plainSet;
    if (!isPairedAbove) groupNumber += 1;
    return { ...plainSet, superset_id: groupNumber };
  });
}

// CSS classes for a row: the bracket down the side starts, runs through, and ends with the group.
export function getSupersetClasses(exerciseSets, setIndex) {
  const isPairedAbove = isPair(exerciseSets[setIndex - 1], exerciseSets[setIndex]);
  const isPairedBelow = isPair(exerciseSets[setIndex], exerciseSets[setIndex + 1]);
  if (!isPairedAbove && !isPairedBelow) return "";
  return `in-superset ${isPairedAbove ? "" : "superset-start"} ${isPairedBelow ? "" : "superset-end"}`;
}

// Every index in the same group as this one (just itself when it isn't in a superset).
export function listSupersetIndexes(exerciseSets, setIndex) {
  let first = setIndex;
  let last = setIndex;
  while (isPair(exerciseSets[first - 1], exerciseSets[first])) first -= 1;
  while (isPair(exerciseSets[last], exerciseSets[last + 1])) last += 1;
  return Array.from({ length: last - first + 1 }, (unused, offset) => first + offset);
}
