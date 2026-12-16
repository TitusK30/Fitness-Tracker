import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_PROJECT_URL, SUPABASE_ANON_PUBLIC_KEY } from "./config.js";

const supabase = createClient(SUPABASE_PROJECT_URL, SUPABASE_ANON_PUBLIC_KEY);

// The whole crew shares one clock: Central time.
const CREW_TIME_ZONE = "America/Chicago";
const BACKFILL_WINDOW_HOURS = 24;
const HISTORY_WORKOUT_LIMIT = 50;
const SWIM_STROKE_OPTIONS = ["Freestyle", "Backstroke", "Breaststroke", "Butterfly", "Mixed"];

let allActivityTypes = [];
let allExercises = [];
let allSavedWorkouts = [];
let activePlan = null;        // the one active weekly plan, with its plan_days
let recentWorkouts = [];      // newest logged workouts, used by History and the Today card

// The log form does two jobs: logging a workout, or building a saved workout.
let logFormMode = "log";              // "log" or "saved-workout"
let savedWorkoutIdBeingEdited = null; // set when editing an existing saved workout
let startedFromSavedWorkoutId = null; // set when logging a saved workout via Start

const element = (id) => document.getElementById(id);


// ============================================================
// Sign in with an emailed 6-digit code
// ============================================================
// A code (not a magic link) is used because tapping a link in Mail opens Safari,
// not the Home Screen app, so the app would never see the sign-in.

element("email-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const emailAddress = element("email-input").value.trim();
  const { error } = await supabase.auth.signInWithOtp({ email: emailAddress });
  if (error) return showSignInMessage(error.message);
  element("code-form").hidden = false;
  showSignInMessage("Check your email for a 6-digit code.");
});

element("code-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { error } = await supabase.auth.verifyOtp({
    email: element("email-input").value.trim(),
    token: element("code-input").value.trim(),
    type: "email",
  });
  if (error) return showSignInMessage(error.message);
});

element("sign-out-button").addEventListener("click", () => supabase.auth.signOut());

function showSignInMessage(messageText) {
  element("sign-in-message").textContent = messageText;
}

supabase.auth.onAuthStateChange((authEventName, session) => {
  const isSignedIn = Boolean(session);
  element("sign-in-screen").hidden = isSignedIn;
  element("app-screen").hidden = !isSignedIn;
  // Only load on sign-in, not on hourly token refreshes (which would wipe a half-filled form).
  const isFreshSignIn = authEventName === "INITIAL_SESSION" || authEventName === "SIGNED_IN";
  if (isSignedIn && isFreshSignIn) loadAppData();
});

async function loadAppData() {
  await Promise.all([loadActivityTypes(), loadExercises()]);
  await Promise.all([loadSavedWorkouts(), loadActivePlan()]);
  await loadHistory();
}


// ============================================================
// Activity types (a list from the database, not hardcoded)
// ============================================================

async function loadActivityTypes() {
  const { data, error } = await supabase
    .from("activity_types")
    .select("*")
    .order("sort_order")
    .order("name");
  if (error) return alertError(error);
  allActivityTypes = data;

  const typeSelect = element("activity-type-select");
  typeSelect.innerHTML = "";
  for (const activityType of allActivityTypes) {
    typeSelect.add(new Option(activityType.name, activityType.id));
  }
  drawTypeSpecificFields();
}

element("activity-type-select").addEventListener("change", drawTypeSpecificFields);

element("add-custom-type-button").addEventListener("click", async () => {
  const customTypeName = prompt("Name of the new activity type (e.g. Hike, Yoga, Golf):")?.trim();
  if (!customTypeName) return;
  const tracksDistance = confirm(`Track distance for ${customTypeName}?`);

  const { data: newActivityType, error } = await supabase
    .from("activity_types")
    .insert({ name: customTypeName, type_specific_fields: tracksDistance ? ["distance_miles"] : [] })
    .select()
    .single();
  if (error) return alertError(error);

  await loadActivityTypes();
  element("activity-type-select").value = newActivityType.id;
  drawTypeSpecificFields();
});

