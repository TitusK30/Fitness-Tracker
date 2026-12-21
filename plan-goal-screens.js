// Plan goals on screen: the goal card at the top of the Plan tab (pace, countdown, the session ramp,
// the latest change with Undo / Edit, auto-adjust switch) and the goal session blocks on Today and Plan.
// All the math is in plan-progression.js.
import { buildTypedClockHtml, buildTypedNumberHtml } from "./typed-number.js";
import { data, saveData } from "./store.js";
import { getCentralDate, getTodayCentralDate, getTodayCentralDayOfWeek, addDaysToDate } from "./dates.js";
import { findGoalKind, getGoalProgress, formatGoalValue, getGoalSubjectName, isSameExercise, getGoalUnit } from "./goals.js";
import {
  getPlanGoals, isRampGoal, isAutoAdjustOn, buildSessionTargets, findSessionTargetOnDate, checkGoalRealism,
  getLatestChange, undoLatestChange, acceptPendingChange, skipPendingChange, setNextValueByHand, getStepSize,
  describeSessionTarget, buildSessionLogDetails, buildSessionLogMinutes, makeStartingNextValue, stretchPlanToDate,
} from "./plan-progression.js";
import { getGoalMoveId, describeGoalTarget, buildGoalTrackHtml, openGoalSheet, formatShortDate, buildStartTagHtml } from "./goal-screens.js";
import { buildFigureStageHtml, redrawCurrentTab, openLogSheetPrefilled, buildDoneAndEditButtonsHtml, logAsPlanned } from "./app.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const PACE_LABELS = { on: "On pace", ahead: "Ahead", behind: "Behind", missed: "Past due" };

const openPlanGoalIds = new Set(); // plan goal cards opened to show the ramp and changes
let isPlanGoalSectionOpen = false; // the "Plan toward a goal" pill, folded by default
let goalBeingEditedInlineId = null; // the goal whose next target is open in the inline stepper
let inlineEditValue = null;

function findPlanGoal(goalId) {
  return getPlanGoals().find((goal) => goal.id === goalId);
}

// The date of the next Monday, Tuesday... from today (today counts).
export function getNextDateOfWeekday(dayOfWeek) {
  const daysAhead = (dayOfWeek - getTodayCentralDayOfWeek() + 7) % 7;
  return addDaysToDate(getTodayCentralDate(), daysAhead);
}


// ============================================================
// Plan tab: goal section
// ============================================================

export function buildPlanGoalSectionHtml() {
  const planGoals = getPlanGoals();
  const otherActiveGoals = (data.goals ?? []).filter((goal) => !goal.planning && !goal.completedDate);
  const attachChipsHtml = otherActiveGoals.map((goal) => `
    <button class="pill-button" data-plan-goal-action="attach-goal" data-goal-id="${goal.id}">+ ${escapeHtml(getGoalSubjectName(goal))} ${escapeHtml(describeGoalTarget(goal))}</button>`).join("");

  const planAutoSwitchHtml = planGoals.some(isRampGoal) ? `
    <button class="switch-row plan-auto-row" data-plan-goal-action="toggle-plan-auto">
      <span class="switch-icon">⟳</span><span class="switch-text">Auto-adjust</span>
      <span class="switch ${data.plan?.autoAdjust ?? true ? "on" : ""}"></span>
    </button>` : "";

  return `
    <div class="plan-goal-section ${isPlanGoalSectionOpen ? "is-expanded" : ""}">
      <button class="plan-goal-pill" data-plan-goal-action="toggle-section" aria-expanded="${isPlanGoalSectionOpen}">
        <span class="plan-goal-pill-icon">🎯</span>
        <span class="plan-goal-pill-text">Plan toward a goal</span>
        ${planGoals.length ? `<span class="plan-goal-count">${planGoals.length}</span>` : ""}
        <span class="plan-goal-chevron">⌄</span>
      </button>
      <div class="goal-details"><div class="goal-details-inner">
        ${planGoals.map(buildPlanGoalCardHtml).join("")}
        <button class="add-workout-button plan-goal-add" data-plan-goal-action="new-plan-goal">+ ${planGoals.length ? "Another goal" : "New goal"}</button>
        ${attachChipsHtml ? `<div class="plan-attach-label">Or add one you already have</div><div class="deadline-chips attach-goal-chips">${attachChipsHtml}</div>` : ""}
        ${planAutoSwitchHtml}
      </div></div>
    </div>`;
}

