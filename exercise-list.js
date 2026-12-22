// The list of exercises in a lift, and the page that opens for one of them. The workout builder and the log screen share it.
//   Tap a row for its numbers (wheels), swipe left to remove it, hold and drag to move it.
//   Dropped between two exercises done back to back, it joins them.
// The screen that shows says so with useExerciseList; from then on everything here changes that screen's draft.
import { newId } from "./store.js";
import { findMove, findMoveIdForExercise, buildFigureSvg } from "./figures.js";
import { buildIconSvg, buildActionRowHtml } from "./icons.js";
import { buildSoftFigureHtml } from "./session-list.js";
import { buildWheelHtml, startWheels, setWheel, makeSteps, formatClock } from "./wheel-picker.js";
import { findLastTimeSet, describeLastTime, describePlates, switchToNextBar } from "./lift-hints.js";
import { isMetricWeight, getWeightUnit, toShownWeight, toStoredWeight } from "./units.js";
import { cleanSupersets, getSupersetClasses } from "./supersets.js";
import { getSetList, putSetList, startSetList } from "./set-by-set.js";
import { makeSet, copySetNumbers } from "./workout-draft.js";
import { openMovePicker } from "./move-picker.js";
import { openInfoSheet } from "./sheets.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { showToast } from "./undo-toast.js";
import { buzz } from "./haptics.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = document.getElementById("info-sheet");
const infoBody = infoSheet.querySelector(".info-sheet-body");
export const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const SMOOTH = "cubic-bezier(0.22, 1, 0.36, 1)";
const GRIP_HTML = `<span class="line-grip" aria-hidden="true"><i></i><i></i></span>`;

let screen = null;          // see useExerciseList
let draft = null;           // the draft of that screen (workout-draft.js)
let editedExerciseId = null;
let pickedSetIndex = 0;     // set by set: the one the wheels are changing
let newestExerciseIds = []; // just added: they float in when the list shows

// sheet: the popup the list is in (it has a .build-list once there are exercises).
// drawBody draws that popup's middle again, drawTop only its name and facts.
// buildRowEndHtml: what sits at the end of a row (a grip when left out). hasRest: a rest wheel on the exercise page.
export function useExerciseList({ sheet, draft: draftOfScreen, getColor, drawBody, drawTop, buildRowEndHtml = () => GRIP_HTML, hasRest = true }) {
  screen = { sheet, getColor, drawBody, drawTop, buildRowEndHtml, hasRest };
  draft = draftOfScreen;
  newestExerciseIds = [];
}

const findExercise = (exerciseId) => draft.exercises.find((exercise) => exercise.id === exerciseId);
const findList = () => screen.sheet.querySelector(".build-list");

// Cards and rows float up into place, one after another.
export function floatIn(parts, { delayEach = 45 } = {}) {
  if (isMotionReduced()) return;
  parts.forEach((part, index) => part.animate(
    [{ opacity: 0, transform: "translateY(18px) scale(0.97)" }, { opacity: 1, transform: "none" }],
    { duration: 420, delay: index * delayEach, easing: SMOOTH, fill: "backwards" },
  ));
}


// ============================================================
// The list
// ============================================================

// "4 × 6 · 155 lb · 1:30 rest"
function describeSetHtml(set) {
  const [setsAndReps, ...others] = describeLastTime(set).split(" · ");
  const restText = set.rest_seconds ? `${formatClock(set.rest_seconds)} rest` : "";
  return [setsAndReps && `<b>${escapeHtml(setsAndReps)}</b>`, ...others.map(escapeHtml), restText, set.exercise_note && escapeHtml(set.exercise_note)].filter(Boolean).join(" · ") || "Tap to set";
}

function buildExerciseRowHtml(exercise) {
  const { id, set, isSkipped } = exercise;
  return `
    <div class="session-row build-row ${isSkipped ? "is-skipped" : ""}" data-row-id="build:${id}" data-exercise="${id}">
      <button type="button" class="session-row-main" data-exercise-tap="open-exercise">
        ${buildSoftFigureHtml(findMoveIdForExercise(set.exercise_name), "var(--type-color)")}
        <span class="session-row-text"><strong>${escapeHtml(set.exercise_name)}</strong><small>${describeSetHtml(set)}</small></span>
      </button>
      ${screen.buildRowEndHtml(exercise)}
    </div>`;
}

