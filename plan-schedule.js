// The one place that knows how a plan is laid out. Two ways, picked with plan.mode:
//
//   "weekdays" (the default): a calendar. plan.days[1..7] = [savedWorkoutIds], 1 = Monday.
//   "sequence": a playlist. plan.sequenceDays = [{ id, savedWorkoutIds, date }], shown as Day 1 ... Day N.
//
// In sequence mode the plan moves to the next day only when the current day is done
// (every workout in it logged, or "Day done" tapped). A missed day just waits, so nothing is
// lost or doubled up. A day with no workouts is a rest day. A day can carry an optional date.
// Other features (a race plan, a program) can start one with startSequencePlan(name, days).
import { data, saveData, newId } from "./store.js";
import { getTodayCentralDate, getMondayOfThisCentralWeek } from "./dates.js";

const DAY_LETTERS_MONDAY_FIRST = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function makeEmptyPlan() {
  return { name: "My plan", startDate: getMondayOfThisCentralWeek(), numberOfWeeks: null, days: {}, mode: "weekdays", wasPutBackToWeekdays: true };
}

export function ensurePlan() {
  if (!data.plan) data.plan = makeEmptyPlan();
  return data.plan;
}

export function isSequencePlan() {
  return data.plan?.mode === "sequence";
}

export function getSequenceDays() {
  return data.plan?.sequenceDays ?? [];
}

export function makeSequenceDay(savedWorkoutIds = [], date = null) {
  return { id: newId(), savedWorkoutIds, date };
}

// "Day 3", from a 0-based position.
export function getSequenceDayLabel(dayIndex) {
  return `Day ${dayIndex + 1}`;
}


// ---------- Switching between Weekdays and Day 1..N ----------

// Both layouts stay saved, so switching back and forth never loses anything.
// The first switch to Day 1..N copies the week over in order: Mon = Day 1 ... Sun = Day 7.
export function setPlanMode(mode) {
  const plan = ensurePlan();
  plan.mode = mode;
  if (mode === "sequence" && !plan.sequenceDays?.length) {
    const copiedWeek = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => makeSequenceDay([].concat(plan.days[dayOfWeek] ?? [])));
    const hasAnyWorkout = copiedWeek.some((day) => day.savedWorkoutIds.length);
    plan.sequenceDays = hasAnyWorkout ? copiedWeek : [makeSequenceDay()];
    restartSequence();
  }
  saveData();
}

// One time only: plans that were in Day 1..N go back to Mon-Sun (the user wants Mon-Sun by default).
// Nothing is deleted: the Day 1..N list stays saved and can be picked again in the plan's ⚙ menu.
// If the Mon-Sun week is empty but Day 1-7 have workouts, those fill Mon-Sun so the week isn't blank.
export function putPlanBackToWeekdaysOnce() {
  const plan = data.plan;
  if (!plan || plan.wasPutBackToWeekdays) return;
  plan.wasPutBackToWeekdays = true;
  if (plan.mode === "sequence") {
    const weekHasWorkouts = [1, 2, 3, 4, 5, 6, 7].some((dayOfWeek) => [].concat(plan.days?.[dayOfWeek] ?? []).length);
    if (!weekHasWorkouts) {
      plan.days = {};
      (plan.sequenceDays ?? []).slice(0, 7).forEach((sequenceDay, dayIndex) => {
        if (sequenceDay.savedWorkoutIds.length) plan.days[dayIndex + 1] = [...sequenceDay.savedWorkoutIds];
      });
    }
    plan.mode = "weekdays";
    const firstDayWasRest = !(plan.sequenceDays?.[0]?.savedWorkoutIds.length);
    if (plan.currentDayIndex === 1 && firstDayWasRest) undoFinishedSequenceDay(); // Day 1 was ticked by accident
  }
  saveData();
}

// For other features: replace the plan with a ready-made Day 1..N list.
// days = [{ savedWorkoutIds: [...], date: "YYYY-MM-DD" or null }]
export function startSequencePlan(name, days) {
  data.plan = { ...makeEmptyPlan(), name, mode: "sequence", sequenceDays: days.map((day) => makeSequenceDay(day.savedWorkoutIds ?? [], day.date ?? null)) };
  restartSequence();
  saveData();
}


// ---------- The workouts on a plan day (either layout) ----------

// dayKey is a weekday (1-7) in weekday mode, or a 0-based day position in sequence mode.
// Older weekday plans saved one id per day, so a single id is read as a list of one.
export function getPlanDayIds(dayKey) {
  if (isSequencePlan()) return [...(getSequenceDays()[dayKey]?.savedWorkoutIds ?? [])];
  return [].concat(data.plan?.days[dayKey] ?? []);
}

export function setPlanDayIds(dayKey, savedWorkoutIds) {
  const plan = ensurePlan();
  if (isSequencePlan()) {
    if (plan.sequenceDays[dayKey]) plan.sequenceDays[dayKey].savedWorkoutIds = savedWorkoutIds;
  } else if (savedWorkoutIds.length) {
    plan.days[dayKey] = savedWorkoutIds;
  } else {
    delete plan.days[dayKey];
  }
}

