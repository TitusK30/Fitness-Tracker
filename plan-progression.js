// All plan-goal progression math lives here: the session-by-session ramp toward a goal,
// the auto-adjust after each logged workout, and the "is this realistic?" check.
// Nothing in this file draws anything; plan-goal-screens.js does the drawing.
//
// How it works, like cruise control with a destination:
//   - A plan goal trains on some weekdays (goal.planning.weekdays, 1 = Monday ... 7 = Sunday).
//     A missed weekday is just missed: nothing waits on it.
//     Or it trains a number of times a week with no day picked (goal.planning.timesPerWeek, null = use the weekdays).
//     A lift goal is part of the weekly Strength workout while there is one, so it trains as often as that (strength-goals.js).
//     A swim, bike or run goal follows the race plan while there is one: once a week, its next session is that week's
//     long swim, ride or run, and the race plan sets the number (see isInRacePlan).
//   - goal.planning.nextValue is the target for the very next session.
//   - The sessions after it climb evenly from nextValue to the goal target on the deadline,
//     rounded to 5 lb for lifts (whole reps, a tenth of a mile, 15 seconds...).
//   - Every logged workout of the goal's exercise or type (from a plan template or typed in
//     by hand) moves nextValue: up if you beat the plan, the same if you missed it,
//     a step down after two misses in a row. Skipped days simply leave fewer sessions,
//     so the rest of the ramp gets rebalanced on its own.
import { data, saveData, isSwimType } from "./store.js";
import { getCentralDate, getTodayCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { ensurePlan, getListIds, getPlanDayIds } from "./plan-schedule.js";
import { countRaceStrengthSessions, findSavedWorkoutByKotName, isRaceWeekOn, listLongSessions, describeSessionAmount, getSessionGoal } from "./race-plan.js";
import { getMondayOfDate } from "./streaks.js";
import { measureGoal, getGoalProgress, roundGoalValue, getGoalUnit, isSameExercise, formatGoalValue, getCurrentLevel, getGoalStart, getGoalUnitLabel, describeGoalDistance, YARDS_PER_MILE } from "./goals.js";
import { isMetricWeight, getWeightUnit, toStoredWeight, toStoredSwim, formatWeight } from "./units.js";

// Goals whose numbers climb session by session. Totals and "show up" goals are split evenly instead.
export function isRampGoal(goal) {
  return ["heavier", "reps", "faster"].includes(goal.kind) || (["farther", "time"].includes(goal.kind) && goal.scope === "one");
}

export function getPlanGoals() {
  return (data.goals ?? []).filter((goal) => goal.planning && !goal.completedDate);
}

// A goal can start a plan: the plan begins this Monday and runs at least to the goal's deadline.
export function stretchPlanToDate(deadlineDate) {
  ensurePlan();
  if (!deadlineDate) return;
  const weeksNeeded = Math.ceil((countDaysBetween(data.plan.startDate, deadlineDate) + 1) / 7);
  if (data.plan.numberOfWeeks == null || data.plan.numberOfWeeks < weeksNeeded) data.plan.numberOfWeeks = weeksNeeded;
}

// Auto-adjust is on unless turned off for the whole plan; a goal's own switch wins over the plan's.
export function isAutoAdjustOn(goal) {
  if (goal.planning?.autoAdjust != null) return goal.planning.autoAdjust;
  return data.plan?.autoAdjust ?? true;
}

function isLowerBetter(goal) {
  return goal.kind === "faster";
}

function isBetterThan(goal, firstValue, secondValue) {
  return isLowerBetter(goal) ? firstValue < secondValue : firstValue > secondValue;
}

// The smallest change the plan makes: 5 lb, 1 rep, 0.1 mi, 25 yd, 15 seconds, 1 lap, 1 minute.
export function getStepSize(goal) {
  const unit = getGoalUnit(goal);
  if (unit === "lb") return isMetricWeight() ? toStoredWeight(2.5) : 5;
  if (unit === "mi") return 0.1;
  if (unit === "yd") return toStoredSwim(25);
  if (goal.kind === "faster") return 0.25;
  return 1;
}

// Spread "3 days a week" over the week with rest between: Mon Wed Fri, and so on.
const SPREAD_WEEKDAYS = { 1: [3], 2: [2, 5], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7] };
export function spreadDaysOverWeek(daysPerWeek) {
  return SPREAD_WEEKDAYS[daysPerWeek] ?? [];
}

