// The workout builder: make, change or copy a saved workout.
//   The top is the workout's name. Under it, one quiet line: its type and how long it takes.
//   A lift is a list of exercises: tap one for its numbers, swipe left to remove it, hold and drag to move it.
//   Anything else (run, ride, swim...) is two wheels: how far and how long.
// Everything happens on a draft. The saved workout only changes when you tap Save.
import {
  data, saveData, newId, findActivityType, getAllActivityTypes, addCustomActivityType, getTrainingLook,
  rememberExerciseNames, SWIM_STROKES, POOL_LAP_YARDS,
} from "./store.js";
import { findMove, findMoveIdForExercise, buildFigureSvg } from "./figures.js";
import { buildIconSvg, buildActionRowHtml } from "./icons.js";
import { buildSoftFigureHtml } from "./session-list.js";
import { buildWheelHtml, startWheels, setWheel, makeSteps, formatClock } from "./wheel-picker.js";
import { findLastTimeSet, describeLastTime, describePlates, switchToNextBar } from "./lift-hints.js";
import { isMetricWeight, getWeightUnit, toShownWeight, toStoredWeight, isMetricSwim, getSwimUnit, toShownSwim, toStoredSwim } from "./units.js";
import { cleanSupersets, getSupersetClasses } from "./supersets.js";
import { openMovePicker, nameMainMuscles } from "./move-picker.js";
import { openInfoSheet } from "./sheets.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { showToast, hideToast } from "./undo-toast.js";
import { buzz } from "./haptics.js";
import { PLAN_TEMPLATES } from "./plan-templates.js";
import { getMoveIdForType, goToTab, redrawCurrentTab, findFreeWorkoutName, describePaceOrSpeed, openAddToPlanMenu } from "./app.js";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const sheet = element("builder-sheet");
const nameInput = element("builder-name-input");
const infoSheet = element("info-sheet");
const infoBody = infoSheet.querySelector(".info-sheet-body");
const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const SMOOTH = "cubic-bezier(0.22, 1, 0.36, 1)";
const SECONDS_PER_REP = 4;
const SECONDS_TO_SET_UP = 60;          // walking to the next exercise
const USUAL_REST_SECONDS = 75;         // when an exercise has no rest of its own
const OWN_WORKOUTS_TO_START_FROM = 3;
// What a new run, ride or swim starts at: miles (or yards) and minutes.
const FIRST_NUMBERS = { run: { distance: 3, minutes: 30 }, bike: { distance: 10, minutes: 45 }, swim: { distance: 1000, minutes: 30 } };
const HELD_EXERCISES = /plank|hold|dead hang|wall sit|l-sit|pose|stretch/i; // counted in seconds, not reps
const CUSTOM_TYPE = "__new__";

let draft = null;          // see makeDraft
let unsavedWorkout = null; // the workout as it was handed over, for one that isn't in your saved workouts yet
let savedWorkoutId = null; // the workout being changed, or null for a new one
let whenSaved = null;      // set when another screen asked for this workout: it hears about the save and nothing else moves
let draftWhenOpened = "";  // to tell if anything changed
let isTypeStripOpen = false;
let editedExerciseId = null;
let newestExerciseIds = []; // just added: they float in when the list shows


// ============================================================
// The draft
// ============================================================

// exercises: [{ id, set }], where set is one entry of the workout's exercise_sets.
// minutes null means "work it out from the sets and rests" for a lift, and "no time" for the rest.
function makeDraft(workout) {
  const details = workout?.targetDetails ?? {};
  const newDraft = {
    name: workout?.name ?? "",
    activityTypeId: workout?.activityTypeId ?? "lift",
    minutes: workout?.targetDurationMinutes ?? null,
    exercises: (details.exercise_sets ?? []).map((set) => ({ id: newId(), set: { ...set } })),
    miles: details.distance_miles ?? null,
    yards: details.yards ?? null,
    laps: details.laps ?? null,
    stroke: details.stroke ?? null,
    activityName: details.activity_name ?? "",
  };
  if (newDraft.minutes === estimateMinutes(newDraft.exercises)) newDraft.minutes = null; // it was worked out before: keep it that way
  return newDraft;
}

const getFields = () => findActivityType(draft.activityTypeId)?.fields ?? [];
const isLift = () => getFields().includes("exercise_sets");
const findExercise = (exerciseId) => draft.exercises.find((exercise) => exercise.id === exerciseId);
const getColor = () => getTrainingLook(draft.activityTypeId, draft.name).color;
const isWorthKeeping = () => sheetHasContent() && JSON.stringify(draft) !== draftWhenOpened;
const sheetHasContent = () => Boolean(savedWorkoutId || draft.name.trim() || draft.exercises.length || !isLift());

// Work, rest and setting up, to the nearest 5 minutes. null when there is nothing to add up.
function estimateMinutes(exercises) {
  if (!exercises.length) return null;
  const classes = exercises.map((exercise, index) => getSupersetClasses(exercises.map(({ set }) => set), index));
  const seconds = exercises.reduce((total, { set }, index) => {
    const isFollowedAtOnce = classes[index] && !classes[index].includes("superset-end");
    const restSeconds = isFollowedAtOnce ? 10 : set.rest_seconds ?? USUAL_REST_SECONDS;
    const workSeconds = set.seconds_per_set ?? (set.reps ?? 10) * SECONDS_PER_REP;
    return total + SECONDS_TO_SET_UP + (set.sets ?? 1) * (workSeconds + restSeconds);
  }, 0);
  return Math.max(Math.round(seconds / 300) * 5, 5);
}

