// The log screen: write down a workout you did, or change one you logged before.
//   A blank one asks "What did you do?": today's plan, the types, and your latest workouts to do again.
//   After that it is one page. A lift is a list with a ✓ on every exercise (tap it if you skipped that one),
//   anything else is two wheels. Under it: how it felt and a note.
// Everything happens on a draft; nothing is stored until Save.
import { data, saveData, newId, findActivityType, getTrainingLook, rememberExerciseNames } from "./store.js";
import { findMove, findMoveIdForExercise } from "./figures.js";
import { buildIconSvg } from "./icons.js";
import { buildSoftFigureHtml, buildRingButtonHtml, buildCheckRingHtml, buildInfoRowHtml } from "./session-list.js";
import { buildWheelHtml, startWheels, makeSteps, formatClock } from "./wheel-picker.js";
import { getCentralDate, getTodayCentralDate, toDateTimeLocalValue } from "./dates.js";
import { toStoredSwim } from "./units.js";
import { FIRST_NUMBERS, readDraft, getDraftFields, isLiftDraft, collectDetails, estimateMinutes } from "./workout-draft.js";
import { useExerciseList, drawExerciseRows, floatIn, isMotionReduced } from "./exercise-list.js";
import { showDials } from "./distance-dials.js";
import { buildTypeButtonsHtml, markPickedType, askForNewType, CUSTOM_TYPE } from "./type-buttons.js";
import { nameMainMuscles } from "./move-picker.js";
import { applyGoalTargetsToDetails } from "./plan-goal-screens.js";
import { withGoalLifts, putGoalLiftsFirst } from "./strength-goals.js";
import { refreshCrewsInBackground } from "./crew-screens.js";
import { resetRaceCheckFields, readRaceCheck } from "./race-plan-screens.js";
import { openInfoSheet } from "./sheets.js";
import { showToast, hideToast } from "./undo-toast.js";
import { HAPTIC_TAP_HTML, buzz } from "./haptics.js";
import {
  addLoggedWorkout, applyTodaysSwaps, celebrateSavedChange, describeSavedWorkoutSize, findSavedWorkout, getMoveIdForSavedWorkout, getTodaysPlan,
  getWorkoutTitle, goToTab, listWorkoutNumbers, redrawCurrentTab, rememberLoggedWorkout, takeWeekSnapshot,
} from "./app.js";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const sheet = element("log-sheet");
const infoBody = element("info-sheet").querySelector(".info-sheet-body");
const noteInput = element("log-note-input");

const HOUR = 60 * 60 * 1000;
const BACKFILL_WINDOW_HOURS = 24;       // a missed workout can be added for the last 24 hours only
const PHONE_CLOCK_SLACK = 5 * 60 * 1000; // for phone clocks that run a little fast
const MINUTES_BETWEEN_TIMES = 15;       // on the "When" wheel
const ROWS_TO_REPEAT = 3;
const ACTIVITY_NAMES_TO_TAP = 5;
const FELT_WORDS = ["Rough", "Meh", "Okay", "Good", "Great"];
const FELT_MOUTHS = ["M8 16.5q4-4 8 0", "M8 16q4-2 8 0", "M8 15.5h8", "M8 15q4 2.5 8 0", "M7.5 14.5q4.5 5.5 9 0"];

// What workout-draft.js describes, plus: title (a planned or repeated workout's name), savedWorkoutId, raceSession, goalId,
// editedWorkoutId (changing an old log), performedAt (null = just now), howItFelt (1 to 5) and note.
// An exercise with isSkipped isn't counted as done.
let draft = null;
let draftWhenOpened = "";
let isTypePicked = false;   // a blank one starts by asking what you did
let isTypeListOpen = false;
let isSaving = false;


// ============================================================
// Opening
// ============================================================

// startingWorkout (a saved workout, or anything with the same fields) fills it in; without one it is blank.
// isExactCopy leaves out today's goal numbers and swaps. The rest goes straight into the draft.
export function openLogScreen({ startingWorkout = null, isExactCopy = false, ...extras } = {}) {
  let details = startingWorkout?.targetDetails ?? {};
  if (startingWorkout && !isExactCopy) {
    details = applyGoalTargetsToDetails(applyTodaysSwaps(startingWorkout.id, withGoalLifts(startingWorkout).targetDetails), getTodayCentralDate());
    details.exercise_sets = putGoalLiftsFirst(details.exercise_sets);
  }
  draft = {
    ...readDraft({ activityTypeId: startingWorkout?.activityTypeId ?? "lift", minutes: startingWorkout?.targetDurationMinutes, details }),
    title: startingWorkout?.name ?? "", savedWorkoutId: startingWorkout?.id ?? null, raceSession: null, goalId: null,
    editedWorkoutId: null, performedAt: null, howItFelt: null, note: "", ...extras,
  };
  draftWhenOpened = JSON.stringify(draft);
  isTypePicked = Boolean(startingWorkout);
  resetRaceCheckFields(true); // the recovery taps, while a race plan is on
  showSheet();
}

