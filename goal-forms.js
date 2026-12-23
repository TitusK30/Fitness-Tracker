// The simple questions the goal builder asks, and the goal they make. Nothing here draws or saves.
//   A lift      weight, reps and sets: "225 lb for 5 reps"
//   A distance  how far, and how fast if you want a time: "5K in 25:00"
// How goals are saved has not changed (see GOAL_KINDS in goals.js), so one question can end up as different kinds:
//   a lift      = "heavier" with a reps rule, or "reps" for a bodyweight move
//   a distance  = "faster" once you can go that far, else "farther" (with a time limit) until you can
import { data, isSwimType, POOL_LAP_YARDS } from "./store.js";
import { findMove, findMoveIdByName } from "./figures.js";
import { getDistanceGoalMiles, getSwimGoalUnit, hasStartingPoint, isSameExercise, measureGoal, roundGoalValue, YARDS_PER_MILE } from "./goals.js";
import { listEverySet } from "./set-by-set.js";
import { describeMoveEquipment } from "./move-picker.js";

const USUAL_REPS = 5;
const DISTANCE_TO_START = { run: 3.1, bike: 20 };
const SWIM_YARDS_TO_START = 1000;
const MINUTES_PER_MILE_TO_START = { run: 10, bike: 4 };
const SWIM_MINUTES_PER_MILE = 40;

export const isLiftGoal = (goal) => ["heavier", "reps"].includes(goal.kind);
export const isDistanceGoal = (goal) => goal.kind === "faster" || (goal.kind === "farther" && goal.scope === "one");

const getRule = (goal, ruleId) => (goal.conditions ?? []).find((condition) => condition.id === ruleId)?.value ?? null;
const makeRules = (rules) => Object.entries(rules).filter(([, value]) => value != null).map(([id, value]) => ({ id, value }));


// ============================================================
// A lift
// ============================================================

// weight is null for a bodyweight goal ("20 push-ups").
export function readLift(goal) {
  return goal.kind === "reps"
    ? { weight: getRule(goal, "weight"), reps: goal.target, sets: getRule(goal, "sets") ?? 1 }
    : { weight: goal.target, reps: getRule(goal, "reps") ?? 1, sets: getRule(goal, "sets") ?? 1 };
}

// The goal's fields after changing the weight, the reps or the sets.
export function changeLift(goal, changes) {
  const { weight, reps, sets } = { ...readLift(goal), ...changes };
  const setsRule = sets > 1 ? sets : null;
  // An older "10 reps at 135 lb" goal keeps climbing in reps; everything else with a weight climbs in weight.
  if (weight == null || (goal.kind === "reps" && getRule(goal, "weight") != null)) {
    return { kind: "reps", target: reps, conditions: makeRules({ weight, sets: setsRule }) };
  }
  // An older goal without a reps rule counts any set. It stays that way until you pick reps.
  const hasRepsRule = "reps" in changes || goal.kind === "reps" || getRule(goal, "reps") != null;
  return { kind: "heavier", target: weight, conditions: makeRules({ reps: hasRepsRule ? reps : null, sets: setsRule }) };
}

const listLoggedSets = (exerciseName) => data.workouts.flatMap((workout) => workout.details?.exercise_sets ?? [])
  .filter((exerciseSet) => isSameExercise(exerciseSet.exercise_name, exerciseName)).flatMap(listEverySet);

// Push-ups and pull-ups can be a goal without a weight. A bench press can't: reps mean nothing without the weight.
export function canBeBodyweight(exerciseName) {
  const sets = listLoggedSets(exerciseName);
  const move = findMove(findMoveIdByName(exerciseName));
  return (move && describeMoveEquipment(move) === "Bodyweight") || (sets.length > 0 && !sets.some((set) => set.weight_lbs));
}

