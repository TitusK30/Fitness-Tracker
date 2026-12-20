import {
  data, saveData, newId, SWIM_STROKES,
  getAllActivityTypes, findActivityType, addCustomActivityType,
  getAllExerciseNames, rememberExerciseNames,
} from "./store.js";
import {
  getCentralDate, getTodayCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek,
  countDaysBetween, formatCentralDay, formatCentralTime, toDateTimeLocalValue, addDaysToDate,
} from "./dates.js";
import { MOVES, findMove, findMoveIdForExercise, findMoveIdForActivityType, buildFigureSvg } from "./figures.js";

const BACKFILL_WINDOW_HOURS = 24;
const DAY_NAMES_MONDAY_FIRST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

let currentTab = "today";

// The sheet does two jobs: logging a workout, or building a saved workout.
let sheetMode = "log";                  // "log" or "saved-workout"
let savedWorkoutBeingEditedId = null;   // set when editing an existing saved workout
let startedFromSavedWorkoutId = null;   // set when logging a saved workout via Start
let selectedActivityTypeId = null;
let selectedHowItFelt = null;
let isLoggingEarlierWorkout = false;

const element = (id) => document.getElementById(id);
const screenElement = element("screen");


// ============================================================
// Tabs
// ============================================================

function drawCurrentTab() {
  for (const tabButton of document.querySelectorAll("#tab-bar button")) {
    tabButton.classList.toggle("selected", tabButton.dataset.tab === currentTab);
  }
  const tabDrawers = { today: drawTodayTab, history: drawHistoryTab, workouts: drawWorkoutsTab, week: drawWeekTab, moves: drawMovesTab };
  screenElement.innerHTML = tabDrawers[currentTab]();
  window.scrollTo(0, 0);
}

function goToTab(tabName) {
  currentTab = tabName;
  drawCurrentTab();
}

// One click handler for every button on the tabs. Each button says what it does in data-action.
document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const { action, id, tab } = actionButton.dataset;

  if (action === "go-tab") goToTab(tab);
  if (action === "log-workout") openSheet({ mode: "log" });
  if (action === "start-saved-workout") openSheet({ mode: "log", startingSavedWorkout: findSavedWorkout(id) });
  if (action === "new-saved-workout") openSheet({ mode: "saved-workout" });
  if (action === "edit-saved-workout") openSheet({ mode: "saved-workout", savedWorkoutToEdit: findSavedWorkout(id) });
  if (action === "delete-saved-workout") deleteSavedWorkout(id);
  if (action === "delete-workout") deleteWorkout(id);
  if (action === "save-plan") savePlan();
  if (action === "delete-plan") deletePlan();
  if (action === "open-move") openMoveSheet(actionButton.dataset.move);
  if (action === "close-move") closeMoveSheet();
});


// ============================================================
// Shared look: the blue band at the top of every tab, pills, figures
// ============================================================

