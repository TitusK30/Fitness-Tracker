// The goal builder: make a goal, or change one.
//   A blank one asks "What's the goal?": the types, and three ideas worked out from your own logs.
//   After that it is one page: what you measure, a climb from now to the goal, and number wheels for now, goal and by when.
//   Under it, one quiet line each: extra rules (reps, sets...), checkpoints, and putting it on your plan.
// Everything happens on a draft; nothing is stored until Save. All goal math is in goals.js and plan-progression.js.
import { data, saveData, newId, findActivityType, isSwimType, getAllExerciseNames, POOL_LAP_YARDS } from "./store.js";
import { getTodayCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { findMoveIdForActivityType, findMoveIdForExercise } from "./figures.js";
import {
  listTimedDistances, describeGoalDistance, getDistanceGoalMiles, isDistanceUnderTime, makeBestTimeGoal, YARDS_PER_MILE, findGoalKind, getGoalColor, getGoalUnit, getGoalUnitLabel, getGoalSubjectName, getSwimGoalUnit, measureGoal, measureGoalStart,
  hasStartingPoint, findStartFromLogs, getGoalStart, getGoalProgress, roundGoalValue, formatGoalValue, formatMinutesAsClock,
  findGoalCondition, getConditionsForGoal, toShownGoalValue, toStoredGoalValue, isSameExercise,
} from "./goals.js";
import { getWeightUnit, isMetricWeight, toShownWeight, toStoredWeight, getSwimUnit, toShownSwim, toStoredSwim } from "./units.js";
import {
  spreadDaysOverWeek, makeStartingNextValue, stretchPlanToDate, isRampGoal, replanFromNewStart, checkGoalRealism, buildSessionTargets, describeSessionTarget,
} from "./plan-progression.js";
import { buildWheelHtml, startWheels, setWheel, makeSteps } from "./wheel-picker.js";
import { buildTypeButtonsHtml, markPickedType, askForNewType, CUSTOM_TYPE } from "./type-buttons.js";
import { floatIn, isMotionReduced } from "./exercise-list.js";
import { openMovePicker } from "./move-picker.js";
import { buildInfoRowHtml } from "./session-list.js";
import { buildIconSvg } from "./icons.js";
import { openInfoSheet } from "./sheets.js";
import { showToast, hideToast } from "./undo-toast.js";
import { buzz } from "./haptics.js";
import { describeGoalTarget, getGoalMoveId, formatShortDate } from "./goal-screens.js";
import { redrawCurrentTab, goToTab, celebrateSavedChange, takeWeekSnapshot } from "./app.js";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const sheet = element("goal-sheet");
const infoBody = element("info-sheet").querySelector(".info-sheet-body");

const LIFT_SUBJECT_ID = "lift";
const EXERCISE_KIND_IDS = ["heavier", "reps"];
const ANY_TYPE = { id: "any", name: "Any", color: "#5b6b78", moveId: "jumpingjack" };
const DEFAULT_DAYS_TO_GOAL = 56;
const MOST_WEEKS_AWAY = 104;
const MOST_CHECKPOINTS = 5;
const EXERCISES_TO_TAP = 5;
const IDEAS_TO_SHOW = 3;
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SCOPE_LABELS = { one: "In one go", total: "Added up", week: "Every week" };

// A goal (see goals.js) plus four things only this screen needs: subjectId (the picked type),
// pickedExerciseName, isOnPlan and weekdays (the days you train for it).
let draft = null;
let draftWhenOpened = "";
let goalBeingEditedId = null;
let isOpenedFromPlan = false;
let isTypeListOpen = false;
let isMovingWheelItself = false; // the screen turned a wheel, not you


// ============================================================
// The draft
// ============================================================

const findGoal = (goalId) => (data.goals ?? []).find((goal) => goal.id === goalId);
const isExerciseKind = () => EXERCISE_KIND_IDS.includes(draft.kind);
const isClock = () => draft.kind === "faster";
const isDaysPerWeek = () => draft.kind === "showup" && draft.scope === "week";
const needsExercise = () => isExerciseKind() && !draft.exerciseName;
const isReady = () => Boolean(draft.subjectId) && !needsExercise();
const daysFromToday = (days) => addDaysToDate(getTodayCentralDate(), days);

function makeDraft(goalToEdit, isForPlan) {
  const newDraft = goalToEdit ? structuredClone(goalToEdit) : {
    kind: null, scope: "one", exerciseName: null, activityTypeId: "any",
    target: null, distanceMiles: 3.1, perWeek: 3, swimUnit: "yd",
    deadlineDate: daysFromToday(DEFAULT_DAYS_TO_GOAL), checkpointCount: 3, conditions: [],
  };
  newDraft.conditions ??= [];
  // Only an older swim distance goal stays in laps; anything else that turns into a swim goal uses yards.
  if (!(newDraft.kind === "farther" && isSwimType(newDraft.activityTypeId))) newDraft.swimUnit ??= "yd";
  newDraft.subjectId = goalToEdit ? findSubjectIdOfGoal(goalToEdit) : null;
  newDraft.pickedExerciseName = newDraft.exerciseName;
  newDraft.isOnPlan = isForPlan || Boolean(goalToEdit?.planning);
  newDraft.weekdays = goalToEdit?.planning?.weekdays ?? guessTrainingWeekdays();
  if (newDraft.isOnPlan) newDraft.deadlineDate ??= daysFromToday(DEFAULT_DAYS_TO_GOAL);
  if (goalToEdit) newDraft.startValue = getGoalStart(goalToEdit);
  return newDraft;
}

// The plan's own training days, or Mon Wed Fri for a new plan.
function guessTrainingWeekdays() {
  const plannedDays = Object.keys(data.plan?.days ?? {}).map(Number).filter((dayOfWeek) => [].concat(data.plan.days[dayOfWeek]).length);
  return plannedDays.length ? plannedDays.sort() : spreadDaysOverWeek(3);
}

// An older goal opens on the type it belongs to: a lift goal on Lift, a run goal on Run.
function findSubjectIdOfGoal(goal) {
  if (EXERCISE_KIND_IDS.includes(goal.kind) || goal.exerciseName) return LIFT_SUBJECT_ID;
  return goal.activityTypeId ?? "any";
}

// Weight and Reps for a lift, Distance and Best time for anything with miles or yards.
// Days and Minutes fit everything.
function getMetricKindIds(subjectId) {
  const fields = findActivityType(subjectId)?.fields ?? [];
  return [
    ...(subjectId === LIFT_SUBJECT_ID ? EXERCISE_KIND_IDS : []),
    ...(fields.includes("distance_miles") || fields.includes("yards") ? ["farther", "faster"] : []),
    "showup", "time",
  ];
}

// Sets kind, type, exercise and scope from the picked type and metric. Lift goals keep type "any"
// and an exercise name, like every lift goal saved before.
function applySubjectAndMetric(subjectId, kindId) {
  const isForExercise = EXERCISE_KIND_IDS.includes(kindId);
  const { scopes } = findGoalKind(kindId);
  // From "1,760 yd" (maybe with a time limit) to Best time: the distance and the time come along.
  const isDistanceToTime = kindId === "faster" && subjectId === draft.subjectId && draft.kind === "farther" && draft.scope === "one" && draft.target > 0;
  const timeLimit = isDistanceToTime && isDistanceUnderTime(draft) ? makeBestTimeGoal(getDraftAsGoal()).target : null;
  if (isDistanceToTime) draft.distanceMiles = getDistanceGoalMiles(draft);
  draft.subjectId = subjectId;
  draft.kind = kindId;
  draft.activityTypeId = isForExercise ? "any" : subjectId;
  draft.exerciseName = isForExercise ? draft.pickedExerciseName : null;
  if (!scopes.includes(draft.scope)) draft.scope = scopes[0];
  if (kindId === "faster" && !isDistanceToTime && !listTimedDistances(draft).some(({ miles }) => miles === draft.distanceMiles)) draft.distanceMiles = isSwimType(subjectId) ? 1 : 3.1;
  startNumbersOver();
  if (timeLimit) { draft.target = timeLimit; refreshStart(); }
}

// Another exercise, metric or distance: a new target, and "now" comes from your logs again.
function startNumbersOver() {
  if (isDaysPerWeek()) draft.deadlineDate ??= daysFromToday(DEFAULT_DAYS_TO_GOAL);
  dropRulesThatDontFit();
  draft.isStartSetByYou = false;
  draft.target = suggestTarget(getDraftAsGoal());
  refreshStart();
}

function dropRulesThatDontFit() {
  const allowedIds = getConditionsForGoal(draft).map((condition) => condition.id);
  draft.conditions = draft.conditions.filter((condition) => allowedIds.includes(condition.id));
}

function hasGoalSubjectChanged(oldGoal, newGoal) {
  const conditionsChanged = JSON.stringify(oldGoal.conditions ?? []) !== JSON.stringify(newGoal.conditions ?? []);
  return conditionsChanged || ["kind", "scope", "exerciseName", "activityTypeId", "distanceMiles", "perWeek"].some((fieldName) => oldGoal[fieldName] !== newGoal[fieldName])
    || getGoalUnit(oldGoal) !== getGoalUnit(newGoal);
}

const keepsOldStart = () => Boolean(goalBeingEditedId) && !hasGoalSubjectChanged(findGoal(goalBeingEditedId), draft);

// The draft as a goal that starts today (an edited goal that still measures the same thing keeps its start date).
function getDraftAsGoal() {
  const { subjectId, pickedExerciseName, isOnPlan, weekdays, ...goalFields } = draft;
  return { ...goalFields, startDate: keepsOldStart() ? draft.startDate : getTodayCentralDate() };
}

// "Now" is your logged best (a visible guess with nothing logged), until you turn that wheel yourself.
function refreshStart() {
  if (draft.isStartSetByYou && hasStartingPoint(draft)) return;
  draft.startValue = keepsOldStart() ? getGoalStart(findGoal(goalBeingEditedId)) : measureGoalStart(getDraftAsGoal());
}

const isBetter = (value, otherValue) => (isClock() ? value < otherValue : value > otherValue);
const isNowAGuess = () => hasStartingPoint(draft) && !draft.isStartSetByYou && !keepsOldStart() && findStartFromLogs(getDraftAsGoal()) == null;

// A starting target a little past your best, so most goals need one small turn.
function suggestTarget(goal) {
  const unit = getGoalUnit(goal);
  if (goal.scope === "total") return { mi: 100, yd: 25000, laps: 1000, min: 1000 }[unit] ?? 50;
  const best = goal.scope === "one" ? measureGoal(goal) : null;
  if (goal.kind === "heavier") return roundGoalValue(goal, best ? best + 10 : 135);
  if (goal.kind === "reps") return best ? best + 5 : 10;
  if (goal.kind === "faster") return roundGoalValue(goal, best ? best * 0.95 : goal.distanceMiles * (isSwimType(goal.activityTypeId) ? 40 : 10));
  if (goal.kind === "time") return best ? roundGoalValue(goal, best + 15) : 60;
  if (unit === "yd") return roundGoalValue(goal, best ? best + 200 : 1000);
  if (unit === "laps") return Math.round(best ?? 30) + 10;
  if (unit === "mi") return best ? Math.ceil(best + 1) : 3.1;
  return 50; // show up every week: the days per week are what counts
}


// ============================================================
// Opening and closing
// ============================================================

// forPlan: opened from the Plan tab, so "On my plan" starts switched on.
export function openGoalSheet(goalToEdit = null, { forPlan = false } = {}) {
  goalBeingEditedId = goalToEdit?.id ?? null;
  isOpenedFromPlan = forPlan;
  draft = makeDraft(goalToEdit, forPlan);
  draftWhenOpened = JSON.stringify(draft);
  isTypeListOpen = !goalToEdit;
  showSheet();
}

function showSheet() {
  hideToast();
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
  element("goal-title").textContent = !draft.subjectId ? "What's the goal?" : needsExercise() ? "Which lift?" : getGoalSubjectName(draft);
  element("goal-facts").innerHTML = `
    <button type="button" class="builder-fact" data-goal-tap="toggle-types" aria-expanded="${isTypeListOpen}">
      <i class="type-dot"></i><span>${escapeHtml(findActivityType(draft.subjectId)?.name ?? "Any workout")}</span>${buildIconSvg("down")}</button>
    ${isExerciseKind() && draft.exerciseName ? `<button type="button" class="builder-fact" data-goal-tap="other-exercise">${buildIconSvg("swap")}Exercise</button>` : ""}`;
  element("goal-facts").hidden = !draft.subjectId;
  element("goal-types").classList.toggle("is-open", isTypeListOpen);
  element("goal-message").textContent = "";
  element("goal-bar").hidden = !isReady();
}

// A row of choices with one highlight that slides to the picked one. choices: [[value, label]].
function buildSlideTabsHtml(tapName, choices, pickedValue) {
  return `
    <div class="slide-tabs" role="group"><i></i>${choices.map(([value, label]) => `
      <button type="button" data-goal-tap="${tapName}" data-value="${value}" aria-pressed="${value === pickedValue}">${label}</button>`).join("")}
    </div>`;
}

function placeSlide(tabs) {
  const picked = tabs.querySelector(`[aria-pressed="true"]`);
  tabs.firstElementChild.style.cssText = picked ? `width:${picked.offsetWidth}px;transform:translateX(${picked.offsetLeft}px)` : "opacity:0";
}

function pickSlideTab(button) {
  for (const each of button.parentElement.querySelectorAll("button")) each.setAttribute("aria-pressed", each === button);
  placeSlide(button.parentElement);
}

function drawMetrics() {
  const box = element("goal-metrics");
  box.hidden = !draft.subjectId;
  if (!draft.subjectId) return;
  box.innerHTML = buildSlideTabsHtml("metric", getMetricKindIds(draft.subjectId).map((kindId) => [kindId, findGoalKind(kindId).label]), draft.kind);
  placeSlide(box.firstElementChild);
}

function drawBody() {
  const body = element("goal-body");
  if (!draft.subjectId) { body.innerHTML = buildIdeasHtml(); return; }
  if (needsExercise()) { body.innerHTML = buildExerciseStartHtml(); return; }
  body.innerHTML = `
    ${buildDialCardHtml()}
    <div class="card fold-card goal-options">${buildOptionsHtml()}</div>`;
  body.querySelectorAll(".slide-tabs").forEach(placeSlide);
  startWheels(body, turnWheel);
  drawClimb();
  drawHint();
}

const floatInBody = () => floatIn([...element("goal-body").children]);


// ---------- The first page: ideas from your own logs ----------

// Three goals ready to go, skipping what you already have a goal for. Tap one to open it filled in.
function listIdeas() {
  const base = { scope: "one", activityTypeId: "any", exerciseName: null, distanceMiles: 3.1, perWeek: 3, swimUnit: "yd", conditions: [], startDate: getTodayCentralDate(), deadlineDate: draft.deadlineDate };
  const loggedExercises = listLoggedExercises();
  const makeLiftIdea = (exerciseName) => ({ ...base, kind: measureGoal({ ...base, kind: "heavier", exerciseName }) ? "heavier" : "reps", exerciseName });
  const hasLogged = (typeId) => data.workouts.some((workout) => workout.activityTypeId === typeId);
  const runPace = { ...base, kind: "faster", activityTypeId: "run" };
  const showUp = { ...base, kind: "showup", scope: "week" };

  const ideas = [
    ...loggedExercises.slice(0, 1).map(makeLiftIdea),
    ...(hasLogged("run") ? [measureGoal(runPace) ? runPace : { ...runPace, kind: "farther" }] : []),
    ...(hasLogged("swim") ? [{ ...base, kind: "farther", activityTypeId: "swim" }] : []),
    ...(hasLogged("bike") ? [{ ...base, kind: "farther", activityTypeId: "bike" }] : []),
    showUp,
    ...loggedExercises.slice(1, 2).map(makeLiftIdea),
    { ...runPace, kind: "farther" },
    { ...base, kind: "reps", exerciseName: "Push-up" },
  ];
  const isSameThing = (first, second) => first.kind === second.kind && first.activityTypeId === second.activityTypeId
    && (first.exerciseName === second.exerciseName || isSameExercise(first.exerciseName, second.exerciseName));
  const goalsGoing = (data.goals ?? []).filter((goal) => !goal.completedDate);
  return ideas.filter((idea, index) => ![...goalsGoing, ...ideas.slice(0, index)].some((other) => isSameThing(idea, other)))
    .slice(0, IDEAS_TO_SHOW).map((idea) => ({ ...idea, target: suggestTarget(idea) }));
}

function buildIdeasHtml() {
  const ideas = listIdeas();
  if (!ideas.length) return "";
  return `
    <h2 class="list-label">Ideas for you</h2>
    <div class="card session-card">${ideas.map((idea) => buildInfoRowHtml({
      name: getGoalSubjectName(idea), color: getGoalColor(idea), moveId: getGoalMoveId(idea),
      detailHtml: escapeHtml(idea.kind === "showup" ? `${idea.perWeek} days a week` : describeGoalTarget(idea)),
      attributes: `type="button" data-goal-tap="idea" data-kind="${idea.kind}" data-scope="${idea.scope}" data-type="${idea.activityTypeId}" data-exercise="${escapeHtml(idea.exerciseName ?? "")}"`,
    })).join("")}</div>`;
}

function useIdea({ kind, scope, type, exercise }) {
  draft.pickedExerciseName = exercise || null;
  draft.scope = scope;
  isTypeListOpen = false;
  applySubjectAndMetric(exercise ? LIFT_SUBJECT_ID : type, kind);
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
      const goal = { ...getDraftAsGoal(), exerciseName: name };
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
  draft.exerciseName = name;
  startNumbersOver();
  drawTop();
  drawBody();
  floatInBody();
  sheet.scrollTop = 0;
}


// ============================================================
// The climb and the wheels
// ============================================================

// Wheels show your units (kg, meters) and whole seconds; the draft keeps pounds, yards and minutes.
const toWheel = (value) => (isClock() ? Math.round(value * 60) : Math.round(toShownGoalValue(draft, value) * 100) / 100);
const fromWheel = (value) => (isClock() ? value / 60 : toStoredGoalValue(draft, value));
const formatWheelNumber = (value) => (isClock() ? formatMinutesAsClock(value / 60) : value.toLocaleString("en-US"));

// The numbers on the "now" and "goal" wheels. Anything between them can be typed.
function listWheelValues() {
  if (isClock()) {
    const miles = draft.distanceMiles;
    if (isSwimType(draft.activityTypeId)) { // 13 to 90 minutes a mile
      const swimStep = miles < 0.5 ? 5 : miles < 2 ? 15 : 60;
      return makeSteps(Math.ceil((miles * 780) / swimStep) * swimStep, Math.ceil((miles * 5400) / swimStep) * swimStep, swimStep);
    }
    const step = miles < 2 ? 5 : miles < 4 ? 15 : miles < 10 ? 30 : 60;
    return makeSteps(Math.ceil((miles * 120) / step) * step, Math.ceil((miles * 1500) / step) * step, step); // 2 to 25 minutes a mile
  }
  const unit = getGoalUnit(draft);
  if (draft.scope === "total") {
    return { mi: makeSteps(5, 3000, 5), yd: makeSteps(500, 200000, 500), laps: makeSteps(25, 5000, 25), min: makeSteps(30, 12000, 30) }[unit] ?? makeSteps(1, 500, 1);
  }
  if (unit === "lb") return isMetricWeight() ? makeSteps(2.5, 450, 2.5) : makeSteps(5, 1000, 5);
  return { mi: [...makeSteps(0.5, 50, 0.5), ...makeSteps(51, 200, 1)], yd: makeSteps(50, 10000, 50), laps: makeSteps(1, 400, 1), min: makeSteps(5, 600, 5) }[unit] ?? makeSteps(1, 200, 1);
}

const isDeadlineNeeded = () => draft.isOnPlan || isDaysPerWeek();
const getDaysToDeadline = () => (draft.deadlineDate ? countDaysBetween(getTodayCentralDate(), draft.deadlineDate) : null);

// "Feb 16", or "Feb '28" once it is more than a year away.
function formatDeadline(days) {
  const date = daysFromToday(days);
  return days <= 365 ? formatShortDate(date) : `${formatShortDate(date).split(" ")[0]} '${date.slice(2, 4)}`;
}

function buildDeadlineWheelHtml() {
  return buildWheelHtml({
    id: "by", label: "by", canType: false, value: getDaysToDeadline(), format: formatDeadline,
    values: [...(isDeadlineNeeded() ? [] : [null]), ...makeSteps(7, MOST_WEEKS_AWAY * 7, 7)],
  });
}

function buildDialCardHtml() {
  const { scopes } = findGoalKind(draft.kind);
  const unitText = isClock() || isDaysPerWeek() ? "" : getGoalUnitLabel(draft);
  const isSwimDistance = draft.kind === "farther" && isSwimType(draft.activityTypeId);
  const goalLabelHtml = isDaysPerWeek() ? `<span>days a week</span>`
    : isSwimDistance ? `<button type="button" data-goal-tap="swim-unit">goal, ${unitText}${buildIconSvg("swap")}</button>`
    : `<span>goal${unitText ? `, ${unitText}` : ""}</span>`;
  const usualDistances = listTimedDistances(draft);
  const isUsualDistance = usualDistances.some(({ miles }) => miles === draft.distanceMiles);
  const topTabsHtml = isClock()
    ? buildSlideTabsHtml("distance", [...usualDistances.map(({ miles, label }) => [miles, label]), ["other", isUsualDistance ? "Other" : describeGoalDistance(draft)]], isUsualDistance ? draft.distanceMiles : "other")
    : scopes.length > 1 ? buildSlideTabsHtml("scope", scopes.map((scope) => [scope, SCOPE_LABELS[scope]]), draft.scope) : "";

  const hasHours = isClock() && Math.max(draft.target, draft.startValue) >= 60; // "1:33:45" needs smaller numbers
  const numberWheel = (id, label, value) => buildWheelHtml({ id, label, value, values: listWheelValues(), format: formatWheelNumber, isClock: isClock() });
  const goalWheelHtml = isDaysPerWeek()
    ? buildWheelHtml({ id: "days", label: "days a week", values: makeSteps(1, 7, 1), value: draft.perWeek, canType: false })
    : numberWheel("goal", "goal", toWheel(draft.target));
  return `
    <div class="card dials goal-dials ${hasHours ? "has-long-numbers" : ""}">
      ${topTabsHtml}
      <button type="button" class="goal-climb" data-goal-tap="checkpoints" aria-label="Checkpoints">
        <svg viewBox="0 0 ${CLIMB_WIDTH} ${CLIMB_HEIGHT}" aria-hidden="true"><linearGradient id="climb-fade" x2="0" y2="1"><stop/><stop offset="1"/></linearGradient><path class="climb-hill" d="${CLIMB_PATH} V${CLIMB_HEIGHT} H${CLIMB_START[0]} Z"/><path class="climb-line" pathLength="1" d="${CLIMB_PATH}"/></svg>
        <span class="climb-start" style="${placeOnClimb(0)}"></span>
        ${Array.from({ length: MOST_CHECKPOINTS }, () => `<span class="climb-stop"><small></small><i></i></span>`).join("")}
        <span class="climb-flag" style="${placeOnClimb(1)}">${buildIconSvg("flag")}</span>
      </button>
      <div class="wheel-labels">
        ${hasStartingPoint(draft) ? "<span>now</span>" : ""}${goalLabelHtml}
        <label class="goal-date-label">by${buildIconSvg("calendar")}<input type="date" id="goal-date-input" aria-label="Pick an exact date" min="${daysFromToday(1)}" value="${draft.deadlineDate ?? ""}"></label>
      </div>
      <div class="wheels">
        ${hasStartingPoint(draft) ? numberWheel("now", "now", toWheel(draft.startValue)) : ""}${goalWheelHtml}<div class="goal-by">${buildDeadlineWheelHtml()}</div>
      </div>
      <div class="goal-hint"></div>
    </div>`;
}

// ---------- The climb: a hill from now to the goal, with a stop for every checkpoint ----------

const CLIMB_WIDTH = 320;
const CLIMB_HEIGHT = 88;
const CLIMB_START = [18, 76];
const CLIMB_BEND_1 = [130, 76];
const CLIMB_BEND_2 = [170, 30];
const CLIMB_END = [298, 30];
const CLIMB_PATH = `M${CLIMB_START} C${CLIMB_BEND_1} ${CLIMB_BEND_2} ${CLIMB_END}`;

// The spot on the hill that is this share of the way across (the curve moves about evenly from left to right).
function placeOnClimb(share) {
  const mix = (axis) => (1 - share) ** 3 * CLIMB_START[axis] + 3 * (1 - share) ** 2 * share * CLIMB_BEND_1[axis] + 3 * (1 - share) * share ** 2 * CLIMB_BEND_2[axis] + share ** 3 * CLIMB_END[axis];
  return `left:${(mix(0) / CLIMB_WIDTH) * 100}%;top:${(mix(1) / CLIMB_HEIGHT) * 100}%`;
}

function drawClimb() {
  if (!(draft.target > 0)) return;
  const goal = getDraftAsGoal();
  const { checkpoints } = getGoalProgress(goal);
  element("goal-body").querySelectorAll(".climb-stop").forEach((stop, index) => {
    const checkpoint = checkpoints[index];
    stop.style.cssText = placeOnClimb(checkpoint?.shareOfTheWay ?? 1);
    stop.classList.toggle("is-on", Boolean(checkpoint));
    stop.classList.toggle("is-hit", Boolean(checkpoint?.isHit));
    // Two stops can round to the same number (160, 160, 165): it is written once.
    if (checkpoint) stop.firstElementChild.textContent = checkpoint.value === checkpoints[index - 1]?.value ? "" : formatCheckpoint(goal, checkpoint.value);
  });
}

const formatCheckpoint = (goal, value) => (goal.kind === "faster" ? formatGoalValue(goal, value) : Number(formatGoalValue(goal, value)).toLocaleString("en-US"));

// ---------- One line under the wheels: what this goal asks of you ----------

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
  if (best != null && !isBetter(draft.target, best)) return `<b class="is-done">${buildIconSvg("check")} You already did ${formatGoalValue(goal, best)}</b>`;
  if (!isBetter(draft.target, draft.startValue)) return "Set the goal past where you are now";
  if (isNowAGuess()) return `Nothing logged yet, so set "now" yourself`;
  const { isTooFast, suggestedDate } = checkGoalRealism(goal);
  if (isTooFast && getDaysToDeadline() > 0) return `<button type="button" data-goal-tap="give-time" data-date="${suggestedDate}">That's a big jump. Make it ${formatDeadline(countDaysBetween(getTodayCentralDate(), suggestedDate))}</button>`;
  const gap = Math.abs(goal.target - goal.startValue);
  const gapText = isClock() ? `${formatMinutesAsClock(gap)} faster` : `+${formatCheckpoint(goal, gap)} ${unit}`;
  return `${gapText} ${describeTimeLeft()}`;
}

