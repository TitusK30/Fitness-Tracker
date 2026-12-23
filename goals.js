// All goal, award and personal-record math lives here, so every screen shows the same numbers.
// Nothing in this file draws anything; goal-screens.js does the drawing.
import { listEverySet } from "./set-by-set.js";
import { data, newId, findActivityType, getTrainingLook, getSwimYards, isSwimType, POOL_LAP_YARDS, SPORT_COLORS } from "./store.js";
import { getCentralDate, getTodayCentralDate, getMondayOfThisCentralWeek, countDaysBetween, addDaysToDate, CREW_TIME_ZONE } from "./dates.js";
import { getMondayOfDate, computePersonalStreak } from "./streaks.js";
import { findMoveIdByName } from "./figures.js";
import { isMetricWeight, isMetricSwim, getWeightUnit, getSwimUnit, toShownWeight, toStoredWeight, toShownSwim, toStoredSwim, formatWeight, formatSwim } from "./units.js";

// ============================================================
// Goals
// ============================================================

// Each kind of goal. "scopes" are the ways to count it:
//   one   = best single effort (heaviest set, longest run)
//   total = added up from the day the goal starts
//   week  = hit a number of days every week until the deadline
export const GOAL_KINDS = [
  { id: "heavier", label: "Weight", moveId: "bench", color: "#6c4ee6", needs: "exercise", scopes: ["one"] },
  { id: "reps", label: "Reps", moveId: "pushup", color: "#c84f94", needs: "exercise", scopes: ["one"] },
  { id: "farther", label: "Distance", moveId: "bike", color: "#ee8a1f", needs: "distance-type", scopes: ["one", "total"] },
  { id: "faster", label: "Best time", moveId: "run", color: "#1fa35b", needs: "distance-type", scopes: ["one"] },
  { id: "time", label: "Minutes", moveId: "plank", color: "#2382e0", needs: "any-type", scopes: ["one", "total"] },
  { id: "showup", label: "Days", moveId: "jumpingjack", color: "#f2482f", needs: "any-type", scopes: ["week", "total"] },
];

export const RACE_DISTANCES = [
  { label: "1 mi", miles: 1 }, { label: "5K", miles: 3.1 }, { label: "10K", miles: 6.2 },
  { label: "Half", miles: 13.1 }, { label: "Full", miles: 26.2 },
];

// "Best time" goals are over a fixed distance, always saved in miles. Swims pick from pool distances.
export const YARDS_PER_MILE = 1760;
const YARD_SWIMS = [500, 1000].map((yards) => ({ label: `${yards} yd`, miles: yards / YARDS_PER_MILE }));
const METER_SWIMS = [400, 1500].map((meters) => ({ label: `${meters} m`, miles: (meters * 1.0936133) / YARDS_PER_MILE }));
export function listTimedDistances(goal) {
  if (!isSwimType(goal.activityTypeId)) return RACE_DISTANCES;
  return [...(isMetricSwim() ? METER_SWIMS : YARD_SWIMS), RACE_DISTANCES[0]];
}

// "1 mi", "5K", "500 yd"
export function describeGoalDistance(goal) {
  const usualDistance = listTimedDistances(goal).find((distance) => distance.miles === goal.distanceMiles);
  if (usualDistance) return usualDistance.label;
  return isSwimType(goal.activityTypeId) ? formatSwim(Math.round(goal.distanceMiles * YARDS_PER_MILE)) : `${goal.distanceMiles} mi`;
}