function buildHeaderBandHtml(title, subtitle = "", rightSideHtml = "", bottomHtml = "") {
  return `
    <header class="header-band">
      <div class="header-band-row">
        <div>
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
function buildFigureStageHtml(moveId, size = "small") {
  return `<div class="figure-stage ${size}">${buildFigureSvg(moveId, { isStill: size === "small" })}</div>`;
}

// One exercise line: figure, name, sets x reps. Tap to watch the move.
function buildExerciseRowHtml(exerciseSet) {
  const moveId = findMoveIdForExercise(exerciseSet.exercise_name);
  const setsAndReps = exerciseSet.sets && exerciseSet.reps ? `${exerciseSet.sets} × ${exerciseSet.reps}`
    : exerciseSet.sets ? `${exerciseSet.sets} sets`
    : exerciseSet.reps ? `${exerciseSet.reps} reps` : "";
  const weight = exerciseSet.weight_lbs ? `${exerciseSet.weight_lbs} lb` : "";
  const target = [setsAndReps, weight].filter(Boolean).join(" · ");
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
  const activeDaysThisWeek = thisWeekDates.filter((date) => findWorkoutsOnDate(date).length > 0).length;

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
    ${buildHeaderBandHtml("Today", formatCentralDay(new Date()), buildProgressRingHtml(activeDaysThisWeek, 7), weekStripHtml)}
    <div class="tab-body">
      ${buildTodayCardHtml()}
      <button class="primary-button" data-action="log-workout">+ Log workout</button>
    </div>`;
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

function buildTodayCardHtml() {
  const plan = data.plan;
  if (!plan) {
    return `
      <div class="card hero-card">
        ${buildFigureStageHtml("jumpingjack", "medium")}
        <button class="pill-button" data-action="go-tab" data-tab="week">Plan your week</button>
      </div>`;
  }

  const daysSincePlanStart = countDaysBetween(plan.startDate, getTodayCentralDate());
  const planHasEnded = plan.numberOfWeeks && daysSincePlanStart >= plan.numberOfWeeks * 7;
  if (planHasEnded) {
    return `
      <div class="card hero-card">
        <h2 class="display-title">Plan finished 🎉</h2>
        <button class="pill-button" data-action="go-tab" data-tab="week">Run it again</button>
      </div>`;
  }

  const todaysSavedWorkout = findSavedWorkout(plan.days[getTodayCentralDayOfWeek()]);
  if (!todaysSavedWorkout) {
    return `
      <div class="card hero-card">
        ${buildFigureStageHtml("stretch", "medium")}
        <h2 class="display-title">Rest day</h2>
      </div>`;
  }

  const isDoneToday = data.workouts.some((workout) =>
    workout.savedWorkoutId === todaysSavedWorkout.id &&
    getCentralDate(workout.performedAt) === getTodayCentralDate());

  return `
    <div class="card plan-card ${isDoneToday ? "is-done" : ""}">
      ${buildSavedWorkoutTopHtml(todaysSavedWorkout)}
      ${buildSavedWorkoutRowsHtml(todaysSavedWorkout)}
      ${isDoneToday
        ? `<div class="done-banner">✓ Done</div>`
        : `<button class="primary-button" data-action="start-saved-workout" data-id="${todaysSavedWorkout.id}">Start</button>`}
    </div>`;
}

// Name, type pill and time: the top of a saved workout card.
function buildSavedWorkoutTopHtml(savedWorkout) {
  const activityType = findActivityType(savedWorkout.activityTypeId);
  return `
    <div class="card-heading">
      <h2 class="display-title">${escapeHtml(savedWorkout.name)}</h2>
      <div class="card-heading-tags">
        ${buildTypePillHtml(activityType)}
        ${savedWorkout.targetDurationMinutes ? `<span class="time-tag">◷ ${savedWorkout.targetDurationMinutes} min</span>` : ""}
      </div>
    </div>`;
}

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
    targetDetails.laps && `${targetDetails.laps} laps`,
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
    details.laps && `${details.laps} laps`,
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
    .map((savedWorkout) => `
      <div class="card plan-card">
        ${buildSavedWorkoutTopHtml(savedWorkout)}
        ${buildSavedWorkoutRowsHtml(savedWorkout)}
        <div class="card-actions">
          <button class="small-button" data-action="start-saved-workout" data-id="${savedWorkout.id}">Start</button>
          <button class="pill-button" data-action="edit-saved-workout" data-id="${savedWorkout.id}">Edit</button>
          <button class="icon-button" data-action="delete-saved-workout" data-id="${savedWorkout.id}" aria-label="Delete workout">✕</button>
        </div>
      </div>`)
    .join("");

  return `
    ${buildHeaderBandHtml("Workouts", "Build it once, start it any time")}
    <div class="tab-body">
      <button class="primary-button" data-action="new-saved-workout">+ New workout</button>
      ${savedWorkoutCardsHtml || `<div class="empty-state">${buildFigureStageHtml("bench", "medium")}<p>No saved workouts yet</p></div>`}
    </div>`;
}

function deleteSavedWorkout(savedWorkoutId) {
  const savedWorkout = findSavedWorkout(savedWorkoutId);
  if (!confirm(`Delete "${savedWorkout.name}"? Any plan days using it become rest days. Logged history stays.`)) return;
  data.savedWorkouts = data.savedWorkouts.filter((eachSavedWorkout) => eachSavedWorkout.id !== savedWorkoutId);
  if (data.plan) {
    for (const [dayOfWeek, plannedId] of Object.entries(data.plan.days)) {
      if (plannedId === savedWorkoutId) delete data.plan.days[dayOfWeek];
    }
  }
  saveData();
  drawCurrentTab();
}


// ============================================================
// Week tab (saved workouts arranged Mon-Sun; a blank day is a rest day)
// ============================================================