function drawHint() {
  const hint = element("goal-body").querySelector(".goal-hint");
  const hintHtml = buildHintHtml();
  if (hint && hint.dataset.shown !== hintHtml) { hint.innerHTML = hintHtml; hint.dataset.shown = hintHtml; }
}

// ---------- Turning a wheel ----------

let isRedrawWaiting = false;
let restTimer = null;

function turnWheel(wheelId, value) {
  if (isMovingWheelItself) return;
  if (wheelId === "goal") draft.target = value == null ? null : fromWheel(value);
  if (wheelId === "now" && value != null) { draft.startValue = fromWheel(value); draft.isStartSetByYou = true; }
  if (wheelId === "by") draft.deadlineDate = value == null ? null : daysFromToday(value);
  if (wheelId === "days") {
    draft.perWeek = value;
    if (draft.isOnPlan) draft.weekdays = spreadDaysOverWeek(value);
  }
  element("goal-message").textContent = "";
  redrawAroundWheels();
  clearTimeout(restTimer);
  restTimer = setTimeout(keepGuessBehindGoal, 400);
}

// Everything but the wheels themselves, at most once a frame.
function redrawAroundWheels() {
  if (isRedrawWaiting) return;
  isRedrawWaiting = true;
  requestAnimationFrame(() => {
    isRedrawWaiting = false;
    if (sheet.hidden || !isReady()) return;
    drawClimb();
    drawHint();
    drawOptions();
  });
}

