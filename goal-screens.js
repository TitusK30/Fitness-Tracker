// The Goals and Awards pages of the Progress tab, a goal's own page, and the goal rings on Today.
// Making and changing a goal is in goal-builder.js.
import { data, saveData, findActivityType } from "./store.js";
import { buildIconSvg, buildActionRowHtml } from "./icons.js";
import { getTodayCentralDate, getMondayOfThisCentralWeek, countDaysBetween } from "./dates.js";
import { buildFigureSvg, findMoveIdForActivityType, findMoveIdForExercise } from "./figures.js";
import {
  GOAL_KINDS, findGoalKind, getGoalColor, getGoalSubjectName, hasStartingPoint, getGoalProgress, formatGoalValue,
  formatMinutesAsClock, computeAwardLadders, getEarnedAwardKeys, findPersonalRecords, getConditionsForGoal, getGoalUnitLabel,
  describeGoalDistance, getTimeNow, isDistanceUnderTime, canAlreadyGoTheDistance, makeBestTimeGoal,
  findWorkoutOfGoal, getGoalWeekMondays, listWorkoutLogsInWeek,
} from "./goals.js";
import { formatWeight, toShownWeight } from "./units.js";
import { buildFigureStageHtml, redrawCurrentTab, getMoveIdForSavedWorkout, makeSavedWorkoutCardItem } from "./app.js";
import { openInfoSheet } from "./sheets.js";
import { buildInfoRowHtml, buildBigNumbersHtml, rememberSessionItem } from "./session-list.js";
import { buildRingAttributes } from "./ring-animation.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { deleteWithUndo } from "./trash.js";
import { buildRaceForecastHtml, takeNewBests } from "./insights-screens.js";
import { openGoalSheet } from "./goal-builder.js";
import { makeStartingNextValue } from "./plan-progression.js";
import { getRaceTarget } from "./race-goals.js";
import { getGoalGroup, splitIntoGroups, buildGoalGroupHtml, nameGoals, listTherapyWorkouts, describeTherapyCount, addUpTherapy } from "./goal-groups.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

let isShowingDoneGoals = false;

function getGoals() {
  if (!data.goals) data.goals = [];
  return data.goals;
}

// Goals still going, the soonest deadline first.
function getActiveGoals() {
  return getGoals().filter((goal) => !goal.completedDate).sort((a, b) => (a.deadlineDate ?? "9999").localeCompare(b.deadlineDate ?? "9999"));
}

function findGoal(goalId) {
  return getGoals().find((goal) => goal.id === goalId);
}

// The figure for a goal: the lift itself, the activity type, or the kind's own figure.
export function getGoalMoveId(goal) {
  if (goal.exerciseName) return findMoveIdForExercise(goal.exerciseName);
  if (findWorkoutOfGoal(goal)) return getMoveIdForSavedWorkout(findWorkoutOfGoal(goal));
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
    return `${describeGoalDistance(goal)} in ${formatMinutesAsClock(goal.target)}`;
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
    if (condition.id === "reps") return `× ${value} ${condition.value === 1 ? "rep" : "reps"}`;
    if (condition.id === "weight") return `@ ${formatWeight(condition.value)}`;
    if (condition.id === "sets") return `× ${value} sets`;
    if (condition.id === "underMinutes") return `in ${formatMinutesAsClock(condition.value)}`;
    if (condition.id === "minMiles") return `${value}+ mi`;
    return `${value}+ min`;
  });
}

function getScopeTag(goal) {
  if (goal.savedWorkoutId) return `${goal.perWeek}× a week`;
  if (goal.planning) return "On plan";
  if (goal.kind === "farther" || goal.kind === "time") return goal.scope === "total" ? "Total" : "One go";
  if (goal.kind === "showup") return goal.scope === "total" ? "Total" : `${goal.perWeek}×/wk`;
  return "";
}


// ============================================================
// Progress tab: Goals page, and the medal count in the band
// ============================================================

export function buildGoalsViewHtml() {
  return buildRaceForecastHtml() + buildGoalListHtml();
}

export function buildMedalCountHtml() {
  return `<button class="medal-count" data-action="show-view" data-view="awards">${buildMedalIconSvg()}<b>${getEarnedAwardKeys().length}</b></button>`;
}