const getMinutes = () => draft.minutes ?? (isLift() ? estimateMinutes(draft.exercises) : null);

// The name you get when you leave it blank: "Chest & Shoulders", "3 mi Run".
function suggestName() {
  if (isLift()) return draft.exercises.length ? nameMainMuscles(draft.exercises.map(({ set }) => findMove(findMoveIdForExercise(set.exercise_name)))) : "New workout";
  const typeName = findActivityType(draft.activityTypeId).name;
  if (getFields().includes("activity_name")) return draft.activityName || "New workout";
  if (draft.miles && getFields().includes("distance_miles")) return `${draft.miles} mi ${typeName}`;
  if (getFields().includes("yards") && draft.laps) return `${draft.laps} lap ${typeName}`;
  if (getFields().includes("yards") && draft.yards) return `${toShownSwim(draft.yards).toLocaleString("en-US")} ${getSwimUnit()} ${typeName}`;
  return typeName;
}

function collectDetails() {
  const details = {};
  const fields = getFields();
  if (fields.includes("exercise_sets")) details.exercise_sets = cleanSupersets(draft.exercises.map(({ set: { seconds_per_set: secondsPerSet, ...set } }) => (secondsPerSet ? { ...set, seconds_per_set: secondsPerSet } : set)));
  if (fields.includes("distance_miles")) details.distance_miles = draft.miles;
  if (fields.includes("yards")) { details.laps = draft.laps || null; details.yards = draft.yards; }
  if (fields.includes("stroke")) details.stroke = draft.stroke;
  if (fields.includes("activity_name")) details.activity_name = draft.activityName.trim() || draft.name.trim();
  return details;
}


// ============================================================
// Opening, closing, saving
// ============================================================

// workoutToEdit changes that one; workoutToCopy starts a new one from it. Neither: a blank one.
// whenSaved(savedWorkout): for a screen underneath (the plan builder). workoutToEdit may then be one it hasn't saved yet.
export function openWorkoutBuilder({ workoutToEdit = null, workoutToCopy = null, whenSaved: tellWhenSaved = null } = {}) {
  savedWorkoutId = workoutToEdit?.id ?? null;
  unsavedWorkout = workoutToEdit;
  whenSaved = tellWhenSaved;
  draft = makeDraft(workoutToEdit ?? workoutToCopy);
  draftWhenOpened = JSON.stringify(draft);
  isTypeStripOpen = !workoutToEdit && !workoutToCopy;
  showSheet();
}

function showSheet() {
  hideToast();
  nameInput.value = draft.name;
  element("builder-message").textContent = "";
  sheet.hidden = false; // first, because the wheels can only turn to their number once they are on screen
  drawBuilder();
  sheet.scrollTop = 0;
}

// Closing never asks. If you had changed something, one tap brings it all back.
function closeBuilder() {
  if (sheet.hidden) return;
  const wasWorthKeeping = isWorthKeeping();
  const keptDraft = draft;
  const keptId = savedWorkoutId;
  const keptStart = draftWhenOpened;
  const keptUnsaved = unsavedWorkout;
  const keptWhenSaved = whenSaved;
  sheet.hidden = true;
  hideToast();
  if (!wasWorthKeeping) return;
  showToast("Not saved", {
    buttonLabel: "Keep building", isOverSheet: Boolean(keptWhenSaved),
    onTap: () => { draft = keptDraft; savedWorkoutId = keptId; unsavedWorkout = keptUnsaved; whenSaved = keptWhenSaved; draftWhenOpened = keptStart; showSheet(); },
  });
}

function saveBuilder() {
  const name = draft.name.trim();
  const isEmpty = (isLift() && !draft.exercises.length) || (getFields().includes("activity_name") && !draft.activityName.trim());
  if (isEmpty && !name) {
    element("builder-message").textContent = isLift() ? "Add an exercise first" : "Say what you'll do first";
    if (!isMotionReduced()) element("builder-save-button").animate({ transform: ["none", "translateX(-7px)", "translateX(6px)", "translateX(-3px)", "none"] }, { duration: 320 });
    return;
  }
  const details = collectDetails();
  rememberExerciseNames((details.exercise_sets ?? []).map((set) => set.exercise_name));
  const fieldsToSave = {
    name: name || findFreeWorkoutName(suggestName()), activityTypeId: draft.activityTypeId,
    targetDurationMinutes: getMinutes(), targetDetails: details,
  };
  let savedWorkout = data.savedWorkouts.find((each) => each.id === savedWorkoutId) ?? (whenSaved && unsavedWorkout);
  const isNew = !savedWorkout;
  if (isNew) { savedWorkout = { id: newId(), ...fieldsToSave }; data.savedWorkouts.push(savedWorkout); }
  else Object.assign(savedWorkout, fieldsToSave);
  saveData();
  buzz(12);
  sheet.hidden = true;
  if (whenSaved) { whenSaved(savedWorkout); return; }
  if (isNew) goToTab("week", "workouts"); else redrawCurrentTab();
  showToast(`Saved ${savedWorkout.name}`, isNew ? { buttonLabel: "Add to plan", onTap: () => openAddToPlanMenu(savedWorkout) } : {});
}

