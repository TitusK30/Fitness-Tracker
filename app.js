import {
  data, saveData, newId, SWIM_STROKES, POOL_LAP_YARDS, describeSwimDistance,
  getAllActivityTypes, findActivityType, addCustomActivityType,
  getAllExerciseNames, rememberExerciseNames,
} from "./store.js";
import {
  getCentralDate, getTodayCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek,
  countDaysBetween, formatCentralDay, formatCentralTime, toDateTimeLocalValue, addDaysToDate,
} from "./dates.js";
import { MOVES, findMove, findMoveIdForExercise, findMoveIdForActivityType, buildFigureSvg } from "./figures.js";
import {
  drawCrewTab, buildTodayStreakButtonHtml, getMyWeeklyGoal, celebrateLoggedWorkout, refreshCrewsInBackground,
} from "./crew-screens.js";
import { drawGoalsTab, buildGoalStripHtml, celebrateNewGoalsAndAwards } from "./goal-screens.js";
import {
  buildPlanGoalSectionHtml, buildGoalSessionBlocksHtml, findGoalTargetTextForExercise, applyGoalTargetsToDetails, getNextDateOfWeekday,
} from "./plan-goal-screens.js";
import { adjustPlanGoalsAfterWorkout } from "./plan-progression.js";
import {
  ensurePlan, isSequencePlan, setPlanMode, putPlanBackToWeekdaysOnce, undoFinishedSequenceDay, getPlanDayIds, setPlanDayIds, removeSavedWorkoutFromPlan, describeWhereInPlan,
  getSequenceDays, getSequenceDayLabel, getCurrentSequenceDayIndex, getCurrentSequenceDay, isSequenceFinished,
  didFinishSequenceDayToday, insertSequenceDayAfter, removeSequenceDay, setSequenceDayDate,
  tagWorkoutWithPlanDay, advanceSequenceIfDayDone, finishCurrentSequenceDay, restartSequence,
} from "./plan-schedule.js";
import "./clear-buttons.js";
import "./sheets.js";
import "./exercise-reorder.js";
import { buildTypedClockHtml } from "./typed-number.js";
import { buildRaceCardHtml, buildRaceTodayHtml, resetRaceCheckFields, readRaceCheck } from "./race-plan-screens.js";
import { openMovePicker, doesMoveMatchSearch, makeEmptyFilters, doesMovePassFilters, buildFilterButtonHtml, openFilterSheet, isFavoriteMove } from "./move-picker.js";

const BACKFILL_WINDOW_HOURS = 24;
const DAY_NAMES_MONDAY_FIRST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

let currentTab = "today";
let selectedPlanDayOfWeek = getTodayCentralDayOfWeek(); // the day being built on the Plan tab
let selectedSequenceDayIndex = null; // the same, for a Day 1..N plan (null = the day you're on)
let expandedSavedWorkoutIds = new Set(); // Workouts tab cards opened by a tap (all closed again when you switch tabs)

// The sheet does two jobs: logging a workout, or building a saved workout.
let sheetMode = "log";                  // "log" or "saved-workout"
let savedWorkoutBeingEditedId = null;   // set when editing an existing saved workout
let startedFromSavedWorkoutId = null;   // set when logging a saved workout via Start
let startedRaceSession = null;          // set when logging a race plan session ({ weekNumber, dayNumber, sessionIndex })
let startedGoalSessionGoalId = null;    // set when logging a plan goal's session for today
let stayOnTodayAfterSave = false;       // a one-tap ✓ Done stays on Today instead of jumping to History
let selectedActivityTypeId = null;
let selectedHowItFelt = null;
let isLoggingEarlierWorkout = false;

const element = (id) => document.getElementById(id);
const screenElement = element("screen");


// ============================================================
// Tabs
// ============================================================

// The one list of tabs. The bottom bar and the side menu are both built from it,
// so a new tab only needs adding here (plus its drawer in drawCurrentTab).
const TABS = [
  { name: "today", label: "Today", iconSvg: `<path d="M5 12.5l4.5 4.5L19 7.5"/>` },
  { name: "history", label: "History", iconSvg: `<path d="M5 7h14M5 12h14M5 17h14"/>` },
  { name: "workouts", label: "Workouts", iconSvg: `<path d="M3 12h18M6 8v8M9 9.5v5M18 8v8M15 9.5v5"/>` },
  { name: "week", label: "Plan", iconSvg: `<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>` },
  { name: "goals", label: "Goals", iconSvg: `<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5c0 3 1.5 4.5 3.5 4.8M16 6h3c0 3-1.5 4.5-3.5 4.8M12 13v4M8.5 20h7M10 17h4"/>` },
  { name: "moves", label: "Exercises", iconSvg: `<circle cx="12" cy="4.5" r="2"/><path d="M5 9l7 1 7-1M12 10v5M12 15l-4 6M12 15l4 6"/>` },
  { name: "crew", label: "Crew", iconSvg: `<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><circle cx="16.6" cy="9.3" r="2.6"/><path d="M15.4 13.9c2.6-.2 4.5 1.5 5.1 4.6"/>` },
];

function buildTabButtonsHtml() {
  return TABS.map((tab) => `
    <button data-action="go-tab" data-tab="${tab.name}" aria-label="${tab.label}">
      <span class="tab-icon"><svg viewBox="0 0 24 24">${tab.iconSvg}</svg></span><span class="tab-label">${tab.label}</span>
    </button>`).join("");
}
element("tab-bar").innerHTML = buildTabButtonsHtml();
element("side-menu-panel").innerHTML = buildTabButtonsHtml();

function openSideMenu() {
  element("side-menu").classList.remove("side-menu-closed");
  element("side-menu").setAttribute("aria-hidden", "false");
}
function closeSideMenu() {
  element("side-menu").classList.add("side-menu-closed");
  element("side-menu").setAttribute("aria-hidden", "true");
}
// Tapping the dark area beside the menu closes it.
element("side-menu").addEventListener("click", (event) => {
  if (event.target === element("side-menu")) closeSideMenu();
});

function drawCurrentTab() {
  for (const tabButton of document.querySelectorAll("#tab-bar button, #side-menu-panel button")) {
    tabButton.classList.toggle("selected", tabButton.dataset.tab === currentTab);
  }
  const tabDrawers = { today: drawTodayTab, history: drawHistoryTab, workouts: drawWorkoutsTab, week: drawWeekTab, goals: drawGoalsTab, moves: drawMovesTab, crew: drawCrewTab };
  screenElement.innerHTML = tabDrawers[currentTab]();
}

// Redraw from other files (crew screens). onlyTab skips it when another tab is showing,
// and a background redraw never wipes a box you are typing in.
export function redrawCurrentTab({ onlyTab = null } = {}) {
  if (onlyTab && onlyTab !== currentTab) return;
  if (onlyTab && screenElement.contains(document.activeElement) && document.activeElement.matches("input")) return;
  drawCurrentTab();
}

// Redraws keep the scroll spot (checking a row off); switching tabs starts at the top.
function goToTab(tabName) {
  currentTab = tabName;
  expandedSavedWorkoutIds.clear();
  drawCurrentTab();
  window.scrollTo(0, 0);
  if (tabName === "crew") refreshCrewsInBackground();
}

// One click handler for every button on the tabs. Each button says what it does in data-action.
document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const { action, id, tab } = actionButton.dataset;

  if (action === "go-tab") { closeSideMenu(); goToTab(tab); }
  if (action === "open-side-menu") openSideMenu();
  if (action === "log-workout") openSheet({ mode: "log" });
  if (action === "start-saved-workout") {
    const openFilledSheet = () => openSheet({ mode: "log", startingSavedWorkout: findSavedWorkout(id) });
    if (actionButton.dataset.quick) logAsPlanned(openFilledSheet); else openFilledSheet();
  }
  if (action === "new-saved-workout") openSheet({ mode: "saved-workout" });
  if (action === "edit-saved-workout") openSheet({ mode: "saved-workout", savedWorkoutToEdit: findSavedWorkout(id) });
  if (action === "delete-saved-workout") deleteSavedWorkout(id);
  if (action === "toggle-saved-workout") toggleSavedWorkoutCard(actionButton);
  if (action === "delete-workout") deleteWorkout(id);
  if (action === "delete-plan") deletePlan();
  if (action === "pick-plan-day") { selectedPlanDayOfWeek = Number(actionButton.dataset.day); drawCurrentTab(); }
  if (action === "open-plan-workout-picker") openPlanWorkoutPicker();
  if (action === "close-plan-workout-picker") closePlanWorkoutPicker();
  if (action === "add-to-day") { closePlanWorkoutPicker(); addWorkoutToPlanDay(id); }
  if (action === "remove-from-day") removeWorkoutFromPlanDay(Number(actionButton.dataset.index));
  if (action === "move-up-in-day") moveWorkoutUpInPlanDay(Number(actionButton.dataset.index));
  if (action === "toggle-check") { toggleCheckedItem(actionButton.dataset.checkKey); drawCurrentTab(); }
  if (action === "open-move") openMoveSheet(actionButton.dataset.move, actionButton.dataset);
  if (action === "close-move") closeMoveSheet();
  if (action === "open-moves-filter") openMovesTabFilter();
  if (action === "repeat-plan") repeatPlan();
  if (action === "set-plan-mode") { setPlanMode(actionButton.dataset.mode); selectedSequenceDayIndex = null; drawCurrentTab(); }
  if (action === "pick-sequence-day") { selectedSequenceDayIndex = Number(actionButton.dataset.index); drawCurrentTab(); }
  if (action === "add-sequence-day") { selectedSequenceDayIndex = insertSequenceDayAfter(Number(actionButton.dataset.index)); drawCurrentTab(); }
  if (action === "remove-sequence-day" && (!getPlanDayIds(getPickedSequenceDayIndex()).length || confirm("Remove this day?"))) {
    removeSequenceDay(getPickedSequenceDayIndex()); selectedSequenceDayIndex = null; drawCurrentTab();
  }
  if (action === "clear-sequence-day-date") { setSequenceDayDate(getPickedSequenceDayIndex(), null); drawCurrentTab(); }
  if (action === "finish-sequence-day") { finishCurrentSequenceDay(); drawCurrentTab(); }
  if (action === "undo-finished-day") { undoFinishedSequenceDay(); drawCurrentTab(); }
  if (action === "undo-quick-log") undoQuickLog();
  if (action === "start-next-day-now") { data.plan.lastFinishedDate = null; saveData(); drawCurrentTab(); }
  if (action === "restart-sequence" && (isSequenceFinished() || confirm("Back to Day 1?"))) { restartSequence(); selectedSequenceDayIndex = null; drawCurrentTab(); }
  if (action === "open-plan-day") { selectedSequenceDayIndex = Number(actionButton.dataset.index); goToTab("week"); }
});

