// Everything lives on this phone, in localStorage (like the Bible app).
// Delete the app or clear its data and it is gone. That is by design.

const STORAGE_KEY = "fitness-tracker-data";

// Activity types are a list, not hardcoded in the screens. "fields" says which extra inputs
// the log form shows: exercise_sets, distance_miles, yards (swim: yards, or laps if you pick it), stroke, activity_name.
export const BUILT_IN_ACTIVITY_TYPES = [
  { id: "lift",       name: "Lift",       fields: ["exercise_sets"],  color: "#6c4ee6" },
  { id: "run",        name: "Run",        fields: ["distance_miles"], color: "#1fa35b" },
  { id: "bike",       name: "Bike",       fields: ["distance_miles"], color: "#ee8a1f" },
  { id: "swim",       name: "Swim",       fields: ["yards", "stroke"], color: "#2382e0" },
  { id: "basketball", name: "Basketball", fields: [],                 color: "#d4572b" },
  { id: "other",      name: "Other",      fields: ["activity_name"],  color: "#159c92" },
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

// "1,000 yd", or "40 laps" for older swims logged only in laps.
export function describeSwimDistance(details) {
  if (details?.yards) return `${details.yards.toLocaleString("en-US")} yd`;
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

export function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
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