element("builder-close-button").addEventListener("click", closeBuilder);
element("builder-save-button").addEventListener("click", saveBuilder);
nameInput.addEventListener("input", () => { draft.name = nameInput.value; drawTop(); element("builder-message").textContent = ""; });
nameInput.addEventListener("keydown", (event) => { if (event.key === "Enter") nameInput.blur(); });


// ============================================================
// Drawing the sheet
// ============================================================

function drawColor() {
  sheet.style.setProperty("--type-color", getColor());
}

// The name, the quiet line under it, and the bar at the bottom.
function drawTop() {
  drawColor();
  nameInput.placeholder = suggestName();
  const minutes = getMinutes();
  const setCount = draft.exercises.reduce((total, { set }) => total + (set.sets ?? 0), 0);
  element("builder-facts").innerHTML = `
    <button type="button" class="builder-fact" data-build="toggle-types" aria-expanded="${isTypeStripOpen}">
      <i class="type-dot"></i>${escapeHtml(findActivityType(draft.activityTypeId).name)}${buildIconSvg("down")}</button>
    ${isLift() && minutes ? `<button type="button" class="builder-fact" data-build="time">${buildIconSvg("clock")}${draft.minutes == null ? "about " : ""}${describeMinutes(minutes)}</button>` : ""}
    ${isLift() && setCount ? `<span class="builder-set-count">${setCount} ${setCount === 1 ? "set" : "sets"}</span>` : ""}`;
  element("builder-facts").hidden = isTypeStripOpen && !savedWorkoutId && !(isLift() && draft.exercises.length); // a new one: the types themselves say it
  element("builder-types").classList.toggle("is-open", isTypeStripOpen);
  element("builder-add-button").hidden = !isLift() || !draft.exercises.length;
  element("builder-save-button").hidden = !sheetHasContent(); // nothing to save yet
}

const describeMinutes = (minutes) => (Number.isInteger(minutes) ? `${minutes} min` : formatClock(minutes * 60));

function drawTypeStrip() {
  const typesHtml = getAllActivityTypes().map((activityType) => `
    <button type="button" class="builder-type ${activityType.id === draft.activityTypeId ? "is-picked" : ""}" data-build="pick-type" data-type="${activityType.id}" style="--own-color:${activityType.color}">
      <span>${buildFigureSvg(getMoveIdForType(activityType), { isStill: activityType.id !== draft.activityTypeId })}</span>${escapeHtml(activityType.name)}
    </button>`).join("");
  element("builder-type-strip").innerHTML = `${typesHtml}
    <button type="button" class="builder-type" data-build="pick-type" data-type="${CUSTOM_TYPE}"><span>${buildIconSvg("plus")}</span>New</button>`;
}

function drawBuilder() {
  drawTop();
  drawTypeStrip();
  drawBody();
}

function drawBody() {
  const body = element("builder-body");
  if (!isLift()) {
    body.innerHTML = buildDistanceAndTimeHtml();
    startWheels(body, changeDistanceOrTime);
    return;
  }
  body.innerHTML = draft.exercises.length ? `<div id="build-list" class="card session-card"></div>` : buildStartHtml();
  drawExerciseRows();
}

function floatIn(parts, { delayEach = 45 } = {}) {
  if (isMotionReduced()) return;
  parts.forEach((part, index) => part.animate(
    [{ opacity: 0, transform: "translateY(18px) scale(0.97)" }, { opacity: 1, transform: "none" }],
    { duration: 420, delay: index * delayEach, easing: SMOOTH, fill: "backwards" },
  ));
}


// ---------- The list of exercises ----------

// "4 × 6 · 155 lb · 1:30 rest"
function describeSetHtml(set) {
  const [setsAndReps, ...others] = describeLastTime(set).split(" · ");
  const restText = set.rest_seconds ? `${formatClock(set.rest_seconds)} rest` : "";
  return [setsAndReps && `<b>${escapeHtml(setsAndReps)}</b>`, ...others.map(escapeHtml), restText, set.exercise_note && escapeHtml(set.exercise_note)].filter(Boolean).join(" · ") || "Tap to set";
}

function buildExerciseRowHtml({ id, set }) {
  return `
    <div class="session-row build-row" data-row-id="build:${id}" data-exercise="${id}">
      <button type="button" class="session-row-main" data-build="open-exercise">
        ${buildSoftFigureHtml(findMoveIdForExercise(set.exercise_name), "var(--type-color)")}
        <span class="session-row-text"><strong>${escapeHtml(set.exercise_name)}</strong><small>${describeSetHtml(set)}</small></span>
      </button>
      <span class="line-grip" aria-hidden="true"><i></i><i></i></span>
    </div>`;
}

const listRows = () => [...sheet.querySelectorAll(".build-row")];