function buildPlanGoalCardHtml(goal) {
  const goalKind = findGoalKind(goal.kind);
  const progress = getGoalProgress(goal);
  const sessions = buildSessionTargets(goal);
  const paceState = progress.paceState;

  const statusHtml = progress.daysLeft != null
    ? `<span class="goal-status ${paceState ?? ""}">${progress.daysLeft < 0 ? "Past" : `${progress.daysLeft}d`}</span>` : "";
  const paceHtml = paceState ? `<span class="pace-pill ${paceState}">${PACE_LABELS[paceState]}</span>` : "";

  const numbersHtml = goal.kind === "showup" && goal.scope === "week"
    ? `<b>${progress.current ?? 0}</b><span>/ ${progress.target} wk</span>`
    : `<b>${formatGoalValue(goal, progress.current ?? progress.start)}</b><span>→ ${escapeHtml(describeGoalTarget(goal))}</span>`;

  // The ramp: the next sessions as chips, the first one highlighted. Biggest step is the deadline.
  const shownSessions = sessions.slice(0, 8);
  const getSessionLabel = (session, sessionIndex) => (sessionIndex === 0 && session.date === getTodayCentralDate() ? "Today" : formatShortDate(session.date));
  const rampHtml = shownSessions.length ? `
    <div class="session-ramp">
      ${shownSessions.map((session, sessionIndex) => `
        <span class="ramp-chip ${sessionIndex === 0 ? "is-next" : ""}">
          <small>${getSessionLabel(session, sessionIndex)}</small>
          <b>${session.value == null ? "✓" : formatGoalValue(goal, session.value)}</b>
        </span>`).join("")}
      ${sessions.length > shownSessions.length ? `<span class="ramp-chip more"><small>+${sessions.length - shownSessions.length}</small><b>🏁</b></span>` : ""}
    </div>` : `<p class="muted ramp-empty">No sessions left</p>`;

  // The weekdays it trains on (M T W...).
  const weekdayChipsHtml = WEEKDAY_LETTERS.map((letter, dayIndex) => `
      <button class="weekday-chip ${goal.planning.weekdays.includes(dayIndex + 1) ? "on" : ""}" data-plan-goal-action="toggle-weekday" data-goal-id="${goal.id}" data-day="${dayIndex + 1}">${letter}</button>`).join("");

  // Folded: name, pace, the big number, the track and the next session. Open: days, the ramp, changes, edit.
  const isOpen = openPlanGoalIds.has(goal.id);
  const nextSession = sessions[0];
  const nextChipHtml = nextSession ? `
    <span class="next-session-chip"><small>Next · ${getSessionLabel(nextSession, 0)}</small><b>${nextSession.value == null ? "✓" : formatGoalValue(goal, nextSession.value)}</b></span>` : "";
  const isChangeWaiting = Boolean(goal.planning.pendingChange) || goalBeingEditedInlineId === goal.id;

  return `
    <div class="card goal-card plan-goal-card ${isOpen ? "is-expanded" : ""}" style="--goal-color:${goalKind.color}">
      <button class="goal-card-top goal-card-summary" data-plan-goal-action="toggle-open" data-goal-id="${goal.id}" aria-expanded="${isOpen}">
        ${buildFigureStageHtml(getGoalMoveId(goal))}
        <div class="goal-card-title">
          <strong>${escapeHtml(getGoalSubjectName(goal))}</strong>
          <span class="goal-tags">${paceHtml || `<span class="goal-kind-tag">${goalKind.label}</span>`}</span>
        </div>
        ${statusHtml}
        <span class="chevron goal-chevron">›</span>
      </button>
      <div class="goal-numbers">${numbersHtml}${nextChipHtml}</div>
      ${buildGoalTrackHtml(progress, progress.isDone)}
      ${buildRealismWarningHtml(goal)}
      ${isChangeWaiting && isRampGoal(goal) ? buildChangeLineHtml(goal) : ""}
      <div class="goal-details"><div class="goal-details-inner">
        ${goal.deadlineDate ? `<div class="goal-dates"><span>${buildStartTagHtml(goal, progress)}${formatShortDate(goal.startDate)}</span><span>🏁 ${formatShortDate(goal.deadlineDate)}</span></div>` : ""}
        <div class="weekday-chips">${weekdayChipsHtml}</div>
        ${rampHtml}
        ${!isChangeWaiting && isRampGoal(goal) ? buildChangeLineHtml(goal) : ""}
        <div class="goal-card-actions">
          <button class="pill-button" data-plan-goal-action="edit-plan-goal" data-goal-id="${goal.id}">✎ Edit</button>
          <button class="pill-button" data-plan-goal-action="detach-goal" data-goal-id="${goal.id}">Take off plan</button>
        </div>
      </div></div>
    </div>`;
}

