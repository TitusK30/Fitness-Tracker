// Your lift goals live inside your one weekly Strength workout, instead of being sessions of their own.
// The saved workout itself is never changed: the lifts join whenever it is shown or started, with the weight and reps
// "Plan toward a goal" asks for next. Logging Strength logs them too, so the goals move on by themselves.
// (plan-progression.js spaces a lift goal's steps by how often Strength comes up.)
import { isSameExercise } from "./goals.js";
import { getPlanGoals, isInStrengthWorkout, buildSessionTargets, buildSessionLogDetails, describeSessionTarget } from "./plan-progression.js";
import { findSavedWorkoutByKotName } from "./race-plan.js";

export const isStrengthWorkout = (savedWorkoutId) => Boolean(savedWorkoutId) && savedWorkoutId === findSavedWorkoutByKotName("Strength")?.id;

// goalText marks a lift that shows its goal's numbers. isAddedLift marks one that isn't in the saved workout.
// Added lifts go last, so the workout's own exercises keep their place (check-offs and swaps count on it).
export function addGoalLifts(exerciseSets) {
  const setsWithGoals = [...exerciseSets];
  for (const goal of getPlanGoals().filter(isInStrengthWorkout)) {
    const [nextSession] = buildSessionTargets(goal);
    if (!nextSession) continue;
    const [goalSet] = buildSessionLogDetails(goal, nextSession.value).exercise_sets;
    const goalText = `Goal ${describeSessionTarget(goal, nextSession.value)}`;
    const ownIndex = setsWithGoals.findIndex((exerciseSet) => isSameExercise(exerciseSet.exercise_name, goal.exerciseName));
    if (ownIndex < 0) { setsWithGoals.push({ ...goalSet, goalText, isAddedLift: true }); continue; }
    const { set_list: oldSetList, ...ownSet } = setsWithGoals[ownIndex];
    setsWithGoals[ownIndex] = { ...ownSet, ...goalSet, exercise_name: ownSet.exercise_name, weight_lbs: goalSet.weight_lbs ?? ownSet.weight_lbs, goalText };
  }
  return setsWithGoals;
}

// Any other saved workout comes back as it is.
export function withGoalLifts(savedWorkout) {
  if (!isStrengthWorkout(savedWorkout?.id)) return savedWorkout;
  return { ...savedWorkout, targetDetails: { ...savedWorkout.targetDetails, exercise_sets: addGoalLifts(savedWorkout.targetDetails?.exercise_sets ?? []) } };
}

// On screen and in the log the big lifts come first, while you are fresh.
export const putGoalLiftsFirst = (exercises) => [...exercises.filter((exercise) => exercise.isAddedLift), ...exercises.filter((exercise) => !exercise.isAddedLift)];

// "3 goal lifts", for the line under Strength. Empty when there are none.
export function describeGoalLifts(exerciseSets) {
  const goalLiftCount = exerciseSets.filter((exerciseSet) => exerciseSet.goalText).length;
  return goalLiftCount ? `${goalLiftCount} goal ${goalLiftCount === 1 ? "lift" : "lifts"}` : "";
}
