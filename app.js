import {
  data, saveData, newId, SWIM_STROKES,
  getAllActivityTypes, findActivityType, addCustomActivityType,
  getAllExerciseNames, rememberExerciseNames,
} from "./store.js";
import {
  getCentralDate, getTodayCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek,
  countDaysBetween, formatCentralDay, formatCentralTime, toDateTimeLocalValue,
} from "./dates.js";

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
  const tabDrawers = { today: drawTodayTab, history: drawHistoryTab, workouts: drawWorkoutsTab, week: drawWeekTab };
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
});


// ============================================================
// Today tab ("Today: Push Day", tap Start)
// ============================================================

function drawTodayTab() {
  const todayLabel = formatCentralDay(new Date());
  return `
    <h1>Today</h1>
    <p class="subtitle">${todayLabel}</p>
    ${buildTodayCardHtml()}
    <button class="primary-button" data-action="log-workout">+ Log workout</button>`;
}

function buildTodayCardHtml() {
  const plan = data.plan;
  if (!plan) {
    return `
      <div class="card card-row">
        <div><strong>No plan yet</strong><div class="muted">Arrange saved workouts across your week.</div></div>
        <button class="small-button" data-action="go-tab" data-tab="week">Plan week</button>
      </div>`;
  }

  const daysSincePlanStart = countDaysBetween(plan.startDate, getTodayCentralDate());
  const planHasEnded = plan.numberOfWeeks && daysSincePlanStart >= plan.numberOfWeeks * 7;
  if (planHasEnded) {
    return `<div class="card"><strong>${escapeHtml(plan.name)}</strong> has finished.<div class="muted">Edit it in the Week tab to run it again.</div></div>`;
  }

  const todaysSavedWorkout = findSavedWorkout(plan.days[getTodayCentralDayOfWeek()]);
  if (!todaysSavedWorkout) {
    return `<div class="card"><strong>Rest day</strong><div class="muted">Any workout you log still counts.</div></div>`;
  }

  const isDoneToday = data.workouts.some((workout) =>
    workout.savedWorkoutId === todaysSavedWorkout.id &&
    getCentralDate(workout.performedAt) === getTodayCentralDate());

  return `
    <div class="card card-row">
      <div><div class="muted">Today's plan</div><strong>${escapeHtml(todaysSavedWorkout.name)}</strong></div>
      ${isDoneToday
        ? `<strong>Done ✅</strong>`
        : `<button class="small-button" data-action="start-saved-workout" data-id="${todaysSavedWorkout.id}">Start</button>`}
    </div>`;
}


// ============================================================
// History tab (newest first, grouped by day in Central time)
// ============================================================