// A goal or race session: filled with its target.
export function openLogSheetPrefilled({ name, activityTypeId, targetDetails, targetDurationMinutes, raceSession = null, goalId = null, savedWorkoutId = null }) {
  openLogScreen({ startingWorkout: { id: savedWorkoutId, name, activityTypeId, targetDetails, targetDurationMinutes }, raceSession, goalId });
}

const readPastWorkout = (workout) => ({
  id: workout.savedWorkoutId ?? null, name: workout.details?.activity_name ? "" : getWorkoutTitle(workout), activityTypeId: workout.activityTypeId,
  targetDurationMinutes: workout.durationMinutes, targetDetails: structuredClone(workout.details ?? {}),
});

// Do it again: exactly what you did that time, ready to save for now.
export function logWorkoutAgain(workoutId) {
  const pastWorkout = data.workouts.find((workout) => workout.id === workoutId);
  if (!pastWorkout) return;
  const startingWorkout = readPastWorkout(pastWorkout);
  if (!findSavedWorkout(startingWorkout.id)) startingWorkout.id = null; // that saved workout is gone
  openLogScreen({ isExactCopy: true, startingWorkout });
}

// Change an old log, any time later. Saving writes over the same workout (same id, no copy),
// so streaks, goals, records, the race checklist and recaps all re-count from it.
export function openEditWorkoutSheet(workoutId) {
  const pastWorkout = data.workouts.find((workout) => workout.id === workoutId);
  if (!pastWorkout) return;
  openLogScreen({
    isExactCopy: true, startingWorkout: readPastWorkout(pastWorkout), editedWorkoutId: pastWorkout.id,
    performedAt: new Date(pastWorkout.performedAt).getTime(), howItFelt: pastWorkout.howItFelt ?? null, note: pastWorkout.note ?? "",
  });
}

// One tap on ✓: open it filled with the plan (the same start the pencil uses), then save it right away.
// Saving goes the normal way, so streaks, goals, auto-adjust and race check-ins all update.
// If something still needs typing (say an "Other" with no name), the screen just stays open.
export function logAsPlanned(openTheFilledScreen) {
  openTheFilledScreen();
  if (!findWhatIsMissing()) finishSaving({ staysOnThisTab: true });
}

function showSheet() {
  hideToast();
  isSaving = false;
  isTypeListOpen = !isTypePicked;
  noteInput.value = draft.note;
  element("log-message").textContent = "";
  element("log-save-button").innerHTML = draft.editedWorkoutId ? "Save changes" : "Save";
  useExerciseList({ sheet, draft, getColor, drawBody, drawTop, hasRest: false, buildRowEndHtml: buildDidItButtonHtml });
  drawFelt();
  sheet.hidden = false; // before drawing: a wheel can only turn to its number once it shows
  drawPage();
  sheet.scrollTop = 0;
}

// Closing never asks. If you had changed something, one tap brings it all back.
function closeLogScreen() {
  if (sheet.hidden) return;
  const wasChanged = isTypePicked && JSON.stringify(draft) !== draftWhenOpened;
  const [keptDraft, keptStart] = [draft, draftWhenOpened];
  sheet.hidden = true;
  hideToast();
  if (!wasChanged) return;
  showToast("Not saved", {
    buttonLabel: "Keep logging",
    onTap: () => { draft = keptDraft; draftWhenOpened = keptStart; isTypePicked = true; showSheet(); },
  });
}

element("cancel-log-button").addEventListener("click", closeLogScreen);


// ============================================================
// Drawing the page
// ============================================================

const isLift = () => isLiftDraft(draft);
const getColor = () => getTrainingLook(draft.activityTypeId, draft.title).color;

function drawPage() {
  element("log-types").innerHTML = `<div class="type-grid">${buildTypeButtonsHtml(isTypePicked ? draft.activityTypeId : null, "data-log")}</div>`;
  element("log-plan").innerHTML = isTypePicked ? "" : buildTodaysPlanHtml();
  drawTop();
  drawBody();
}