function getDayOfWeek(centralDate) {
  const sundayIsZero = new Date(`${centralDate}T12:00:00Z`).getUTCDay();
  return sundayIsZero === 0 ? 7 : sundayIsZero;
}

// Does this workout train the goal? (Bench press in the sets for a bench goal, a run for a run goal.)
export function doesWorkoutTrainGoal(goal, workout) {
  if (goal.exerciseName) {
    return (workout.details?.exercise_sets ?? []).some((exerciseSet) => isSameExercise(exerciseSet.exercise_name, goal.exerciseName));
  }
  if (goal.savedWorkoutId) return workout.savedWorkoutId === goal.savedWorkoutId;
  return goal.activityTypeId === "any" || workout.activityTypeId === goal.activityTypeId;
}

function wasTrainedToday(goal) {
  const todayDate = getTodayCentralDate();
  return data.workouts.some((workout) => getCentralDate(workout.performedAt) === todayDate && doesWorkoutTrainGoal(goal, workout));
}

// The race plan's strength sessions, or how often your saved "Strength" workout is on your own plan.
function countStrengthWorkoutsAWeek() {
  const raceCount = countRaceStrengthSessions();
  if (raceCount) return raceCount;
  const strengthId = findSavedWorkoutByKotName("Strength")?.id;
  if (!strengthId) return 0;
  return [...getListIds(), ...[1, 2, 3, 4, 5, 6, 7].flatMap((dayOfWeek) => getPlanDayIds(dayOfWeek))].filter((plannedId) => plannedId === strengthId).length;
}

// A lift you plan toward is part of Strength, as long as a Strength workout comes up in your week.
export const isInStrengthWorkout = (goal) => Boolean(goal.planning && goal.exerciseName) && countStrengthWorkoutsAWeek() > 0;

// A swim, bike or run goal you plan toward is the race plan's long session of that sport, one a week.
export const isInRacePlan = (goal) => Boolean(goal.planning && !goal.exerciseName) && isRampGoal(goal)
  && ["swim", "bike", "run"].includes(goal.activityTypeId) && isRaceWeekOn();

function getTimesPerWeek(goal) {
  if (isInRacePlan(goal)) return 1;
  return isInStrengthWorkout(goal) ? countStrengthWorkoutsAWeek() : goal.planning?.timesPerWeek;
}

// A change waiting for Accept or Skip. None while the race plan sets the numbers.
export const getPendingChange = (goal) => (goal.planning?.pendingChange && !isInRacePlan(goal) ? goal.planning.pendingChange : null);

// "3 times a week", any day, instead of set weekdays.
export const isAnyDayGoal = (goal) => Boolean(getTimesPerWeek(goal));

const SHORT_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// "3× a week", "Every day", "Mon Wed Fri"
export function describeTrainingDays({ weekdays, timesPerWeek }) {
  if ((timesPerWeek ?? weekdays.length) === 7) return "Every day";
  return timesPerWeek ? `${timesPerWeek}× a week` : weekdays.map((dayOfWeek) => SHORT_WEEKDAYS[dayOfWeek - 1]).join(" ");
}

// When a goal on your plan is trained: "In Strength", "Long run", or its own days.
export function describeGoalDays(goal) {
  if (isInRacePlan(goal)) return `Long ${{ swim: "swim", bike: "ride", run: "run" }[goal.activityTypeId]}`;
  return isInStrengthWorkout(goal) ? "In Strength" : describeTrainingDays(goal.planning);
}

