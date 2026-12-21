// Shared workouts: put a saved workout where your crew can copy it into theirs.
// Needs supabase/cheers-setup.sql. If that has not been run, every call here fails quietly and nothing shows.
import { data, saveData, newId, findActivityType, rememberExerciseNames } from "./store.js";
import { getMyCrews, findMyCrew, getMyProfile, callCrewFunction, myAuthArguments, isCrewServerReady } from "./crew.js";

export const canShareWorkouts = () => isCrewServerReady() && Boolean(getMyProfile()) && getMyCrews().length > 0;
export const isWorkoutShared = (savedWorkoutId) => (data.sharedWorkoutIds ?? []).includes(savedWorkoutId);

// What a friend needs: the workout itself, with no ids, plan links or custom type.
function buildWorkoutToShare(savedWorkout) {
  return {
    name: savedWorkout.name,
    activityTypeId: savedWorkout.activityTypeId,
    activityTypeName: findActivityType(savedWorkout.activityTypeId)?.name,
    targetDetails: savedWorkout.targetDetails ?? {},
    targetDurationMinutes: savedWorkout.targetDurationMinutes ?? null,
  };
}

export async function setWorkoutShared(savedWorkout, isOn) {
  for (const crew of getMyCrews()) {
    await callCrewFunction("crew_share_workout", {
      ...myAuthArguments(crew.code), p_workout_id: savedWorkout.id, p_workout: buildWorkoutToShare(savedWorkout), p_on: isOn,
    });
  }
  const sharedIds = new Set(data.sharedWorkoutIds ?? []);
  if (isOn) sharedIds.add(savedWorkout.id); else sharedIds.delete(savedWorkout.id);
  data.sharedWorkoutIds = [...sharedIds];
  saveData();
}

// Saves what a friend shared in this crew on this phone. Returns true when it changed.
export async function loadCrewSharedWorkouts(crewCode) {
  try {
    const sharedList = await callCrewFunction("crew_shared_get", { p_code: crewCode });
    const crew = findMyCrew(crewCode);
    if (!crew || !Array.isArray(sharedList) || JSON.stringify(crew.sharedWorkouts) === JSON.stringify(sharedList)) return false;
    crew.sharedWorkouts = sharedList;
    saveData();
    return true;
  } catch {
    return false;
  }
}

export function getSharedWorkoutsFrom(crewCode, memberId) {
  return (findMyCrew(crewCode)?.sharedWorkouts ?? []).filter((shared) => shared.member === memberId);
}

// A friend's custom activity type does not exist here, so it becomes "Other" with their type's name kept.
export function copySharedWorkoutToMine(sharedWorkout) {
  const isKnownType = Boolean(findActivityType(sharedWorkout.activityTypeId));
  const takenNames = new Set(data.savedWorkouts.map((savedWorkout) => savedWorkout.name));
  let newName = sharedWorkout.name;
  for (let copyNumber = 2; takenNames.has(newName); copyNumber += 1) newName = `${sharedWorkout.name} ${copyNumber}`;
  const targetDetails = structuredClone(sharedWorkout.targetDetails ?? {});
  if (!isKnownType && !targetDetails.activity_name) targetDetails.activity_name = sharedWorkout.activityTypeName;
  data.savedWorkouts.push({
    ...structuredClone(sharedWorkout), id: newId(), name: newName, targetDetails,
    activityTypeId: isKnownType ? sharedWorkout.activityTypeId : "other",
  });
  rememberExerciseNames((targetDetails.exercise_sets ?? []).map((exerciseSet) => exerciseSet.exercise_name));
  saveData();
}