function buildMedalIconSvg() {
  return `<svg viewBox="0 0 24 24" class="medal-icon"><path d="M7 2h4l1 5-3 1zM17 2h-4l-1 5 3 1z" fill="#3d9be9"/><circle cx="12" cy="15" r="6.5" fill="#ffd25a"/><circle cx="12" cy="15" r="4" fill="none" stroke="#c98a12" stroke-width="1.4"/></svg>`;
}

function buildGoalListHtml() {
  const goals = getGoals();
  const activeGoals = getActiveGoals();
  const doneGoals = goals.filter((goal) => goal.completedDate).sort((a, b) => b.completedDate.localeCompare(a.completedDate));

  if (goals.length === 0) {
    return `
      <div class="card hero-card goal-empty">
        <div class="goal-kind-parade">${GOAL_KINDS.map((goalKind) => buildFigureStageHtml(goalKind.moveId)).join("")}</div>
        <button class="primary-button" data-goal-action="new-goal">+ New goal</button>
      </div>`;
  }
  const buildRowsHtml = (someGoals) => `<div class="card session-card">${someGoals.map(buildGoalRowHtml).join("")}</div>`;
  const sets = splitIntoGroups(activeGoals, { isWholeList: true });
  const groupedRowsHtml = [
    ...sets.filter(({ groupId }) => groupId && groupId !== "therapy").map(({ groupId, members }) => buildGoalSetHtml(groupId, members)),
    buildTherapySetHtml(sets.find(({ groupId }) => groupId === "therapy")?.members ?? []),
    ...sets.filter(({ groupId }) => !groupId).map(({ members: [goal] }) => buildGoalRowHtml(goal)),
  ].join("");
  return `
    ${groupedRowsHtml ? `<div class="card session-card">${groupedRowsHtml}</div>` : ""}
    <button class="add-workout-button" data-goal-action="new-goal">+ New goal</button>
    ${doneGoals.length ? `
      <button class="done-goals-toggle ${isShowingDoneGoals ? "is-open" : ""}" data-goal-action="toggle-done-goals">
        <span>Done</span><b>${doneGoals.length}</b><span class="chevron">›</span>
      </button>
      ${isShowingDoneGoals ? buildRowsHtml(doneGoals) : ""}` : ""}`;
}

// Goals to do a saved workout (Physical therapy) are counted together: { doneCount, totalCount } of every workout up to their date.
function addUpWorkoutGoals(goals) {
  const progresses = goals.filter((goal) => goal.savedWorkoutId).map((goal) => getGoalProgress(goal));
  return {
    doneCount: progresses.reduce((sum, { current, target }) => sum + Math.min(current, target), 0),
    totalCount: progresses.reduce((sum, { target }) => sum + target, 0),
  };
}

// How far along a set of goals is, all counting the same (the workout goals together count as one).
function getAverageShareDone(goals) {
  const { doneCount, totalCount } = addUpWorkoutGoals(goals);
  const shares = goals.filter((goal) => !goal.savedWorkoutId).map((goal) => { const progress = getGoalProgress(goal); return progress.isDone ? 1 : progress.fraction; });
  if (totalCount) shares.push(doneCount / totalCount);
  return shares.reduce((sum, share) => sum + share, 0) / shares.length;
}

function buildGoalSetHtml(groupId, goals) {
  const { color, moveId } = getGoalGroup(groupId);
  const shareDone = goals.length ? getAverageShareDone(goals) : 0;
  return buildGoalGroupHtml({
    place: "progress", groupId, detail: nameGoals(goals), valueText: goals.length ? `${Math.round(shareDone * 100)}%` : "",
    figureHtml: buildFigureRingHtml({ color, moveId, shareDone, ringKey: `goal-group:${groupId}` }), rowsHtml: goals.map(buildGoalRowHtml).join(""),
  });
}

// "Healed by Apr 9": the date your physical therapy goals share.
const describeHealedBy = (workoutGoals) => `Healed by ${formatShortDate(workoutGoals.map((goal) => goal.deadlineDate).sort().at(-1))}`;