// The optional date on a Day 1..N day.
document.addEventListener("change", (event) => {
  if (!event.target.matches("[data-sequence-day-date]")) return;
  setSequenceDayDate(Number(event.target.dataset.sequenceDayDate), event.target.value);
  drawCurrentTab();
});


// ============================================================
// Shared look: the blue band at the top of every tab, pills, figures
// ============================================================

export function buildHeaderBandHtml(title, subtitle = "", rightSideHtml = "", bottomHtml = "") {
  return `
    <header class="header-band">
      <div class="header-band-row">
        <button class="menu-button" data-action="open-side-menu" aria-label="Menu">
          <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
        </button>
        <div class="header-title">
          <h1 class="display-title">${title}</h1>
          ${subtitle ? `<div class="header-subtitle">${subtitle}</div>` : ""}
        </div>
        ${rightSideHtml}
      </div>
      ${bottomHtml}
    </header>`;
}

function buildTypePillHtml(activityType) {
  return `<span class="type-pill" style="background:${activityType?.color ?? "#5b6b78"}">${escapeHtml(activityType?.name ?? "Workout")}</span>`;
}

function getMoveIdForType(activityType) {
  return findMoveIdForActivityType(activityType?.id, activityType?.name);
}

// A dark rounded box with a stick figure standing on a floor line.
export function buildFigureStageHtml(moveId, size = "small") {
  return `<div class="figure-stage ${size}">${buildFigureSvg(moveId, { isStill: size === "small" })}</div>`;
}

// "3 × 10 · 135 lb" for one exercise.
function describeExerciseTarget(exerciseSet) {
  const setsAndReps = exerciseSet.sets && exerciseSet.reps ? `${exerciseSet.sets} × ${exerciseSet.reps}`
    : exerciseSet.sets ? `${exerciseSet.sets} sets`
    : exerciseSet.reps ? `${exerciseSet.reps} reps` : "";
  const weight = exerciseSet.weight_lbs ? `${exerciseSet.weight_lbs} lb` : "";
  return [setsAndReps, weight].filter(Boolean).join(" · ");
}

// One exercise line: figure, name, sets x reps. Tap to watch the move.
function buildExerciseRowHtml(exerciseSet) {
  const moveId = findMoveIdForExercise(exerciseSet.exercise_name);
  const target = describeExerciseTarget(exerciseSet);
  return `
    <button class="exercise-row" data-action="open-move" data-move="${moveId}">
      ${buildFigureStageHtml(moveId)}
      <span class="exercise-row-text">
        <strong>${escapeHtml(exerciseSet.exercise_name)}</strong>
        ${target ? `<span class="muted">${escapeHtml(target)}</span>` : ""}
      </span>
      <span class="chevron">›</span>
    </button>`;
}

function buildStatChipsHtml(statTexts) {
  const nonEmptyStats = statTexts.filter(Boolean);
  if (nonEmptyStats.length === 0) return "";
  return `<div class="stat-chips">${nonEmptyStats.map((statText) => `<span class="stat-chip">${escapeHtml(statText)}</span>`).join("")}</div>`;
}


// ============================================================
// Today tab ("Today: Push Day", tap Start)
// ============================================================

function drawTodayTab() {
  const mondayDate = getMondayOfThisCentralWeek();
  const todayDate = getTodayCentralDate();
  const thisWeekDates = DAY_NAMES_MONDAY_FIRST.map((dayName, dayIndex) => addDaysToDate(mondayDate, dayIndex));
  const activeDaysThisWeek = countMyWorkoutDaysThisWeek();

  const weekStripHtml = `
    <div class="week-strip">
      ${thisWeekDates.map((date, dayIndex) => {
        const firstWorkoutThatDay = findWorkoutsOnDate(date)[0];
        const dayColor = firstWorkoutThatDay ? findActivityType(firstWorkoutThatDay.activityTypeId)?.color ?? "#5b6b78" : "";
        return `
          <div class="week-strip-day ${date === todayDate ? "is-today" : ""}">
            <span>${DAY_NAMES_MONDAY_FIRST[dayIndex][0]}</span>
            <span class="week-strip-dot" ${dayColor ? `style="background:${dayColor};border-color:${dayColor}"` : ""}>
              ${firstWorkoutThatDay ? "✓" : Number(date.slice(8))}
            </span>
          </div>`;
      }).join("")}
    </div>`;

  return `
    ${buildHeaderBandHtml("Today", formatCentralDay(new Date()),
      `<div class="header-right">${buildTodayStreakButtonHtml()}${buildProgressRingHtml(activeDaysThisWeek, getMyWeeklyGoal())}</div>`, weekStripHtml)}
    <div class="tab-body">
      ${buildRaceTodayHtml()}
      ${data.racePlan && !data.plan ? buildGoalSessionBlocksHtml(getTodayCentralDate(), [], { canLog: true }) : buildTodayCardHtml()}
      <button class="primary-button" data-action="log-workout">+ Log workout</button>
      ${buildGoalStripHtml()}
    </div>`;
}

function countMyWorkoutDaysThisWeek() {
  const mondayDate = getMondayOfThisCentralWeek();
  return DAY_NAMES_MONDAY_FIRST.filter((dayName, dayIndex) => findWorkoutsOnDate(addDaysToDate(mondayDate, dayIndex)).length > 0).length;
}

function findWorkoutsOnDate(centralDate) {
  return data.workouts.filter((workout) => getCentralDate(workout.performedAt) === centralDate);
}

// A ring that fills as the week fills up, with the count in the middle.
function buildProgressRingHtml(doneCount, totalCount) {
  const ringCircumference = 2 * Math.PI * 26;
  const filledLength = ringCircumference * Math.min(doneCount / totalCount, 1);
  return `
    <div class="progress-ring">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="26" class="ring-track"/>
        ${doneCount > 0 ? `<circle cx="32" cy="32" r="26" class="ring-fill" stroke-dasharray="${filledLength} ${ringCircumference}"/>` : ""}
      </svg>
      <span>${doneCount}<small>/${totalCount}</small></span>
    </div>`;
}

// The big calm card on Today for a day with nothing to do: a glowing icon, one word or two, and an optional line under it.
// iconName is "moon" (rest day) or "sun" (no plan yet). No stick figure here on purpose.
function buildTodayHeroHtml(iconName, title, footerHtml = "") {
  const iconSvg = iconName === "moon"
    ? `<svg class="today-hero-icon" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M40 10a22 22 0 1 0 14 38A24 24 0 0 1 40 10z" fill="currentColor"/>
        <circle class="today-hero-star" cx="50" cy="14" r="2"/><circle class="today-hero-star" cx="58" cy="28" r="1.4"/></svg>`
    : `<svg class="today-hero-icon" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="12" fill="currentColor"/>
        <g stroke="currentColor" stroke-width="4" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((angle) =>
          `<line x1="32" y1="8" x2="32" y2="13" transform="rotate(${angle} 32 32)"/>`).join("")}</g></svg>`;
  return `
    <div class="card today-hero today-hero-${iconName}">
      <span class="today-hero-glow">${iconSvg}</span>
      <h2 class="today-hero-title">${title}</h2>
      ${footerHtml}
    </div>`;
}

// "Next · Tue  [Swim]" under Rest day: the next weekday in the plan that has a workout.
function buildNextPlannedDayHtml() {
  const todayDayOfWeek = getTodayCentralDayOfWeek();
  for (let daysAhead = 1; daysAhead <= 7; daysAhead += 1) {
    const dayOfWeek = ((todayDayOfWeek - 1 + daysAhead) % 7) + 1;
    const nextSavedWorkout = getPlannedSavedWorkouts(dayOfWeek)[0];
    if (!nextSavedWorkout) continue;
    const dayLabel = daysAhead === 1 ? "Tomorrow" : DAY_NAMES_MONDAY_FIRST[dayOfWeek - 1].slice(0, 3);
    const typeColor = findActivityType(nextSavedWorkout.activityTypeId)?.color ?? "#5b6b78";
    return `
      <div class="today-hero-next">
        <span>${dayLabel}</span>
        <span class="type-pill" style="background:${typeColor}">${escapeHtml(nextSavedWorkout.name)}</span>
      </div>`;
  }
  return "";
}

function buildTodayCardHtml() {
  const plan = data.plan;
  if (!plan) {
    const goalSessionBlocksHtml = buildGoalSessionBlocksHtml(getTodayCentralDate(), [], { canLog: true });
    if (goalSessionBlocksHtml) return goalSessionBlocksHtml;
    return buildTodayHeroHtml("sun", "Free day", `<button class="pill-button" data-action="go-tab" data-tab="week">Plan your week</button>`);
  }
  if (isSequencePlan()) return buildSequenceTodayHtml();

  const daysSincePlanStart = countDaysBetween(plan.startDate, getTodayCentralDate());
  const planHasEnded = plan.numberOfWeeks && daysSincePlanStart >= plan.numberOfWeeks * 7;
  if (planHasEnded) {
    return `
      <div class="card hero-card">
        <h2 class="display-title">Plan finished 🎉</h2>
        <button class="pill-button" data-action="repeat-plan">Run it again</button>
      </div>`;
  }

  const todaysSavedWorkouts = getPlannedSavedWorkouts(getTodayCentralDayOfWeek());
  const goalSessionBlocksHtml = buildGoalSessionBlocksHtml(getTodayCentralDate(), todaysSavedWorkouts, { canLog: true });
  if (todaysSavedWorkouts.length === 0 && goalSessionBlocksHtml) return goalSessionBlocksHtml;
  if (todaysSavedWorkouts.length === 0) return buildTodayHeroHtml("moon", "Rest day", buildNextPlannedDayHtml());

  const blocksHtml = todaysSavedWorkouts.map((savedWorkout, blockIndex) => {
    const isDoneToday = data.workouts.some((workout) =>
      workout.savedWorkoutId === savedWorkout.id &&
      getCentralDate(workout.performedAt) === getTodayCentralDate());
    const footerHtml = isDoneToday
      ? `<div class="done-banner">✓ Logged</div>`
      : buildDoneAndEditButtonsHtml(`data-action="start-saved-workout" data-id="${savedWorkout.id}"`, savedWorkout.name, findActivityType(savedWorkout.activityTypeId)?.color);
    return buildPlanBlockHtml(savedWorkout, blockIndex + 1, { isCheckable: true, footerHtml, sessionDate: getTodayCentralDate() });
  }).join("");

  return buildTodaysOrderHtml(todaysSavedWorkouts) + goalSessionBlocksHtml + blocksHtml;
}