// A goal that can't be reached at a steady pace gets a gentle warning and a one-tap later date.
function buildRealismWarningHtml(goal) {
  const { isTooFast, suggestedDate } = checkGoalRealism(goal);
  if (!isTooFast) return "";
  return `
    <div class="plan-warning">
      <span>⚠️ Tough pace</span>
      <button class="pill-button" data-plan-goal-action="move-deadline" data-goal-id="${goal.id}" data-date="${suggestedDate}">🏁 ${formatShortDate(suggestedDate)}</button>
    </div>`;
}

// The latest change with its reason (Undo / Edit), or a waiting suggestion (Accept / Edit / Skip),
// or the inline stepper while editing. The auto switch for this goal sits on the right.
function buildChangeLineHtml(goal) {
  const goalAutoHtml = `
    <button class="auto-pill ${isAutoAdjustOn(goal) ? "on" : ""}" data-plan-goal-action="toggle-goal-auto" data-goal-id="${goal.id}">⟳ Auto</button>`;

  if (goalBeingEditedInlineId === goal.id) {
    const step = getStepSize(goal);
    return `
      <div class="change-line editing">
        <button class="round-step" data-plan-goal-action="step-inline" data-step="${-step}">−</button>
        <span class="inline-value"><b>${goal.kind === "faster" ? buildTypedClockHtml("plan-goal-next", inlineEditValue) : buildTypedNumberHtml("plan-goal-next", inlineEditValue)}</b><small>${getGoalUnit(goal)} next</small></span>
        <button class="round-step" data-plan-goal-action="step-inline" data-step="${step}">+</button>
        <button class="small-button" data-plan-goal-action="save-inline" data-goal-id="${goal.id}">✓</button>
      </div>`;
  }

  const pendingChange = goal.planning.pendingChange;
  if (pendingChange) {
    return `
      <div class="change-line pending">
        <span class="change-arrow">${formatGoalValue(goal, pendingChange.fromValue)} → <b>${formatGoalValue(goal, pendingChange.toValue)}</b></span>
        <span class="change-reason">${escapeHtml(pendingChange.reason)}</span>
        <div class="change-buttons">
          <button class="small-button" data-plan-goal-action="accept-change" data-goal-id="${goal.id}">Accept</button>
          <button class="pill-button" data-plan-goal-action="edit-next" data-goal-id="${goal.id}">Edit</button>
          <button class="pill-button" data-plan-goal-action="skip-change" data-goal-id="${goal.id}">Skip</button>
          ${goalAutoHtml}
        </div>
      </div>`;
  }

  const latestChange = getLatestChange(goal);
  const arrow = latestChange ? (latestChange.toValue === latestChange.fromValue ? "＝" : (latestChange.toValue > latestChange.fromValue) !== (goal.kind === "faster") ? "▲" : "▼") : "";
  return `
    <div class="change-line">
      ${latestChange ? `
        <span class="change-arrow">${arrow} ${formatGoalValue(goal, latestChange.fromValue)} → <b>${formatGoalValue(goal, latestChange.toValue)}</b></span>
        <span class="change-reason">${escapeHtml(latestChange.reason)}</span>` : ""}
      <div class="change-buttons">
        ${latestChange ? `<button class="pill-button" data-plan-goal-action="undo-change" data-goal-id="${goal.id}">↶ Undo</button>` : ""}
        <button class="pill-button" data-plan-goal-action="edit-next" data-goal-id="${goal.id}">✎ Next</button>
        ${goalAutoHtml}
      </div>
    </div>`;
}