// Extra conditions a goal can add, all met in the same set (or the same workout) to count.
//   "225 lb" + reps 5 = a set of 5 or more at 225 or more
//   + sets 3 = three such sets in one workout
// "per" says where the condition is checked: "set" or "workout".
export const GOAL_CONDITIONS = [
  { id: "reps", label: "Reps", unit: "reps", per: "set", kinds: ["heavier"], startValue: 5, steps: [1, 5] },
  { id: "weight", label: "Weight", unit: "lb", per: "set", kinds: ["reps"], startValue: 135, steps: [5, 25] },
  { id: "sets", label: "Sets", unit: "sets", per: "workout", kinds: ["heavier", "reps"], startValue: 3, steps: [1] },
  { id: "underMinutes", label: "Under", unit: "min", per: "workout", kinds: ["farther"], scopes: ["one"], startValue: 30, steps: [0.25, 1], isClock: true },
  { id: "minMiles", label: "Miles", unit: "mi", per: "workout", kinds: ["time", "showup"], startValue: 3, steps: [0.5, 1] },
  { id: "minMinutes", label: "Minutes", unit: "min", per: "workout", kinds: ["showup"], startValue: 30, steps: [5, 15] },
];

export function findGoalCondition(conditionId) {
  return GOAL_CONDITIONS.find((condition) => condition.id === conditionId);
}

// The conditions this kind and scope of goal can take.
export function getConditionsForGoal(goal) {
  return GOAL_CONDITIONS.filter((condition) =>
    condition.kinds.includes(goal.kind) && (!condition.scopes || condition.scopes.includes(goal.scope)));
}

// Only the goal's conditions that still fit its kind and scope (older goals have none).
function getActiveConditions(goal) {
  const allowedIds = getConditionsForGoal(goal).map((condition) => condition.id);
  return (goal.conditions ?? []).filter((condition) => allowedIds.includes(condition.id));
}

function getConditionValue(goal, conditionId) {
  return getActiveConditions(goal).find((condition) => condition.id === conditionId)?.value ?? null;
}

// True when one workout meets every workout-level condition (time, miles, minutes).
function meetsWorkoutConditions(goal, workout) {
  const underMinutes = getConditionValue(goal, "underMinutes");
  const minMiles = getConditionValue(goal, "minMiles");
  const minMinutes = getConditionValue(goal, "minMinutes");
  if (underMinutes != null && !(workout.durationMinutes > 0 && workout.durationMinutes <= underMinutes)) return false;
  if (minMiles != null && !((workout.details?.distance_miles ?? 0) >= minMiles)) return false;
  if (minMinutes != null && !((workout.durationMinutes ?? 0) >= minMinutes)) return false;
  return true;
}

// True when one set meets every set-level condition (reps, weight).
function meetsSetConditions(goal, exerciseSet) {
  const minReps = getConditionValue(goal, "reps");
  const minWeight = getConditionValue(goal, "weight");
  if (minReps != null && !((exerciseSet.reps ?? 0) >= minReps)) return false;
  if (minWeight != null && !((exerciseSet.weight_lbs ?? 0) >= minWeight)) return false;
  return true;
}

// A goal wears its sport's color (lifts are strength); an "any workout" goal wears its metric's color.
export function getGoalColor(goal) {
  if (goal.exerciseName) return SPORT_COLORS.strength;
  if (goal.savedWorkoutId) return getTrainingLook(goal.activityTypeId, getGoalSubjectName(goal)).color;
  return findActivityType(goal.activityTypeId)?.color ?? findGoalKind(goal.kind).color;
}

export function findGoalKind(kindId) {
  return GOAL_KINDS.find((goalKind) => goalKind.id === kindId);
}

// Swim distance goals count yards, or laps if you pick laps (older swim goals were all laps).
// Everything else counts miles.
export function getSwimGoalUnit(goal) {
  return goal.swimUnit ?? "laps";
}

// One workout's distance in the goal's unit.
function getWorkoutDistance(goal, workout) {
  if (!isSwimType(goal.activityTypeId)) return workout.details?.distance_miles ?? 0;
  const yards = getSwimYards(workout.details);
  return getSwimGoalUnit(goal) === "laps" ? workout.details?.laps ?? yards / POOL_LAP_YARDS : yards;
}

export function getGoalUnit(goal) {
  if (goal.kind === "heavier") return "lb";
  if (goal.kind === "reps") return "reps";
  if (goal.kind === "farther") return isSwimType(goal.activityTypeId) ? getSwimGoalUnit(goal) : "mi";
  if (goal.kind === "faster") return "";
  if (goal.kind === "time") return "min";
  if (goal.savedWorkoutId) return "workouts";
  return goal.scope === "week" ? "wk" : "times";
}

