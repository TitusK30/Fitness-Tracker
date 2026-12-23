// Plan goals on screen: the list under "Plan toward a goal" on the Plan tab (every goal with a switch), a plan goal's own page
// (the climb, what's next, your days), and the goal sessions on Today and Plan.
// All the math is in plan-progression.js.
import { buildTypedClockHtml, buildTypedNumberHtml } from "./typed-number.js";
import { buildIconSvg, buildActionRowHtml } from "./icons.js";
import { data, saveData } from "./store.js";
import { getCentralDate, getTodayCentralDate, getMondayOfThisCentralWeek, addDaysToDate } from "./dates.js";
import { getGoalColor, getGoalProgress, formatGoalValue, getGoalSubjectName, isSameExercise, getGoalUnitLabel, getTimeNow, findWorkoutOfGoal, listWorkoutLogsInWeek, hasStartingPoint, toShownGoalValue, toStoredGoalValue } from "./goals.js";
import {
  getPlanGoals, isRampGoal, isAutoAdjustOn, buildSessionTargets, doesWorkoutTrainGoal, findSessionTargetOnDate, checkGoalRealism, isAnyDayGoal, isInStrengthWorkout, isInRacePlan, getPendingChange, describeGoalDays, spreadDaysOverWeek,
  getLatestChange, undoLatestChange, acceptPendingChange, skipPendingChange, setNextValueByHand, getStepSize,
  describeSessionTarget, buildSessionLogDetails, buildSessionLogMinutes, makeStartingNextValue, stretchPlanToDate,
} from "./plan-progression.js";
import { buildTrainingDaysHtml, showTrainingDays, switchTrainingMode, tapTrainingCircle } from "./training-days.js";
import { buildClimbHtml, placeOnClimb } from "./goal-climb.js";
import { getGoalGroup, splitIntoGroups, buildGoalGroupHtml, nameGoals } from "./goal-groups.js";
import { buildFigureSvg } from "./figures.js";
import { getGoalMoveId, describeGoalTarget, formatShortDate } from "./goal-screens.js";
import { openGoalSheet } from "./goal-builder.js";
import { buildDoneAndEditButtonsHtml, redrawCurrentTab, makeSavedWorkoutCardItem, hasPlanEnded } from "./app.js";
import { countSavedWorkoutInRaceWeek } from "./race-plan-screens.js";
import { getListIds, getPlanDayIds } from "./plan-schedule.js";
import { openLogScreen, openLogSheetPrefilled, logAsPlanned } from "./log-screen.js";
import { buildFoldHtml, buildSoftFigureHtml, toggleFold } from "./session-list.js";
import { openInfoSheet } from "./sheets.js";
import { showToast } from "./undo-toast.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { deleteWithUndo } from "./trash.js";
import { buzz } from "./haptics.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = document.getElementById("info-sheet");
const USUAL_TIMES_A_WEEK = 3;
const SESSIONS_AFTER_NEXT = 3;

let isPlanGoalSectionOpen = false; // the "Plan toward a goal" line, folded by default
let goalBeingEditedInlineId = null; // the goal whose next target is open in the stepper
let inlineEditValue = null;

function findPlanGoal(goalId) {
  return getPlanGoals().find((goal) => goal.id === goalId);
}


// ============================================================
// Plan tab: every goal on one list, with a switch that puts it on the plan
// ============================================================

