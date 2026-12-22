// The Goals tab (goals, awards, records), the goal builder sheet, and the goal strip on Today and Plan.
// Tap-first: tiles, chips, steppers and a date picker. The only typing is optional.
import { data, saveData, getAllActivityTypes, findActivityType, isSwimType, POOL_LAP_YARDS } from "./store.js";
import { buildIconSvg, buildActionRowHtml } from "./icons.js";
import { getTodayCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { buildFigureSvg, findMoveIdForActivityType, findMoveIdForExercise } from "./figures.js";
import {
  GOAL_KINDS, RACE_DISTANCES, findGoalKind, getGoalColor, getGoalUnit, getGoalSubjectName, measureGoal, measureGoalStart,
  hasStartingPoint, findStartFromLogs, getGoalStart, getGoalProgress, roundGoalValue, formatGoalValue, formatMinutesAsClock,
  computeAwardLadders, getEarnedAwardKeys, findPersonalRecords, findGoalCondition, getConditionsForGoal, getSwimGoalUnit,
  getGoalUnitLabel, toShownGoalValue, toStoredGoalValue,
} from "./goals.js";
import { formatWeight, isMetricWeight, getWeightUnit, getSwimUnitName, toShownWeight, toStoredWeight } from "./units.js";
import { openMovePicker } from "./move-picker.js";
import { spreadDaysOverWeek, makeStartingNextValue, stretchPlanToDate, isRampGoal, replanFromNewStart } from "./plan-progression.js";
import { buildStartingPointHtml, readStartingPointTap, readStartingPointTyped } from "./starting-point.js";
import { buildTypedClockHtml, buildTypedNumberHtml } from "./typed-number.js";
import { buildHeaderBandHtml, buildFigureStageHtml, redrawCurrentTab, celebrateSavedChange, takeWeekSnapshot } from "./app.js";
import { openInfoSheet } from "./sheets.js";
import { buildInfoRowHtml, buildBigNumbersHtml } from "./session-list.js";
import { buildRingAttributes } from "./ring-animation.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { deleteWithUndo } from "./trash.js";
import { buildBestsViewHtml, buildRaceForecastHtml, takeNewBests } from "./insights-screens.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const element = (id) => document.getElementById(id);
const GRAY = "#5b6b78";

let goalsTabView = "goals"; // "goals", "awards" or "bests"
let isShowingDoneGoals = false;
let goalDraft = null;       // the goal being built in the sheet
let goalBeingEditedId = null;
let isGoalSheetForPlan = false; // opened from the Plan tab: also picks training days

function getGoals() {
  if (!data.goals) data.goals = [];
  return data.goals;
}

function findGoal(goalId) {
  return getGoals().find((goal) => goal.id === goalId);
}

// The figure for a goal: the lift itself, the activity type, or the kind's own figure.
export function getGoalMoveId(goal) {
  if (goal.exerciseName) return findMoveIdForExercise(goal.exerciseName);
  if (goal.activityTypeId && goal.activityTypeId !== "any") {
    return findMoveIdForActivityType(goal.activityTypeId, findActivityType(goal.activityTypeId)?.name);
  }
  return findGoalKind(goal.kind).moveId;
}

export function formatShortDate(centralDate) {
  return new Date(`${centralDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}

function formatNumber(number) {
  if (number >= 1000) return `${Math.round(number / 100) / 10}k`;
  return String(Math.round(number * 10) / 10);
}

// "225 lb", "13.1 mi", "3×/wk", "5K in 24:00"
export function describeGoalTarget(goal) {
  if (goal.kind === "faster") {
    const raceLabel = RACE_DISTANCES.find((raceDistance) => raceDistance.miles === goal.distanceMiles)?.label ?? `${goal.distanceMiles} mi`;
    return `${raceLabel} in ${formatMinutesAsClock(goal.target)}`;
  }
  const conditionsText = describeGoalConditions(goal).map((conditionText) => ` ${conditionText}`).join("");
  if (goal.kind === "showup" && goal.scope === "week") return `${goal.perWeek}×/wk${conditionsText}`;
  return `${formatGoalValue(goal, goal.target)} ${getGoalUnitLabel(goal)}${conditionsText}`;
}

// The goal's extra conditions, short: "× 5 reps", "@ 135 lb", "× 3 sets", "in 24:00", "30+ min".
function describeGoalConditions(goal) {
  const allowedIds = getConditionsForGoal(goal).map((condition) => condition.id);
  return (goal.conditions ?? []).filter((condition) => allowedIds.includes(condition.id)).map((condition) => {
    const value = formatNumber(condition.value);
    if (condition.id === "reps") return `× ${value} reps`;
    if (condition.id === "weight") return `@ ${formatWeight(condition.value)}`;
    if (condition.id === "sets") return `× ${value} sets`;
    if (condition.id === "underMinutes") return `in ${formatMinutesAsClock(condition.value)}`;
    if (condition.id === "minMiles") return `${value}+ mi`;
    return `${value}+ min`;
  });
}

function getScopeTag(goal) {
  if (goal.planning) return "On plan";
  if (goal.kind === "farther" || goal.kind === "time") return goal.scope === "total" ? "Total" : "One go";
  if (goal.kind === "showup") return goal.scope === "total" ? "Total" : `${goal.perWeek}×/wk`;
  return "";
}


// ============================================================
// Goals tab
// ============================================================

export function showGoalsView(view) {
  goalsTabView = view;
}

export function drawGoalsTab() {
  const earnedMedalCount = getEarnedAwardKeys().length;
  const viewSwitchHtml = `
    <div class="band-switch">
      <button class="${goalsTabView === "goals" ? "selected" : ""}" data-goal-action="switch-view" data-view="goals">Goals</button>
      <button class="${goalsTabView === "awards" ? "selected" : ""}" data-goal-action="switch-view" data-view="awards">Awards</button>
      <button class="${goalsTabView === "bests" ? "selected" : ""}" data-goal-action="switch-view" data-view="bests">Bests</button>
    </div>`;
  const medalCountHtml = `<button class="medal-count" data-goal-action="switch-view" data-view="awards">${buildMedalIconSvg()}<b>${earnedMedalCount}</b></button>`;
  return `
    ${buildHeaderBandHtml("Goals", "", medalCountHtml, viewSwitchHtml)}
    <div class="tab-body">${{ goals: () => buildRaceForecastHtml() + buildGoalListHtml(), awards: buildAwardsHtml, bests: buildBestsViewHtml }[goalsTabView]()}</div>`;
}

function buildMedalIconSvg() {
  return `<svg viewBox="0 0 24 24" class="medal-icon"><path d="M7 2h4l1 5-3 1zM17 2h-4l-1 5 3 1z" fill="#3d9be9"/><circle cx="12" cy="15" r="6.5" fill="#ffd25a"/><circle cx="12" cy="15" r="4" fill="none" stroke="#c98a12" stroke-width="1.4"/></svg>`;
}

function buildGoalListHtml() {
  const goals = getGoals();
  const activeGoals = goals.filter((goal) => !goal.completedDate)
    .sort((a, b) => (a.deadlineDate ?? "9999").localeCompare(b.deadlineDate ?? "9999"));
  const doneGoals = goals.filter((goal) => goal.completedDate).sort((a, b) => b.completedDate.localeCompare(a.completedDate));

  if (goals.length === 0) {
    return `
      <div class="card hero-card goal-empty">
        <div class="goal-kind-parade">${GOAL_KINDS.map((goalKind) => buildFigureStageHtml(goalKind.moveId)).join("")}</div>
        <button class="primary-button" data-goal-action="new-goal">+ New goal</button>
      </div>`;
  }
  const buildRowsHtml = (someGoals) => `<div class="card session-card">${someGoals.map(buildGoalRowHtml).join("")}</div>`;
  return `
    ${activeGoals.length ? buildRowsHtml(activeGoals) : ""}
    <button class="add-workout-button" data-goal-action="new-goal">+ New goal</button>
    ${doneGoals.length ? `
      <button class="done-goals-toggle ${isShowingDoneGoals ? "is-open" : ""}" data-goal-action="toggle-done-goals">
        <span>Done</span><b>${doneGoals.length}</b><span class="chevron">›</span>
      </button>
      ${isShowingDoneGoals ? buildRowsHtml(doneGoals) : ""}` : ""}`;
}

// One goal on one line: a ring filling around its figure, the name, "150 / 185 lb", and the days left.
// Tap it for its page: the track with checkpoints, the dates, Edit and Delete.
function buildGoalRowHtml(goal) {
  const progress = getGoalProgress(goal);
  const isCompleted = Boolean(goal.completedDate) || progress.isDone;
  const daysLeftHtml = isCompleted ? `<b class="goal-days done">✓</b>`
    : progress.daysLeft == null ? `<span class="chevron">›</span>`
    : `<b class="goal-days ${progress.paceState}">${progress.daysLeft < 0 ? "Past" : `${progress.daysLeft}<small>${progress.daysLeft === 1 ? "day" : "days"}</small>`}</b>`;
  return buildInfoRowHtml({
    name: getGoalSubjectName(goal), detailHtml: buildGoalNumbersHtml(goal, progress), color: getGoalColor(goal),
    figureHtml: buildGoalRingHtml(goal, progress, isCompleted), rightHtml: daysLeftHtml,
    rowId: `goal-row:${goal.id}`, attributes: `data-goal-action="open-goal" data-goal-id="${goal.id}"`,
  });
}

function buildGoalNumbersHtml(goal, progress) {
  if (goal.kind === "faster") return `<b>${formatGoalValue(goal, progress.current)}</b> → ${escapeHtml(describeGoalTarget(goal))}`;
  if (goal.kind === "showup" && goal.scope === "week") return `<b>${progress.current ?? 0}</b> / ${progress.target} wk at ${goal.perWeek}×`;
  return `<b>${formatGoalValue(goal, progress.current ?? 0)}</b> / ${formatGoalValue(goal, progress.target)} ${progress.unit}`;
}

function buildGoalRingHtml(goal, progress, isCompleted) {
  const ringLength = 2 * Math.PI * 27;
  const shareDone = isCompleted ? 1 : progress.fraction;
  return `
    <span class="goal-ring" style="--goal-color:${getGoalColor(goal)}">
      <svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="27" class="ring-track"/>
        ${shareDone ? `<circle cx="30" cy="30" r="27" class="goal-ring-fill" ${goal.id ? buildRingAttributes(`goal:${goal.id}`, shareDone) : ""} stroke-dasharray="${ringLength * shareDone} ${ringLength}"/>` : ""}</svg>
      ${buildFigureSvg(getGoalMoveId(goal), { isStill: true })}
    </span>`;
}

// The goal's page (and the preview while you build one): numbers, track, checkpoints, dates.
function buildGoalDetailsHtml(goal) {
  const progress = getGoalProgress(goal);
  const isCompleted = Boolean(goal.completedDate) || progress.isDone;
  const tags = [findGoalKind(goal.kind).label, getScopeTag(goal), ...describeGoalConditions(goal),
    !isCompleted && progress.daysLeft != null && (progress.daysLeft < 0 ? "Past its date" : `${progress.daysLeft} days left`)].filter(Boolean);
  const checkpointChipsHtml = progress.checkpoints.map((checkpoint) => `
    <span class="checkpoint-chip ${checkpoint.isHit ? "hit" : ""}">
      <i></i>${formatGoalValue(goal, checkpoint.value)}${checkpoint.date ? `<small>${formatShortDate(checkpoint.date)}</small>` : ""}
    </span>`).join("");
  return `
    <div class="goal-page" style="--goal-color:${getGoalColor(goal)}">
      <div class="goal-page-numbers">${buildGoalNumbersHtml(goal, progress)}</div>
      <p class="goal-page-tags">${escapeHtml(tags.join(" · "))}</p>
      ${buildGoalTrackHtml(progress, isCompleted)}
      ${checkpointChipsHtml ? `<div class="checkpoint-chips">${checkpointChipsHtml}</div>` : ""}
      ${goal.deadlineDate ? `<div class="goal-dates"><span>${buildStartTagHtml(goal, progress)}${formatShortDate(goal.startDate)}</span><span>${buildIconSvg("flag")} ${formatShortDate(goal.deadlineDate)}</span></div>` : ""}
    </div>`;
}

function openGoalPage(goal) {
  const attributes = (action) => `data-goal-action="${action}" data-goal-id="${goal.id}" data-closes-sheet`;
  openInfoSheet(getGoalSubjectName(goal), `
    <div class="session-sheet" style="--type-color:${getGoalColor(goal)}">
      <span class="session-sheet-figure">${buildFigureSvg(getGoalMoveId(goal))}</span>
      ${buildGoalDetailsHtml(goal)}
      ${buildActionRowHtml([
        { icon: "edit", label: "Edit", attributes: attributes("edit-goal") },
        { icon: "trash", label: "Delete", isDanger: true, attributes: attributes("delete-goal") },
      ])}
    </div>`);
}

setRowActionsFinder("goal-row", (rowId) => {
  const goal = findGoal(rowId.slice("goal-row:".length));
  return goal ? { title: getGoalSubjectName(goal), runDone: null, actions: [
    { id: "edit", label: "Edit", run: () => openGoalSheet(goal) },
    { id: "delete", label: "Delete", isDanger: true, run: () => deleteGoal(goal.id) },
  ] } : null;
});

// "▶ 185 ·" in front of the start date, for goals that start from a number.
export function buildStartTagHtml(goal, progress) {
  return hasStartingPoint(goal) ? `${buildIconSvg("play")} ${formatGoalValue(goal, progress.start)} · ` : "";
}

export function buildGoalTrackHtml(progress, isCompleted) {
  const markersHtml = progress.checkpoints.map((checkpoint) =>
    `<i class="track-diamond ${checkpoint.isHit ? "hit" : ""}" style="left:${checkpoint.shareOfTheWay * 100}%"></i>`).join("");
  return `
    <div class="goal-track">
      <span class="goal-fill" style="width:${(isCompleted ? 1 : progress.fraction) * 100}%"></span>
      ${markersHtml}
      <i class="track-flag ${isCompleted ? "hit" : ""}">${buildIconSvg("flag")}</i>
    </div>`;
}

function deleteGoal(goalId) {
  deleteWithUndo("goal", goalId);
}


// ---------- Goal strip: little rings on Today and Plan ----------

// Shorter caption for the small Today tiles: "6.2 mi in 1:00:00" -> "6.2 mi · 1h", "24.9 mi in 1:20:00" -> "24.9 mi · 1h20".
function shortenGoalCaption(fullCaption) {
  return fullCaption
    .replace(/(\d+):(\d\d):00/g, (_match, hours, minutes) => (minutes === "00" ? `${hours}h` : `${hours}h${minutes}`))
    .replace(/ in /g, " · ");
}

export function buildGoalStripHtml() {
  const activeGoals = getGoals().filter((goal) => !goal.completedDate);
  if (activeGoals.length === 0) {
    return `<button class="goal-strip-empty" data-action="go-tab" data-tab="goals"><span>${buildIconSvg("target")}</span> Set a goal</button>`;
  }
  const ringCircumference = 2 * Math.PI * 25;
  return `
    <div class="goal-strip">
      ${activeGoals.map((goal) => {
        const progress = getGoalProgress(goal);
        const filledLength = ringCircumference * (progress.isDone ? 1 : progress.fraction);
        return `
          <button class="goal-mini" data-action="go-tab" data-tab="goals" style="--goal-color:${getGoalColor(goal)}">
            <span class="goal-mini-ring">
              <svg viewBox="0 0 56 56"><circle cx="28" cy="28" r="25" class="ring-track"/>
                ${filledLength ? `<circle cx="28" cy="28" r="25" class="goal-ring-fill" stroke-dasharray="${filledLength} ${ringCircumference}"/>` : ""}</svg>
              ${buildFigureSvg(getGoalMoveId(goal), { isStill: true })}
            </span>
            <span class="goal-mini-name">${escapeHtml(getGoalSubjectName(goal))}</span>
            <small>${escapeHtml(shortenGoalCaption(describeGoalTarget(goal)))}</small>
          </button>`;
      }).join("")}
      <button class="goal-mini add" data-action="go-tab" data-tab="goals"><span class="goal-mini-ring">+</span><span class="goal-mini-name">Goals</span></button>
    </div>`;
}


// ============================================================
// Awards and records
// ============================================================

// A medal's number, in kilograms for the weight ladder when you picked them.
const formatStep = (ladder, step) => formatNumber(ladder.unit === "lb" ? Math.round(toShownWeight(step)) : step);

// The next medal of a ladder, and how far along you are (0 to 1). A finished ladder is full.
function getNextMedal(ladder) {
  const nextStep = ladder.steps[ladder.earnedStepCount];
  if (nextStep == null) return { label: "★", shareDone: 1 };
  const previousStep = ladder.steps[ladder.earnedStepCount - 1] ?? 0;
  return {
    label: ladder.stepLabels?.[ladder.earnedStepCount] ?? formatStep(ladder, nextStep),
    shareDone: Math.min(Math.max((ladder.value - previousStep) / (nextStep - previousStep), 0), 1),
  };
}

const formatLadderValue = (ladder) => (ladder.unit === "lb" ? formatWeight(ladder.value) : `${formatNumber(ladder.value)}${ladder.unit ? ` ${ladder.unit}` : ""}`);

// One line per kind of medal: your number, and a ring filling toward the next one. Tap it to see them all.
function buildAwardRowHtml(ladder) {
  const { label, shareDone } = getNextMedal(ladder);
  return buildInfoRowHtml({
    name: ladder.name, color: ladder.color, moveId: ladder.moveId,
    detailHtml: `${formatLadderValue(ladder)}${ladder.earnedStepCount ? ` · ${ladder.earnedStepCount} ${ladder.earnedStepCount === 1 ? "medal" : "medals"}` : ""}`,
    rightHtml: `<span class="medal next mini ${shareDone === 1 ? "earned" : ""}" style="--medal-color:${ladder.color};--share:${shareDone * 360}deg"><span>${label}</span></span>`,
    attributes: `data-goal-action="open-award" data-award="${escapeHtml(ladder.name)}"`,
  });
}

function openAwardPage(ladder) {
  const nextMedal = getNextMedal(ladder);
  const medalsHtml = ladder.steps.map((step, stepIndex) => {
    const label = ladder.stepLabels?.[stepIndex] ?? formatStep(ladder, step);
    if (stepIndex < ladder.earnedStepCount) return `<span class="medal earned">${label}</span>`;
    if (stepIndex === ladder.earnedStepCount) return `<span class="medal next" style="--share:${nextMedal.shareDone * 360}deg"><span>${label}</span></span>`;
    return `<span class="medal">${label}</span>`;
  }).join("");
  openInfoSheet(ladder.name, `
    <div class="session-sheet" style="--type-color:${ladder.color};--medal-color:${ladder.color}">
      <span class="session-sheet-figure">${buildFigureSvg(ladder.moveId)}</span>
      <div class="session-sheet-detail">${buildBigNumbersHtml([ladder.unit ? formatLadderValue(ladder) : `${formatLadderValue(ladder)} so far`, `${ladder.earnedStepCount} of ${ladder.steps.length} medals`])}</div>
      <div class="medal-row">${medalsHtml}</div>
    </div>`);
}

function buildAwardsHtml() {
  const recordsHtml = findPersonalRecords().map((record) => {
    const moveId = record.exerciseName ? findMoveIdForExercise(record.exerciseName)
      : findMoveIdForActivityType(record.activityTypeId, findActivityType(record.activityTypeId)?.name);
    return buildInfoRowHtml({
      name: record.name, color: findActivityType(record.exerciseName ? "lift" : record.activityTypeId)?.color ?? "#5b6b78", moveId,
      rightHtml: `<b class="row-value">${escapeHtml(record.valueText)}</b>`,
    });
  }).join("");
  return `
    <div class="card session-card">${computeAwardLadders().map(buildAwardRowHtml).join("")}</div>
    ${recordsHtml ? `<h2 class="list-label">Personal records</h2><div class="card session-card">${recordsHtml}</div>` : ""}`;
}


// ============================================================
// What a new log finished: goals hit, checkpoints, medals, new bests (what-moved.js shows them)
// ============================================================

// Marks everything new as seen, so it is only celebrated once, and hands it back.
export function settleGoalsAndAwards() {
  const goalsHit = [];
  const checkpoints = [];
  for (const goal of getGoals().filter((eachGoal) => !eachGoal.completedDate)) {
    const progress = getGoalProgress(goal);
    const hitCount = progress.checkpoints.filter((checkpoint) => checkpoint.isHit).length;
    if (progress.isDone) {
      goal.completedDate = getTodayCentralDate();
      goalsHit.push(goal);
    } else if (hitCount > (goal.celebratedCheckpointCount ?? 0)) {
      checkpoints.push({ goal, hitCount, totalCount: progress.checkpoints.length });
    }
    goal.celebratedCheckpointCount = hitCount;
  }

  const newMedals = computeAwardLadders().flatMap((ladder) => ladder.steps.slice(0, ladder.earnedStepCount)
    .map((step, stepIndex) => ({ key: `${ladder.id}:${step}`, name: `${ladder.name} ${ladder.stepLabels?.[stepIndex] ?? formatStep(ladder, step)}` })))
    .filter((medal) => !data.seenAwardKeys.includes(medal.key));
  data.seenAwardKeys = getEarnedAwardKeys();
  saveData();
  return { goalsHit, checkpoints, medals: newMedals.map((medal) => medal.name), bests: takeNewBests() };
}

// Medals you already had before this update arrive quietly, not as a burst of confetti.
if (!data.seenAwardKeys) {
  data.seenAwardKeys = getEarnedAwardKeys();
  saveData();
}


// ============================================================
// Goal builder sheet
// ============================================================

const DEADLINE_CHOICES = [
  { label: "4 wk", days: 28 }, { label: "8 wk", days: 56 }, { label: "12 wk", days: 84 },
  { label: "6 mo", days: 182 }, { label: "1 yr", days: 365 },
];

// forPlan: opened from the Plan tab, so it also picks the days you train and needs a deadline.
export function openGoalSheet(goalToEdit = null, { forPlan = false } = {}) {
  goalBeingEditedId = goalToEdit?.id ?? null;
  isGoalSheetForPlan = forPlan;
  goalDraft = goalToEdit ? { ...goalToEdit, conditions: (goalToEdit.conditions ?? []).map((condition) => ({ ...condition })) } : {
    kind: null, scope: "one", exerciseName: null, activityTypeId: "any",
    target: null, distanceMiles: 3.1, perWeek: 3, swimUnit: "yd",
    deadlineDate: addDaysToDate(getTodayCentralDate(), 56), checkpointCount: 3, conditions: [],
  };
  // Only an older swim distance goal stays in laps; anything else that turns into a swim goal uses yards.
  if (!(goalDraft.kind === "farther" && isSwimType(goalDraft.activityTypeId))) goalDraft.swimUnit ??= "yd";
  if (forPlan) {
    goalDraft.deadlineDate ??= addDaysToDate(getTodayCentralDate(), 56);
    goalDraft.planningWeekdays = goalToEdit?.planning?.weekdays ?? guessTrainingWeekdays();
  }
  goalDraft.subjectId = goalToEdit ? findSubjectIdOfGoal(goalToEdit) : null;
  goalDraft.pickedExerciseName = goalDraft.exerciseName;
  element("goal-sheet-title").textContent = forPlan ? "Plan goal" : goalToEdit ? "Edit goal" : "New goal";
  drawGoalBuilder();
  element("goal-sheet").hidden = false;
  element("goal-sheet").scrollTop = 0;
}

// The plan's own training days, or Mon Wed Fri for a new plan.
function guessTrainingWeekdays() {
  const plannedDays = Object.keys(data.plan?.days ?? {}).map(Number).filter((dayOfWeek) => [].concat(data.plan.days[dayOfWeek]).length);
  return plannedDays.length ? plannedDays.sort() : spreadDaysOverWeek(3);
}

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

// How often you train for this goal: a count (spread over the week) or the exact days.
function buildTrainingDaysHtml() {
  const weekdays = goalDraft.planningWeekdays;
  const countCirclesHtml = [1, 2, 3, 4, 5, 6, 7].map((count) => `
    <button type="button" class="${count === weekdays.length ? "on" : ""}" data-goal-action="pick-day-count" data-count="${count}">${count}×</button>`).join("");
  const weekdayChipsHtml = WEEKDAY_LETTERS.map((letter, dayIndex) => `
    <button type="button" class="weekday-chip ${weekdays.includes(dayIndex + 1) ? "on" : ""}" data-goal-action="toggle-weekday" data-day="${dayIndex + 1}">${letter}</button>`).join("");
  return `
    <p class="sheet-label">${buildIconSvg("calendar")} Days</p>
    <div class="goal-picker">${countCirclesHtml}</div>
    <div class="weekday-chips">${weekdayChipsHtml}</div>`;
}

function closeGoalSheet() {
  element("goal-sheet").hidden = true;
}

// The draft as a goal that starts today (used for the "best so far" hint and the preview card).
// The starting point comes from your logs until you set it yourself.
function getDraftAsGoal() {
  const keepsOldStart = goalBeingEditedId && !hasGoalSubjectChanged(findGoal(goalBeingEditedId), goalDraft);
  const draftGoal = { ...goalDraft, startDate: keepsOldStart ? goalDraft.startDate : getTodayCentralDate() };
  if (!goalDraft.isStartSetByYou && !keepsOldStart) draftGoal.startValue = measureGoalStart(draftGoal);
  return draftGoal;
}

function setDraftStartByHand(value) {
  goalDraft.startValue = value;
  goalDraft.isStartSetByYou = true;
  drawGoalBuilder();
}

function buildDraftStartingPointHtml(draftGoal) {
  if (!hasStartingPoint(draftGoal)) return "";
  return `
    <p class="sheet-label">${buildIconSvg("play")} Start</p>
    ${buildStartingPointHtml({
      key: "goal-start",
      value: toShownGoalValue(draftGoal, getGoalStart(draftGoal)),
      unit: getGoalUnitLabel(draftGoal),
      steps: getTargetStepSizes(),
      fromLogsValue: findStartFromLogs(draftGoal) == null ? null : toShownGoalValue(draftGoal, findStartFromLogs(draftGoal)),
      isClock: draftGoal.kind === "faster",
    })}`;
}

function hasGoalSubjectChanged(oldGoal, newGoal) {
  const conditionsChanged = JSON.stringify(oldGoal.conditions ?? []) !== JSON.stringify(newGoal.conditions ?? []);
  return conditionsChanged || ["kind", "scope", "exerciseName", "activityTypeId", "distanceMiles", "perWeek"].some((fieldName) => oldGoal[fieldName] !== newGoal[fieldName])
    || getGoalUnit(oldGoal) !== getGoalUnit(newGoal);
}

// A starting target a little past your best, so most goals need one or two taps.
function suggestTarget() {
  const draftGoal = { ...goalDraft, startDate: getTodayCentralDate() };
  const bestSoFar = goalDraft.scope === "one" ? measureGoal(draftGoal) : null;
  const unit = getGoalUnit(draftGoal);
  if (goalDraft.kind === "heavier") return bestSoFar ? roundGoalValue(draftGoal, bestSoFar + 10) : 135;
  if (goalDraft.kind === "reps") return bestSoFar ? bestSoFar + 5 : 10;
  if (goalDraft.kind === "faster") return bestSoFar ? roundGoalValue(draftGoal, bestSoFar * 0.95) : roundGoalValue(draftGoal, goalDraft.distanceMiles * 10);
  if (goalDraft.kind === "farther" && goalDraft.scope === "one") {
    if (unit === "yd") return bestSoFar ? roundGoalValue(draftGoal, bestSoFar + 200) : 1000;
    return unit === "laps" ? Math.round(bestSoFar ?? 30) + 10 : bestSoFar ? Math.ceil(bestSoFar + 1) : 3.1;
  }
  if (goalDraft.kind === "farther") return { laps: 1000, yd: 25000 }[unit] ?? 100;
  if (goalDraft.kind === "time") return goalDraft.scope === "one" ? (bestSoFar ? roundGoalValue(draftGoal, bestSoFar + 15) : 60) : 1000;
  return 50; // show up, total
}

// [small step, big step] for the target stepper, in the unit on screen.
function getTargetStepSizes() {
  const unit = getGoalUnit(goalDraft);
  const isTotal = goalDraft.scope === "total";
  if (goalDraft.kind === "faster") return [0.25, 1];
  if (unit === "lb") return isMetricWeight() ? [2.5, 10] : [5, 25];
  if (unit === "mi") return isTotal ? [10, 50] : [0.5, 1];
  if (unit === "yd") return isTotal ? [1000, 5000] : [50, 100];
  if (unit === "laps") return isTotal ? [50, 250] : [5, 25];
  if (unit === "min") return isTotal ? [60, 300] : [5, 30];
  return isTotal ? [5, 25] : [1, 5];
}

// ---------- What you train, then what you measure ----------
// A goal is built in two taps: WHAT (Lift, Run, Swim, Any...) then a METRIC that fits it.
// Each metric is one of the goal kinds in goals.js, so saved goals look exactly as before.
const LIFT_SUBJECT_ID = "lift";
const EXERCISE_KIND_IDS = ["heavier", "reps"];

function getSubjects() {
  return [...getAllActivityTypes(), { id: "any", name: "Any", color: GRAY }];
}

// Weight and Reps for a lift, Distance for anything with miles or yards, Pace for anything with miles.
// Days and Time fit everything.
function getMetricKindIdsForSubject(subjectId) {
  const activityType = findActivityType(subjectId);
  const fields = activityType?.fields ?? [];
  const metricKindIds = [];
  if (subjectId === LIFT_SUBJECT_ID) metricKindIds.push("heavier", "reps");
  if (fields.includes("distance_miles") || fields.includes("yards")) metricKindIds.push("farther");
  if (fields.includes("distance_miles")) metricKindIds.push("faster");
  metricKindIds.push("showup", "time");
  return metricKindIds;
}

// An older goal opens on the tile it belongs to: a lift goal on Lift, a run goal on Run.
function findSubjectIdOfGoal(goal) {
  if (EXERCISE_KIND_IDS.includes(goal.kind) || goal.exerciseName) return LIFT_SUBJECT_ID;
  return goal.activityTypeId ?? "any";
}

// Sets kind, type, exercise and scope from the picked subject and metric. Lift goals keep type "any"
// and an exercise name, like every lift goal saved before.
function applySubjectAndMetric(subjectId, kindId) {
  const goalKind = findGoalKind(kindId);
  const isExerciseKind = EXERCISE_KIND_IDS.includes(kindId);
  goalDraft.subjectId = subjectId;
  goalDraft.kind = kindId;
  goalDraft.activityTypeId = isExerciseKind ? "any" : subjectId;
  goalDraft.exerciseName = isExerciseKind ? goalDraft.pickedExerciseName : null;
  if (!goalKind.scopes.includes(goalDraft.scope)) goalDraft.scope = goalKind.scopes[0];
  if (goalDraft.scope === "week" && !goalDraft.deadlineDate) goalDraft.deadlineDate = addDaysToDate(getTodayCentralDate(), 56);
  goalDraft.target = null;
}

function openExercisePicker() {
  openMovePicker(({ name }) => {
    goalDraft.pickedExerciseName = name;
    goalDraft.exerciseName = name;
    goalDraft.target = null;
    drawGoalBuilder();
  });
}

function buildSubjectTilesHtml() {
  return `<div class="chips goal-subject-tiles">${getSubjects().map((subject) => {
    const isPicked = subject.id === goalDraft.subjectId;
    const moveId = subject.id === "any" ? "jumpingjack" : findMoveIdForActivityType(subject.id, subject.name);
    return `
      <button type="button" class="chip type-tile ${isPicked ? "selected" : ""}" style="--type-color:${subject.color}"
        data-goal-action="pick-subject" data-subject-id="${subject.id}">
        ${buildFigureSvg(moveId, { isStill: !isPicked })}<span>${escapeHtml(subject.name)}</span>
      </button>`;
  }).join("")}</div>`;
}

function buildMetricChipsHtml(subjectColor) {
  const metricKindIds = getMetricKindIdsForSubject(goalDraft.subjectId);
  return `<div class="goal-metric-chips" style="--type-color:${subjectColor}">${metricKindIds.map((kindId) => `
    <button type="button" class="${kindId === goalDraft.kind ? "selected" : ""}" data-goal-action="pick-metric" data-kind="${kindId}">
      ${findGoalKind(kindId).label}</button>`).join("")}</div>`;
}

function drawGoalBuilder() {
  element("goal-message").textContent = "";
  if (!goalDraft.kind) {
    element("goal-sheet-body").innerHTML = `
      ${buildSubjectTilesHtml()}`;
    return;
  }
  const goalKind = findGoalKind(goalDraft.kind);
  if (goalDraft.target == null) {
    goalDraft.target = suggestTarget();
    goalDraft.isStartSetByYou = false; // a new exercise or kind starts again from your logs
  }
  const draftGoal = getDraftAsGoal();

  const subjectColor = getSubjects().find((subject) => subject.id === goalDraft.subjectId)?.color ?? GRAY;
  // A lift's weight or reps goal is for one exercise, picked with its stick figure.
  const exerciseHtml = EXERCISE_KIND_IDS.includes(goalDraft.kind) ? `
    <button type="button" class="picked-move-button ${goalDraft.exerciseName ? "" : "is-empty"}" data-goal-action="pick-move">
      <span class="figure-stage small">${buildFigureSvg(goalDraft.exerciseName ? findMoveIdForExercise(goalDraft.exerciseName) : "curl", { isStill: !goalDraft.exerciseName })}</span>
      <strong>${goalDraft.exerciseName ? escapeHtml(goalDraft.exerciseName) : "Pick an exercise"}</strong>
      <span class="chevron">›</span>
    </button>` : "";

  // Swim distance: yards unless you pick laps.
  const swimUnitHtml = goalDraft.kind === "farther" && isSwimType(goalDraft.activityTypeId) ? `
    <div class="segmented">${[["yd", getSwimUnitName()], ["laps", "Laps"]].map(([swimUnit, label]) => `
      <button type="button" class="${swimUnit === getSwimGoalUnit(goalDraft) ? "selected" : ""}" data-goal-action="pick-swim-unit" data-unit="${swimUnit}">${label}</button>`).join("")}
    </div>` : "";

  const scopeLabels = { one: "One go", total: "Total", week: "Every week" };
  const scopeHtml = goalKind.scopes.length > 1 ? `
    <div class="segmented">${goalKind.scopes.map((scope) => `
      <button type="button" class="${scope === goalDraft.scope ? "selected" : ""}" data-goal-action="pick-scope" data-scope="${scope}">${scopeLabels[scope]}</button>`).join("")}
    </div>` : "";

  const deadlineChipsHtml = [
    ...(goalDraft.scope === "week" || isGoalSheetForPlan ? [] : [{ label: "None", days: null }]),
    ...DEADLINE_CHOICES,
  ].map((choice) => {
    const choiceDate = choice.days == null ? null : addDaysToDate(draftGoal.startDate, choice.days);
    return `<button type="button" class="pill-button ${choiceDate === (goalDraft.deadlineDate ?? null) ? "selected" : ""}"
      data-goal-action="pick-deadline" data-days="${choice.days ?? ""}">${choice.label}</button>`;
  }).join("");

  const checkpointCirclesHtml = [0, 1, 2, 3, 4, 5].map((count) => `
    <button type="button" class="${count === (goalDraft.checkpointCount ?? 0) ? "on" : ""}" data-goal-action="pick-checkpoints" data-count="${count}">${count}</button>`).join("");

  element("goal-sheet-body").innerHTML = `
    ${buildSubjectTilesHtml()}
    ${buildMetricChipsHtml(subjectColor)}
    ${exerciseHtml}
    ${swimUnitHtml}
    ${scopeHtml}
    ${buildDraftStartingPointHtml(draftGoal)}
    <p class="sheet-label">${buildIconSvg("target")} Target</p>
    ${buildTargetPickerHtml(draftGoal)}
    ${buildConditionsHtml()}
    <p class="sheet-label">${buildIconSvg("flag")} By</p>
    <div class="deadline-chips">${deadlineChipsHtml}
      <label class="date-chip ${goalDraft.deadlineDate && !DEADLINE_CHOICES.some((choice) => addDaysToDate(draftGoal.startDate, choice.days) === goalDraft.deadlineDate) ? "selected" : ""}">${buildIconSvg("calendar")}
        <input type="date" id="goal-deadline-input" min="${addDaysToDate(getTodayCentralDate(), 1)}" value="${goalDraft.deadlineDate ?? ""}"></label>
    </div>
    ${goalDraft.deadlineDate ? `<p class="deadline-readout">${new Date(`${goalDraft.deadlineDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" })}
      <span>${countDaysBetween(getTodayCentralDate(), goalDraft.deadlineDate)} days</span></p>` : ""}
    ${isGoalSheetForPlan ? buildTrainingDaysHtml() : ""}
    <p class="sheet-label">${buildIconSvg("checkpoint")} Checkpoints</p>
    <div class="goal-picker">${checkpointCirclesHtml}</div>
    <p class="sheet-label">Preview</p>
    ${goalDraft.kind && (goalKind.needs !== "exercise" || goalDraft.exerciseName) ? `<div class="card">${buildGoalDetailsHtml(draftGoal)}</div>` : ""}`;
}

function buildTargetPickerHtml(draftGoal) {
  if (goalDraft.kind === "showup" && goalDraft.scope === "week") {
    return `<div class="goal-picker">${[1, 2, 3, 4, 5, 6, 7].map((daysPerWeek) => `
      <button type="button" class="${daysPerWeek === goalDraft.perWeek ? "on" : ""}" data-goal-action="pick-per-week" data-days="${daysPerWeek}">${daysPerWeek}</button>`).join("")}</div>
      <p class="target-hint">days a week</p>`;
  }

  const [smallStep, bigStep] = getTargetStepSizes();
  const isClock = goalDraft.kind === "faster";
  const stepLabel = (step) => (isClock ? (step < 1 ? `${step * 60}s` : `${step}m`) : formatNumber(step));
  const raceChipsHtml = isClock ? `<div class="deadline-chips race-chips">${RACE_DISTANCES.map((raceDistance) => `
    <button type="button" class="pill-button ${raceDistance.miles === goalDraft.distanceMiles ? "selected" : ""}" data-goal-action="pick-race" data-miles="${raceDistance.miles}">${raceDistance.label}</button>`).join("")}</div>` : "";

  const bestSoFar = goalDraft.scope === "one" ? measureGoal(draftGoal) : null;
  const isAlreadyThere = bestSoFar != null && (isClock ? bestSoFar <= goalDraft.target : bestSoFar >= goalDraft.target);
  const valueHtml = isClock
    ? `<span class="big-stepper-value">${buildTypedClockHtml("goal-target", goalDraft.target)}</span>`
    : `<input id="goal-target-input" class="big-stepper-value" inputmode="decimal" value="${formatGoalValue(goalDraft, goalDraft.target)}">`;

  return `
    ${raceChipsHtml}
    <div class="big-stepper">
      <button type="button" data-goal-action="step-target" data-step="${-bigStep}">−${stepLabel(bigStep)}</button>
      <button type="button" data-goal-action="step-target" data-step="${-smallStep}">−${stepLabel(smallStep)}</button>
      <div class="big-stepper-middle">${valueHtml}<small>${isClock ? "" : getGoalUnitLabel(goalDraft)}</small></div>
      <button type="button" data-goal-action="step-target" data-step="${smallStep}">+${stepLabel(smallStep)}</button>
      <button type="button" data-goal-action="step-target" data-step="${bigStep}">+${stepLabel(bigStep)}</button>
    </div>
    ${bestSoFar != null ? `<p class="target-hint ${isAlreadyThere ? "already" : ""}">Best ${formatGoalValue(draftGoal, bestSoFar)}${isAlreadyThere ? " ✓" : ""}</p>` : ""}`;
}

// The "at this weight" condition is saved in pounds and shown in your unit.
const toShownCondition = (conditionId, value) => (conditionId === "weight" ? toShownWeight(value) : value);
const toStoredCondition = (conditionId, shownValue) => (conditionId === "weight" ? toStoredWeight(shownValue) : shownValue);
const getConditionSteps = (conditionType) => (conditionType.id === "weight" && isMetricWeight() ? [2.5, 10] : conditionType.steps);

// Each added condition is a small stepper with an ✕; the "+" chips add the ones not used yet.
function buildConditionsHtml() {
  const allowedConditions = getConditionsForGoal(goalDraft);
  if (allowedConditions.length === 0) return "";
  const usedIds = goalDraft.conditions.map((condition) => condition.id);

  const rowsHtml = goalDraft.conditions.map((condition) => {
    const conditionType = findGoalCondition(condition.id);
    const stepLabel = (step) => (conditionType.isClock ? (step < 1 ? `${step * 60}s` : `${step}m`) : formatNumber(step));
    const stepButtons = (sign) => (sign < 0 ? [...getConditionSteps(conditionType)].reverse() : getConditionSteps(conditionType)).map((step) => `
      <button type="button" data-goal-action="step-condition" data-condition-id="${condition.id}" data-step="${sign * step}">${sign < 0 ? "−" : "+"}${stepLabel(step)}</button>`).join("");
    // A single − / + sits next to the number, with an empty slot outside it, so every row lines up.
    const emptySlot = conditionType.steps.length === 1 ? "<span></span>" : "";
    const typedKey = `goal-condition:${condition.id}`;
    const valueHtml = conditionType.isClock ? buildTypedClockHtml(typedKey, condition.value) : buildTypedNumberHtml(typedKey, toShownCondition(condition.id, condition.value));
    return `
      <div class="condition-row">
        <span class="condition-name">${conditionType.label}</span>
        ${emptySlot}${stepButtons(-1)}
        <span class="condition-value"><b>${valueHtml}</b><small>${conditionType.isClock || conditionType.unit === conditionType.label.toLowerCase() ? "" : condition.id === "weight" ? getWeightUnit() : conditionType.unit}</small></span>
        ${stepButtons(1)}${emptySlot}
        <button type="button" class="condition-remove" data-goal-action="remove-condition" data-condition-id="${condition.id}" aria-label="Remove">${buildIconSvg("trash")}</button>
      </div>`;
  }).join("");

  const addChipsHtml = allowedConditions.filter((condition) => !usedIds.includes(condition.id)).map((condition) => `
    <button type="button" class="pill-button" data-goal-action="add-condition" data-condition-id="${condition.id}">+ ${condition.label}</button>`).join("");

  return `
    ${rowsHtml ? `<p class="sheet-label">And</p>${rowsHtml}` : ""}
    ${addChipsHtml ? `<div class="deadline-chips condition-add-chips">${addChipsHtml}</div>` : ""}`;
}

function saveGoalDraft() {
  if (!goalDraft.kind) { element("goal-message").textContent = "Pick what you're training."; return; }
  const goalKind = findGoalKind(goalDraft.kind);
  if (goalKind.needs === "exercise" && !goalDraft.exerciseName) { element("goal-message").textContent = "Pick an exercise first."; return; }
  if (!(goalDraft.target > 0)) { element("goal-message").textContent = "Set a target."; return; }

  const allowedIds = getConditionsForGoal(goalDraft).map((condition) => condition.id);
  goalDraft.conditions = goalDraft.conditions.filter((condition) => allowedIds.includes(condition.id));
  const savedGoal = { ...getDraftAsGoal() };
  const existingGoal = findGoal(goalBeingEditedId);
  const isStartMoved = !existingGoal || getGoalStart(existingGoal) !== getGoalStart(savedGoal) || existingGoal.startDate !== savedGoal.startDate;
  if (isStartMoved) savedGoal.startValueDate = getTodayCentralDate(); // logs from here on can only lift you above it
  if (!existingGoal || hasGoalSubjectChanged(existingGoal, savedGoal)) {
    // Checkpoints already behind you count as seen, so only new ones get confetti.
    savedGoal.celebratedCheckpointCount = getGoalProgress(savedGoal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
  }
  savedGoal.completedDate = null;
  if (isGoalSheetForPlan) attachPlanningToGoal(savedGoal, existingGoal);
  delete savedGoal.planningWeekdays;
  delete savedGoal.subjectId;
  delete savedGoal.pickedExerciseName;

  const progressBefore = takeWeekSnapshot();
  if (existingGoal) Object.assign(existingGoal, savedGoal);
  else getGoals().push({ ...savedGoal, id: crypto.randomUUID() });
  saveData();
  closeGoalSheet();
  goalsTabView = "goals";
  redrawCurrentTab();
  celebrateSavedChange(progressBefore);
}


// A plan goal keeps its training days, its auto switch and its change history. The next-session
// target starts fresh when the goal itself, its deadline or its days change.
function attachPlanningToGoal(savedGoal, existingGoal) {
  const oldPlanning = existingGoal?.planning;
  savedGoal.planning = {
    autoAdjust: null, changes: [], missStreak: 0, pendingChange: null, nextValue: null,
    ...oldPlanning,
    weekdays: savedGoal.planningWeekdays,
  };
  // Same goal, new starting point: replan from it and say so, with Undo.
  const isSameGoal = oldPlanning && !hasGoalSubjectChanged(existingGoal, savedGoal);
  if (isSameGoal && isRampGoal(savedGoal) && getGoalStart(existingGoal) !== getGoalStart(savedGoal)) {
    const { startValue, startValueDate, isStartSetByYou } = existingGoal;
    replanFromNewStart(savedGoal, { startValue, startValueDate, isStartSetByYou });
    stretchPlanToDate(savedGoal.deadlineDate);
    return;
  }
  const needsFreshRamp = !oldPlanning || hasGoalSubjectChanged(existingGoal, savedGoal)
    || existingGoal.target !== savedGoal.target || existingGoal.deadlineDate !== savedGoal.deadlineDate
    || JSON.stringify(oldPlanning.weekdays) !== JSON.stringify(savedGoal.planningWeekdays);
  if (needsFreshRamp && isRampGoal(savedGoal)) {
    savedGoal.planning.nextValue = makeStartingNextValue(savedGoal);
    savedGoal.planning.pendingChange = null;
  }
  stretchPlanToDate(savedGoal.deadlineDate);
}


// ---------- Taps ----------

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-goal-action]");
  if (!actionButton) return;
  const { goalAction, goalId } = actionButton.dataset;

  if (goalAction === "switch-view") { goalsTabView = actionButton.dataset.view; redrawCurrentTab(); return; }
  if (goalAction === "open-goal") { openGoalPage(findGoal(goalId)); return; }
  if (goalAction === "open-award") { openAwardPage(computeAwardLadders().find((ladder) => ladder.name === actionButton.dataset.award)); return; }
  if (goalAction === "toggle-done-goals") { isShowingDoneGoals = !isShowingDoneGoals; redrawCurrentTab(); return; }
  if (goalAction === "new-goal") { openGoalSheet(); return; }
  if (goalAction === "edit-goal") { openGoalSheet(findGoal(goalId)); return; }
  if (goalAction === "delete-goal") { deleteGoal(goalId); return; }
  if (goalAction === "cancel-goal") { closeGoalSheet(); return; }
  if (goalAction === "save-goal") { saveGoalDraft(); return; }
  if (goalAction === "pick-move") { openExercisePicker(); return; }

  // Everything below changes the draft and redraws the builder.
  // A new subject keeps the metric when it still fits, else takes the first one that does.
  if (goalAction === "pick-subject") {
    const subjectId = actionButton.dataset.subjectId;
    const metricKindIds = getMetricKindIdsForSubject(subjectId);
    applySubjectAndMetric(subjectId, metricKindIds.includes(goalDraft.kind) ? goalDraft.kind : metricKindIds[0]);
    if (EXERCISE_KIND_IDS.includes(goalDraft.kind) && !goalDraft.exerciseName) openExercisePicker();
  }
  if (goalAction === "pick-metric") {
    applySubjectAndMetric(goalDraft.subjectId, actionButton.dataset.kind);
    if (EXERCISE_KIND_IDS.includes(goalDraft.kind) && !goalDraft.exerciseName) openExercisePicker();
  }
  if (goalAction === "pick-swim-unit" && actionButton.dataset.unit !== getSwimGoalUnit(goalDraft)) {
    // Same distance, new unit: 1 lap = 25 yd.
    const toNewUnit = (value) => (actionButton.dataset.unit === "yd" ? value * POOL_LAP_YARDS : Math.round(value / POOL_LAP_YARDS));
    goalDraft.target = toNewUnit(goalDraft.target);
    if (goalDraft.isStartSetByYou) goalDraft.startValue = toNewUnit(goalDraft.startValue);
    goalDraft.swimUnit = actionButton.dataset.unit;
  }
  if (goalAction === "pick-scope") {
    goalDraft.scope = actionButton.dataset.scope;
    goalDraft.target = null;
    if (goalDraft.scope === "week" && !goalDraft.deadlineDate) goalDraft.deadlineDate = addDaysToDate(getTodayCentralDate(), 56);
  }
  if (goalAction === "pick-race") { goalDraft.distanceMiles = Number(actionButton.dataset.miles); goalDraft.target = null; }
  if (goalAction === "pick-per-week") {
    goalDraft.perWeek = Number(actionButton.dataset.days);
    if (isGoalSheetForPlan) goalDraft.planningWeekdays = spreadDaysOverWeek(goalDraft.perWeek);
  }
  if (goalAction === "pick-day-count") goalDraft.planningWeekdays = spreadDaysOverWeek(Number(actionButton.dataset.count));
  if (goalAction === "toggle-weekday") {
    const dayOfWeek = Number(actionButton.dataset.day);
    const weekdays = goalDraft.planningWeekdays;
    if (!(weekdays.includes(dayOfWeek) && weekdays.length === 1)) {
      goalDraft.planningWeekdays = weekdays.includes(dayOfWeek) ? weekdays.filter((day) => day !== dayOfWeek) : [...weekdays, dayOfWeek].sort();
    }
  }
  if (goalAction === "step-target") {
    const stepSize = Number(actionButton.dataset.step);
    const steppedValue = Math.round((toShownGoalValue(goalDraft, goalDraft.target) + stepSize) * 100) / 100;
    goalDraft.target = toStoredGoalValue(goalDraft, Math.max(steppedValue, Math.abs(stepSize) < 1 ? Math.abs(stepSize) : 1));
  }
  if (goalAction === "pick-deadline") {
    const days = actionButton.dataset.days;
    goalDraft.deadlineDate = days ? addDaysToDate(getDraftAsGoal().startDate, Number(days)) : null;
  }
  if (goalAction === "pick-checkpoints") goalDraft.checkpointCount = Number(actionButton.dataset.count);
  if (goalAction === "add-condition") {
    goalDraft.conditions.push({ id: actionButton.dataset.conditionId, value: findGoalCondition(actionButton.dataset.conditionId).startValue });
  }
  if (goalAction === "remove-condition") {
    goalDraft.conditions = goalDraft.conditions.filter((condition) => condition.id !== actionButton.dataset.conditionId);
  }
  if (goalAction === "step-condition") {
    const condition = goalDraft.conditions.find((eachCondition) => eachCondition.id === actionButton.dataset.conditionId);
    const smallestStep = getConditionSteps(findGoalCondition(condition.id))[0];
    condition.value = toStoredCondition(condition.id, Math.max(Math.round((toShownCondition(condition.id, condition.value) + Number(actionButton.dataset.step)) * 100) / 100, smallestStep));
  }
  // Drop conditions that don't fit a newly picked kind or scope.
  const allowedConditionIds = getConditionsForGoal(goalDraft).map((condition) => condition.id);
  goalDraft.conditions = goalDraft.conditions.filter((condition) => allowedConditionIds.includes(condition.id));
  navigator.vibrate?.(8);
  drawGoalBuilder();
});

// The starting-point row: a stepper tap or the "From your logs" chip.
document.addEventListener("click", (event) => {
  const startTap = readStartingPointTap(event);
  if (!startTap || startTap.key !== "goal-start" || !goalDraft) return;
  navigator.vibrate?.(8);
  setDraftStartByHand(toStoredGoalValue(goalDraft, startTap.value));
});

// A typed time (target, start, "Under") or a typed condition number, read when you leave its boxes.
document.addEventListener("number-typed", (event) => {
  if (!goalDraft || element("goal-sheet").hidden) return;
  const { key, value, isDone } = event.detail;
  if (key === "goal-target" && value > 0) goalDraft.target = value;
  if (key === "goal-start") { goalDraft.startValue = value; goalDraft.isStartSetByYou = true; }
  if (key.startsWith("goal-condition:")) {
    const condition = goalDraft.conditions.find((eachCondition) => eachCondition.id === key.split(":")[1]);
    if (condition) condition.value = toStoredCondition(condition.id, Math.max(value, getConditionSteps(findGoalCondition(condition.id))[0]));
  }
  if (isDone) drawGoalBuilder();
});

// Typing a target is optional; the number is read when you leave the box.
document.addEventListener("change", (event) => {
  const startTyped = readStartingPointTyped(event);
  if (startTyped?.key === "goal-start" && goalDraft) { setDraftStartByHand(toStoredGoalValue(goalDraft, startTyped.value)); return; }
  if (event.target.id === "goal-target-input") {
    const typedNumber = Number(event.target.value);
    if (typedNumber > 0) goalDraft.target = toStoredGoalValue(goalDraft, typedNumber);
    drawGoalBuilder();
  }
  if (event.target.id === "goal-deadline-input" && event.target.value) {
    goalDraft.deadlineDate = event.target.value;
    drawGoalBuilder();
  }
});