function getSelectedActivityType() {
  const selectedTypeId = element("activity-type-select").value;
  return allActivityTypes.find((activityType) => activityType.id === selectedTypeId);
}


// ============================================================
// Type-specific fields (the Swiss Army knife: pick a type, fields change)
// ============================================================

function drawTypeSpecificFields() {
  const fieldsContainer = element("type-specific-fields");
  fieldsContainer.innerHTML = "";
  const selectedActivityType = getSelectedActivityType();
  if (!selectedActivityType) return;

  for (const fieldName of selectedActivityType.type_specific_fields) {
    if (fieldName === "exercise_sets") {
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <div id="lift-lines"></div>
        <button type="button" id="add-lift-line-button" class="link-button">+ Add exercise</button>`);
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
      const strokeOptionsHtml = SWIM_STROKE_OPTIONS.map((stroke) => `<option>${stroke}</option>`).join("");
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <label>Stroke <select id="stroke-select"><option value="">Skip</option>${strokeOptionsHtml}</select></label>`);
    }
    if (fieldName === "activity_name") {
      fieldsContainer.insertAdjacentHTML("beforeend", `
        <label>What did you do? <input id="activity-name-input" required placeholder="Hiking, yoga, golf..."></label>`);
    }
  }
}

// Reads the type-specific inputs back into one object for the "details" column.
function collectTypeSpecificDetails() {
  const details = {};
  const readNumber = (inputId) => {
    const inputValue = element(inputId)?.value;
    return inputValue ? Number(inputValue) : null;
  };

  if (element("lift-lines")) {
    details.exercise_sets = [...document.querySelectorAll(".lift-line")]
      .map((liftLine) => ({
        exercise_name: liftLine.querySelector(".exercise-select").value,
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

// The reverse of collectTypeSpecificDetails: puts saved values back into the inputs.
function fillTypeSpecificFields(details) {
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


// ============================================================
// Exercises (the named moves picked on a lift line)
// ============================================================

const ADD_NEW_EXERCISE_OPTION = "__add_new_exercise__";

async function loadExercises() {
  const { data, error } = await supabase.from("exercises").select("*").order("name");
  if (error) return alertError(error);
  allExercises = data;
}

function buildExerciseOptionsHtml() {
  const exerciseOptionsHtml = allExercises
    .map((exercise) => `<option>${escapeHtml(exercise.name)}</option>`)
    .join("");
  return `<option value="">Exercise</option>${exerciseOptionsHtml}<option value="${ADD_NEW_EXERCISE_OPTION}">+ New exercise...</option>`;
}

function addLiftLine(prefilledExerciseSet = {}) {
  element("lift-lines").insertAdjacentHTML("beforeend", `
    <div class="lift-line">
      <select class="exercise-select">${buildExerciseOptionsHtml()}</select>
      <input class="sets-input" type="number" min="0" placeholder="Sets" inputmode="numeric">
      <input class="reps-input" type="number" min="0" placeholder="Reps" inputmode="numeric">
      <input class="weight-input" type="number" min="0" step="0.5" placeholder="Lbs" inputmode="decimal">
      <button type="button" class="remove-line-button" aria-label="Remove">✕</button>
      <input class="exercise-note-input" maxlength="100" placeholder="Exercise note (optional), e.g. slow tempo">
    </div>`);

  const newLiftLine = element("lift-lines").lastElementChild;
  const exerciseSelect = newLiftLine.querySelector(".exercise-select");
  if (prefilledExerciseSet.exercise_name) {
    // Keep an exercise that is no longer in the list (it may have been deleted).
    if (![...exerciseSelect.options].some((option) => option.value === prefilledExerciseSet.exercise_name)) {
      exerciseSelect.add(new Option(prefilledExerciseSet.exercise_name), 1);
    }
    exerciseSelect.value = prefilledExerciseSet.exercise_name;
  }
  newLiftLine.querySelector(".sets-input").value = prefilledExerciseSet.sets ?? "";
  newLiftLine.querySelector(".reps-input").value = prefilledExerciseSet.reps ?? "";
  newLiftLine.querySelector(".weight-input").value = prefilledExerciseSet.weight_lbs ?? "";
  newLiftLine.querySelector(".exercise-note-input").value = prefilledExerciseSet.exercise_note ?? "";

  newLiftLine.querySelector(".remove-line-button").addEventListener("click", () => newLiftLine.remove());
  newLiftLine.querySelector(".exercise-select").addEventListener("change", handleExerciseChoice);
}

async function handleExerciseChoice(event) {
  const exerciseSelect = event.target;
  if (exerciseSelect.value !== ADD_NEW_EXERCISE_OPTION) return;

  const newExerciseName = prompt("New exercise name:")?.trim();
  if (!newExerciseName) {
    exerciseSelect.value = "";
    return;
  }
  const { error } = await supabase.from("exercises").insert({ name: newExerciseName });
  if (error) return alertError(error);
  await loadExercises();

  // Refresh every lift line's list, keeping what each one had picked.
  for (const eachExerciseSelect of document.querySelectorAll(".exercise-select")) {
    const previouslyPicked = eachExerciseSelect === exerciseSelect ? newExerciseName : eachExerciseSelect.value;
    eachExerciseSelect.innerHTML = buildExerciseOptionsHtml();
    eachExerciseSelect.value = previouslyPicked;
  }
}


// ============================================================
// Logging a workout
// ============================================================

element("open-log-form-button").addEventListener("click", () => openLogForm({ mode: "log" }));

element("cancel-log-button").addEventListener("click", closeLogForm);

// mode "log": log a workout. Pass startingSavedWorkout to pre-fill it (Start button).
// mode "saved-workout": build a saved workout. Pass savedWorkoutToEdit to edit one.
function openLogForm({ mode, startingSavedWorkout = null, savedWorkoutToEdit = null }) {
  logFormMode = mode;
  startedFromSavedWorkoutId = startingSavedWorkout?.id ?? null;
  savedWorkoutIdBeingEdited = savedWorkoutToEdit?.id ?? null;

  const isBuildingSavedWorkout = mode === "saved-workout";
  element("log-form-title").textContent = isBuildingSavedWorkout
    ? (savedWorkoutToEdit ? "Edit workout" : "New workout")
    : (startingSavedWorkout ? `Log: ${startingSavedWorkout.name}` : "Log workout");
  element("log-form-submit-button").textContent = isBuildingSavedWorkout ? "Save to My workouts" : "Save workout";
  element("saved-workout-name-label").hidden = !isBuildingSavedWorkout;
  element("saved-workout-name-input").required = isBuildingSavedWorkout;
  element("log-only-fields").hidden = isBuildingSavedWorkout;
  element("duration-label").firstChild.textContent = isBuildingSavedWorkout
    ? "Target duration (minutes, optional) "
    : "Duration (minutes, optional) ";

  const savedWorkoutToFillFrom = startingSavedWorkout ?? savedWorkoutToEdit;
  if (savedWorkoutToFillFrom) {
    element("saved-workout-name-input").value = savedWorkoutToFillFrom.name;
    element("activity-type-select").value = savedWorkoutToFillFrom.activity_type_id;
    drawTypeSpecificFields();
    fillTypeSpecificFields(savedWorkoutToFillFrom.target_details);
    element("duration-input").value = savedWorkoutToFillFrom.target_duration_minutes ?? "";
  }

  element("log-workout-form").hidden = false;
  element("open-log-form-button").hidden = true;
  element("log-workout-form").scrollIntoView({ behavior: "smooth" });
}

function closeLogForm() {
  element("log-workout-form").reset();
  element("performed-at-label").hidden = true;
  element("log-message").textContent = "";
  drawTypeSpecificFields();
  element("log-workout-form").hidden = true;
  element("open-log-form-button").hidden = false;
  logFormMode = "log";
  startedFromSavedWorkoutId = null;
  savedWorkoutIdBeingEdited = null;
}

// "Earlier" shows a date picker limited to the 24-hour backfill window.
element("when-select").addEventListener("change", () => {
  const isEarlier = element("when-select").value === "earlier";
  element("performed-at-label").hidden = !isEarlier;
  if (isEarlier) {
    const nowTime = new Date();
    const earliestAllowedTime = new Date(nowTime.getTime() - BACKFILL_WINDOW_HOURS * 60 * 60 * 1000);
    element("performed-at-input").min = toDateTimeLocalValue(earliestAllowedTime);
    element("performed-at-input").max = toDateTimeLocalValue(nowTime);
    element("performed-at-input").value = toDateTimeLocalValue(nowTime);
  }
});

element("log-workout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (logFormMode === "saved-workout") return saveSavedWorkout();

  const isEarlier = element("when-select").value === "earlier";
  const performedAtTime = isEarlier ? new Date(element("performed-at-input").value) : new Date();
  const durationInputValue = element("duration-input").value;
  const howItFeltValue = element("how-it-felt-select").value;

  const { error } = await supabase.from("workouts").insert({
    activity_type_id: element("activity-type-select").value,
    performed_at: performedAtTime.toISOString(),
    duration_minutes: durationInputValue ? Number(durationInputValue) : null,
    how_it_felt: howItFeltValue ? Number(howItFeltValue) : null,
    note: element("note-input").value.trim() || null,
    details: collectTypeSpecificDetails(),
    saved_workout_id: startedFromSavedWorkoutId,
  });

  if (error) {
    // The database itself enforces the 24-hour backfill rule.
    element("log-message").textContent = error.message.includes("row-level security")
      ? `Workouts can only be logged for the last ${BACKFILL_WINDOW_HOURS} hours.`
      : error.message;
    return;
  }
  closeLogForm();
  await loadHistory();
});


// ============================================================
// History (newest first, grouped by day in Central time)
// ============================================================

async function loadHistory() {
  const { data, error } = await supabase
    .from("workouts")
    .select("*, activity_types(name)")
    .order("performed_at", { ascending: false })
    .limit(HISTORY_WORKOUT_LIMIT);
  if (error) return alertError(error);
  recentWorkouts = data;
  drawTodayCard();

  const historyList = element("history-list");
  if (recentWorkouts.length === 0) {
    historyList.innerHTML = `<p class="muted">No workouts yet. Tap "Log workout" to add your first.</p>`;
    return;
  }

  let historyHtml = "";
  let previousDayLabel = "";
  for (const workout of recentWorkouts) {
    const dayLabel = formatCentralDay(workout.performed_at);
    if (dayLabel !== previousDayLabel) {
      historyHtml += `<h3>${dayLabel}</h3>`;
      previousDayLabel = dayLabel;
    }
    historyHtml += buildHistoryItemHtml(workout);
  }
  historyList.innerHTML = historyHtml;

  for (const deleteButton of historyList.querySelectorAll(".delete-workout-button")) {
    deleteButton.addEventListener("click", () => deleteWorkout(deleteButton.dataset.workoutId));
  }
}

function buildHistoryItemHtml(workout) {
  const typeName = workout.activity_types?.name ?? "Workout";
  const details = workout.details ?? {};
  const displayTitle = details.activity_name ? `${typeName}: ${details.activity_name}` : typeName;

  const summaryParts = [];
  if (details.distance_miles) summaryParts.push(`${details.distance_miles} mi`);
  if (details.laps) summaryParts.push(`${details.laps} laps`);
  if (details.stroke) summaryParts.push(details.stroke);
  if (workout.duration_minutes) summaryParts.push(`${workout.duration_minutes} min`);
  const paceOrSpeed = describePaceOrSpeed(typeName, details.distance_miles, workout.duration_minutes);
  if (paceOrSpeed) summaryParts.push(paceOrSpeed);
  if (workout.how_it_felt) summaryParts.push(`felt ${workout.how_it_felt}/5`);

  const liftLinesHtml = (details.exercise_sets ?? [])
    .map((exerciseSet) => {
      const setsAndReps = [exerciseSet.sets, exerciseSet.reps].filter(Boolean).join("×");
      const weight = exerciseSet.weight_lbs ? ` @ ${exerciseSet.weight_lbs} lb` : "";
      const exerciseNote = exerciseSet.exercise_note ? ` (${exerciseSet.exercise_note})` : "";
      return `<div class="muted">${escapeHtml(`${exerciseSet.exercise_name} ${setsAndReps}${weight}${exerciseNote}`)}</div>`;
    })
    .join("");

  return `
    <div class="history-item">
      <div class="history-item-top">
        <strong>${escapeHtml(displayTitle)}</strong>
        <span class="muted">${formatCentralTime(workout.performed_at)}</span>
      </div>
      ${summaryParts.length ? `<div class="muted">${escapeHtml(summaryParts.join(" · "))}</div>` : ""}
      ${liftLinesHtml}
      ${workout.note ? `<div>${escapeHtml(workout.note)}</div>` : ""}
      <button class="delete-workout-button" data-workout-id="${workout.id}">Delete</button>
    </div>`;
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

async function deleteWorkout(workoutId) {
  if (!confirm("Delete this workout?")) return;
  const { error } = await supabase.from("workouts").delete().eq("id", workoutId);
  if (error) return alertError(error);
  await loadHistory();
}


// ============================================================
// Saved workouts (a named group of exercises with targets, e.g. "Push Day")
// ============================================================

async function loadSavedWorkouts() {
  const { data, error } = await supabase.from("saved_workouts").select("*").order("name");
  if (error) return alertError(error);
  allSavedWorkouts = data;
  drawSavedWorkoutsList();
  drawPlanForm();
  drawTodayCard();
}

function drawSavedWorkoutsList() {
  const savedWorkoutsList = element("saved-workouts-list");
  if (allSavedWorkouts.length === 0) {
    savedWorkoutsList.innerHTML = `<p class="muted">No saved workouts yet. Build one, like "Push Day", to reuse it and put it in your week.</p>`;
    return;
  }
  savedWorkoutsList.innerHTML = allSavedWorkouts
    .map((savedWorkout) => `
      <div class="saved-workout-item" data-saved-workout-id="${savedWorkout.id}">
        <strong>${escapeHtml(savedWorkout.name)}</strong>
        <span>
          <button class="link-button start-saved-workout-button">Start</button>
          <button class="link-button edit-saved-workout-button">Edit</button>
          <button class="link-button delete-saved-workout-button">Delete</button>
        </span>
      </div>`)
    .join("");

  for (const savedWorkoutItem of savedWorkoutsList.querySelectorAll(".saved-workout-item")) {
    const savedWorkout = findSavedWorkout(savedWorkoutItem.dataset.savedWorkoutId);
    savedWorkoutItem.querySelector(".start-saved-workout-button")
      .addEventListener("click", () => openLogForm({ mode: "log", startingSavedWorkout: savedWorkout }));
    savedWorkoutItem.querySelector(".edit-saved-workout-button")
      .addEventListener("click", () => openLogForm({ mode: "saved-workout", savedWorkoutToEdit: savedWorkout }));
    savedWorkoutItem.querySelector(".delete-saved-workout-button")
      .addEventListener("click", () => deleteSavedWorkout(savedWorkout));
  }
}

element("new-saved-workout-button").addEventListener("click", () => openLogForm({ mode: "saved-workout" }));

function findSavedWorkout(savedWorkoutId) {
  return allSavedWorkouts.find((savedWorkout) => savedWorkout.id === savedWorkoutId);
}

async function saveSavedWorkout() {
  const durationInputValue = element("duration-input").value;
  const savedWorkoutFields = {
    name: element("saved-workout-name-input").value.trim(),
    activity_type_id: element("activity-type-select").value,
    target_duration_minutes: durationInputValue ? Number(durationInputValue) : null,
    target_details: collectTypeSpecificDetails(),
  };

  const { error } = savedWorkoutIdBeingEdited
    ? await supabase.from("saved_workouts").update(savedWorkoutFields).eq("id", savedWorkoutIdBeingEdited)
    : await supabase.from("saved_workouts").insert(savedWorkoutFields);
  if (error) {
    element("log-message").textContent = error.message;
    return;
  }
  closeLogForm();
  await loadSavedWorkouts();
}

async function deleteSavedWorkout(savedWorkout) {
  if (!confirm(`Delete "${savedWorkout.name}"? Any plan days using it become rest days. Logged history stays.`)) return;
  const { error } = await supabase.from("saved_workouts").delete().eq("id", savedWorkout.id);
  if (error) return alertError(error);
  await Promise.all([loadSavedWorkouts(), loadActivePlan()]);
}


// ============================================================
// Weekly plan (saved workouts arranged Mon-Sun; a blank day is a rest day)
// ============================================================

const DAY_NAMES_MONDAY_FIRST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

async function loadActivePlan() {
  const { data, error } = await supabase
    .from("plans")
    .select("*, plan_days(*)")
    .eq("is_active", true)
    .maybeSingle();
  if (error) return alertError(error);
  activePlan = data;
  drawPlanForm();
  drawTodayCard();
}

function drawPlanForm() {
  const savedWorkoutOptionsHtml = allSavedWorkouts
    .map((savedWorkout) => `<option value="${savedWorkout.id}">${escapeHtml(savedWorkout.name)}</option>`)
    .join("");

  element("plan-day-selects").innerHTML = DAY_NAMES_MONDAY_FIRST
    .map((dayName, dayIndex) => `
      <label>${dayName}
        <select class="plan-day-select" data-day-of-week="${dayIndex + 1}">
          <option value="">Rest</option>${savedWorkoutOptionsHtml}
        </select>
      </label>`)
    .join("");

  element("delete-plan-button").hidden = !activePlan;
  if (!activePlan) return;

  element("plan-name-input").value = activePlan.name;
  for (const planDay of activePlan.plan_days) {
    document.querySelector(`.plan-day-select[data-day-of-week="${planDay.day_of_week}"]`).value = planDay.saved_workout_id;
  }
  const runsForSetWeeks = Boolean(activePlan.number_of_weeks);
  element("plan-length-select").value = runsForSetWeeks ? "weeks" : "repeat";
  element("plan-weeks-label").hidden = !runsForSetWeeks;
  element("plan-weeks-input").value = activePlan.number_of_weeks ?? "";
}

element("plan-length-select").addEventListener("change", () => {
  element("plan-weeks-label").hidden = element("plan-length-select").value !== "weeks";
});

element("plan-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const runsForSetWeeks = element("plan-length-select").value === "weeks";
  const planFields = {
    name: element("plan-name-input").value.trim(),
    number_of_weeks: runsForSetWeeks ? Number(element("plan-weeks-input").value) || null : null,
  };

  // A new plan starts on Monday of this week. Editing keeps the original start.
  let planId = activePlan?.id;
  if (planId) {
    const { error } = await supabase.from("plans").update(planFields).eq("id", planId);
    if (error) return showPlanMessage(error.message);
  } else {
    const { data: newPlan, error } = await supabase
      .from("plans")
      .insert({ ...planFields, start_date: getMondayOfThisCentralWeek() })
      .select()
      .single();
    if (error) return showPlanMessage(error.message);
    planId = newPlan.id;
  }

  // Replace the plan's days with what's picked now.
  const { error: deleteDaysError } = await supabase.from("plan_days").delete().eq("plan_id", planId);
  if (deleteDaysError) return showPlanMessage(deleteDaysError.message);

  const pickedPlanDays = [...document.querySelectorAll(".plan-day-select")]
    .filter((planDaySelect) => planDaySelect.value)
    .map((planDaySelect) => ({
      plan_id: planId,
      day_of_week: Number(planDaySelect.dataset.dayOfWeek),
      saved_workout_id: planDaySelect.value,
    }));
  if (pickedPlanDays.length) {
    const { error: insertDaysError } = await supabase.from("plan_days").insert(pickedPlanDays);
    if (insertDaysError) return showPlanMessage(insertDaysError.message);
  }

  showPlanMessage("Plan saved.");
  await loadActivePlan();
});

element("delete-plan-button").addEventListener("click", async () => {
  if (!confirm("Delete this plan? Your saved workouts and history stay.")) return;
  const { error } = await supabase.from("plans").delete().eq("id", activePlan.id);
  if (error) return showPlanMessage(error.message);
  element("plan-form").reset();
  showPlanMessage("");
  await loadActivePlan();
});

function showPlanMessage(messageText) {
  element("plan-message").textContent = messageText;
}


// ============================================================
// Today card ("Today: Push Day", tap Start)
// ============================================================

function drawTodayCard() {
  const todayCard = element("today-card");
  todayCard.hidden = !activePlan;
  if (!activePlan) return;

  const daysSincePlanStart = countDaysBetween(activePlan.start_date, getTodayCentralDate());
  const planHasEnded = activePlan.number_of_weeks && daysSincePlanStart >= activePlan.number_of_weeks * 7;
  if (planHasEnded) {
    todayCard.innerHTML = `<strong>${escapeHtml(activePlan.name)}</strong> has finished. Edit it below to run it again or delete it.`;
    return;
  }

  const todaysPlanDay = activePlan.plan_days.find((planDay) => planDay.day_of_week === getTodayCentralDayOfWeek());
  const todaysSavedWorkout = todaysPlanDay && findSavedWorkout(todaysPlanDay.saved_workout_id);
  if (!todaysSavedWorkout) {
    todayCard.innerHTML = `<strong>Today: Rest day</strong><div class="muted">Any workout you log still counts.</div>`;
    return;
  }

  const isDoneToday = recentWorkouts.some((workout) =>
    workout.saved_workout_id === todaysSavedWorkout.id &&
    getCentralDate(workout.performed_at) === getTodayCentralDate());

  todayCard.innerHTML = `
    <div class="history-item-top">
      <strong>Today: ${escapeHtml(todaysSavedWorkout.name)}</strong>
      ${isDoneToday ? `<span>Done ✅</span>` : `<button id="start-todays-workout-button">Start</button>`}
    </div>`;
  element("start-todays-workout-button")?.addEventListener("click", () =>
    openLogForm({ mode: "log", startingSavedWorkout: todaysSavedWorkout }));
}


// ============================================================
// Small helpers
// ============================================================

// "YYYY-MM-DD" for a moment, as the calendar date in Central time.
function getCentralDate(timestamp) {
  return new Date(timestamp).toLocaleDateString("en-CA", { timeZone: CREW_TIME_ZONE });
}

function getTodayCentralDate() {
  return getCentralDate(new Date());
}

// 1 = Monday ... 7 = Sunday, in Central time.
function getTodayCentralDayOfWeek() {
  const sundayIsZero = new Date(`${getTodayCentralDate()}T12:00:00Z`).getUTCDay();
  return sundayIsZero === 0 ? 7 : sundayIsZero;
}

function getMondayOfThisCentralWeek() {
  const todayAtNoonUtc = new Date(`${getTodayCentralDate()}T12:00:00Z`);
  todayAtNoonUtc.setUTCDate(todayAtNoonUtc.getUTCDate() - (getTodayCentralDayOfWeek() - 1));
  return todayAtNoonUtc.toISOString().slice(0, 10);
}

// Whole days from one "YYYY-MM-DD" date to another.
function countDaysBetween(startDate, endDate) {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  return Math.round((new Date(`${endDate}T12:00:00Z`) - new Date(`${startDate}T12:00:00Z`)) / millisecondsPerDay);
}

function formatCentralDay(timestamp) {
  return new Date(timestamp).toLocaleDateString("en-US", {
    timeZone: CREW_TIME_ZONE, weekday: "long", month: "short", day: "numeric",
  });
}

function formatCentralTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString("en-US", {
    timeZone: CREW_TIME_ZONE, hour: "numeric", minute: "2-digit",
  });
}

// <input type="datetime-local"> wants "YYYY-MM-DDTHH:MM" in the phone's own time.
function toDateTimeLocalValue(dateValue) {
  const localTime = new Date(dateValue.getTime() - dateValue.getTimezoneOffset() * 60 * 1000);
  return localTime.toISOString().slice(0, 16);
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function alertError(error) {
  alert(error.message);
}