// A planned workout has a name. Otherwise the title asks for what this page wants to know.
function getTitle() {
  if (!isTypePicked) return "What did you do?";
  if (draft.title) return draft.title;
  if (isLift()) return draft.exercises.length ? nameMainMuscles(draft.exercises.map(({ set }) => findMove(findMoveIdForExercise(set.exercise_name)))) : "What did you lift?";
  if (getDraftFields(draft).includes("activity_name")) return draft.activityName.trim() || "What did you do?";
  return getDraftFields(draft).length ? "How far, how long?" : "How long?";
}

// The title, the quiet line under it (type, time, when), and the bar at the bottom.
function drawTop() {
  sheet.classList.toggle("is-asking", !isTypePicked);
  sheet.style.setProperty("--type-color", isTypePicked ? getColor() : "var(--blue)");
  element("log-title").textContent = getTitle();
  element("log-facts").innerHTML = `
    <button type="button" class="builder-fact log-type-fact" data-log="toggle-types" aria-expanded="${isTypeListOpen}">
      <i class="type-dot"></i><span>${escapeHtml(findActivityType(draft.activityTypeId)?.name ?? "Workout")}</span>${buildIconSvg("down")}</button>
    ${isLift() ? `<button type="button" class="builder-fact" data-log="time">${buildIconSvg("clock")}${draft.minutes ? describeMinutes(draft.minutes) : "Add time"}</button>` : ""}
    <button type="button" class="builder-fact" data-log="when">${buildIconSvg("calendar")}${describeWhen(draft.performedAt)}</button>`;
  element("log-facts").hidden = !isTypePicked;
  element("log-types").classList.toggle("is-open", isTypeListOpen);
  element("log-finish").hidden = !isTypePicked;
  element("log-bar").hidden = !isTypePicked;
  element("log-add-button").hidden = !isLift() || !draft.exercises.length;
}

const describeMinutes = (minutes) => (Number.isInteger(minutes) ? `${minutes} min` : formatClock(minutes * 60));

function drawBody() {
  const body = element("log-body");
  if (!isTypePicked) { body.innerHTML = buildRepeatHtml(); return; }
  if (!isLift()) { showDials(body, draft, { whenChanged: drawTop, activityNames: listActivityNames() }); return; }
  body.innerHTML = draft.exercises.length ? `<div class="build-list card session-card"></div>` : buildLiftStartHtml();
  drawExerciseRows();
}

// ---------- The first page: today's plan, the types, and doing one again ----------

// The same workouts Today offers. The ring logs one exactly as planned; the name opens it filled in, to change.
function buildTodaysPlanHtml() {
  const { todaysItems, openListItems } = getTodaysPlan();
  const openItems = [...todaysItems.filter((item) => !item.doneWorkout), ...openListItems].filter((item) => item.logAttributes).slice(0, ROWS_TO_REPEAT);
  if (!openItems.length) return "";
  return `
    <h2 class="list-label">Today's plan</h2>
    <div class="card session-card">${openItems.map((item) => `
      <div class="session-row" style="--type-color:${item.color}">
        <button type="button" class="session-row-main" ${item.logAttributes}>
          ${buildSoftFigureHtml(item.moveId, item.color)}
          <span class="session-row-text"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.detail)}</small></span>
        </button>
        ${buildRingButtonHtml(item)}
      </div>`).join("")}
    </div>`;
}

const listNewestFirst = () => [...data.workouts].sort((first, second) => second.performedAt.localeCompare(first.performedAt));

function buildRepeatHtml() {
  const seenTitles = new Set();
  const latestWorkouts = listNewestFirst().filter((workout) => {
    const title = getWorkoutTitle(workout);
    return !seenTitles.has(title) && seenTitles.add(title);
  }).slice(0, ROWS_TO_REPEAT);
  if (!latestWorkouts.length) return "";
  return `
    <h2 class="list-label">Do one again</h2>
    <div class="card session-card">${latestWorkouts.map((workout) => {
      const { name, color, moveId } = rememberLoggedWorkout(workout);
      return buildInfoRowHtml({ name, color, moveId, detailHtml: escapeHtml(listWorkoutNumbers(workout).join(" · ")), attributes: `type="button" data-log="again" data-id="${workout.id}"` });
    }).join("")}
    </div>`;
}

