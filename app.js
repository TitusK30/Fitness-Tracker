import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_PROJECT_URL, SUPABASE_ANON_PUBLIC_KEY, USERNAME_LOGIN_DOMAIN } from "./config.js";

const supabase = createClient(SUPABASE_PROJECT_URL, SUPABASE_ANON_PUBLIC_KEY);

// The whole crew shares one clock: Central time.
const CREW_TIME_ZONE = "America/Chicago";
const BACKFILL_WINDOW_HOURS = 24;
const HISTORY_WORKOUT_LIMIT = 50;
const SWIM_STROKE_OPTIONS = ["Freestyle", "Backstroke", "Breaststroke", "Butterfly", "Mixed"];

let allActivityTypes = [];
let allExercises = [];

const element = (id) => document.getElementById(id);


// ============================================================
// Sign in with a username and passcode (no email for people to deal with)
// ============================================================
// Supabase's password sign-in wants an email-shaped login. We build a stand-in from the
// username (see USERNAME_LOGIN_DOMAIN in config.js). Nothing is ever emailed to it.

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

function buildLoginFromUsername() {
  const username = element("username-input").value.trim().toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    showSignInMessage("Usernames are 3-20 letters, numbers or _ (no spaces).");
    return null;
  }
  return `${username}@${USERNAME_LOGIN_DOMAIN}`;
}

element("sign-in-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const login = buildLoginFromUsername();
  if (!login) return;
  const { error } = await supabase.auth.signInWithPassword({ email: login, password: element("passcode-input").value });
  if (error) showSignInMessage(error.message === "Invalid login credentials"
    ? "Wrong username or passcode."
    : error.message);
});

element("create-account-button").addEventListener("click", async () => {
  if (!element("sign-in-form").reportValidity()) return;
  const login = buildLoginFromUsername();
  if (!login) return;
  const { error } = await supabase.auth.signUp({ email: login, password: element("passcode-input").value });
  if (error) showSignInMessage(error.message.includes("already registered")
    ? "That username is taken. Try another."
    : error.message);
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
      element("add-lift-line-button").addEventListener("click", addLiftLine);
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
      }))
      .filter((exerciseSet) => exerciseSet.exercise_name);
  }
  if (element("distance-miles-input")) details.distance_miles = readNumber("distance-miles-input");
  if (element("laps-input")) details.laps = readNumber("laps-input");
  if (element("stroke-select")) details.stroke = element("stroke-select").value || null;
  if (element("activity-name-input")) details.activity_name = element("activity-name-input").value.trim();

  return details;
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

function addLiftLine() {
  element("lift-lines").insertAdjacentHTML("beforeend", `
    <div class="lift-line">
      <select class="exercise-select">${buildExerciseOptionsHtml()}</select>
      <input class="sets-input" type="number" min="0" placeholder="Sets" inputmode="numeric">
      <input class="reps-input" type="number" min="0" placeholder="Reps" inputmode="numeric">
      <input class="weight-input" type="number" min="0" step="0.5" placeholder="Lbs" inputmode="decimal">
      <button type="button" class="remove-line-button" aria-label="Remove">✕</button>
    </div>`);

  const newLiftLine = element("lift-lines").lastElementChild;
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

element("open-log-form-button").addEventListener("click", () => {
  element("log-workout-form").hidden = false;
  element("open-log-form-button").hidden = true;
});

element("cancel-log-button").addEventListener("click", closeLogForm);

function closeLogForm() {
  element("log-workout-form").reset();
  element("performed-at-label").hidden = true;
  element("log-message").textContent = "";
  drawTypeSpecificFields();
  element("log-workout-form").hidden = true;
  element("open-log-form-button").hidden = false;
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
  const { data: recentWorkouts, error } = await supabase
    .from("workouts")
    .select("*, activity_types(name)")
    .order("performed_at", { ascending: false })
    .limit(HISTORY_WORKOUT_LIMIT);
  if (error) return alertError(error);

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
      return `<div class="muted">${escapeHtml(exerciseSet.exercise_name)} ${setsAndReps}${weight}</div>`;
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
// Small helpers
// ============================================================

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