// The workouts done and the days left, over a bar per week up to the date. A bar fills with that week's workouts.
function buildHealingHtml(workoutGoals) {
  const { doneCount, totalCount } = addUpWorkoutGoals(workoutGoals);
  const deadlineDate = workoutGoals.map((goal) => goal.deadlineDate).sort().at(-1);
  const daysLeft = countDaysBetween(getTodayCentralDate(), deadlineDate);
  const thisMonday = getMondayOfThisCentralWeek();
  const mondays = [...new Set(workoutGoals.flatMap(getGoalWeekMondays))].sort();
  const barsHtml = mondays.map((monday) => {
    const goalsThatWeek = workoutGoals.filter((goal) => getGoalWeekMondays(goal).includes(monday));
    const plannedCount = goalsThatWeek.reduce((sum, goal) => sum + goal.perWeek, 0);
    const doneThatWeek = goalsThatWeek.reduce((sum, goal) => sum + Math.min(listWorkoutLogsInWeek(goal.savedWorkoutId, monday).length, goal.perWeek), 0);
    return `<i class="${monday === thisMonday ? "is-now" : ""}"><b style="height:${(doneThatWeek / plannedCount) * 100}%"></b></i>`;
  }).join("");
  return `
    <div class="healing" style="--goal-color:${getGoalColor(workoutGoals[0])}">
      <div class="healing-numbers">
        <span><b>${doneCount}</b><small>of ${totalCount} workouts</small></span>
        <span>${daysLeft < 0 ? "<small>Past its date</small>" : `<b>${daysLeft}</b><small>${daysLeft === 1 ? "day" : "days"} left</small>`}</span>
      </div>
      <div class="healing-weeks" aria-hidden="true">${barsHtml}</div>
      <div class="healing-ends"><span>${formatShortDate(mondays[0])}</span><span>${buildIconSvg("flag")}${formatShortDate(deadlineDate)}</span></div>
    </div>`;
}

// Your KOT workouts. With a goal they count toward its date; without one they count this week's sessions.
// Other goals you put in this group come after them.
function buildTherapySetHtml(goals) {
  const workoutGoals = goals.filter((goal) => goal.savedWorkoutId);
  const therapyWorkouts = listTherapyWorkouts().filter(({ goal }) => !goal);
  if (workoutGoals.length) {
    const shareDone = getAverageShareDone(goals);
    return buildGoalGroupHtml({
      place: "progress", groupId: "therapy", detail: describeHealedBy(workoutGoals), valueText: `${Math.round(shareDone * 100)}%`,
      figureHtml: buildFigureRingHtml({ color: getGoalGroup("therapy").color, moveId: getGoalMoveId(workoutGoals[0]), shareDone, ringKey: "goal-group:therapy" }),
      rowsHtml: buildHealingHtml(workoutGoals) + [...workoutGoals, ...goals.filter((goal) => !goal.savedWorkoutId)].map(buildGoalRowHtml).join(""),
    });
  }
  if (!therapyWorkouts.length) return goals.length ? buildGoalSetHtml("therapy", goals) : "";
  const { color } = getGoalGroup("therapy");
  const { doneCount, totalCount } = addUpTherapy(therapyWorkouts);
  const buildRingHtml = (savedWorkout, shareDone, ringKey) => buildFigureRingHtml({ color, moveId: getMoveIdForSavedWorkout(savedWorkout), shareDone, ringKey });
  return buildGoalGroupHtml({
    place: "progress", groupId: "therapy", detail: [...therapyWorkouts.map(({ savedWorkout }) => savedWorkout.name), nameGoals(goals)].filter(Boolean).join(" · "),
    valueText: totalCount ? `${doneCount} of ${totalCount}` : "",
    figureHtml: buildRingHtml(therapyWorkouts[0].savedWorkout, totalCount ? doneCount / totalCount : 0, "goal-group:therapy"),
    rowsHtml: therapyWorkouts.map((therapyWorkout) => {
      const item = rememberSessionItem(makeSavedWorkoutCardItem(therapyWorkout.savedWorkout));
      const shareDone = therapyWorkout.totalCount ? Math.min(therapyWorkout.doneCount / therapyWorkout.totalCount, 1) : 0;
      return buildInfoRowHtml({
        name: item.name, detailHtml: describeTherapyCount(therapyWorkout), color,
        figureHtml: buildRingHtml(therapyWorkout.savedWorkout, shareDone, `therapy:${therapyWorkout.savedWorkout.id}`), attributes: `data-open-session="${item.id}"`,
      });
    }).join("") + goals.map(buildGoalRowHtml).join(""),
  });
}