function turnWheelItself(wheelId, value) {
  isMovingWheelItself = true;
  setWheel(element("goal-body"), wheelId, value);
  isMovingWheelItself = false;
}

// With nothing logged, "now" is a guess. If you pick a goal below it, the guess moves down too.
function keepGuessBehindGoal() {
  if (sheet.hidden || !isReady() || !(draft.target > 0) || !isNowAGuess() || isBetter(draft.target, draft.startValue)) return;
  refreshStart();
  showNewStart();
}

function showNewStart() {
  if (hasStartingPoint(draft)) turnWheelItself("now", toWheel(draft.startValue));
  redrawAroundWheels();
}

function setDeadline(date) {
  draft.deadlineDate = date;
  turnWheelItself("by", getDaysToDeadline());
  redrawAroundWheels();
}

element("goal-body").addEventListener("change", (event) => {
  if (event.target.id === "goal-date-input" && event.target.value > getTodayCentralDate()) setDeadline(event.target.value);
});

function pickDistance(miles) {
  draft.distanceMiles = miles;
  startNumbersOver();
  drawBody();
}

function openDistanceSheet() {
  if (isSwimType(draft.activityTypeId)) { openSwimDistanceSheet(); return; }
  openInfoSheet("Distance", buildWheelPageHtml("miles", buildWheelHtml({
    id: "distance", label: "miles", value: draft.distanceMiles, values: [...makeSteps(0.5, 30, 0.5), ...makeSteps(31, 150, 1)],
  })));
  startWheels(infoBody, (wheelId, miles) => { if (miles > 0) pickDistance(miles); });
}

