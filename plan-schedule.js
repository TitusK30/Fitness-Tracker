// The one place that knows how a plan is laid out. Each plan is one of two kinds (plan.layout):
//   "week"  a Mon-Sun grid. plan.days[1..7] = [savedWorkoutIds], 1 = Monday. A blank day is a rest day.
//           It repeats every week. A single week can have its own version: plan.weekVersions[its Monday] = days.
//   "list"  just the workouts, done in any order on any day. plan.listIds = [savedWorkoutIds].
//           The checks start over every Monday. No day order, and nothing waits on anything.
//
// A day is only ever done when something was logged that day, or you marked it done yourself
// (data.markedDoneDates). Nothing is assumed, and no day waits on the day before it.
import { data, saveData } from "./store.js";
import { getMondayOfThisCentralWeek, getCentralDate, addDaysToDate } from "./dates.js";

const DAY_LETTERS_MONDAY_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function makeEmptyPlan() {
  return { name: "My plan", startDate: getMondayOfThisCentralWeek(), numberOfWeeks: null, layout: "week", days: {} };
}

export function ensurePlan() {
  if (!data.plan) data.plan = makeEmptyPlan();
  return data.plan;
}

export function isListPlan() {
  return data.plan?.layout === "list";
}

// Nothing on it yet: no day, no week version and no list has a workout.
export function isPlanEmpty() {
  const plan = data.plan;
  if (!plan) return true;
  if (isListPlan()) return !(plan.listIds ?? []).length;
  return ![plan.days, ...Object.values(plan.weekVersions ?? {})].some((days) => Object.values(days ?? {}).flat().length);
}

// Older versions had a "Day 1…N" plan. It's gone: such a plan goes back to Mon-Sun once.
// If the Mon-Sun week is empty, Day 1-7 fill Mon-Sun so the week isn't blank.
// Saved workouts, logs and goals are never touched; only the plan's Day list is dropped.
// Day 1…N plan goals keep their training days as weekdays.
export function removeDayOneToNOnce() {
  const plan = data.plan;
  if (plan && (plan.mode || plan.sequenceDays)) {
    const weekHasWorkouts = [1, 2, 3, 4, 5, 6, 7].some((dayOfWeek) => [].concat(plan.days?.[dayOfWeek] ?? []).length);
    if (!weekHasWorkouts) {
      plan.days = {};
      (plan.sequenceDays ?? []).slice(0, 7).forEach((sequenceDay, dayIndex) => {
        if (sequenceDay.savedWorkoutIds?.length) plan.days[dayIndex + 1] = [...sequenceDay.savedWorkoutIds];
      });
    }
    for (const oldField of ["mode", "sequenceDays", "currentDayIndex", "currentStepKey", "lastFinishedDate", "lastFinishedDayIndex", "lastFinishedStepKey", "wasPutBackToWeekdays"]) delete plan[oldField];
  }
  for (const goal of data.goals ?? []) if (goal.planning?.mode) delete goal.planning.mode;
  saveData();
}


// ---------- Week grid: the workouts on a day ----------

export function hasOwnWeekVersion(mondayDate) {
  return Boolean(data.plan?.weekVersions?.[mondayDate]);
}

function getDaysOfWeek(mondayDate) {
  return data.plan?.weekVersions?.[mondayDate] ?? data.plan?.days ?? {};
}

// Older plans saved one id per day, so a single id is read as a list of one.
export function getPlanDayIds(dayOfWeek, mondayDate = getMondayOfThisCentralWeek()) {
  if (isListPlan()) return [];
  return [].concat(getDaysOfWeek(mondayDate)[dayOfWeek] ?? []);
}

// This week's days are the repeating plan. Changing any other week (or a week that already has
// its own version) only changes that week.
export function setPlanDayIds(dayOfWeek, savedWorkoutIds, mondayDate = getMondayOfThisCentralWeek()) {
  const plan = ensurePlan();
  if (mondayDate !== getMondayOfThisCentralWeek() && !hasOwnWeekVersion(mondayDate)) {
    plan.weekVersions = { ...plan.weekVersions, [mondayDate]: structuredClone(plan.days) };
  }
  const days = getDaysOfWeek(mondayDate);
  if (savedWorkoutIds.length) days[dayOfWeek] = savedWorkoutIds;
  else delete days[dayOfWeek];
}

// Weeks that are over don't need their own version any more.
export function forgetPastWeekVersions() {
  const oldestKept = addDaysToDate(getMondayOfThisCentralWeek(), -7);
  for (const mondayDate of Object.keys(data.plan?.weekVersions ?? {})) {
    if (mondayDate < oldestKept) delete data.plan.weekVersions[mondayDate];
  }
}


