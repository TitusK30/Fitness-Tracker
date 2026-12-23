// The coach's thinking, worked out from your logs with plain rules (no model, so it also works offline):
//   1. Race week: spread the open sessions over the days that are left.
//   2. Monday check-in: how last week went and a few small changes you can accept.
//   3. Nudges: at most one gentle line on Today.
// Suggestions are lists of the same actions the Agent uses (chat-tools.js), so accepting one can be undone the same way.
// Nothing here draws anything and nothing changes until you accept; coach-screens.js does the drawing.
import { data, saveData } from "./store.js";
import { getCentralDate, getTodayCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek, addDaysToDate, countDaysBetween } from "./dates.js";
import { formatWeight, isMetricWeight, toStoredWeight } from "./units.js";
import { getWeekProgress, getCurrentWeekNumber, describeSessionName } from "./race-plan.js";
import { getPlanGoals, getPendingChange } from "./plan-progression.js";
import { getGoalProgress, getGoalSubjectName, formatGoalValue, getGoalUnitLabel, isSameExercise } from "./goals.js";
import { getPlanDayIds, isListPlan } from "./plan-schedule.js";
import { getGoalForWeek } from "./streaks.js";
import { getMyWeeklyGoal, getMyPersonalStreak, isMeOutThisWeek } from "./crew-screens.js";
import { isSportOffOnDay } from "./agent-memory.js";
import { getHurts, describeHurt, listHurtSwaps } from "./hurts.js";

const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const getWeekdayNumber = (date) => new Date(`${date}T12:00:00Z`).getUTCDay() || 7; // 1 = Monday ... 7 = Sunday
const getShortDay = (date) => WEEKDAY_NAMES[getWeekdayNumber(date) - 1].slice(0, 3);
const countOf = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const joinWords = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const listWorkoutsBetween = (firstDate, lastDate) => data.workouts.filter((workout) => { const date = getCentralDate(workout.performedAt); return date >= firstDate && date <= lastDate; });
const countDaysTrained = (workouts) => new Set(workouts.map((workout) => getCentralDate(workout.performedAt))).size;


// ============================================================
// 1. Race week: spread the open sessions over the days that are left
// ============================================================

// What matters most for race day comes first. What can't fit without doubling up becomes optional, from the bottom.
const STYLE_IMPORTANCE = { long: 5, intervals: 4, strength: 3, easy: 2, brick: 2, short: 1 };
const getImportance = (session) => (session.category === "saved" ? 0 : STYLE_IMPORTANCE[session.style] ?? 2);
const MAIN_SESSIONS_A_DAY = 2;

export function getThisRaceWeek() {
  const racePlan = data.racePlan;
  if (!racePlan || getTodayCentralDate() > racePlan.raceDate) return null;
  const weekNumber = getCurrentWeekNumber(racePlan);
  return weekNumber >= 1 ? getWeekProgress(weekNumber, racePlan) : null;
}

// Open sessions whose usual day has gone by. They are never "missed": any day this week still counts.
export function listSlippedSessions(weekProgress) {
  if (!weekProgress || weekProgress.row.kind === "race") return [];
  return weekProgress.sessions.filter((session) => !session.isDone && !session.isOptional && session.hintDate < getTodayCentralDate());
}