export function makeLiftFields(goal, isBodyweight = canBeBodyweight(goal.exerciseName) && !listLoggedSets(goal.exerciseName).some((set) => set.weight_lbs)) {
  if (isBodyweight) {
    const repsGoal = { ...goal, kind: "reps", scope: "one", conditions: [] };
    return { kind: "reps", scope: "one", conditions: [], target: suggestTarget(repsGoal) };
  }
  const weightedSets = listLoggedSets(goal.exerciseName).filter((set) => set.weight_lbs && set.reps);
  const mostReps = Math.max(0, ...weightedSets.map((set) => set.reps));
  const reps = mostReps ? Math.min(USUAL_REPS, mostReps) : USUAL_REPS;
  const weightGoal = { ...goal, kind: "heavier", scope: "one", conditions: makeRules({ reps }) };
  return { kind: "heavier", scope: "one", conditions: weightGoal.conditions, target: suggestTarget(weightGoal) };
}


// ============================================================
// A run, ride or swim
// ============================================================

const keepFourDecimals = (value) => Math.round(value * 10000) / 10000;

export function milesToGoalUnit(goal, miles) {
  if (!isSwimType(goal.activityTypeId)) return keepFourDecimals(miles);
  const yards = miles * YARDS_PER_MILE;
  return keepFourDecimals(getSwimGoalUnit(goal) === "laps" ? yards / POOL_LAP_YARDS : yards);
}

// minutes is null when only the distance counts.
export function readDistance(goal) {
  return goal.kind === "faster" ? { miles: goal.distanceMiles, minutes: goal.target }
    : { miles: getDistanceGoalMiles(goal), minutes: getRule(goal, "underMinutes") };
}

// The goal's fields after changing how far, or how fast.
export function changeDistance(goal, changes) {
  const before = readDistance(goal);
  const { miles, minutes } = { ...before, ...changes };
  const farther = { kind: "farther", scope: "one", target: milesToGoalUnit(goal, miles), conditions: makeRules({ underMinutes: minutes }) };
  if (minutes == null) return farther;
  const isOnlyANewTime = before.minutes != null && miles === before.miles;
  if (isOnlyANewTime ? goal.kind === "faster" : canGoThatFar({ ...goal, ...farther })) return { kind: "faster", scope: "one", target: minutes, distanceMiles: miles, conditions: [] };
  return farther;
}

// Yes with nothing logged too: then nobody knows better than you.
function canGoThatFar(goal) {
  const longest = measureGoal({ ...goal, conditions: [] });
  return longest == null || longest >= goal.target * 0.98;
}

export function makeDistanceFields(goal) {
  const miles = isSwimType(goal.activityTypeId) ? SWIM_YARDS_TO_START / YARDS_PER_MILE : DISTANCE_TO_START[goal.activityTypeId] ?? DISTANCE_TO_START.run;
  return changeDistance({ ...goal, kind: "farther", scope: "one", target: milesToGoalUnit(goal, miles), conditions: [] }, { minutes: suggestMinutes(goal, miles) });
}

export function suggestMinutes(goal, miles) {
  return suggestTarget({ ...goal, kind: "faster", scope: "one", distanceMiles: miles, conditions: [] });
}


// ============================================================
// A starting target a little past your best, so most goals need one small turn
// ============================================================

export function suggestTarget(goal) {
  if (goal.scope === "total") return { farther: isSwimType(goal.activityTypeId) ? (getSwimGoalUnit(goal) === "laps" ? 1000 : 25000) : 100, time: 1000 }[goal.kind] ?? 50;
  const best = hasStartingPoint(goal) ? measureGoal(goal) : null;
  if (goal.kind === "heavier") return roundGoalValue(goal, best ? best + 10 : 135);
  if (goal.kind === "reps") return best ? best + 5 : 10;
  if (goal.kind === "faster") {
    const usualPace = isSwimType(goal.activityTypeId) ? SWIM_MINUTES_PER_MILE : MINUTES_PER_MILE_TO_START[goal.activityTypeId] ?? MINUTES_PER_MILE_TO_START.run;
    return roundGoalValue(goal, best ? best * 0.95 : goal.distanceMiles * usualPace);
  }
  if (goal.kind === "time") return best ? roundGoalValue(goal, best + 15) : 60;
  return 50; // show up every week: the days per week are what counts
}