// ---------- Workout list: any order, any day ----------

export function getListIds() {
  return isListPlan() ? [...(data.plan.listIds ?? [])] : [];
}

export function setListIds(savedWorkoutIds) {
  ensurePlan().listIds = savedWorkoutIds;
}

// This week's list: [{ savedWorkout, listIndex, doneWorkout }]. A workout listed twice needs two logs.
export function getListProgress() {
  const mondayDate = getMondayOfThisCentralWeek();
  const logsThisWeek = data.workouts
    .filter((workout) => getCentralDate(workout.performedAt) >= mondayDate)
    .sort((a, b) => a.performedAt.localeCompare(b.performedAt));
  return getListIds().map((savedWorkoutId, listIndex) => {
    const logIndex = logsThisWeek.findIndex((workout) => workout.savedWorkoutId === savedWorkoutId);
    const doneWorkout = logIndex < 0 ? null : logsThisWeek.splice(logIndex, 1)[0];
    return { savedWorkout: data.savedWorkouts.find((each) => each.id === savedWorkoutId), listIndex, doneWorkout };
  }).filter((entry) => entry.savedWorkout);
}


// ---------- A saved workout anywhere in the plan ----------

// Every day map the plan holds: the repeating week (key "") and each week's own version (key = its Monday).
function getAllDayMaps() {
  return Object.entries({ "": data.plan?.days ?? {}, ...data.plan?.weekVersions });
}

// Where a workout sits, so Undo can put it back: [{ mapKey, dayOfWeek, index }], or { mapKey: "list", index }.
export function findPlanSpots(savedWorkoutId) {
  const spots = getAllDayMaps().flatMap(([mapKey, days]) => Object.keys(days).flatMap((dayOfWeek) =>
    [].concat(days[dayOfWeek]).flatMap((plannedId, index) => (plannedId === savedWorkoutId ? [{ mapKey, dayOfWeek, index }] : []))));
  (data.plan?.listIds ?? []).forEach((plannedId, index) => { if (plannedId === savedWorkoutId) spots.push({ mapKey: "list", index }); });
  return spots;
}

export function putBackInPlan(savedWorkoutId, planSpots = []) {
  if (!data.plan) return;
  for (const { mapKey, dayOfWeek, index } of planSpots) {
    if (mapKey === "list") { (data.plan.listIds ??= []).splice(index, 0, savedWorkoutId); continue; }
    const days = mapKey ? data.plan.weekVersions?.[mapKey] : data.plan.days;
    if (!days) continue;
    const plannedIds = [].concat(days[dayOfWeek] ?? []);
    plannedIds.splice(index, 0, savedWorkoutId);
    days[dayOfWeek] = plannedIds;
  }
}

// A deleted saved workout comes off every day and the list.
export function removeSavedWorkoutFromPlan(savedWorkoutId) {
  if (!data.plan) return;
  for (const [, days] of getAllDayMaps()) {
    for (const dayOfWeek of Object.keys(days)) {
      const remainingIds = [].concat(days[dayOfWeek]).filter((plannedId) => plannedId !== savedWorkoutId);
      if (remainingIds.length) days[dayOfWeek] = remainingIds;
      else delete days[dayOfWeek];
    }
  }
  if (data.plan.listIds) data.plan.listIds = data.plan.listIds.filter((plannedId) => plannedId !== savedWorkoutId);
}

// Where a saved workout sits in the plan: "Mon · Thu", or "On your list" (for the Workouts tab).
export function describeWhereInPlan(savedWorkoutId) {
  if (!data.plan) return "";
  if (isListPlan()) return getListIds().includes(savedWorkoutId) ? "On your list" : "";
  return DAY_LETTERS_MONDAY_FIRST
    .filter((dayName, dayIndex) => getPlanDayIds(dayIndex + 1).includes(savedWorkoutId))
    .join(" · ");
}


// ---------- Done days: logged, or marked done by you ----------

export function wasAnythingLoggedOn(centralDate) {
  return data.workouts.some((workout) => getCentralDate(workout.performedAt) === centralDate);
}

export function isDateMarkedDone(centralDate) {
  return (data.markedDoneDates ?? []).includes(centralDate);
}

// Tap a day to mark it done, tap again to undo.
export function toggleDateMarkedDone(centralDate) {
  const markedDates = data.markedDoneDates ?? [];
  data.markedDoneDates = markedDates.includes(centralDate)
    ? markedDates.filter((date) => date !== centralDate)
    : [...markedDates, centralDate];
  saveData();
}
