// The numbers behind four quiet extras: the new-bests feed, the body log, the race forecast, and the weekly recap.
// Everything is worked out from logs (nothing extra is stored except body entries and dismissed recaps).
import { data, saveData, findActivityType, isSwimType, getSwimYards } from "./store.js";
import { formatWeight, formatSwim } from "./units.js";
import { getCentralDate, getTodayCentralDate, getMondayOfThisCentralWeek, addDaysToDate, countDaysBetween } from "./dates.js";
import { formatMinutesAsClock } from "./goals.js";
import { projectFinish } from "./race-plan.js";
import { addUpWorkouts } from "./week-stats.js";

// ============================================================
// 1. New bests: every time you beat your own earlier best
// ============================================================

// Walks the logs oldest to newest. A first-ever number is a starting line, not a best.
export function findBestsTimeline(workouts = data.workouts) {
  const oldestFirst = [...workouts].sort((a, b) => a.performedAt.localeCompare(b.performedAt));
  const bestSoFar = new Map();   // "lift:bench press" -> best value; lower is better only for pace
  const bests = [];

  const noteValue = (workout, recordKey, title, value, valueText, { lowerIsBetter = false } = {}) => {
    const previousBest = bestSoFar.get(recordKey);
    const isBetter = previousBest === undefined || (lowerIsBetter ? value < previousBest : value > previousBest);
    if (!isBetter) return;
    bestSoFar.set(recordKey, value);
    if (previousBest === undefined) return;
    bests.push({ key: `${getCentralDate(workout.performedAt)}|${recordKey}|${valueText}`, date: getCentralDate(workout.performedAt),
      title, valueText, activityTypeId: workout.activityTypeId });
  };

  for (const workout of oldestFirst) {
    const details = workout.details ?? {};
    const typeName = findActivityType(workout.activityTypeId)?.name ?? "Workout";

    const heaviestInThisWorkout = new Map();
    for (const exerciseSet of details.exercise_sets ?? []) {
      if (!exerciseSet.weight_lbs) continue;
      const exerciseKey = exerciseSet.exercise_name.toLowerCase();
      if (exerciseSet.weight_lbs > (heaviestInThisWorkout.get(exerciseKey)?.weight_lbs ?? 0)) heaviestInThisWorkout.set(exerciseKey, exerciseSet);
    }
    for (const [exerciseKey, exerciseSet] of heaviestInThisWorkout) {
      noteValue(workout, `lift:${exerciseKey}`, exerciseSet.exercise_name, exerciseSet.weight_lbs, formatWeight(exerciseSet.weight_lbs));
    }

    const miles = Number(details.distance_miles) || 0;
    if (miles) noteValue(workout, `miles:${workout.activityTypeId}`, `Longest ${typeName.toLowerCase()}`, miles, `${miles} mi`);
    if (miles >= 0.98 && workout.durationMinutes) {
      const minutesPerMile = workout.durationMinutes / miles;
      noteValue(workout, `pace:${workout.activityTypeId}`, `Fastest ${typeName.toLowerCase()} pace`, minutesPerMile, `${formatMinutesAsClock(minutesPerMile)} /mi`, { lowerIsBetter: true });
    }
    if (isSwimType(workout.activityTypeId) && getSwimYards(details)) {
      const yards = getSwimYards(details);
      noteValue(workout, `yards:${workout.activityTypeId}`, "Longest swim", yards, formatSwim(yards));
    }
    if (workout.durationMinutes) noteValue(workout, "session", "Longest session", workout.durationMinutes, `${workout.durationMinutes} min`);
  }
  return bests.sort((a, b) => b.date.localeCompare(a.date));
}

export function getNewBestKeysNotYetSeen() {
  const seenKeys = data.seenBestKeys ?? [];
  return findBestsTimeline().map((best) => best.key).filter((key) => !seenKeys.includes(key));
}

export function markAllBestsSeen() {
  data.seenBestKeys = findBestsTimeline().map((best) => best.key);
  saveData();
}

// Bests you already had before this update arrive quietly.
if (!data.seenBestKeys) markAllBestsSeen();


