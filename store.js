// Everything lives on this phone, in localStorage (like the Bible app).
// Delete the app or clear its data and it is gone. That is by design.

import { formatSwim } from "./units.js";

const STORAGE_KEY = "fitness-tracker-data";

// One color per sport, the same on every screen. KOT workouts are lifts with their own color.
// SPORT_COLORS holds the ones in use: these defaults, plus any you picked in Settings.
export const DEFAULT_SPORT_COLORS = {
  swim: "#2382e0", bike: "#1fa35b", run: "#ee8a1f", strength: "#6c4ee6", kot: "#159c92", basketball: "#d4572b", other: "#6f8596",
};
export const SPORT_COLORS = { ...DEFAULT_SPORT_COLORS };
const NO_TYPE_COLOR = "#5b6b78";

// Activity types are a list, not hardcoded in the screens. "fields" says which extra inputs
// the log form shows: exercise_sets, distance_miles, yards (swim: yards, or laps if you pick it), stroke, activity_name.
export const BUILT_IN_ACTIVITY_TYPES = [
  { id: "lift",       name: "Lift",       fields: ["exercise_sets"],  get color() { return SPORT_COLORS.strength; } },
  { id: "run",        name: "Run",        fields: ["distance_miles"], get color() { return SPORT_COLORS.run; } },
  { id: "bike",       name: "Bike",       fields: ["distance_miles"], get color() { return SPORT_COLORS.bike; } },
  { id: "swim",       name: "Swim",       fields: ["yards", "stroke"], get color() { return SPORT_COLORS.swim; } },
  { id: "basketball", name: "Basketball", fields: [],                 get color() { return SPORT_COLORS.basketball; } },
  { id: "other",      name: "Other",      fields: ["activity_name"],  get color() { return SPORT_COLORS.other; } },
];

export const BUILT_IN_EXERCISES = [
  "Bench Press", "Squat", "Deadlift", "Overhead Press", "Barbell Row", "Pull-up",
  "Push-up", "Lunge", "Biceps Curl", "Plank",
];
// A logged swim keeps yards, laps or both. A lap is one length of a 25-yard pool.
export const POOL_LAP_YARDS = 25;

export function getSwimYards(details) {
  return details?.yards ?? (details?.laps ?? 0) * POOL_LAP_YARDS;
}

// "1,000 yd" (or meters), or "40 laps" for older swims logged only in laps.
export function describeSwimDistance(details) {
  if (details?.yards) return formatSwim(details.yards);
  if (details?.laps) return `${details.laps} laps`;
  return null;
}

export function isSwimType(activityTypeId) {
  return Boolean(findActivityType(activityTypeId)?.fields.includes("yards"));
}

export const SWIM_STROKES = ["Freestyle", "Backstroke", "Breaststroke", "Butterfly", "Mixed"];
const CUSTOM_TYPE_COLOR = "#c84f94";

function loadSavedData() {
  const emptyData = { customActivityTypes: [], customExercises: [], workouts: [], savedWorkouts: [], plan: null, goals: [] };
  try {
    return { ...emptyData, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") };
  } catch {
    return emptyData;
  }
}

export const data = loadSavedData();
data.settings ??= {}; // colors, units, text size and Today's cards (settings-screens.js)
Object.assign(SPORT_COLORS, data.settings.sportColors);

export function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  window.dispatchEvent(new Event("fitness-data-saved")); // the reminders are worked out again (notifications.js)
}

export function newId() {
  return crypto.randomUUID();
}

export function getAllActivityTypes() {
  return [...BUILT_IN_ACTIVITY_TYPES, ...data.customActivityTypes];
}

export function findActivityType(activityTypeId) {
  return getAllActivityTypes().find((activityType) => activityType.id === activityTypeId);
}

// The name and color a workout goes by: its type, or KOT when the saved workout's name says so.
export function getTrainingLook(activityTypeId, savedWorkoutName = "") {
  if (/kot/i.test(savedWorkoutName ?? "")) return { name: "KOT", color: SPORT_COLORS.kot };
  const activityType = findActivityType(activityTypeId);
  return { name: activityType?.name ?? "Workout", color: activityType?.color ?? NO_TYPE_COLOR };
}

export function getWorkoutLook(workout) {
  return getTrainingLook(workout.activityTypeId, data.savedWorkouts.find((savedWorkout) => savedWorkout.id === workout.savedWorkoutId)?.name);
}

export function addCustomActivityType(name, tracksDistance) {
  const newActivityType = {
    id: newId(), name, fields: tracksDistance ? ["distance_miles"] : [], color: CUSTOM_TYPE_COLOR,
  };
  data.customActivityTypes.push(newActivityType);
  saveData();
  return newActivityType;
}

export function getAllExerciseNames() {
  return [...new Set([...BUILT_IN_EXERCISES, ...data.customExercises])].sort();
}

// Any new exercise name typed on a lift line is remembered for next time.
export function rememberExerciseNames(exerciseNames) {
  const knownNames = getAllExerciseNames().map((exerciseName) => exerciseName.toLowerCase());
  for (const exerciseName of exerciseNames) {
    if (!knownNames.includes(exerciseName.toLowerCase())) data.customExercises.push(exerciseName);
  }
}