// A deleted saved workout comes off every day of both layouts.
export function removeSavedWorkoutFromPlan(savedWorkoutId) {
  if (!data.plan) return;
  for (const dayOfWeek of Object.keys(data.plan.days)) {
    const remainingIds = [].concat(data.plan.days[dayOfWeek]).filter((plannedId) => plannedId !== savedWorkoutId);
    if (remainingIds.length) data.plan.days[dayOfWeek] = remainingIds;
    else delete data.plan.days[dayOfWeek];
  }
  for (const day of getSequenceDays()) day.savedWorkoutIds = day.savedWorkoutIds.filter((plannedId) => plannedId !== savedWorkoutId);
}

// Where a saved workout sits in the plan: "Mon · Thu" or "Day 1 · Day 4" (for the Workouts tab).
export function describeWhereInPlan(savedWorkoutId) {
  if (!data.plan) return "";
  if (isSequencePlan()) {
    return getSequenceDays()
      .map((day, dayIndex) => (day.savedWorkoutIds.includes(savedWorkoutId) ? getSequenceDayLabel(dayIndex) : null))
      .filter(Boolean).join(" · ");
  }
  return DAY_LETTERS_MONDAY_FIRST
    .filter((dayName, dayIndex) => getPlanDayIds(dayIndex + 1).includes(savedWorkoutId))
    .join(" · ");
}


// ---------- Building the Day 1..N list ----------

// A new day goes right after the given one and starts as a rest day. Returns its position.
export function insertSequenceDayAfter(dayIndex) {
  const plan = ensurePlan();
  const newDayIndex = Math.min(dayIndex + 1, plan.sequenceDays.length);
  plan.sequenceDays.splice(newDayIndex, 0, makeSequenceDay());
  // A day added among the days you've done doesn't send you back. Added right after them, it's next up.
  if (newDayIndex < getCurrentSequenceDayIndex()) plan.currentDayIndex += 1;
  saveData();
  return newDayIndex;
}

export function removeSequenceDay(dayIndex) {
  const plan = data.plan;
  if (!plan || plan.sequenceDays.length <= 1) return;
  plan.sequenceDays.splice(dayIndex, 1);
  if (dayIndex < getCurrentSequenceDayIndex()) plan.currentDayIndex -= 1;
  saveData();
}

// date is "YYYY-MM-DD", or null to make it an undated day again.
export function setSequenceDayDate(dayIndex, date) {
  const day = getSequenceDays()[dayIndex];
  if (!day) return;
  day.date = date || null;
  saveData();
}


// ---------- Moving through the days ----------

export function getCurrentSequenceDayIndex() {
  return data.plan?.currentDayIndex ?? 0;
}

// The day you are on, or null once the last day is done.
export function getCurrentSequenceDay() {
  return getSequenceDays()[getCurrentSequenceDayIndex()] ?? null;
}

export function isSequenceFinished() {
  return isSequencePlan() && getSequenceDays().length > 0 && getCurrentSequenceDayIndex() >= getSequenceDays().length;
}

// True when the plan stepped to a new day today (Today then shows "Day 3 ✓" and what's next).
export function didFinishSequenceDayToday() {
  return data.plan?.lastFinishedDate === getTodayCentralDate();
}

// Each time the plan reaches a day it gets a fresh key, and workouts logged for that day carry it.
// That way the same workout on Day 1 and Day 3 counts once for each, never twice for one.
export function tagWorkoutWithPlanDay(workout) {
  const currentDay = getCurrentSequenceDay();
  if (!isSequencePlan() || !currentDay || !currentDay.savedWorkoutIds.includes(workout.savedWorkoutId)) return;
  workout.planStepKey = data.plan.currentStepKey;
}

function isCurrentSequenceDayDone() {
  const currentDay = getCurrentSequenceDay();
  if (!currentDay || currentDay.savedWorkoutIds.length === 0) return false; // rest days end with "Day done"
  return currentDay.savedWorkoutIds.every((savedWorkoutId) => data.workouts.some((workout) =>
    workout.savedWorkoutId === savedWorkoutId && workout.planStepKey === data.plan.currentStepKey));
}

// Call after a workout is saved: the plan steps ahead once every workout of the day is logged.
export function advanceSequenceIfDayDone() {
  if (isSequencePlan() && isCurrentSequenceDayDone()) finishCurrentSequenceDay();
}

// "Day done": rest days, or a day you did without logging each workout.
export function finishCurrentSequenceDay() {
  const plan = data.plan;
  if (!getCurrentSequenceDay()) return;
  plan.lastFinishedDayIndex = getCurrentSequenceDayIndex();
  plan.lastFinishedDate = getTodayCentralDate();
  plan.lastFinishedStepKey = plan.currentStepKey;
  plan.currentDayIndex = getCurrentSequenceDayIndex() + 1;
  plan.currentStepKey = newId();
  saveData();
}

// Undo a ✓ Day: go back to that day. Its old key comes back too, so workouts logged for it still count.
export function undoFinishedSequenceDay() {
  const plan = data.plan;
  if (!plan || plan.lastFinishedDayIndex == null) return;
  plan.currentDayIndex = plan.lastFinishedDayIndex;
  plan.currentStepKey = plan.lastFinishedStepKey ?? newId();
  plan.lastFinishedDate = null;
  plan.lastFinishedDayIndex = null;
  plan.lastFinishedStepKey = null;
  saveData();
}

// Back to Day 1 (a new plan, or "Run it again").
export function restartSequence() {
  const plan = ensurePlan();
  plan.currentDayIndex = 0;
  plan.currentStepKey = newId();
  plan.lastFinishedDate = null;
  plan.lastFinishedDayIndex = null;
  saveData();
}