// A fresh spread for the rest of this week: { hintDates, optionalKeys, reason }, or null when nothing needs to move.
// Rules: at most two main sessions a day, never the same sport twice in a day, never all three sports in a day,
// and your own "not on these days". Sessions that already have a good day keep it.
export function planRaceReshuffle(weekProgress = getThisRaceWeek()) {
  if (!weekProgress || weekProgress.row.kind === "race") return null;
  const todayDate = getTodayCentralDate();
  const isOnBadDay = (session) => session.hintDate < todayDate || isSportOffOnDay(session.category, getWeekdayNumber(session.hintDate));
  const openSessions = weekProgress.sessions.filter((session) => !session.isDone && !session.isOptional);
  const sessionsToMove = openSessions.filter(isOnBadDay);
  if (sessionsToMove.length === 0) return null;

  const daysLeft = [];
  for (let date = todayDate; date <= weekProgress.weekEnd; date = addDaysToDate(date, 1)) {
    const doneToday = weekProgress.sessions.filter((session) => session.workout && getCentralDate(session.workout.performedAt) === date);
    daysLeft.push({ date, sessions: [...doneToday, ...openSessions.filter((session) => session.hintDate === date && !isOnBadDay(session))] });
  }
  const countMain = (day) => day.sessions.filter((session) => session.category !== "saved").length;
  const fits = (session, day) => {
    if (isSportOffOnDay(session.category, getWeekdayNumber(day.date))) return false;
    if (day.sessions.some((other) => other.category === session.category)) return false;
    return session.category === "saved" || countMain(day) < MAIN_SESSIONS_A_DAY;
  };

  const hintDates = {};
  const optionalSessions = [];
  const movedTexts = [];
  for (const session of [...sessionsToMove].sort((first, second) => getImportance(second) - getImportance(first))) {
    const emptiestDay = daysLeft.filter((day) => fits(session, day)).reduce((best, day) => (!best || countMain(day) < countMain(best) ? day : best), null);
    if (!emptiestDay) { optionalSessions.push(session); continue; }
    emptiestDay.sessions.push(session);
    hintDates[session.key] = emptiestDay.date;
    movedTexts.push(`${describeSessionName(session)} ${getShortDay(emptiestDay.date)}`);
  }
  const optionalNames = optionalSessions.map(describeSessionName);
  const reason = [
    movedTexts.length && `Spread out again: ${movedTexts.join(", ")}.`,
    optionalNames.length && `${joinWords(optionalNames)} ${optionalNames.length === 1 ? "is" : "are"} optional now, so no day doubles up.`,
  ].filter(Boolean).join(" ");
  return { weekNumber: weekProgress.weekNumber, hintDates, optionalKeys: optionalSessions.map((session) => session.key), reason };
}

// Keeps a spread for one week (it adds to one made earlier that week). The Plan shows its reason with Undo for a few minutes.
export function saveRaceWeekLayout({ weekNumber, hintDates = {}, optionalKeys = [], reason }) {
  const before = data.racePlan.weekLayouts?.[weekNumber];
  data.racePlan.weekLayouts = {
    ...data.racePlan.weekLayouts,
    [weekNumber]: {
      hintDates: { ...before?.hintDates, ...hintDates },
      optionalKeys: [...new Set([...(before?.optionalKeys ?? []).filter((key) => !hintDates[key]), ...optionalKeys])],
      reason, createdDate: getTodayCentralDate(), createdAt: Date.now(),
    },
  };
  saveData();
}


// ============================================================
// 2. Monday check-in
// ============================================================

const CHECK_IN_DAYS = 3; // it waits Monday to Wednesday for an answer, then it's old news
const MOST_LIFT_BUMPS = 3;

// { mondayDate, summary, raceNote, suggestions: [{ text, why, actions }] }, or null when it isn't time, was answered,
// or there is nothing to look back on.
export function getWeeklyCheckIn() {
  const thisMonday = getMondayOfThisCentralWeek();
  if (getTodayCentralDayOfWeek() > CHECK_IN_DAYS || (data.answeredCheckIns ?? []).includes(thisMonday)) return null;
  const lastMonday = addDaysToDate(thisMonday, -7);
  const lastSunday = addDaysToDate(thisMonday, -1);
  const lastWeek = listWorkoutsBetween(lastMonday, lastSunday);
  if (lastWeek.length === 0) return null;

  const daysTrained = countDaysTrained(lastWeek);
  const lastRaceWeek = getRaceWeekStarting(lastMonday);
  const raceNote = getThisRaceWeek()?.row.change?.reason ?? ""; // why this race week isn't the usual one
  const raceText = lastRaceWeek && !raceNote ? `, ${lastRaceWeek.doneSessionCount} of ${lastRaceWeek.requiredSessionCount} race sessions` : "";
  return {
    mondayDate: thisMonday, summary: `${countOf(daysTrained, "day")} trained last week (goal ${getGoalForWeek(data.weeklyGoals, lastMonday)})${raceText}.`, raceNote,
    suggestions: [
      ...suggestEasyRaceWeek(lastWeek), ...suggestGoalChanges(), ...suggestHeavierLifts(lastWeek), ...suggestOtherPlanDay(), ...suggestWeeklyGoal(),
    ],
  };
}