function countDaysTrainedInWeek(goal, mondayDate) {
  const sundayDate = addDaysToDate(mondayDate, 6);
  return new Set(data.workouts.filter((workout) => doesWorkoutTrainGoal(goal, workout)).map((workout) => getCentralDate(workout.performedAt))
    .filter((date) => date >= mondayDate && date <= sundayDate)).size;
}

// No day is picked, so each week's sessions are spread over the days it has left. The dates only put them in order:
// what matters is how many there are, and which week they are in.
function listAnyDaySessionDates(goal, firstDate) {
  const thisMonday = getMondayOfDate(getTodayCentralDate());
  const timesPerWeek = getTimesPerWeek(goal);
  const sessionDates = [];
  for (let mondayDate = getMondayOfDate(firstDate); mondayDate <= goal.deadlineDate; mondayDate = addDaysToDate(mondayDate, 7)) {
    const weekStart = mondayDate > firstDate ? mondayDate : firstDate;
    const sundayDate = addDaysToDate(mondayDate, 6);
    const daysLeft = countDaysBetween(weekStart, sundayDate < goal.deadlineDate ? sundayDate : goal.deadlineDate) + 1;
    const doneCount = mondayDate === thisMonday ? countDaysTrainedInWeek(goal, mondayDate) : 0;
    const sessionsLeft = Math.min(timesPerWeek - doneCount, daysLeft);
    for (let sessionIndex = 0; sessionIndex < sessionsLeft; sessionIndex++) sessionDates.push(addDaysToDate(weekStart, Math.floor((sessionIndex * daysLeft) / sessionsLeft)));
  }
  return sessionDates;
}

// Every session left: training weekdays from today (or tomorrow, once today is done) to the deadline.
export function getUpcomingSessionDates(goal) {
  if (!goal.deadlineDate || !goal.planning) return [];
  const todayDate = getTodayCentralDate();
  let firstDate = goal.startDate > todayDate ? goal.startDate : todayDate;
  if (firstDate === todayDate && wasTrainedToday(goal)) firstDate = addDaysToDate(todayDate, 1);
  if (isAnyDayGoal(goal)) return listAnyDaySessionDates(goal, firstDate);
  const sessionDates = [];
  for (let date = firstDate; date <= goal.deadlineDate; date = addDaysToDate(date, 1)) {
    if (goal.planning.weekdays.includes(getDayOfWeek(date))) sessionDates.push(date);
  }
  return sessionDates;
}

// Never past the goal itself.
function clampToTarget(goal, value) {
  return isLowerBetter(goal) ? Math.max(value, goal.target) : Math.min(value, goal.target);
}

// One even step from a level toward the target, spread over the sessions left.
function stepTowardTarget(goal, level, sessionsLeft) {
  const shareOfGap = (goal.target - level) / Math.max(sessionsLeft, 1);
  return clampToTarget(goal, roundGoalValue(goal, level + shareOfGap));
}

// The first next-session target for a brand new plan goal: one step up from where you start.
export function makeStartingNextValue(goal) {
  return stepTowardTarget(goal, getCurrentLevel(goal), getUpcomingSessionDates(goal).length);
}

// "20 mi", or "1,760 yd · 50 min" for a long swim.
function describeLongSession({ session, weekNumber }) {
  const targetMinutes = getSessionGoal(session, weekNumber)?.targetMinutes;
  return [describeSessionAmount(session), targetMinutes && `${Math.round(targetMinutes)} min`].filter(Boolean).join(" · ");
}