// The unit as you read it: "kg" for a weight goal when you picked kilograms.
export function getGoalUnitLabel(goal) {
  const unit = getGoalUnit(goal);
  return { lb: getWeightUnit(), yd: getSwimUnit() }[unit] ?? unit;
}

// Goal numbers are saved in pounds and yards; these turn them into the number on screen and back.
export function toShownGoalValue(goal, value) {
  const unit = getGoalUnit(goal);
  return unit === "lb" ? toShownWeight(value) : unit === "yd" ? toShownSwim(value) : value;
}
export function toStoredGoalValue(goal, shownValue) {
  const unit = getGoalUnit(goal);
  return unit === "lb" ? toStoredWeight(shownValue) : unit === "yd" ? toStoredSwim(shownValue) : shownValue;
}

// "Bench press", "Run", "Any workout"
export function getGoalSubjectName(goal) {
  if (goal.exerciseName) return goal.exerciseName;
  if (goal.savedWorkoutId) return findWorkoutOfGoal(goal)?.name ?? goal.savedWorkoutName;
  if (goal.activityTypeId === "any") return "Any workout";
  return findActivityType(goal.activityTypeId)?.name ?? "Workout";
}

// "Bench press" matches "bench press", and a typed "Bench Press" matches the "Bench press" move.
export function isSameExercise(firstName, secondName) {
  if (String(firstName).toLowerCase() === String(secondName).toLowerCase()) return true;
  const firstMoveId = findMoveIdByName(firstName);
  return Boolean(firstMoveId) && firstMoveId === findMoveIdByName(secondName);
}

function isWorkoutOfGoalType(workout, goal) {
  if (goal.savedWorkoutId) return workout.savedWorkoutId === goal.savedWorkoutId;
  return goal.activityTypeId === "any" || workout.activityTypeId === goal.activityTypeId;
}

const getWorkoutMiles = (workout) => (isSwimType(workout.activityTypeId) ? getSwimYards(workout.details) / YARDS_PER_MILE : workout.details?.distance_miles);

// Pace-adjusted time for the goal distance, from any effort at least that long. Lower is better.
function findFastestTimeForDistance(workouts, goalMiles) {
  const finishTimes = workouts
    .filter((workout) => workout.durationMinutes && getWorkoutMiles(workout) >= goalMiles * 0.98)
    .map((workout) => workout.durationMinutes * (goalMiles / getWorkoutMiles(workout)));
  return finishTimes.length ? Math.min(...finishTimes) : null;
}

// Monday to Sunday weeks from the goal's start week through its deadline week.
export function getGoalWeekMondays(goal) {
  const firstMonday = getMondayOfDate(goal.startDate);
  const lastMonday = getMondayOfDate(goal.deadlineDate ?? addDaysToDate(goal.startDate, 7 * 8));
  const mondays = [];
  for (let monday = firstMonday; monday <= lastMonday; monday = addDaysToDate(monday, 7)) mondays.push(monday);
  return mondays;
}

