// Hints for a lift's numbers: what you did last time, and the plates to load on each side of the bar.
import { data } from "./store.js";
import { isMetricWeight, formatWeight, toShownWeight, getWeightUnit } from "./units.js";
import { getSetList, summarizeSetList } from "./set-by-set.js";

// Bars and plates come in pounds or kilograms, whichever you train in.
const POUND_GYM = { barStorageName: "fitness-bar-weight", bars: [45, 35, 25], plates: [45, 35, 25, 10, 5, 2.5] };
const KILOGRAM_GYM = { barStorageName: "fitness-bar-weight-kg", bars: [20, 15, 10], plates: [25, 20, 15, 10, 5, 2.5, 1.25] };
const getGym = () => (isMetricWeight() ? KILOGRAM_GYM : POUND_GYM);

const getBarWeight = () => Number(localStorage.getItem(getGym().barStorageName)) || getGym().bars[0];
const escapeText = (text) => String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// The newest logged set for this exercise, or null.
export function findLastTimeSet(exerciseName) {
  if (!exerciseName) return null;
  const newestFirst = [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  for (const workout of newestFirst) {
    const matchingSet = workout.details?.exercise_sets?.find((set) => set.exercise_name === exerciseName);
    if (matchingSet) return matchingSet;
  }
  return null;
}

// Every exercise you've logged with its newest set, newest first: Map(name -> set). For the exercise picker.
export function listLastTimeSets() {
  const lastSets = new Map();
  for (const workout of [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt))) {
    for (const exerciseSet of workout.details?.exercise_sets ?? []) {
      if (!lastSets.has(exerciseSet.exercise_name)) lastSets.set(exerciseSet.exercise_name, exerciseSet);
    }
  }
  return lastSets;
}

const describeHold = (seconds) => (seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} min`);

// "3 × 10 · 135 lb" for one exercise, whether it's last time's or a plan's.
// Set by set it is "10, 8, 6 · 135–175 lb".
export function describeLastTime(exerciseSet) {
  const setList = getSetList(exerciseSet);
  if (setList) return describeSetList(setList);
  const eachSet = exerciseSet.seconds_per_set ? describeHold(exerciseSet.seconds_per_set) : exerciseSet.reps; // "45 sec" for a plank, or the reps
  const setsAndReps = exerciseSet.sets && eachSet ? `${exerciseSet.sets} × ${eachSet}` : exerciseSet.sets ? `${exerciseSet.sets} sets`
    : exerciseSet.seconds_per_set ? eachSet : exerciseSet.reps ? `${exerciseSet.reps} reps` : "";
  return [setsAndReps, exerciseSet.weight_lbs ? formatWeight(exerciseSet.weight_lbs) : ""].filter(Boolean).join(" · ");
}

function describeSetList(setList) {
  const { eachValues, isHeld, weights } = summarizeSetList(setList);
  const isSameEach = eachValues.every((value) => value === eachValues[0]);
  const eachText = isSameEach ? `${setList.length} × ${isHeld ? describeHold(eachValues[0]) : eachValues[0]}` : `${eachValues.join(", ")}${isHeld ? " sec" : ""}`;
  const weightText = weights.length === 1 ? weights[0] && formatWeight(weights[0]) : `${toShownWeight(weights[0])}–${toShownWeight(weights[1])} ${getWeightUnit()}`;
  return [eachText, weightText].filter(Boolean).join(" · ");
}

// Plates for ONE side, biggest first. Returns null when the weight is under the bar or can't be made.
export function listPlatesPerSide(totalWeight, barWeight) {
  let weightPerSide = (totalWeight - barWeight) / 2;
  if (!(weightPerSide > 0)) return null;
  const plates = [];
  for (const plate of getGym().plates) {
    while (weightPerSide >= plate - 1e-9) { plates.push(plate); weightPerSide -= plate; }
  }
  return weightPerSide < 1e-9 ? plates : null;
}

// "45 · 10 a side · 45 bar" for a weight in the unit on screen, or "" when the plates can't make it.
export function describePlates(totalWeight) {
  const plates = listPlatesPerSide(totalWeight, getBarWeight());
  return plates ? `${plates.join(" · ")} <small>a side · ${getBarWeight()} bar</small>` : "";
}

// 45 → 35 → 25 → 45
export function switchToNextBar() {
  const { bars, barStorageName } = getGym();
  localStorage.setItem(barStorageName, String(bars[(bars.indexOf(getBarWeight()) + 1) % bars.length]));
}

// For saved-workout cards: one soft line, or "".
export function buildLastTimeLineHtml(exerciseName) {
  const lastSet = findLastTimeSet(exerciseName);
  return lastSet && describeLastTime(lastSet) ? `<span class="last-time-line">Last ${escapeText(describeLastTime(lastSet))}</span>` : "";
}
