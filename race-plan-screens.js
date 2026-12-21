// Race plan on screen: the race card on the Plan tab (weeks, each week's checklist of sessions, projected finish,
// the latest change with Undo), this week's checklist on Today, the setup sheet, and
// the recovery tap in the log sheet. All the math is in race-plan.js.
import { buildTypedClockHtml, buildTypedNumberHtml } from "./typed-number.js";
import { data, saveData } from "./store.js";
import { getTodayCentralDate, getCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { buildFigureSvg, findMoveIdForExercise } from "./figures.js";
import {
  RACE_TYPES, getEffectiveWeeks, describeSessionAmount, buildSessionLogDetails,
  getActivityTypeIdForSport, getCurrentWeekNumber, getWeekProgress, getWeekPace, getOverallPace,
  undoChange, reviewFinishedWeeks, projectFinish, getGoalSplits, makeRacePlanDraft,
  saveRacePlan, removeRacePlan, countPlanWeeks, buildWeekRowsFromAnswers, getSessionGoal, getRaceLegs, storeImportedPlanWeeksOnce,
  getRaceDaysPerWeek, getRaceWeekdays, getDefaultRaceWeekdays, describeSessionName, getOtherSessionsOfKind, moveWorkoutToNextSession,
} from "./race-plan.js";
import { buildFigureStageHtml, redrawCurrentTab, openLogSheetPrefilled, buildDoneAndEditButtonsHtml, logAsPlanned, buildExerciseRowHtml, buildTypePillHtml } from "./app.js";
import { findActivityType } from "./store.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const element = (id) => document.getElementById(id);

const SPORT_LOOKS = {
  swim:     { label: "Swim",     kindLabel: "Swim",     color: "#2382e0", moveId: "swim" },
  bike:     { label: "Bike",     kindLabel: "Bike",     color: "#ee8a1f", moveId: "bike" },
  run:      { label: "Run",      kindLabel: "Run",      color: "#1fa35b", moveId: "run" },
  strength: { label: "Strength", kindLabel: "Strength", color: "#6c4ee6", moveId: null },
  saved:    { label: "Workout",  kindLabel: "KOT",      color: "#e0467c", moveId: null },
};
const PACE_LABELS = { on: "On track", ahead: "Ahead", behind: "Behind", missed: "Missed", fast: "Ease up" };

let viewedWeekNumber = null;    // the week shown on the card (null = this week)
let isRaceTodayMoreOpen = false; // Today: the rest of this week's open sessions fold away
let isRaceMoreOpen = false;      // the race legs, week bars and race-day forecast fold away to keep the card calm
let raceDraft = null;           // the setup sheet's answers while open

function getMoveIdForSport(sport) {
  if (sport === "saved") return findMoveIdForExercise("KOT calf raise") ?? findMoveIdForExercise("Romanian Deadlift");
  return SPORT_LOOKS[sport].moveId ?? findMoveIdForExercise("Romanian Deadlift");
}

// 249.5 -> "4:10" (hours:minutes); under an hour -> "41:56" (minutes:seconds).
export function formatRaceClock(totalMinutes) {
  const roundedSeconds = Math.round(totalMinutes * 60);
  if (roundedSeconds >= 3600) return `${Math.floor(roundedSeconds / 3600)}:${String(Math.round((roundedSeconds % 3600) / 60)).padStart(2, "0")}`;
  return `${Math.floor(roundedSeconds / 60)}:${String(roundedSeconds % 60).padStart(2, "0")}`;
}

const WEEKDAY_SHORT_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatWeekday(centralDate) {
  return new Date(`${centralDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" });
}

function formatShortDate(centralDate) {
  return new Date(`${centralDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}

// Base / Build / Peak for climbing weeks, by how far into the plan they are.
function getPhaseLabel(row, totalWeeks) {
  if (row.kind === "race") return "Race week";
  if (row.kind === "taper") return "Taper";
  if (row.kind === "recovery") return "Recovery";
  const shareOfPlan = row.weekNumber / totalWeeks;
  return shareOfPlan < 0.3 ? "Base" : shareOfPlan < 0.7 ? "Build" : "Peak";
}

// A rough "training minutes" for a week, so the week bars rise and fall like the plan.
function estimateWeekLoad(row) {
  if (row.kind === "race") return 0;
  return row.swimYards / 40 + row.swimReps * row.swimRepYards / 40 + row.bikeMiles * 4 + row.bikeReps * row.bikeRepMinutes * 2
    + (row.easyRunMiles + row.longRunMiles) * 11 + row.brickMinutes;
}


// ============================================================
// Plan tab: the race card
// ============================================================

export function buildRaceCardHtml() {
  const racePlan = data.racePlan;
  if (!racePlan) return `<button class="quiet-button accent race-add-button" data-race-action="open-setup">🏁 Race plan</button>`;

  const race = RACE_TYPES[racePlan.raceType];
  const weeks = getEffectiveWeeks(racePlan);
  const currentWeekNumber = getCurrentWeekNumber(racePlan);
  const daysToRace = countDaysBetween(getTodayCentralDate(), racePlan.raceDate);
  const isRaceOver = daysToRace < 0;
  const shownWeekNumber = Math.min(Math.max(viewedWeekNumber ?? currentWeekNumber, 1), weeks.length);

  const topHtml = `
    <div class="race-top">
      <div class="race-figures">${["swim", "bike", "run"].map((sport) => `<span class="race-figure" style="--sport-color:${SPORT_LOOKS[sport].color}">${buildFigureSvg(SPORT_LOOKS[sport].moveId, { isStill: true })}</span>`).join("")}</div>
      <div class="goal-card-title">
        <strong>${race.label} tri</strong>
        <span class="goal-tags">${isRaceOver ? "" : `<span class="pace-pill ${currentWeekNumber >= 1 ? getOverallPace(racePlan) : "on"}">${currentWeekNumber >= 1 ? PACE_LABELS[getOverallPace(racePlan)] : `Starts ${formatShortDate(racePlan.startDate)}`}</span>`}
        ${racePlan.goalMinutes ? `<span class="goal-kind-tag">🎯 ${formatRaceClock(racePlan.goalMinutes)}</span>` : ""}</span>
      </div>
      <span class="goal-status ${isRaceOver ? "done" : ""}">${isRaceOver ? "✓" : daysToRace === 0 ? "🏁" : `${daysToRace}d`}</span>
      <button class="icon-button" data-race-action="open-setup" aria-label="Edit race plan">✎</button>
    </div>`;

  if (isRaceOver) {
    return `
      <div class="card race-card">${topHtml}
        <div class="race-finished">🏁 ${formatShortDate(racePlan.raceDate)} · Race done 🎉</div>
        <button class="quiet-button" data-race-action="remove-plan">Remove race plan</button>
      </div>`;
  }

  return `
    <div class="card race-card">
      ${racePlan.showPlanUpdatedNote ? `
        <div class="race-week-change race-updated-note"><span>⟳ Plan updated: each week is now a checklist. Do the sessions in any order, on any day, and each log checks off one of its kind. Your saved KOT Hard, Strength and KOT Easy workouts are on the list</span>
          <button class="icon-button" data-race-action="dismiss-updated-note" aria-label="Dismiss">✕</button></div>` : ""}
      ${topHtml}
      ${buildWeekDetailHtml(weeks, shownWeekNumber, currentWeekNumber)}
      <button class="race-more-toggle" data-race-action="toggle-race-more" aria-expanded="${isRaceMoreOpen}">
        <span>${isRaceMoreOpen ? "Less" : "Race day forecast"}</span><span class="race-more-chevron">›</span>
      </button>
      <div class="race-more ${isRaceMoreOpen ? "is-open" : ""}"><div class="race-more-inner">
        ${buildRaceLegsHtml(racePlan)}
        ${buildWeekBarsHtml(weeks, currentWeekNumber, shownWeekNumber)}
        ${buildProjectionHtml(racePlan)}
      </div></div>
    </div>`;
}

// One bar per week: height = planned training, color = how much got done. 🏁 on race week.
function buildWeekBarsHtml(weeks, currentWeekNumber, shownWeekNumber) {
  const biggestLoad = Math.max(...weeks.map(estimateWeekLoad), 1);
  const barsHtml = weeks.map((row) => {
    const isPast = row.weekNumber < currentWeekNumber;
    let doneShare = 0;
    if (row.weekNumber <= currentWeekNumber && row.kind !== "race") {
      const weekProgress = getWeekProgress(row.weekNumber);
      doneShare = weekProgress.doneSessionCount / weekProgress.requiredSessionCount;
    }
    const stateClass = row.kind === "race" ? "race" : isPast ? (doneShare >= 0.99 ? "done" : doneShare >= 0.6 ? "partial" : "missed") : row.weekNumber === currentWeekNumber ? "now" : "";
    const heightShare = row.kind === "race" ? 1 : Math.max(estimateWeekLoad(row) / biggestLoad, 0.15);
    return `
      <button class="week-bar ${stateClass} ${row.weekNumber === shownWeekNumber ? "is-shown" : ""} ${row.change ? "has-change" : ""}" data-race-action="show-week" data-week="${row.weekNumber}" aria-label="Week ${row.weekNumber}">
        <span class="week-bar-fill" style="height:${Math.round(heightShare * 100)}%">${row.kind === "race" ? "🏁" : ""}
          ${row.weekNumber === currentWeekNumber && row.kind !== "race" ? `<span class="week-bar-done" style="height:${Math.round(doneShare * 100)}%"></span>` : ""}</span>
      </button>`;
  }).join("");
  return `<div class="week-bars">${barsHtml}</div>`;
}

// "‹ Week 3 · Base ›", what got done (5/10, kind chips, Mon–Sun of what you logged), and the checklist.
function buildWeekDetailHtml(weeks, shownWeekNumber, currentWeekNumber) {
  const racePlan = data.racePlan;
  const row = weeks[shownWeekNumber - 1];
  const weekProgress = getWeekProgress(shownWeekNumber);
  const isThisWeek = shownWeekNumber === currentWeekNumber;
  const pace = shownWeekNumber <= currentWeekNumber ? getWeekPace(weekProgress) : null;

  return `
    <div class="race-week-row">
      <button class="round-step small" data-race-action="show-week" data-week="${shownWeekNumber - 1}" ${shownWeekNumber <= 1 ? "disabled" : ""} aria-label="Week before">‹</button>
      <div class="race-week-name">
        <b>Week ${shownWeekNumber}</b><span>${getPhaseLabel(row, weeks.length)} · ${formatShortDate(weekProgress.weekStart)}</span>
      </div>
      ${pace ? `<span class="pace-pill ${pace}">${PACE_LABELS[pace]}</span>` : ""}
      <button class="round-step small" data-race-action="show-week" data-week="${shownWeekNumber + 1}" ${shownWeekNumber >= weeks.length ? "disabled" : ""} aria-label="Week after">›</button>
    </div>
    ${row.change ? `
      <div class="race-week-change"><span>⟳ ${escapeHtml(row.change.reason)}</span>
        <button class="pill-button" data-race-action="undo-change" data-change-id="${row.change.id}">↶ Undo</button></div>`
      : row.isCatchingUp ? `<div class="race-week-change">⟳ Building back up</div>`
      : row.isRaisedToStart ? `<div class="race-week-change">⟳ Raised to your starting point</div>` : ""}
    ${buildWeekCountHtml(weekProgress)}
    ${shownWeekNumber < currentWeekNumber ? buildLoggedWeekStripHtml(weekProgress) : ""}
    ${buildChecklistHtml(weekProgress.sessions.filter((session) => !session.isDone), shownWeekNumber, { canLog: isThisWeek, weekProgress })}
    ${buildChecklistHtml(weekProgress.sessions.filter((session) => session.isDone).sort(byDateDone), shownWeekNumber, { canLog: isThisWeek, weekProgress })}
    ${row.kind === "race" ? `<p class="race-day-note">🏁 ${new Date(`${racePlan.raceDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}</p>` : ""}`;
}

const byDateDone = (first, second) => first.workout.performedAt.localeCompare(second.workout.performedAt);

// "5 of 10" and a chip per kind (Swim 1/2, Bike ✓ ...). A kind turns solid once all of it is done.
function buildWeekCountHtml(weekProgress) {
  const chipsHtml = weekProgress.categories.map((category) => {
    const look = SPORT_LOOKS[category.id];
    const isDone = category.done >= category.total;
    return `<span class="race-kind-chip ${isDone ? "done" : ""}" style="--type-color:${look.color}">${isDone ? "✓ " : ""}${look.kindLabel}${isDone ? "" : ` <b>${category.done}/${category.total}</b>`}</span>`;
  }).join("");
  return `
    <div class="race-week-count">
      <span class="race-week-count-number"><b>${weekProgress.doneSessionCount}</b><small>of ${weekProgress.requiredSessionCount}</small></span>
      <div class="race-kind-chips">${chipsHtml}</div>
    </div>`;
}

// Mon–Sun of what you actually logged in a past week (this week's is in the header): a dot per workout in its type color, ✓ on days with anything.
function buildLoggedWeekStripHtml(weekProgress) {
  const todayDate = getTodayCentralDate();
  const cellsHtml = WEEKDAY_SHORT_NAMES.map((dayName, dayIndex) => {
    const date = addDaysToDate(weekProgress.weekStart, dayIndex);
    const workoutsThatDay = weekProgress.workoutsThisWeek.filter((workout) => getCentralDate(workout.performedAt) === date);
    const dotsHtml = workoutsThatDay.map((workout) => `<i style="background:${findActivityType(workout.activityTypeId)?.color ?? "#5b6b78"}"></i>`).join("");
    return `
      <span class="race-logged-day ${workoutsThatDay.length ? "has-log" : ""} ${date === todayDate ? "is-today" : ""}">
        <small>${dayName[0]}</small><b>${workoutsThatDay.length ? "✓" : ""}</b><span class="sport-dots">${dotsHtml}</span>
      </span>`;
  }).join("");
  return `<div class="race-logged-week">${cellsHtml}</div>`;
}

// A list of sessions: figure, name, amount, a quiet "usually Tue" hint; ✓ Done / ✎ when open, ✓ Thu when done.
function buildChecklistHtml(sessions, weekNumber, { canLog, weekProgress }) {
  if (sessions.length === 0) return "";
  return `<div class="exercise-list race-sessions">${sessions.map((session) => buildSessionRowHtml(session, weekNumber, { canLog, weekProgress })).join("")}</div>`;
}

function buildSessionRowHtml(session, weekNumber, { canLog, weekProgress }) {
  const look = SPORT_LOOKS[session.sport];
  const loggedWorkout = session.workout;
  const canMove = loggedWorkout && canLog && getOtherSessionsOfKind(weekProgress, session).length > 0;
  const rightHtml = loggedWorkout ? `
      <span class="race-check-done">
        <span class="race-check-mark">✓<small>${formatWeekday(getCentralDate(loggedWorkout.performedAt))}</small></span>
        <button class="icon-button small" data-action="edit-logged-workout" data-id="${loggedWorkout.id}" aria-label="Edit what you did">✎</button>
        ${canMove ? `<button class="icon-button small" data-race-action="move-log" data-week="${weekNumber}" data-session-key="${session.key}" aria-label="Count it for another ${look.label.toLowerCase()}">⇄</button>` : ""}
      </span>`
    : canLog ? buildDoneAndEditButtonsHtml(`data-race-action="log-session" data-week="${weekNumber}" data-session-key="${session.key}"`,
      describeSessionName(session), look.color, { isSmall: true }) : "";
  const hintText = session.isRaceDay ? `🏁 ${formatWeekday(session.hintDate)}` : loggedWorkout ? "" : `usually ${formatWeekday(session.hintDate)}`;
  if (session.sport === "saved") return buildSavedSessionHtml(session, { weekNumber, loggedWorkout, rightHtml, hintText });
  const amountText = describeSessionAmount(session);
  return `
    <div class="plan-row race-session ${loggedWorkout ? "is-checked" : ""}" style="--type-color:${look.color}">
      <button class="exercise-row" data-action="open-move" data-move="${getMoveIdForSport(session.sport)}" data-target="${escapeHtml(amountText)}">
        ${buildFigureStageHtml(getMoveIdForSport(session.sport))}
        <span class="exercise-row-text">
          <strong>${escapeHtml(describeSessionName(session))}</strong>
          <span class="race-tags">
            ${amountText && session.sport !== "strength" ? `<span class="race-style-tag">${escapeHtml(amountText)}</span>` : session.minutes ? `<span class="race-style-tag">${session.minutes} min</span>` : ""}
            ${session.isOptional ? `<span class="race-style-tag quiet">Optional</span>` : ""}
            ${hintText ? `<span class="race-hint">${hintText}</span>` : ""}
          </span>
        </span>
      </button>
      ${rightHtml}
    </div>
    ${loggedWorkout ? "" : buildSessionGoalHtml(session, weekNumber, loggedWorkout)}`;
}

// A saved workout in the list: name, type pill, move count, figures; tap to fold open its moves and a link to the workout.
const openSavedSessionKeys = new Set();
function buildSavedSessionHtml(session, { weekNumber, loggedWorkout, rightHtml, hintText }) {
  const savedWorkout = data.savedWorkouts.find((eachWorkout) => eachWorkout.id === session.savedWorkoutId);
  const activityType = findActivityType(savedWorkout?.activityTypeId);
  const exerciseSets = savedWorkout?.targetDetails?.exercise_sets ?? [];
  const sessionKey = `${weekNumber}:${session.key}`;
  const isExpanded = openSavedSessionKeys.has(sessionKey);
  const previewMoveIds = exerciseSets.slice(0, 3).map((exerciseSet) => findMoveIdForExercise(exerciseSet.exercise_name));
  const hiddenMoveCount = exerciseSets.length - previewMoveIds.length;
  return `
    <div class="saved-session ${loggedWorkout ? "is-checked" : ""} ${isExpanded ? "is-expanded" : ""}" style="--type-color:${activityType?.color ?? SPORT_LOOKS.saved.color}">
      <div class="plan-row race-session">
        <button class="saved-session-summary" data-race-action="toggle-saved-session" data-session-key="${sessionKey}" aria-expanded="${isExpanded}">
          <span class="saved-session-text">
            <strong>${escapeHtml(session.savedWorkoutName)}</strong>
            <span class="race-tags">
              ${buildTypePillHtml(activityType)}
              ${exerciseSets.length ? `<span class="time-tag">${exerciseSets.length} ${exerciseSets.length === 1 ? "move" : "moves"}</span>` : ""}
              ${session.minutes ? `<span class="time-tag">◷ ${session.minutes} min</span>` : ""}
              ${hintText ? `<span class="race-hint">${hintText}</span>` : ""}
            </span>
          </span>
          <span class="chevron saved-session-chevron">›</span>
        </button>
        ${rightHtml}
      </div>
      ${previewMoveIds.length && !loggedWorkout ? `<div class="saved-session-figures">${previewMoveIds.map((moveId) => buildFigureStageHtml(moveId)).join("")}${hiddenMoveCount > 0 ? `<span class="muted">+${hiddenMoveCount}</span>` : ""}</div>` : ""}
      <div class="goal-details"><div class="goal-details-inner">
        <div class="exercise-list">${exerciseSets.map(buildExerciseRowHtml).join("")}</div>
        <div class="card-actions"><button class="pill-button" data-action="edit-saved-workout" data-id="${session.savedWorkoutId}">Open saved workout ›</button></div>
      </div></div>
    </div>`;
}

// Swim 0.93 mi · T1 · Bike 24.9 mi · T2 · Run 6.2 mi, each with its goal time (or today's time).
function buildRaceLegsHtml(racePlan) {
  const legsHtml = getRaceLegs(racePlan).map((leg) => {
    if (!leg.miles) return `<span class="race-leg-chip transition"><b>${leg.id.toUpperCase()}</b><small>${formatRaceClock(leg.minutes)}</small></span>`;
    return `
      <span class="race-leg-chip" style="--sport-color:${SPORT_LOOKS[leg.id].color}">
        <span class="race-leg-chip-figure">${buildFigureSvg(SPORT_LOOKS[leg.id].moveId, { isStill: true })}</span>
        <b>${leg.miles.toFixed(leg.miles < 1 ? 2 : 1)} mi</b>
        <small>${racePlan.goalMinutes ? "🎯 " : "≈ "}${formatRaceClock(leg.minutes)}</small>
      </span>`;
  }).join("");
  return `<div class="race-legs">${legsHtml}</div>`;
}

// Under a long swim, long ride or run: "🎯 55:00–1:00 · 11:00–12:00 /mi  On track", and why.
function buildSessionGoalHtml(session, weekNumber, loggedWorkout) {
  const goal = getSessionGoal(session, weekNumber, loggedWorkout);
  if (!goal) return "";
  const paceText = session.sport === "bike"
    ? `${(60 / goal.highMinutesPerUnit).toFixed(1)}–${(60 / goal.lowMinutesPerUnit).toFixed(1)} mph`
    : `${formatRaceClock(goal.lowMinutesPerUnit)}–${formatRaceClock(goal.highMinutesPerUnit)} /${session.sport === "swim" ? "100yd" : "mi"}`;
  const comparedText = goal.comparedPace == null ? ""
    : session.sport === "bike" ? `${(60 / goal.comparedPace).toFixed(1)} mph` : formatRaceClock(goal.comparedPace);
  return `
    <div class="race-session-goal" style="--type-color:${SPORT_LOOKS[session.sport].color}">
      <div class="race-session-goal-top">
        <b>🎯 ${goal.lowMinutes ? `${formatRaceClock(goal.lowMinutes)}–${formatRaceClock(goal.highMinutes)}` : paceText}</b>
        ${goal.lowMinutes ? `<small>${paceText}</small>` : ""}
        ${goal.state ? `<span class="pace-pill ${goal.state === "fast" ? "behind" : goal.state}">${PACE_LABELS[goal.state]}</span>` : ""}
      </div>
      <small class="race-session-goal-why">${comparedText ? `${goal.isLogged ? "✓ This one" : "Last"} ${comparedText} · ` : ""}${escapeHtml(goal.reason)}</small>
    </div>`;
}

// "Race today 4:10 → 🎯 3:00" with a bar per leg (fill = today, tick = goal) and honest warnings.
function buildProjectionHtml(racePlan) {
  const projection = projectFinish(racePlan);
  const legs = ["swim", "bike", "run"];
  const legRowsHtml = legs.map((sport) => {
    const nowMinutes = projection.splits[sport];
    const goalMinutes = projection.goalSplits?.[sport];
    const longest = Math.max(nowMinutes, goalMinutes ?? 0);
    return `
      <div class="race-leg" style="--sport-color:${SPORT_LOOKS[sport].color}">
        <span class="race-leg-figure">${buildFigureSvg(SPORT_LOOKS[sport].moveId, { isStill: true })}</span>
        <span class="race-leg-bar">
          <span class="race-leg-now" style="width:${(nowMinutes / longest) * 100}%"></span>
          ${goalMinutes ? `<span class="race-leg-goal" style="left:${(goalMinutes / longest) * 100}%"></span>` : ""}
        </span>
        <span class="race-leg-times"><b>${formatRaceClock(nowMinutes)}</b>${goalMinutes ? `<small>🎯 ${formatRaceClock(goalMinutes)}</small>` : ""}</span>
      </div>`;
  }).join("");

  const formatPace = (minutes) => formatRaceClock(minutes);
  const warningTexts = projection.warnings.map((warning) => {
    if (warning.sport === "bike") return `🚴 ${warning.needed.toFixed(1)} mph needed · now ${warning.now.toFixed(1)}`;
    if (warning.sport === "swim") return `🏊 ${formatPace(warning.needed)} /100yd needed · now ${formatPace(warning.now)}`;
    return `🏃 ${formatPace(warning.needed)} /mi needed · now ${formatPace(warning.now)}${projection.speeds.isRunPaceGuessed ? " (guess)" : ""}`;
  });

  return `
    <div class="race-projection">
      <div class="race-total">
        <small>Race today</small><b>${formatRaceClock(projection.totalMinutes)}</b>
        ${racePlan.goalMinutes ? `<span class="race-goal-arrow">→ 🎯 ${formatRaceClock(racePlan.goalMinutes)}</span>` : `<span class="race-goal-arrow">→ 🏁 Finish</span>`}
        ${projection.isStretch ? `<span class="pace-pill behind">Stretch</span>` : racePlan.goalMinutes ? `<span class="pace-pill on">Reachable</span>` : ""}
      </div>
      ${legRowsHtml}
      ${warningTexts.length ? `<div class="race-warnings">${warningTexts.map((text) => `<span>⚠️ ${escapeHtml(text)}</span>`).join("")}</div>` : ""}
    </div>`;
}


// ============================================================
// Today: this week's checklist, with what usually goes on today up front (do any of it any day)
// ============================================================

export function buildRaceTodayHtml() {
  const racePlan = data.racePlan;
  if (!racePlan) return "";
  const weeks = getEffectiveWeeks(racePlan);
  const currentWeekNumber = getCurrentWeekNumber(racePlan);
  if (currentWeekNumber > weeks.length) return "";
  const todayDate = getTodayCentralDate();

  if (currentWeekNumber < 1) {
    const firstWeek = getWeekProgress(1);
    return `
      <div class="card plan-block race-today">
        <div class="plan-block-top"><span class="block-number">🏁</span>
          <div class="plan-block-title"><h2 class="display-title">Week 1</h2><span class="time-tag">Starts ${formatWeekday(racePlan.startDate)} ${formatShortDate(racePlan.startDate)}</span></div></div>
        ${buildWeekCountHtml(firstWeek)}
        ${buildChecklistHtml(firstWeek.sessions, 1, { canLog: false, weekProgress: firstWeek })}
      </div>`;
  }

  const weekProgress = getWeekProgress(currentWeekNumber);
  const pace = getWeekPace(weekProgress);
  const openSessions = weekProgress.sessions.filter((session) => !session.isDone);
  const isWeekDone = openSessions.every((session) => session.isOptional);
  // Up front: what usually goes on today; else the next one by its usual day (wrapping round the week).
  let upFrontSessions = openSessions.filter((session) => session.hintDate === todayDate);
  if (upFrontSessions.length === 0 && openSessions.length) {
    const daysAfterToday = (session) => (countDaysBetween(todayDate, session.hintDate) + 7) % 7;
    const nextGap = Math.min(...openSessions.map(daysAfterToday));
    upFrontSessions = openSessions.filter((session) => daysAfterToday(session) === nextGap);
  }
  const otherOpenSessions = openSessions.filter((session) => !upFrontSessions.includes(session));
  const firstColor = SPORT_LOOKS[(upFrontSessions[0] ?? weekProgress.sessions[0]).sport].color;

  return `
    <div class="card plan-block race-today ${isWeekDone ? "is-done" : ""}" style="--type-color:${firstColor}">
      <div class="plan-block-top">
        <span class="block-number">${isWeekDone ? "✓" : "🏁"}</span>
        <div class="plan-block-title">
          <h2 class="display-title">This week</h2>
          <div class="card-heading-tags"><span class="time-tag">Wk ${currentWeekNumber}</span><span class="pace-pill ${pace}">${PACE_LABELS[pace]}</span></div>
        </div>
      </div>
      ${buildWeekCountHtml(weekProgress)}
      ${isWeekDone ? `<div class="done-banner">✓ All done</div>` : buildChecklistHtml(upFrontSessions, currentWeekNumber, { canLog: true, weekProgress })}
      ${otherOpenSessions.length ? `
        <div class="race-more-left ${isRaceTodayMoreOpen ? "is-expanded" : ""}">
          <button class="race-more-toggle" data-race-action="toggle-today-more" aria-expanded="${isRaceTodayMoreOpen}">
            <span>${otherOpenSessions.length} more this week · any day</span><span class="race-more-chevron">›</span>
          </button>
          <div class="goal-details"><div class="goal-details-inner">
            ${buildChecklistHtml(otherOpenSessions, currentWeekNumber, { canLog: true, weekProgress })}
          </div></div>
        </div>` : ""}
    </div>`;
}


// ============================================================
// Log sheet: recovery tap (shown while a race plan is on)
// ============================================================

let raceCheckDraft = {};

const CHECK_ROWS = [
  { key: "recovery", icon: "🔋", choices: [["good", "Good"], ["ok", "OK"], ["poor", "Poor"]] },
];

function drawRaceCheckFields() {
  const container = element("race-check-fields");
  container.innerHTML = CHECK_ROWS.map((row) => `
    <div class="race-check-row">
      <span class="race-check-icon">${row.icon}</span>
      <div class="segmented">${row.choices.map(([value, label]) => `
        <button type="button" class="${raceCheckDraft[row.key] === value ? "selected" : ""} ${value === "poor" ? "warn" : ""}" data-race-check="${row.key}" data-value="${value}">${label}</button>`).join("")}</div>
    </div>`).join("");
}

// Called each time the log sheet opens.
export function resetRaceCheckFields(isLogging) {
  raceCheckDraft = {};
  const container = element("race-check-fields");
  container.hidden = !(isLogging && data.racePlan);
  if (!container.hidden) drawRaceCheckFields();
}

export function readRaceCheck() {
  if (element("race-check-fields").hidden || Object.keys(raceCheckDraft).length === 0) return null;
  return { ...raceCheckDraft };
}

element("race-check-fields").addEventListener("click", (event) => {
  const choiceButton = event.target.closest("[data-race-check]");
  if (!choiceButton) return;
  const { raceCheck: key, value } = choiceButton.dataset;
  raceCheckDraft[key] = raceCheckDraft[key] === value ? undefined : value; // tap again to clear
  if (raceCheckDraft[key] === undefined) delete raceCheckDraft[key];
  drawRaceCheckFields();
});


// ============================================================
// Setup sheet: race, date, goal, starting point, days a week
// ============================================================

function openRaceSetup() {
  raceDraft = data.racePlan ? structuredClone(data.racePlan) : makeRacePlanDraft("built");
  drawRaceSetup();
  element("race-sheet").hidden = false;
  element("race-sheet").scrollTop = 0;
}

function closeRaceSetup() {
  element("race-sheet").hidden = true;
  raceDraft = null;
}

// − value + with a small label. step can be a number of minutes, miles or yards.
// Tap the value to type it; a pace (isClock) types minutes and seconds in their own boxes.
function buildSmallStepperHtml(field, value, label, step, isClock = false) {
  const valueHtml = isClock ? buildTypedClockHtml(`race:${field}`, value) : buildTypedNumberHtml(`race:${field}`, value);
  return `
    <div class="race-stepper">
      <button type="button" data-race-action="step" data-field="${field}" data-step="${-step}" aria-label="Less">−</button>
      <span><b>${valueHtml}</b><small>${label}</small></span>
      <button type="button" data-race-action="step" data-field="${field}" data-step="${step}" aria-label="More">+</button>
    </div>`;
}

function drawRaceSetup() {
  const isImported = raceDraft.source === "imported";
  const totalWeeks = countPlanWeeks(raceDraft.startDate, raceDraft.raceDate);
  const baseline = raceDraft.baseline;

  const raceTypeTilesHtml = Object.values(RACE_TYPES).map((race) => `
    <button type="button" class="chip type-tile ${raceDraft.raceType === race.id ? "selected" : ""}" style="--type-color:#1fa35b" data-race-action="pick-race" data-race="${race.id}">
      <b class="race-type-name">${race.label}</b><span>${race.runMiles} mi run</span>
    </button>`).join("");

  const whenHtml = isImported ? `
    <div class="card race-readout">
      <span>🏁 ${new Date(`${raceDraft.raceDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
      <span>${RACE_TYPES[raceDraft.raceType].label} · ${totalWeeks} wk · 5 days</span>
    </div>` : `
    <div class="chips three">${raceTypeTilesHtml}</div>
    <p class="sheet-label">🏁 Race day</p>
    <div class="deadline-chips">
      <label class="date-chip selected">📅 ${formatShortDate(raceDraft.raceDate)}
        <input type="date" id="race-date-input" min="${addDaysToDate(raceDraft.startDate, 20)}" value="${raceDraft.raceDate}"></label>
    </div>
    <p class="deadline-readout">${totalWeeks} weeks <span>from ${formatShortDate(raceDraft.startDate)}</span></p>
    <p class="sheet-label">📅 Days a week</p>
    <div class="goal-picker">${[3, 4, 5, 6].map((days) => `<button type="button" class="${raceDraft.daysPerWeek === days ? "on" : ""}" data-race-action="pick-days" data-days="${days}">${days}</button>`).join("")}</div>`;

  const goalSplits = raceDraft.goalMinutes ? getGoalSplits(raceDraft.raceType, raceDraft.goalMinutes) : null;
  const goalHtml = `
    <div class="segmented">
      <button type="button" class="${raceDraft.goalMinutes ? "" : "selected"}" data-race-action="pick-goal" data-goal="finish">🏁 Finish</button>
      <button type="button" class="${raceDraft.goalMinutes ? "selected" : ""}" data-race-action="pick-goal" data-goal="time">⏱ Time</button>
    </div>
    ${raceDraft.goalMinutes ? `
      <div class="big-stepper race-goal-stepper">
        <button type="button" data-race-action="step" data-field="goalMinutes" data-step="-15">−15m</button>
        <button type="button" data-race-action="step" data-field="goalMinutes" data-step="-1">−1m</button>
        <div class="big-stepper-middle"><span class="big-stepper-value">${buildTypedClockHtml("race:goalMinutes", raceDraft.goalMinutes)}</span></div>
        <button type="button" data-race-action="step" data-field="goalMinutes" data-step="1">+1m</button>
        <button type="button" data-race-action="step" data-field="goalMinutes" data-step="15">+15m</button>
      </div>
      <div class="race-split-chips">
        ${["swim", "bike", "run"].map((sport) => `<span style="--sport-color:${SPORT_LOOKS[sport].color}">${buildFigureSvg(SPORT_LOOKS[sport].moveId, { isStill: true })}<b>${formatRaceClock(goalSplits[sport])}</b></span>`).join("")}
        <span><b>T ${formatRaceClock(goalSplits.transitions)}</b></span>
      </div>` : ""}`;

  const startingPointHtml = `
    <div class="race-start-row" style="--sport-color:${SPORT_LOOKS.swim.color}">
      <span class="race-leg-figure">${buildFigureSvg("swim", { isStill: true })}</span>
      ${buildSmallStepperHtml("baseline.swimYards", baseline.swimYards, "yd", 100)}
      ${buildSmallStepperHtml("baseline.swimMinutes", baseline.swimMinutes, "min", 1)}
    </div>
    <div class="race-start-row" style="--sport-color:${SPORT_LOOKS.bike.color}">
      <span class="race-leg-figure">${buildFigureSvg("bike", { isStill: true })}</span>
      ${buildSmallStepperHtml("baseline.bikeMiles", baseline.bikeMiles, "mi", 1)}
      ${buildSmallStepperHtml("baseline.bikeMinutes", baseline.bikeMinutes, "min", 5)}
    </div>
    <div class="race-start-row" style="--sport-color:${SPORT_LOOKS.run.color}">
      <span class="race-leg-figure">${buildFigureSvg("run", { isStill: true })}</span>
      ${buildSmallStepperHtml("baseline.runMiles", baseline.runMiles, "mi", 0.5)}
      ${buildSmallStepperHtml("baseline.runMinutesPerMile", baseline.runMinutesPerMile, "/mi", 0.25, true)}
    </div>`;

  const shortBuildWarnings = isImported ? [] : buildWeekRowsFromAnswers(raceDraft).warnings;
  const warningNames = { swimYards: "swim", bikeMiles: "ride", longRunMiles: "long run", easyRunMiles: "easy run", brickMinutes: "brick" };
  const shortBuildHtml = shortBuildWarnings.length ? `<div class="plan-warning"><span>⚠️ Short build: ${[...new Set(shortBuildWarnings.map((name) => warningNames[name]))].join(", ")} peak lower</span></div>` : "";

  element("race-sheet-body").innerHTML = `
    ${whenHtml}
    ${buildWeekdayPickerHtml()}
    <p class="sheet-label">🎯 Goal</p>
    ${goalHtml}
    <p class="sheet-label">📍 Where you are now</p>
    ${startingPointHtml}
    ${shortBuildHtml}
    <p class="sheet-label">Preview</p>
    <div class="card race-card">${buildProjectionHtml(raceDraft)}</div>
    ${data.racePlan ? `<button type="button" class="quiet-button danger" data-race-action="remove-plan">Remove race plan</button>` : ""}`;
}

// The usual training weekdays (only a hint on each session; do them any day).
function buildWeekdayPickerHtml() {
  const daysPerWeek = getRaceDaysPerWeek(raceDraft);
  const pickedWeekdays = [...(raceDraft.dayWeekdays ?? getRaceWeekdays(raceDraft))].sort();
  const chipsHtml = WEEKDAY_SHORT_NAMES.map((dayName, dayIndex) => {
    const dayPosition = pickedWeekdays.indexOf(dayIndex + 1);
    return `
      <button type="button" class="weekday-chip race-weekday-chip ${dayPosition >= 0 ? "on" : ""}" data-race-action="toggle-weekday" data-day="${dayIndex + 1}">
        ${dayName[0]}
      </button>`;
  }).join("");
  return `
    <p class="sheet-label">📅 Usual days ${pickedWeekdays.length === daysPerWeek ? "" : `<span class="race-pick-warn">${pickedWeekdays.length}/${daysPerWeek}</span>`}</p>
    <div class="weekday-chips">${chipsHtml}</div>`;
}

element("race-sheet-body").addEventListener("change", (event) => {
  if (event.target.id !== "race-date-input" || !event.target.value) return;
  raceDraft.raceDate = event.target.value;
  drawRaceSetup();
});

// Steps a field like "baseline.bikeMiles" or "goalMinutes", never below a sensible floor.
const DRAFT_FIELD_FLOORS = { goalMinutes: 30, "baseline.swimYards": 100, "baseline.swimMinutes": 1, "baseline.bikeMiles": 1, "baseline.bikeMinutes": 5, "baseline.runMiles": 0.5, "baseline.runMinutesPerMile": 5 };

function setDraftField(field, value) {
  const [first, second] = field.split(".");
  const holder = second ? raceDraft[first] : raceDraft;
  holder[second ?? first] = Math.max(Math.round(value * 100) / 100, DRAFT_FIELD_FLOORS[field] ?? 0);
}

function stepDraftField(field, step) {
  const [first, second] = field.split(".");
  const holder = second ? raceDraft[first] : raceDraft;
  const key = second ?? first;
  const startValue = holder[key] ?? (key === "runMinutesPerMile" ? 12 - step : 0);
  setDraftField(field, startValue + step);
}

// A typed number or time on the setup sheet.
element("race-sheet-body").addEventListener("number-typed", (event) => {
  const { key, value, isDone } = event.detail;
  if (!raceDraft || !key.startsWith("race:")) return;
  setDraftField(key.slice("race:".length), value);
  if (isDone) drawRaceSetup();
});


// ============================================================
// Info sheet: safety
// ============================================================

function openSafetySheet() {
  const infoSheet = element("info-sheet");
  infoSheet.querySelector(".info-sheet-body").innerHTML = `
    <h2 class="display-title">Safety</h2>
    <div class="race-safety-list">
      <p><b>🛑 Stop</b> for chest pain, fainting, dizziness, unusual breathlessness, or palpitations that won't settle.</p>
      <p><b>🚑 Call 911</b> for severe or sudden symptoms.</p>
      <p><b>↻ Missed days</b> are never doubled up.</p>
      <p class="muted">A training aid, not medical advice. Your doctor's limits come first.</p>
    </div>`;
  infoSheet.hidden = false;
}


// ============================================================
// Taps
// ============================================================

function logRaceSession(weekNumber, sessionKey) {
  const session = getWeekProgress(weekNumber).sessions.find((eachSession) => eachSession.key === sessionKey);
  if (!session) return;
  openLogSheetPrefilled({
    name: describeSessionName(session),
    savedWorkoutId: session.savedWorkoutId ?? null,
    activityTypeId: session.sport === "saved" ? data.savedWorkouts.find((savedWorkout) => savedWorkout.id === session.savedWorkoutId)?.activityTypeId ?? "lift" : getActivityTypeIdForSport(session.sport),
    targetDetails: buildSessionLogDetails(session),
    targetDurationMinutes: session.sport === "strength" ? null : session.minutes ?? null,
    raceSession: { weekNumber, sessionKey },
  });
}

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-race-action]");
  if (!actionButton) return;
  const { raceAction } = actionButton.dataset;

  if (raceAction === "open-setup") { openRaceSetup(); return; }
  if (raceAction === "cancel-setup") { closeRaceSetup(); return; }
  if (raceAction === "save-setup") {
    if (raceDraft.dayWeekdays?.length !== getRaceDaysPerWeek(raceDraft)) delete raceDraft.dayWeekdays; // not all picked: keep the usual days
    saveRacePlan(raceDraft); closeRaceSetup(); viewedWeekNumber = null; redrawCurrentTab(); return; }
  if (raceAction === "open-safety") { openSafetySheet(); return; }
  if (raceAction === "log-session") {
    const openFilledSheet = () => logRaceSession(Number(actionButton.dataset.week), actionButton.dataset.sessionKey);
    if (actionButton.dataset.quick) logAsPlanned(openFilledSheet); else openFilledSheet();
    return;
  }

  // Setup sheet answers redraw the sheet.
  if (raceDraft && !element("race-sheet").hidden) {
    if (raceAction === "pick-race") raceDraft.raceType = actionButton.dataset.race;
    if (raceAction === "pick-days") { raceDraft.daysPerWeek = Number(actionButton.dataset.days); raceDraft.dayWeekdays = getDefaultRaceWeekdays(raceDraft.daysPerWeek); }
    if (raceAction === "toggle-weekday") {
      const weekday = Number(actionButton.dataset.day);
      const pickedWeekdays = raceDraft.dayWeekdays ?? getRaceWeekdays(raceDraft);
      raceDraft.dayWeekdays = pickedWeekdays.includes(weekday) ? pickedWeekdays.filter((day) => day !== weekday)
        : pickedWeekdays.length < getRaceDaysPerWeek(raceDraft) ? [...pickedWeekdays, weekday].sort() : pickedWeekdays;
    }
    if (raceAction === "pick-goal") raceDraft.goalMinutes = actionButton.dataset.goal === "time" ? (raceDraft.goalMinutes ?? Math.round(projectFinish(raceDraft).totalMinutes * 0.85 / 5) * 5) : null;
    if (raceAction === "step") { stepDraftField(actionButton.dataset.field, Number(actionButton.dataset.step)); navigator.vibrate?.(8); }
    if (raceAction === "remove-plan") {
      if (!confirm("Remove the race plan? Your logged workouts stay.")) return;
      removeRacePlan();
      closeRaceSetup();
      redrawCurrentTab();
      return;
    }
    drawRaceSetup();
    return;
  }

  // Card taps redraw the tab.
  if (raceAction === "show-week") viewedWeekNumber = Number(actionButton.dataset.week);
  if (raceAction === "toggle-today-more") {
    isRaceTodayMoreOpen = !isRaceTodayMoreOpen;
    actionButton.closest(".race-more-left").classList.toggle("is-expanded", isRaceTodayMoreOpen);
    actionButton.setAttribute("aria-expanded", isRaceTodayMoreOpen);
    return;
  }
  if (raceAction === "move-log") moveWorkoutToNextSession(Number(actionButton.dataset.week), actionButton.dataset.sessionKey);
  if (raceAction === "toggle-saved-session") {
    const { sessionKey } = actionButton.dataset;
    openSavedSessionKeys.has(sessionKey) ? openSavedSessionKeys.delete(sessionKey) : openSavedSessionKeys.add(sessionKey);
    const sessionBlock = actionButton.closest(".saved-session");
    sessionBlock.classList.toggle("is-expanded", openSavedSessionKeys.has(sessionKey));
    actionButton.setAttribute("aria-expanded", openSavedSessionKeys.has(sessionKey));
    return;
  }
  if (raceAction === "toggle-race-more") isRaceMoreOpen = !isRaceMoreOpen;
  if (raceAction === "undo-change") undoChange(actionButton.dataset.changeId);
  if (raceAction === "dismiss-updated-note") { data.racePlan.showPlanUpdatedNote = false; saveData(); }
  if (raceAction === "remove-plan") {
    if (!confirm("Remove the race plan? Your logged workouts stay.")) return;
    removeRacePlan();
  }
  redrawCurrentTab();
});

// Weeks became checklists (no more day swaps): say so once on the card, and drop the old swap Undo keys.
function showChecklistNoteOnce() {
  const racePlan = data.racePlan;
  if (!racePlan || racePlan.isChecklistNoteShown) return;
  racePlan.isChecklistNoteShown = true;
  racePlan.showPlanUpdatedNote = true;
  delete racePlan.undoneSwapKeys;
  saveData();
}

// A saved copy of the imported plan moves to the newest table; a week that ended while the app was closed gets checked now.
await storeImportedPlanWeeksOnce();
showChecklistNoteOnce();
reviewFinishedWeeks();