// One goal on one line: a ring filling around its figure, the name, "150 / 185 lb", and the days left.
// Tap it for its page: the track with checkpoints, the dates, Edit and Delete.
function buildGoalRowHtml(goal) {
  const progress = getGoalProgress(goal);
  const isCompleted = Boolean(goal.completedDate) || progress.isDone;
  if (goal.savedWorkoutId && !isCompleted) {
    const doneThisWeek = listWorkoutLogsInWeek(goal.savedWorkoutId, getMondayOfThisCentralWeek()).length;
    return buildInfoRowHtml({
      name: getGoalSubjectName(goal), detailHtml: describeTherapyCount({ doneCount: doneThisWeek, totalCount: goal.perWeek }), color: getGoalColor(goal),
      figureHtml: buildGoalRingHtml(goal, progress, false), rightHtml: `<span class="goal-group-value">${Math.round(progress.fraction * 100)}%</span><span class="chevron">›</span>`,
      rowId: `goal-row:${goal.id}`, attributes: `data-goal-action="open-goal" data-goal-id="${goal.id}"`,
    });
  }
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
  if (goal.kind === "faster") return `<b>${formatGoalValue(goal, getTimeNow(progress))}</b> → ${formatGoalValue(goal, goal.target)} for ${escapeHtml(describeGoalDistance(goal))}`;
  if (goal.kind === "showup" && goal.scope === "week") return `<b>${progress.current ?? 0}</b> / ${progress.target} wk at ${goal.perWeek}×`;
  return `<b>${formatGoalValue(goal, progress.current ?? 0)}</b> / ${formatGoalValue(goal, progress.target)} ${progress.unit}`;
}

function buildGoalRingHtml(goal, progress, isCompleted) {
  return buildFigureRingHtml({ color: getGoalColor(goal), moveId: getGoalMoveId(goal), shareDone: isCompleted ? 1 : progress.fraction, ringKey: goal.id ? `goal:${goal.id}` : "" });
}

function buildFigureRingHtml({ color, moveId, shareDone, ringKey }) {
  const ringLength = 2 * Math.PI * 27;
  return `
    <span class="goal-ring" style="--goal-color:${color}">
      <svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="27" class="ring-track"/>
        ${shareDone ? `<circle cx="30" cy="30" r="27" class="goal-ring-fill" ${ringKey ? buildRingAttributes(ringKey, shareDone) : ""} stroke-dasharray="${ringLength * shareDone} ${ringLength}"/>` : ""}</svg>
      ${buildFigureSvg(moveId, { isStill: true })}
    </span>`;
}