// ============================================================
// 2. Body log: weight and tape measurements (all optional)
// ============================================================

export const BODY_MEASURES = [
  { id: "weightLbs", label: "Weight", unit: "lb" },
  { id: "waist", label: "Waist", unit: "in" },
  { id: "chest", label: "Chest", unit: "in" },
  { id: "arms", label: "Arms", unit: "in" },
  { id: "hips", label: "Hips", unit: "in" },
  { id: "thighs", label: "Thighs", unit: "in" },
];

export function getBodyEntries() {
  return [...(data.bodyLog ?? [])].sort((a, b) => a.date.localeCompare(b.date));
}

// One entry per day. Only the numbers you typed change; an emptied box removes that number.
export function saveBodyEntry(entryDate, numbersByMeasureId) {
  const entry = (data.bodyLog ??= []).find((eachEntry) => eachEntry.date === entryDate) ?? { date: entryDate };
  for (const measure of BODY_MEASURES) {
    if (!(measure.id in numbersByMeasureId)) continue;
    const number = numbersByMeasureId[measure.id];
    if (number > 0) entry[measure.id] = number; else delete entry[measure.id];
  }
  data.bodyLog = data.bodyLog.filter((eachEntry) => eachEntry !== entry);
  if (BODY_MEASURES.some((measure) => entry[measure.id])) data.bodyLog.push(entry);
  saveData();
}

// Dated numbers for one measure, oldest first.
export function getBodySeries(measureId) {
  return getBodyEntries().filter((entry) => entry[measureId]).map((entry) => ({ date: entry.date, value: entry[measureId] }));
}


// ============================================================
// 3. Race countdown and predicted finish
// ============================================================

// null when there is no race plan or the race has passed.
export function getRaceForecast() {
  const racePlan = data.racePlan;
  if (!racePlan) return null;
  const daysToRace = countDaysBetween(getTodayCentralDate(), racePlan.raceDate);
  if (daysToRace < 0) return null;
  let predictedMinutes = null;
  try { predictedMinutes = projectFinish(racePlan).totalMinutes; } catch { predictedMinutes = null; }
  const goalMinutes = racePlan.goalMinutes ?? null;
  return {
    raceType: racePlan.raceType, daysToRace, weeksToRace: Math.ceil(daysToRace / 7),
    predictedMinutes, goalMinutes,
    // minutes ahead of (negative) or behind (positive) the goal
    minutesOverGoal: predictedMinutes !== null && goalMinutes ? predictedMinutes - goalMinutes : null,
  };
}


// ============================================================
// 4. Weekly recap: Sunday, and Monday for the week that just ended
// ============================================================

export function getRecapWeekMonday() {
  const thisMonday = getMondayOfThisCentralWeek();
  if (getTodayCentralDate() === addDaysToDate(thisMonday, 6)) return thisMonday;
  if (getTodayCentralDate() === thisMonday) return addDaysToDate(thisMonday, -7);
  return null;
}

// What the recap card shows, or null when it is not time, was dismissed, or nothing was logged that week.
export function getWeeklyRecap() {
  const mondayDate = getRecapWeekMonday();
  if (!mondayDate || (data.dismissedRecapWeeks ?? []).includes(mondayDate)) return null;
  const lastDate = addDaysToDate(mondayDate, 6);
  const weeksWorkouts = data.workouts.filter((workout) => {
    const workoutDate = getCentralDate(workout.performedAt);
    return workoutDate >= mondayDate && workoutDate <= lastDate;
  });
  if (weeksWorkouts.length === 0) return null;
  return {
    mondayDate, totals: addUpWorkouts(weeksWorkouts),
    activeDays: new Set(weeksWorkouts.map((workout) => getCentralDate(workout.performedAt))).size,
    bestCount: findBestsTimeline().filter((best) => best.date >= mondayDate && best.date <= lastDate).length,
  };
}

export function dismissRecap(mondayDate) {
  data.dismissedRecapWeeks = [...(data.dismissedRecapWeeks ?? []), mondayDate];
  saveData();
}