function openSwimDistanceSheet() {
  openInfoSheet("Distance", buildWheelPageHtml(getSwimUnit() === "m" ? "meters" : "yards", buildWheelHtml({
    id: "distance", label: "distance", value: toShownSwim(Math.round(draft.distanceMiles * YARDS_PER_MILE)), values: makeSteps(50, 10000, 50), format: (value) => value.toLocaleString("en-US"),
  })));
  startWheels(infoBody, (wheelId, distance) => { if (distance > 0) pickDistance(toStoredSwim(distance) / YARDS_PER_MILE); });
}

const buildWheelPageHtml = (label, wheelHtml, extraHtml = "") => `
  <div class="exercise-editor goal-wheel-page" style="--type-color:${getGoalColor(draft)}">
    <div class="wheel-labels"><span>${label}</span></div>
    <div class="wheels">${wheelHtml}</div>
    ${extraHtml}
    <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
  </div>`;


// ============================================================
// The quiet lines: extra rules, checkpoints, the plan
// ============================================================

// How each extra rule reads. sheetLabel is over its wheel; "–" on the wheel means no rule.
const RULES = {
  reps: { name: "Reps in the set", sheetLabel: "reps or more", values: () => makeSteps(1, 50, 1), describe: (value) => `${value} or more`, none: "Any" },
  weight: { name: "Weight used", sheetLabel: () => `${getWeightUnit()} or more`, values: () => (isMetricWeight() ? makeSteps(2.5, 250, 2.5) : makeSteps(5, 600, 5)), describe: (value) => `${value} ${getWeightUnit()} or more`, none: "Any" },
  sets: { name: "Sets like that", sheetLabel: "sets in one workout", values: () => makeSteps(2, 10, 1), describe: (value) => `${value} in one workout`, none: "One" },
  underMinutes: { name: "Time limit", sheetLabel: "or faster", values: () => makeSteps(60, 6 * 3600, 60), describe: (value) => `Under ${formatMinutesAsClock(value / 60)}`, none: "None", isClock: true },
  minMiles: { name: "Shortest distance", sheetLabel: "miles or more", values: () => makeSteps(0.5, 50, 0.5), describe: (value) => `${value} mi`, none: "Any" },
  minMinutes: { name: "Shortest workout", sheetLabel: "minutes or more", values: () => makeSteps(5, 240, 5), describe: (value) => `${value} min`, none: "Any" },
};