function drawWeekTab() {
  if (data.savedWorkouts.length === 0) {
    return `
      ${buildHeaderBandHtml("Week")}
      <div class="tab-body empty-state">${buildFigureStageHtml("overhead", "medium")}
        <p>Build a workout first</p>
        <button class="pill-button" data-action="go-tab" data-tab="workouts">Go to Workouts</button></div>`;
  }

  const plan = data.plan;
  const mondayDate = getMondayOfThisCentralWeek();
  const todayDate = getTodayCentralDate();
  const dayRowsHtml = DAY_NAMES_MONDAY_FIRST
    .map((dayName, dayIndex) => {
      const dayOfWeek = dayIndex + 1;
      const date = addDaysToDate(mondayDate, dayIndex);
      const plannedId = plan?.days[dayOfWeek];
      const plannedType = findActivityType(findSavedWorkout(plannedId)?.activityTypeId);
      const savedWorkoutOptionsHtml = data.savedWorkouts
        .map((savedWorkout) =>
          `<option value="${savedWorkout.id}" ${savedWorkout.id === plannedId ? "selected" : ""}>${escapeHtml(savedWorkout.name)}</option>`)
        .join("");
      return `
        <label class="week-row ${date === todayDate ? "is-today" : ""}">
          <span class="week-row-date"><small>${dayName.slice(0, 3)}</small>${Number(date.slice(8))}</span>
          <select class="plan-day-select" data-day-of-week="${dayOfWeek}"
            style="${plannedType ? `background-color:${plannedType.color};border-color:${plannedType.color}` : ""}">
            <option value="">Rest</option>${savedWorkoutOptionsHtml}
          </select>
          ${buildFigureStageHtml(plannedType ? getMoveIdForType(plannedType) : "stretch")}
        </label>`;
    })
    .join("");

  return `
    ${buildHeaderBandHtml("Week", "Monday to Sunday")}
    <div class="tab-body">
      <div class="card week-card">${dayRowsHtml}</div>
      <div class="card">
        <label class="week-weeks-row">Weeks to run
          <input id="plan-weeks-input" type="number" min="1" step="1" inputmode="numeric" placeholder="Forever" value="${plan?.numberOfWeeks ?? ""}">
        </label>
      </div>
      <button class="primary-button" data-action="save-plan">Save plan</button>
      ${plan ? `<button class="quiet-button" data-action="delete-plan">Delete plan</button>` : ""}
    </div>`;
}

function savePlan() {
  const days = {};
  for (const planDaySelect of document.querySelectorAll(".plan-day-select")) {
    if (planDaySelect.value) days[planDaySelect.dataset.dayOfWeek] = planDaySelect.value;
  }

  // A new plan starts on Monday of this week. Editing keeps the original start.
  data.plan = {
    name: "My plan",
    startDate: data.plan?.startDate ?? getMondayOfThisCentralWeek(),
    numberOfWeeks: Number(element("plan-weeks-input").value) || null,
    days,
  };
  saveData();
  goToTab("today");
}

function deletePlan() {
  if (!confirm("Delete this plan? Your saved workouts and history stay.")) return;
  data.plan = null;
  saveData();
  drawCurrentTab();
}


// ============================================================
// Moves tab (every stick figure, tap one to watch it big)
// ============================================================

const MOVE_GROUPS_IN_ORDER = ["Strength", "Core", "Cardio", "Warm-up", "Stretches"];

function drawMovesTab() {
  const groupsHtml = MOVE_GROUPS_IN_ORDER.map((groupName) => {
    const moveTilesHtml = MOVES.filter((move) => move.group === groupName).map((move) => `
      <button class="move-tile" data-action="open-move" data-move="${move.id}">
        <div class="figure-stage medium">${buildFigureSvg(move.id)}</div>
        <strong>${escapeHtml(move.name)}</strong>
        <span class="muted">${escapeHtml(move.muscles)}</span>
      </button>`).join("");
    return `<h2 class="move-group-title">${groupName}</h2><div class="move-grid">${moveTilesHtml}</div>`;
  }).join("");
  return `
    ${buildHeaderBandHtml("Moves", "Tap one to watch it")}
    <div class="tab-body">${groupsHtml}</div>`;
}

function openMoveSheet(moveId) {
  const move = findMove(moveId);
  if (!move) return;
  element("move-sheet-figure").innerHTML = buildFigureSvg(move.id);
  element("move-sheet-name").textContent = move.name;
  element("move-sheet-muscles").textContent = move.muscles;
  element("pause-move-button").textContent = "❚❚ Pause";
  element("slow-move-button").classList.remove("selected");
  element("move-sheet").hidden = false;
}

