// The one place that knows how a plan is laid out: always Mon-Sun.
// plan.days[1..7] = [savedWorkoutIds], 1 = Monday. A blank day is a rest day.
//
// A day is only ever done when something was logged that day, or you marked it done yourself
// (data.markedDoneDates). Nothing is assumed, and no day waits on the day before it.
import { data, saveData } from "./store.js";
import { getMondayOfThisCentralWeek, getCentralDate } from "./dates.js";

const DAY_LETTERS_MONDAY_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function makeEmptyPlan() {
  return { name: "My plan", startDate: getMondayOfThisCentralWeek(), numberOfWeeks: null, days: {} };
}

export function ensurePlan() {
  if (!data.plan) data.plan = makeEmptyPlan();
  return data.plan;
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


// ---------- The workouts on a plan day ----------

// Older plans saved one id per day, so a single id is read as a list of one.
export function getPlanDayIds(dayOfWeek) {
  return [].concat(data.plan?.days[dayOfWeek] ?? []);
}

export function setPlanDayIds(dayOfWeek, savedWorkoutIds) {
  const plan = ensurePlan();
  if (savedWorkoutIds.length) plan.days[dayOfWeek] = savedWorkoutIds;
  else delete plan.days[dayOfWeek];
}

// A deleted saved workout comes off every day.
export function removeSavedWorkoutFromPlan(savedWorkoutId) {
  if (!data.plan) return;
  for (const dayOfWeek of Object.keys(data.plan.days)) {
    const remainingIds = [].concat(data.plan.days[dayOfWeek]).filter((plannedId) => plannedId !== savedWorkoutId);
    if (remainingIds.length) data.plan.days[dayOfWeek] = remainingIds;
    else delete data.plan.days[dayOfWeek];
  }
}

// Where a saved workout sits in the plan: "Mon · Thu" (for the Workouts tab).
export function describeWhereInPlan(savedWorkoutId) {
  if (!data.plan) return "";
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