// The number a goal is judged on, from a list of workouts. null means nothing logged yet.
export function measureGoal(goal, workouts = data.workouts) {
  const matchingWorkouts = workouts.filter((workout) => isWorkoutOfGoalType(workout, goal) && meetsWorkoutConditions(goal, workout));
  const sinceStart = matchingWorkouts.filter((workout) => getCentralDate(workout.performedAt) >= goal.startDate);
  const largestOf = (numbers) => (numbers.length ? Math.max(...numbers) : null);
  const sumOf = (numbers) => numbers.reduce((total, number) => total + number, 0);

  if (goal.kind === "heavier" || goal.kind === "reps") {
    // Only sets that meet every condition count, so a heavy single never counts toward "225 for 5".
    const fieldName = goal.kind === "heavier" ? "weight_lbs" : "reps";
    const setsNeeded = getConditionValue(goal, "sets") ?? 1;
    // With "3 sets", a workout's number is its 3rd best qualifying set (lines can repeat a set: "3 × 5").
    const bestPerWorkout = workouts.map((workout) => {
      const qualifyingValues = (workout.details?.exercise_sets ?? [])
        .filter((exerciseSet) => isSameExercise(exerciseSet.exercise_name, goal.exerciseName))
        // A line of "3 × 5 @ 185" is three sets.
        .flatMap(listEverySet)
        .filter((eachSet) => eachSet[fieldName] && meetsSetConditions(goal, eachSet))
        .map((eachSet) => eachSet[fieldName])
        .sort((first, second) => second - first);
      return qualifyingValues[setsNeeded - 1] ?? null;
    });
    return largestOf(bestPerWorkout.filter((value) => value != null));
  }
  if (goal.kind === "farther") {
    const distances = (goal.scope === "total" ? sinceStart : matchingWorkouts).map((workout) => getWorkoutDistance(goal, workout));
    return goal.scope === "total" ? sumOf(distances) : largestOf(distances.filter(Boolean));
  }
  if (goal.kind === "faster") return findFastestTimeForDistance(matchingWorkouts, goal.distanceMiles);
  if (goal.kind === "time") {
    const minutes = (goal.scope === "total" ? sinceStart : matchingWorkouts).map((workout) => workout.durationMinutes ?? 0);
    return goal.scope === "total" ? sumOf(minutes) : largestOf(minutes.filter(Boolean));
  }
  // Show up: total workouts since the start, or weeks where you hit your days-per-week.
  if (goal.scope === "total") return sinceStart.length;
  const workoutDates = new Set(sinceStart.map((workout) => getCentralDate(workout.performedAt)));
  return getGoalWeekMondays(goal).filter((monday) =>
    [0, 1, 2, 3, 4, 5, 6].filter((dayIndex) => workoutDates.has(addDaysToDate(monday, dayIndex))).length >= goal.perWeek).length;
}

// The number the goal counts toward. For "3 days a week" it is the number of weeks.
export function getGoalTarget(goal) {
  return goal.kind === "showup" && goal.scope === "week" ? getGoalWeekMondays(goal).length : goal.target;
}

// ---------- "KOT Hard, 2 times a week until Apr 9": one of your saved workouts as a goal ----------

// A "Days" goal counted in total, with savedWorkoutId and perWeek. Its target is every workout planned up to its date,
// so its % is workouts done out of workouts planned. Physical therapy is made of these (goal-group-sheet.js).
export const findWorkoutOfGoal = (goal) => data.savedWorkouts.find((savedWorkout) => savedWorkout.id === goal.savedWorkoutId);

// The first and the last week count whole.
const countWorkoutsAhead = (perWeek, deadlineDate) =>
  perWeek * Math.max(Math.floor(countDaysBetween(getMondayOfThisCentralWeek(), deadlineDate) / 7) + 1, 0);

export function makeWorkoutGoal(savedWorkout, { perWeek, deadlineDate, groupId }) {
  return {
    id: newId(), kind: "showup", scope: "total", savedWorkoutId: savedWorkout.id, savedWorkoutName: savedWorkout.name,
    exerciseName: null, activityTypeId: savedWorkout.activityTypeId, conditions: [], checkpointCount: 3, groupId,
    perWeek, target: countWorkoutsAhead(perWeek, deadlineDate), startValue: 0, startDate: getMondayOfThisCentralWeek(), deadlineDate, completedDate: null,
    planning: { autoAdjust: null, changes: [], missStreak: 0, pendingChange: null, nextValue: null, weekdays: [], timesPerWeek: perWeek },
  };
}

// Only the weeks ahead are counted again: what was planned in the weeks behind you stays planned.
export function changeWorkoutGoal(goal, { perWeek = goal.perWeek, deadlineDate = goal.deadlineDate }) {
  const target = goal.target - countWorkoutsAhead(goal.perWeek, goal.deadlineDate) + countWorkoutsAhead(perWeek, deadlineDate);
  Object.assign(goal, { perWeek, deadlineDate, target: Math.max(target, 1) });
  if (goal.planning) goal.planning.timesPerWeek = perWeek;
}