// Draws the rows again. Rows that were already there glide to their new spot; new ones float in.
function drawExerciseRows() {
  const list = element("build-list");
  if (!list) return;
  const oldTops = new Map(listRows().map((row) => [row.dataset.exercise, row.getBoundingClientRect().top]));
  list.innerHTML = draft.exercises.map(buildExerciseRowHtml).join("");
  markSupersets();
  if (isMotionReduced()) return;
  for (const row of listRows()) {
    const moved = (oldTops.get(row.dataset.exercise) ?? NaN) - row.getBoundingClientRect().top;
    if (moved) row.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], { duration: 380, easing: SMOOTH });
  }
  floatIn(listRows().filter((row) => newestExerciseIds.includes(row.dataset.exercise)));
}

// Exercises done back to back share one bracket. A partner that moved away is on its own again.
function markSupersets() {
  const cleanedSets = cleanSupersets(draft.exercises.map(({ set }) => set));
  draft.exercises.forEach((exercise, index) => { exercise.set = cleanedSets[index]; });
  listRows().forEach((row, index) => {
    row.classList.remove("in-superset", "superset-start", "superset-end");
    row.classList.add(...getSupersetClasses(cleanedSets, index).split(" ").filter(Boolean));
  });
}

function showExercisesChanged() {
  if (!draft.exercises.length || !element("build-list")) drawBody(); else drawExerciseRows();
  drawTop();
}

// A dragged row was let go: the order on screen is the new order. Dropped inside a superset, it joins it.
sheet.addEventListener("lines-reordered", (event) => {
  draft.exercises = listRows().map((row) => findExercise(row.dataset.exercise));
  const droppedIndex = draft.exercises.findIndex(({ id }) => id === event.target.dataset.exercise);
  const groupAbove = draft.exercises[droppedIndex - 1]?.set.superset_id;
  if (groupAbove && groupAbove === draft.exercises[droppedIndex + 1]?.set.superset_id) draft.exercises[droppedIndex].set.superset_id = groupAbove;
  markSupersets();
  drawTop();
});

setRowActionsFinder("build", (rowId) => ({
  runDone: null, hasHoldMenu: false,
  actions: [{ id: "delete", label: "Remove", swipeLabel: "Remove", isDanger: true, run: () => removeExercise(rowId.slice("build:".length)) }],
}));

function removeExercise(exerciseId) {
  const exercisesBefore = draft.exercises.map((exercise) => ({ ...exercise, set: { ...exercise.set } }));
  const { set } = findExercise(exerciseId);
  draft.exercises = draft.exercises.filter(({ id }) => id !== exerciseId);
  newestExerciseIds = [];
  showExercisesChanged();
  showToast(`Removed ${set.exercise_name}`, {
    isOverSheet: true,
    onTap: () => {
      // Back in its old place, next to whatever was added or changed since.
      const oldIndex = exercisesBefore.findIndex(({ id }) => id === exerciseId);
      draft.exercises.splice(Math.min(oldIndex, draft.exercises.length), 0, exercisesBefore[oldIndex]);
      const restoredGroupId = newId();
      if (set.superset_id) for (const before of exercisesBefore) if (before.set.superset_id === set.superset_id && findExercise(before.id)) findExercise(before.id).set.superset_id = restoredGroupId;
      newestExerciseIds = [exerciseId];
      showExercisesChanged();
    },
  });
}


// ---------- Adding exercises, and ready-made ones to start from ----------

// Last time's numbers, or 3 × 10 (3 × 30 seconds for a hold). You never start from blanks.
function makeSet(exerciseName) {
  const lastSet = findLastTimeSet(exerciseName);
  const isHeld = HELD_EXERCISES.test(exerciseName) || findMove(findMoveIdForExercise(exerciseName))?.group === "Stretches";
  const usualNumbers = isHeld ? { sets: 3, reps: null, seconds_per_set: 30 } : { sets: 3, reps: 10 };
  const lastNumbers = lastSet && (lastSet.sets || lastSet.reps || lastSet.seconds_per_set)
    ? { sets: lastSet.sets ?? null, reps: lastSet.reps ?? null, ...(lastSet.seconds_per_set && { seconds_per_set: lastSet.seconds_per_set }) } : usualNumbers;
  return { exercise_name: exerciseName, ...lastNumbers, weight_lbs: lastSet?.weight_lbs ?? null, exercise_note: null };
}

function addExercises(sets, atIndex = draft.exercises.length) {
  const newExercises = sets.map((set) => ({ id: newId(), set }));
  draft.exercises.splice(atIndex, 0, ...newExercises);
  isTypeStripOpen = false;
  element("builder-message").textContent = "";
  return newExercises.map(({ id }) => id);
}

// The picker stays open so you can tap several. They float into the list once you're back.
function pickExercisesToAdd() {
  newestExerciseIds = [];
  openMovePicker(({ name }) => {
    newestExerciseIds.push(...addExercises([makeSet(name)]));
    showExercisesChanged();
  }, {
    title: "Add exercises", isMultiPick: true,
    whenClosed: () => {
      if (!newestExerciseIds.length) return;
      const newRows = listRows().filter((row) => newestExerciseIds.includes(row.dataset.exercise));
      newRows.at(-1)?.scrollIntoView({ block: "nearest", behavior: isMotionReduced() ? "auto" : "smooth" });
      floatIn(newRows, { delayEach: 60 });
    },
  });
}