export function answerCheckIn(mondayDate, isAnswered = true) {
  const others = (data.answeredCheckIns ?? []).filter((date) => date !== mondayDate).slice(-8);
  data.answeredCheckIns = isAnswered ? [...others, mondayDate] : others;
  saveData();
}

function getRaceWeekStarting(mondayDate) {
  if (!data.racePlan || mondayDate < data.racePlan.startDate) return null;
  return getWeekProgress(getCurrentWeekNumber(data.racePlan, mondayDate), data.racePlan);
}

// A rough week (most faces low) on a race plan: offer an easy one. Skipped when this week is already lighter.
function suggestEasyRaceWeek(lastWeek) {
  const raceWeek = getThisRaceWeek();
  const feelings = lastWeek.map((workout) => workout.howItFelt).filter(Boolean);
  const averageFeeling = feelings.reduce((sum, feeling) => sum + feeling, 0) / feelings.length;
  if (!raceWeek || raceWeek.weekNumber < 2 || raceWeek.row.kind !== "build" || raceWeek.row.change || feelings.length < 3 || averageFeeling > 2.4) return [];
  const why = "Last week felt rough";
  return [{ text: "Make this an easy race week", why, actions: [{ do: "change_race_week", kind: "easy", reason: `${why}: an easy week, then build again.` }] }];
}

function suggestGoalChanges() {
  return getPlanGoals().filter(getPendingChange).slice(0, 2).map((goal) => {
    const { fromValue, toValue, reason } = goal.planning.pendingChange;
    return {
      text: `${getGoalSubjectName(goal)} ${formatGoalValue(goal, fromValue)} → ${formatGoalValue(goal, toValue)} ${getGoalUnitLabel(goal)}`,
      why: reason, actions: [{ do: "plan_goal_change", id: goal.id, choice: "accept" }],
    };
  });
}

// Every set and rep of a saved workout done at its weight: a little more next time.
// Lifts with a plan goal climb by themselves, and sore spots don't get heavier.
function suggestHeavierLifts(lastWeek) {
  const step = isMetricWeight() ? toStoredWeight(2.5) : 5;
  const suggestions = [];
  for (const savedWorkout of data.savedWorkouts) {
    const logs = lastWeek.filter((workout) => workout.savedWorkoutId === savedWorkout.id);
    const targetSets = savedWorkout.targetDetails?.exercise_sets ?? [];
    if (logs.length === 0) continue;
    const hurtSwaps = listHurtSwaps(targetSets, savedWorkout.name);
    targetSets.forEach((target, index) => {
      if (!target.weight_lbs || !target.reps || !target.sets || hurtSwaps[index]) return;
      if (getPlanGoals().some((goal) => goal.exerciseName && isSameExercise(goal.exerciseName, target.exercise_name))) return;
      const didItAll = logs.every((workout) => {
        const done = (workout.details?.exercise_sets ?? []).find((set) => set.exercise_name === target.exercise_name);
        return done && !(workout.howItFelt <= 2 && workout.howItFelt) && done.sets >= target.sets && done.reps >= target.reps && done.weight_lbs >= target.weight_lbs;
      });
      if (!didItAll) return;
      const newWeight = target.weight_lbs + step;
      suggestions.push({
        text: `${target.exercise_name} ${formatWeight(target.weight_lbs)} → ${formatWeight(newWeight)}`, why: "You hit every set",
        actions: [{ do: "edit_exercise", workout: savedWorkout.name, exercise: target.exercise_name, weight_lbs: newWeight }],
      });
    });
  }
  return suggestions.slice(0, MOST_LIFT_BUMPS);
}