// Name, type pill and time: the top of a saved workout card.
// Lifts list each exercise with its figure. Other types show one row with the targets.
function buildSavedWorkoutRowsHtml(savedWorkout) {
  const targetDetails = savedWorkout.targetDetails ?? {};
  const exerciseSets = targetDetails.exercise_sets ?? [];
  if (exerciseSets.length) {
    return `<div class="exercise-list">${exerciseSets.map(buildExerciseRowHtml).join("")}</div>`;
  }
  const activityType = findActivityType(savedWorkout.activityTypeId);
  const moveId = getMoveIdForType(activityType);
  const targets = [
    targetDetails.activity_name,
    targetDetails.distance_miles && `${targetDetails.distance_miles} mi`,
    describeSwimDistance(targetDetails),
    targetDetails.stroke,
  ].filter(Boolean).join(" · ");
  return `
    <div class="exercise-list">
      <button class="exercise-row" data-action="open-move" data-move="${moveId}">
        ${buildFigureStageHtml(moveId)}
        <span class="exercise-row-text"><strong>${escapeHtml(activityType?.name ?? "Workout")}</strong>
          ${targets ? `<span class="muted">${escapeHtml(targets)}</span>` : ""}</span>
        <span class="chevron">›</span>
      </button>
    </div>`;
}


// ---------- ✓ Done (log it exactly as planned) and ✎ (change what you actually did) ----------

// actionAttributes is what the old "Log it" button had (e.g. data-action="start-saved-workout" data-id="…").
// Both buttons carry it: ✓ adds data-quick so the same start logs it in one tap; ✎ opens the filled-in sheet.
// isSmall: a round ✓ and ✎ for one-line rows (goal sessions, race sessions) instead of a full-width bar.
export function buildDoneAndEditButtonsHtml(actionAttributes, label, color = "#5b6b78", { isSmall = false } = {}) {
  const sharedAttributes = `${actionAttributes} data-label="${escapeHtml(label)}" data-color="${color}"`;
  if (isSmall) {
    return `
      <span class="done-edit-mini">
        <button class="edit-done-button" ${sharedAttributes} aria-label="Change what you did">✎</button>
        <button class="done-mini" ${sharedAttributes} data-quick="1" aria-label="Done as planned">✓</button>
      </span>`;
  }
  return `
    <div class="done-edit-row">
      <button class="done-button" ${sharedAttributes} data-quick="1">✓ Done</button>
      <button class="edit-done-button" ${sharedAttributes} aria-label="Change what you did">✎</button>
    </div>`;
}

// One tap: open the sheet filled with the plan (the same start the ✎ button uses), then save it right away.
// Saving goes through the normal path, so streaks, Day N, goals, auto-adjust and race check-ins all update.
// If something still needs typing (say an "Other" with no name), the sheet just stays open.
export function logAsPlanned(openTheFilledSheet) {
  openTheFilledSheet();
  if (!element("log-form").checkValidity()) return;
  stayOnTodayAfterSave = true;
  quickLogUndo = { workoutCountBefore: data.workouts.length, savedBefore: JSON.stringify({ plan: data.plan, goals: data.goals, racePlan: data.racePlan }) };
  element("log-form").requestSubmit();
  if (data.workouts.length > quickLogUndo.workoutCountBefore) showUndoToast(); else quickLogUndo = null;
}

// Undo a one-tap ✓ Done: remove only that workout and put the plan, goals and race plan back how they were.
let quickLogUndo = null;
let undoToastTimer = null;

function showUndoToast() {
  let toast = document.getElementById("undo-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "undo-toast";
    toast.innerHTML = `<span>✓ Logged</span><button data-action="undo-quick-log">↶ Undo</button>`;
    document.body.append(toast);
  }
  toast.hidden = false;
  clearTimeout(undoToastTimer);
  undoToastTimer = setTimeout(() => { toast.hidden = true; quickLogUndo = null; }, 8000);
}

function undoQuickLog() {
  document.getElementById("undo-toast").hidden = true;
  if (!quickLogUndo) return;
  const loggedWorkout = data.workouts[quickLogUndo.workoutCountBefore];
  data.workouts = data.workouts.filter((workout) => workout !== loggedWorkout);
  Object.assign(data, JSON.parse(quickLogUndo.savedBefore));
  quickLogUndo = null;
  saveData();
  drawCurrentTab();
}


// ---------- Plan blocks: a numbered card per workout, a numbered row per move, circles to check off ----------

// The rows of a saved workout: one per exercise for lifts, or one row for a run, swim, ride...
// With a sessionDate, a lift that a plan goal trains that day shows the goal's target instead.
function getSavedWorkoutItems(savedWorkout, sessionDate = null) {
  const targetDetails = savedWorkout.targetDetails ?? {};
  const exerciseSets = targetDetails.exercise_sets ?? [];
  if (exerciseSets.length) {
    return exerciseSets.map((exerciseSet) => ({
      name: exerciseSet.exercise_name,
      target: [(sessionDate && findGoalTargetTextForExercise(exerciseSet.exercise_name, sessionDate)) || describeExerciseTarget(exerciseSet), exerciseSet.exercise_note].filter(Boolean).join(" · "),
      moveId: findMoveIdForExercise(exerciseSet.exercise_name),
    }));
  }
  const activityType = findActivityType(savedWorkout.activityTypeId);
  return [{
    name: targetDetails.activity_name || activityType?.name || "Workout",
    target: [
      targetDetails.distance_miles && `${targetDetails.distance_miles} mi`,
      describeSwimDistance(targetDetails),
      targetDetails.stroke,
    ].filter(Boolean).join(" · "),
    moveId: getMoveIdForType(activityType),
  }];
}

// Check-offs are kept for today only, so they reset each morning.
function makeCheckKey(savedWorkoutId, itemIndex) {
  return `${savedWorkoutId}:${itemIndex}`;
}

function getTodaysCheckedKeys() {
  return data.checkedItems?.[getTodayCentralDate()] ?? [];
}

function toggleCheckedItem(checkKey) {
  const checkedKeys = getTodaysCheckedKeys();
  const updatedKeys = checkedKeys.includes(checkKey)
    ? checkedKeys.filter((eachKey) => eachKey !== checkKey)
    : [...checkedKeys, checkKey];
  data.checkedItems = { [getTodayCentralDate()]: updatedKeys };
  saveData();
}

// isCheckable: show the circles (Today). builderButtonsHtml: reorder and remove (Plan tab).
function buildPlanBlockHtml(savedWorkout, blockNumber, { isCheckable = false, builderButtonsHtml = "", footerHtml = "", sessionDate = null } = {}) {
  const activityType = findActivityType(savedWorkout.activityTypeId);
  const typeColor = activityType?.color ?? "#5b6b78";
  const items = getSavedWorkoutItems(savedWorkout, sessionDate);
  const checkedKeys = getTodaysCheckedKeys();
  const isAllChecked = isCheckable && items.every((item, itemIndex) => checkedKeys.includes(makeCheckKey(savedWorkout.id, itemIndex)));

  const rowsHtml = items.map((item, itemIndex) => {
    const checkKey = makeCheckKey(savedWorkout.id, itemIndex);
    const isChecked = isCheckable && checkedKeys.includes(checkKey);
    return `
      <div class="plan-row ${isChecked ? "is-checked" : ""}" style="--type-color:${typeColor}">
        ${isCheckable ? `<button class="check-circle" data-action="toggle-check" data-check-key="${checkKey}" aria-label="Check off">${isChecked ? "✓" : ""}</button>` : ""}
        <button class="exercise-row" data-action="open-move" data-move="${item.moveId}" data-target="${escapeHtml(item.target)}" ${isCheckable ? `data-check-key="${checkKey}"` : ""}>
          ${buildFigureStageHtml(item.moveId)}
          <span class="exercise-row-text">
            <strong><span class="row-number">${itemIndex + 1}.</span> ${escapeHtml(item.name)}</strong>
            ${item.target ? `<span class="muted">${escapeHtml(item.target)}</span>` : ""}
          </span>
          <span class="chevron">›</span>
        </button>
      </div>`;
  }).join("");

  return `
    <div class="card plan-block" style="--type-color:${typeColor}">
      <div class="plan-block-top">
        <span class="block-number">${blockNumber}</span>
        ${buildTypePillHtml(activityType)}
        <div class="plan-block-title">
          <h2 class="display-title">${escapeHtml(savedWorkout.name)}</h2>
          ${savedWorkout.targetDurationMinutes ? `<span class="time-tag">◷ ~${savedWorkout.targetDurationMinutes} min</span>` : ""}
        </div>
        ${isAllChecked ? `<span class="all-done">All done</span>` : ""}
        ${builderButtonsHtml}
      </div>
      <div class="exercise-list">${rowsHtml}</div>
      ${footerHtml ? `<div class="plan-block-footer">${footerHtml}</div>` : ""}
    </div>`;
}

// "1 Warm-up 8m › 2 Swim 20m › 3 Lift 50m" with a bar that fills as rows get checked.
function buildTodaysOrderHtml(savedWorkouts, { showProgress = true } = {}) {
  const orderChipsHtml = savedWorkouts.map((savedWorkout, blockIndex) => {
    const typeColor = findActivityType(savedWorkout.activityTypeId)?.color ?? "#5b6b78";
    return `
      <span class="order-chip">
        <span class="block-number small" style="background:${typeColor}">${blockIndex + 1}</span>
        ${escapeHtml(savedWorkout.name)}
        ${savedWorkout.targetDurationMinutes ? `<small>${savedWorkout.targetDurationMinutes}m</small>` : ""}
      </span>`;
  }).join(`<span class="order-arrow">›</span>`);

  let progressHtml = "";
  if (showProgress) {
    const checkedKeys = getTodaysCheckedKeys();
    let totalItemCount = 0;
    let checkedItemCount = 0;
    for (const savedWorkout of savedWorkouts) {
      getSavedWorkoutItems(savedWorkout).forEach((item, itemIndex) => {
        totalItemCount += 1;
        if (checkedKeys.includes(makeCheckKey(savedWorkout.id, itemIndex))) checkedItemCount += 1;
      });
    }
    progressHtml = `
      <div class="order-progress">
        <div class="order-progress-bar"><span style="width:${(checkedItemCount / totalItemCount) * 100}%"></span></div>
        <span class="muted">${checkedItemCount}/${totalItemCount}</span>
      </div>`;
  }

  return `<div class="card order-card"><div class="order-chips">${orderChipsHtml}</div>${progressHtml}</div>`;
}


// ============================================================
// History tab (newest first, grouped by day in Central time)
// ============================================================