// The ramp: [{ date, value }] for every session left, rising evenly from nextValue to the target.
// Totals ("100 mi in all") split what is left evenly; "show up" goals have no number per session.
// In the race plan: { date, longSession, text }, one for each week's long session still to do, up to the goal's date.
export function buildSessionTargets(goal) {
  if (isInRacePlan(goal)) {
    return listLongSessions(goal.activityTypeId).filter(({ isDone, date }) => !isDone && getMondayOfDate(date) <= goal.deadlineDate)
      .map((longSession) => ({ date: longSession.date, value: null, longSession, text: describeLongSession(longSession) }));
  }
  const sessionDates = getUpcomingSessionDates(goal);
  const sessionCount = sessionDates.length;
  if (sessionCount === 0) return [];

  if (!isRampGoal(goal)) {
    if (goal.kind === "showup") return sessionDates.map((date) => ({ date, value: null }));
    const amountLeft = Math.max(goal.target - (measureGoal(goal) ?? 0), 0);
    const perSession = roundGoalValue(goal, amountLeft / sessionCount) || getStepSize(goal);
    return sessionDates.map((date) => ({ date, value: perSession }));
  }

  const firstValue = clampToTarget(goal, goal.planning.nextValue ?? makeStartingNextValue(goal));
  return sessionDates.map((date, sessionIndex) => {
    if (sessionCount === 1) return { date, value: goal.target };
    const shareOfTheWay = sessionIndex / (sessionCount - 1);
    return { date, value: roundGoalValue(goal, firstValue + (goal.target - firstValue) * shareOfTheWay) };
  });
}

// The session target for one date, or null if the goal does not train that day.
// With no set days, every day of a week that still has a session left has that week's next one.
export function findSessionTargetOnDate(goal, centralDate) {
  if (isAnyDayGoal(goal)) {
    const todayDate = getTodayCentralDate();
    if (centralDate < todayDate || (centralDate === todayDate && wasTrainedToday(goal))) return null;
    return buildSessionTargets(goal).find((session) => getMondayOfDate(session.date) === getMondayOfDate(centralDate)) ?? null;
  }
  return buildSessionTargets(goal).find((session) => session.date === centralDate) ?? null;
}

// The next session on a weekday (for the Plan tab, which shows a weekday, not a date).
export function findNextSessionOnWeekday(goal, dayOfWeek) {
  return buildSessionTargets(goal).find((session) => getDayOfWeek(session.date) === dayOfWeek) ?? null;
}


// ============================================================
// Is it realistic?
// ============================================================

// About the most a steady plan can add per week, from where you are now.
function getRealisticGainPerWeek(goal, level) {
  if (goal.kind === "heavier") return Math.max(5, level * 0.025);
  if (goal.kind === "reps") return Math.max(1, level * 0.1);
  if (goal.kind === "faster") return level * 0.01;
  if (goal.kind === "farther") return Math.max({ laps: 2, yd: 50 }[getGoalUnit(goal)] ?? 0.25, level * 0.1);
  return Math.max(2, level * 0.1); // time, in minutes
}

// { isTooFast, suggestedDate } — a later deadline that fits a steady pace, when the current one doesn't.
export function checkGoalRealism(goal) {
  if (!isRampGoal(goal) || !goal.deadlineDate || isInRacePlan(goal)) return { isTooFast: false, suggestedDate: null };
  const level = getCurrentLevel(goal);
  const gapLeft = Math.abs(goal.target - level);
  if (!isBetterThan(goal, goal.target, level)) return { isTooFast: false, suggestedDate: null };
  const todayDate = getTodayCentralDate();
  const weeksLeft = Math.max(countDaysBetween(todayDate, goal.deadlineDate), 0) / 7;
  const weeksNeeded = Math.ceil(gapLeft / getRealisticGainPerWeek(goal, level));
  if (weeksNeeded <= weeksLeft) return { isTooFast: false, suggestedDate: null };
  return { isTooFast: true, suggestedDate: addDaysToDate(todayDate, weeksNeeded * 7) };
}

// "on", "ahead", "behind", "missed" or null — the same pace the Goals tab shows.
export function getPaceState(goal) {
  return getGoalProgress(goal).paceState;
}


// ============================================================
// Auto-adjust after a logged workout
// ============================================================