// Your own newest lifts first, then the ready-made ones from the plan templates.
function listStartingWorkouts() {
  const ownLifts = data.savedWorkouts.filter((workout) => workout.targetDetails?.exercise_sets?.length).slice(-OWN_WORKOUTS_TO_START_FROM).reverse()
    .map((workout) => ({ workout, isOwn: true }));
  const readyMade = PLAN_TEMPLATES.flatMap((template) => template.workouts).filter((workout) => workout.targetDetails.exercise_sets && !workout.name.endsWith(" B") && !workout.name.endsWith(" C"));
  return [...readyMade.map((workout) => ({ workout, isOwn: false })), ...ownLifts].sort((first, second) => second.isOwn - first.isOwn);
}

function buildStartHtml() {
  return `
    <button type="button" class="builder-first-add" data-build="add">
      <span>${buildIconSvg("plus")}</span><strong>Add exercises</strong>
    </button>
    <h2 class="list-label">Or start from</h2>
    <div class="card session-card">${listStartingWorkouts().map(({ workout, isOwn }, index) => `
      <div class="session-row">
        <button type="button" class="session-row-main" data-build="start-from" data-index="${index}">
          ${buildSoftFigureHtml(findMoveIdForExercise(workout.targetDetails.exercise_sets[0].exercise_name), "var(--type-color)")}
          <span class="session-row-text"><strong>${escapeHtml(workout.name.replace(/ A$/, ""))}</strong><small>${isOwn ? "Yours · " : ""}${workout.targetDetails.exercise_sets.length} exercises</small></span>
          <span class="session-row-end">${buildIconSvg("plus")}</span>
        </button>
      </div>`).join("")}
    </div>`;
}

function startFrom({ workout, isOwn }) {
  const sets = workout.targetDetails.exercise_sets.map((set) => (isOwn ? { ...set } : { ...set, ...(set.reps ? {} : { seconds_per_set: 30 }), weight_lbs: findLastTimeSet(set.exercise_name)?.weight_lbs ?? null }));
  newestExerciseIds = addExercises(sets);
  if (!draft.name.trim()) { draft.name = findFreeWorkoutName(workout.name.replace(/ A$/, "")); nameInput.value = draft.name; }
  showExercisesChanged();
  sheet.scrollTo({ top: 0, behavior: "smooth" });
}


// ---------- Runs, rides, swims and everything without exercises ----------

const isSwimInLaps = () => draft.laps != null;

function getDistance() {
  if (!getFields().includes("yards")) return draft.miles;
  return isSwimInLaps() ? draft.laps || null : draft.yards == null ? null : toShownSwim(draft.yards);
}

function buildDistanceAndTimeHtml() {
  const fields = getFields();
  const isSwim = fields.includes("yards");
  const milesStep = draft.activityTypeId === "bike" ? 0.5 : 0.25;
  const distanceWheel = isSwim
    ? { label: isSwimInLaps() ? "laps" : getSwimUnit(), values: isSwimInLaps() ? makeSteps(1, 300, 1) : makeSteps(50, 6000, 50), format: (number) => number.toLocaleString("en-US") }
    : fields.includes("distance_miles") ? { label: "miles", values: makeSteps(milesStep, draft.activityTypeId === "bike" ? 120 : 50, milesStep) } : null;
  const minuteSteps = [...makeSteps(1, 90, 1), ...makeSteps(95, 480, 5)];
  return `
    ${fields.includes("activity_name") ? `<input id="builder-activity-input" type="text" maxlength="60" placeholder="What will you do? Yoga, hiking..." value="${escapeHtml(draft.activityName)}">` : ""}
    <div class="card builder-dials">
      <div class="wheel-labels">${distanceWheel ? `<span>${distanceWheel.label}</span>` : ""}<span>time</span></div>
      <div class="wheels">
        ${distanceWheel ? buildWheelHtml({ id: "distance", values: [null, ...distanceWheel.values], value: getDistance(), label: distanceWheel.label, format: distanceWheel.format }) : ""}
        ${buildWheelHtml({ id: "time", label: "time", isClock: true, values: [null, ...minuteSteps.map((minutes) => minutes * 60)], value: draft.minutes == null ? null : Math.round(draft.minutes * 60), format: formatClock })}
      </div>
      <p id="builder-pace">${describePace()}</p>
    </div>
    ${isSwim ? `
      <div class="segmented">
        <button type="button" data-build="swim-unit" data-unit="distance" class="${isSwimInLaps() ? "" : "selected"}">${isMetricSwim() ? "Meters" : "Yards"}</button>
        <button type="button" data-build="swim-unit" data-unit="laps" class="${isSwimInLaps() ? "selected" : ""}">Laps</button>
      </div>` : ""}
    ${fields.includes("stroke") ? `
      <div class="builder-chips">${SWIM_STROKES.map((stroke) => `
        <button type="button" class="filter-chip ${stroke === draft.stroke ? "selected" : ""}" data-build="stroke" data-stroke="${stroke}">${stroke}</button>`).join("")}</div>` : ""}`;
}