// ============================================================
// Goal session blocks (Today and the Plan tab's picked day)
// ============================================================

// The session target for an exercise on a date, if a plan goal trains it then: "3 × 5 @ 205 lb".
export function findGoalTargetTextForExercise(exerciseName, centralDate) {
  for (const goal of getPlanGoals()) {
    if (!goal.exerciseName || !isSameExercise(goal.exerciseName, exerciseName)) continue;
    const session = findSessionTargetOnDate(goal, centralDate);
    if (session) return `🎯 ${describeSessionTarget(goal, session.value)}`;
  }
  return null;
}

// A saved workout started on a goal day gets the goal's weight and reps filled in.
export function applyGoalTargetsToDetails(targetDetails, centralDate) {
  const exerciseSets = (targetDetails?.exercise_sets ?? []).map((exerciseSet) => {
    const goal = getPlanGoals().find((planGoal) => planGoal.exerciseName && isSameExercise(planGoal.exerciseName, exerciseSet.exercise_name));
    const session = goal && findSessionTargetOnDate(goal, centralDate);
    if (!session) return exerciseSet;
    const goalSet = buildSessionLogDetails(goal, session.value).exercise_sets[0];
    return { ...exerciseSet, sets: goalSet.sets, reps: goalSet.reps, weight_lbs: goalSet.weight_lbs ?? exerciseSet.weight_lbs };
  });
  return { ...targetDetails, exercise_sets: exerciseSets };
}

// One block per plan goal that trains on this date, unless one of the day's workouts already
// has the goal's exercise in it (then that row shows the target instead).
export function buildGoalSessionBlocksHtml(centralDate, savedWorkoutsThatDay, { canLog = false } = {}) {
  const exerciseNamesThatDay = savedWorkoutsThatDay.flatMap((savedWorkout) =>
    (savedWorkout.targetDetails?.exercise_sets ?? []).map((exerciseSet) => exerciseSet.exercise_name));
  return getPlanGoals().map((goal) => {
    const session = findSessionTargetOnDate(goal, centralDate);
    if (!session) return "";
    if (goal.exerciseName && exerciseNamesThatDay.some((exerciseName) => isSameExercise(exerciseName, goal.exerciseName))) return "";
    const goalKind = findGoalKind(goal.kind);
    const isLoggedToday = data.workouts.some((workout) => workout.goalSessionGoalId === goal.id && getCentralDate(workout.performedAt) === centralDate);
    const rightHtml = isLoggedToday ? `<span class="race-done-mark">✓</span>`
      : canLog ? buildDoneAndEditButtonsHtml(`data-plan-goal-action="log-session" data-goal-id="${goal.id}"`, getGoalSubjectName(goal), goalKind.color, { isSmall: true }) : "";
    return `
      <div class="card plan-block goal-session-block ${isLoggedToday ? "is-checked" : ""}" style="--type-color:${goalKind.color}">
        <div class="exercise-row">
          ${buildFigureStageHtml(getGoalMoveId(goal))}
          <span class="exercise-row-text">
            <strong>🎯 ${escapeHtml(getGoalSubjectName(goal))}</strong>
            <span class="session-target">${escapeHtml(describeSessionTarget(goal, session.value))}</span>
          </span>
          ${rightHtml}
        </div>
      </div>`;
  }).join("");
}