// Call this right after a workout is saved. Each plan goal it trained gets a new next-session
// target and a one-line reason. With auto-adjust off, the change waits for Accept, Edit or Skip.
export function adjustPlanGoalsAfterWorkout(workout) {
  for (const goal of getPlanGoals()) {
    // A goal lift tapped as skipped while logging counts as a miss (nothing achieved), not as "not trained".
    const skippedThisGoal = goal.exerciseName && (workout.skippedExerciseNames ?? []).some((exerciseName) => isSameExercise(exerciseName, goal.exerciseName));
    if (!isRampGoal(goal) || (!doesWorkoutTrainGoal(goal, workout) && !skippedThisGoal)) continue;
    // The race plan has the numbers. Without it one day, the goal climbs on from where you are by then.
    if (isInRacePlan(goal)) { Object.assign(goal.planning, { nextValue: null, pendingChange: null, missStreak: 0 }); continue; }
    const plannedValue = clampToTarget(goal, goal.planning.nextValue ?? makeStartingNextValue(goal));
    // A distance with a time limit is built up in distance first, so the session counts whatever the time (or without one).
    const achievedValue = measureGoal(goal.kind === "farther" ? { ...goal, conditions: [] } : goal, [workout]);
    const sessionsLeft = getUpcomingSessionDates(goal).length; // today no longer counts, it's done
    const step = getStepSize(goal);
    const missStreakBefore = goal.planning.missStreak ?? 0;

    let newNextValue;
    let reason;
    let missStreak = 0;
    if (achievedValue != null && isBetterThan(goal, achievedValue, plannedValue)) {
      newNextValue = stepTowardTarget(goal, achievedValue, sessionsLeft);
      reason = `Beat the plan: ${formatGoalValue(goal, achievedValue)} vs ${formatGoalValue(goal, plannedValue)}. Raised.`;
    } else if (achievedValue != null && achievedValue === plannedValue) {
      newNextValue = stepTowardTarget(goal, achievedValue, sessionsLeft);
      reason = `Hit ${formatGoalValue(goal, achievedValue)}. Next step up.`;
    } else {
      missStreak = missStreakBefore + 1;
      if (missStreak >= 2) {
        newNextValue = roundGoalValue(goal, isLowerBetter(goal) ? plannedValue + step : plannedValue - step);
        reason = `Missed ${formatGoalValue(goal, plannedValue)} twice. Eased back.`;
      } else {
        newNextValue = plannedValue;
        reason = `Missed ${formatGoalValue(goal, plannedValue)}. Holding.`;
      }
    }

    const change = {
      date: getTodayCentralDate(), fromValue: plannedValue, toValue: newNextValue, reason,
      missStreakBefore, missStreakAfter: missStreak,
    };
    if (isAutoAdjustOn(goal)) {
      applyChange(goal, change);
    } else {
      goal.planning.pendingChange = change;
    }
  }
  saveData();
}

function applyChange(goal, change) {
  goal.planning.nextValue = change.toValue;
  goal.planning.missStreak = change.missStreakAfter;
  goal.planning.pendingChange = null;
  goal.planning.changes = [...(goal.planning.changes ?? []), { ...change, isUndone: false }].slice(-10);
}

// The newest change that is still in effect, for the reason line and the Undo button.
export function getLatestChange(goal) {
  const changes = goal.planning?.changes ?? [];
  const latestChange = changes[changes.length - 1];
  return latestChange && !latestChange.isUndone ? latestChange : null;
}

export function undoLatestChange(goal) {
  const latestChange = getLatestChange(goal);
  if (!latestChange) return;
  goal.planning.nextValue = latestChange.fromValue;
  goal.planning.missStreak = latestChange.missStreakBefore;
  if (latestChange.startBefore) { // a changed starting point goes back too
    goal.startValue = latestChange.startBefore.startValue;
    goal.startValueDate = latestChange.startBefore.startValueDate;
    goal.isStartSetByYou = latestChange.startBefore.isStartSetByYou;
  }
  latestChange.isUndone = true;
  saveData();
}

export function acceptPendingChange(goal) {
  if (goal.planning.pendingChange) applyChange(goal, goal.planning.pendingChange);
  saveData();
}

export function skipPendingChange(goal) {
  goal.planning.pendingChange = null;
  saveData();
}