const describePace = () => (getFields().includes("distance_miles") ? describePaceOrSpeed(findActivityType(draft.activityTypeId).name, draft.miles, draft.minutes) : "");

function changeDistanceOrTime(wheelId, value) {
  if (wheelId === "time") draft.minutes = value == null ? null : Math.round((value / 60) * 100) / 100;
  else if (!getFields().includes("yards")) draft.miles = value;
  // A lap is 25 yards, or 25 meters when you picked meters.
  else if (isSwimInLaps()) { draft.laps = value ?? 0; draft.yards = value == null ? null : toStoredSwim(value * POOL_LAP_YARDS); }
  else draft.yards = value == null ? null : toStoredSwim(value);
  element("builder-pace").textContent = describePace();
  drawTop();
}

function pickType(activityTypeId) {
  const wasLift = isLift();
  draft.activityTypeId = activityTypeId;
  const firstNumbers = FIRST_NUMBERS[activityTypeId] ?? { distance: null, minutes: 30 };
  if (isLift()) { if (!wasLift) draft.minutes = null; } else {
    draft.minutes = firstNumbers.minutes;
    draft.miles = getFields().includes("distance_miles") ? firstNumbers.distance : null;
    if (getFields().includes("yards")) { draft.yards = toStoredSwim(firstNumbers.distance); draft.laps = null; draft.stroke = "Freestyle"; }
  }
  if (savedWorkoutId || draft.exercises.length) isTypeStripOpen = false;
  drawTop();
  for (const typeButton of sheet.querySelectorAll(".builder-type")) {
    const isPicked = typeButton.dataset.type === activityTypeId;
    typeButton.classList.toggle("is-picked", isPicked);
    typeButton.querySelector(".figure")?.toggleAttribute("data-still", !isPicked);
  }
  drawBody();
  floatIn([...element("builder-body").children]);
}

function openNewTypeSheet() {
  openInfoSheet("New type", `
    <input id="builder-new-type-input" type="text" maxlength="30" placeholder="Hike, yoga, tennis...">
    <label class="check-row"><input id="builder-new-type-distance" type="checkbox"> Track distance</label>
    <div class="popup-bar"><button type="button" class="primary-button" data-build="save-type">Add type</button></div>`);
  element("builder-new-type-input").focus();
}


// ============================================================
// One exercise: wheels for its numbers, then a note and what you can do with it
// ============================================================

const WEIGHT_STEPS = () => (isMetricWeight() ? makeSteps(2.5, 300, 2.5) : makeSteps(5, 700, 5));