function logGoalSession(goal) {
  const session = findSessionTargetOnDate(goal, getTodayCentralDate());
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

  if (planGoalAction === "toggle-open") {
    const isNowOpen = !openPlanGoalIds.has(goalId);
    if (isNowOpen) openPlanGoalIds.add(goalId); else openPlanGoalIds.delete(goalId);
    actionButton.closest(".goal-card").classList.toggle("is-expanded", isNowOpen);
    actionButton.setAttribute("aria-expanded", isNowOpen);
    return;
  }
  if (planGoalAction === "toggle-section") {
    isPlanGoalSectionOpen = !isPlanGoalSectionOpen;
    actionButton.closest(".plan-goal-section").classList.toggle("is-expanded", isPlanGoalSectionOpen);
    actionButton.setAttribute("aria-expanded", isPlanGoalSectionOpen);
    return;
  }
  if (planGoalAction === "new-plan-goal") { openGoalSheet(null, { forPlan: true }); return; }
  if (planGoalAction === "edit-plan-goal" || planGoalAction === "attach-goal") { openGoalSheet(goal, { forPlan: true }); return; }
  if (planGoalAction === "log-session") {
    if (actionButton.dataset.quick) logAsPlanned(() => logGoalSession(goal)); else logGoalSession(goal);
    return;
  }

  if (planGoalAction === "detach-goal") {
    if (!confirm("Take this goal off the plan? The goal stays on the Goals tab.")) return;
    goal.planning = null;
  }
  if (planGoalAction === "toggle-plan-auto") {
    if (!data.plan) return;
    data.plan.autoAdjust = !(data.plan.autoAdjust ?? true);
    for (const planGoal of getPlanGoals()) planGoal.planning.autoAdjust = null; // the plan switch sets them all
  }
  if (planGoalAction === "toggle-goal-auto") goal.planning.autoAdjust = !isAutoAdjustOn(goal);
  if (planGoalAction === "toggle-weekday") {
    const dayOfWeek = Number(actionButton.dataset.day);
    const weekdays = goal.planning.weekdays;
    if (weekdays.includes(dayOfWeek) && weekdays.length === 1) return; // keep at least one day
    goal.planning.weekdays = weekdays.includes(dayOfWeek) ? weekdays.filter((day) => day !== dayOfWeek) : [...weekdays, dayOfWeek].sort();
  }
  if (planGoalAction === "move-deadline") {
    goal.deadlineDate = actionButton.dataset.date;
    stretchPlanToDate(goal.deadlineDate);
    if (isRampGoal(goal)) goal.planning.nextValue = makeStartingNextValue(goal);
  }
  if (planGoalAction === "undo-change") { undoLatestChange(goal); redrawCurrentTab(); return; }
  if (planGoalAction === "accept-change") { acceptPendingChange(goal); redrawCurrentTab(); return; }
  if (planGoalAction === "skip-change") { skipPendingChange(goal); redrawCurrentTab(); return; }
  if (planGoalAction === "edit-next") {
    goalBeingEditedInlineId = goal.id;
    inlineEditValue = goal.planning.pendingChange?.toValue ?? buildSessionTargets(goal)[0]?.value ?? goal.planning.nextValue;
    redrawCurrentTab();
    return;
  }
  if (planGoalAction === "step-inline") {
    inlineEditValue = Math.max(Math.round((inlineEditValue + Number(actionButton.dataset.step)) * 100) / 100, 0);
    navigator.vibrate?.(8);
    redrawCurrentTab();
    return;
  }
  if (planGoalAction === "save-inline") {
    goalBeingEditedInlineId = null;
    setNextValueByHand(goal, inlineEditValue);
    redrawCurrentTab();
    return;
  }
  saveData();
  redrawCurrentTab();
});

// Typing the next target in the inline editor; ✓ still saves it.
document.addEventListener("number-typed", (event) => {
  if (event.detail.key !== "plan-goal-next" || !goalBeingEditedInlineId) return;
  inlineEditValue = Math.max(event.detail.value, 0);
  if (event.detail.isDone) redrawCurrentTab();
});