// Edit: you set the next session's number yourself; the rest of the ramp follows from it.
export function setNextValueByHand(goal, value) {
  const change = {
    date: getTodayCentralDate(), fromValue: goal.planning.nextValue, toValue: clampToTarget(goal, value), reason: "Set by you.",
    missStreakBefore: goal.planning.missStreak ?? 0, missStreakAfter: 0,
  };
  applyChange(goal, change);
  saveData();
}

// You moved your starting point: the ramp is worked out again from there, with a reason and Undo.
// startBefore holds the old start fields ({ startValue, startValueDate, isStartSetByYou }).
export function replanFromNewStart(goal, startBefore) {
  const goalAsBefore = { ...goal, ...startBefore };
  const change = {
    date: getTodayCentralDate(), fromValue: goal.planning.nextValue ?? makeStartingNextValue(goalAsBefore), toValue: makeStartingNextValue(goal),
    reason: `Start ${formatGoalValue(goal, getGoalStart(goalAsBefore))} → ${formatGoalValue(goal, getGoalStart(goal))}. Replanned.`,
    missStreakBefore: goal.planning.missStreak ?? 0, missStreakAfter: 0, startBefore,
  };
  applyChange(goal, change);
}

// ============================================================
// What a session asks for, as log-form details
// ============================================================

function getConditionValue(goal, conditionId) {
  return (goal.conditions ?? []).find((condition) => condition.id === conditionId)?.value ?? null;
}

// The lift line, distance or time to pre-fill when you log a session.
export function buildSessionLogDetails(goal, sessionValue) {
  if (goal.kind === "heavier") {
    return { exercise_sets: [{ exercise_name: goal.exerciseName, sets: getConditionValue(goal, "sets") ?? 3, reps: getConditionValue(goal, "reps") ?? 5, weight_lbs: sessionValue }] };
  }
  if (goal.kind === "reps") {
    return { exercise_sets: [{ exercise_name: goal.exerciseName, sets: getConditionValue(goal, "sets") ?? 3, reps: sessionValue, weight_lbs: getConditionValue(goal, "weight") }] };
  }
  if (goal.kind === "faster") return isSwimType(goal.activityTypeId) ? { yards: Math.round(goal.distanceMiles * YARDS_PER_MILE) } : { distance_miles: goal.distanceMiles };
  if (goal.kind === "farther") return { laps: { laps: sessionValue }, yd: { yards: sessionValue } }[getGoalUnit(goal)] ?? { distance_miles: sessionValue };
  if (goal.kind === "showup") return { distance_miles: getConditionValue(goal, "minMiles") ?? undefined };
  return {};
}

export function buildSessionLogMinutes(goal, sessionValue) {
  if (goal.kind === "faster" || goal.kind === "time") return sessionValue;
  if (goal.kind === "showup") return getConditionValue(goal, "minMinutes");
  return null;
}

// "3 × 5 @ 205 lb", "3.4 mi", "5K in 26:30", "45 min", "Show up"
export function describeSessionTarget(goal, sessionValue) {
  const setsText = `${getConditionValue(goal, "sets") ?? 3} × `; // 3 sets unless the goal says otherwise, like the log form
  if (goal.kind === "heavier") {
    const reps = getConditionValue(goal, "reps");
    return `${setsText}${reps ?? 5} @ ${formatGoalValue(goal, sessionValue)} ${getWeightUnit()}`;
  }
  if (goal.kind === "reps") {
    const weight = getConditionValue(goal, "weight");
    return `${setsText}${formatGoalValue(goal, sessionValue)} reps${weight ? ` @ ${formatWeight(weight)}` : ""}`;
  }
  if (goal.kind === "faster") return `${describeGoalDistance(goal)} in ${formatGoalValue(goal, sessionValue)}`;
  if (goal.savedWorkoutId) return `Workout ${Math.min(measureGoal(goal) + 1, goal.target)} of ${goal.target}`;
  if (goal.kind === "showup") return "Show up";
  return `${formatGoalValue(goal, sessionValue)} ${getGoalUnitLabel(goal)}`;
}