// A planned weekday skipped two weeks running, while the same free day got a workout both weeks: offer to swap them.
function suggestOtherPlanDay() {
  if (!data.plan || isListPlan()) return [];
  const thisMonday = getMondayOfThisCentralWeek();
  const lastTwoMondays = [addDaysToDate(thisMonday, -7), addDaysToDate(thisMonday, -14)];
  if (data.plan.startDate > lastTwoMondays[1]) return [];
  const trainedBothWeeks = (dayOfWeek) => lastTwoMondays.every((monday) => { const date = addDaysToDate(monday, dayOfWeek - 1); return listWorkoutsBetween(date, date).length > 0; });
  const skippedBothWeeks = (dayOfWeek) => lastTwoMondays.every((monday) => { const date = addDaysToDate(monday, dayOfWeek - 1); return listWorkoutsBetween(date, date).length === 0; });
  const allDays = [1, 2, 3, 4, 5, 6, 7];
  const skippedDay = allDays.find((day) => getPlanDayIds(day).length > 0 && skippedBothWeeks(day));
  const freeDay = allDays.find((day) => getPlanDayIds(day).length === 0 && trainedBothWeeks(day));
  const savedWorkout = skippedDay && data.savedWorkouts.find((each) => each.id === getPlanDayIds(skippedDay)[0]);
  if (!savedWorkout || !freeDay) return [];
  return [{
    text: `Move ${savedWorkout.name} to ${WEEKDAY_NAMES[freeDay - 1]}`, why: `${WEEKDAY_NAMES[freeDay - 1]} has worked better two weeks in a row`,
    actions: [{ do: "move_planned", workout: savedWorkout.name, from: WEEKDAY_NAMES[skippedDay - 1], to: WEEKDAY_NAMES[freeDay - 1] }],
  }];
}

// Two weeks short: offer one day less. Three weeks over: offer one day more.
function suggestWeeklyGoal() {
  const goalDays = getMyWeeklyGoal();
  const daysOfPastWeek = (weeksAgo) => { const monday = addDaysToDate(getMondayOfThisCentralWeek(), -7 * weeksAgo); return countDaysTrained(listWorkoutsBetween(monday, addDaysToDate(monday, 6))); };
  const setGoalTo = (days, why) => [{ text: `Weekly goal ${goalDays} → ${days} days`, why, actions: [{ do: "set_weekly_goal", days }] }];
  if (goalDays > 1 && [1, 2].every((weeksAgo) => daysOfPastWeek(weeksAgo) > 0 && daysOfPastWeek(weeksAgo) < goalDays)) return setGoalTo(goalDays - 1, "A little short two weeks in a row");
  if (goalDays < 6 && [1, 2, 3].every((weeksAgo) => daysOfPastWeek(weeksAgo) > goalDays)) return setGoalTo(goalDays + 1, "Over it three weeks in a row");
  return [];
}


// ============================================================
// 3. Nudges: at most one gentle line on Today
// ============================================================

const DAYS_BEFORE_ASKING_ABOUT_HURTS = 7;

// { key, text, detail, button: { label, kind }, ... } or null. kind says what the button does (coach-screens.js).
// The first one that fits wins. A dismissed one stays away (its key names the exact moment it was about).
export function getNudge() {
  const isDismissed = (nudge) => Boolean(data.dismissedNudges?.[nudge.key]);
  for (const findNudge of [findSlippedRaceNudge, findHurtNudge, findGoalChangeNudge, findWeeklyGoalNudge, findDeadlineNudge]) {
    const nudge = findNudge();
    if (nudge && !isDismissed(nudge)) return nudge;
  }
  return null;
}

export function dismissNudge(key) {
  const oldestKept = addDaysToDate(getTodayCentralDate(), -40);
  const recentOnes = Object.fromEntries(Object.entries(data.dismissedNudges ?? {}).filter(([, date]) => date >= oldestKept));
  data.dismissedNudges = { ...recentOnes, [key]: getTodayCentralDate() };
  saveData();
}