function closeMoveSheet() {
  element("move-sheet").hidden = true;
  element("move-sheet-figure").innerHTML = "";
}

// Tapping the dark area around the panel closes it too.
element("move-sheet").addEventListener("click", (event) => {
  if (event.target === element("move-sheet")) closeMoveSheet();
});

element("pause-move-button").addEventListener("click", () => {
  const bigFigure = element("move-sheet-figure").querySelector("svg");
  const isNowPaused = bigFigure.toggleAttribute("data-paused");
  element("pause-move-button").textContent = isNowPaused ? "▶ Play" : "❚❚ Pause";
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

  selectedActivityTypeId = savedWorkoutToFillFrom?.activityTypeId ?? getAllActivityTypes()[0].id;
  drawTypeChips();
  drawTypeFields();

  if (savedWorkoutToFillFrom) {
    element("saved-workout-name-input").value = savedWorkoutToFillFrom.name;
    element("duration-input").value = savedWorkoutToFillFrom.targetDurationMinutes ?? "";
    fillTypeFields(savedWorkoutToFillFrom.targetDetails);
  }

  element("log-sheet").hidden = false;
  element("log-sheet").scrollTop = 0;
  document.body.style.overflow = "hidden";
}

function closeSheet() {
  element("log-sheet").hidden = true;
  document.body.style.overflow = "";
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
      element("add-lift-line-button").addEventListener("click", () => addLiftLine());
      addLiftLine();
    }
    if (fieldName === "distance_miles") {
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <label>Distance (miles) <input id="distance-miles-input" type="number" min="0" step="0.01" inputmode="decimal"></label>`);
    }
    if (fieldName === "laps") {
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <label>Laps <input id="laps-input" type="number" min="0" step="1" inputmode="numeric"></label>`);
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

function addLiftLine(prefilledExerciseSet = {}) {
  element("lift-lines").insertAdjacentHTML("beforeend", `
    <div class="lift-line">
      <input class="exercise-name-input" list="exercise-options" placeholder="Exercise" autocomplete="off">
      <div class="numbers">
        <input class="sets-input" type="number" min="0" placeholder="Sets" inputmode="numeric">
        <input class="reps-input" type="number" min="0" placeholder="Reps" inputmode="numeric">
        <input class="weight-input" type="number" min="0" step="0.5" placeholder="Lbs" inputmode="decimal">
        <button type="button" class="remove-line-button" aria-label="Remove exercise">✕</button>
      </div>
      <input class="exercise-note-input" maxlength="100" placeholder="Note, like slow tempo (optional)">
    </div>`);

  const newLiftLine = element("lift-lines").lastElementChild;
  newLiftLine.querySelector(".exercise-name-input").value = prefilledExerciseSet.exercise_name ?? "";
  newLiftLine.querySelector(".sets-input").value = prefilledExerciseSet.sets ?? "";
  newLiftLine.querySelector(".reps-input").value = prefilledExerciseSet.reps ?? "";
  newLiftLine.querySelector(".weight-input").value = prefilledExerciseSet.weight_lbs ?? "";
  newLiftLine.querySelector(".exercise-note-input").value = prefilledExerciseSet.exercise_note ?? "";
  newLiftLine.querySelector(".remove-line-button").addEventListener("click", () => newLiftLine.remove());
}

// Reads the type-specific inputs into one object, saved as the workout's "details".
function collectTypeDetails() {
  const details = {};
  const readNumber = (inputId) => {
    const inputValue = element(inputId)?.value;
    return inputValue ? Number(inputValue) : null;
  };

  if (element("lift-lines")) {
    details.exercise_sets = [...document.querySelectorAll(".lift-line")]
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
  if (element("laps-input")) details.laps = readNumber("laps-input");
  if (element("stroke-select")) details.stroke = element("stroke-select").value || null;
  if (element("activity-name-input")) details.activity_name = element("activity-name-input").value.trim();
  return details;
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
  fillInput("laps-input", details.laps);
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

  data.workouts.push({
    id: newId(),
    activityTypeId: selectedActivityTypeId,
    performedAt: performedAtTime.toISOString(),
    durationMinutes,
    howItFelt: selectedHowItFelt,
    note: element("note-input").value.trim() || null,
    details,
    savedWorkoutId: startedFromSavedWorkoutId,
  });
  saveData();
  closeSheet();
  goToTab("history");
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

drawCurrentTab();