const toRuleWheel = (ruleId, value) => (value == null ? null : ruleId === "weight" ? toShownWeight(value) : RULES[ruleId].isClock ? Math.round(value * 60) : value);
const fromRuleWheel = (ruleId, value) => (ruleId === "weight" ? toStoredWeight(value) : RULES[ruleId].isClock ? value / 60 : value);
const getRuleValue = (ruleId) => toRuleWheel(ruleId, draft.conditions.find((condition) => condition.id === ruleId)?.value);

function buildOptionRowHtml(attributes, label, valueText, isSet) {
  return `
    <button type="button" class="fold-toggle goal-option" ${attributes}>
      <span class="fold-label">${label}</span><span class="fold-value ${isSet ? "is-set" : ""}">${valueText}</span><span class="chevron">›</span>
    </button>`;
}

function buildOptionsHtml() {
  const rulesHtml = getConditionsForGoal(draft).map(({ id }) => {
    const value = getRuleValue(id);
    return buildOptionRowHtml(`data-goal-tap="rule" data-rule="${id}"`, RULES[id].name, value == null ? RULES[id].none : RULES[id].describe(value), value != null);
  }).join("");
  const checkpointCount = draft.checkpointCount ?? 0;
  return `
    ${rulesHtml}
    ${buildOptionRowHtml(`data-goal-tap="checkpoints"`, "Checkpoints", checkpointCount || "None", checkpointCount)}
    <div class="goal-plan ${draft.isOnPlan ? "is-open" : ""}">
      <button type="button" class="fold-toggle" data-goal-tap="toggle-plan" role="switch" aria-checked="${draft.isOnPlan}">
        <span class="fold-label">Put it on my plan</span><span class="switch ${draft.isOnPlan ? "on" : ""}"></span>
      </button>
      <div class="goal-plan-days"><div>
        <div class="day-circles">${WEEKDAY_NAMES.map((dayName, index) => `
          <button type="button" class="day-circle ${draft.weekdays.includes(index + 1) ? "is-on" : ""}" data-goal-tap="weekday" data-day="${index + 1}" aria-label="${dayName}" aria-pressed="${draft.weekdays.includes(index + 1)}">${dayName[0]}</button>`).join("")}
        </div>
        <p class="goal-plan-line">${describeFirstSession()}</p>
      </div></div>
    </div>`;
}

