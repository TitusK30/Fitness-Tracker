// The goal builder: make a goal, or change one.
//   A blank one asks "What's the goal?": the types, and three ideas worked out from your own logs.
//   After that it is one page: a climb from now to the goal, and number wheels that spell the goal out.
//     A lift is weight, reps and sets. A run or ride is distance, time and pace. A swim is distance and time.
//     Anything else is days a week or minutes.
//   Under it, one quiet line each: checkpoints, its group, and putting it on your plan.
// Everything happens on a draft; nothing is stored until Save. What the wheels mean is in goal-forms.js,
// all goal math is in goals.js and plan-progression.js.
import { data, saveData, newId, findActivityType, isSwimType, getAllExerciseNames, POOL_LAP_YARDS } from "./store.js";
import { getTodayCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { findMoveIdForExercise } from "./figures.js";
import {
  describeGoalDistance, YARDS_PER_MILE, RACE_DISTANCES, findGoalKind, getGoalColor, getGoalUnit, getGoalUnitLabel, getGoalSubjectName, getSwimGoalUnit, measureGoal, measureGoalStart,
  hasStartingPoint, findStartFromLogs, findStartFromRacePlan, getGoalStart, getGoalProgress, formatGoalValue, formatMinutesAsClock,
  findGoalCondition, getConditionsForGoal, toShownGoalValue, toStoredGoalValue, isSameExercise,
} from "./goals.js";
import {
  isLiftGoal, isDistanceGoal, readLift, changeLift, makeLiftFields, canBeBodyweight, readDistance, changeDistance, makeDistanceFields, suggestMinutes, suggestTarget,
} from "./goal-forms.js";
import { getRaceTarget, stretchStartTime } from "./race-goals.js";
import { getWeightUnit, isMetricWeight, toShownWeight, toStoredWeight, formatWeight, isMetricSwim, toShownSwim, toStoredSwim } from "./units.js";
import {
  spreadDaysOverWeek, makeStartingNextValue, stretchPlanToDate, isRampGoal, replanFromNewStart, checkGoalRealism, buildSessionTargets, describeSessionTarget, isAnyDayGoal, isInStrengthWorkout, isInRacePlan, describeGoalDays,
} from "./plan-progression.js";
import { buildSlideTabsHtml, placeSlide, pickSlideTab, buildTrainingDaysHtml, showTrainingDays, switchTrainingMode, tapTrainingCircle } from "./training-days.js";
import { buildClimbHtml, placeOnClimb } from "./goal-climb.js";
import { buildWheelHtml, startWheels, setWheel, makeSteps } from "./wheel-picker.js";
import { buildTypeButtonsHtml, markPickedType, askForNewType, CUSTOM_TYPE } from "./type-buttons.js";
import { floatIn, isMotionReduced } from "./exercise-list.js";
import { openMovePicker } from "./move-picker.js";
import { buildInfoRowHtml } from "./session-list.js";
import { buildIconSvg } from "./icons.js";
import { openInfoSheet } from "./sheets.js";
import { openActionMenu } from "./action-menu.js";
import { deleteWithUndo } from "./trash.js";
import { getGoalGroup, getGroupIdOfGoal, listGroupIds, splitIntoGroups, saveGoalGroup, rememberGroups, keepGroupOpen } from "./goal-groups.js";
import { askForGroupName, openGroupSheet } from "./goal-group-sheet.js";
import { showToast, hideToast } from "./undo-toast.js";
import { buzz } from "./haptics.js";
import { describeGoalTarget, getGoalMoveId, formatShortDate } from "./goal-screens.js";
import { redrawCurrentTab, goToTab, celebrateSavedChange, takeWeekSnapshot } from "./app.js";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const sheet = element("goal-sheet");
const infoBody = element("info-sheet").querySelector(".info-sheet-body");

const LIFT_SUBJECT_ID = "lift";
const OTHER_KIND_IDS = ["showup", "time"]; // for types without weights or miles: basketball, yoga, any workout
const ANY_TYPE = { id: "any", name: "Any", color: "#5b6b78", moveId: "jumpingjack" };
export const DEFAULT_DAYS_TO_GOAL = 56;
const MOST_WEEKS_AWAY = 104;
const MOST_CHECKPOINTS = 5;
const EXERCISES_TO_TAP = 5;
const IDEAS_TO_SHOW = 3;
const USUAL_TIMES_A_WEEK = 3;
const SCOPE_LABELS = { one: "In one go", total: "Added up", week: "Every week" };

// A goal (see goals.js) plus a few things only this screen needs: subjectId (the picked type),
// pickedExerciseName, isOnPlan, newGroupName (a group to make when you save), and weekdays and timesPerWeek (when you train for it, see training-days.js).
let draft = null;
let draftWhenOpened = "";
let goalBeingEditedId = null;
let isOpenedFromPlan = false;
let isTypeListOpen = false;
let isMovingWheelItself = false; // the screen turned a wheel, not you
let paceToKeep = null;           // while you turn the distance, the pace stays and the time follows


// ============================================================
// The draft
// ============================================================

const findGoal = (goalId) => (data.goals ?? []).find((goal) => goal.id === goalId);
const isClock = () => draft.kind === "faster";
const isDaysPerWeek = () => draft.kind === "showup" && draft.scope === "week";
const needsExercise = () => isLiftGoal(draft) && !draft.exerciseName;
const isReady = () => Boolean(draft.subjectId) && !needsExercise();
const isSwim = () => isSwimType(draft.activityTypeId);
const daysFromToday = (days) => addDaysToDate(getTodayCentralDate(), days);

function makeDraft(goalToEdit, isForPlan, groupId) {
  const newDraft = goalToEdit ? structuredClone(goalToEdit) : {
    kind: null, scope: "one", exerciseName: null, activityTypeId: "any",
    target: null, distanceMiles: 3.1, perWeek: 3, swimUnit: "yd",
    deadlineDate: daysFromToday(DEFAULT_DAYS_TO_GOAL), checkpointCount: 3, conditions: [], groupId,
  };
  newDraft.conditions ??= [];
  // Only an older swim distance goal stays in laps; anything else that turns into a swim goal uses yards.
  if (!(newDraft.kind === "farther" && isSwimType(newDraft.activityTypeId))) newDraft.swimUnit ??= "yd";
  newDraft.subjectId = goalToEdit ? findSubjectIdOfGoal(goalToEdit) : null;
  newDraft.pickedExerciseName = newDraft.exerciseName;
  newDraft.isOnPlan = isForPlan || Boolean(goalToEdit?.planning);
  newDraft.weekdays = goalToEdit?.planning?.weekdays ?? spreadDaysOverWeek(USUAL_TIMES_A_WEEK);
  newDraft.timesPerWeek = goalToEdit?.planning ? goalToEdit.planning.timesPerWeek ?? null : USUAL_TIMES_A_WEEK;
  if (newDraft.isOnPlan) newDraft.deadlineDate ??= daysFromToday(DEFAULT_DAYS_TO_GOAL);
  if (goalToEdit) newDraft.startValue = getGoalStart(goalToEdit);
  return newDraft;
}

// An older goal opens on the type it belongs to: a lift goal on Lift, a run goal on Run.
function findSubjectIdOfGoal(goal) {
  if (isLiftGoal(goal) || goal.exerciseName) return LIFT_SUBJECT_ID;
  return goal.activityTypeId ?? "any";
}

const hasDistance = (typeId) => ["distance_miles", "yards"].some((field) => findActivityType(typeId)?.fields.includes(field));

const isOnlyDaysOrMinutes = (subjectId) => subjectId !== LIFT_SUBJECT_ID && !hasDistance(subjectId);

// A brand new goal for a type, as a draft's fields. Lift goals keep type "any" and an exercise name, like every lift goal saved before.
// kind ("showup" or "time") and scope are for goals in days or minutes; without a kind a lift, run, ride or swim gets its own questions.
function makeFreshFields(subjectId, { exerciseName = null, kind = isOnlyDaysOrMinutes(subjectId) ? OTHER_KIND_IDS[0] : null, scope } = {}) {
  const fields = {
    exerciseName: null, activityTypeId: subjectId, distanceMiles: 3.1, perWeek: 3, swimUnit: "yd", conditions: [],
    startDate: getTodayCentralDate(), isStartSetByYou: false, isMatchingRace: false,
  };
  if (kind) {
    const daysOrMinutes = { ...fields, kind, scope: scope ?? findGoalKind(kind).scopes[0] };
    return { ...daysOrMinutes, target: suggestTarget(daysOrMinutes) };
  }
  if (hasDistance(subjectId)) return { ...fields, ...makeDistanceFields(fields) };
  const lift = { ...fields, exerciseName, activityTypeId: "any", kind: "heavier", scope: "one" };
  return exerciseName ? { ...lift, ...makeLiftFields(lift) } : lift;
}

function startFresh(subjectId, options) {
  draft.subjectId = subjectId;
  Object.assign(draft, makeFreshFields(subjectId, options));
  if (isDaysPerWeek()) draft.deadlineDate ??= daysFromToday(DEFAULT_DAYS_TO_GOAL);
  refreshStart();
}

const sortRules = (goal) => JSON.stringify([...(goal.conditions ?? [])].sort((first, second) => first.id.localeCompare(second.id)).map(({ id, value }) => [id, value]));

function hasGoalSubjectChanged(oldGoal, newGoal) {
  return sortRules(oldGoal) !== sortRules(newGoal)
    || ["kind", "scope", "exerciseName", "activityTypeId", "perWeek", ...(newGoal.kind === "faster" ? ["distanceMiles"] : [])].some((fieldName) => oldGoal[fieldName] !== newGoal[fieldName])
    || getGoalUnit(oldGoal) !== getGoalUnit(newGoal);
}

const keepsOldStart = () => Boolean(goalBeingEditedId) && !hasGoalSubjectChanged(findGoal(goalBeingEditedId), draft);

// The draft as a goal that starts today (an edited goal that still measures the same thing keeps its start date).
function getDraftAsGoal() {
  const { subjectId, pickedExerciseName, isOnPlan, newGroupName, weekdays, timesPerWeek, ...goalFields } = draft;
  return { ...goalFields, startDate: keepsOldStart() ? draft.startDate : getTodayCentralDate() };
}

// "Now" is your logged best (a visible guess with nothing logged), until you set it yourself.
function refreshStart() {
  if (draft.isStartSetByYou && hasStartingPoint(draft)) return;
  draft.startValue = keepsOldStart() ? getGoalStart(findGoal(goalBeingEditedId)) : measureGoalStart(getDraftAsGoal());
}

const isBetter = (value, otherValue) => (isClock() ? value < otherValue : value > otherValue);
const isNowAGuess = () => hasStartingPoint(draft) && !draft.isStartSetByYou && !keepsOldStart() && findStartFromLogs(getDraftAsGoal()) == null;


// ============================================================
// Opening and closing
// ============================================================

// forPlan: opened from the Plan tab, so "On my plan" starts switched on.
// groupId: a new goal for that group (see goal-groups.js).
export function openGoalSheet(goalToEdit = null, { forPlan = false, groupId } = {}) {
  if (goalToEdit?.savedWorkoutId) { openGroupSheet({ groupId: "therapy", place: forPlan ? "plan" : "progress" }); return; } // its times a week and date are set there
  goalBeingEditedId = goalToEdit?.id ?? null;
  isOpenedFromPlan = forPlan;
  draft = makeDraft(goalToEdit, forPlan, groupId);
  draftWhenOpened = JSON.stringify(draft);
  isTypeListOpen = !goalToEdit;
  showSheet();
}

function showSheet() {
  hideToast();
  paceToKeep = null;
  sheet.hidden = false; // before drawing: a wheel can only turn to its number once it shows
  drawPage();
  sheet.scrollTop = 0;
}

// Closing never asks. If you had changed something, one tap brings it all back.
function closeGoalBuilder() {
  if (sheet.hidden) return;
  const wasChanged = draft.subjectId && JSON.stringify(draft) !== draftWhenOpened;
  const [keptDraft, keptStart, keptId] = [draft, draftWhenOpened, goalBeingEditedId];
  sheet.hidden = true;
  hideToast();
  if (!wasChanged) return;
  showToast("Not saved", {
    buttonLabel: "Keep building",
    onTap: () => { draft = keptDraft; draftWhenOpened = keptStart; goalBeingEditedId = keptId; isTypeListOpen = false; showSheet(); },
  });
}

element("goal-close-button").addEventListener("click", closeGoalBuilder);


// ============================================================
// Drawing the page
// ============================================================

function drawPage() {
  element("goal-types").innerHTML = `<div class="type-grid">${buildTypeButtonsHtml(draft.subjectId, "data-goal-tap", [ANY_TYPE])}</div>`;
  drawMetrics();
  drawTop();
  drawBody();
}

// The title, the quiet line under it, and the Save bar.
function drawTop() {
  sheet.classList.toggle("is-asking", !draft.subjectId);
  sheet.style.setProperty("--type-color", draft.subjectId ? getGoalColor(draft) : "var(--blue)");
  element("goal-title").textContent = !draft.subjectId ? (draft.groupId ? `Add to ${getGoalGroup(draft.groupId).label}` : "What's the goal?") : needsExercise() ? "Which lift?" : getGoalSubjectName(draft);
  element("goal-facts").innerHTML = `
    <button type="button" class="builder-fact" data-goal-tap="toggle-types" aria-expanded="${isTypeListOpen}">
      <i class="type-dot"></i><span>${escapeHtml(findActivityType(draft.subjectId)?.name ?? "Any workout")}</span>${buildIconSvg("down")}</button>
    ${isLiftGoal(draft) && draft.exerciseName ? `<button type="button" class="builder-fact" data-goal-tap="other-exercise">${buildIconSvg("swap")}Exercise</button>` : ""}`;
  element("goal-facts").hidden = !draft.subjectId;
  element("goal-types").classList.toggle("is-open", isTypeListOpen);
  element("goal-message").textContent = "";
  element("goal-bar").hidden = !isReady();
}

const buildGoalTabsHtml = (tapName, choices, pickedValue) => buildSlideTabsHtml(choices, pickedValue, () => `data-goal-tap="${tapName}"`);

// Days or minutes, only for types that have nothing better to aim for. A lift, run, ride or swim is one goal, so it has no tabs
// (an older "run 3 days a week" goal still opens, just without tabs).
function drawMetrics() {
  const box = element("goal-metrics");
  box.hidden = !draft.subjectId || !isOnlyDaysOrMinutes(draft.subjectId) || !OTHER_KIND_IDS.includes(draft.kind);
  if (box.hidden) return;
  box.innerHTML = buildGoalTabsHtml("metric", OTHER_KIND_IDS.map((kindId) => [kindId, findGoalKind(kindId).label]), draft.kind);
  placeSlide(box.querySelector(".slide-tabs"));
}

function drawBody() {
  const body = element("goal-body");
  if (!draft.subjectId) { body.innerHTML = buildIdeasHtml(); return; }
  if (needsExercise()) { body.innerHTML = buildExerciseStartHtml(); return; }
  body.innerHTML = `
    ${buildDialCardHtml()}
    <div class="card fold-card goal-options">${buildOptionsHtml()}</div>
    ${findGoal(goalBeingEditedId) ? `<button type="button" class="quiet-button danger" data-goal-tap="delete">Delete goal</button>` : ""}`;
  body.querySelectorAll(".slide-tabs").forEach(placeSlide);
  startWheels(body, turnWheel);
  drawAroundWheels();
}

// Everything that follows from the wheels.
function drawAroundWheels() {
  drawClimb();
  drawHint();
  drawOptions();
}

const floatInBody = () => floatIn([...element("goal-body").children]);


// ---------- The first page: ideas from your own logs ----------

// Three goals ready to go, skipping what you already have a goal for. Tap one to open it filled in.
function listIdeas() {
  const makeIdea = (subjectId, options) => ({ subjectId, ...makeFreshFields(subjectId, options), deadlineDate: draft.deadlineDate });
  const loggedExercises = listLoggedExercises();
  const hasLogged = (typeId) => data.workouts.some((workout) => workout.activityTypeId === typeId);
  const ideas = [
    ...loggedExercises.slice(0, 1).map((exerciseName) => makeIdea(LIFT_SUBJECT_ID, { exerciseName })),
    ...["run", "swim", "bike"].filter(hasLogged).map((typeId) => makeIdea(typeId)),
    makeIdea("any"),
    ...loggedExercises.slice(1, 2).map((exerciseName) => makeIdea(LIFT_SUBJECT_ID, { exerciseName })),
    makeIdea("run"),
    makeIdea(LIFT_SUBJECT_ID, { exerciseName: "Push-up" }),
  ];
  const isSameThing = (first, second) => first.activityTypeId === second.activityTypeId && isLiftGoal(first) === isLiftGoal(second)
    && (first.exerciseName === second.exerciseName || isSameExercise(first.exerciseName, second.exerciseName));
  const goalsGoing = (data.goals ?? []).filter((goal) => !goal.completedDate);
  return ideas.filter((idea, index) => ![...goalsGoing, ...ideas.slice(0, index)].some((other) => isSameThing(idea, other))).slice(0, IDEAS_TO_SHOW);
}

function buildIdeasHtml() {
  const ideas = listIdeas();
  if (!ideas.length) return "";
  return `
    <h2 class="list-label">Ideas for you</h2>
    <div class="card session-card">${ideas.map((idea) => buildInfoRowHtml({
      name: getGoalSubjectName(idea), color: getGoalColor(idea), moveId: getGoalMoveId(idea),
      detailHtml: escapeHtml(idea.kind === "showup" ? `${idea.perWeek} days a week` : describeGoalTarget(idea)),
      attributes: `type="button" data-goal-tap="idea" data-subject="${idea.subjectId}" data-exercise="${escapeHtml(idea.exerciseName ?? "")}"`,
    })).join("")}</div>`;
}

function useIdea({ subject, exercise }) {
  draft.pickedExerciseName = exercise || null;
  isTypeListOpen = false;
  startFresh(subject, { exerciseName: exercise || null });
  drawPage();
  floatInBody();
  sheet.scrollTop = 0;
}


// ---------- A lift: which one ----------

// The exercises you log most, first one first.
function listLoggedExercises() {
  const counts = new Map();
  for (const { exercise_name: name } of data.workouts.flatMap((workout) => workout.details?.exercise_sets ?? [])) {
    const knownName = [...counts.keys()].find((each) => each.toLowerCase() === name.toLowerCase()) ?? name;
    counts.set(knownName, (counts.get(knownName) ?? 0) + 1);
  }
  return [...counts].sort((first, second) => second[1] - first[1]).map(([name]) => name);
}

function buildExerciseStartHtml() {
  const loggedNames = listLoggedExercises();
  const names = (loggedNames.length ? loggedNames : getAllExerciseNames()).slice(0, EXERCISES_TO_TAP);
  return `
    <button type="button" class="builder-first-add" data-goal-tap="other-exercise"><span>${buildIconSvg("search")}</span><strong>All exercises</strong></button>
    <h2 class="list-label">${loggedNames.length ? "Your usual ones" : "Or start with"}</h2>
    <div class="card session-card">${names.map((name) => {
      const goal = { ...getDraftAsGoal(), exerciseName: name, conditions: [] };
      const best = measureGoal(goal);
      return buildInfoRowHtml({
        name, color: getGoalColor(goal), moveId: findMoveIdForExercise(name),
        detailHtml: best ? `Best ${formatGoalValue(goal, best)} ${getGoalUnitLabel(goal)}` : "",
        attributes: `type="button" data-goal-tap="exercise" data-name="${escapeHtml(name)}"`,
      });
    }).join("")}</div>`;
}

function pickExercise(name) {
  draft.pickedExerciseName = name;
  startFresh(LIFT_SUBJECT_ID, { exerciseName: name });
  drawTop();
  drawBody();
  floatInBody();
  sheet.scrollTop = 0;
}


// ============================================================
// The wheels that spell out the goal
// ============================================================

const formatWithCommas = (value) => value.toLocaleString("en-US");
const formatSeconds = (seconds) => formatMinutesAsClock(seconds / 60);
const toWholeSeconds = (minutes, step = 1) => (Math.round((minutes * 60) / step) * step) / 60;
const toTwoDecimals = (value) => Math.round(value * 100) / 100;

// The numbers on a wheel, by unit. Anything between them can be typed.
function listUnitValues(unit, isAddedUp = false) {
  if (isAddedUp) return { mi: makeSteps(5, 3000, 5), yd: makeSteps(500, 200000, 500), laps: makeSteps(25, 5000, 25), min: makeSteps(30, 12000, 30) }[unit] ?? makeSteps(1, 500, 1);
  if (unit === "lb") return isMetricWeight() ? makeSteps(2.5, 450, 2.5) : makeSteps(5, 1000, 5);
  return { mi: [...makeSteps(0.5, 50, 0.5), ...makeSteps(51, 200, 1)], yd: makeSteps(50, 10000, 50), laps: makeSteps(1, 400, 1), min: makeSteps(5, 600, 5) }[unit] ?? makeSteps(1, 200, 1);
}

// Whole-second times that make sense for a distance: 2 to 25 minutes a mile, or 13 to 90 for a swim.
function listTimeValues(miles) {
  const [fastest, slowest] = isSwim() ? [780, 5400] : [120, 1500];
  const step = isSwim() ? (miles < 0.5 ? 5 : miles < 2 ? 15 : 60) : miles < 2 ? 5 : miles < 4 ? 15 : miles < 10 ? 30 : 60;
  return makeSteps(Math.ceil((miles * fastest) / step) * step, Math.ceil((miles * slowest) / step) * step, step);
}

// ---------- How far: the wheel shows miles, yards, meters or laps ----------

const getDistanceUnit = () => (isSwim() ? getSwimGoalUnit(draft) : "mi");
const getDistanceLabel = () => ({ mi: "miles", yd: isMetricSwim() ? "meters" : "yards", laps: "laps" })[getDistanceUnit()];

function toShownDistance(miles) {
  if (!isSwim()) return toTwoDecimals(miles);
  const yards = miles * YARDS_PER_MILE;
  return getDistanceUnit() === "laps" ? Math.round(yards / POOL_LAP_YARDS) : Math.round(toShownSwim(yards));
}

function toMiles(shownDistance) {
  if (!isSwim()) return shownDistance;
  return (getDistanceUnit() === "laps" ? shownDistance * POOL_LAP_YARDS : toStoredSwim(shownDistance)) / YARDS_PER_MILE;
}

// ---------- How fast: minutes a mile, or mph on a bike ----------

const usesSpeed = () => draft.activityTypeId === "bike";
const toShownPace = (miles, minutes) => (usesSpeed() ? Math.round((miles / minutes) * 600) / 10 : Math.round((minutes / miles) * 60));
const toMinutes = (miles, shownPace) => toWholeSeconds(usesSpeed() ? (miles / shownPace) * 60 : (miles * shownPace) / 60);

// The wheels of this goal, left to right. value and values are as shown on the wheel.
function listGoalWheels() {
  if (isLiftGoal(draft)) {
    const { weight, reps, sets } = readLift(draft);
    return [
      ...(weight == null ? [] : [{ id: "weight", label: getWeightUnit(), values: listUnitValues("lb"), value: toTwoDecimals(toShownWeight(weight)) }]),
      { id: "reps", label: "reps", values: makeSteps(1, weight == null ? 200 : 50, 1), value: reps },
      { id: "sets", label: "sets", values: makeSteps(1, 10, 1), value: sets },
    ];
  }
  if (isDistanceGoal(draft)) {
    const { miles, minutes } = readDistance(draft);
    return [
      { id: "distance", label: getDistanceLabel(), labelTap: isSwim() ? "swim-unit" : null, values: listUnitValues(getDistanceUnit()), value: toShownDistance(miles), format: formatWithCommas },
      ...(minutes == null ? [] : [{ id: "time", label: "time", values: listTimeValues(miles), value: Math.round(minutes * 60), format: formatSeconds, isClock: true }]),
      ...(minutes == null || isSwim() ? [] : [usesSpeed()
        ? { id: "pace", label: "mph", values: makeSteps(5, 40, 0.5), value: toShownPace(miles, minutes) }
        : { id: "pace", label: "a mile", values: makeSteps(180, 1500, 5), value: toShownPace(miles, minutes), format: formatSeconds, isClock: true }]),
    ];
  }
  if (isDaysPerWeek()) return [{ id: "days", label: "days a week", values: makeSteps(1, 7, 1), value: draft.perWeek, canType: false }];
  const unitLabel = { min: "minutes", mi: "miles", times: "workouts" }[getGoalUnit(draft)] ?? getGoalUnitLabel(draft);
  return [{ id: "amount", label: unitLabel, values: listUnitValues(getGoalUnit(draft), draft.scope === "total"), value: toTwoDecimals(toShownGoalValue(draft, draft.target)), format: formatWithCommas }];
}

function buildDialCardHtml() {
  const goalWheels = listGoalWheels();
  const { scopes } = findGoalKind(draft.kind);
  const isRun = draft.activityTypeId === "run" && isDistanceGoal(draft);
  // Runs get the usual race distances to tap; the wheel has every other one.
  const topTabsHtml = isRun ? buildGoalTabsHtml("distance", RACE_DISTANCES.map(({ miles, label }) => [miles, label]), readDistance(draft).miles)
    : OTHER_KIND_IDS.includes(draft.kind) ? buildGoalTabsHtml("scope", scopes.map((scope) => [scope, SCOPE_LABELS[scope]]), draft.scope) : "";
  return `
    <div class="card dials goal-dials">
      <button type="button" class="goal-climb" data-goal-tap="checkpoints" aria-label="Checkpoints">
        ${buildClimbHtml("builder", Array.from({ length: MOST_CHECKPOINTS }, () => `<span class="climb-stop"><small></small><i></i></span>`).join(""))}
      </button>
      <div class="climb-ends">
        ${hasStartingPoint(draft) ? `<button type="button" data-goal-tap="now"><small>Now</small><b class="climb-now"></b></button>` : `<span><small>From</small><b>Today</b></span>`}
        <button type="button" data-goal-tap="by"><small>By</small><b class="climb-by"></b></button>
      </div>
      ${topTabsHtml}
      <div class="wheel-labels">${goalWheels.map(({ label, labelTap }) => (labelTap ? `<button type="button" data-goal-tap="${labelTap}">${label}${buildIconSvg("swap")}</button>` : `<span>${label}</span>`)).join("")}</div>
      <div class="wheels">${goalWheels.map((wheel) => `<div class="wheel-slot" data-slot="${wheel.id}" data-value="${wheel.value}">${buildWheelHtml(wheel)}</div>`).join("")}</div>
      <p class="goal-words"></p>
      <div class="goal-hint"></div>
    </div>`;
}

// ---------- Turning a wheel ----------

let isRedrawWaiting = false;
let restTimer = null;
let turnedWheelId = null;
let emptiedWheelId = null;

const WHEEL_TURNS = {
  weight: (value) => useNewFields(changeLift(draft, { weight: toStoredWeight(value) })),
  reps: (value) => useNewFields(changeLift(draft, { reps: value }), { isNewQuestion: true }),
  sets: (value) => useNewFields(changeLift(draft, { sets: value }), { isNewQuestion: true }),
  distance(value) {
    const { miles, minutes } = readDistance(draft);
    if (minutes != null) paceToKeep ??= minutes / miles;
    setDistance(toMiles(value));
  },
  time(value) { paceToKeep = null; useNewFields(changeDistance(draft, { minutes: value / 60 })); },
  pace(value) { paceToKeep = null; useNewFields(changeDistance(draft, { minutes: toMinutes(readDistance(draft).miles, value) })); },
  amount: (value) => { draft.target = toStoredGoalValue(draft, value); },
  days(value) {
    draft.perWeek = value;
    if (draft.timesPerWeek) draft.timesPerWeek = value;
    else if (draft.isOnPlan) draft.weekdays = spreadDaysOverWeek(value);
  },
};

function setDistance(miles) {
  if (isClock()) draft.isStartSetByYou = false; // your 5K time says nothing about your 10K time
  const { minutes } = readDistance(draft);
  useNewFields(changeDistance(draft, { miles, minutes: minutes == null ? null : toWholeSeconds(miles * paceToKeep, 5) }), { isNewQuestion: true });
}

// isNewQuestion: "now" can be another number, because another set or another distance counts.
function useNewFields(fields, { isNewQuestion = false } = {}) {
  const isNewKind = fields.kind !== draft.kind;
  if (isNewKind) draft.isStartSetByYou = false;
  Object.assign(draft, fields);
  if (isNewKind || isNewQuestion) refreshStart();
}

function turnWheel(wheelId, value) {
  if (isMovingWheelItself || wheelId === emptiedWheelId) return;
  if (value == null) { emptiedWheelId = wheelId; setTimeout(putNumberBack, 40); return; } // an empty box: the wheel goes back to its number
  draft.isMatchingRace = false; // your own numbers from now on
  WHEEL_TURNS[wheelId](value);
  turnedWheelId = wheelId;
  element("goal-message").textContent = "";
  redrawAfterTurn();
  clearTimeout(restTimer);
  restTimer = setTimeout(keepGuessBehindGoal, 400);
}

function putNumberBack() {
  const wheelId = emptiedWheelId;
  emptiedWheelId = null;
  const wheel = listGoalWheels().find(({ id }) => id === wheelId);
  const slot = element("goal-body").querySelector(`[data-slot="${wheelId}"]`);
  if (wheel && slot && !slot.querySelector(".is-typing")) redrawSlot(slot, wheel);
}

function redrawSlot(slot, wheel) {
  slot.dataset.value = wheel.value;
  slot.innerHTML = buildWheelHtml(wheel);
  startWheels(slot, turnWheel);
}

// Time and pace are two ways to say the same thing: turn one and the other follows.
function redrawLinkedWheels() {
  for (const wheel of listGoalWheels()) {
    const slot = element("goal-body").querySelector(`[data-slot="${wheel.id}"]`);
    if (!slot || slot.dataset.value === String(wheel.value)) continue;
    if (wheel.id === turnedWheelId) slot.dataset.value = wheel.value; else redrawSlot(slot, wheel);
  }
}

// Everything but the wheel you are turning, at most once a frame.
function redrawAfterTurn() {
  if (isRedrawWaiting) return;
  isRedrawWaiting = true;
  requestAnimationFrame(() => {
    isRedrawWaiting = false;
    if (sheet.hidden || !isReady()) return;
    redrawLinkedWheels();
    const distanceTabs = element("goal-body").querySelector(`[data-goal-tap="distance"]`)?.closest(".slide-tabs");
    if (distanceTabs) pickSlideTab(distanceTabs, readDistance(draft).miles);
    drawAroundWheels();
  });
}

// With nothing logged, "now" is a guess. If you pick a goal below it, the guess moves down too.
function keepGuessBehindGoal() {
  if (sheet.hidden || !isReady() || !(draft.target > 0) || !isNowAGuess() || isBetter(draft.target, draft.startValue)) return;
  refreshStart();
  drawAroundWheels();
}


// ============================================================
// The climb, with "now" and "by" at its two ends
// ============================================================

function drawClimb() {
  const body = element("goal-body");
  const nowText = body.querySelector(".climb-now");
  if (nowText) nowText.textContent = `${formatCheckpoint(draft, draft.startValue)} ${getGoalUnitLabel(draft)}`;
  body.querySelector(".climb-by").textContent = draft.deadlineDate ? formatDeadline(getDaysToDeadline()) : "Any time";
  body.querySelector(".goal-dials").classList.toggle("has-long-numbers", isDistanceGoal(draft) && readDistance(draft).minutes >= 60); // "1:33:45" needs smaller numbers
  if (!(draft.target > 0)) return;
  const goal = getDraftAsGoal();
  const { checkpoints } = getGoalProgress(goal);
  body.querySelectorAll(".climb-stop").forEach((stop, index) => {
    const checkpoint = checkpoints[index];
    stop.style.cssText = placeOnClimb(checkpoint?.shareOfTheWay ?? 1);
    stop.classList.toggle("is-on", Boolean(checkpoint));
    stop.classList.toggle("is-hit", Boolean(checkpoint?.isHit));
    // Two stops can round to the same number (160, 160, 165): it is written once.
    if (checkpoint) stop.firstElementChild.textContent = checkpoint.value === checkpoints[index - 1]?.value ? "" : formatCheckpoint(goal, checkpoint.value);
  });
}

const formatCheckpoint = (goal, value) => (goal.kind === "faster" ? formatGoalValue(goal, value) : Number(formatGoalValue(goal, value)).toLocaleString("en-US"));

// ---------- Now: where you start from ----------

const describeNowSource = () => (draft.isStartSetByYou ? "Set by you" : draft.startValue === findStartFromRacePlan(draft) ? "From your race plan" : isNowAGuess() ? "A guess. Nothing logged yet" : "From your logs");

function openNowSheet() {
  const label = isClock() ? `for ${describeGoalDistance(draft)}`
    : draft.kind === "heavier" && readLift(draft).reps > 1 ? `${getWeightUnit()} for ${readLift(draft).reps} reps` : getGoalUnitLabel(draft);
  openInfoSheet("Where you are now", buildWheelPageHtml(label, buildWheelHtml({
    id: "now", label: "now", isClock: isClock(), values: isClock() ? listTimeValues(draft.distanceMiles) : listUnitValues(getGoalUnit(draft)),
    value: isClock() ? Math.round(draft.startValue * 60) : toTwoDecimals(toShownGoalValue(draft, draft.startValue)), format: isClock() ? formatSeconds : formatWithCommas,
  }), `<p class="goal-plan-line">${describeNowSource()}</p>`));
  startWheels(infoBody, (wheelId, value) => {
    if (value == null) return;
    draft.startValue = isClock() ? value / 60 : toStoredGoalValue(draft, value);
    draft.isStartSetByYou = true;
    infoBody.querySelector(".goal-plan-line").textContent = describeNowSource();
    drawAroundWheels();
  });
}

// ---------- By: the date ----------

const isDeadlineNeeded = () => draft.isOnPlan || isDaysPerWeek();
const getDaysToDeadline = () => (draft.deadlineDate ? countDaysBetween(getTodayCentralDate(), draft.deadlineDate) : null);

// "Feb 16", or "Feb '28" once it is more than a year away.
function formatDeadline(days) {
  const date = daysFromToday(days);
  return days <= 365 ? formatShortDate(date) : `${formatShortDate(date).split(" ")[0]} '${date.slice(2, 4)}`;
}

function openDeadlineSheet() {
  openInfoSheet("By when", buildWheelPageHtml("week by week", buildWheelHtml({
    id: "by", label: "by", canType: false, value: getDaysToDeadline(), format: formatDeadline,
    values: [...(isDeadlineNeeded() ? [] : [null]), ...makeSteps(7, MOST_WEEKS_AWAY * 7, 7)], // – means any time
  }), `
    <p class="goal-plan-line goal-time-left"></p>
    <label class="goal-exact-date">${buildIconSvg("calendar")}Pick an exact date<input type="date" aria-label="Pick an exact date" min="${daysFromToday(1)}" value="${draft.deadlineDate ?? ""}"></label>`));
  const showTimeLeft = () => {
    const timeLeft = describeTimeLeft();
    infoBody.querySelector(".goal-time-left").textContent = timeLeft ? timeLeft[0].toUpperCase() + timeLeft.slice(1) : "Any time";
  };
  showTimeLeft();
  startWheels(infoBody, (wheelId, days) => {
    if (isMovingWheelItself) return;
    setDeadline(days == null ? null : daysFromToday(days));
    showTimeLeft();
  });
  infoBody.querySelector(".goal-exact-date input").addEventListener("change", ({ target: { value: date } }) => {
    if (date <= getTodayCentralDate()) return;
    setDeadline(date);
    isMovingWheelItself = true;
    setWheel(infoBody, "by", getDaysToDeadline());
    isMovingWheelItself = false;
    showTimeLeft();
  });
}

function setDeadline(date) {
  draft.isMatchingRace = false;
  draft.deadlineDate = date;
  drawAroundWheels();
}

// ---------- The goal in words, and one line on what it asks of you ----------

function describeGoalInWords() {
  if (isLiftGoal(draft)) {
    const { weight, reps, sets } = readLift(draft);
    const repsText = `${reps} ${reps === 1 ? "rep" : "reps"}`;
    if (sets > 1) return `${sets} sets of ${weight == null ? repsText : `${reps} at ${formatWeight(weight)}`} in one workout`;
    return weight == null ? `${repsText} in a row` : `${formatWeight(weight)} for ${repsText}`;
  }
  if (isDistanceGoal(draft)) {
    const { miles, minutes } = readDistance(draft);
    const distanceText = getDistanceUnit() === "laps" ? `${toShownDistance(miles)} laps` : describeGoalDistance({ ...draft, distanceMiles: toMiles(toShownDistance(miles)) });
    return minutes == null ? `${distanceText} without stopping` : `${distanceText} in ${formatMinutesAsClock(minutes)}`;
  }
  return "";
}

function describeTimeLeft() {
  const days = getDaysToDeadline();
  if (days == null) return "";
  if (days < 0) return "its date has passed";
  return days < 14 ? `in ${days} ${days === 1 ? "day" : "days"}` : `in ${Math.round(days / 7)} weeks`;
}

function buildHintHtml() {
  if (isDaysPerWeek()) {
    const weeks = getGoalProgress(getDraftAsGoal()).target;
    return `${draft.perWeek} ${draft.perWeek === 1 ? "day" : "days"} a week, for ${weeks} ${weeks === 1 ? "week" : "weeks"}`;
  }
  if (!(draft.target > 0)) return "Pick a goal number";
  const goal = getDraftAsGoal();
  const unit = getGoalUnitLabel(goal);
  if (draft.scope === "total") {
    const days = getDaysToDeadline();
    if (!(days > 0)) return "Counts from today";
    const amountLeft = Math.max(goal.target - (measureGoal(goal) ?? 0), 0);
    const perWeek = toShownGoalValue(goal, amountLeft) / Math.max(days / 7, 1);
    return `About ${(perWeek < 10 ? Math.round(perWeek * 10) / 10 : Math.round(perWeek)).toLocaleString("en-US")} ${unit} a week`;
  }
  const best = measureGoal(goal);
  if (best != null && !isBetter(draft.target, best)) return `<b class="is-done">${buildIconSvg("check")} You already did ${formatGoalValue(goal, best)} ${unit}</b>`;
  if (!isBetter(draft.target, draft.startValue)) return "Set the goal past where you are now";
  if (isNowAGuess()) return `<button type="button" data-goal-tap="now">Nothing logged yet. Set where you are now</button>`;
  const { isTooFast, suggestedDate } = checkGoalRealism(goal);
  if (isTooFast && getDaysToDeadline() > 0) return `<button type="button" data-goal-tap="give-time" data-date="${suggestedDate}">That's a big jump. Make it ${formatDeadline(countDaysBetween(getTodayCentralDate(), suggestedDate))}</button>`;
  const gap = Math.abs(goal.target - goal.startValue);
  const gapText = isClock() ? `${formatMinutesAsClock(gap)} faster` : `+${formatCheckpoint(goal, gap)} ${unit}`;
  // A time over a distance you haven't gone yet: first you get there, then you get fast.
  const isBuildingUp = draft.kind === "farther" && readDistance(draft).minutes != null;
  return `${isBuildingUp ? "Distance first: " : ""}${gapText} ${describeTimeLeft()}`;
}

function drawHint() {
  const words = element("goal-body").querySelector(".goal-words");
  words.textContent = describeGoalInWords();
  const hint = element("goal-body").querySelector(".goal-hint");
  const hintHtml = buildHintHtml();
  if (hint.dataset.shown !== hintHtml) { hint.innerHTML = hintHtml; hint.dataset.shown = hintHtml; }
}

const buildWheelPageHtml = (label, wheelHtml, extraHtml = "") => `
  <div class="exercise-editor goal-wheel-page" style="--type-color:${getGoalColor(draft)}">
    <div class="wheel-labels"><span>${escapeHtml(label)}</span></div>
    <div class="wheels">${wheelHtml}</div>
    ${extraHtml}
    <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
  </div>`;


// ============================================================
// The quiet lines: aim for a time, bodyweight, extra rules, checkpoints, the plan
// ============================================================

// Extra rules for a minutes or days goal. sheetLabel is over its wheel; "–" on the wheel means no rule.
// (The rules of a lift or a distance are its own wheels.)
const RULES = {
  minMiles: { name: "Shortest distance", sheetLabel: "miles or more", values: () => makeSteps(0.5, 50, 0.5), describe: (value) => `${value} mi` },
  minMinutes: { name: "Shortest workout", sheetLabel: "minutes or more", values: () => makeSteps(5, 240, 5), describe: (value) => `${value} min` },
};

const getRuleValue = (ruleId) => draft.conditions.find((condition) => condition.id === ruleId)?.value ?? null;
const listShownRules = () => getConditionsForGoal(draft).filter(({ id }) => RULES[id]);

function buildOptionRowHtml(attributes, label, valueOf) {
  return `
    <button type="button" class="fold-toggle goal-option" ${attributes}>
      <span class="fold-label">${label}</span><span class="fold-value" data-value-of="${valueOf}"></span><span class="chevron">›</span>
    </button>`;
}

function buildSwitchRowHtml(tapName, label, isOn) {
  return `
    <button type="button" class="fold-toggle" data-goal-tap="${tapName}" role="switch" aria-checked="${isOn}">
      <span class="fold-label">${label}</span><span class="switch ${isOn ? "on" : ""}"></span>
    </button>`;
}

function buildOptionsHtml() {
  const isBodyweight = draft.kind === "reps" && readLift(draft).weight == null;
  return `
    ${getRaceTarget(draft) ? buildSwitchRowHtml("toggle-race", "Match race day", draft.isMatchingRace) : ""}
    ${isDistanceGoal(draft) ? buildSwitchRowHtml("toggle-time", "Aim for a time", readDistance(draft).minutes != null) : ""}
    ${isLiftGoal(draft) && (isBodyweight || canBeBodyweight(draft.exerciseName)) ? buildSwitchRowHtml("toggle-bodyweight", "Just bodyweight", isBodyweight) : ""}
    ${listShownRules().map(({ id }) => buildOptionRowHtml(`data-goal-tap="rule" data-rule="${id}"`, RULES[id].name, id)).join("")}
    ${buildOptionRowHtml(`data-goal-tap="checkpoints"`, "Checkpoints", "checkpoints")}
    ${buildOptionRowHtml(`data-goal-tap="group"`, "Group", "group")}
    <div class="goal-plan">
      ${buildSwitchRowHtml("toggle-plan", "Put it on my plan", draft.isOnPlan)}
      <div class="goal-plan-days"><div>
        ${buildTrainingDaysHtml(draft, (part) => `data-goal-tap="days-${part}"`)}
        <p class="goal-plan-line"></p>
      </div></div>
    </div>`;
}

// Changes only what is different, so switches glide and rows under your finger stay put.
function drawOptions() {
  const box = element("goal-body").querySelector(".goal-options");
  const values = {
    checkpoints: draft.checkpointCount || null,
    group: getDraftGroupName(),
    ...Object.fromEntries(listShownRules().map(({ id }) => [id, getRuleValue(id) == null ? null : RULES[id].describe(getRuleValue(id))])),
  };
  for (const valueBox of box.querySelectorAll("[data-value-of]")) {
    const value = values[valueBox.dataset.valueOf];
    valueBox.textContent = value ?? (["checkpoints", "group"].includes(valueBox.dataset.valueOf) ? "None" : "Any");
    valueBox.classList.toggle("is-set", value != null);
  }
  const raceRow = box.querySelector(`[data-goal-tap="toggle-race"]`);
  raceRow?.setAttribute("aria-checked", Boolean(draft.isMatchingRace));
  raceRow?.querySelector(".switch").classList.toggle("on", Boolean(draft.isMatchingRace));
  const plan = box.querySelector(".goal-plan");
  plan.classList.toggle("is-open", draft.isOnPlan);
  plan.querySelector("[role=switch]").setAttribute("aria-checked", draft.isOnPlan);
  plan.querySelector(".switch").classList.toggle("on", draft.isOnPlan);
  plan.querySelector(".training-days").hidden = isInStrengthWorkout({ ...draft, planning: draft }) || isInRacePlan({ ...draft, planning: draft }); // Strength's or the race plan's days are its days
  showTrainingDays(plan, draft);
  plan.querySelector(".goal-plan-line").textContent = describeFirstSession();
}

// "Next up Wednesday: 3 × 5 @ 160 lb", or just "Next up: 3 × 5 @ 160 lb" when any day works.
function describeFirstSession() {
  if (!draft.isOnPlan || !(draft.target > 0)) return "";
  const goal = getDraftAsGoal();
  addPlanning(goal, findGoal(goalBeingEditedId));
  const [firstSession] = buildSessionTargets(goal);
  if (!firstSession) return "No training days before that date";
  if (firstSession.longSession) return `${describeGoalDays(goal)} in your race plan: next ${firstSession.text}`;
  const targetText = firstSession.value == null ? "" : `: ${describeSessionTarget(goal, firstSession.value)}`;
  if (isInStrengthWorkout(goal)) return `Next in your Strength workout${targetText}`;
  if (isAnyDayGoal(goal)) return targetText ? `Next up${targetText}` : "Any day you like";
  const dayName = firstSession.date === getTodayCentralDate() ? "today" : new Date(`${firstSession.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  return `Next up ${dayName}${targetText}`;
}

function openRuleSheet({ rule: ruleId }) {
  const rule = RULES[ruleId];
  openInfoSheet(rule.name, buildWheelPageHtml(rule.sheetLabel, buildWheelHtml({
    id: "rule", label: rule.name, values: [null, ...rule.values()], value: getRuleValue(ruleId),
  }), `<p class="goal-plan-line">– means any</p>`));
  startWheels(infoBody, (wheelId, value) => {
    draft.conditions = draft.conditions.filter((condition) => condition.id !== ruleId);
    if (value) draft.conditions.push({ id: findGoalCondition(ruleId).id, value });
    refreshStart(); // your best can be another number once a rule counts
    drawAroundWheels();
  });
}

function openCheckpointSheet() {
  openInfoSheet("Checkpoints", buildWheelPageHtml("on the way", buildWheelHtml({
    id: "checkpoints", label: "checkpoints", values: makeSteps(0, MOST_CHECKPOINTS, 1), value: draft.checkpointCount ?? 0, canType: false,
  }), `<div class="goal-checkpoint-list"></div>`));
  const list = infoBody.querySelector(".goal-checkpoint-list");
  const drawList = () => {
    const goal = getDraftAsGoal();
    list.innerHTML = getGoalProgress(goal).checkpoints.map(({ value, date }) => `
      <p><b>${formatCheckpoint(goal, value)}</b>${date ? `<span>${formatShortDate(date)}</span>` : ""}</p>`).join("");
  };
  drawList();
  startWheels(infoBody, (wheelId, count) => { draft.checkpointCount = count; drawList(); drawAroundWheels(); });
}

// ---------- Its group ----------

// The group it will show in on your lists, counting your other goals.
function getDraftGroupId() {
  const goal = getDraftAsGoal();
  const otherGoals = (data.goals ?? []).filter((each) => !each.completedDate && each.id !== goalBeingEditedId);
  return splitIntoGroups([...otherGoals, goal], { isWholeList: true }).find(({ members }) => members.includes(goal)).groupId;
}

function getDraftGroupName() {
  const groupId = getDraftGroupId();
  return draft.newGroupName ?? (groupId ? getGoalGroup(groupId).label : null);
}

function openGroupMenu() {
  const pickGroup = (groupId, newGroupName) => { Object.assign(draft, { groupId, newGroupName }); drawOptions(); };
  const pickedGroupId = draft.newGroupName ? undefined : getDraftGroupId();
  openActionMenu("Group", [
    ...listGroupIds().map((groupId) => ({ id: groupId, label: getGoalGroup(groupId).label, isPicked: groupId === pickedGroupId, run: () => pickGroup(groupId) })),
    { id: "none", label: "No group", isPicked: pickedGroupId === null, run: () => pickGroup(null) },
    { id: "new", icon: "plus", label: "New group", run: () => askForGroupName((name) => pickGroup(null, name)) },
  ]);
}

function deleteGoalBeingEdited() {
  sheet.hidden = true;
  deleteWithUndo("goal", goalBeingEditedId);
}

function togglePlan() {
  draft.isOnPlan = !draft.isOnPlan;
  if (draft.isOnPlan) draft.deadlineDate ??= daysFromToday(DEFAULT_DAYS_TO_GOAL); // a plan needs a last day
  if (draft.isOnPlan && isDaysPerWeek() && draft.timesPerWeek) draft.timesPerWeek = draft.perWeek;
  drawAroundWheels();
  if (draft.isOnPlan) setTimeout(() => sheet.scrollTo({ top: sheet.scrollHeight, behavior: isMotionReduced() ? "auto" : "smooth" }), 200); // the days open at the bottom
}

function changeTrainingDays(days) {
  Object.assign(draft, days);
  drawOptions();
}

// On: the race's distance, time and date (race-goals.js). Off: the numbers stay, and are yours to change.
function toggleRace() {
  draft.isMatchingRace = !draft.isMatchingRace;
  if (draft.isMatchingRace) {
    paceToKeep = null;
    const { miles, minutes, deadlineDate } = getRaceTarget(draft);
    const milesBefore = readDistance(draft).miles;
    draft.deadlineDate = deadlineDate;
    if (isClock() && draft.isStartSetByYou) draft.startValue = stretchStartTime(draft.startValue, milesBefore, miles);
    useNewFields(changeDistance(draft, { miles, minutes }), { isNewQuestion: true });
  }
  drawBody();
}

function toggleTime() {
  draft.isMatchingRace = false;
  paceToKeep = null;
  const { miles, minutes } = readDistance(draft);
  useNewFields(changeDistance(draft, { minutes: minutes == null ? suggestMinutes(getDraftAsGoal(), miles) : null }), { isNewQuestion: true });
  drawBody();
}

function toggleBodyweight() {
  const isBodyweight = readLift(draft).weight == null;
  useNewFields(makeLiftFields(getDraftAsGoal(), !isBodyweight), { isNewQuestion: true });
  drawBody();
}


// ============================================================
// Saving
// ============================================================

// A plan goal keeps its training days, its auto switch and its change history. The next-session
// target starts fresh when the goal itself, its deadline or its days change.
function addPlanning(savedGoal, existingGoal) {
  if (!draft.isOnPlan) { savedGoal.planning = null; return; }
  const oldPlanning = existingGoal?.planning;
  savedGoal.planning = {
    autoAdjust: null, changes: [], missStreak: 0, pendingChange: null, nextValue: null,
    ...oldPlanning,
    weekdays: [...draft.weekdays], timesPerWeek: draft.timesPerWeek,
  };
  const isSameGoal = oldPlanning && !hasGoalSubjectChanged(existingGoal, savedGoal);
  if (!isSameGoal) Object.assign(savedGoal.planning, { changes: [], missStreak: 0 }); // the old steps were about something else
  // Same goal, new starting point: replan from it and say so, with Undo.
  if (isSameGoal && isRampGoal(savedGoal) && getGoalStart(existingGoal) !== getGoalStart(savedGoal)) {
    const { startValue, startValueDate, isStartSetByYou } = existingGoal;
    replanFromNewStart(savedGoal, { startValue, startValueDate, isStartSetByYou });
    return;
  }
  const needsFreshRamp = !isSameGoal || existingGoal.target !== savedGoal.target || existingGoal.deadlineDate !== savedGoal.deadlineDate
    || JSON.stringify(oldPlanning.weekdays) !== JSON.stringify(savedGoal.planning.weekdays) || (oldPlanning.timesPerWeek ?? null) !== savedGoal.planning.timesPerWeek;
  if (needsFreshRamp && isRampGoal(savedGoal)) {
    savedGoal.planning.nextValue = makeStartingNextValue(savedGoal);
    savedGoal.planning.pendingChange = null;
  }
}

function shakeSaveButton() {
  if (!isMotionReduced()) element("goal-save-button").animate({ transform: ["none", "translateX(-7px)", "translateX(6px)", "translateX(-3px)", "none"] }, { duration: 320 });
}

function saveGoalDraft() {
  document.activeElement?.blur?.();
  if (!(draft.target > 0)) { element("goal-message").textContent = "Pick a goal number first"; shakeSaveButton(); return; }
  const existingGoal = findGoal(goalBeingEditedId);
  const savedGoal = getDraftAsGoal();
  const isStartMoved = !existingGoal || getGoalStart(existingGoal) !== getGoalStart(savedGoal) || existingGoal.startDate !== savedGoal.startDate;
  if (isStartMoved) savedGoal.startValueDate = getTodayCentralDate(); // logs from here on can only lift you above it
  if (!existingGoal || hasGoalSubjectChanged(existingGoal, savedGoal)) {
    // Checkpoints already behind you count as seen, so only new ones get confetti.
    savedGoal.celebratedCheckpointCount = getGoalProgress(savedGoal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
  }
  savedGoal.completedDate = null;
  const goalBefore = existingGoal && structuredClone(existingGoal);
  const planWeeksBefore = data.plan?.numberOfWeeks;
  const hadPlan = Boolean(data.plan);
  addPlanning(savedGoal, existingGoal);
  if (savedGoal.planning) stretchPlanToDate(savedGoal.deadlineDate);

  const progressBefore = takeWeekSnapshot();
  data.goals ??= [];
  const putGroupsBack = rememberGroups();
  if (draft.newGroupName) savedGoal.groupId = saveGoalGroup(null, { name: draft.newGroupName, subtitle: "" });
  const groupId = getGroupIdOfGoal(savedGoal);
  if (groupId) keepGroupOpen(isOpenedFromPlan ? "plan" : "progress", groupId); // so you see it land there
  const goalId = existingGoal?.id ?? newId();
  if (existingGoal) Object.assign(existingGoal, savedGoal);
  else data.goals.push({ ...savedGoal, id: goalId });
  saveData();
  buzz(12);
  sheet.hidden = true;
  if (existingGoal || isOpenedFromPlan) redrawCurrentTab(); else goToTab("progress", "goals"); // a new goal shows up on its list
  document.querySelector(`[data-row-id="goal-row:${goalId}"]`)?.classList.add("is-fresh");
  celebrateSavedChange(progressBefore, { title: existingGoal ? "Saved" : "Goal set", onUndo: undoSave });

  function undoSave() {
    putGroupsBack();
    if (goalBefore) data.goals = data.goals.map((goal) => (goal.id === goalId ? goalBefore : goal));
    else data.goals = data.goals.filter((goal) => goal.id !== goalId);
    if (savedGoal.planning) { if (hadPlan) data.plan.numberOfWeeks = planWeeksBefore; else data.plan = null; }
    saveData();
    redrawCurrentTab();
  }
}

element("goal-save-button").addEventListener("click", saveGoalDraft);


// ============================================================
// Taps
// ============================================================

function pickType(subjectId) {
  const isNewType = subjectId !== draft.subjectId;
  isTypeListOpen = false;
  if (isNewType) startFresh(subjectId, { exerciseName: draft.pickedExerciseName, kind: isOnlyDaysOrMinutes(subjectId) && OTHER_KIND_IDS.includes(draft.kind) ? draft.kind : undefined });
  markPickedType(sheet, subjectId);
  drawTop();
  if (!isNewType) return;
  drawMetrics();
  drawBody();
  floatInBody();
  sheet.scrollTo({ top: 0, behavior: isMotionReduced() ? "auto" : "smooth" });
}

const TAPS = {
  "toggle-types": () => { isTypeListOpen = !isTypeListOpen; drawTop(); },
  "pick-type": ({ type }) => (type === CUSTOM_TYPE ? askForNewType((newType) => { drawPage(); pickType(newType.id); }) : pickType(type)),
  idea: useIdea,
  exercise: ({ name }) => pickExercise(name),
  "other-exercise": () => openMovePicker(({ name }) => pickExercise(name)),
  metric: ({ value }, button) => {
    if (value === draft.kind) return;
    startFresh(draft.subjectId, { kind: value });
    pickSlideTab(button.closest(".slide-tabs"), value);
    drawTop();
    drawBody();
    floatInBody();
  },
  scope: ({ value }) => {
    if (value === draft.scope) return;
    startFresh(draft.subjectId, { kind: draft.kind, scope: value });
    redrawDialsKeepingSlide();
  },
  distance: ({ value }) => {
    const { miles, minutes } = readDistance(draft);
    const newMiles = Number(value);
    if (newMiles === miles) return;
    draft.isMatchingRace = false;
    // A race distance you have a time for gets a fresh goal time from it; any other keeps your pace, like the wheel does.
    const hasTimeForIt = measureGoal({ ...getDraftAsGoal(), kind: "faster", distanceMiles: newMiles, conditions: [] }) != null;
    paceToKeep = minutes == null ? null : hasTimeForIt ? suggestMinutes(getDraftAsGoal(), newMiles) / newMiles : minutes / miles;
    setDistance(newMiles);
    paceToKeep = null;
    turnedWheelId = null;
    redrawAfterTurn();
  },
  "swim-unit": () => {
    // Same distance, new unit: 1 lap = 25 yd.
    const isToLaps = getSwimGoalUnit(draft) === "yd";
    if (draft.kind === "farther") {
      const toNewUnit = (value) => (isToLaps ? Math.round(value / POOL_LAP_YARDS) : value * POOL_LAP_YARDS);
      draft.target = toNewUnit(draft.target);
      draft.startValue = toNewUnit(draft.startValue);
    }
    draft.swimUnit = isToLaps ? "laps" : "yd";
    drawBody();
  },
  now: openNowSheet,
  by: openDeadlineSheet,
  "give-time": ({ date }) => setDeadline(date),
  "toggle-time": toggleTime,
  "toggle-race": toggleRace,
  "toggle-bodyweight": toggleBodyweight,
  rule: openRuleSheet,
  checkpoints: openCheckpointSheet,
  group: openGroupMenu,
  delete: deleteGoalBeingEdited,
  "toggle-plan": togglePlan,
  "days-mode": ({ value }) => changeTrainingDays(switchTrainingMode(draft, value)),
  "days-circle": ({ day }) => changeTrainingDays(tapTrainingCircle(draft, Number(day))),
};

// The page is drawn again, and the highlight glides from where it was.
function redrawDialsKeepingSlide() {
  const oldStyle = element("goal-body").querySelector(".slide-tabs > i").style.cssText;
  drawBody();
  const slide = element("goal-body").querySelector(".slide-tabs > i");
  const newStyle = slide.style.cssText;
  slide.style.cssText = `${oldStyle};transition:none`;
  slide.getBoundingClientRect(); // so the browser sees the old spot first
  slide.style.cssText = newStyle;
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-goal-tap]");
  if (!button || !draft) return;
  buzz();
  TAPS[button.dataset.goalTap]?.(button.dataset, button);
});
