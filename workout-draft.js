// A workout while you are building or logging it. Both screens (workout-builder.js, log-screen.js) change a draft;
// nothing is stored until you save. The shape is the same for every type of workout:
//   { activityTypeId, minutes, exercises: [{ id, set }], miles, yards, laps, stroke, activityName }
// where set is one entry of the workout's exercise_sets.
import { newId, findActivityType, POOL_LAP_YARDS } from "./store.js";
import { findMove, findMoveIdForExercise } from "./figures.js";
import { toStoredSwim } from "./units.js";
import { findLastTimeSet } from "./lift-hints.js";
import { cleanSupersets, getSupersetClasses } from "./supersets.js";
import { getSetList } from "./set-by-set.js";

const SECONDS_PER_REP = 4;
const SECONDS_TO_SET_UP = 60;          // walking to the next exercise
const USUAL_REST_SECONDS = 75;         // when an exercise has no rest of its own
const HELD_EXERCISES = /plank|hold|dead hang|wall sit|l-sit|pose|stretch/i; // counted in seconds, not reps
// What a new run, ride or swim starts at: miles (or yards) and minutes.
export const FIRST_NUMBERS = { run: { distance: 3, minutes: 30 }, bike: { distance: 10, minutes: 45 }, swim: { distance: 1000, minutes: 30 } };

export function readDraft({ activityTypeId, minutes = null, details }) {
  const { exercise_sets: exerciseSets = [], distance_miles: miles = null, laps = null, yards = null, stroke = null, activity_name: activityName } = details ?? {};
  return {
    activityTypeId, minutes, miles, laps, stroke,
    exercises: exerciseSets.map((set) => ({ id: newId(), set: { ...set } })),
    yards: yards ?? (laps ? toStoredSwim(laps * POOL_LAP_YARDS) : null), // older swims only had laps
    activityName: activityName ?? "",
  };
}

export const getDraftFields = (draft) => findActivityType(draft.activityTypeId)?.fields ?? [];
export const isLiftDraft = (draft) => getDraftFields(draft).includes("exercise_sets");

// The other way around: the "details" that get stored. Only known fields, so nothing temporary slips in.
export function collectDetails(draft, exercises = draft.exercises) {
  const details = {};
  const fields = getDraftFields(draft);
  if (fields.includes("exercise_sets")) {
    details.exercise_sets = cleanSupersets(exercises.map(({ set }) => ({
      exercise_name: set.exercise_name, sets: set.sets ?? null, reps: set.reps ?? null, weight_lbs: set.weight_lbs ?? null,
      exercise_note: set.exercise_note ?? null, superset_id: set.superset_id ?? null,
      ...(set.seconds_per_set && { seconds_per_set: set.seconds_per_set }),
      ...(set.rest_seconds && { rest_seconds: set.rest_seconds }),
      ...(getSetList(set) && { set_list: set.set_list }),
    })));
  }
  if (fields.includes("distance_miles")) details.distance_miles = draft.miles;
  if (fields.includes("yards")) { details.laps = draft.laps || null; details.yards = draft.yards; }
  if (fields.includes("stroke")) details.stroke = draft.stroke;
  if (fields.includes("activity_name")) details.activity_name = draft.activityName.trim();
  return details;
}

// Work, rest and setting up, to the nearest 5 minutes. null when there is nothing to add up.
export function estimateMinutes(exercises) {
  if (!exercises.length) return null;
  const classes = exercises.map((exercise, index) => getSupersetClasses(exercises.map(({ set }) => set), index));
  const seconds = exercises.reduce((total, { set }, index) => {
    const isFollowedAtOnce = classes[index] && !classes[index].includes("superset-end");
    const restSeconds = isFollowedAtOnce ? 10 : set.rest_seconds ?? USUAL_REST_SECONDS;
    const workSeconds = set.seconds_per_set ?? (set.reps ?? 10) * SECONDS_PER_REP;
    return total + SECONDS_TO_SET_UP + (set.sets ?? 1) * (workSeconds + restSeconds);
  }, 0);
  return Math.max(Math.round(seconds / 300) * 5, 5);
}

// Last time's numbers, or 3 × 10 (3 × 30 seconds for a hold). You never start from blanks.
export function makeSet(exerciseName) {
  const lastSet = findLastTimeSet(exerciseName);
  const isHeld = HELD_EXERCISES.test(exerciseName) || findMove(findMoveIdForExercise(exerciseName))?.group === "Stretches";
  const usualNumbers = isHeld ? { sets: 3, reps: null, seconds_per_set: 30 } : { sets: 3, reps: 10 };
  const lastNumbers = lastSet && (lastSet.sets || lastSet.reps || lastSet.seconds_per_set) ? copySetNumbers(lastSet) : usualNumbers;
  return { exercise_name: exerciseName, ...lastNumbers, weight_lbs: lastSet?.weight_lbs ?? null, exercise_note: null };
}

export function copySetNumbers(set) {
  return {
    sets: set.sets ?? null, reps: set.reps ?? null, weight_lbs: set.weight_lbs ?? null,
    ...(set.seconds_per_set && { seconds_per_set: set.seconds_per_set }),
    ...(getSetList(set) && { set_list: set.set_list }),
  };
}