export function buildPlanGoalSectionHtml() {
  // They keep their place when you flip a switch, so nothing jumps under your finger.
  const goals = (data.goals ?? []).filter((goal) => !goal.completedDate);
  const onPlanCount = goals.filter((goal) => goal.planning).length;
  return buildFoldHtml({
    iconPath: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/>`,
    label: "Plan toward a goal", value: onPlanCount ? `${onPlanCount} on` : "",
    isOpen: isPlanGoalSectionOpen, toggleAttributes: `data-plan-goal-action="toggle-section"`,
    bodyHtml: `
      <div class="plan-goal-list">
        ${splitIntoGroups(goals, { isWholeList: true }).map(({ groupId, members }) => (groupId ? buildPlanGoalGroupHtml(groupId, members) : buildPlanGoalRowHtml(members[0]))).join("")}
        <div class="session-row plan-goal-row">
          <button type="button" class="session-row-main" data-plan-goal-action="new-plan-goal">
            <span class="soft-figure plan-new">${buildIconSvg("plus")}</span><span class="session-row-text"><strong>New goal</strong></span>
          </button>
        </div>
        <div class="session-row plan-goal-row">
          <button type="button" class="session-row-main" data-group-tap="new" data-place="plan">
            <span class="soft-figure plan-new">${buildIconSvg("open")}</span><span class="session-row-text"><strong>New group</strong></span>
          </button>
        </div>
      </div>`,
  });
}

function buildPlanGoalGroupHtml(groupId, goals) {
  const onCount = goals.filter((goal) => goal.planning).length;
  const { moveId, color } = getGoalGroup(groupId);
  return buildGoalGroupHtml({
    place: "plan", groupId, detail: nameGoals(goals), valueText: onCount ? `${onCount} on` : "",
    figureHtml: moveId ? buildSoftFigureHtml(moveId, color) : `<span class="soft-figure plan-new">${buildIconSvg("open")}</span>`, rowsHtml: goals.map(buildPlanGoalRowHtml).join(""),
  });
}

const isRaceLeg = (session) => session.longSession?.session.style === "race"; // race week: the race itself is the long session

// Off: the goal itself. On: when you train for it, and the next number.
function describePlanGoalRow(goal) {
  if (!goal.planning) return escapeHtml(describeGoalTarget(goal));
  const pendingChange = getPendingChange(goal);
  if (pendingChange) return `<b>Next time ${formatWithUnit(goal, pendingChange.toValue)}?</b>`;
  const [nextSession] = buildSessionTargets(goal);
  if (!nextSession) return "Pick a new date";
  if (nextSession.longSession) return escapeHtml(`${isRaceLeg(nextSession) ? "Race day" : describeGoalDays(goal)} · next ${nextSession.text}`);
  return `${describeGoalDays(goal)}${nextSession.value == null ? "" : ` · next ${formatWithUnit(goal, nextSession.value)}`}`;
}

const formatWithUnit = (goal, value) => `${formatGoalValue(goal, value)} ${getGoalUnitLabel(goal)}`.trim().replace(/^1 workouts$/, "1 workout");

function buildPlanGoalRowHtml(goal) {
  const isOn = Boolean(goal.planning);
  const name = escapeHtml(getGoalSubjectName(goal));
  return `
    <div class="session-row plan-goal-row ${isOn ? "is-on" : ""}" data-row-id="plan-goal:${goal.id}" style="--type-color:${getGoalColor(goal)}">
      <button type="button" class="session-row-main" data-plan-goal-action="${isOn ? "open-plan-goal" : "edit-plan-goal"}" data-goal-id="${goal.id}">
        ${buildSoftFigureHtml(getGoalMoveId(goal), getGoalColor(goal))}
        <span class="session-row-text"><strong>${name}</strong><small>${describePlanGoalRow(goal)}</small></span>
        <span class="chevron">›</span>
      </button>
      <button type="button" class="plan-goal-switch" role="switch" aria-checked="${isOn}" aria-label="${name} on my plan" data-plan-goal-action="toggle-on-plan" data-goal-id="${goal.id}"><span class="switch ${isOn ? "on" : ""}"></span></button>
    </div>`;
}

// Swipe a row left, or hold it.
setRowActionsFinder("plan-goal", (rowId) => {
  const goal = (data.goals ?? []).find((each) => each.id === rowId.slice("plan-goal:".length));
  return goal ? { title: getGoalSubjectName(goal), runDone: null, actions: [
    { id: "edit", label: "Edit", run: () => openGoalSheet(goal, { forPlan: Boolean(goal.planning) }) },
    { id: "delete", label: "Delete", isDanger: true, run: () => deleteWithUndo("goal", goal.id) },
  ] } : null;
});

// One tap: 3 times a week, any day, until the goal's date. Its page changes the days.
function togglePlanGoal(goal) {
  const planningBefore = goal.planning ?? null;
  const planBefore = structuredClone(data.plan);
  if (!goal.planning && !(goal.deadlineDate > getTodayCentralDate())) { openGoalSheet(goal, { forPlan: true }); return; } // a plan needs a last day
  if (goal.planning) goal.planning = null;
  else {
    const timesPerWeek = goal.savedWorkoutId || (goal.kind === "showup" && goal.scope === "week") ? goal.perWeek : USUAL_TIMES_A_WEEK;
    goal.planning = { autoAdjust: null, changes: [], missStreak: 0, pendingChange: null, nextValue: null, weekdays: spreadDaysOverWeek(timesPerWeek), timesPerWeek };
    if (isRampGoal(goal)) goal.planning.nextValue = makeStartingNextValue(goal);
    stretchPlanToDate(goal.deadlineDate);
  }
  saveData();
  redrawCurrentTab();
  glideSwitch(goal);
  const name = getGoalSubjectName(goal);
  showToast(goal.planning ? `${name} is on your plan` : `${name} is off your plan`, {
    onTap: () => {
      goal.planning = planningBefore;
      data.plan = planBefore;
      saveData();
      redrawCurrentTab();
    },
  });
}

// The list was just drawn again: the switch starts from its old side, so you see it slide.
function glideSwitch(goal) {
  const switchElement = document.querySelector(`[data-row-id="plan-goal:${goal.id}"] .switch`);
  if (!switchElement) return;
  switchElement.classList.toggle("on", !goal.planning);
  switchElement.getBoundingClientRect(); // so the browser sees the old side first
  switchElement.classList.toggle("on", Boolean(goal.planning));
}


// ============================================================
// A plan goal's page: you on the climb, what's next, your days
// ============================================================

export function openPlanGoalPage(goal) {
  goalBeingEditedInlineId = null;
  drawPlanGoalPage(goal);
}

function drawPlanGoalPage(goal) {
  openInfoSheet(getGoalSubjectName(goal), buildPlanGoalPageHtml(goal));
  showTrainingDays(infoSheet, goal.planning);
}

// After a change on the page: the tab behind it and the page itself show it.
function redrawPlanGoal(goal) {
  saveData();
  redrawCurrentTab();
  if (!isPageOpen(goal)) return;
  // The days keep their buttons, so the circles change color instead of blinking.
  const oldDays = infoSheet.querySelector(".training-days");
  drawPlanGoalPage(goal);
  infoSheet.querySelector(".training-days").replaceWith(oldDays);
  showTrainingDays(infoSheet, goal.planning);
}

const isPageOpen = (goal) => !infoSheet.hidden && infoSheet.querySelector(".plan-goal-page")?.dataset.goalId === goal.id;

function buildPlanGoalPageHtml(goal) {
  const progress = getGoalProgress(goal);
  const attributes = (action) => `data-plan-goal-action="${action}" data-goal-id="${goal.id}"`;
  const nowValue = goal.kind === "faster" ? getTimeNow(progress) : Math.max(progress.current ?? 0, progress.start);
  const [nextSession, ...laterSessions] = buildSessionTargets(goal);
  const isInStrength = isInStrengthWorkout(goal); // then it has no days or ✓ of its own
  const isInRace = isInRacePlan(goal); // the race plan's long session, with its days and numbers
  const canLogToday = (!goal.savedWorkoutId || Boolean(findWorkoutOfGoal(goal))) && !isInStrength && !isInRace && Boolean(findSessionTargetOnDate(goal, getTodayCentralDate()));
  return `
    <div class="plan-goal-page" data-goal-id="${goal.id}" style="--type-color:${getGoalColor(goal)}">
      <div class="goal-climb">
        ${buildClimbHtml("plan", `<span class="climb-you" style="${placeOnClimb(Math.min(Math.max(progress.fraction, 0.06), 0.86))}">${buildFigureSvg(getGoalMoveId(goal), { isStill: true })}</span>`)}
      </div>
      <div class="climb-ends">
        ${hasStartingPoint(goal) || goal.scope === "total" ? `<span><small>Now</small><b>${escapeHtml(formatWithUnit(goal, nowValue))}</b></span>` : `<span><small>So far</small><b>${progress.current ?? 0} of ${progress.target} weeks</b></span>`}
        <span><small>${goal.deadlineDate ? `By ${formatShortDate(goal.deadlineDate)}` : "Goal"}</small><b>${escapeHtml(describeGoalTarget(goal))}</b></span>
      </div>
      ${buildNextSessionHtml(goal, nextSession, laterSessions)}
      ${buildRealismWarningHtml(goal)}
      <div ${isInStrength || isInRace || goal.savedWorkoutId ? "hidden" : ""}>${buildTrainingDaysHtml(goal.planning, (part) => attributes(`days-${part}`))}</div>
      ${isRampGoal(goal) && !isInRace ? `
        <button type="button" class="fold-toggle plan-goal-auto" role="switch" aria-checked="${isAutoAdjustOn(goal)}" ${attributes("toggle-goal-auto")}>
          <span class="fold-label">Adjust from my logs</span><span class="switch ${isAutoAdjustOn(goal) ? "on" : ""}"></span>
        </button>` : ""}
      ${buildActionRowHtml([
        { icon: "edit", label: "Edit goal", attributes: `${attributes("edit-plan-goal")} data-closes-sheet` },
        { icon: "calendar", label: "Off my plan", attributes: `${attributes("detach-goal")} data-closes-sheet` },
        { icon: "trash", label: "Delete", isDanger: true, attributes: `${attributes("delete-goal")} data-closes-sheet` },
      ])}
      ${canLogToday ? `<div class="popup-bar" data-closes-sheet>${buildDoneAndEditButtonsHtml(attributes("log-session"), getGoalSubjectName(goal), getGoalColor(goal))}</div>` : ""}
    </div>`;
}

function describeWhenNext(goal, session) {
  const todayDate = getTodayCentralDate();
  const isThisWeek = session.date <= addDaysToDate(getMondayOfThisCentralWeek(), 6);
  if (isInStrengthWorkout(goal)) return isThisWeek ? "In this week's Strength workout" : "In your next Strength workout";
  if (session.longSession) return isRaceLeg(session) ? "Race day" : `${isThisWeek ? "This" : "Next"} week's ${describeGoalDays(goal).toLowerCase()}`;
  if (isAnyDayGoal(goal)) return isThisWeek ? "Next up, any day this week" : "Next up, any day next week";
  if (session.date === todayDate) return "Next up today";
  return `Next up ${new Date(`${session.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", ...(isThisWeek ? {} : { month: "short", day: "numeric" }) })}`;
}

// The next session big, the ones after it small, and one line on why the number is what it is.
function buildNextSessionHtml(goal, nextSession, laterSessions) {
  if (!nextSession) return `<div class="plan-next"><small>No sessions left. Edit the goal to pick a later date.</small></div>`;
  if (nextSession.longSession) {
    return `
      <div class="plan-next">
        <small>${describeWhenNext(goal, nextSession)}</small>
        <b>${escapeHtml(nextSession.text)}</b>
        ${laterSessions.length ? `<small>then ${escapeHtml(laterSessions.slice(0, SESSIONS_AFTER_NEXT).map((session) => session.text).join(", "))}</small>` : ""}
        <p>From your race plan</p>
      </div>`;
  }
  const attributes = (action) => `type="button" data-plan-goal-action="${action}" data-goal-id="${goal.id}"`;
  if (goalBeingEditedInlineId === goal.id) {
    const step = getStepSize(goal);
    return `
      <div class="plan-next">
        <small>Next time${getGoalUnitLabel(goal) ? `, ${getGoalUnitLabel(goal)}` : ""}</small>
        <div class="plan-next-stepper">
          <button class="round-step" ${attributes("step-inline")} data-step="${-step}" aria-label="Less">−</button>
          <b>${goal.kind === "faster" ? buildTypedClockHtml("plan-goal-next", inlineEditValue) : buildTypedNumberHtml("plan-goal-next", toShownGoalValue(goal, inlineEditValue))}</b>
          <button class="round-step" ${attributes("step-inline")} data-step="${step}" aria-label="More">+</button>
        </div>
        <div class="plan-next-buttons"><button class="is-main" ${attributes("save-inline")}>Set</button></div>
      </div>`;
  }

  const pendingChange = getPendingChange(goal);
  const latestChange = getLatestChange(goal);
  const change = pendingChange ?? latestChange;
  const laterText = goal.kind === "showup" ? "" : laterSessions.slice(0, SESSIONS_AFTER_NEXT).map((session) => formatGoalValue(goal, session.value)).join(" · ");
  const buttonsHtml = !isRampGoal(goal) ? ""
    : pendingChange ? `<button class="is-main" ${attributes("accept-change")}>Accept</button><button ${attributes("edit-next")}>Edit</button><button ${attributes("skip-change")}>Skip</button>`
    : `<button ${attributes("edit-next")}>Change</button>${latestChange ? `<button ${attributes("undo-change")}>Undo last step</button>` : ""}`;
  return `
    <div class="plan-next">
      <small>${describeWhenNext(goal, nextSession)}</small>
      <b>${escapeHtml(describeSessionTarget(goal, pendingChange?.toValue ?? nextSession.value))}</b>
      ${laterText && !pendingChange ? `<small>then ${laterText}</small>` : ""}
      ${change ? `<p>${escapeHtml(change.reason)}</p>` : ""}
      ${buttonsHtml ? `<div class="plan-next-buttons">${buttonsHtml}</div>` : ""}
    </div>`;
}

// A goal that can't be reached at a steady pace gets one gentle line with a later date.
function buildRealismWarningHtml(goal) {
  const { isTooFast, suggestedDate } = checkGoalRealism(goal);
  if (!isTooFast) return "";
  return `<button type="button" class="plan-goal-later" data-plan-goal-action="move-deadline" data-goal-id="${goal.id}" data-date="${suggestedDate}">That's a big jump. Make it ${formatShortDate(suggestedDate)}</button>`;
}


// ============================================================
// Goal sessions (Today and the Plan tab's picked day)
// ============================================================

// The session target for an exercise on a date, if a plan goal trains it then: "3 × 5 @ 205 lb".
export function findGoalTargetTextForExercise(exerciseName, centralDate) {
  for (const goal of getPlanGoals()) {
    if (!goal.exerciseName || !isSameExercise(goal.exerciseName, exerciseName)) continue;
    const session = findSessionTargetOnDate(goal, centralDate);
    if (session) return `Goal ${describeSessionTarget(goal, session.value)}`;
  }
  return null;
}

// A saved workout started on a goal day gets the goal's weight and reps filled in.
export function applyGoalTargetsToDetails(targetDetails, centralDate) {
  const exerciseSets = (targetDetails?.exercise_sets ?? []).map((exerciseSet) => {
    if (exerciseSet.goalText) return exerciseSet; // Strength already has them (strength-goals.js)
    const goal = getPlanGoals().find((planGoal) => planGoal.exerciseName && isSameExercise(planGoal.exerciseName, exerciseSet.exercise_name));
    const session = goal && findSessionTargetOnDate(goal, centralDate);
    if (!session) return exerciseSet;
    const goalSet = buildSessionLogDetails(goal, session.value).exercise_sets[0];
    return { ...exerciseSet, sets: goalSet.sets, reps: goalSet.reps, weight_lbs: goalSet.weight_lbs ?? exerciseSet.weight_lbs };
  });
  return { ...targetDetails, exercise_sets: exerciseSets };
}

const hasExerciseOfGoal = (savedWorkouts, goal) => Boolean(goal.exerciseName) && savedWorkouts.some((savedWorkout) =>
  (savedWorkout.targetDetails?.exercise_sets ?? []).some((exerciseSet) => isSameExercise(exerciseSet.exercise_name, goal.exerciseName)));

const findGoalSessionLog = (goal, centralDate) => data.workouts.find((workout) => workout.goalSessionGoalId === goal.id && getCentralDate(workout.performedAt) === centralDate) ?? null;

// A plan goal's session as an item for session-list.js.
function makeGoalSessionItem(goal, centralDate, session, { canLog, doneWorkout = null }) {
  return {
    id: `goal:${goal.id}:${centralDate}`,
    name: getGoalSubjectName(goal),
    detail: session ? `Goal · ${describeSessionTarget(goal, session.value)}` : "",
    color: getGoalColor(goal),
    moveId: getGoalMoveId(goal),
    doneWorkout,
    goal,
    isAnyDayGoal: isAnyDayGoal(goal),
    logAttributes: canLog && !doneWorkout ? `data-plan-goal-action="log-session" data-goal-id="${goal.id}"` : "",
  };
}

// One item per plan goal that trains on this date, unless one of the day's workouts
// already has the goal's exercise in it (then that move shows the target instead).
export function getGoalSessionItems(centralDate, savedWorkoutsThatDay, { canLog = false } = {}) {
  return getPlanGoals().filter((goal) => !isAnyDayGoal(goal)).flatMap((goal) => {
    const session = findSessionTargetOnDate(goal, centralDate);
    if (!session || hasExerciseOfGoal(savedWorkoutsThatDay, goal)) return [];
    return [makeGoalSessionItem(goal, centralDate, session, { canLog, doneWorkout: findGoalSessionLog(goal, centralDate) })];
  });
}

// "3 times a week" goals with a session left this week: offered any day, one at a time. Done today shows as done.
// Lift goals inside Strength are not here: they come with that workout. Nor are the race plan's long sessions (getOpenGoalLongItems).
export function getAnyDayGoalItems(savedWorkoutsOnOffer) {
  const todayDate = getTodayCentralDate();
  return getPlanGoals().filter((goal) => isAnyDayGoal(goal) && !isInStrengthWorkout(goal) && !isInRacePlan(goal)).flatMap((goal) => {
    if (goal.savedWorkoutId) return listWorkoutGoalItems(goal).filter((item) => !item.doneWorkout).slice(0, 1);
    const doneWorkout = findGoalSessionLog(goal, todayDate);
    const session = findSessionTargetOnDate(goal, todayDate);
    if (!doneWorkout && (!session || hasExerciseOfGoal(savedWorkoutsOnOffer, goal))) return [];
    return [makeGoalSessionItem(goal, todayDate, session, { canLog: true, doneWorkout })];
  });
}

// A goal to do one of your saved workouts (KOT Hard, 2 times a week): the race plan and your own plan already hold some of
// the week's times. These are the ones on top of that, done ones first.
function listWorkoutGoalItems(goal) {
  const savedWorkout = findWorkoutOfGoal(goal);
  if (!savedWorkout || getTodayCentralDate() > goal.deadlineDate) return [];
  const ownPlanIds = hasPlanEnded() ? [] : [...getListIds(), ...[1, 2, 3, 4, 5, 6, 7].flatMap((dayOfWeek) => getPlanDayIds(dayOfWeek))];
  const plannedCount = (countSavedWorkoutInRaceWeek(savedWorkout.id)?.total ?? 0) + ownPlanIds.filter((plannedId) => plannedId === savedWorkout.id).length;
  const extraLogs = listWorkoutLogsInWeek(savedWorkout.id, getMondayOfThisCentralWeek()).slice(plannedCount);
  return Array.from({ length: Math.max(goal.perWeek - plannedCount, 0) }, (unused, index) => {
    const cardItem = makeSavedWorkoutCardItem(savedWorkout);
    const doneWorkout = extraLogs[index] ?? null;
    return { ...cardItem, id: `goal:${goal.id}:extra-${index}`, goal, isAnyDayGoal: true, doneWorkout, logAttributes: doneWorkout ? "" : cardItem.logAttributes };
  });
}

// All of this week's goal sessions, for Today: the days you trained for it, then the ones left. Any day works for those.
// Left out: goals that come with another workout (Strength, the race plan, or one of openWorkouts).
export function getGoalItemsThisWeek(openWorkouts, usedWorkouts) {
  const mondayDate = getMondayOfThisCentralWeek();
  const sundayDate = addDaysToDate(mondayDate, 6);
  return getPlanGoals().filter((goal) => !isInStrengthWorkout(goal) && !isInRacePlan(goal)).flatMap((goal) => {
    if (goal.savedWorkoutId) return listWorkoutGoalItems(goal);
    const trainedWorkouts = data.workouts.filter((workout) => getCentralDate(workout.performedAt) >= mondayDate && doesWorkoutTrainGoal(goal, workout));
    const workoutByDate = new Map(trainedWorkouts.map((workout) => [getCentralDate(workout.performedAt), workout])); // one a day counts
    const doneItems = [...workoutByDate].filter(([, workout]) => !usedWorkouts.has(workout))
      .map(([date, doneWorkout]) => makeGoalSessionItem(goal, date, null, { canLog: false, doneWorkout }));
    if (hasExerciseOfGoal(openWorkouts, goal)) return doneItems;
    const sessionTargets = buildSessionTargets(goal);
    // Set days: one you haven't done yet is still left, whatever day it was for.
    const setDates = goal.planning.weekdays.map((dayOfWeek) => addDaysToDate(mondayDate, dayOfWeek - 1)).filter((date) => date >= goal.startDate && date <= goal.deadlineDate);
    const leftCount = isAnyDayGoal(goal) ? sessionTargets.filter((session) => session.date <= sundayDate).length : Math.max(setDates.length - workoutByDate.size, 0);
    return [...doneItems, ...sessionTargets.slice(0, leftCount).map((session) => makeGoalSessionItem(goal, `${session.date}:left`, session, { canLog: true }))];
  });
}

function logGoalSession(goal) {
  if (goal.savedWorkoutId) { openLogScreen({ startingWorkout: findWorkoutOfGoal(goal) }); return; }
  const session = findSessionTargetOnDate(goal, getTodayCentralDate()) ?? buildSessionTargets(goal)[0]; // Today offers the week's other days too
  const activityTypeId = goal.exerciseName ? "lift" : goal.activityTypeId === "any" ? "other" : goal.activityTypeId;
  openLogSheetPrefilled({
    name: getGoalSubjectName(goal),
    activityTypeId,
    targetDetails: buildSessionLogDetails(goal, session?.value),
    targetDurationMinutes: buildSessionLogMinutes(goal, session?.value),
    goalId: goal.id,
  });
}


// ============================================================
// Taps
// ============================================================

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-plan-goal-action]");
  if (!actionButton) return;
  const { planGoalAction, goalId } = actionButton.dataset;
  const goal = goalId ? (findPlanGoal(goalId) ?? (data.goals ?? []).find((eachGoal) => eachGoal.id === goalId)) : null;

  if (planGoalAction === "toggle-section") {
    isPlanGoalSectionOpen = !isPlanGoalSectionOpen;
    toggleFold(actionButton, isPlanGoalSectionOpen);
    return;
  }
  if (planGoalAction === "new-plan-goal") { openGoalSheet(null, { forPlan: true }); return; }
  if (planGoalAction === "open-plan-goal") { openPlanGoalPage(goal); return; }
  if (planGoalAction === "toggle-on-plan" || planGoalAction === "detach-goal") { buzz(); togglePlanGoal(goal); return; }
  if (planGoalAction === "edit-plan-goal") { openGoalSheet(goal, { forPlan: Boolean(goal.planning) }); return; } // editing never switches it on
  if (planGoalAction === "delete-goal") { deleteWithUndo("goal", goalId); return; }
  if (planGoalAction === "log-session") {
    if (actionButton.dataset.quick) logAsPlanned(() => logGoalSession(goal)); else logGoalSession(goal);
    return;
  }

  if (planGoalAction === "toggle-goal-auto") goal.planning.autoAdjust = !isAutoAdjustOn(goal);
  if (planGoalAction === "days-mode") { buzz(); Object.assign(goal.planning, switchTrainingMode(goal.planning, actionButton.dataset.value)); }
  if (planGoalAction === "days-circle") { buzz(); Object.assign(goal.planning, tapTrainingCircle(goal.planning, Number(actionButton.dataset.day))); }
  if (planGoalAction === "move-deadline") {
    goal.deadlineDate = actionButton.dataset.date;
    goal.isMatchingRace = false; // its own date from now on
    stretchPlanToDate(goal.deadlineDate);
    if (isRampGoal(goal)) goal.planning.nextValue = makeStartingNextValue(goal);
  }
  if (planGoalAction === "undo-change") { undoLatestChange(goal); redrawPlanGoal(goal); return; }
  if (planGoalAction === "accept-change") { acceptPendingChange(goal); redrawPlanGoal(goal); return; }
  if (planGoalAction === "skip-change") { skipPendingChange(goal); redrawPlanGoal(goal); return; }
  if (planGoalAction === "edit-next") {
    goalBeingEditedInlineId = goal.id;
    inlineEditValue = goal.planning.pendingChange?.toValue ?? buildSessionTargets(goal)[0]?.value ?? goal.planning.nextValue;
    redrawPlanGoal(goal);
    return;
  }
  if (planGoalAction === "step-inline") {
    inlineEditValue = Math.max(Math.round((inlineEditValue + Number(actionButton.dataset.step)) * 10000) / 10000, 0);
    buzz();
    redrawPlanGoal(goal);
    return;
  }
  if (planGoalAction === "save-inline") {
    goalBeingEditedInlineId = null;
    setNextValueByHand(goal, inlineEditValue);
    redrawPlanGoal(goal);
    return;
  }
  redrawPlanGoal(goal);
});

// Typing the next target in the inline editor; ✓ still saves it.
document.addEventListener("number-typed", (event) => {
  if (event.detail.key !== "plan-goal-next" || !goalBeingEditedInlineId) return;
  inlineEditValue = Math.max(toStoredGoalValue(findPlanGoal(goalBeingEditedInlineId), event.detail.value), 0);
  if (event.detail.isDone) redrawPlanGoal(findPlanGoal(goalBeingEditedInlineId));
});