// Changes only what is different, so switches glide and rows under your finger stay put.
function drawOptions() {
  const box = element("goal-body").querySelector(".goal-options");
  if (!box) return;
  const fresh = document.createElement("div");
  fresh.innerHTML = buildOptionsHtml();
  const freshParts = fresh.querySelectorAll(".fold-value, .goal-plan, .switch, [role=switch], .day-circle, .goal-plan-line");
  box.querySelectorAll(".fold-value, .goal-plan, .switch, [role=switch], .day-circle, .goal-plan-line").forEach((part, index) => {
    const freshPart = freshParts[index];
    part.className = freshPart.className;
    for (const name of ["aria-checked", "aria-pressed"]) if (freshPart.hasAttribute(name)) part.setAttribute(name, freshPart.getAttribute(name));
    if (!part.children.length && part.textContent !== freshPart.textContent) part.textContent = freshPart.textContent;
  });
}

// "Starts Wed with 3 × 5 @ 160 lb"
function describeFirstSession() {
  if (!draft.isOnPlan || !(draft.target > 0)) return "";
  const goal = getDraftAsGoal();
  addPlanning(goal, findGoal(goalBeingEditedId));
  const [firstSession] = buildSessionTargets(goal);
  if (!firstSession) return "No training days before that date";
  const dayName = firstSession.date === getTodayCentralDate() ? "today" : new Date(`${firstSession.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  return `Next up ${dayName}${firstSession.value == null ? "" : `: ${escapeHtml(describeSessionTarget(goal, firstSession.value))}`}`;
}

function openRuleSheet({ rule: ruleId }) {
  const rule = RULES[ruleId];
  openInfoSheet(rule.name, buildWheelPageHtml(typeof rule.sheetLabel === "function" ? rule.sheetLabel() : rule.sheetLabel, buildWheelHtml({
    id: "rule", label: rule.name, values: [null, ...rule.values()], value: getRuleValue(ruleId), isClock: rule.isClock,
    format: rule.isClock ? (seconds) => formatMinutesAsClock(seconds / 60) : String,
  }), `<p class="goal-plan-line">– means no rule</p>`));
  startWheels(infoBody, (wheelId, value) => {
    draft.conditions = draft.conditions.filter((condition) => condition.id !== ruleId);
    if (value) draft.conditions.push({ id: findGoalCondition(ruleId).id, value: fromRuleWheel(ruleId, value) });
    // Your best can be another number once a rule counts, so "now" follows.
    const startBefore = draft.startValue;
    refreshStart();
    if (draft.startValue !== startBefore) showNewStart(); else redrawAroundWheels();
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
  startWheels(infoBody, (wheelId, count) => { draft.checkpointCount = count; drawList(); redrawAroundWheels(); });
}

function togglePlan() {
  draft.isOnPlan = !draft.isOnPlan;
  if (draft.isOnPlan && !draft.deadlineDate) setDeadline(daysFromToday(DEFAULT_DAYS_TO_GOAL)); // a plan needs a last day
  if (draft.isOnPlan && isDaysPerWeek()) draft.weekdays = spreadDaysOverWeek(draft.perWeek);
  redrawDeadlineWheel();
  drawOptions();
  if (draft.isOnPlan) setTimeout(() => sheet.scrollTo({ top: sheet.scrollHeight, behavior: isMotionReduced() ? "auto" : "smooth" }), 200); // the days open at the bottom
}

// "No date" is only on the wheel when the goal can do without one.
function redrawDeadlineWheel() {
  const holder = element("goal-body").querySelector(".goal-by");
  holder.innerHTML = buildDeadlineWheelHtml();
  startWheels(holder, turnWheel);
}

function toggleWeekday({ day }) {
  const dayOfWeek = Number(day);
  if (draft.weekdays.length === 1 && draft.weekdays[0] === dayOfWeek) return; // keep at least one day
  draft.weekdays = draft.weekdays.includes(dayOfWeek) ? draft.weekdays.filter((each) => each !== dayOfWeek) : [...draft.weekdays, dayOfWeek].sort();
  drawOptions();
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
    weekdays: [...draft.weekdays],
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
    || JSON.stringify(oldPlanning.weekdays) !== JSON.stringify(savedGoal.planning.weekdays);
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
  dropRulesThatDontFit();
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

// A new type keeps the metric when it still fits, else takes the first one that does.
function pickType(subjectId) {
  const isNewType = subjectId !== draft.subjectId;
  isTypeListOpen = false;
  if (isNewType) {
    const metricKindIds = getMetricKindIds(subjectId);
    applySubjectAndMetric(subjectId, metricKindIds.includes(draft.kind) ? draft.kind : metricKindIds[0]);
  }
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
    applySubjectAndMetric(draft.subjectId, value);
    pickSlideTab(button);
    drawTop();
    drawBody();
    floatInBody();
  },
  scope: ({ value }) => {
    if (value === draft.scope) return;
    draft.scope = value;
    startNumbersOver();
    redrawDialsKeepingSlide();
  },
  distance: ({ value }) => {
    if (value === "other") { openDistanceSheet(); return; }
    if (Number(value) === draft.distanceMiles) return;
    draft.distanceMiles = Number(value);
    startNumbersOver();
    redrawDialsKeepingSlide();
  },
  "swim-unit": () => {
    // Same distance, new unit: 1 lap = 25 yd.
    const isToLaps = getSwimGoalUnit(draft) === "yd";
    const toNewUnit = (value) => (isToLaps ? Math.round(value / POOL_LAP_YARDS) : value * POOL_LAP_YARDS);
    draft.target = toNewUnit(draft.target);
    draft.startValue = toNewUnit(draft.startValue);
    draft.swimUnit = isToLaps ? "laps" : "yd";
    drawBody();
  },
  "give-time": ({ date }) => setDeadline(date),
  rule: openRuleSheet,
  checkpoints: openCheckpointSheet,
  "toggle-plan": togglePlan,
  weekday: toggleWeekday,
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