// What you called an "Other" before, newest first: one tap instead of typing.
const listActivityNames = () => [...new Set(listNewestFirst().map((workout) => workout.details?.activity_name).filter(Boolean))].slice(0, ACTIVITY_NAMES_TO_TAP);

// ---------- A lift ----------

function buildLiftStartHtml() {
  const lastDone = (savedWorkout) => data.workouts.reduce((latest, workout) => (workout.savedWorkoutId === savedWorkout.id && workout.performedAt > latest ? workout.performedAt : latest), "");
  const ownLifts = data.savedWorkouts.filter((savedWorkout) => savedWorkout.targetDetails?.exercise_sets?.length)
    .sort((first, second) => lastDone(second).localeCompare(lastDone(first))).slice(0, ROWS_TO_REPEAT + 1);
  return `
    <button type="button" class="builder-first-add" data-exercise-tap="add">
      <span>${buildIconSvg("plus")}</span><strong>Add exercises</strong>
    </button>
    ${ownLifts.length ? `<h2 class="list-label">Or one of yours</h2>
    <div class="card session-card">${ownLifts.map((savedWorkout) => buildInfoRowHtml({
      name: savedWorkout.name, color: getTrainingLook("lift", savedWorkout.name).color, moveId: getMoveIdForSavedWorkout(savedWorkout),
      detailHtml: escapeHtml(describeSavedWorkoutSize(savedWorkout)), attributes: `type="button" data-log="start-saved" data-id="${savedWorkout.id}"`,
    })).join("")}</div>` : ""}`;
}

// The ✓ at the end of an exercise starts filled. Tap it if you skipped that one.
function buildDidItButtonHtml({ set, isSkipped }) {
  return `<button type="button" class="ring-button" data-log="toggle-skipped" aria-pressed="${!isSkipped}" aria-label="Did ${escapeHtml(set.exercise_name)}">${buildCheckRingHtml(isSkipped ? 0 : 1)}${HAPTIC_TAP_HTML}</button>`;
}

function toggleSkipped(dataset, button) {
  const row = button.closest("[data-exercise]");
  const exercise = draft.exercises.find(({ id }) => id === row.dataset.exercise);
  exercise.isSkipped = !exercise.isSkipped;
  row.classList.toggle("is-skipped", exercise.isSkipped);
  button.outerHTML = buildDidItButtonHtml(exercise);
  row.querySelector(".ring-button").classList.add("just-tapped");
}