function drawHistoryTab() {
  const newestFirst = [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  if (newestFirst.length === 0) {
    return `${buildHeaderBandHtml("History")}
      <div class="tab-body empty-state">${buildFigureStageHtml("run", "medium")}<p>No workouts yet</p></div>`;
  }

  let historyHtml = `${buildHeaderBandHtml("History", `${newestFirst.length} workout${newestFirst.length === 1 ? "" : "s"}`)}<div class="tab-body">`;
  let previousDayLabel = "";
  for (const workout of newestFirst) {
    const dayLabel = formatCentralDay(workout.performedAt);
    if (dayLabel !== previousDayLabel) {
      historyHtml += `<div class="day-heading">${dayLabel}</div>`;
      previousDayLabel = dayLabel;
    }
    historyHtml += buildWorkoutCardHtml(workout);
  }
  return historyHtml + `</div>`;
}

function buildWorkoutCardHtml(workout) {
  const activityType = findActivityType(workout.activityTypeId);
  const typeName = activityType?.name ?? "Workout";
  const details = workout.details ?? {};

  const workoutTitle = details.activity_name || findSavedWorkout(workout.savedWorkoutId)?.name || typeName;
  const paceOrSpeed = describePaceOrSpeed(typeName, details.distance_miles, workout.durationMinutes);
  const statsHtml = buildStatChipsHtml([
    details.distance_miles && `${details.distance_miles} mi`,
    describeSwimDistance(details),
    details.stroke,
    workout.durationMinutes && `◷ ${workout.durationMinutes} min`,
    paceOrSpeed,
    workout.howItFelt && `${"●".repeat(workout.howItFelt)}${"○".repeat(5 - workout.howItFelt)}`,
  ]);

  return `
    <div class="card workout-card">
      <div class="workout-card-top">
        ${buildFigureStageHtml(getMoveIdForType(activityType))}
        <div class="workout-card-body">
          <div class="card-row">
            <span class="workout-title">${escapeHtml(workoutTitle)}</span>
            <button class="icon-button" data-action="delete-workout" data-id="${workout.id}" aria-label="Delete workout">✕</button>
          </div>
          <div class="card-heading-tags">${workoutTitle === typeName ? "" : buildTypePillHtml(activityType)}<span class="muted">${formatCentralTime(workout.performedAt)}</span></div>
        </div>
      </div>
      ${statsHtml}
      ${buildExerciseSetsHtml(details.exercise_sets)}
      ${workout.note ? `<div class="workout-note">${escapeHtml(workout.note)}</div>` : ""}
    </div>`;
}

function buildExerciseSetsHtml(exerciseSets = []) {
  if (exerciseSets.length === 0) return "";
  return `<div class="exercise-list">${exerciseSets.map(buildExerciseRowHtml).join("")}</div>`;
}

// Pace (min per mile) for runs and distance types, speed (mph) for bike rides.
function describePaceOrSpeed(typeName, distanceMiles, durationMinutes) {
  if (!distanceMiles || !durationMinutes) return "";
  if (typeName === "Bike") return `${(distanceMiles / (durationMinutes / 60)).toFixed(1)} mph`;
  const minutesPerMile = durationMinutes / distanceMiles;
  const wholeMinutes = Math.floor(minutesPerMile);
  const leftoverSeconds = String(Math.round((minutesPerMile - wholeMinutes) * 60)).padStart(2, "0");
  return `${wholeMinutes}:${leftoverSeconds} /mi`;
}

function deleteWorkout(workoutId) {
  if (!confirm("Delete this workout?")) return;
  data.workouts = data.workouts.filter((workout) => workout.id !== workoutId);
  saveData();
  drawCurrentTab();
}


// ============================================================
// Workouts tab (saved workouts: a named group of exercises, e.g. "Push Day")
// ============================================================

function findSavedWorkout(savedWorkoutId) {
  return data.savedWorkouts.find((savedWorkout) => savedWorkout.id === savedWorkoutId);
}

function drawWorkoutsTab() {
  const savedWorkoutCardsHtml = [...data.savedWorkouts]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(buildCollapsibleSavedWorkoutCardHtml)
    .join("");

  return `
    ${buildHeaderBandHtml("Workouts", "Build it once, start it any time")}
    <div class="tab-body">
      <button class="primary-button" data-action="new-saved-workout">+ New workout</button>
      ${savedWorkoutCardsHtml || `<div class="empty-state">${buildFigureStageHtml("bench", "medium")}<p>No saved workouts yet</p></div>`}
    </div>`;
}

// Closed: name, type pill, move count, a few tiny figures, Start. Tap the top to open the full list.
function buildCollapsibleSavedWorkoutCardHtml(savedWorkout) {
  const isExpanded = expandedSavedWorkoutIds.has(savedWorkout.id);
  const activityType = findActivityType(savedWorkout.activityTypeId);
  const exerciseSets = savedWorkout.targetDetails?.exercise_sets ?? [];
  const previewMoveIds = exerciseSets.length
    ? exerciseSets.map((exerciseSet) => findMoveIdForExercise(exerciseSet.exercise_name))
    : [getMoveIdForType(activityType)];
  const previewFigureCount = 5;
  const hiddenFigureCount = previewMoveIds.length - previewFigureCount;
  const whereInPlan = describeWhereInPlan(savedWorkout.id);
  return `
    <div class="card plan-card saved-workout-card ${isExpanded ? "is-expanded" : ""}">
      <div class="saved-workout-summary" data-action="toggle-saved-workout" data-id="${savedWorkout.id}" role="button" tabindex="0" aria-expanded="${isExpanded}">
        <div class="saved-workout-summary-text">
          <h2 class="display-title">${escapeHtml(savedWorkout.name)}</h2>
          <div class="card-heading-tags">
            ${buildTypePillHtml(activityType)}
            ${exerciseSets.length ? `<span class="time-tag">${exerciseSets.length} ${exerciseSets.length === 1 ? "move" : "moves"}</span>` : ""}
            ${savedWorkout.targetDurationMinutes ? `<span class="time-tag">◷ ${savedWorkout.targetDurationMinutes} min</span>` : ""}
          </div>
        </div>
        <button class="small-button" data-action="start-saved-workout" data-id="${savedWorkout.id}">Start</button>
        <span class="chevron saved-workout-chevron">›</span>
      </div>
      <div class="saved-workout-preview">
        ${previewMoveIds.slice(0, previewFigureCount).map((moveId) => buildFigureStageHtml(moveId)).join("")}
        ${hiddenFigureCount > 0 ? `<span class="muted">+${hiddenFigureCount}</span>` : ""}
      </div>
      ${whereInPlan ? `<div class="plan-where">📅 ${whereInPlan}</div>` : ""}
      <div class="saved-workout-details">
        <div class="saved-workout-details-inner">
          ${buildSavedWorkoutRowsHtml(savedWorkout)}
          <div class="card-actions">
            <button class="pill-button" data-action="edit-saved-workout" data-id="${savedWorkout.id}">Edit</button>
            <button class="icon-button" data-action="delete-saved-workout" data-id="${savedWorkout.id}" aria-label="Delete workout">✕</button>
          </div>
        </div>
      </div>
    </div>`;
}

// Flip the class in place (no redraw) so the card slides open or shut.
function toggleSavedWorkoutCard(summaryElement) {
  const savedWorkoutId = summaryElement.dataset.id;
  const isNowExpanded = !expandedSavedWorkoutIds.has(savedWorkoutId);
  if (isNowExpanded) expandedSavedWorkoutIds.add(savedWorkoutId);
  else expandedSavedWorkoutIds.delete(savedWorkoutId);
  summaryElement.closest(".saved-workout-card").classList.toggle("is-expanded", isNowExpanded);
  summaryElement.setAttribute("aria-expanded", isNowExpanded);
}

function deleteSavedWorkout(savedWorkoutId) {
  const savedWorkout = findSavedWorkout(savedWorkoutId);
  if (!confirm(`Delete "${savedWorkout.name}"? It comes off your plan. Logged history stays.`)) return;
  data.savedWorkouts = data.savedWorkouts.filter((eachSavedWorkout) => eachSavedWorkout.id !== savedWorkoutId);
  removeSavedWorkoutFromPlan(savedWorkoutId);
  saveData();
  drawCurrentTab();
}


// ============================================================
// Week tab (saved workouts arranged Mon-Sun; a blank day is a rest day)
// ============================================================

function drawWeekTab() {
  if (data.savedWorkouts.length === 0) {
    return `
      ${buildHeaderBandHtml("Plan")}
      <div class="tab-body">
        ${buildRaceCardHtml()}
      ${buildPlanGoalSectionHtml()}
        ${buildGoalSessionBlocksHtml(getNextDateOfWeekday(selectedPlanDayOfWeek), [])}
        <div class="empty-state">${buildFigureStageHtml("overhead", "medium")}
        <p>Build a workout first</p>
        <button class="pill-button" data-action="go-tab" data-tab="workouts">Go to Workouts</button></div>
      </div>`;
  }

  if (isSequencePlan()) return drawSequencePlanTab();
  const plan = data.plan;
  const trainingDayCount = DAY_NAMES_MONDAY_FIRST.filter((dayName, dayIndex) => getPlannedSavedWorkouts(dayIndex + 1).length > 0).length;

  // Mon-Sun along the bottom of the blue band. Tap a day to build it.
  const dayPickerHtml = `
    <div class="week-strip">
      ${DAY_NAMES_MONDAY_FIRST.map((dayName, dayIndex) => {
        const dayOfWeek = dayIndex + 1;
        const plannedWorkouts = getPlannedSavedWorkouts(dayOfWeek);
        const dayColor = findActivityType(plannedWorkouts[0]?.activityTypeId)?.color ?? "";
        return `
          <button class="week-strip-day ${dayOfWeek === selectedPlanDayOfWeek ? "is-picked" : ""}" data-action="pick-plan-day" data-day="${dayOfWeek}">
            <span>${dayName.slice(0, 3)}</span>
            <span class="week-strip-dot" ${dayColor ? `style="background:${dayColor};border-color:${dayColor}"` : ""}>
              ${plannedWorkouts.length || ""}
            </span>
          </button>`;
      }).join("")}
    </div>`;

  const plannedWorkouts = getPlannedSavedWorkouts(selectedPlanDayOfWeek);
  const nextDateOfPickedDay = getNextDateOfWeekday(selectedPlanDayOfWeek);
  const goalSessionBlocksHtml = buildGoalSessionBlocksHtml(nextDateOfPickedDay, plannedWorkouts);
  const blocksHtml = plannedWorkouts.map((savedWorkout, blockIndex) => buildPlanBlockHtml(savedWorkout, blockIndex + 1, {
    sessionDate: nextDateOfPickedDay,
    builderButtonsHtml: `
      ${blockIndex > 0 ? `<button class="icon-button" data-action="move-up-in-day" data-index="${blockIndex}" aria-label="Move up">↑</button>` : ""}
      <button class="icon-button" data-action="remove-from-day" data-index="${blockIndex}" aria-label="Remove">✕</button>`,
  })).join("");

  const startsText = plan ? `Starts ${new Date(`${plan.startDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}` : "";

  return `
    ${buildHeaderBandHtml("Plan", startsText, buildProgressRingHtml(trainingDayCount, 7), dayPickerHtml)}
    <div class="tab-body">
      ${buildPlanModeToggleHtml()}
      ${buildRaceCardHtml()}
      ${buildPlanGoalSectionHtml()}
      <div class="day-heading">${DAY_NAMES_MONDAY_FIRST[selectedPlanDayOfWeek - 1]}</div>
      ${plannedWorkouts.length > 1 ? buildTodaysOrderHtml(plannedWorkouts, { showProgress: false }) : ""}
      ${goalSessionBlocksHtml}
      ${blocksHtml || (goalSessionBlocksHtml ? "" : `<div class="plan-rest-line">☾ Rest</div>`)}
      <button class="add-workout-button" data-action="open-plan-workout-picker">+ Add workout</button>
      ${plan ? `<button class="quiet-button" data-action="delete-plan">Delete plan</button>` : ""}
    </div>`;
}

// A day can hold several workouts in order (warm-up, swim, lift, stretch).
// dayKey is a weekday (1-7), or a day position in a Day 1..N plan (plan-schedule.js knows which).
function getPlannedSavedWorkouts(dayKey) {
  return getPlanDayIds(dayKey).map(findSavedWorkout).filter(Boolean);
}

// The plan saves itself on every change. A new plan starts on Monday of this week.
function changePlanDay(changeTheIds) {
  ensurePlan();
  const dayKey = isSequencePlan() ? getPickedSequenceDayIndex() : selectedPlanDayOfWeek;
  const plannedIds = getPlanDayIds(dayKey);
  changeTheIds(plannedIds);
  setPlanDayIds(dayKey, plannedIds);
  saveData();
  drawCurrentTab();
}

function addWorkoutToPlanDay(savedWorkoutId) {
  changePlanDay((plannedIds) => plannedIds.push(savedWorkoutId));
}

function removeWorkoutFromPlanDay(blockIndex) {
  changePlanDay((plannedIds) => plannedIds.splice(blockIndex, 1));
}

function moveWorkoutUpInPlanDay(blockIndex) {
  changePlanDay((plannedIds) => plannedIds.splice(blockIndex - 1, 0, ...plannedIds.splice(blockIndex, 1)));
}

// The "+ Add workout" popup: every saved workout with its stick figure. Tap one to add it to the picked day.
function openPlanWorkoutPicker() {
  document.getElementById("plan-workout-picker-list").innerHTML = [...data.savedWorkouts]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((savedWorkout) => {
      const activityType = findActivityType(savedWorkout.activityTypeId);
      return `
        <button type="button" class="picker-row" data-action="add-to-day" data-id="${savedWorkout.id}">
          ${buildFigureStageHtml(getMoveIdForType(activityType))}
          <span class="picker-row-name">${escapeHtml(savedWorkout.name)}</span>
          <span class="picker-plus">+</span>
        </button>`;
    }).join("");
  document.getElementById("plan-workout-picker").hidden = false;
}

function closePlanWorkoutPicker() {
  document.getElementById("plan-workout-picker").hidden = true;
}

// Tapping the dim area around the picker closes it too.
document.getElementById("plan-workout-picker").addEventListener("click", (event) => {
  if (event.target.id === "plan-workout-picker") closePlanWorkoutPicker();
});

// A plan that ran out of weeks starts repeating again.
function repeatPlan() {
  if (!data.plan) return;
  data.plan.numberOfWeeks = null;
  saveData();
  drawCurrentTab();
}

function deletePlan() {
  if (!confirm("Delete this plan? Your saved workouts and history stay.")) return;
  data.plan = null;
  saveData();
  drawCurrentTab();
}


// ============================================================
// Day 1..N plans (a playlist of days instead of Mon-Sun). The rules live in plan-schedule.js.
// ============================================================

// A small ⚙ menu on the Plan tab: Schedule style Mon–Sun (default) or Day 1…N. Both layouts stay saved.
// It only changes when you tap one, never on its own.
function buildPlanModeToggleHtml() {
  const mode = isSequencePlan() ? "sequence" : "weekdays";
  return `
    <details class="plan-settings">
      <summary aria-label="Plan settings">⚙</summary>
      <div class="plan-settings-menu">
        <small>Schedule style</small>
        <button class="${mode === "weekdays" ? "selected" : ""}" data-action="set-plan-mode" data-mode="weekdays">${mode === "weekdays" ? "✓ " : ""}Mon–Sun</button>
        <button class="${mode === "sequence" ? "selected" : ""}" data-action="set-plan-mode" data-mode="sequence">${mode === "sequence" ? "✓ " : ""}Day 1…N</button>
        <p class="muted">Day 1…N: next day waits until you finish the last one.</p>
      </div>
    </details>`;
}

function getPickedSequenceDayIndex() {
  const lastDayIndex = getSequenceDays().length - 1;
  if (selectedSequenceDayIndex == null || selectedSequenceDayIndex > lastDayIndex) return Math.min(getCurrentSequenceDayIndex(), lastDayIndex);
  return selectedSequenceDayIndex;
}

function formatShortPlanDate(centralDate) {
  return new Date(`${centralDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

// The date a goal session would land on for a plan day: its own date, or today for the day you're on.
function getSequenceDaySessionDate(dayIndex) {
  const day = getSequenceDays()[dayIndex];
  if (day?.date) return day.date;
  return dayIndex === getCurrentSequenceDayIndex() ? getTodayCentralDate() : null;
}

// "Next up · Day 4": the day's figure, number, optional date and workouts. Tap to see it on the Plan tab.
function buildNextUpCardHtml(dayIndex, { showStartNow = false } = {}) {
  const day = getSequenceDays()[dayIndex];
  if (!day) return "";
  const savedWorkouts = getPlannedSavedWorkouts(dayIndex);
  const firstType = findActivityType(savedWorkouts[0]?.activityTypeId);
  const moveId = savedWorkouts.length ? getMoveIdForType(firstType) : "stretch";
  return `
    <div class="card next-up-card" style="--type-color:${firstType?.color ?? "#5b6b78"}">
      <button class="next-up-row" data-action="open-plan-day" data-index="${dayIndex}">
        ${buildFigureStageHtml(moveId)}
        <span class="next-up-text">
          <small>Next up</small>
          <strong class="display-title">${getSequenceDayLabel(dayIndex)}</strong>
          <span class="muted">${[day.date && formatShortPlanDate(day.date), savedWorkouts.length ? savedWorkouts.map((savedWorkout) => escapeHtml(savedWorkout.name)).join(" · ") : "Rest"].filter(Boolean).join(" · ")}</span>
        </span>
        <span class="chevron">›</span>
      </button>
      ${showStartNow ? `<button class="quiet-button accent" data-action="start-next-day-now">Start now</button>` : ""}
    </div>`;
}

function buildSequenceTodayHtml() {
  const todayDate = getTodayCentralDate();
  if (isSequenceFinished()) {
    return `
      <div class="card hero-card">
        <h2 class="display-title">Plan finished 🎉</h2>
        <button class="pill-button" data-action="restart-sequence">Run it again</button>
      </div>`;
  }

  const currentDayIndex = getCurrentSequenceDayIndex();
  const currentDay = getCurrentSequenceDay();
  const goalBlocksTodayHtml = buildGoalSessionBlocksHtml(todayDate, [], { canLog: true });

  // Done for today: a check for the day you finished, and what comes next (you can start it early).
  if (didFinishSequenceDayToday()) {
    return `
      <div class="card hero-card day-done-card">
        <span class="day-done-check">✓</span>
        <h2 class="display-title">${getSequenceDayLabel(data.plan.lastFinishedDayIndex ?? currentDayIndex - 1)}</h2>
        <button class="pill-button" data-action="undo-finished-day">↶ Undo</button>
      </div>
      ${goalBlocksTodayHtml}
      ${buildNextUpCardHtml(currentDayIndex, { showStartNow: true })}`;
  }

  // A day dated later waits for its date.
  if (currentDay.date && currentDay.date > todayDate) return goalBlocksTodayHtml + buildNextUpCardHtml(currentDayIndex);

  const savedWorkouts = getPlannedSavedWorkouts(currentDayIndex);
  const goalSessionBlocksHtml = buildGoalSessionBlocksHtml(todayDate, savedWorkouts, { canLog: true });
  const blocksHtml = savedWorkouts.map((savedWorkout, blockIndex) => {
    const isLoggedForThisDay = data.workouts.some((workout) =>
      workout.savedWorkoutId === savedWorkout.id && workout.planStepKey === data.plan.currentStepKey);
    const footerHtml = isLoggedForThisDay
      ? `<div class="done-banner">✓ Logged</div>`
      : buildDoneAndEditButtonsHtml(`data-action="start-saved-workout" data-id="${savedWorkout.id}"`, savedWorkout.name, findActivityType(savedWorkout.activityTypeId)?.color);
    return buildPlanBlockHtml(savedWorkout, blockIndex + 1, { isCheckable: true, footerHtml, sessionDate: todayDate });
  }).join("");
  const restHtml = savedWorkouts.length || goalSessionBlocksHtml ? "" : buildTodayHeroHtml("moon", "Rest day");

  return `
    <div class="day-heading sequence-day-heading">${getSequenceDayLabel(currentDayIndex)}${currentDay.date ? ` <small class="muted">${formatShortPlanDate(currentDay.date)}</small>` : ""}</div>
    ${savedWorkouts.length > 1 ? buildTodaysOrderHtml(savedWorkouts) : ""}
    ${goalSessionBlocksHtml}${blocksHtml}${restHtml}
    <button class="quiet-button accent" data-action="finish-sequence-day">✓ Day done</button>`;
}

function drawSequencePlanTab() {
  const sequenceDays = getSequenceDays();
  const currentDayIndex = getCurrentSequenceDayIndex();
  const pickedDayIndex = getPickedSequenceDayIndex();

  // Day 1, 2, 3... along the bottom of the blue band (scrolls sideways), then + for a new day.
  const dayPickerHtml = `
    <div class="week-strip sequence-strip">
      ${sequenceDays.map((day, dayIndex) => {
        const plannedWorkouts = getPlannedSavedWorkouts(dayIndex);
        const dayColor = findActivityType(plannedWorkouts[0]?.activityTypeId)?.color ?? "";
        const dayState = dayIndex < currentDayIndex ? "is-done" : dayIndex === currentDayIndex ? "is-current" : "";
        return `
          <button class="week-strip-day ${dayState} ${dayIndex === pickedDayIndex ? "is-picked" : ""}" data-action="pick-sequence-day" data-index="${dayIndex}">
            <span>${dayIndex + 1}</span>
            <span class="week-strip-dot" ${dayColor ? `style="background:${dayColor};border-color:${dayColor}"` : ""}>
              ${dayState === "is-done" ? "✓" : plannedWorkouts.length || ""}
            </span>
          </button>`;
      }).join("")}
      <button class="week-strip-day" data-action="add-sequence-day" data-index="${sequenceDays.length - 1}" aria-label="Add a day">
        <span>&nbsp;</span><span class="week-strip-dot add-day-dot">+</span>
      </button>
    </div>`;

  const plannedWorkouts = getPlannedSavedWorkouts(pickedDayIndex);
  const sessionDate = getSequenceDaySessionDate(pickedDayIndex);
  const goalSessionBlocksHtml = sessionDate ? buildGoalSessionBlocksHtml(sessionDate, plannedWorkouts) : "";
  const blocksHtml = plannedWorkouts.map((savedWorkout, blockIndex) => buildPlanBlockHtml(savedWorkout, blockIndex + 1, {
    sessionDate,
    builderButtonsHtml: `
      ${blockIndex > 0 ? `<button class="icon-button" data-action="move-up-in-day" data-index="${blockIndex}" aria-label="Move up">↑</button>` : ""}
      <button class="icon-button" data-action="remove-from-day" data-index="${blockIndex}" aria-label="Remove">✕</button>`,
  })).join("");

  // Just the day's name. New days come from the + at the end of the strip.
  const dayHeadingHtml = `<div class="day-heading">${getSequenceDayLabel(pickedDayIndex)}${pickedDayIndex < currentDayIndex ? " ✓" : ""}</div>`;

  const subtitle = isSequenceFinished() ? "Finished 🎉" : `Next up: ${getSequenceDayLabel(currentDayIndex)}`;
  return `
    ${buildHeaderBandHtml("Plan", subtitle, "", dayPickerHtml)}
    <div class="tab-body">
      ${buildPlanModeToggleHtml()}
      ${buildRaceCardHtml()}
      ${buildPlanGoalSectionHtml()}
      ${isSequenceFinished() || pickedDayIndex === currentDayIndex ? "" : buildNextUpCardHtml(currentDayIndex)}
      ${dayHeadingHtml}
      ${plannedWorkouts.length > 1 ? buildTodaysOrderHtml(plannedWorkouts, { showProgress: false }) : ""}
      ${goalSessionBlocksHtml}
      ${blocksHtml || (goalSessionBlocksHtml ? "" : `<div class="plan-rest-line">☾ Rest</div>`)}
      <button class="add-workout-button" data-action="open-plan-workout-picker">+ Add workout</button>
      ${sequenceDays.length > 1 ? `<button class="quiet-button" data-action="remove-sequence-day">Remove ${getSequenceDayLabel(pickedDayIndex)}</button>` : ""}
      <button class="quiet-button" data-action="delete-plan">Delete plan</button>
    </div>`;
}


// ============================================================
// Exercises tab (every stick figure, tap one to watch it big). Its id stays "moves".
// ============================================================

const MOVE_GROUPS_IN_ORDER = ["Strength", "Core", "Cardio", "Warm-up", "Mobility", "Stretches"];
let movesTabFilters = makeEmptyFilters();
let movesTabSearchText = "";

function drawMovesTab() {
  const searchBoxHtml = `<input id="moves-tab-search" class="band-search" type="search" placeholder="Search ${MOVES.length} exercises" autocomplete="off" value="${escapeHtml(movesTabSearchText)}">`;
  const searchRowHtml = `<div class="search-row">${searchBoxHtml}${buildFilterButtonHtml(movesTabFilters, `data-action="open-moves-filter"`)}</div>`;
  return `
    ${buildHeaderBandHtml("Exercises", "", "", searchRowHtml)}
    <div class="tab-body" id="moves-tab-body">${buildMoveGroupsHtml()}</div>`;
}

function openMovesTabFilter() {
  openFilterSheet({
    filters: movesTabFilters,
    includeMine: false,
    countResults: (draftFilters) => MOVES.filter((move) => doesMovePassFilters(move, draftFilters) && doesMoveMatchSearch(move, movesTabSearchText)).length,
    onApply: (appliedFilters) => { movesTabFilters = appliedFilters; drawCurrentTab(); },
  });
}

function buildMoveGroupsHtml() {
  const groupsHtml = MOVE_GROUPS_IN_ORDER.map((groupName) => {
    const movesInGroup = MOVES.filter((move) => move.group === groupName
      && doesMovePassFilters(move, movesTabFilters) && doesMoveMatchSearch(move, movesTabSearchText));
    if (movesInGroup.length === 0) return "";
    const moveTilesHtml = movesInGroup.map((move) => `
      <button class="move-tile" data-action="open-move" data-move="${move.id}">
        ${isFavoriteMove(move.id) ? `<span class="favorite-mark">★</span>` : ""}
        <div class="figure-stage medium">${buildFigureSvg(move.id)}</div>
        <strong>${escapeHtml(move.name)}</strong>
        <span class="muted">${escapeHtml(move.muscles)}</span>
      </button>`).join("");
    return `<h2 class="move-group-title">${groupName}</h2><div class="move-grid">${moveTilesHtml}</div>`;
  }).join("");
  return groupsHtml || `<p class="muted picker-empty">No match</p>`;
}

// Typing only redraws the tiles, so the search box keeps its focus and the keyboard stays up.
document.addEventListener("input", (event) => {
  if (event.target.id !== "moves-tab-search") return;
  movesTabSearchText = event.target.value;
  element("moves-tab-body").innerHTML = buildMoveGroupsHtml();
});

// From a plan row, the sheet also shows the target and a Mark as done button.
let moveSheetCheckKey = null;
let moveSheetMoveId = null;

function openMoveSheet(moveId, { target = "", checkKey = "" } = {}) {
  const move = findMove(moveId);
  if (!move) return;
  element("move-sheet-figure").innerHTML = buildFigureSvg(move.id);
  element("move-sheet-name").textContent = move.name;
  element("move-sheet-muscles").textContent = move.muscles;
  element("move-sheet-target").textContent = target;
  element("move-sheet-target").hidden = !target;
  moveSheetCheckKey = checkKey || null;
  moveSheetMoveId = move.id;
  element("favorite-move-button").classList.toggle("selected", isFavoriteMove(move.id));
  element("mark-done-button").hidden = !moveSheetCheckKey;
  element("mark-done-button").textContent = getTodaysCheckedKeys().includes(moveSheetCheckKey) ? "✓ Done" : "Mark as done";
  element("pause-move-button").textContent = "❚❚ Pause";
  element("slow-move-button").classList.remove("selected");
  element("move-sheet").hidden = false;
}

function closeMoveSheet() {
  element("move-sheet").hidden = true;
  element("move-sheet-figure").innerHTML = "";
}

element("mark-done-button").addEventListener("click", () => {
  toggleCheckedItem(moveSheetCheckKey);
  closeMoveSheet();
  drawCurrentTab();
});

// Tapping the dark area around the panel closes it too.
element("move-sheet").addEventListener("click", (event) => {
  if (event.target === element("move-sheet")) closeMoveSheet();
});

element("pause-move-button").addEventListener("click", () => {
  const bigFigure = element("move-sheet-figure").querySelector("svg");
  const isNowPaused = bigFigure.toggleAttribute("data-paused");
  element("pause-move-button").textContent = isNowPaused ? "▶ Play" : "❚❚ Pause";
});

// Favorites show a star on the Exercises tab and have their own filter.
element("favorite-move-button").addEventListener("click", () => {
  data.favoriteMoveIds ??= [];
  const isNowFavorite = !data.favoriteMoveIds.includes(moveSheetMoveId);
  data.favoriteMoveIds = isNowFavorite
    ? [...data.favoriteMoveIds, moveSheetMoveId]
    : data.favoriteMoveIds.filter((moveId) => moveId !== moveSheetMoveId);
  saveData();
  element("favorite-move-button").classList.toggle("selected", isNowFavorite);
  if (element("moves-tab-body")) element("moves-tab-body").innerHTML = buildMoveGroupsHtml();
});

element("slow-move-button").addEventListener("click", () => {
  const bigFigure = element("move-sheet-figure").querySelector("svg");
  element("slow-move-button").classList.toggle("selected", bigFigure.toggleAttribute("data-slow"));
});


// ============================================================
// The sheet: log a workout, or build a saved workout
// ============================================================

// mode "log": log a workout. Pass startingSavedWorkout to pre-fill it (Start button).
// mode "saved-workout": build a saved workout. Pass savedWorkoutToEdit to edit one.
function openSheet({ mode, startingSavedWorkout = null, savedWorkoutToEdit = null }) {
  sheetMode = mode;
  startedFromSavedWorkoutId = startingSavedWorkout?.id ?? null;
  savedWorkoutBeingEditedId = savedWorkoutToEdit?.id ?? null;
  const savedWorkoutToFillFrom = startingSavedWorkout ?? savedWorkoutToEdit;
  const isBuildingSavedWorkout = mode === "saved-workout";

  element("log-form").reset();
  showDurationMinutes(null);
  element("log-message").textContent = "";
  element("new-type-row").hidden = true;
  element("sheet-title").textContent = isBuildingSavedWorkout
    ? (savedWorkoutToEdit ? "Edit workout" : "New workout")
    : (startingSavedWorkout ? startingSavedWorkout.name : "Log workout");
  element("saved-workout-name-input").hidden = !isBuildingSavedWorkout;
  element("saved-workout-name-input").required = isBuildingSavedWorkout;
  element("log-only-fields").hidden = isBuildingSavedWorkout;
  setWhen("now");
  setHowItFelt(null);
  resetRaceCheckFields(mode === "log"); // knee / heart / recovery taps while a race plan is on
  startedRaceSession = null;
  startedGoalSessionGoalId = null;
  stayOnTodayAfterSave = false;

  selectedActivityTypeId = savedWorkoutToFillFrom?.activityTypeId ?? getAllActivityTypes()[0].id;
  drawTypeChips();
  drawTypeFields();

  if (savedWorkoutToFillFrom) {
    element("saved-workout-name-input").value = savedWorkoutToFillFrom.name;
    showDurationMinutes(savedWorkoutToFillFrom.targetDurationMinutes ?? null);
    // Starting a planned workout on a goal day fills in the goal's weight and reps for today.
    const isStartingToday = mode === "log" && startingSavedWorkout;
    fillTypeFields(isStartingToday ? applyGoalTargetsToDetails(savedWorkoutToFillFrom.targetDetails ?? {}, getTodayCentralDate()) : savedWorkoutToFillFrom.targetDetails ?? {});
  }

  drawTodaysPlanChips(mode === "log" && !startingSavedWorkout);

  element("log-sheet").hidden = false;
  element("log-sheet").scrollTop = 0;
}

// A blank "Log workout" sheet opened from Today shows what's still planned for today:
// ✓ logs it as planned, the name fills the sheet with it to change. Built from Today's own ✓ buttons,
// so each chip does exactly what that card's buttons do.
function drawTodaysPlanChips(shouldShow) {
  const doneButtonsOnScreen = shouldShow ? [...screenElement.querySelectorAll("[data-quick]")] : [];
  element("todays-plan-chips").hidden = doneButtonsOnScreen.length === 0;
  element("todays-plan-chips").innerHTML = doneButtonsOnScreen.length ? `<p class="field-label">Today's plan</p>` : "";
  for (const doneButton of doneButtonsOnScreen) {
    const chip = document.createElement("div");
    chip.className = "plan-quick-chip";
    chip.style.setProperty("--type-color", doneButton.dataset.color);
    const quickButton = doneButton.cloneNode(false);
    quickButton.className = "plan-quick-done";
    quickButton.type = "button";
    quickButton.textContent = "✓";
    const editButton = doneButton.cloneNode(false);
    delete editButton.dataset.quick;
    editButton.className = "plan-quick-name";
    editButton.type = "button";
    editButton.textContent = doneButton.dataset.label;
    chip.append(quickButton, editButton);
    element("todays-plan-chips").append(chip);
  }
}

// Log a goal session: the sheet opens filled with the session's target (no saved workout behind it).
export function openLogSheetPrefilled({ name, activityTypeId, targetDetails, targetDurationMinutes, raceSession = null, goalId = null }) {
  openSheet({ mode: "log", startingSavedWorkout: { id: null, name, activityTypeId, targetDetails, targetDurationMinutes } });
  startedRaceSession = raceSession;
  startedGoalSessionGoalId = goalId;
}

function closeSheet() {
  element("log-sheet").hidden = true;
}

element("cancel-log-button").addEventListener("click", closeSheet);

function drawTypeChips() {
  const typeChipsHtml = getAllActivityTypes()
    .map((activityType) => {
      const isSelected = activityType.id === selectedActivityTypeId;
      return `
      <button type="button" class="chip type-tile ${isSelected ? "selected" : ""}" data-type-id="${activityType.id}"
        style="--type-color:${activityType.color}">
        ${buildFigureSvg(getMoveIdForType(activityType), { isStill: !isSelected })}
        <span>${escapeHtml(activityType.name)}</span>
      </button>`;
    })
    .join("");
  element("type-chips").innerHTML = typeChipsHtml +
    `<button type="button" class="chip type-tile add-chip" data-type-id="__new__"><span class="add-plus">+</span><span>New</span></button>`;
}

element("type-chips").addEventListener("click", (event) => {
  const chip = event.target.closest(".chip");
  if (!chip) return;
  if (chip.dataset.typeId === "__new__") {
    element("new-type-row").hidden = !element("new-type-row").hidden;
    return;
  }
  selectedActivityTypeId = chip.dataset.typeId;
  drawTypeChips();
  drawTypeFields();
});

element("add-type-button").addEventListener("click", () => {
  const customTypeName = element("new-type-name-input").value.trim();
  if (!customTypeName) return;
  const newActivityType = addCustomActivityType(customTypeName, element("new-type-distance-checkbox").checked);
  element("new-type-name-input").value = "";
  element("new-type-row").hidden = true;
  selectedActivityTypeId = newActivityType.id;
  drawTypeChips();
  drawTypeFields();
});


// ---------- Type-specific fields (pick a type and the fields change) ----------

function drawTypeFields() {
  const fieldsContainer = element("type-fields");
  fieldsContainer.innerHTML = "";

  for (const fieldName of findActivityType(selectedActivityTypeId).fields) {
    if (fieldName === "exercise_sets") {
      element("exercise-options").innerHTML = getAllExerciseNames()
        .map((exerciseName) => `<option value="${escapeHtml(exerciseName)}">`)
        .join("");
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <div id="lift-lines"></div>
        <button type="button" id="add-lift-line-button" class="quiet-button accent">+ Add exercise</button>`);
      element("add-lift-line-button").addEventListener("click", () => {
        const newLiftLine = addLiftLine();
        newLiftLine.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
        pickMoveForLiftLine(newLiftLine); // a new line goes straight to the move list
      });
      addLiftLine();
    }
    if (fieldName === "distance_miles") {
      fieldsContainer.insertAdjacentHTML("beforeend", `
        ${buildStepperHtml("", "miles", 0.5, 1, "distance-miles-input")}`);
    }
    if (fieldName === "yards") {
      // Distance in yards; tap Laps to type laps instead (1 lap = 25 yd).
      fieldsContainer.insertAdjacentHTML("beforeend", `
        ${buildStepperHtml("", "distance", 50, 500, "swim-distance-input")}
        <div class="segmented swim-unit-toggle">
          <button type="button" class="selected" data-swim-unit="yd">Yards</button>
          <button type="button" data-swim-unit="laps">Laps</button>
        </div>`);
      fieldsContainer.querySelectorAll("[data-swim-unit]").forEach((unitButton) =>
        unitButton.addEventListener("click", () => setSwimDistanceUnit(unitButton.dataset.swimUnit)));
      setSwimDistanceUnit("yd");
    }
    if (fieldName === "stroke") {
      const strokeOptionsHtml = SWIM_STROKES.map((stroke) => `<option>${stroke}</option>`).join("");
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <label>Stroke <select id="stroke-select"><option value="">Skip</option>${strokeOptionsHtml}</select></label>`);
    }
    if (fieldName === "activity_name") {
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <label>What did you do? <input id="activity-name-input" required placeholder="Hiking, yoga, golf..."></label>`);
    }
  }
}

// − number + with a small label. The first + jumps to a common starting number (3 sets, 10 reps, 45 lb).
// inputId: for the big one-number steppers (miles, yards, minutes) that other code finds by id.
function buildStepperHtml(inputClass, label, stepSize, firstValue, inputId = "") {
  return `
    <div class="stepper ${inputId ? "wide-stepper" : ""}">
      <button type="button" data-stepper-step="${-stepSize}" aria-label="Less">−</button>
      <input class="${inputClass}" ${inputId ? `id="${inputId}"` : ""} type="number" min="0" step="any" inputmode="decimal" placeholder="–" data-first-value="${firstValue}">
      <button type="button" data-stepper-step="${stepSize}" aria-label="More">+</button>
      <small>${label}</small>
    </div>`;
}

element("log-form").addEventListener("click", (event) => {
  const stepButton = event.target.closest("[data-stepper-step]");
  if (!stepButton) return;
  const numberInput = stepButton.parentElement.querySelector("input");
  const stepSize = Number(stepButton.dataset.stepperStep);
  const steppedValue = numberInput.value === "" && stepSize > 0
    ? Number(numberInput.dataset.firstValue)
    : Math.max(0, Math.round((Number(numberInput.value || 0) + stepSize) * 100) / 100);
  if (numberInput.id === "duration-input") showDurationMinutes(steppedValue || null);
  else numberInput.value = steppedValue || "";
  navigator.vibrate?.(8);
});

// The workout's time: minutes and seconds typed in their own boxes (hours too past an hour),
// kept as minutes in the hidden #duration-input that Save reads.
function showDurationMinutes(minutes) {
  element("duration-input").value = minutes ?? "";
  element("duration-clock").innerHTML = buildTypedClockHtml("log-duration", minutes);
}

element("log-form").addEventListener("number-typed", (event) => {
  if (event.detail.key !== "log-duration") return;
  element("duration-input").value = Math.round(event.detail.value * 100) / 100 || "";
  if (event.detail.isDone) showDurationMinutes(Number(element("duration-input").value) || null);
});

// The move button on a lift line shows the picked move's figure and name.
function showPickedMoveOnLiftLine(liftLine) {
  const exerciseName = liftLine.querySelector(".exercise-name-input").value;
  const moveId = findMoveIdForExercise(exerciseName);
  const moveButton = liftLine.querySelector(".lift-move-button");
  moveButton.classList.toggle("is-empty", !exerciseName);
  moveButton.innerHTML = `
    <span class="figure-stage small">${buildFigureSvg(moveId, { isStill: !exerciseName })}</span>
    <strong>${exerciseName ? escapeHtml(exerciseName) : "Pick an exercise"}</strong>
    <span class="chevron">›</span>`;
}

function pickMoveForLiftLine(liftLine) {
  openMovePicker(({ name }) => {
    liftLine.querySelector(".exercise-name-input").value = name;
    showPickedMoveOnLiftLine(liftLine);
  });
}

function addLiftLine(prefilledExerciseSet = {}) {
  element("lift-lines").insertAdjacentHTML("beforeend", `
    <div class="lift-line">
      <div class="lift-line-top">
        <button type="button" class="line-grip" aria-label="Drag to reorder">
          <span class="line-number"></span>
          <svg viewBox="0 0 10 16" aria-hidden="true"><circle cx="2" cy="2" r="1.6"/><circle cx="8" cy="2" r="1.6"/><circle cx="2" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="2" cy="14" r="1.6"/><circle cx="8" cy="14" r="1.6"/></svg>
        </button>
        <button type="button" class="picked-move-button lift-move-button"></button>
        ${sheetMode === "log" ? `<button type="button" class="line-done-circle" aria-label="Did it (tap if skipped)">✓</button>` : `<button type="button" class="remove-line-button" aria-label="Remove exercise">✕</button>`}
      </div>
      <input class="exercise-name-input" type="hidden">
      <div class="numbers">
        ${buildStepperHtml("sets-input", "sets", 1, 3)}
        ${buildStepperHtml("reps-input", "reps", 1, 10)}
        ${buildStepperHtml("weight-input", "lb", 5, 45)}
      </div>
      <div class="lift-line-bottom">
        <button type="button" class="add-note-button">+ Note</button>
        <input class="exercise-note-input" maxlength="100" placeholder="Note" hidden>
        <span class="line-order-buttons">
          <button type="button" data-move-line="up" aria-label="Move up">▲</button>
          <button type="button" data-move-line="down" aria-label="Move down">▼</button>
        </span>
      </div>
    </div>`);

  const newLiftLine = element("lift-lines").lastElementChild;
  newLiftLine.querySelector(".exercise-name-input").value = prefilledExerciseSet.exercise_name ?? "";
  newLiftLine.querySelector(".sets-input").value = prefilledExerciseSet.sets ?? "";
  newLiftLine.querySelector(".reps-input").value = prefilledExerciseSet.reps ?? "";
  newLiftLine.querySelector(".weight-input").value = prefilledExerciseSet.weight_lbs ?? "";
  newLiftLine.querySelector(".exercise-note-input").value = prefilledExerciseSet.exercise_note ?? "";
  newLiftLine.querySelector(".remove-line-button")?.addEventListener("click", () => {
    newLiftLine.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.96)" }], { duration: 150, easing: "ease-in" })
      .finished.then(() => newLiftLine.remove());
  });
  // Logging: the ✓ circle starts filled. Tap it if you skipped this one: it greys out and isn't counted.
  newLiftLine.querySelector(".line-done-circle")?.addEventListener("click", () => {
    newLiftLine.classList.toggle("is-skipped");
    navigator.vibrate?.(8);
  });
  // The note stays tucked behind "+ Note" until it's tapped or already has words.
  const noteInput = newLiftLine.querySelector(".exercise-note-input");
  const addNoteButton = newLiftLine.querySelector(".add-note-button");
  const showNoteIfFilled = () => {
    noteInput.hidden = !noteInput.value;
    addNoteButton.hidden = !!noteInput.value;
  };
  addNoteButton.addEventListener("click", () => {
    noteInput.hidden = false;
    addNoteButton.hidden = true;
    noteInput.focus();
  });
  noteInput.addEventListener("blur", showNoteIfFilled);
  newLiftLine.querySelector(".lift-move-button").addEventListener("click", () => pickMoveForLiftLine(newLiftLine));
  showPickedMoveOnLiftLine(newLiftLine);
  showNoteIfFilled();
  return newLiftLine;
}

// Reads the type-specific inputs into one object, saved as the workout's "details".
function collectTypeDetails() {
  const details = {};
  const readNumber = (inputId) => {
    const inputValue = element(inputId)?.value;
    return inputValue ? Number(inputValue) : null;
  };

  if (element("lift-lines")) {
    details.exercise_sets = [...document.querySelectorAll(".lift-line:not(.is-skipped)")]
      .map((liftLine) => ({
        exercise_name: liftLine.querySelector(".exercise-name-input").value.trim(),
        sets: Number(liftLine.querySelector(".sets-input").value) || null,
        reps: Number(liftLine.querySelector(".reps-input").value) || null,
        weight_lbs: Number(liftLine.querySelector(".weight-input").value) || null,
        exercise_note: liftLine.querySelector(".exercise-note-input").value.trim() || null,
      }))
      .filter((exerciseSet) => exerciseSet.exercise_name);
  }
  if (element("distance-miles-input")) details.distance_miles = readNumber("distance-miles-input");
  if (element("swim-distance-input")) {
    const swimNumber = readNumber("swim-distance-input");
    const isLaps = element("swim-distance-input").dataset.unit === "laps";
    details.yards = isLaps && swimNumber != null ? swimNumber * POOL_LAP_YARDS : swimNumber;
    details.laps = isLaps ? swimNumber : null;
  }
  if (element("stroke-select")) details.stroke = element("stroke-select").value || null;
  if (element("activity-name-input")) details.activity_name = element("activity-name-input").value.trim();
  return details;
}

// Lifts you tapped as skipped while logging (kept apart so they don't count as done).
function collectSkippedExerciseNames() {
  return [...document.querySelectorAll(".lift-line.is-skipped .exercise-name-input")]
    .map((nameInput) => nameInput.value.trim()).filter(Boolean);
}

function setSwimDistanceUnit(swimUnit) {
  element("swim-distance-input").dataset.unit = swimUnit;
  // − + move 50 yards, or 1 lap.
  const stepSize = swimUnit === "laps" ? 1 : 50;
  element("swim-distance-input").dataset.firstValue = swimUnit === "laps" ? 20 : 500;
  element("swim-distance-input").parentElement.querySelectorAll("[data-stepper-step]").forEach((stepButton) =>
    stepButton.dataset.stepperStep = Math.sign(Number(stepButton.dataset.stepperStep)) * stepSize);
  document.querySelectorAll("[data-swim-unit]").forEach((unitButton) => unitButton.classList.toggle("selected", unitButton.dataset.swimUnit === swimUnit));
}

// The reverse of collectTypeDetails: puts saved values back into the inputs.
function fillTypeFields(details) {
  if (element("lift-lines") && details.exercise_sets?.length) {
    element("lift-lines").innerHTML = "";
    for (const exerciseSet of details.exercise_sets) addLiftLine(exerciseSet);
  }
  const fillInput = (inputId, savedValue) => {
    if (element(inputId) && savedValue != null) element(inputId).value = savedValue;
  };
  fillInput("distance-miles-input", details.distance_miles);
  if (element("swim-distance-input")) {
    // Swims typed in laps (and older swims that only have laps) open in laps.
    const isLaps = details.laps != null;
    setSwimDistanceUnit(isLaps ? "laps" : "yd");
    fillInput("swim-distance-input", isLaps ? details.laps : details.yards);
  }
  fillInput("stroke-select", details.stroke);
  fillInput("activity-name-input", details.activity_name);
}


// ---------- When, and how it felt ----------

function setWhen(whenChoice) {
  isLoggingEarlierWorkout = whenChoice === "earlier";
  for (const whenButton of document.querySelectorAll("#when-toggle button")) {
    whenButton.classList.toggle("selected", whenButton.dataset.when === whenChoice);
  }
  element("performed-at-input").hidden = !isLoggingEarlierWorkout;
  if (isLoggingEarlierWorkout) {
    const nowTime = new Date();
    const earliestAllowedTime = new Date(nowTime.getTime() - BACKFILL_WINDOW_HOURS * 60 * 60 * 1000);
    element("performed-at-input").min = toDateTimeLocalValue(earliestAllowedTime);
    element("performed-at-input").max = toDateTimeLocalValue(nowTime);
    element("performed-at-input").value = toDateTimeLocalValue(nowTime);
  }
}

element("when-toggle").addEventListener("click", (event) => {
  const whenButton = event.target.closest("button");
  if (whenButton) setWhen(whenButton.dataset.when);
});

function setHowItFelt(feltNumber) {
  selectedHowItFelt = feltNumber;
  for (const feltButton of document.querySelectorAll("#felt-buttons button")) {
    feltButton.classList.toggle("selected", Number(feltButton.dataset.felt) === feltNumber);
  }
}

element("felt-buttons").addEventListener("click", (event) => {
  const feltButton = event.target.closest("button");
  if (!feltButton) return;
  const tappedNumber = Number(feltButton.dataset.felt);
  setHowItFelt(tappedNumber === selectedHowItFelt ? null : tappedNumber); // tap again to clear
});


// ---------- Saving ----------

element("log-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const durationInputValue = element("duration-input").value;
  const durationMinutes = durationInputValue ? Number(durationInputValue) : null;
  const details = collectTypeDetails();
  rememberExerciseNames((details.exercise_sets ?? []).map((exerciseSet) => exerciseSet.exercise_name));

  if (sheetMode === "saved-workout") {
    saveSavedWorkout(durationMinutes, details);
  } else {
    saveLoggedWorkout(durationMinutes, details);
  }
});

function saveLoggedWorkout(durationMinutes, details) {
  const performedAtTime = isLoggingEarlierWorkout ? new Date(element("performed-at-input").value) : new Date();

  // 24-hour backfill: a missed workout can be added for the last 24 hours only.
  const earliestAllowedTime = Date.now() - BACKFILL_WINDOW_HOURS * 60 * 60 * 1000;
  const latestAllowedTime = Date.now() + 5 * 60 * 1000; // slack for phone clocks that run a little fast
  if (Number.isNaN(performedAtTime.getTime()) || performedAtTime < earliestAllowedTime || performedAtTime > latestAllowedTime) {
    element("log-message").textContent = `Workouts can only be logged for the last ${BACKFILL_WINDOW_HOURS} hours.`;
    return;
  }

  const workoutDaysBefore = countMyWorkoutDaysThisWeek();
  const loggedWorkout = {
    id: newId(),
    activityTypeId: selectedActivityTypeId,
    performedAt: performedAtTime.toISOString(),
    durationMinutes,
    howItFelt: selectedHowItFelt,
    note: element("note-input").value.trim() || null,
    details,
    savedWorkoutId: startedFromSavedWorkoutId,
  };
  const raceCheck = readRaceCheck();
  if (raceCheck) loggedWorkout.raceCheck = raceCheck;
  if (startedRaceSession) loggedWorkout.raceSession = startedRaceSession;
  if (startedGoalSessionGoalId) loggedWorkout.goalSessionGoalId = startedGoalSessionGoalId;
  const skippedExerciseNames = collectSkippedExerciseNames();
  if (skippedExerciseNames.length) loggedWorkout.skippedExerciseNames = skippedExerciseNames; // a skipped goal lift counts as a miss
  tagWorkoutWithPlanDay(loggedWorkout); // counts toward the day you're on in a Day 1..N plan
  data.workouts.push(loggedWorkout);
  advanceSequenceIfDayDone();
  adjustPlanGoalsAfterWorkout(loggedWorkout); // plan goals move ahead, hold, or ease back from what you did
  saveData();
  closeSheet();
  if (stayOnTodayAfterSave) drawCurrentTab(); else goToTab("history");
  celebrateLoggedWorkout(workoutDaysBefore, countMyWorkoutDaysThisWeek());
  celebrateNewGoalsAndAwards();
  refreshCrewsInBackground();
}

function saveSavedWorkout(targetDurationMinutes, targetDetails) {
  const savedWorkoutFields = {
    name: element("saved-workout-name-input").value.trim(),
    activityTypeId: selectedActivityTypeId,
    targetDurationMinutes,
    targetDetails,
  };

  const existingSavedWorkout = findSavedWorkout(savedWorkoutBeingEditedId);
  if (existingSavedWorkout) {
    Object.assign(existingSavedWorkout, savedWorkoutFields);
  } else {
    data.savedWorkouts.push({ id: newId(), ...savedWorkoutFields });
  }
  saveData();
  closeSheet();
  goToTab("workouts");
}


// ============================================================
// Small helpers
// ============================================================

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");

putPlanBackToWeekdaysOnce();
drawCurrentTab();