function openExercise(exerciseId, slideFrom = 0) {
  editedExerciseId = exerciseId;
  const { set } = findExercise(exerciseId);
  const index = draft.exercises.findIndex(({ id }) => id === exerciseId);
  const isHeld = set.seconds_per_set != null;
  const isInSuperset = Boolean(set.superset_id);
  const arrowHtml = (step, label, iconName) => `<button type="button" class="build-arrow" data-build="step-exercise" data-step="${step}" aria-label="${label}" ${draft.exercises[index + step] ? "" : "disabled"}>${buildIconSvg(iconName)}</button>`;

  openInfoSheet(set.exercise_name, `
    <div class="exercise-editor" style="--type-color:${getColor()}">
      <div class="build-hero">
        ${arrowHtml(-1, "Exercise before", "left")}
        <div class="session-sheet-figure">${buildFigureSvg(findMoveIdForExercise(set.exercise_name))}</div>
        ${arrowHtml(1, "Next exercise", "right")}
      </div>
      <div class="wheel-labels">
        <span>sets</span>
        <button type="button" data-build="toggle-held" aria-label="Count ${isHeld ? "reps" : "time"} instead">${isHeld ? "time" : "reps"}${buildIconSvg("swap")}</button>
        <span>${getWeightUnit()}</span><span>rest</span>
      </div>
      <div class="wheels">
        ${buildWheelHtml({ id: "sets", label: "sets", values: [null, ...makeSteps(1, 15, 1)], value: set.sets })}
        ${isHeld ? buildWheelHtml({ id: "held", label: "time per set", isClock: true, values: [null, ...makeSteps(5, 300, 5)], value: set.seconds_per_set || null, format: formatClock })
          : buildWheelHtml({ id: "reps", label: "reps", values: [null, ...makeSteps(1, 50, 1)], value: set.reps })}
        ${buildWheelHtml({ id: "weight", label: "weight", values: [null, ...WEIGHT_STEPS()], value: set.weight_lbs == null ? null : toShownWeight(set.weight_lbs) })}
        ${buildWheelHtml({ id: "rest", label: "rest", isClock: true, values: [null, ...makeSteps(15, 300, 15)], value: set.rest_seconds ?? null, format: formatClock })}
      </div>
      <div class="build-hints"></div>
      <input id="build-note-input" type="text" maxlength="100" placeholder="Add a note" value="${escapeHtml(set.exercise_note)}">
      ${isInSuperset ? `<p class="build-superset-line">Back to back with ${escapeHtml(listPartners(exerciseId).join(" and "))}</p>` : ""}
      ${buildActionRowHtml([
        { icon: "swap", label: "Swap", attributes: `data-build="swap"` },
        { icon: "link", label: isInSuperset ? "Split" : "Superset", attributes: `data-build="superset"` },
        { icon: "duplicate", label: "Duplicate", attributes: `data-build="duplicate"` },
        { icon: "trash", label: "Remove", isDanger: true, attributes: `data-build="remove"` },
      ])}
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
  startWheels(infoBody, changeSetNumber);
  drawHints();
  if (slideFrom && !isMotionReduced()) {
    for (const part of infoBody.querySelectorAll(".session-sheet-figure, .wheels, .build-hints")) {
      part.animate([{ opacity: 0, transform: `translateX(${slideFrom * 70}px)` }, { opacity: 1, transform: "none" }], { duration: 340, easing: SMOOTH });
    }
  }
}

function listPartners(exerciseId) {
  const groupId = findExercise(exerciseId).set.superset_id;
  return draft.exercises.filter(({ id, set }) => id !== exerciseId && set.superset_id === groupId).map(({ set }) => set.exercise_name);
}

function changeSetNumber(wheelId, value) {
  const { set } = findExercise(editedExerciseId);
  if (wheelId === "sets") set.sets = value;
  if (wheelId === "reps") set.reps = value;
  if (wheelId === "held") set.seconds_per_set = value ?? 0; // 0 keeps it a timed one while the wheel shows –
  if (wheelId === "weight") set.weight_lbs = value == null ? null : toStoredWeight(value);
  if (wheelId === "rest") { if (value == null) delete set.rest_seconds; else set.rest_seconds = value; }
  drawHints();
  redrawEditedRow();
}

// Only the one row's text changes while a wheel spins.
function redrawEditedRow() {
  const row = sheet.querySelector(`[data-exercise="${editedExerciseId}"]`);
  if (row) row.querySelector("small").innerHTML = describeSetHtml(findExercise(editedExerciseId).set);
  drawTop();
}

// Under the wheels, only when they help: last time's numbers, the plates to load, the same rest for all.
function drawHints() {
  const { set } = findExercise(editedExerciseId);
  const lastSet = findLastTimeSet(set.exercise_name);
  const lastText = lastSet ? describeLastTime(lastSet) : "";
  const platesText = isBarbellExercise(set.exercise_name) && set.weight_lbs ? describePlates(toShownWeight(set.weight_lbs)) : "";
  const canCopyRest = set.rest_seconds && draft.exercises.some((exercise) => exercise.set.rest_seconds !== set.rest_seconds);
  infoBody.querySelector(".build-hints").innerHTML = `
    ${lastText && lastText !== describeLastTime(set) ? `<button type="button" data-build="use-last">${buildIconSvg("undo")}Last ${escapeHtml(lastText)}</button>` : ""}
    ${platesText ? `<button type="button" class="is-quiet" data-build="next-bar" aria-label="Plates per side. Tap to change the bar">${platesText}</button>` : ""}
    ${canCopyRest ? `<button type="button" data-build="rest-for-all">${formatClock(set.rest_seconds)} rest for all</button>` : ""}`;
}

const isBarbellExercise = (exerciseName) => findMove(findMoveIdForExercise(exerciseName))?.gear === "plate";

function useLastTime() {
  const { set } = findExercise(editedExerciseId);
  const lastSet = findLastTimeSet(set.exercise_name);
  const isKindSame = (lastSet.seconds_per_set != null) === (set.seconds_per_set != null);
  if (!isKindSame) {
    Object.assign(set, { sets: lastSet.sets, reps: lastSet.reps, weight_lbs: lastSet.weight_lbs, seconds_per_set: lastSet.seconds_per_set });
    if (lastSet.seconds_per_set == null) delete set.seconds_per_set;
    redrawEditedRow();
    openExercise(editedExerciseId);
    return;
  }
  setWheel(infoBody, "sets", lastSet.sets ?? null);
  setWheel(infoBody, set.seconds_per_set != null ? "held" : "reps", lastSet.seconds_per_set ?? lastSet.reps ?? null);
  setWheel(infoBody, "weight", lastSet.weight_lbs == null ? null : toShownWeight(lastSet.weight_lbs));
}

function toggleHeld() {
  const { set } = findExercise(editedExerciseId);
  if (set.seconds_per_set != null) { delete set.seconds_per_set; set.reps = 10; } else { set.seconds_per_set = 30; set.reps = null; }
  redrawEditedRow();
  openExercise(editedExerciseId);
}

// ⇄ Swap: exercises that work the same muscles, best match first. Sets and reps stay; the weight is last time's.
function swapExercise() {
  const { set } = findExercise(editedExerciseId);
  openMovePicker(({ name }) => {
    set.exercise_name = name;
    set.weight_lbs = findLastTimeSet(name)?.weight_lbs ?? null;
    showExercisesChanged();
    openExercise(editedExerciseId);
  }, { title: `Instead of ${set.exercise_name}`, alternativesTo: set.exercise_name });
}

// Superset: back to back with the next exercise (or the one before, when it is last). Alone, you pick a partner.
function toggleSuperset() {
  const index = draft.exercises.findIndex(({ id }) => id === editedExerciseId);
  const exercise = draft.exercises[index];
  if (exercise.set.superset_id) {
    // This one steps out; exercises after it that shared the group stay together.
    const groupId = exercise.set.superset_id;
    const laterGroupId = newId();
    for (const later of draft.exercises.slice(index + 1)) if (later.set.superset_id === groupId) later.set.superset_id = laterGroupId;
    exercise.set.superset_id = null;
  } else {
    const partner = draft.exercises[index + 1] ?? draft.exercises[index - 1];
    if (!partner) {
      openMovePicker(({ name }) => { addExercises([makeSet(name)]); toggleSuperset(); }, { title: "Back to back with", alternativesTo: exercise.set.exercise_name });
      return;
    }
    partner.set.superset_id ??= newId();
    exercise.set.superset_id = partner.set.superset_id;
  }
  newestExerciseIds = [];
  showExercisesChanged();
  openExercise(editedExerciseId);
}

function duplicateExercise() {
  const index = draft.exercises.findIndex(({ id }) => id === editedExerciseId);
  newestExerciseIds = addExercises([{ ...draft.exercises[index].set }], index + 1);
  showExercisesChanged();
  openExercise(newestExerciseIds[0], 1);
}

function stepExercise(step) {
  const nextExercise = draft.exercises[draft.exercises.findIndex(({ id }) => id === editedExerciseId) + step];
  if (nextExercise) openExercise(nextExercise.id, step);
}

// Swiping the figure sideways goes to the next exercise, like the arrows.
let swipeStartX = null;
infoBody.addEventListener("pointerdown", (event) => { swipeStartX = event.target.closest(".build-hero") ? event.clientX : null; });
infoBody.addEventListener("pointerup", (event) => {
  if (swipeStartX === null) return;
  const movedX = event.clientX - swipeStartX;
  swipeStartX = null;
  if (Math.abs(movedX) > 40) stepExercise(movedX < 0 ? 1 : -1);
});

infoBody.addEventListener("input", (event) => {
  if (event.target.id !== "build-note-input") return;
  findExercise(editedExerciseId).set.exercise_note = event.target.value.trim() || null;
  redrawEditedRow();
});


// ---------- How long a lift takes ----------

function openTimeSheet() {
  const estimate = estimateMinutes(draft.exercises);
  openInfoSheet("How long", `
    <div class="exercise-editor" style="--type-color:${getColor()}">
      <div class="wheels">
        ${buildWheelHtml({ id: "minutes", label: "minutes", values: makeSteps(5, 240, 5), value: getMinutes(), format: (minutes) => describeMinutes(minutes) })}
      </div>
      <div class="build-hints"><button type="button" data-build="use-estimate">${buildIconSvg("auto")}Work it out for me (${estimate} min)</button></div>
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
  startWheels(infoBody, (wheelId, minutes) => { draft.minutes = minutes; drawTop(); });
}

const closeInfoSheet = () => infoSheet.querySelector(".close-button").click();


// ============================================================
// Taps
// ============================================================

const TAPS = {
  "toggle-types": () => { isTypeStripOpen = !isTypeStripOpen; drawTop(); },
  "pick-type": ({ type }) => (type === CUSTOM_TYPE ? openNewTypeSheet() : pickType(type)),
  "save-type": () => {
    const name = element("builder-new-type-input").value.trim();
    if (!name) return;
    const newType = addCustomActivityType(name, element("builder-new-type-distance").checked);
    closeInfoSheet();
    drawTypeStrip();
    pickType(newType.id);
  },
  time: openTimeSheet,
  "use-estimate": () => { draft.minutes = null; drawTop(); closeInfoSheet(); },
  add: pickExercisesToAdd,
  "start-from": ({ index }) => startFrom(listStartingWorkouts()[Number(index)]),
  "open-exercise": (dataset, button) => openExercise(button.closest("[data-exercise]").dataset.exercise),
  "step-exercise": ({ step }) => stepExercise(Number(step)),
  "toggle-held": toggleHeld,
  "use-last": useLastTime,
  "next-bar": () => { switchToNextBar(); drawHints(); },
  "rest-for-all": () => {
    const { rest_seconds: restSeconds } = findExercise(editedExerciseId).set;
    for (const { set } of draft.exercises) set.rest_seconds = restSeconds;
    newestExerciseIds = [];
    showExercisesChanged();
    drawHints();
  },
  swap: swapExercise,
  superset: toggleSuperset,
  duplicate: duplicateExercise,
  remove: () => { closeInfoSheet(); removeExercise(editedExerciseId); },
  "swim-unit": ({ unit }) => {
    if ((unit === "laps") === isSwimInLaps()) return;
    draft.laps = unit === "laps" ? Math.round(toShownSwim(draft.yards ?? 0) / POOL_LAP_YARDS) : null;
    drawTop();
    drawBody();
  },
  stroke: ({ stroke }) => { draft.stroke = draft.stroke === stroke ? null : stroke; drawBody(); },
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-build]");
  if (!button || !draft) return;
  buzz();
  TAPS[button.dataset.build]?.(button.dataset, button);
});

sheet.addEventListener("input", (event) => {
  if (event.target.id === "builder-activity-input") { draft.activityName = event.target.value; drawTop(); }
});