// The goal's page (and the preview while you build one): numbers, track, checkpoints, dates.
function buildGoalDetailsHtml(goal) {
  const progress = getGoalProgress(goal);
  const isCompleted = Boolean(goal.completedDate) || progress.isDone;
  const tags = [!goal.savedWorkoutId && findGoalKind(goal.kind).label, getScopeTag(goal), ...describeGoalConditions(goal), goal.isMatchingRace && getRaceTarget(goal) && "Matches race day",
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

export function openGoalPage(goal) {
  const attributes = (action) => `data-goal-action="${action}" data-goal-id="${goal.id}" data-closes-sheet`;
  const savedWorkout = findWorkoutOfGoal(goal);
  openInfoSheet(getGoalSubjectName(goal), `
    <div class="session-sheet" style="--type-color:${getGoalColor(goal)}">
      <span class="session-sheet-figure">${buildFigureSvg(getGoalMoveId(goal))}</span>
      ${buildGoalDetailsHtml(goal)}
      ${buildActionRowHtml([
        ...(isDistanceUnderTime(goal) ? [{ icon: "clock", label: "Track my time", attributes: attributes("track-time") }] : []),
        ...(savedWorkout ? [{ icon: "play", label: "Workout", attributes: `data-open-session="${rememberSessionItem(makeSavedWorkoutCardItem(savedWorkout)).id}"` }] : []),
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


// ---------- Goal rings on Today ----------

const MOST_GOALS_ON_TODAY = 3;

function describeSetOnToday(goals) {
  const workoutGoals = goals.filter((goal) => goal.savedWorkoutId);
  return workoutGoals.length ? describeHealedBy(workoutGoals) : nameGoals(goals);
}

// Your groups of goals first (Triathlon, Lifting, Physical therapy...), then the goals on their own, soonest first.
// Each is a ring with how far along it is. Tap one for its page.
function listTodayGoalRings(activeGoals) {
  const { doneCount, totalCount } = addUpTherapy(listTherapyWorkouts());
  const sets = splitIntoGroups(activeGoals, { isWholeList: true }).filter(({ members }) => members.length);
  const makeSetRing = (groupId, detail, shareDone) => {
    const { label, color } = getGoalGroup(groupId);
    return { key: `group:${groupId}`, name: label, detail, color, shareDone, attributes: `data-show-goal-group="${groupId}"` };
  };
  const isTherapyCounted = totalCount > 0 && !activeGoals.some((goal) => goal.savedWorkoutId); // then its ring is this week's workouts
  return [
    ...sets.filter(({ groupId }) => groupId && !(isTherapyCounted && groupId === "therapy"))
      .map(({ groupId, members }) => makeSetRing(groupId, getGoalGroup(groupId).subtitle || describeSetOnToday(members), getAverageShareDone(members))),
    ...(isTherapyCounted ? [makeSetRing("therapy", `${doneCount} of ${totalCount} this week`, doneCount / totalCount)] : []),
    ...sets.filter(({ groupId }) => !groupId).map(({ members: [goal] }) => ({
      key: goal.id, name: getGoalSubjectName(goal), detail: describeGoalTarget(goal), color: getGoalColor(goal), shareDone: getAverageShareDone([goal]),
      attributes: `data-goal-action="open-goal" data-goal-id="${goal.id}"`,
    })),
  ];
}

export function buildTodayGoalsHtml() {
  const activeGoals = getActiveGoals();
  if (activeGoals.length === 0) return `<button class="today-set-goal" data-goal-action="new-goal">${buildIconSvg("target")} Set a goal</button>`;
  const ringLength = 2 * Math.PI * 30;
  const rings = listTodayGoalRings(activeGoals);
  return `
    <button class="today-heading" data-action="go-tab" data-tab="progress" data-view="goals">
      <span>Goals</span><span class="today-heading-value">${rings.length > MOST_GOALS_ON_TODAY ? "See all" : ""}</span><span class="chevron">›</span>
    </button>
    <div class="today-goals">
      ${rings.slice(0, MOST_GOALS_ON_TODAY).map(({ key, name, detail, color, shareDone, attributes }) => `
          <button class="today-goal" ${attributes} style="--goal-color:${color}">
            <span class="today-goal-ring">
              <svg viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r="30" class="ring-track"/>
                ${shareDone ? `<circle cx="34" cy="34" r="30" class="goal-ring-fill" ${buildRingAttributes(`today-goal:${key}`, shareDone)} stroke-dasharray="${ringLength * shareDone} ${ringLength}"/>` : ""}</svg>
              <b>${Math.round(shareDone * 100)}<small>%</small></b>
            </span>
            <span class="today-goal-text"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(detail)}</small></span>
          </button>`).join("")}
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

export function buildAwardsViewHtml() {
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

// "1,760 yd in 35:00" when you already swim 1,760 yd: only the time is left, so it counts time from now on.
for (const goal of getGoals().filter((each) => !each.completedDate && isDistanceUnderTime(each) && canAlreadyGoTheDistance(each))) {
  Object.assign(goal, makeBestTimeGoal(goal), { startValueDate: getTodayCentralDate() });
  if (goal.planning) Object.assign(goal.planning, { nextValue: makeStartingNextValue(goal), pendingChange: null, changes: [], missStreak: 0 }); // its old steps were yards
  goal.celebratedCheckpointCount = getGoalProgress(goal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
  saveData();
}

// Medals you already had before this update arrive quietly, not as a burst of confetti.
if (!data.seenAwardKeys) {
  data.seenAwardKeys = getEarnedAwardKeys();
  saveData();
}


// ============================================================
// Taps
// ============================================================

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-goal-action]");
  if (!actionButton) return;
  const { goalAction, goalId } = actionButton.dataset;

  if (goalAction === "open-goal") { openGoalPage(findGoal(goalId)); return; }
  if (goalAction === "open-award") { openAwardPage(computeAwardLadders().find((ladder) => ladder.name === actionButton.dataset.award)); return; }
  if (goalAction === "toggle-done-goals") { isShowingDoneGoals = !isShowingDoneGoals; redrawCurrentTab(); return; }
  if (goalAction === "new-goal") { openGoalSheet(); return; }
  if (goalAction === "edit-goal") { openGoalSheet(findGoal(goalId)); return; }
  if (goalAction === "track-time") { openGoalSheet(makeBestTimeGoal(findGoal(goalId))); return; }
  if (goalAction === "delete-goal") { deleteGoal(goalId); return; }
});
