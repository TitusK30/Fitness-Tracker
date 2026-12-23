// Race plan on screen: the week on the Plan tab (one row per kind of training, any order, any day), the folded race day
// forecast, today's sessions for the Today tab, the setup sheet, and the recovery tap in the log sheet.
// All the math is in race-plan.js; rows, rings and the details sheet are in session-list.js.
import { buildTypedClockHtml, buildTypedNumberHtml } from "./typed-number.js";
import { buildIconSvg } from "./icons.js";
import { openInfoSheet } from "./sheets.js";
import { turnPage } from "./swipe-pages.js";
import { data, saveData, SPORT_COLORS } from "./store.js";
import { getSwimUnit, toShownSwim, toStoredSwim, toShownSwimPace } from "./units.js";
import { getTodayCentralDate, getCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { buildFigureSvg, findMoveIdForExercise } from "./figures.js";
import {
  RACE_TYPES, getEffectiveWeeks, describeSessionAmount, buildSessionLogDetails,
  getActivityTypeIdForSport, getCurrentWeekNumber, getWeekProgress, getWeekPace,
  undoChange, reviewFinishedWeeks, projectFinish, getGoalSplits, makeRacePlanDraft,
  saveRacePlan, countPlanWeeks, buildWeekRowsFromAnswers, getSessionGoal, getRaceLegs, storeImportedPlanWeeksOnce, startImportedSwimAtFiftyMinuteMileOnce,
  getRaceDaysPerWeek, getRaceWeekdays, getDefaultRaceWeekdays, describeSessionName, getOtherSessionsOfKind, moveWorkoutToNextSession, isRaceWeekOn,
} from "./race-plan.js";
import { addGoalLifts, putGoalLiftsFirst, describeGoalLifts } from "./strength-goals.js";
import { YARDS_PER_MILE } from "./goals.js";
import { getPlanGoals, isInRacePlan } from "./plan-progression.js";
import { describeGoalTarget } from "./goal-screens.js";
import { redrawCurrentTab, buildExerciseRowHtml, buildMoveChecklistHtml } from "./app.js";
import { openLogSheetPrefilled, logAsPlanned } from "./log-screen.js";
import { matchGoalsToRace } from "./race-goals.js";
import { deleteWithUndo } from "./trash.js";
import { buildRingAttributes } from "./ring-animation.js";
import { buildSessionRowHtml, buildRingButtonHtml, buildSoftFigureHtml, buildFoldHtml, toggleFold, rememberSessionItem } from "./session-list.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const element = (id) => document.getElementById(id);

const SPORT_LOOKS = {
  swim:     { label: "Swim",     get color() { return SPORT_COLORS.swim; }, moveId: "swim" },
  bike:     { label: "Bike",     get color() { return SPORT_COLORS.bike; }, moveId: "bike" },
  run:      { label: "Run",      get color() { return SPORT_COLORS.run; }, moveId: "run" },
  strength: { label: "Strength", get color() { return SPORT_COLORS.strength; }, moveId: null },
  saved:    { label: "Physical therapy",      get color() { return SPORT_COLORS.kot; }, moveId: null },
};
const PACE_LABELS = { on: "On track", ahead: "Ahead" };

let viewedWeekNumber = null;    // the week shown on the Plan tab (null = this week)
let openKind = null;            // the one kind of training folded open on the Plan tab
let isRaceDayOpen = false;      // the race day forecast folds away
let raceDraft = null;           // the setup sheet's answers while open

// A saved workout shows its first move; a sport shows itself.
function getMoveIdForSession(session) {
  const firstExercise = (findSavedWorkoutOfSession(session)?.targetDetails?.exercise_sets ?? session.exercises ?? [])[0];
  if (firstExercise) return findMoveIdForExercise(firstExercise.exercise_name);
  return SPORT_LOOKS[session.category].moveId ?? findMoveIdForExercise("Romanian Deadlift");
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
// Session items: one race session in the shape session-list.js draws
// ============================================================

// 33.2, 36.4 -> "33–36 min"; long ones in hours -> "1:45–2:00 hr".
function formatMinutesRange(lowMinutes, highMinutes) {
  if (highMinutes >= 100) return `${formatRaceClock(Math.max(lowMinutes, 60))}–${formatRaceClock(highMinutes)} hr`;
  return `${Math.round(lowMinutes)}–${Math.round(highMinutes)} min`;
}

function findSavedWorkoutOfSession(session) {
  return data.savedWorkouts.find((savedWorkout) => savedWorkout.id === session.savedWorkoutId);
}

// A lifting session's exercises. Strength has your goal lifts in it.
function getSessionExercises(session) {
  const ownExercises = findSavedWorkoutOfSession(session)?.targetDetails?.exercise_sets ?? session.exercises ?? [];
  return session.category === "strength" ? addGoalLifts(ownExercises) : ownExercises;
}

// "8 × 50 yd", "3 mi", or "4 moves · 20 min" for a lift.
function describeSessionSize(session) {
  if (!["saved", "strength"].includes(session.sport)) return describeSessionAmount(session);
  const exercises = getSessionExercises(session);
  const moveCount = exercises.length;
  return [describeGoalLifts(exercises), moveCount && `${moveCount} ${moveCount === 1 ? "move" : "moves"}`, session.minutes && `${session.minutes} min`].filter(Boolean).join(" · ");
}

// The goal you plan toward that this week's long swim, ride or run is a step of, if any.
const findGoalOfSession = (session) => (session.style === "long" ? getPlanGoals().find((goal) => goal.activityTypeId === session.sport && isInRacePlan(goal)) ?? null : null);

function makeRaceSessionItem(session, weekProgress, { canLog }) {
  const { weekNumber } = weekProgress;
  const look = SPORT_LOOKS[session.category];
  const goal = session.isDone ? null : getSessionGoal(session, weekNumber);
  const otherSession = canLog && session.workout ? getOtherSessionsOfKind(weekProgress, session)[0] : null;
  return {
    id: `race:${weekNumber}:${session.key}`,
    name: describeSessionName(session),
    detail: [findGoalOfSession(session) && "Goal", describeSessionSize(session), goal?.lowMinutes && (goal.targetMinutes ? `${Math.round(goal.targetMinutes)} min` : formatMinutesRange(goal.lowMinutes, goal.highMinutes)), session.isOptional && "optional"].filter(Boolean).join(" · "),
    color: look.color,
    moveId: getMoveIdForSession(session),
    savedWorkoutId: findSavedWorkoutOfSession(session)?.id ?? null,
    doneWorkout: session.workout,
    logAttributes: canLog && !session.workout ? `data-race-action="log-session" data-week="${weekNumber}" data-session-key="${session.key}"` : "",
    buildSheetHtml: () => buildRaceSheetHtml(session, goal),
    sheetButtonsHtml: `
      ${otherSession ? `<button class="quiet-button accent" data-race-action="move-log" data-week="${weekNumber}" data-session-key="${session.key}" data-closes-sheet>Count it as ${escapeHtml(describeSessionName(otherSession))}</button>` : ""}
      ${session.sport === "saved" ? `<button class="quiet-button accent" data-action="show-saved-workout" data-id="${session.savedWorkoutId}" data-closes-sheet>Open in Workouts ›</button>` : ""}`.trim(),
  };
}

// The sheet's middle: the pace to aim for (and why), a lift's moves, and the usual day.
function buildRaceSheetHtml(session, goal) {
  const savedWorkout = findSavedWorkoutOfSession(session);
  const movesHtml = session.sport === "saved" && savedWorkout?.targetDetails?.exercise_sets?.length ? buildMoveChecklistHtml(savedWorkout, { isCheckable: !session.isDone })
    : session.sport === "strength" ? `<div class="exercise-list">${putGoalLiftsFirst(getSessionExercises(session)).map(buildExerciseRowHtml).join("")}</div>` : "";
  const usualDay = new Date(`${session.hintDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const planGoal = findGoalOfSession(session);
  return `
    ${goal ? buildSessionGoalHtml(session, goal) : ""}
    ${planGoal ? `<p class="session-sheet-hint">A step toward ${escapeHtml(describeGoalTarget(planGoal))}</p>` : ""}
    ${movesHtml}
    ${session.isRaceDay ? `<p class="session-sheet-hint">Race day, ${formatShortDate(session.hintDate)}</p>`
      : session.isDone ? "" : `<p class="session-sheet-hint">Usually ${usualDay}. Any day counts.</p>`}`;
}

// "11:00–12:00 /mi", then your last pace and why this window.
function buildSessionGoalHtml(session, goal) {
  const paceText = session.sport === "bike"
    ? `${(60 / goal.highMinutesPerUnit).toFixed(1)}–${(60 / goal.lowMinutesPerUnit).toFixed(1)} mph`
    : session.sport === "swim" ? `${formatRaceClock(toShownSwimPace(goal.targetMinutesPerUnit))} /100${getSwimUnit()}`
    : `${formatRaceClock(goal.lowMinutesPerUnit)}–${formatRaceClock(goal.highMinutesPerUnit)} /mi`;
  const lastPaceText = goal.comparedPace == null ? ""
    : session.sport === "bike" ? `${(60 / goal.comparedPace).toFixed(1)} mph`
    : formatRaceClock(session.sport === "swim" ? toShownSwimPace(goal.comparedPace) : goal.comparedPace);
  return `
    <div class="session-goal">
      <span>Aim for <b>${paceText}</b></span>
      ${session.sport === "swim" ? `<small>That is a mile in ${formatRaceClock(goal.targetMinutesPerUnit * YARDS_PER_MILE / 100)}.</small>` : ""}
      <small>${lastPaceText ? `Last time ${lastPaceText}. ` : ""}${escapeHtml(goal.reason)}</small>
    </div>`;
}


// ============================================================
// Plan tab: one week at a time, one row per kind of training
// ============================================================

// The race plan is on: there is a week to show (not over yet).
export function isRacePlanActive() {
  return Boolean(data.racePlan) && getTodayCentralDate() <= data.racePlan.raceDate;
}

function getShownWeekNumber(weeks) {
  return Math.min(Math.max(viewedWeekNumber ?? getCurrentWeekNumber(data.racePlan), 1), weeks.length);
}

// "this week" or "week 5", whichever is on screen.
export function getShownRaceWeekTitle() {
  const weekNumber = getShownWeekNumber(getEffectiveWeeks(data.racePlan));
  return weekNumber === getCurrentWeekNumber(data.racePlan) ? "this week" : `week ${weekNumber}`;
}

// Coming back to the Plan tab always starts on this week.
export function showCurrentRaceWeek() {
  viewedWeekNumber = null;
}

// Swiping sideways on the race plan turns the week (swipe-pages.js).
export const RACE_WEEK_TURNER = {
  partSelector: ".tab-body",
  canTurn(step) {
    const weeks = getEffectiveWeeks(data.racePlan);
    const nextWeekNumber = getShownWeekNumber(weeks) + step;
    return nextWeekNumber >= 1 && nextWeekNumber <= weeks.length;
  },
  turn(step) {
    viewedWeekNumber = getShownWeekNumber(getEffectiveWeeks(data.racePlan)) + step;
    redrawCurrentTab();
  },
};

// For the blue band: "Olympic tri · 121 days", and done / planned for the week on screen.
export function getRaceHeader() {
  const racePlan = data.racePlan;
  const weekProgress = getWeekProgress(getShownWeekNumber(getEffectiveWeeks(racePlan)));
  const daysToRace = countDaysBetween(getTodayCentralDate(), racePlan.raceDate);
  return {
    subtitle: `${RACE_TYPES[racePlan.raceType].label} tri · ${daysToRace === 0 ? "today" : daysToRace === 1 ? "tomorrow" : `${daysToRace} days`}`,
    doneCount: weekProgress.doneSessionCount,
    totalCount: weekProgress.requiredSessionCount,
  };
}

// "Spread out again: ..." is news, not a label: it shows with Undo right after the change, then goes away. The new days stay.
const LAYOUT_NOTE_MINUTES = 10;
let layoutNoteTimer = null;

function buildLayoutNoteHtml(weekNumber) {
  const layout = data.racePlan.weekLayouts?.[weekNumber];
  const millisecondsLeft = (layout?.createdAt ?? 0) + LAYOUT_NOTE_MINUTES * 60 * 1000 - Date.now();
  if (millisecondsLeft <= 0) return "";
  clearTimeout(layoutNoteTimer);
  layoutNoteTimer = setTimeout(() => document.getElementById("layout-note")?.remove(), millisecondsLeft);
  return `
      <p class="week-note" id="layout-note">${escapeHtml(layout.reason)} <button data-race-action="undo-layout" data-week="${weekNumber}">Undo</button></p>`;
}

export function buildRaceWeekHtml() {
  const racePlan = data.racePlan;
  const weeks = getEffectiveWeeks(racePlan);
  const currentWeekNumber = getCurrentWeekNumber(racePlan);
  const weekNumber = getShownWeekNumber(weeks);
  const row = weeks[weekNumber - 1];
  const weekProgress = getWeekProgress(weekNumber);
  const isThisWeek = weekNumber === currentWeekNumber;
  const pace = isThisWeek ? getWeekPace(weekProgress) : null;
  const noteText = row.change ? row.change.reason : row.isCatchingUp ? "Building back up" : row.isRaisedToStart ? "Raised to your starting point" : "";

  return `
    <div class="week-nav">
      <button class="week-nav-arrow" data-race-action="show-week" data-week="${weekNumber - 1}" ${weekNumber <= 1 ? "disabled" : ""} aria-label="Week before">‹</button>
      <div class="week-nav-title">
        <h2 class="display-title">${isThisWeek ? "This week" : `Week ${weekNumber}`}</h2>
        <small>${isThisWeek ? `Week ${weekNumber} of ${weeks.length}` : `${formatShortDate(weekProgress.weekStart)} – ${formatShortDate(weekProgress.weekEnd)}`} · ${pace && pace !== "behind" ? PACE_LABELS[pace] : getPhaseLabel(row, weeks.length)}</small>
      </div>
      <button class="week-nav-arrow" data-race-action="show-week" data-week="${weekNumber + 1}" ${weekNumber >= weeks.length ? "disabled" : ""} aria-label="Week after">›</button>
    </div>
    ${noteText ? `
      <p class="week-note">${escapeHtml(noteText)}${row.change ? ` <button data-race-action="undo-change" data-change-id="${row.change.id}">Undo</button>` : ""}</p>` : ""}
    ${buildLayoutNoteHtml(weekNumber)}
    <div class="card session-card">
      ${Object.keys(SPORT_LOOKS).map((category) => buildKindRowHtml(category, weekProgress, { canLog: isThisWeek })).join("")}
    </div>
    ${viewedWeekNumber !== null && !isThisWeek && currentWeekNumber >= 1 ? `<button class="quiet-button accent week-back-button" data-race-action="show-week" data-week="${currentWeekNumber}">Back to this week</button>` : ""}`;
}

// Days until a session's usual weekday comes round again.
const countDaysUntilUsual = (session) => (countDaysBetween(getTodayCentralDate(), session.hintDate) % 7 + 7) % 7;

// The next open session: the one that usually comes up soonest from today, wrapping round the week.
function pickNextSession(openSessions) {
  return openSessions.reduce((next, session) => (!next || countDaysUntilUsual(session) < countDaysUntilUsual(next) ? session : next), null);
}

// "Swim   Intervals · 8 × 50 yd   ring": the ring shows how much of that kind is done, and tapping it checks off the next one.
// Tapping the row folds open every session of the kind (one kind open at a time); a kind with one session opens its details.
function buildKindRowHtml(category, weekProgress, { canLog }) {
  const sessions = weekProgress.sessions.filter((session) => session.category === category);
  if (sessions.length === 0) return "";
  const look = SPORT_LOOKS[category];
  const requiredSessions = sessions.some((session) => !session.isOptional) ? sessions.filter((session) => !session.isOptional) : sessions;
  const doneCount = requiredSessions.filter((session) => session.isDone).length;
  const nextSession = pickNextSession(requiredSessions.filter((session) => !session.isDone));
  const items = sessions.map((session) => rememberSessionItem(makeRaceSessionItem(session, weekProgress, { canLog })));
  const nextItem = nextSession ? items[sessions.indexOf(nextSession)] : null;
  const hasOneSession = sessions.length === 1;
  const isOpen = !hasOneSession && openKind === category;

  const nextName = nextSession?.style === "intervals" ? "Intervals" : nextItem?.name;
  const lineText = !nextSession ? "Done" : [nextName === look.label ? "" : nextName, describeSessionSize(nextSession)].filter(Boolean).join(" · ");
  const ringItem = nextItem ? { ...nextItem, color: look.color } : items.at(-1);
  const ringId = `kind:${category}`;

  return `
    <div class="kind-group ${isOpen ? "is-expanded" : ""}">
      <div class="session-row ${nextSession ? "" : "is-done"}" data-row-id="${ringItem.id}" style="--type-color:${look.color}">
        <button class="session-row-main" ${hasOneSession ? `data-open-session="${items[0].id}"` : `data-race-action="toggle-kind" data-kind="${category}" aria-expanded="${isOpen}"`}>
          ${buildSoftFigureHtml(getMoveIdForSession(nextSession ?? sessions[0]), look.color)}
          <span class="session-row-text">
            <strong>${look.label}${requiredSessions.length > 1 ? ` <span class="kind-count">${doneCount}/${requiredSessions.length}</span>` : ""}</strong>
            <small>${escapeHtml(lineText)}</small>
          </span>
        </button>
        ${buildRingButtonHtml(ringItem, { shareDone: doneCount / requiredSessions.length, ringId })}
      </div>
      ${hasOneSession ? "" : `<div class="goal-details"><div class="goal-details-inner">
        <div class="kind-sessions">${items.map((item) => buildSessionRowHtml(item, { hasFigure: false })).join("")}</div>
      </div></div>`}
    </div>`;
}

// The folded "Race day" line under the week: where you'd finish today, the whole plan as bars, and ✎.
export function buildRaceDayFoldHtml() {
  const racePlan = data.racePlan;
  const flagIconPath = `<path d="M6 21V4M6 5h11l-2.5 4L17 13H6"/>`;
  if (!racePlan) {
    return `
      <button class="fold-toggle" data-race-action="open-setup">
        <svg class="fold-icon" viewBox="0 0 24 24" aria-hidden="true">${flagIconPath}</svg>
        <span class="fold-label">Train for a race</span><span class="fold-value"></span><span class="chevron">›</span>
      </button>`;
  }
  if (!isRacePlanActive()) {
    return buildFoldHtml({
      iconPath: flagIconPath, label: "Race done", value: formatShortDate(racePlan.raceDate), isOpen: isRaceDayOpen, toggleAttributes: `data-race-action="toggle-race-day"`,
      bodyHtml: `<div class="fold-buttons"><button class="pill-button" data-race-action="open-setup">New race</button><button class="quiet-button" data-race-action="remove-plan">Remove race plan</button></div>`,
    });
  }
  const weeks = getEffectiveWeeks(racePlan);
  return buildFoldHtml({
    iconPath: flagIconPath, label: "Race day", value: formatShortDate(racePlan.raceDate), isOpen: isRaceDayOpen, toggleAttributes: `data-race-action="toggle-race-day"`,
    bodyHtml: `
      ${buildProjectionHtml(racePlan)}
      ${buildWeekBarsHtml(weeks, getCurrentWeekNumber(racePlan), getShownWeekNumber(weeks))}
      <div class="fold-buttons"><button class="pill-button" data-race-action="open-setup">${buildIconSvg("edit")} Edit plan</button></div>`,
  });
}

// One bar per week: height = planned training, filled = how much got done. Tap one to see that week.
function buildWeekBarsHtml(weeks, currentWeekNumber, shownWeekNumber) {
  const biggestLoad = Math.max(...weeks.map(estimateWeekLoad), 1);
  const barsHtml = weeks.map((row) => {
    let doneShare = 0;
    if (row.weekNumber <= currentWeekNumber) {
      const weekProgress = getWeekProgress(row.weekNumber);
      doneShare = weekProgress.doneSessionCount / weekProgress.requiredSessionCount;
    }
    const heightShare = row.kind === "race" ? 1 : Math.max(estimateWeekLoad(row) / biggestLoad, 0.15);
    return `
      <button class="week-bar ${row.kind === "race" ? "race" : ""} ${row.weekNumber === shownWeekNumber ? "is-shown" : ""}" data-race-action="show-week" data-week="${row.weekNumber}" aria-label="Week ${row.weekNumber}">
        <span class="week-bar-fill" style="height:${Math.round(heightShare * 100)}%"><span class="week-bar-done" style="height:${Math.round(doneShare * 100)}%"></span></span>
      </button>`;
  }).join("");
  return `<div class="week-bars">${barsHtml}</div>`;
}

// 78.1 -> "1h 18m", so an hours time never looks like minutes; under an hour stays "41:56".
function formatLegTime(totalMinutes) {
  const [hours, minutes] = formatRaceClock(totalMinutes).split(":");
  return Math.round(totalMinutes * 60) >= 3600 ? `${hours}h ${Number(minutes)}m` : formatRaceClock(totalMinutes);
}

// "Finish today 4:22, goal 3:00", then a bar per leg: distance, today's time (the bar) and the goal (the tick),
// then a ring per leg for the pace the goal takes.
function buildProjectionHtml(racePlan) {
  const projection = projectFinish(racePlan);
  const legRowsHtml = getRaceLegs(racePlan).filter((leg) => leg.miles).map((leg) => {
    const nowMinutes = projection.splits[leg.id];
    const goalMinutes = projection.goalSplits?.[leg.id];
    const longest = Math.max(nowMinutes, goalMinutes ?? 0);
    return `
      <div class="race-leg" style="--sport-color:${SPORT_LOOKS[leg.id].color}">
        <span class="race-leg-name">${SPORT_LOOKS[leg.id].label}<small>${leg.miles.toFixed(leg.miles < 1 ? 2 : 1)} mi</small></span>
        <span class="race-leg-bar">
          <span class="race-leg-now" style="width:${(nowMinutes / longest) * 100}%"></span>
          ${goalMinutes ? `<span class="race-leg-goal" style="left:${(goalMinutes / longest) * 100}%"></span>` : ""}
        </span>
        <span class="race-leg-times">${formatLegTime(nowMinutes)}${goalMinutes ? `<small>goal ${formatLegTime(goalMinutes)}</small>` : ""}</span>
      </div>`;
  }).join("");

  return `
    <div class="race-projection">
      <div class="race-total">
        <span><small>If you raced today</small><b>${formatRaceClock(projection.totalMinutes)}</b></span>
        ${racePlan.goalMinutes ? `<span><small>Goal${projection.isStretch ? ", a stretch" : ""}</small><b>${formatRaceClock(racePlan.goalMinutes)}</b></span>` : ""}
      </div>
      ${racePlan.goalMinutes ? `<div class="race-leg-key" aria-hidden="true"><span><i class="is-now"></i>Today</span><span><i class="is-goal"></i>Goal</span></div>` : ""}
      ${legRowsHtml}
      ${projection.needed ? buildPaceRingsHtml(projection) : ""}
    </div>`;
}

// A ring per leg: today's pace inside, the goal pace under it. The ring is full once you're at goal pace.
function buildPaceRingsHtml({ speeds, needed }) {
  const formatSwimPace = (pace) => formatRaceClock(toShownSwimPace(pace));
  const paces = [
    { sport: "swim", now: formatSwimPace(speeds.swimMinutesPer100Yards), goal: formatSwimPace(needed.swim), unit: `/100${getSwimUnit()}`, shareOfGoal: needed.swim / speeds.swimMinutesPer100Yards },
    { sport: "bike", now: speeds.bikeMph.toFixed(1), goal: needed.bike.toFixed(1), unit: "mph", shareOfGoal: speeds.bikeMph / needed.bike },
    { sport: "run", now: formatRaceClock(speeds.runMinutesPerMile), goal: formatRaceClock(needed.run), unit: "/mi", shareOfGoal: needed.run / speeds.runMinutesPerMile, isGuess: speeds.isRunPaceGuessed },
  ];
  const ringLength = 2 * Math.PI * 36;
  const ringsHtml = paces.map(({ sport, now, goal, unit, shareOfGoal, isGuess }) => {
    const shareFilled = Math.min(shareOfGoal, 1);
    return `
      <div class="pace-ring" style="--sport-color:${SPORT_LOOKS[sport].color}">
        <span class="pace-ring-dial">
          <svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36"/><circle cx="40" cy="40" r="36" class="pace-ring-fill" ${buildRingAttributes(`race-pace:${sport}`, shareFilled)} stroke-dasharray="${ringLength * shareFilled} ${ringLength}"/></svg>
          <span><b>${now}</b><small>${unit}</small></span>
        </span>
        <strong>${SPORT_LOOKS[sport].label}</strong>
        <span class="pace-ring-goal">goal <b>${goal}</b></span>
        ${isGuess ? "<small>pace is a guess</small>" : ""}
      </div>`;
  }).join("");
  return `<p class="pace-rings-title">Pace today</p><div class="pace-rings">${ringsHtml}</div>`;
}


// ============================================================
// Today: what usually goes on today, what you did today, and what's next
// ============================================================

// items: today's usual sessions still open, then the ones you did today. nextItem: the next one up after those.
// Null when no race week is on.
export function getRaceToday() {
  const racePlan = data.racePlan;
  if (!isRacePlanActive() || getCurrentWeekNumber(racePlan) < 1) return null;
  const weekProgress = getWeekProgress(getCurrentWeekNumber(racePlan));
  const todayDate = getTodayCentralDate();
  const makeItem = (session) => makeRaceSessionItem(session, weekProgress, { canLog: true });
  const openSessions = weekProgress.sessions.filter((session) => !session.isDone);
  const isWeekDone = weekProgress.doneSessionCount >= weekProgress.requiredSessionCount;
  const doneToday = weekProgress.sessions.filter((session) => session.isDone && getCentralDate(session.workout.performedAt) === todayDate);
  // A twin of something you already did today (KOT Hard comes twice a week) waits for another day.
  const isTwinOfDoneToday = (session) => doneToday.some((done) => describeSessionName(done) === describeSessionName(session) && describeSessionSize(done) === describeSessionSize(session));
  const usualToday = openSessions.filter((session) => session.hintDate === todayDate && !isTwinOfDoneToday(session));
  const nextSession = isWeekDone ? null : pickNextSession(openSessions.filter((session) => !session.isOptional && session.hintDate !== todayDate));
  return {
    items: [...usualToday, ...doneToday].map(makeItem),
    nextItem: nextSession ? makeItem(nextSession) : null,
    isWeekDone,
    weekCounts: { doneCount: weekProgress.doneSessionCount, totalCount: weekProgress.requiredSessionCount },
  };
}

// This week's long sessions still to do that are a step toward a goal: Today offers them on any day.
export function getOpenGoalLongItems() {
  if (!isRaceWeekOn()) return [];
  const weekProgress = getWeekProgress(getCurrentWeekNumber(data.racePlan));
  const openSessions = weekProgress.sessions.filter((session) => !session.isDone).sort((first, second) => countDaysUntilUsual(first) - countDaysUntilUsual(second));
  return openSessions.flatMap((session) => {
    const goal = findGoalOfSession(session);
    return goal ? [{ ...makeRaceSessionItem(session, weekProgress, { canLog: true }), goal, isAnyDayGoal: true }] : [];
  });
}

// Every session of this week's race plan, done or not. kind is what Today groups them by (week-left.js).
export function getRaceItemsThisWeek() {
  if (!isRacePlanActive() || getCurrentWeekNumber(data.racePlan) < 1) return [];
  const weekProgress = getWeekProgress(getCurrentWeekNumber(data.racePlan));
  return weekProgress.sessions.map((session) => ({
    ...makeRaceSessionItem(session, weekProgress, { canLog: true }),
    kind: session.category === "saved" ? "therapy" : session.category, isOptional: session.isOptional,
  }));
}

// Before week 1: "Mon, Jan 4". Null once the plan has started (or there isn't one).
export function getRaceStartText() {
  const racePlan = data.racePlan;
  return racePlan && getCurrentWeekNumber(racePlan) < 1 ? `${formatWeekday(racePlan.startDate)}, ${formatShortDate(racePlan.startDate)}` : null;
}

// For the Workouts page: how often a saved workout is on this week's race list, { done, total }, or null.
export function countSavedWorkoutInRaceWeek(savedWorkoutId) {
  if (!isRacePlanActive()) return null;
  const sessions = getWeekProgress(Math.max(getCurrentWeekNumber(data.racePlan), 1)).sessions.filter((session) => session.savedWorkoutId === savedWorkoutId);
  return sessions.length ? { done: sessions.filter((session) => session.isDone).length, total: sessions.length } : null;
}


// ============================================================
// Log sheet: recovery tap (shown while a race plan is on)
// ============================================================

let raceCheckDraft = {};

const CHECK_ROWS = [
  { key: "recovery", icon: buildIconSvg("battery"), choices: [["good", "Good"], ["ok", "OK"], ["poor", "Poor"]] },
];

function drawRaceCheckFields() {
  const container = element("race-check-fields");
  container.innerHTML = CHECK_ROWS.map((row) => `
    <div class="race-check-row">
      <span class="race-check-label">${row.icon}Recovery</span>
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
    <button type="button" class="chip type-tile ${raceDraft.raceType === race.id ? "selected" : ""}" style="--type-color:var(--blue)" data-race-action="pick-race" data-race="${race.id}">
      <b class="race-type-name">${race.label}</b><span>${race.runMiles} mi run</span>
    </button>`).join("");

  const whenHtml = isImported ? `
    <div class="card race-readout">
      <span>${buildIconSvg("flag")} ${new Date(`${raceDraft.raceDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
      <span>${RACE_TYPES[raceDraft.raceType].label} · ${totalWeeks} wk · 5 days</span>
    </div>` : `
    <div class="chips three">${raceTypeTilesHtml}</div>
    <p class="sheet-label">${buildIconSvg("flag")} Race day</p>
    <div class="deadline-chips">
      <label class="date-chip selected">${buildIconSvg("calendar")} ${formatShortDate(raceDraft.raceDate)}
        <input type="date" id="race-date-input" min="${addDaysToDate(raceDraft.startDate, 20)}" value="${raceDraft.raceDate}"></label>
    </div>
    <p class="deadline-readout">${totalWeeks} weeks <span>from ${formatShortDate(raceDraft.startDate)}</span></p>
    <p class="sheet-label">${buildIconSvg("calendar")} Days a week</p>
    <div class="goal-picker">${[3, 4, 5, 6].map((days) => `<button type="button" class="${raceDraft.daysPerWeek === days ? "on" : ""}" data-race-action="pick-days" data-days="${days}">${days}</button>`).join("")}</div>`;

  const goalSplits = raceDraft.goalMinutes ? getGoalSplits(raceDraft.raceType, raceDraft.goalMinutes) : null;
  const goalHtml = `
    <div class="segmented">
      <button type="button" class="${raceDraft.goalMinutes ? "" : "selected"}" data-race-action="pick-goal" data-goal="finish">${buildIconSvg("flag")} Finish</button>
      <button type="button" class="${raceDraft.goalMinutes ? "selected" : ""}" data-race-action="pick-goal" data-goal="time">${buildIconSvg("clock")} Time</button>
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
      ${buildSmallStepperHtml("baseline.swimYards", toShownSwim(baseline.swimYards), getSwimUnit(), 100)}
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
  const shortBuildHtml = shortBuildWarnings.length ? `<div class="plan-warning"><span>${buildIconSvg("warning")} Short build: ${[...new Set(shortBuildWarnings.map((name) => warningNames[name]))].join(", ")} peak lower</span></div>` : "";

  element("race-sheet-body").innerHTML = `
    ${whenHtml}
    ${buildWeekdayPickerHtml()}
    <p class="sheet-label">${buildIconSvg("target")} Goal</p>
    ${goalHtml}
    <p class="sheet-label">${buildIconSvg("pin")} Where you are now</p>
    ${startingPointHtml}
    ${shortBuildHtml}
    <p class="sheet-label">Preview</p>
    <div class="card">${buildProjectionHtml(raceDraft)}</div>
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
    <p class="sheet-label">${buildIconSvg("calendar")} Usual days ${pickedWeekdays.length === daysPerWeek ? "" : `<span class="race-pick-warn">${pickedWeekdays.length}/${daysPerWeek}</span>`}</p>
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
  if (field === "baseline.swimYards") setDraftField(field, toStoredSwim(toShownSwim(startValue) + step));
  else setDraftField(field, startValue + step);
}

// A typed number or time on the setup sheet.
element("race-sheet-body").addEventListener("number-typed", (event) => {
  const { key, value, isDone } = event.detail;
  if (!raceDraft || !key.startsWith("race:")) return;
  const field = key.slice("race:".length);
  setDraftField(field, field === "baseline.swimYards" ? toStoredSwim(value) : value);
  if (isDone) drawRaceSetup();
});


// ============================================================
// Info sheet: safety
// ============================================================

function openSafetySheet() {
  openInfoSheet("Safety", `
    <div class="race-safety-list">
      <p><b>Stop</b> for chest pain, fainting, dizziness, unusual breathlessness, or palpitations that won't settle.</p>
      <p><b>Call 911</b> for severe or sudden symptoms.</p>
      <p><b>Missed days</b> are never doubled up.</p>
      <p class="muted">A training aid, not medical advice. Your doctor's limits come first.</p>
    </div>`);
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
    activityTypeId: session.sport === "saved" ? findSavedWorkoutOfSession(session)?.activityTypeId ?? "lift" : getActivityTypeIdForSport(session.sport),
    targetDetails: session.sport === "strength" ? { exercise_sets: putGoalLiftsFirst(getSessionExercises(session)) } : buildSessionLogDetails(session), // a saved Strength gets its goal lifts in openLogScreen
    targetDurationMinutes: session.sport === "strength" ? null : session.minutes ?? null,
    raceSession: { weekNumber, sessionKey },
  });
}

// Opens one kind of training and closes the others, in place so it slides.
function toggleKind(kind) {
  openKind = openKind === kind ? null : kind;
  for (const kindButton of document.querySelectorAll("[data-race-action='toggle-kind']")) {
    const isOpen = kindButton.dataset.kind === openKind;
    kindButton.closest(".kind-group").classList.toggle("is-expanded", isOpen);
    kindButton.setAttribute("aria-expanded", isOpen);
  }
}

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-race-action]");
  if (!actionButton) return;
  const { raceAction } = actionButton.dataset;

  if (raceAction === "open-setup") { openRaceSetup(); return; }
  if (raceAction === "cancel-setup") { closeRaceSetup(); return; }
  if (raceAction === "save-setup") {
    if (raceDraft.dayWeekdays?.length !== getRaceDaysPerWeek(raceDraft)) delete raceDraft.dayWeekdays; // not all picked: keep the usual days
    saveRacePlan(raceDraft); matchGoalsToRace(); closeRaceSetup(); viewedWeekNumber = null; redrawCurrentTab(); return; }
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
      closeRaceSetup();
      deleteWithUndo("race-plan");
      return;
    }
    drawRaceSetup();
    return;
  }

  // Card taps redraw the tab.
  if (raceAction === "show-week" && actionButton.matches(".week-nav-arrow")) { turnPage(RACE_WEEK_TURNER, actionButton.getAttribute("aria-label") === "Week after" ? 1 : -1); return; }
  if (raceAction === "show-week") {
    viewedWeekNumber = Number(actionButton.dataset.week);
    window.scrollTo({ top: 0, behavior: "smooth" }); // from the week bars further down
  }
  if (raceAction === "toggle-kind") { toggleKind(actionButton.dataset.kind); return; }
  if (raceAction === "toggle-race-day") { isRaceDayOpen = !isRaceDayOpen; toggleFold(actionButton, isRaceDayOpen); return; }
  if (raceAction === "move-log") moveWorkoutToNextSession(Number(actionButton.dataset.week), actionButton.dataset.sessionKey);
  if (raceAction === "undo-change") undoChange(actionButton.dataset.changeId);
  if (raceAction === "undo-layout") { delete data.racePlan.weekLayouts[actionButton.dataset.week]; saveData(); }
  if (raceAction === "remove-plan") { deleteWithUndo("race-plan"); return; }
  redrawCurrentTab();
});

// A saved copy of the imported plan moves to the newest table; a week that ended while the app was closed gets checked now.
await storeImportedPlanWeeksOnce();
startImportedSwimAtFiftyMinuteMileOnce();
reviewFinishedWeeks();