function openTimeSheet() {
  const estimate = estimateMinutes(draft.exercises.filter((exercise) => !exercise.isSkipped));
  draft.minutes ||= estimate ?? 45;
  drawTop();
  openInfoSheet("How long", `
    <div class="exercise-editor" style="--type-color:${getColor()}">
      <div class="wheels">
        ${buildWheelHtml({ id: "minutes", label: "minutes", values: [null, ...makeSteps(1, 90, 1), ...makeSteps(95, 300, 5)], value: draft.minutes, format: describeMinutes })}
      </div>
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
  startWheels(infoBody, (wheelId, minutes) => { draft.minutes = minutes; drawTop(); });
}

// ---------- Picking a type ----------

// A new one that isn't a lift starts at what you did last time, so the wheels are already close.
function pickType(activityTypeId) {
  const isNewType = !isTypePicked || activityTypeId !== draft.activityTypeId;
  isTypePicked = true;
  isTypeListOpen = false;
  if (isNewType) {
    draft.activityTypeId = activityTypeId;
    if (!draft.editedWorkoutId) fillWithLastTime();
  }
  element("log-plan").innerHTML = "";
  markPickedType(sheet, activityTypeId);
  drawTop();
  if (!isNewType) return;
  drawBody();
  floatIn([...element("log-body").children, element("log-finish")]);
  sheet.scrollTo({ top: 0, behavior: isMotionReduced() ? "auto" : "smooth" });
}

function fillWithLastTime() {
  if (isLift()) { draft.minutes = null; return; }
  const lastWorkout = listNewestFirst().find((workout) => workout.activityTypeId === draft.activityTypeId);
  const firstNumbers = FIRST_NUMBERS[draft.activityTypeId] ?? { distance: null, minutes: 30 };
  const lastTime = lastWorkout && readDraft({ activityTypeId: draft.activityTypeId, details: lastWorkout.details });
  draft.minutes = Math.round(lastWorkout?.durationMinutes ?? firstNumbers.minutes) || null;
  draft.miles = lastTime?.miles ?? firstNumbers.distance;
  draft.yards = lastTime?.yards ?? toStoredSwim(firstNumbers.distance ?? 0);
  draft.laps = lastTime?.laps ?? null;
  draft.stroke = lastTime?.stroke ?? null;
}


// ============================================================
// When, how it felt, and a note
// ============================================================

// In the phone's own time, like the wheel and the date box.
function describeWhen(performedAt) {
  if (!performedAt) return "Just now";
  const timeText = new Date(performedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const daysAgo = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(performedAt).setHours(12, 0, 0, 0)) / (24 * HOUR));
  if (daysAgo <= 1) return daysAgo === 1 ? `Yesterday ${timeText}` : timeText;
  return `${new Date(performedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${timeText}`;
}

// A new one: a wheel that goes back a day. An old one: the phone's own date picker, any day back.
function openWhenSheet() {
  const isEditing = Boolean(draft.editedWorkoutId);
  const pickerHtml = isEditing
    ? `<input id="log-when-input" type="datetime-local" aria-label="When" max="${toDateTimeLocalValue(new Date())}" value="${toDateTimeLocalValue(new Date(draft.performedAt))}">`
    : `<div class="wheels">${buildWheelHtml({ id: "when", label: "when", canType: false, values: listTimesToPick(), value: draft.performedAt ?? 0, format: describeWhen })}</div>`;
  openInfoSheet("When", `
    <div class="exercise-editor" style="--type-color:${getColor()}">
      ${pickerHtml}
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
  if (!isEditing) startWheels(infoBody, (wheelId, time) => { draft.performedAt = time || null; drawTop(); });
}

// 0 (just now), then every quarter of an hour back to yesterday, newest first.
function listTimesToPick() {
  const step = MINUTES_BETWEEN_TIMES * 60 * 1000;
  const newest = Math.floor((Date.now() - step / 3) / step) * step;
  const times = Array.from({ length: BACKFILL_WINDOW_HOURS * (60 / MINUTES_BETWEEN_TIMES) - 1 }, (unused, index) => newest - index * step);
  if (draft.performedAt && !times.includes(draft.performedAt)) times.push(draft.performedAt);
  return [0, ...times.sort((first, second) => second - first)];
}

infoBody.addEventListener("input", (event) => {
  if (event.target.id !== "log-when-input" || !event.target.value) return;
  draft.performedAt = new Date(event.target.value).getTime();
  drawTop();
});

function drawFelt() {
  element("log-felt").innerHTML = FELT_WORDS.map((word, index) => `
    <button type="button" data-felt="${index + 1}" class="${draft.howItFelt === index + 1 ? "is-picked" : ""}" aria-pressed="${draft.howItFelt === index + 1}" aria-label="${word}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9v1.2M15 9v1.2"/><path d="${FELT_MOUTHS[index]}"/></svg>
    </button>`).join("");
  showFelt(draft.howItFelt);
}

function showFelt(howItFelt) {
  draft.howItFelt = howItFelt;
  for (const face of element("log-felt").children) {
    const isPicked = Number(face.dataset.felt) === howItFelt;
    face.classList.toggle("is-picked", isPicked);
    face.setAttribute("aria-pressed", isPicked);
  }
  element("log-felt-word").textContent = FELT_WORDS[howItFelt - 1] ?? "How did it feel?";
}

// Tap a face, or slide a finger across them. Tapping the picked one again clears it.
let feltWhenPressed = null;
element("log-felt").addEventListener("pointerdown", () => { feltWhenPressed = draft.howItFelt; });
element("log-felt").addEventListener("pointermove", (event) => {
  if (event.buttons === 0) return;
  const face = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-felt]");
  if (!face || Number(face.dataset.felt) === draft.howItFelt || face.contains(event.target)) return;
  buzz();
  showFelt(Number(face.dataset.felt));
});
element("log-felt").addEventListener("click", (event) => {
  const face = event.target.closest("[data-felt]");
  if (!face) return;
  const felt = Number(face.dataset.felt);
  buzz();
  showFelt(felt === feltWhenPressed && felt === draft.howItFelt ? null : felt);
});

noteInput.addEventListener("input", () => { draft.note = noteInput.value; });
noteInput.addEventListener("keydown", (event) => { if (event.key === "Enter") noteInput.blur(); });


// ============================================================
// Saving
// ============================================================

// What stops it from being saved, in words, or null.
function findWhatIsMissing() {
  if (getDraftFields(draft).includes("activity_name") && !draft.activityName.trim()) return "Say what you did first";
  const { performedAt } = draft;
  if (performedAt && performedAt > Date.now() + PHONE_CLOCK_SLACK) return "Pick a time that has already happened";
  if (performedAt && !draft.editedWorkoutId && performedAt < Date.now() - BACKFILL_WINDOW_HOURS * HOUR) return `Workouts can only be logged for the last ${BACKFILL_WINDOW_HOURS} hours`;
  return null;
}

async function save() {
  if (isSaving) return;
  const saveButton = element("log-save-button");
  document.activeElement?.blur?.();
  const missingText = findWhatIsMissing();
  element("log-message").textContent = missingText ?? "";
  if (missingText) {
    if (!isMotionReduced()) saveButton.animate({ transform: ["none", "translateX(-7px)", "translateX(6px)", "translateX(-3px)", "none"] }, { duration: 320 });
    return;
  }
  isSaving = true;
  buzz(12);
  if (!isMotionReduced()) {
    saveButton.innerHTML = `<svg class="save-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.5 4.5 8.5-9.5"/></svg>`;
    const slideAway = sheet.animate([{ transform: "none" }, { transform: "translateY(100%)" }], { duration: 280, delay: 260, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
    await slideAway.finished;
    finishSaving();
    slideAway.cancel();
  } else finishSaving();
}

// A one-tap ✓ stays on the tab you were on; a workout you logged by hand shows up in History.
function finishSaving({ staysOnThisTab = false } = {}) {
  isSaving = false;
  const details = collectDetails(draft, draft.exercises.filter((exercise) => !exercise.isSkipped));
  const skippedExerciseNames = draft.exercises.filter((exercise) => exercise.isSkipped).map(({ set }) => set.exercise_name);
  rememberExerciseNames((details.exercise_sets ?? []).map((exerciseSet) => exerciseSet.exercise_name));
  const raceCheck = readRaceCheck();
  const editedWorkout = data.workouts.find((workout) => workout.id === draft.editedWorkoutId);
  const fields = {
    activityTypeId: draft.activityTypeId,
    performedAt: new Date(draft.performedAt ?? Date.now()).toISOString(),
    durationMinutes: draft.minutes || null, howItFelt: draft.howItFelt, note: draft.note.trim() || null, details,
    ...(raceCheck && { raceCheck }),
    ...(skippedExerciseNames.length && isLift() && { skippedExerciseNames }), // a skipped goal lift counts as a miss
  };

  if (draft.editedWorkoutId) {
    sheet.hidden = true;
    if (!editedWorkout) return; // deleted in the meantime
    // Plan goals moved once, when it was first logged; they don't move again. Any day in the past is fine here.
    const progressBefore = takeWeekSnapshot();
    Object.assign(editedWorkout, fields);
    saveData();
    redrawCurrentTab();
    celebrateSavedChange(progressBefore);
    refreshCrewsInBackground();
    return;
  }

  addLoggedWorkout({
    id: newId(), ...fields, savedWorkoutId: draft.savedWorkoutId,
    ...(draft.raceSession && { raceSession: draft.raceSession }),
    ...(draft.goalId && { goalSessionGoalId: draft.goalId }),
  }, () => {
    sheet.hidden = true;
    if (staysOnThisTab) redrawCurrentTab(); else goToTab("progress", "history");
  });
}

element("log-save-button").addEventListener("click", save);


// ============================================================
// Taps
// ============================================================

const TAPS = {
  "toggle-types": () => { isTypeListOpen = !isTypeListOpen; drawTop(); },
  "pick-type": ({ type }) => (type === CUSTOM_TYPE ? askForNewType((newType) => { drawPage(); pickType(newType.id); }) : pickType(type)),
  again: ({ id }) => { logWorkoutAgain(id); floatInPage(); },
  "start-saved": ({ id }) => { openLogScreen({ startingWorkout: findSavedWorkout(id) }); floatInPage(); },
  "toggle-skipped": toggleSkipped,
  time: openTimeSheet,
  when: openWhenSheet,
};

const floatInPage = () => floatIn([element("log-facts"), ...element("log-body").children, element("log-finish")]);

// A workout from today's plan opens on this same page, through the button's own handler.
element("log-plan").addEventListener("click", () => setTimeout(() => { if (isTypePicked && !sheet.hidden) floatInPage(); }));

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-log]");
  if (!button || !draft) return;
  buzz();
  TAPS[button.dataset.log]?.(button.dataset, button);
});