function drawHistoryTab() {
  const newestFirst = [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  if (newestFirst.length === 0) {
    return `<h1>History</h1><p class="empty-state">No workouts yet.<br>Tap Today, then Log workout.</p>`;
  }

  let historyHtml = `<h1>History</h1>`;
  let previousDayLabel = "";
  for (const workout of newestFirst) {
    const dayLabel = formatCentralDay(workout.performedAt);
    if (dayLabel !== previousDayLabel) {
      historyHtml += `<div class="day-heading">${dayLabel}</div>`;
      previousDayLabel = dayLabel;
    }
    historyHtml += buildWorkoutCardHtml(workout);
  }
  return historyHtml;
}

function buildWorkoutCardHtml(workout) {
  const activityType = findActivityType(workout.activityTypeId);
  const typeName = activityType?.name ?? "Workout";
  const details = workout.details ?? {};
  const displayTitle = details.activity_name ? `${typeName}: ${details.activity_name}` : typeName;

  const summaryParts = [];
  if (details.distance_miles) summaryParts.push(`${details.distance_miles} mi`);
  if (details.laps) summaryParts.push(`${details.laps} laps`);
  if (details.stroke) summaryParts.push(details.stroke);
  if (workout.durationMinutes) summaryParts.push(`${workout.durationMinutes} min`);
  const paceOrSpeed = describePaceOrSpeed(typeName, details.distance_miles, workout.durationMinutes);
  if (paceOrSpeed) summaryParts.push(paceOrSpeed);
  if (workout.howItFelt) summaryParts.push(`felt ${workout.howItFelt}/5`);

  return `
    <div class="card workout-card">
      <div class="type-bar" style="background:${activityType?.color ?? "#888"}"></div>
      <div class="workout-card-body">
        <div class="card-row">
          <span class="workout-title">${escapeHtml(displayTitle)}</span>
          <span class="muted">${formatCentralTime(workout.performedAt)}</span>
        </div>
        ${summaryParts.length ? `<div class="muted">${escapeHtml(summaryParts.join(" · "))}</div>` : ""}
        ${buildExerciseSetsHtml(details.exercise_sets)}
        ${workout.note ? `<div>${escapeHtml(workout.note)}</div>` : ""}
        <button class="quiet-button" data-action="delete-workout" data-id="${workout.id}">Delete</button>
      </div>
    </div>`;
}

function buildExerciseSetsHtml(exerciseSets = []) {
  return exerciseSets
    .map((exerciseSet) => {
      const setsAndReps = [exerciseSet.sets, exerciseSet.reps].filter(Boolean).join("×");
      const weight = exerciseSet.weight_lbs ? ` @ ${exerciseSet.weight_lbs} lb` : "";
      const exerciseNote = exerciseSet.exercise_note ? ` (${exerciseSet.exercise_note})` : "";
      return `<div class="muted">${escapeHtml(`${exerciseSet.exercise_name} ${setsAndReps}${weight}${exerciseNote}`)}</div>`;
    })
    .join("");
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
      <div class="card">
        <div class="card-row">
          <strong>${escapeHtml(savedWorkout.name)}</strong>
          <button class="small-button" data-action="start-saved-workout" data-id="${savedWorkout.id}">Start</button>
        </div>
        <div class="muted">${escapeHtml(describeSavedWorkout(savedWorkout))}</div>
        <button class="quiet-button accent" data-action="edit-saved-workout" data-id="${savedWorkout.id}">Edit</button>
        <button class="quiet-button" data-action="delete-saved-workout" data-id="${savedWorkout.id}">Delete</button>
      </div>`)
    .join("");

  return `
    <h1>Workouts</h1>
    <p class="subtitle">Build one, like Push Day, then start it any time.</p>
    <button class="primary-button" data-action="new-saved-workout">+ New workout</button>
    ${savedWorkoutCardsHtml || `<p class="empty-state">No saved workouts yet.</p>`}`;
}

function describeSavedWorkout(savedWorkout) {
  const typeName = findActivityType(savedWorkout.activityTypeId)?.name ?? "Workout";
  const exerciseNames = (savedWorkout.targetDetails.exercise_sets ?? []).map((exerciseSet) => exerciseSet.exercise_name);
  return exerciseNames.length ? `${typeName}: ${exerciseNames.join(", ")}` : typeName;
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
      <h1>Week</h1>
      <p class="empty-state">Build a workout first, then arrange it across your week.<br><br>
        <button class="small-button" data-action="go-tab" data-tab="workouts">Go to Workouts</button></p>`;
  }

  const plan = data.plan;
  const dayRowsHtml = DAY_NAMES_MONDAY_FIRST
    .map((dayName, dayIndex) => {
      const dayOfWeek = dayIndex + 1;
      const plannedId = plan?.days[dayOfWeek];
      const savedWorkoutOptionsHtml = data.savedWorkouts
        .map((savedWorkout) =>
          `<option value="${savedWorkout.id}" ${savedWorkout.id === plannedId ? "selected" : ""}>${escapeHtml(savedWorkout.name)}</option>`)
        .join("");
      return `
        <label class="week-day-label">${dayName}
          <select class="plan-day-select" data-day-of-week="${dayOfWeek}">
            <option value="">Rest</option>${savedWorkoutOptionsHtml}
          </select>
        </label>`;
    })
    .join("");

  return `
    <h1>Week</h1>
    <p class="subtitle">Pick a workout for each day. Blank is a rest day.</p>
    <div class="card">${dayRowsHtml}</div>
    <div class="card">
      <label class="week-day-label">Weeks to run
        <input id="plan-weeks-input" type="number" min="1" step="1" inputmode="numeric" placeholder="Forever" value="${plan?.numberOfWeeks ?? ""}" style="width:55%;margin:0">
      </label>
    </div>
    <button class="primary-button" data-action="save-plan">Save plan</button>
    ${plan ? `<button class="quiet-button" data-action="delete-plan">Delete plan</button>` : ""}`;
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
    .map((activityType) => `
      <button type="button" class="chip ${activityType.id === selectedActivityTypeId ? "selected" : ""}"
        data-type-id="${activityType.id}">${escapeHtml(activityType.name)}</button>`)
    .join("");
  element("type-chips").innerHTML = typeChipsHtml + `<button type="button" class="chip add-chip" data-type-id="__new__">+ New</button>`;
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