export const listWorkoutLogsInWeek = (savedWorkoutId, mondayDate) => data.workouts.filter((workout) => {
  const date = getCentralDate(workout.performedAt);
  return workout.savedWorkoutId === savedWorkoutId && date >= mondayDate && date <= addDaysToDate(mondayDate, 6);
});


// ---------- Starting point: where you begin, so nothing assumes 0 lb, 0 reps or 0 seconds ----------

// "One go" goals (heaviest set, most reps, fastest 5K, longest run) start from a number.
// Totals and "show up" goals count up from the day they start, so they begin at zero on purpose.
export function hasStartingPoint(goal) {
  return goal.scope === "one";
}

// Your logged best for this goal, or null with nothing logged.
export function findStartFromLogs(goal, workouts = data.workouts) {
  return hasStartingPoint(goal) ? measureGoal(goal, workouts) : null;
}

// A timed swim starts from the race plan's "Where you are now" swim, stretched to the goal's distance ("1 mi in 50:00").
// Null for other goals, without a race plan, or when that swim is already faster than the target.
export function findStartFromRacePlan(goal) {
  const { swimYards, swimMinutes } = data.racePlan?.baseline ?? {};
  if (goal.kind !== "faster" || !isSwimType(goal.activityTypeId) || !swimYards || !swimMinutes) return null;
  const startMinutes = roundGoalValue(goal, swimMinutes * (goal.distanceMiles * YARDS_PER_MILE / swimYards));
  return startMinutes > goal.target ? startMinutes : null;
}

// With nothing logged: your race plan's swim, else about 70% of the target (a slower time for "faster"), shown so you can fix it.
function guessStartWithoutLogs(goal) {
  const startFromRacePlan = findStartFromRacePlan(goal);
  if (startFromRacePlan != null) return startFromRacePlan;
  return roundGoalValue(goal, goal.kind === "faster" ? goal.target * 1.25 : goal.target * 0.7);
}

// Where a new goal starts from: your logged best, else a visible guess. Zero for totals.
export function measureGoalStart(goal) {
  if (!hasStartingPoint(goal)) return 0;
  return findStartFromLogs(goal) ?? guessStartWithoutLogs(goal);
}

// The start a goal really uses. Older goals saved 0 when nothing was logged yet; those use
// your best from before the goal began, else the guess. So does a timed swim you didn't set by hand,
// so it follows the race plan's starting swim when you change that.
export function getGoalStart(goal) {
  if (!hasStartingPoint(goal)) return goal.startValue ?? 0;
  const isStartSaved = goal.startValue != null && (goal.startValue !== 0 || goal.isStartSetByYou)
    && (goal.isStartSetByYou || findStartFromRacePlan(goal) == null);
  if (isStartSaved) return goal.startValue;
  const workoutsBeforeGoal = data.workouts.filter((workout) => getCentralDate(workout.performedAt) < goal.startDate);
  return findStartFromLogs(goal, workoutsBeforeGoal) ?? guessStartWithoutLogs(goal);
}

// Where you are now: your starting point, or better if you have logged better since you set it.
export function getCurrentLevel(goal) {
  const start = getGoalStart(goal);
  const startSetDate = goal.startValueDate ?? goal.startDate;
  const bestSinceStart = measureGoal(goal, data.workouts.filter((workout) => getCentralDate(workout.performedAt) >= startSetDate));
  if (bestSinceStart == null) return start;
  return goal.kind === "faster" ? Math.min(bestSinceStart, start) : Math.max(bestSinceStart, start);
}

// Checkpoints land on round numbers: 5 lb (or 2.5 kg), whole reps, a tenth of a mile, a 25-yard length, 15 seconds.
export function roundGoalValue(goal, value) {
  const unit = getGoalUnit(goal);
  if ((unit === "lb" && isMetricWeight()) || (unit === "yd" && isMetricSwim())) {
    const shownStep = unit === "lb" ? 2.5 : 25;
    return toStoredGoalValue(goal, Math.round(toShownGoalValue(goal, value) / shownStep) * shownStep);
  }
  const roundTo = unit === "lb" ? 5 : unit === "mi" ? 0.1 : unit === "yd" ? POOL_LAP_YARDS : goal.kind === "faster" ? 0.25 : 1;
  return Math.round(value / roundTo) * roundTo;
}

