// Small readers and checks the Agent's tools share (chat-tools.js, chat-tools-plan.js, chat-tools-coach.js).
// The model's numbers and names are never trusted as they are: they pass through here first.
import { data, findActivityType, getAllActivityTypes } from "./store.js";
import { MOVES } from "./figures.js";
import { cleanSupersets } from "./supersets.js";
import { putSetList } from "./set-by-set.js";

export const positiveNumber = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);
export const asDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : null);
export const sameText = (first, second) => String(first ?? "").trim().toLowerCase() === String(second ?? "").trim().toLowerCase();
export const WEEKDAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

// The spelling you already use, or the library's: "bench press" and "Bench Press" must stay one exercise.
export function tidyExerciseName(typedName) {
  const name = String(typedName ?? "").trim();
  const usedNames = [...data.workouts.flatMap((workout) => workout.details?.exercise_sets ?? []), ...data.savedWorkouts.flatMap((savedWorkout) => savedWorkout.targetDetails?.exercise_sets ?? [])].map((set) => set.exercise_name);
  return usedNames.find((usedName) => sameText(usedName, name)) ?? MOVES.find((move) => sameText(move.name, name))?.name ?? name;
}

// An activity by its id or by its name ("run", "Rowing").
export const readActivityType = (type) => findActivityType(type) ?? getAllActivityTypes().find((activityType) => sameText(activityType.name, type));

// One exercise from the model, in the shape the app stores. Sets that differ come in set_list: [{ reps, weight_lbs }].
export function cleanExercise(exercise) {
  const cleaned = {
    exercise_name: tidyExerciseName(exercise.exercise_name),
    sets: positiveNumber(exercise.sets), reps: positiveNumber(exercise.reps), weight_lbs: positiveNumber(exercise.weight_lbs),
    exercise_note: exercise.note ? String(exercise.note) : null, superset_id: exercise.superset || null,
    ...(positiveNumber(exercise.seconds_per_set) && { seconds_per_set: Math.round(exercise.seconds_per_set), reps: null }),
    ...(positiveNumber(exercise.rest_seconds) && { rest_seconds: Math.round(exercise.rest_seconds) }),
  };
  const setList = (Array.isArray(exercise.set_list) ? exercise.set_list : []).map((each) => ({ reps: positiveNumber(each.reps), weight_lbs: positiveNumber(each.weight_lbs) }));
  if (setList.length > 1) putSetList(cleaned, setList);
  return cleaned;
}

export function cleanExercises(exercises) {
  return cleanSupersets((Array.isArray(exercises) ? exercises : []).map(cleanExercise).filter((exercise) => exercise.exercise_name));
}

export function buildDetails(action, activityType) {
  const details = {};
  if (activityType.fields.includes("exercise_sets")) details.exercise_sets = cleanExercises(action.exercises);
  if (activityType.fields.includes("distance_miles")) details.distance_miles = positiveNumber(action.miles);
  if (activityType.fields.includes("yards")) { details.yards = positiveNumber(action.yards); details.stroke = action.stroke || null; }
  if (activityType.fields.includes("activity_name")) details.activity_name = String(action.activity_name ?? "").trim();
  return details;
}

export function formatMinutes(minutes) {
  const wholeMinutes = Math.floor(minutes);
  const seconds = Math.round((minutes - wholeMinutes) * 60);
  return seconds ? `${wholeMinutes}:${String(seconds).padStart(2, "0")}` : `${wholeMinutes} min`;
}

export function findSavedWorkoutByName(name) {
  const savedWorkout = data.savedWorkouts.find((each) => sameText(each.name, name));
  if (!savedWorkout) throw new Error(`I can't find a saved workout called "${name}".`);
  return savedWorkout;
}

export function findGoalById(goalId) {
  const goal = (data.goals ?? []).find((each) => each.id === goalId);
  if (!goal) throw new Error("I can't find that goal.");
  return goal;
}

// "thursday" or "Thu" -> 4 (1 = Monday). Throws when it isn't a weekday.
export function readWeekday(weekday) {
  const typedDay = String(weekday ?? "").toLowerCase();
  const dayOfWeek = WEEKDAY_NAMES.findIndex((name) => typedDay.length >= 3 && name.startsWith(typedDay)) + 1;
  if (!dayOfWeek) throw new Error("Which weekday?");
  return dayOfWeek;
}
export const getWeekdayName = (dayOfWeek) => `${WEEKDAY_NAMES[dayOfWeek - 1][0].toUpperCase()}${WEEKDAY_NAMES[dayOfWeek - 1].slice(1)}`;