function findSlippedRaceNudge() {
  const weekProgress = getThisRaceWeek();
  const slipped = listSlippedSessions(weekProgress);
  if (slipped.length < 2) return null;
  const layout = planRaceReshuffle(weekProgress);
  if (!layout) return null;
  return {
    key: `race:${weekProgress.weekNumber}:${slipped.map((session) => session.key).join()}`,
    text: `${slipped.length} sessions still open from earlier. Spread them out?`, detail: layout.reason,
    button: { label: "Accept", kind: "actions", actions: [{ do: "reshuffle_race_week" }] }, canEdit: true,
  };
}

function findHurtNudge() {
  const hurt = getHurts().find(({ askedDate, since }) => countDaysBetween(askedDate ?? since, getTodayCentralDate()) >= DAYS_BEFORE_ASKING_ABOUT_HURTS);
  if (!hurt) return null;
  return {
    key: `hurt:${hurt.id}:${hurt.askedDate ?? hurt.since}`, text: `How is your ${describeHurt(hurt).toLowerCase()}?`, detail: "I'm still swapping the moves that load it.",
    button: { label: "It's better", kind: "actions", actions: [{ do: "healed", area: hurt.area }] },
    secondButton: { label: "Still sore", kind: "still-sore", area: hurt.area },
  };
}

function findGoalChangeNudge() {
  const goal = getPlanGoals().find(getPendingChange);
  if (!goal) return null;
  const { toValue, reason, date } = goal.planning.pendingChange;
  return {
    key: `goal-change:${goal.id}:${date}`, text: `${getGoalSubjectName(goal)}: next time ${formatGoalValue(goal, toValue)} ${getGoalUnitLabel(goal)}?`, detail: reason,
    button: { label: "Accept", kind: "actions", actions: [{ do: "plan_goal_change", id: goal.id, choice: "accept" }] },
    secondButton: { label: "Skip", kind: "actions", actions: [{ do: "plan_goal_change", id: goal.id, choice: "skip" }] },
  };
}

// Only when it helps: one day to go, or a streak that needs every day that's left. Quiet once today is done.
function findWeeklyGoalNudge() {
  const mondayDate = getMondayOfThisCentralWeek();
  const todayDate = getTodayCentralDate();
  if (isMeOutThisWeek() || listWorkoutsBetween(todayDate, todayDate).length > 0) return null;
  const daysToGo = getMyWeeklyGoal() - countDaysTrained(listWorkoutsBetween(mondayDate, todayDate));
  const daysLeft = 8 - getTodayCentralDayOfWeek();
  const streakWeeks = getMyPersonalStreak().count;
  const button = { label: "Log it", kind: "log" };
  if (daysToGo === 1 && getMyWeeklyGoal() > 1) return { key: `week-goal:${mondayDate}`, text: "One more day and you've hit your week", detail: streakWeeks >= 2 ? `It keeps your ${streakWeeks} week streak going.` : "", button };
  if (streakWeeks >= 2 && daysToGo === daysLeft) return { key: `streak:${mondayDate}`, text: `${countOf(daysToGo, "day")} left to keep your ${streakWeeks} week streak`, detail: "Anything counts, even something short.", button };
  return null;
}

function findDeadlineNudge() {
  const closeGoal = (data.goals ?? []).filter((goal) => !goal.completedDate && goal.deadlineDate && goal.kind !== "showup")
    .map((goal) => ({ goal, progress: getGoalProgress(goal) }))
    .find(({ progress }) => !progress.isDone && progress.current != null && progress.daysLeft >= 0 && progress.daysLeft <= 10 && progress.fraction >= 0.7);
  if (!closeGoal) return null;
  const { goal, progress } = closeGoal;
  return {
    key: `deadline:${goal.id}:${goal.deadlineDate}`, text: `${getGoalSubjectName(goal)}: so close`,
    detail: `${formatGoalValue(goal, progress.current)} of ${formatGoalValue(goal, progress.target)} ${getGoalUnitLabel(goal)}, ${progress.daysLeft === 0 ? "last day today" : `${countOf(progress.daysLeft, "day")} left`}.`,
    button: { label: "See goal", kind: "goals" },
  };
}