// Where a "best time" goal reads from: your logged time, or the starting time you set if that is faster.
export function getTimeNow(progress) {
  return Math.min(progress.current ?? progress.start, progress.start);
}

// ---------- "1,760 yd in 35:00" is about time, so it can turn into a best time goal ----------

export function getDistanceGoalMiles(goal) {
  return goal.target * ({ yd: 1 / YARDS_PER_MILE, laps: POOL_LAP_YARDS / YARDS_PER_MILE }[getGoalUnit(goal)] ?? 1);
}

export function isDistanceUnderTime(goal) {
  return goal.kind === "farther" && goal.scope === "one" && getConditionValue(goal, "underMinutes") != null;
}

// You can already go this far, so only the time is left to work on.
export function canAlreadyGoTheDistance(goal) {
  const longest = measureGoal({ ...goal, conditions: [] });
  return Math.max(longest ?? 0, goal.isStartSetByYou ? goal.startValue : 0) >= goal.target * 0.98;
}

// The same goal counted in time: checkpoints and "now" become times too.
export function makeBestTimeGoal(goal) {
  const timeGoal = { ...goal, kind: "faster", distanceMiles: getDistanceGoalMiles(goal), target: getConditionValue(goal, "underMinutes"), conditions: [], isStartSetByYou: false };
  timeGoal.startValue = measureGoalStart(timeGoal);
  return timeGoal;
}

export function getGoalProgress(goal) {
  const isLowerBetter = goal.kind === "faster";
  const current = measureGoal(goal);
  const target = getGoalTarget(goal);
  const start = getGoalStart(goal);
  const isReached = (value) => value != null && (isLowerBetter ? value <= target : value >= target - 0.01); // a hair of slack for kg and meters
  const isDone = isReached(current);

  const fullDistance = target - start;
  let fraction = current == null ? 0 : fullDistance === 0 ? (isDone ? 1 : 0) : (current - start) / fullDistance;
  fraction = isDone ? 1 : Math.min(Math.max(fraction, 0), 0.99);

  // Checkpoints sit evenly between the start and the target, in value and in date.
  const checkpointCount = goal.checkpointCount ?? 0;
  const totalDays = goal.deadlineDate ? Math.max(countDaysBetween(goal.startDate, goal.deadlineDate), 1) : null;
  const checkpoints = [];
  for (let checkpointNumber = 1; checkpointNumber <= checkpointCount; checkpointNumber++) {
    const shareOfTheWay = checkpointNumber / (checkpointCount + 1);
    const value = roundGoalValue(goal, start + fullDistance * shareOfTheWay);
    const isHit = current != null && (isLowerBetter ? current <= value : current >= value);
    const date = totalDays ? addDaysToDate(goal.startDate, Math.round(totalDays * shareOfTheWay)) : null;
    checkpoints.push({ value, date, shareOfTheWay, isHit });
  }

  // On pace when you are at least as far along as the calendar is.
  const todayDate = getTodayCentralDate();
  const daysLeft = goal.deadlineDate ? countDaysBetween(todayDate, goal.deadlineDate) : null;
  let paceState = null;
  if (!isDone && totalDays) {
    const shareOfTimeGone = Math.min(Math.max(countDaysBetween(goal.startDate, todayDate) / totalDays, 0), 1);
    paceState = daysLeft < 0 ? "missed" : fraction + 0.05 >= shareOfTimeGone ? (fraction >= shareOfTimeGone + 0.15 ? "ahead" : "on") : "behind";
  }

  return { current, start, target, fraction, isDone, checkpoints, daysLeft, paceState, unit: getGoalUnit(goal) };
}