const listRows = () => [...screen.sheet.querySelectorAll(".build-row")];

// Draws the rows again. Rows that were already there glide to their new spot; new ones float in.
export function drawExerciseRows() {
  const list = findList();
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

export function showExercisesChanged() {
  if (!draft.exercises.length || !findList()) screen.drawBody(); else drawExerciseRows();
  screen.drawTop();
}

// A dragged row was let go: the order on screen is the new order. Dropped inside a superset, it joins it.
document.addEventListener("lines-reordered", (event) => {
  draft.exercises = listRows().map((row) => findExercise(row.dataset.exercise));
  const droppedIndex = draft.exercises.findIndex(({ id }) => id === event.target.dataset.exercise);
  const groupAbove = draft.exercises[droppedIndex - 1]?.set.superset_id;
  if (groupAbove && groupAbove === draft.exercises[droppedIndex + 1]?.set.superset_id) draft.exercises[droppedIndex].set.superset_id = groupAbove;
  markSupersets();
  screen.drawTop();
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


export function addExercises(sets, atIndex = draft.exercises.length) {
  const newExercises = sets.map((set) => ({ id: newId(), set }));
  draft.exercises.splice(atIndex, 0, ...newExercises);
  newestExerciseIds = newExercises.map(({ id }) => id);
  return newestExerciseIds;
}

// The picker stays open so you can tap several. They float into the list once you're back.
function pickExercisesToAdd() {
  const pickedIds = [];
  openMovePicker(({ name }) => {
    pickedIds.push(...addExercises([makeSet(name)]));
    showExercisesChanged();
  }, {
    title: "Add exercises", isMultiPick: true,
    whenClosed: () => {
      if (!pickedIds.length) return;
      const newRows = listRows().filter((row) => pickedIds.includes(row.dataset.exercise));
      newRows.at(-1)?.scrollIntoView({ block: "nearest", behavior: isMotionReduced() ? "auto" : "smooth" });
      floatIn(newRows, { delayEach: 60 });
    },
  });
}

// ============================================================
// One exercise: wheels for its numbers, then a note and what you can do with it
// ============================================================

const WEIGHT_STEPS = () => (isMetricWeight() ? makeSteps(2.5, 300, 2.5) : makeSteps(5, 700, 5));

function openExercise(exerciseId, slideFrom = 0) {
  editedExerciseId = exerciseId;
  pickedSetIndex = 0;
  const { set } = findExercise(exerciseId);
  const shownSet = getSetList(set)?.[0] ?? set;
  const index = draft.exercises.findIndex(({ id }) => id === exerciseId);
  const isHeld = set.seconds_per_set != null;
  const isInSuperset = Boolean(set.superset_id);
  const arrowHtml = (step, label, iconName) => `<button type="button" class="build-arrow" data-exercise-tap="step-exercise" data-step="${step}" aria-label="${label}" ${draft.exercises[index + step] ? "" : "disabled"}>${buildIconSvg(iconName)}</button>`;

  openInfoSheet(set.exercise_name, `
    <div class="exercise-editor" style="--type-color:${screen.getColor()}">
      <div class="build-hero">
        ${arrowHtml(-1, "Exercise before", "left")}
        <div class="session-sheet-figure">${buildFigureSvg(findMoveIdForExercise(set.exercise_name))}</div>
        ${arrowHtml(1, "Next exercise", "right")}
      </div>
      <div class="set-chips"></div>
      <div class="wheel-labels">
        <span>sets</span>
        <button type="button" data-exercise-tap="toggle-held" aria-label="Count ${isHeld ? "reps" : "time"} instead">${isHeld ? "time" : "reps"}${buildIconSvg("swap")}</button>
        <span>${getWeightUnit()}</span>${screen.hasRest ? "<span>rest</span>" : ""}
      </div>
      <div class="wheels">
        ${buildWheelHtml({ id: "sets", label: "sets", values: [null, ...makeSteps(1, 15, 1)], value: set.sets })}
        ${isHeld ? buildWheelHtml({ id: "held", label: "time per set", isClock: true, values: [null, ...makeSteps(5, 300, 5)], value: shownSet.seconds_per_set || null, format: formatClock })
          : buildWheelHtml({ id: "reps", label: "reps", values: [null, ...makeSteps(1, 50, 1)], value: shownSet.reps })}
        ${buildWheelHtml({ id: "weight", label: "weight", values: [null, ...WEIGHT_STEPS()], value: shownSet.weight_lbs == null ? null : toShownWeight(shownSet.weight_lbs) })}
        ${!screen.hasRest ? "" : buildWheelHtml({ id: "rest", label: "rest", isClock: true, values: [null, ...makeSteps(15, 300, 15)], value: set.rest_seconds ?? null, format: formatClock })}
      </div>
      <div class="build-hints"></div>
      <input id="build-note-input" type="text" maxlength="100" placeholder="Add a note" value="${escapeHtml(set.exercise_note)}">
      ${isInSuperset ? `<p class="build-superset-line">Back to back with ${escapeHtml(listPartners(exerciseId).join(" and "))}</p>` : ""}
      ${buildActionRowHtml([
        { icon: "swap", label: "Swap", attributes: `data-exercise-tap="swap"` },
        { icon: "link", label: isInSuperset ? "Split" : "Superset", attributes: `data-exercise-tap="superset"` },
        { icon: "duplicate", label: "Duplicate", attributes: `data-exercise-tap="duplicate"` },
        { icon: "trash", label: "Remove", isDanger: true, attributes: `data-exercise-tap="remove"` },
      ])}
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
  startWheels(infoBody, changeSetNumber);
  drawSetChips();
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
  const setList = getSetList(set);
  if (setList && wheelId !== "rest") changeSetList(set, setList, wheelId, value);
  else changeNumber(set, wheelId, value);
  drawSetChips();
  drawHints();
  redrawEditedRow();
}

function changeNumber(set, wheelId, value) {
  if (wheelId === "sets") set.sets = value;
  if (wheelId === "reps") set.reps = value;
  if (wheelId === "held") set.seconds_per_set = value ?? 0; // 0 keeps it a timed one while the wheel shows –
  // The same number again changes nothing, so kilos never drift by a rounding.
  if (wheelId === "weight" && !(value != null && set.weight_lbs != null && value === toShownWeight(set.weight_lbs))) set.weight_lbs = value == null ? null : toStoredWeight(value);
  if (wheelId === "rest") { if (value == null) delete set.rest_seconds; else set.rest_seconds = value; }
}

// ---------- Set by set: a chip for each set, and the wheels change the picked one ----------

function changeSetList(set, setList, wheelId, value) {
  let newList = setList.map((each) => ({ ...each }));
  if (wheelId === "sets") {
    const setCount = Math.max(value ?? 1, 1);
    newList = Array.from({ length: setCount }, (unused, index) => newList[index] ?? { ...newList.at(-1) });
    pickedSetIndex = Math.min(pickedSetIndex, setCount - 1);
  } else changeNumber(newList[pickedSetIndex], wheelId, value);
  putSetList(set, newList);
  if (wheelId === "sets") spinToPickedSet();
}

function drawSetChips() {
  const setList = getSetList(findExercise(editedExerciseId).set);
  const strip = infoBody.querySelector(".set-chips");
  strip.classList.toggle("is-open", Boolean(setList));
  if (!setList) return;
  strip.innerHTML = setList.map((each, index) => `
    <button type="button" class="${index === pickedSetIndex ? "is-picked" : ""}" data-exercise-tap="pick-set" data-index="${index}" aria-label="Set ${index + 1}">
      <small>${index + 1}</small><b>${each.seconds_per_set == null ? each.reps ?? "–" : formatClock(each.seconds_per_set)}</b>${each.weight_lbs ? `<small>${toShownWeight(each.weight_lbs)}</small>` : ""}
    </button>`).join("");
}

function spinToPickedSet() {
  const { reps, seconds_per_set: seconds, weight_lbs: weight } = getSetList(findExercise(editedExerciseId).set)[pickedSetIndex];
  setWheel(infoBody, seconds == null ? "reps" : "held", (seconds == null ? reps : seconds || null) ?? null);
  setWheel(infoBody, "weight", weight == null ? null : toShownWeight(weight));
}

function pickSet(index) {
  pickedSetIndex = index;
  spinToPickedSet();
  drawSetChips();
  infoBody.querySelector(".set-chips .is-picked").scrollIntoView({ block: "nearest", inline: "center", behavior: isMotionReduced() ? "auto" : "smooth" });
}

function toggleSetBySet() {
  const { set } = findExercise(editedExerciseId);
  const setList = getSetList(set);
  if (setList) {
    delete set.set_list;
    Object.assign(set, setList[pickedSetIndex]); // the picked set's numbers now count for all of them
  } else startSetList(set);
  pickedSetIndex = 0;
  drawSetChips();
  drawHints();
  redrawEditedRow();
}

// Only the one row's text changes while a wheel spins.
function redrawEditedRow() {
  const row = screen.sheet.querySelector(`[data-exercise="${editedExerciseId}"]`);
  if (row) row.querySelector("small").innerHTML = describeSetHtml(findExercise(editedExerciseId).set);
  screen.drawTop();
}

// Under the wheels, only when they help: last time's numbers, the plates to load, the same rest for all.
function drawHints() {
  const { set } = findExercise(editedExerciseId);
  const lastSet = findLastTimeSet(set.exercise_name);
  const lastText = lastSet ? describeLastTime(lastSet) : "";
  const setList = getSetList(set);
  const weight = (setList?.[pickedSetIndex] ?? set).weight_lbs;
  const platesText = isBarbellExercise(set.exercise_name) && weight ? describePlates(toShownWeight(weight)) : "";
  const canCopyRest = screen.hasRest && set.rest_seconds && draft.exercises.some((exercise) => exercise.set.rest_seconds !== set.rest_seconds);
  infoBody.querySelector(".build-hints").innerHTML = `
    ${lastText && lastText !== describeLastTime(set) ? `<button type="button" data-exercise-tap="use-last">${buildIconSvg("undo")}Last ${escapeHtml(lastText)}</button>` : ""}
    ${platesText ? `<button type="button" class="is-quiet" data-exercise-tap="next-bar" aria-label="Plates per side. Tap to change the bar">${platesText}</button>` : ""}
    ${setList || set.sets > 1 ? `<button type="button" data-exercise-tap="set-by-set">${setList ? "Same for all" : "Set by set"}</button>` : ""}
    ${canCopyRest ? `<button type="button" data-exercise-tap="rest-for-all">${formatClock(set.rest_seconds)} rest for all</button>` : ""}`;
}

const isBarbellExercise = (exerciseName) => findMove(findMoveIdForExercise(exerciseName))?.gear === "plate";

function useLastTime() {
  const { set } = findExercise(editedExerciseId);
  const lastSet = findLastTimeSet(set.exercise_name);
  const isKindSame = (lastSet.seconds_per_set != null) === (set.seconds_per_set != null);
  if (!isKindSame || getSetList(set) || getSetList(lastSet)) {
    delete set.seconds_per_set;
    delete set.set_list;
    Object.assign(set, copySetNumbers(lastSet));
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
  delete set.set_list;
  if (set.seconds_per_set != null) { delete set.seconds_per_set; set.reps = 10; } else { set.seconds_per_set = 30; set.reps = null; }
  redrawEditedRow();
  openExercise(editedExerciseId);
}

// ⇄ Swap: exercises that work the same muscles, best match first. Sets and reps stay; the weight is last time's.
function swapExercise() {
  const { set } = findExercise(editedExerciseId);
  openMovePicker(({ name }) => {
    set.exercise_name = name;
    delete set.set_list;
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
  addExercises([{ ...draft.exercises[index].set }], index + 1);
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


// ============================================================
// Taps
// ============================================================

const closeInfoSheet = () => infoSheet.querySelector(".close-button").click();

const TAPS = {
  add: pickExercisesToAdd,
  "open-exercise": (dataset, button) => openExercise(button.closest("[data-exercise]").dataset.exercise),
  "step-exercise": ({ step }) => stepExercise(Number(step)),
  "toggle-held": toggleHeld,
  "set-by-set": toggleSetBySet,
  "pick-set": ({ index }) => pickSet(Number(index)),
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
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-exercise-tap]");
  if (!button || !draft) return;
  buzz();
  TAPS[button.dataset.exerciseTap]?.(button.dataset, button);
});
