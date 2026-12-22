// The workout builder: make, change or copy a saved workout.
//   The top is the workout's name. Under it, one quiet line: its type and how long it takes.
//   A lift is a list of exercises: tap one for its numbers, swipe left to remove it, hold and drag to move it.
//   Anything else (run, ride, swim...) is two wheels: how far and how long.
// Everything happens on a draft. The saved workout only changes when you tap Save.
import { data, saveData, newId, findActivityType, getTrainingLook, rememberExerciseNames } from "./store.js";
import { findMove, findMoveIdForExercise } from "./figures.js";
import { buildIconSvg } from "./icons.js";
import { buildSoftFigureHtml } from "./session-list.js";
import { buildWheelHtml, startWheels, makeSteps, formatClock } from "./wheel-picker.js";
import { findLastTimeSet } from "./lift-hints.js";
import { getSwimUnit, toShownSwim, toStoredSwim } from "./units.js";
import { FIRST_NUMBERS, readDraft, getDraftFields, isLiftDraft, collectDetails, estimateMinutes } from "./workout-draft.js";
import { useExerciseList, addExercises, showExercisesChanged, drawExerciseRows, floatIn, isMotionReduced } from "./exercise-list.js";
import { showDials } from "./distance-dials.js";
import { buildTypeButtonsHtml, markPickedType, askForNewType, CUSTOM_TYPE } from "./type-buttons.js";
import { nameMainMuscles } from "./move-picker.js";
import { openInfoSheet } from "./sheets.js";
import { showToast, hideToast } from "./undo-toast.js";
import { buzz } from "./haptics.js";
import { PLAN_TEMPLATES } from "./plan-templates.js";
import { goToTab, redrawCurrentTab, findFreeWorkoutName, openAddToPlanMenu } from "./app.js";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const sheet = element("builder-sheet");
const nameInput = element("builder-name-input");
const infoSheet = element("info-sheet");
const infoBody = infoSheet.querySelector(".info-sheet-body");

const OWN_WORKOUTS_TO_START_FROM = 3;

let draft = null;          // see makeDraft
let unsavedWorkout = null; // the workout as it was handed over, for one that isn't in your saved workouts yet
let savedWorkoutId = null; // the workout being changed, or null for a new one
let whenSaved = null;      // set when another screen asked for this workout: it hears about the save and nothing else moves
let draftWhenOpened = "";  // to tell if anything changed
let isTypeStripOpen = false;
let exerciseCountBefore = 0;


// ============================================================
// The draft
// ============================================================

// What workout-draft.js describes, plus the name.
// minutes null means "work it out from the sets and rests" for a lift, and "no time" for the rest.
function makeDraft(workout) {
  const newDraft = {
    name: workout?.name ?? "",
    ...readDraft({ activityTypeId: workout?.activityTypeId ?? "lift", minutes: workout?.targetDurationMinutes, details: workout?.targetDetails }),
  };
  if (newDraft.minutes === estimateMinutes(newDraft.exercises)) newDraft.minutes = null; // it was worked out before: keep it that way
  return newDraft;
}

const getFields = () => getDraftFields(draft);
const isLift = () => isLiftDraft(draft);
const getColor = () => getTrainingLook(draft.activityTypeId, draft.name).color;
const isWorthKeeping = () => sheetHasContent() && JSON.stringify(draft) !== draftWhenOpened;
const sheetHasContent = () => Boolean(savedWorkoutId || draft.name.trim() || draft.exercises.length || !isLift());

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
  exerciseCountBefore = draft.exercises.length;
  useExerciseList({ sheet, draft, getColor, drawBody, drawTop: showDraftChanged });
  sheet.hidden = false; // before drawing: a wheel can only turn to its number once it shows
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
  const details = collectDetails(draft);
  if (details.activity_name === "") details.activity_name = name;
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
  element("builder-type-strip").innerHTML = buildTypeButtonsHtml(draft.activityTypeId, "data-build");
}

function drawBuilder() {
  drawTop();
  drawTypeStrip();
  drawBody();
}

function drawBody() {
  const body = element("builder-body");
  if (!isLift()) {
    showDials(body, draft, { whenChanged: drawTop });
    return;
  }
  body.innerHTML = draft.exercises.length ? `<div class="build-list card session-card"></div>` : buildStartHtml();
  drawExerciseRows();
}

// An exercise was added, changed or removed. The first one also folds the types away.
function showDraftChanged() {
  if (draft.exercises.length > exerciseCountBefore) { isTypeStripOpen = false; element("builder-message").textContent = ""; }
  exerciseCountBefore = draft.exercises.length;
  drawTop();
}


// ---------- A blank lift: ready-made ones to start from ----------

// Your own newest lifts first, then the ready-made ones from the plan templates.
function listStartingWorkouts() {
  const ownLifts = data.savedWorkouts.filter((workout) => workout.targetDetails?.exercise_sets?.length).slice(-OWN_WORKOUTS_TO_START_FROM).reverse()
    .map((workout) => ({ workout, isOwn: true }));
  const readyMade = PLAN_TEMPLATES.flatMap((template) => template.workouts).filter((workout) => workout.targetDetails.exercise_sets && !workout.name.endsWith(" B") && !workout.name.endsWith(" C"));
  return [...readyMade.map((workout) => ({ workout, isOwn: false })), ...ownLifts].sort((first, second) => second.isOwn - first.isOwn);
}

function buildStartHtml() {
  return `
    <button type="button" class="builder-first-add" data-exercise-tap="add">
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
  addExercises(sets);
  if (!draft.name.trim()) { draft.name = findFreeWorkoutName(workout.name.replace(/ A$/, "")); nameInput.value = draft.name; }
  showExercisesChanged();
  sheet.scrollTo({ top: 0, behavior: "smooth" });
}


// ---------- Picking a type ----------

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
  markPickedType(sheet, activityTypeId);
  drawBody();
  floatIn([...element("builder-body").children]);
}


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
  "pick-type": ({ type }) => (type === CUSTOM_TYPE ? askForNewType((newType) => { drawTypeStrip(); pickType(newType.id); }) : pickType(type)),
  time: openTimeSheet,
  "use-estimate": () => { draft.minutes = null; drawTop(); closeInfoSheet(); },
  "start-from": ({ index }) => startFrom(listStartingWorkouts()[Number(index)]),
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-build]");
  if (!button || !draft) return;
  buzz();
  TAPS[button.dataset.build]?.(button.dataset, button);
});