// "24:10" for minutes like 24.17; plain numbers otherwise ("13.1", "225").
export function formatGoalValue(goal, value) {
  if (value == null) return "–";
  if (goal.kind === "faster") return formatMinutesAsClock(value);
  if (getGoalUnit(goal) === "lb" && isMetricWeight()) return String(toShownWeight(value));
  return getGoalUnit(goal) === "mi" ? String(Math.round(value * 10) / 10) : String(Math.round(toShownGoalValue(goal, value)));
}

export function formatMinutesAsClock(minutes) {
  const totalSeconds = Math.round(minutes * 60);
  const hours = Math.floor(totalSeconds / 3600);
  const minutesPart = Math.floor((totalSeconds % 3600) / 60);
  const secondsPart = String(totalSeconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutesPart).padStart(2, "0")}:${secondsPart}` : `${minutesPart}:${secondsPart}`;
}


// ============================================================
// Awards: ladders you climb from your own workouts (personal only, never compared)
// ============================================================

function getCentralHour(timestamp) {
  return Number(new Date(timestamp).toLocaleString("en-US", { timeZone: CREW_TIME_ZONE, hour: "numeric", hour12: false })) % 24;
}

function sumWorkoutField(readNumber) {
  return data.workouts.reduce((total, workout) => total + (readNumber(workout) || 0), 0);
}

function countDistinctMoves() {
  const moveNames = new Set();
  for (const workout of data.workouts) {
    moveNames.add(`type:${workout.activityTypeId}`);
    for (const exerciseSet of workout.details?.exercise_sets ?? []) moveNames.add(exerciseSet.exercise_name.toLowerCase());
  }
  return moveNames.size;
}

// stepLabels are shown on the medals instead of the plain numbers.
export const AWARD_LADDERS = [
  { id: "workouts", name: "Workouts", moveId: "jumpingjack", color: "#f2482f", steps: [1, 10, 25, 50, 100, 250, 500],
    measure: () => data.workouts.length },
  { id: "streak", name: "Week streak", moveId: "run", color: "#ff9a1f", unit: "wk", steps: [2, 4, 8, 12, 26, 52],
    measure: () => computePersonalStreak({
      workoutDates: data.workouts.map((workout) => getCentralDate(workout.performedAt)),
      weeklyGoals: data.weeklyGoals, outWeeks: data.outWeeks,
    }).longest },
  { id: "miles", name: "Miles", moveId: "bike", get color() { return SPORT_COLORS.bike; }, unit: "mi", steps: [10, 26.2, 50, 100, 250, 500, 1000],
    measure: () => sumWorkoutField((workout) => workout.details?.distance_miles) },
  { id: "longest-run", name: "Longest run", moveId: "run", get color() { return SPORT_COLORS.run; }, unit: "mi",
    steps: RACE_DISTANCES.map((raceDistance) => raceDistance.miles), stepLabels: RACE_DISTANCES.map((raceDistance) => raceDistance.label),
    measure: () => Math.max(0, ...data.workouts.filter((workout) => workout.activityTypeId === "run").map((workout) => workout.details?.distance_miles ?? 0)) },
  { id: "heaviest", name: "Heaviest lift", moveId: "deadlift", color: "#6c4ee6", unit: "lb", steps: [95, 135, 185, 225, 315, 405, 495],
    measure: () => Math.max(0, ...data.workouts.flatMap((workout) => workout.details?.exercise_sets ?? []).map((exerciseSet) => exerciseSet.weight_lbs ?? 0)) },
  { id: "laps", name: "Laps", moveId: "swim", color: "#2382e0", steps: [50, 100, 250, 500, 1000, 2500],
    measure: () => sumWorkoutField((workout) => workout.activityTypeId === "swim" ? getSwimYards(workout.details) / POOL_LAP_YARDS : 0) },
  { id: "hours", name: "Hours", moveId: "plank", color: "#159c92", unit: "h", steps: [1, 5, 10, 25, 50, 100, 250],
    measure: () => sumWorkoutField((workout) => workout.durationMinutes) / 60 },
  { id: "variety", name: "Variety", moveId: "greatest", color: "#c84f94", steps: [3, 10, 25, 50],
    measure: countDistinctMoves },
  { id: "early-bird", name: "Early bird", moveId: "walk", color: "#e0b21f", steps: [1, 10, 25, 50],
    measure: () => data.workouts.filter((workout) => getCentralHour(workout.performedAt) < 7).length },
  { id: "night-owl", name: "Night owl", moveId: "stretch", color: "#7d6bf0", steps: [1, 10, 25, 50],
    measure: () => data.workouts.filter((workout) => getCentralHour(workout.performedAt) >= 21).length },
  { id: "goals-hit", name: "Goals hit", moveId: "overhead", color: "#ffd25a", steps: [1, 3, 5, 10, 25],
    measure: () => (data.goals ?? []).filter((goal) => goal.completedDate).length },
];

export function computeAwardLadders() {
  return AWARD_LADDERS.map((ladder) => {
    const value = ladder.measure();
    const earnedStepCount = ladder.steps.filter((step) => value >= step).length;
    return { ...ladder, color: ladder.color, value, earnedStepCount, nextStep: ladder.steps[earnedStepCount] ?? null };
  });
}

// "workouts:10", "miles:26.2"... one key per medal earned.
export function getEarnedAwardKeys() {
  return computeAwardLadders().flatMap((ladder) =>
    ladder.steps.slice(0, ladder.earnedStepCount).map((step) => `${ladder.id}:${step}`));
}


// ============================================================
// Personal records (your bests, shown as a high-five)
// ============================================================

export function findPersonalRecords() {
  const records = [];

  // Heaviest set for every exercise you have logged.
  const heaviestByExercise = new Map();
  for (const exerciseSet of data.workouts.flatMap((workout) => workout.details?.exercise_sets ?? [])) {
    if (!exerciseSet.weight_lbs) continue;
    const key = exerciseSet.exercise_name.toLowerCase();
    if (!heaviestByExercise.has(key) || exerciseSet.weight_lbs > heaviestByExercise.get(key).weight_lbs) heaviestByExercise.set(key, exerciseSet);
  }
  for (const exerciseSet of [...heaviestByExercise.values()].sort((a, b) => b.weight_lbs - a.weight_lbs)) {
    records.push({ name: exerciseSet.exercise_name, exerciseName: exerciseSet.exercise_name, valueText: formatWeight(exerciseSet.weight_lbs) });
  }

  // Longest and fastest for each distance type, and longest swim in yards.
  const typeIds = [...new Set(data.workouts.map((workout) => workout.activityTypeId))];
  for (const activityTypeId of typeIds) {
    const typeWorkouts = data.workouts.filter((workout) => workout.activityTypeId === activityTypeId);
    const typeName = findActivityType(activityTypeId)?.name ?? "Workout";
    const longestMiles = Math.max(0, ...typeWorkouts.map((workout) => workout.details?.distance_miles ?? 0));
    if (longestMiles) records.push({ name: `Longest ${typeName.toLowerCase()}`, activityTypeId, valueText: `${longestMiles} mi` });
    const fastestMile = isSwimType(activityTypeId) ? null : findFastestTimeForDistance(typeWorkouts, 1);
    if (fastestMile) records.push({ name: `Fastest mile pace`, activityTypeId, valueText: `${formatMinutesAsClock(fastestMile)} /mi` });
    const longestSwimYards = isSwimType(activityTypeId) ? Math.max(0, ...typeWorkouts.map((workout) => getSwimYards(workout.details))) : 0;
    if (longestSwimYards) records.push({ name: `Longest swim`, activityTypeId, valueText: formatSwim(longestSwimYards) });
  }

  const longestSession = data.workouts.reduce((longest, workout) =>
    (workout.durationMinutes ?? 0) > (longest?.durationMinutes ?? 0) ? workout : longest, null);
  if (longestSession) records.push({ name: "Longest session", activityTypeId: longestSession.activityTypeId, valueText: `${longestSession.durationMinutes} min` });
  return records;
}
