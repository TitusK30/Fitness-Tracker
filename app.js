import {
  data, saveData, newId, describeSwimDistance,
  findActivityType, getTrainingLook, getWorkoutLook,
} from "./store.js";
import { buildIconSvg } from "./icons.js";
import {
  getCentralDate, getTodayCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek,
  countDaysBetween, formatCentralDay, formatCentralTime, addDaysToDate,
} from "./dates.js";
import { MOVES, findMove, findMoveIdForExercise, findMoveIdForActivityType, buildFigureSvg } from "./figures.js";
import {
  drawCrewTab, buildTodayStreakButtonHtml, getMyWeeklyGoal, celebrate, refreshCrewsInBackground,
} from "./crew-screens.js";
import { buildGoalsViewHtml, buildAwardsViewHtml, buildMedalCountHtml, buildTodayGoalsHtml } from "./goal-screens.js";
import { openGoalSheet } from "./goal-builder.js";
import { takeProgressSnapshot, showWhatMoved } from "./what-moved.js";
import {
  buildPlanGoalSectionHtml, getGoalSessionItems, getAnyDayGoalItems, findGoalTargetTextForExercise,
} from "./plan-goal-screens.js";
import { adjustPlanGoalsAfterWorkout } from "./plan-progression.js";
import { withGoalLifts, putGoalLiftsFirst, describeGoalLifts } from "./strength-goals.js";
import "./goal-group-sheet.js";
import { getGoalGroup, getGroupIdOfGoal, isGroupRemoved, isTherapyWorkout, splitIntoGroups, buildGoalGroupHtml, nameGoals } from "./goal-groups.js";
import {
  ensurePlan, isListPlan, hasOwnWeekVersion, removeDayOneToNOnce, forgetPastWeekVersions, getPlanDayIds, setPlanDayIds,
  getListIds, setListIds, getListProgress, isPlanEmpty, describeWhereInPlan, wasAnythingLoggedOn, isDateMarkedDone, toggleDateMarkedDone,
} from "./plan-schedule.js";
import "./clear-buttons.js";
import { forgetPageScroll } from "./sheets.js";
import "./exercise-reorder.js";
import { buildLastTimeLineHtml, findLastTimeSet, describeLastTime } from "./lift-hints.js";
import {
  isRacePlanActive, getShownRaceWeekTitle, RACE_WEEK_TURNER, showCurrentRaceWeek, getRaceHeader, buildRaceWeekHtml, buildRaceDayFoldHtml, getRaceToday, getOpenGoalLongItems, getRaceStartText,
  countSavedWorkoutInRaceWeek,
} from "./race-plan-screens.js";
import { getRaceHintOnDate } from "./race-plan.js";
import {
  buildSessionRowHtml, buildFocusCardHtml, buildFoldHtml, buildSoftFigureHtml, buildBigNumbersHtml, toggleFold,
  buildInfoRowHtml, rememberSessionItem, openSessionSheet, redrawOpenSessionSheet, getSessionItem,
} from "./session-list.js";
import { buildRingAttributes, startRingsFromEmpty, animateRings } from "./ring-animation.js";
import { drawChatTab, startNewChat } from "./chat-screens.js";
import { buildCoachCardHtml, isCheckInShowing } from "./coach-screens.js";
import { HURT_AREAS, listHurtSwaps } from "./hurts.js";
import { buildRecapCardHtml, buildBestsViewHtml } from "./insights-screens.js";
import { openSearch } from "./search.js";
import { canShareWorkouts, isWorkoutShared, setWorkoutShared } from "./shared-workouts.js";
import { getMondayOfDate, addUpWorkouts, buildTotalsTilesHtml, buildActivityGridHtml } from "./week-stats.js";
import { showToast, hideToast } from "./undo-toast.js";
import { deleteWithUndo } from "./trash.js";
import { HAPTIC_TAP_HTML } from "./haptics.js";
import { openActionMenu } from "./action-menu.js";
import { openSideMenu } from "./side-menu.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { setPageTurner, turnPage } from "./swipe-pages.js";
import { getSupersetClasses, listSupersetIndexes } from "./supersets.js";
import { openPlanBuilder } from "./plan-builder.js";
import { openWorkoutBuilder } from "./workout-builder.js";
import { openLogScreen, openEditWorkoutSheet, logWorkoutAgain, logAsPlanned } from "./log-screen.js";
import { formatClock } from "./wheel-picker.js";
import { getShownTodayCardIds } from "./settings-screens.js";
import { openMovePicker, doesMoveMatchSearch, makeEmptyFilters, doesMovePassFilters, buildFilterButtonHtml, openFilterSheet, isFavoriteMove } from "./move-picker.js";

const DAY_NAMES_MONDAY_FIRST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

let currentTab = "today";
const shownViews = { week: "schedule", progress: "history" }; // which part of Plan and of Progress is showing (see TAB_VIEWS)
let selectedPlanDayOfWeek = getTodayCentralDayOfWeek(); // the day being built on the Plan tab
let viewedPlanMonday = null;             // the week on the Plan tab (null = this week)
let historyTypeFilter = "all";            // History: "all" or one activity type id

let areMoreTodayRowsOpen = false;       // "2 more" on Today, folded open
const element = (id) => document.getElementById(id);
const screenElement = element("screen");


// ============================================================
// Tabs
// ============================================================

// The one list of tabs. The bottom bar and the side menu are both built from it,
// so a new tab only needs adding here (plus its drawer in drawCurrentTab). color = its icon in the side menu.
const TABS = [
  { name: "today", label: "Today", color: "var(--blue)", iconSvg: `<path d="M5 12.5l4.5 4.5L19 7.5"/>` },
  { name: "week", label: "Plan", color: "#9a83f7", iconSvg: `<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>` },
  { name: "progress", label: "Progress", color: "#3dbb74", iconSvg: `<path d="M5 19.5v-5M12 19.5V9.5M19 19.5v-15"/>` },
  { name: "moves", label: "Exercises", color: "#f59a3c", iconSvg: `<circle cx="12" cy="4.5" r="2"/><path d="M5 9l7 1 7-1M12 10v5M12 15l-4 6M12 15l4 6"/>` },
  { name: "chat", label: "Agent", color: "#ee7ebb", iconSvg: `<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>` },
  { name: "crew", label: "Crew", color: "#2fb5aa", iconSvg: `<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><circle cx="16.6" cy="9.3" r="2.6"/><path d="M15.4 13.9c2.6-.2 4.5 1.5 5.1 4.6"/>` },
];

// Two tabs hold more than one page, picked with the switch in their blue band. The first is where the tab opens.
const TAB_VIEWS = {
  week: [{ id: "schedule", label: "Schedule" }, { id: "workouts", label: "Workouts" }],
  progress: [{ id: "history", label: "History" }, { id: "goals", label: "Goals" }, { id: "awards", label: "Awards" }, { id: "bests", label: "Bests" }],
};

function buildViewSwitchHtml(tabName) {
  return `
    <div class="band-switch">${TAB_VIEWS[tabName].map((view) => `
      <button class="${view.id === shownViews[tabName] ? "selected" : ""}" data-action="show-view" data-view="${view.id}">${view.label}</button>`).join("")}
    </div>`;
}

function buildTabButtonsHtml(tabs = TABS) {
  return tabs.map((tab) => `
    <button data-action="go-tab" data-tab="${tab.name}" aria-label="${tab.label}">
      <span class="tab-icon"><svg viewBox="0 0 24 24">${tab.iconSvg}</svg></span><span class="tab-label">${tab.label}</span>
    </button>`).join("");
}
element("tab-bar").innerHTML = `
  ${buildTabButtonsHtml(TABS.slice(0, 3))}
  <button id="plus-button" data-action="open-plus-menu" aria-label="Add">${buildIconSvg("plus")}</button>
  ${buildTabButtonsHtml(TABS.slice(3))}`;
element("side-menu-tabs").innerHTML = TABS.map((tab) => `
  <button class="side-menu-row" data-action="go-tab" data-tab="${tab.name}" style="--row-color:${tab.color}">
    <span class="tab-icon"><svg viewBox="0 0 24 24">${tab.iconSvg}</svg></span>${tab.label}
  </button>`).join("");

// The + in the middle of the bar: the same four things from every tab.
function openPlusMenu() {
  openActionMenu("Add", [
    { id: "check", label: "Log a workout", run: () => openLogScreen() },
    { id: "template", label: "New workout", run: () => openWorkoutBuilder() },
    { id: "target", label: "New goal", run: () => openGoalSheet() },
    { id: "agent", label: "Ask the Agent", run: () => askTheAgent() },
  ]);
}

// about: what the Agent should know you were looking at (from the + menu: the screen you are on).
export function askTheAgent(about = describeCurrentScreen()) {
  startNewChat(about);
  goToTab("chat");
  element("chat-input")?.focus();
}

// { tab, label: "Plan, Thursday", detail: "what is on it" } for the Agent, or null on the Agent tab itself.
function describeCurrentScreen() {
  if (currentTab === "chat") return null;
  const tab = TABS.find(({ name }) => name === currentTab);
  const view = TAB_VIEWS[currentTab]?.find(({ id }) => id === shownViews[currentTab]);
  const about = { tab: currentTab, label: view && view.id !== "schedule" ? view.label : tab.label, detail: "" };
  if (currentTab === "today") about.detail = `Planned today: ${getTodaysPlan().todaysItems.map((item) => `${item.name}${item.doneWorkout ? " (done)" : ""}`).join(", ") || "nothing"}.`;
  if (view?.id === "schedule" && isRacePlanActive()) {
    const weekTitle = getShownRaceWeekTitle();
    about.label = `Plan, ${weekTitle}`;
    about.detail = `Race plan, ${weekTitle}.`;
  } else if (view?.id === "schedule" && !isListPlan() && !isPlanEmpty()) {
    const dayName = DAY_NAMES_MONDAY_FIRST[selectedPlanDayOfWeek - 1];
    about.label = `Plan, ${dayName}`;
    about.detail = `${dayName} in the week of ${getViewedPlanMonday()}: ${getPlannedSavedWorkouts(selectedPlanDayOfWeek, getViewedPlanMonday()).map(({ name }) => name).join(", ") || "rest"}.`;
  }
  return about;
}

function drawCurrentTab() {
  for (const tabButton of document.querySelectorAll("#tab-bar button, #side-menu-tabs button")) {
    tabButton.classList.toggle("selected", tabButton.dataset.tab === currentTab);
  }
  const tabDrawers = { today: drawTodayTab, week: drawPlanTab, progress: drawProgressTab, moves: drawMovesTab, chat: drawChatTab, crew: drawCrewTab };
  screenElement.dataset.tab = currentTab;
  screenElement.innerHTML = tabDrawers[currentTab]();
  animateRings(screenElement);
}

// Redraw from other files (crew screens). onlyTab skips it when another tab is showing,
// and a background redraw never wipes a box you are typing in.
export function redrawCurrentTab({ onlyTab = null } = {}) {
  if (onlyTab && onlyTab !== currentTab) return;
  if (onlyTab && screenElement.contains(document.activeElement) && document.activeElement.matches("input")) return;
  drawCurrentTab();
}

// Redraws keep the scroll spot (checking a row off); switching tabs starts at the top.
// view opens one page of Plan or Progress. Without it the tab shows the page you left it on.
export function goToTab(tabName, view = null) {
  hideToast();
  if (view) shownViews[tabName] = view;
  else if (tabName === currentTab && TAB_VIEWS[tabName]) shownViews[tabName] = TAB_VIEWS[tabName][0].id; // tapping the tab you are on goes to its first page
  currentTab = tabName;
  historyTypeFilter = "all";
  showCurrentRaceWeek();
  viewedPlanMonday = null;
  areMoreTodayRowsOpen = false;
  startRingsFromEmpty();
  drawCurrentTab();
  playTabEnterAnimation();
  forgetPageScroll();
  window.scrollTo(0, 0);
  if (tabName === "crew") refreshCrewsInBackground();
}

// Switching tabs: the cards float up one after another. Redraws (checking a row off) don't replay it.
function playTabEnterAnimation() {
  screenElement.classList.remove("is-entering");
  void screenElement.offsetWidth; // restart the animation
  screenElement.classList.add("is-entering");
  clearTimeout(playTabEnterAnimation.timer);
  playTabEnterAnimation.timer = setTimeout(() => screenElement.classList.remove("is-entering"), 700);
}

// One click handler for every button on the tabs. Each button says what it does in data-action.
document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const { action, id, tab } = actionButton.dataset;

  if (action === "go-tab") goToTab(tab, actionButton.dataset.view);
  if (action === "show-view") goToTab(currentTab, actionButton.dataset.view);
  if (action === "open-plus-menu") openPlusMenu();
  if (action === "open-search") openSearch();
  if (action === "open-side-menu") openSideMenu();
  if (action === "log-workout") openLogScreen();
  if (action === "start-saved-workout") {
    const openFilledScreen = () => openLogScreen({ startingWorkout: findSavedWorkout(id) });
    if (actionButton.dataset.quick) logAsPlanned(openFilledScreen); else openFilledScreen();
  }
  if (action === "new-saved-workout") openWorkoutBuilder();
  if (action === "edit-saved-workout") openWorkoutBuilder({ workoutToEdit: findSavedWorkout(id) });
  if (action === "delete-saved-workout") deleteWithUndo("saved-workout", id);
  if (action === "delete-workout") deleteWithUndo("workout", id);
  if (action === "save-as-template") saveAsTemplate(id);
  if (action === "edit-logged-workout") openEditWorkoutSheet(id);
  if (action === "start-plan") openPlanBuilder({ layout: actionButton.dataset.layout, showTemplates: Boolean(actionButton.dataset.templates) });
  if (action === "edit-plan") openPlanBuilder({ mondayDate: isRacePlanActive() ? getMondayOfThisCentralWeek() : getViewedPlanMonday() });
  if (action === "show-plan-week") turnPage(PLAN_WEEK_TURNER, actionButton.dataset.monday > getViewedPlanMonday() ? 1 : -1);
  if (action === "pick-plan-day") { selectedPlanDayOfWeek = Number(actionButton.dataset.day); isCopyingPlanDay = false; drawCurrentTab(); }
  if (action === "toggle-weekday-workouts") { areWeekdayWorkoutsOpen = !areWeekdayWorkoutsOpen; toggleFold(actionButton, areWeekdayWorkoutsOpen); }
  if (action === "show-saved-workout") showSavedWorkoutOnItsTab(id);
  if (action === "toggle-copy-day") { isCopyingPlanDay = !isCopyingPlanDay; drawCurrentTab(); }
  if (action === "copy-plan-day") copyPlanDayTo(Number(actionButton.dataset.day));
  if (action === "open-plan-workout-picker") openPlanWorkoutPicker();
  if (action === "close-plan-workout-picker") closePlanWorkoutPicker();
  if (action === "add-to-day") { closePlanWorkoutPicker(); addWorkoutToPlan(id); }
  if (action === "move-in-plan" || action === "take-off-plan") {
    const rowActions = findSessionRowActions(id);
    rowActions.actions.find((each) => each.id === (action === "move-in-plan" ? "move" : "delete")).run();
  }
  if (action === "toggle-check") {
    const checkKey = actionButton.dataset.checkKey;
    toggleCheckedItem(checkKey);
    drawCurrentTab();
    redrawOpenSessionSheet();
    document.querySelector(`.check-circle[data-check-key="${checkKey}"]`)?.classList.add("just-tapped"); // a little pop
  }
  if (action === "toggle-more-today") { areMoreTodayRowsOpen = true; drawCurrentTab(); }
  if (action === "filter-history") { historyTypeFilter = actionButton.dataset.type; drawCurrentTab(); }
  if (action === "log-again") logWorkoutAgain(id);
  if (action === "copy-saved-workout") duplicateSavedWorkout(id);
  if (action === "share-saved-workout") {
    const savedWorkout = findSavedWorkout(id);
    setWorkoutShared(savedWorkout, !isWorkoutShared(id)).catch(() => {}).finally(() => { drawCurrentTab(); redrawOpenSessionSheet(); });
  }
  if (action === "open-move") openMoveSheet(actionButton.dataset.move, actionButton.dataset);
  if (action === "close-move") closeMoveSheet();
  if (action === "open-moves-filter") openMovesTabFilter();
  if (action === "repeat-plan") repeatPlan();
  if (action === "toggle-day-done") { toggleDateMarkedDone(actionButton.dataset.date); drawCurrentTab(); }
});


// ============================================================
// Shared look: the blue band at the top of every tab, pills, figures
// ============================================================

const MENU_BUTTON_HTML = `
  <button class="menu-button" data-action="open-side-menu" aria-label="Menu">
    <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
  </button>`;
const SEARCH_BUTTON_HTML = `<button class="menu-button search-button" data-action="open-search" aria-label="Search">${buildIconSvg("search")}</button>`;

export function buildHeaderBandHtml(title, subtitle = "", rightSideHtml = "", bottomHtml = "") {
  return `
    <header class="header-band">
      <div class="header-band-row">
        ${MENU_BUTTON_HTML}
        <div class="header-title">
          <h1 class="display-title">${title}</h1>
          ${subtitle ? `<div class="header-subtitle">${subtitle}</div>` : ""}
        </div>
        ${SEARCH_BUTTON_HTML}
        ${rightSideHtml}
      </div>
      ${bottomHtml}
    </header>`;
}

export function buildTypePillHtml({ name, color }) {
  return `<span class="type-pill" style="background:${color}">${escapeHtml(name)}</span>`;
}

export function getMoveIdForType(activityType) {
  return findMoveIdForActivityType(activityType?.id, activityType?.name);
}

// A dark rounded box with a stick figure standing on a floor line.
export function buildFigureStageHtml(moveId, size = "small") {
  return `<div class="figure-stage ${size}">${buildFigureSvg(moveId, { isStill: size === "small" })}</div>`;
}

// One exercise line: figure, name, sets x reps. Tap to watch the move.
export function buildExerciseRowHtml(exerciseSet, setIndex = 0, exerciseSets = [exerciseSet]) {
  const moveId = findMoveIdForExercise(exerciseSet.exercise_name);
  const target = describeLastTime(exerciseSet);
  return `
    <button class="exercise-row ${getSupersetClasses(exerciseSets, setIndex)}" data-action="open-move" data-move="${moveId}">
      ${buildFigureStageHtml(moveId)}
      <span class="exercise-row-text">
        <strong>${escapeHtml(exerciseSet.exercise_name)}</strong>
        ${target ? `<span class="muted">${escapeHtml(target)}</span>` : ""}
        ${buildLastTimeLineHtml(exerciseSet.exercise_name)}
      </span>
      <span class="chevron">›</span>
    </button>`;
}

// The top of a day on a Mon-Sun strip: weekday letter with the day of the month under it.
function buildDayLabelHtml(dayName, centralDate) {
  return `<span class="week-strip-label">${dayName[0]}<b>${getDayOfMonth(centralDate)}</b></span>`;
}

function getDayOfMonth(centralDate) {
  return Number(centralDate.slice(-2));
}

// A day's dot on a Mon-Sun strip: filled with the color of what you did, split evenly when you did several sports.
function buildDayDotStyle(centralDate) {
  const colors = [...new Set(findWorkoutsOnDate(centralDate).map((workout) => getWorkoutLook(workout).color))];
  if (colors.length === 0) return "";
  const sliceSize = 100 / colors.length;
  const slices = colors.map((color, colorIndex) => `${color} ${colorIndex * sliceSize}% ${(colorIndex + 1) * sliceSize}%`);
  return `style="background:conic-gradient(${slices.join(", ")})"`;
}


// ============================================================
// Today tab ("Today: Push Day", tap Start)
// ============================================================

// The top of the screen is the one thing to do now, in its sport's color, with the streak in the corner.
// Under it: today's other sessions, the week at a glance, and the cards you picked in Settings, in your order.
function drawTodayTab() {
  const shownCardIds = getShownTodayCardIds();
  const mondayDate = getMondayOfThisCentralWeek();
  const thisWeekDates = DAY_NAMES_MONDAY_FIRST.map((dayName, dayIndex) => addDaysToDate(mondayDate, dayIndex));
  const { hero, rowItems, weekCounts } = shownCardIds.includes("plan") ? getTodayFocus() : { hero: LOG_ONLY_HERO, rowItems: [], weekCounts: null };
  const cardBuilders = {
    coach: () => buildCoachCardHtml(),
    recap: () => (shownCardIds.includes("coach") && isCheckInShowing() ? "" : buildRecapCardHtml(findNextPlannedDayText())), // the check-in already looks back on the week
    totals: () => buildThisWeekTotalsHtml(thisWeekDates),
    goals: () => buildTodayGoalsHtml(),
  };
  return `
    <header class="today-hero is-${hero.look}" ${hero.color ? `style="--type-color:${hero.color}"` : ""}>
      <div class="today-top">
        ${MENU_BUTTON_HTML}
        <h1>${new Date().toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" })}</h1>
        ${SEARCH_BUTTON_HTML}
        ${buildTodayStreakButtonHtml()}
      </div>
      ${hero.html}
    </header>
    <div class="tab-body today-body">
      ${buildTodayRowsHtml(rowItems)}
      ${buildWeekAtAGlanceHtml(thisWeekDates, weekCounts)}
      ${shownCardIds.map((cardId) => cardBuilders[cardId]?.() ?? "").join("")}
    </div>`;
}

const MOST_ROWS_ON_TODAY = 2;

// Today's other sessions. More than two fold behind "2 more", but a plan goal still to do this week always shows.
function buildTodayRowsHtml(rowItems) {
  if (rowItems.length === 0) return "";
  const rows = groupSessionRows(rowItems, "today");
  const shownRows = areMoreTodayRowsOpen ? rows : rows.filter((row, index) => index < MOST_ROWS_ON_TODAY || row.items.some((item) => item.isAnyDayGoal && !item.doneWorkout));
  return `
    <div class="card session-card">
      ${shownRows.map((row) => row.html).join("")}
      ${shownRows.length < rows.length ? `<button class="today-more-button" data-action="toggle-more-today">${rows.length - shownRows.length} more</button>` : ""}
    </div>`;
}

// Session rows in order, with the goals of one set (Triathlon...) and the day's KOT workouts folded into one row each.
// Returns [{ items, html }].
function groupSessionRows(items, place) {
  const goalGroups = splitIntoGroups(items.filter((item) => item.goal).map((item) => item.goal)).filter(({ groupId }) => groupId && groupId !== "therapy");
  const therapyItems = isGroupRemoved("therapy") ? [] : items.filter((item) => (item.goal ? getGroupIdOfGoal(item.goal) === "therapy" : isTherapyWorkout(item.name)));
  const groups = [
    ...goalGroups.map(({ groupId, members }) => ({ groupId, detail: nameGoals(members), groupItems: items.filter((item) => members.includes(item.goal)) })),
    ...(therapyItems.length > 1 ? [{ groupId: "therapy", detail: therapyItems.map((item) => item.name).join(" · "), groupItems: therapyItems }] : []),
  ];
  return items.flatMap((item) => {
    const group = groups.find(({ groupItems }) => groupItems.includes(item));
    if (!group) return [{ items: [item], html: buildSessionRowHtml(item) }];
    const { groupId, detail, groupItems } = group;
    if (groupItems[0] !== item) return []; // already in the row of the first one
    const doneCount = groupItems.filter((each) => each.doneWorkout).length;
    return [{
      items: groupItems,
      html: buildGoalGroupHtml({
        place, groupId, detail, valueText: doneCount ? `${doneCount} of ${groupItems.length}` : "",
        figureHtml: buildSoftFigureHtml(getGoalGroup(groupId).moveId ?? item.moveId, getGoalGroup(groupId).color), rowsHtml: groupItems.map((each) => buildSessionRowHtml(each)).join(""),
      }),
    }];
  });
}

// "This week  1/3 days · 1/11 workouts ›" over the seven days. The top line opens the plan.
// A day gets ✓ only when you logged something (or marked it done). Nothing is assumed.
// Tap an empty day (today or earlier) to mark it done; tap a marked day to undo.
function buildWeekAtAGlanceHtml(thisWeekDates, weekCounts) {
  const todayDate = getTodayCentralDate();
  const daysHtml = thisWeekDates.map((date, dayIndex) => {
    const firstWorkoutThatDay = findWorkoutsOnDate(date)[0];
    const isMarked = !firstWorkoutThatDay && isDateMarkedDone(date);
    const planned = getPlannedLookOnDate(date);
    const isMissed = planned && !planned.isSoft && !firstWorkoutThatDay && !isMarked && date < todayDate;
    const canMark = !firstWorkoutThatDay && date <= todayDate;
    return `
      <${canMark ? "button" : "div"} class="week-strip-day ${date === todayDate ? "is-today" : ""} ${isMarked ? "is-marked" : ""} ${isMissed ? "is-missed" : ""} ${firstWorkoutThatDay ? "is-logged" : ""}"
        ${canMark ? `data-action="toggle-day-done" data-date="${date}" aria-label="${DAY_NAMES_MONDAY_FIRST[dayIndex]} ${getDayOfMonth(date)}, ${isMarked ? "undo done" : "mark done"}"` : ""}>
        ${buildDayLabelHtml(DAY_NAMES_MONDAY_FIRST[dayIndex], date)}
        <span class="week-strip-dot" ${buildDayDotStyle(date)}>${firstWorkoutThatDay || isMarked ? "✓" : ""}</span>
        ${planned?.tag ? `<small class="week-strip-tag">${planned.tag}</small>` : ""}
      </${canMark ? "button" : "div"}>`;
  }).join("");
  return `
    <section class="today-week">
      <button class="today-heading" data-action="go-tab" data-tab="week" data-view="schedule">
        <span>This week</span>
        <span class="today-heading-value"><b>${countMyWorkoutDaysThisWeek()}</b>/${getMyWeeklyGoal()} days${weekCounts ? ` · <b>${weekCounts.doneCount}</b>/${weekCounts.totalCount} workouts` : ""}</span>
        <span class="chevron">›</span>
      </button>
      <div class="week-strip">${daysHtml}</div>
    </section>`;
}

// Everything planned for today counts the same: race sessions, plan goals, and the workouts you put on this weekday.
// A workout list has no "today": its open workouts are offered for any day, and one done today is enough for today.
export function getTodaysPlan() {
  const todayDate = getTodayCentralDate();
  const raceToday = getRaceToday();
  const isPlanOver = hasPlanEnded();
  const plannedWorkouts = isPlanOver ? [] : getPlannedSavedWorkouts(getTodayCentralDayOfWeek());
  const todaysItems = [
    ...(raceToday?.items ?? []),
    ...getGoalSessionItems(todayDate, plannedWorkouts, { canLog: true }),
    ...plannedWorkouts.map((savedWorkout, index) => makeSavedWorkoutItem(savedWorkout, todayDate, {
      canLog: true, planSpot: { mondayDate: getMondayOfThisCentralWeek(), dayOfWeek: getTodayCentralDayOfWeek(), index },
    })),
  ];
  const listItems = isPlanOver ? [] : getListItems();
  const openWorkoutItems = listItems.filter((item) => !item.doneWorkout);
  const openListWorkouts = getListProgress().filter((entry) => !entry.doneWorkout).map((entry) => entry.savedWorkout);
  const anyDayGoalItems = [
    ...getOpenGoalLongItems().filter((item) => !todaysItems.some((todaysItem) => todaysItem.id === item.id)),
    ...getAnyDayGoalItems([...plannedWorkouts, ...openListWorkouts]),
  ];
  return {
    raceToday, isPlanOver, todaysItems, listItems, anyDayGoalItems,
    openListItems: [...openWorkoutItems, ...anyDayGoalItems.filter((item) => !item.doneWorkout)], // everything any day works for
  };
}

// hero = the top of Today: { look, color, html }. rowItems = today's other sessions. weekCounts = the plan's week so far, or null.
function getTodayFocus() {
  const todayDate = getTodayCentralDate();
  const { raceToday, isPlanOver, todaysItems, listItems, anyDayGoalItems, openListItems } = getTodaysPlan();
  const isListDone = listItems.length > 0 && openListItems.length === 0;
  const doneListCount = listItems.filter((item) => item.doneWorkout).length;
  const isWeekDone = raceToday ? raceToday.isWeekDone : isListDone;
  const weekCounts = raceToday?.weekCounts ?? (listItems.length ? { doneCount: doneListCount, totalCount: listItems.length } : null);

  const openItems = todaysItems.filter((item) => !item.doneWorkout);
  const doneItems = [...todaysItems, ...listItems, ...anyDayGoalItems].filter((item) => item.doneWorkout && getCentralDate(item.doneWorkout.performedAt) === todayDate);
  const nextItem = raceToday?.nextItem;
  const nextGoalItem = openListItems.find((item) => item.id === nextItem?.id); // next in the race plan, and already offered as a goal
  const focusItem = openItems[0] ?? (doneItems.length ? null : nextGoalItem ?? openListItems[0] ?? nextItem);
  const moreListItems = openListItems.filter((item) => item !== focusItem);

  if (focusItem) {
    const label = openItems.length ? (isTherapyWorkout(focusItem.name) && !isGroupRemoved("therapy") ? `Today · ${getGoalGroup("therapy").label}` : "Today") : focusItem === nextItem ? "Next up" : "Any day this week";
    return {
      hero: { look: "focus", color: focusItem.color, html: buildFocusCardHtml(focusItem, label) },
      rowItems: [...openItems.slice(1), ...moreListItems, ...doneItems], weekCounts,
    };
  }
  if (doneItems.length || isWeekDone) {
    const nextItems = nextItem && !nextGoalItem ? [{ ...nextItem, detail: `Next up · ${nextItem.detail}` }] : [];
    return {
      hero: { look: "done", html: buildHeroMessageHtml({ iconName: "check", title: isWeekDone ? "Week done" : "Done for today" }) },
      rowItems: [...doneItems, ...moreListItems, ...nextItems], weekCounts,
    };
  }
  return { hero: getEmptyTodayHero(isPlanOver), rowItems: [], weekCounts };
}

// Nothing planned today: a rest day, a free day, a plan that ran out, or a race plan that hasn't started.
function getEmptyTodayHero(isPlanOver) {
  const raceStartText = getRaceStartText();
  const planButton = (label) => `<button class="hero-button" data-action="go-tab" data-tab="week" data-view="schedule">${label}</button>`;
  if (isPlanOver) return { look: "free", html: buildHeroMessageHtml({ iconName: "sun", title: "Plan finished", buttonHtml: `<button class="hero-button" data-action="repeat-plan">Run it again</button>` }) };
  if (raceStartText) return { look: "free", html: buildHeroMessageHtml({ iconName: "sun", title: "Free day", detail: `Your plan starts ${raceStartText}`, buttonHtml: planButton("See week 1") }) };
  if (isPlanEmpty()) return { look: "free", html: buildHeroMessageHtml({ iconName: "sun", title: "Free day", buttonHtml: planButton("Plan your week") }) };
  return { look: "rest", html: buildHeroMessageHtml({ iconName: "moon", title: "Rest day", detail: describeNextPlannedDay(), buttonHtml: LOG_WORKOUT_BUTTON_HTML }) };
}

function hasPlanEnded() {
  const plan = data.plan;
  return Boolean(plan?.numberOfWeeks) && countDaysBetween(plan.startDate, getTodayCentralDate()) >= plan.numberOfWeeks * 7;
}

// Big numbers for what you've done Mon-Sun so far. Hidden until there's something to show.
function buildThisWeekTotalsHtml(thisWeekDates) {
  const thisWeeksWorkouts = thisWeekDates.flatMap(findWorkoutsOnDate);
  return thisWeeksWorkouts.length ? `<div class="today-totals">${buildTotalsTilesHtml(addUpWorkouts(thisWeeksWorkouts), { isCompact: true })}</div>` : "";
}

// What's planned on a date: race sessions that usually go on it (a soft hint, never "missed"), or the plan's workouts for that weekday.
function getPlannedLookOnDate(centralDate) {
  const raceHint = getRaceHintOnDate(centralDate);
  if (raceHint) {
    return { tag: raceHint.isRaceDay ? "Race" : "", isSoft: true };
  }
  const sundayIsZero = new Date(`${centralDate}T12:00:00Z`).getUTCDay();
  const firstPlanned = getPlannedSavedWorkouts(sundayIsZero === 0 ? 7 : sundayIsZero, getMondayOfDate(centralDate))[0];
  return firstPlanned ? { tag: "" } : null;
}

// "Tue" or "Sun · Race": the next day with something planned, for the weekly recap.
function findNextPlannedDayText() {
  for (let daysAhead = 1; daysAhead <= 7; daysAhead += 1) {
    const date = addDaysToDate(getTodayCentralDate(), daysAhead);
    const planned = getPlannedLookOnDate(date);
    if (planned) {
      const weekdayName = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" });
      return planned.tag ? `${weekdayName} · ${planned.tag}` : weekdayName;
    }
  }
  return "";
}

// A day of this week is done when something was logged on it, or you marked it done.
function isDateDone(centralDate) {
  return wasAnythingLoggedOn(centralDate) || isDateMarkedDone(centralDate);
}

function countMyWorkoutDaysThisWeek() {
  const mondayDate = getMondayOfThisCentralWeek();
  return DAY_NAMES_MONDAY_FIRST.filter((dayName, dayIndex) => findWorkoutsOnDate(addDaysToDate(mondayDate, dayIndex)).length > 0).length;
}

function findWorkoutsOnDate(centralDate) {
  return data.workouts.filter((workout) => getCentralDate(workout.performedAt) === centralDate);
}

// A ring that fills as the week fills up, with the count in the middle.
function buildProgressRingHtml(ringKey, doneCount, totalCount) {
  const ringCircumference = 2 * Math.PI * 26;
  const filledLength = ringCircumference * Math.min(doneCount / totalCount, 1);
  return `
    <div class="progress-ring ${doneCount >= totalCount ? "is-full" : ""}">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="26" class="ring-track"/>
        ${doneCount > 0 ? `<circle cx="32" cy="32" r="26" class="ring-fill" ${buildRingAttributes(ringKey, doneCount / totalCount)} stroke-dasharray="${filledLength} ${ringCircumference}"/>` : ""}
      </svg>
      <span>${doneCount}<small>/${totalCount}</small></span>
    </div>`;
}

const HERO_ICONS = {
  moon: `<path d="M40 10a22 22 0 1 0 14 38A24 24 0 0 1 40 10z" fill="currentColor"/>
    <circle class="hero-star" cx="50" cy="14" r="2" fill="currentColor"/><circle class="hero-star" cx="58" cy="28" r="1.4" fill="currentColor"/>`,
  sun: `<circle cx="32" cy="32" r="12" fill="currentColor"/>
    <g stroke="currentColor" stroke-width="4" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((angle) =>
      `<line x1="32" y1="8" x2="32" y2="13" transform="rotate(${angle} 32 32)"/>`).join("")}</g>`,
  check: `<circle cx="32" cy="32" r="27" fill="currentColor" opacity="0.2"/>
    <path d="M20 33l8.5 8.5L45 24" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`,
};

// The top of Today when there is nothing to check off: a few words, a glowing symbol, and maybe a button.
function buildHeroMessageHtml({ iconName, title, detail = "", buttonHtml = "" }) {
  return `
    <div class="hero-message">
      <svg class="hero-icon" viewBox="0 0 64 64" aria-hidden="true">${HERO_ICONS[iconName]}</svg>
      <h2 class="display-title">${title}</h2>
      ${detail ? `<p>${escapeHtml(detail)}</p>` : ""}
      ${buttonHtml}
    </div>`;
}

const LOG_WORKOUT_BUTTON_HTML = `<button class="hero-button" data-action="log-workout">Log a workout</button>`;
// Settings can hide today's workouts; then the top only offers to log one.
const LOG_ONLY_HERO = { look: "free", html: buildHeroMessageHtml({ iconName: "sun", title: "Today", buttonHtml: LOG_WORKOUT_BUTTON_HTML }) };

// "Next is Strength, Thursday": the next weekday in the plan that has a workout.
function describeNextPlannedDay() {
  const todayDayOfWeek = getTodayCentralDayOfWeek();
  for (let daysAhead = 1; daysAhead <= 7; daysAhead += 1) {
    const dayOfWeek = ((todayDayOfWeek - 1 + daysAhead) % 7) + 1;
    const nextSavedWorkout = getPlannedSavedWorkouts(dayOfWeek, getMondayOfDate(addDaysToDate(getTodayCentralDate(), daysAhead)))[0];
    if (nextSavedWorkout) return `Next is ${nextSavedWorkout.name}, ${daysAhead === 1 ? "tomorrow" : DAY_NAMES_MONDAY_FIRST[dayOfWeek - 1]}`;
  }
  return "";
}

// ---------- ✓ Done (log it exactly as planned) and ✎ (change what you actually did) ----------

// actionAttributes is what the old "Log it" button had (e.g. data-action="start-saved-workout" data-id="…").
// Both buttons carry it: ✓ adds data-quick so the same start logs it in one tap; ✎ opens the filled-in sheet.
// (The rings on one-line rows are the same ✓; see buildRingButtonHtml in session-list.js.)
export function buildDoneAndEditButtonsHtml(actionAttributes, label, color = "#5b6b78") {
  const sharedAttributes = `${actionAttributes} data-label="${escapeHtml(label)}" data-color="${color}"`;
  return `
    <div class="done-edit-row">
      <button class="done-button" ${sharedAttributes} data-quick="1">✓ Done${HAPTIC_TAP_HTML}</button>
      <button class="edit-done-button" ${sharedAttributes} aria-label="Change what you did">${buildIconSvg("edit")}</button>
    </div>`;
}

// ---------- A saved workout as a session item, and its moves with circles to check off ----------

// "Swap" on a move changes it for today only: { date, swaps: { "savedWorkoutId:index": { from, to } } }. The saved workout stays as it is.
// While something hurts, hurts.js trades moves on its own; your own pick for today wins ({ from, to: from } = "do the usual one anyway").
function listTodaysSwaps(savedWorkoutId, exerciseSets = []) {
  const hurtSwaps = listHurtSwaps(exerciseSets, findSavedWorkout(savedWorkoutId)?.name);
  return exerciseSets.map(({ exercise_name: exerciseName }, itemIndex) => {
    const pickedSwap = data.moveSwaps?.date === getTodayCentralDate() ? data.moveSwaps.swaps[makeCheckKey(savedWorkoutId, itemIndex)] : null;
    if (pickedSwap?.from === exerciseName) return pickedSwap.to === exerciseName ? null : pickedSwap;
    const hurtSwap = hurtSwaps[itemIndex];
    return hurtSwap ? { from: exerciseName, to: hurtSwap.to, becauseOf: HURT_AREAS[hurtSwap.hurt.area].label.toLowerCase() } : null;
  });
}

export function applyTodaysSwaps(savedWorkoutId, targetDetails = {}) {
  if (!targetDetails.exercise_sets) return targetDetails;
  const swaps = listTodaysSwaps(savedWorkoutId, targetDetails.exercise_sets);
  return {
    ...targetDetails,
    exercise_sets: targetDetails.exercise_sets.map((exerciseSet, itemIndex) => {
      const swap = swaps[itemIndex];
      return swap ? { ...exerciseSet, exercise_name: swap.to, weight_lbs: findLastTimeSet(swap.to)?.weight_lbs ?? null, goalText: null, swappedFrom: swap.from, swappedFor: swap.becauseOf } : exerciseSet;
    }),
  };
}

// The rows of a saved workout: one per exercise for lifts, or one row for a run, swim, ride...
// With a sessionDate, a lift that a plan goal trains that day shows the goal's target instead.
function getSavedWorkoutItems(savedWorkout, sessionDate = null, { isForToday = false } = {}) {
  const plannedDetails = withGoalLifts(savedWorkout).targetDetails;
  const targetDetails = isForToday ? applyTodaysSwaps(savedWorkout.id, plannedDetails) : plannedDetails ?? {};
  const exerciseSets = targetDetails.exercise_sets ?? [];
  if (exerciseSets.length) {
    return exerciseSets.map((exerciseSet, setIndex) => ({
      name: exerciseSet.exercise_name,
      setIndex,
      isAddedLift: exerciseSet.isAddedLift,
      supersetClasses: getSupersetClasses(exerciseSets, setIndex),
      target: [exerciseSet.goalText || (sessionDate && findGoalTargetTextForExercise(exerciseSet.exercise_name, sessionDate)) || describeLastTime(exerciseSet), exerciseSet.rest_seconds && `${formatClock(exerciseSet.rest_seconds)} rest`, exerciseSet.swappedFrom && `instead of ${exerciseSet.swappedFrom}${exerciseSet.swappedFor ? ` (${exerciseSet.swappedFor})` : ""}`, exerciseSet.exercise_note].filter(Boolean).join(" · "),
      moveId: findMoveIdForExercise(exerciseSet.exercise_name),
    }));
  }
  const activityType = findActivityType(savedWorkout.activityTypeId);
  return [{
    setIndex: 0,
    name: targetDetails.activity_name || activityType?.name || "Workout",
    target: [
      targetDetails.distance_miles && `${targetDetails.distance_miles} mi`,
      describeSwimDistance(targetDetails),
      targetDetails.stroke,
    ].filter(Boolean).join(" · "),
    moveId: getMoveIdForType(activityType),
  }];
}

// Check-offs are kept for today only, so they reset each morning.
function makeCheckKey(savedWorkoutId, itemIndex) {
  return `${savedWorkoutId}:${itemIndex}`;
}

function getTodaysCheckedKeys() {
  return data.checkedItems?.[getTodayCentralDate()] ?? [];
}

// Exercises in a superset check off together.
function toggleCheckedItem(checkKey) {
  const checkedKeys = getTodaysCheckedKeys();
  const [savedWorkoutId, itemIndex] = checkKey.split(":");
  const exerciseSets = withGoalLifts(findSavedWorkout(savedWorkoutId))?.targetDetails?.exercise_sets ?? [];
  const tappedKeys = listSupersetIndexes(exerciseSets, Number(itemIndex)).map((index) => makeCheckKey(savedWorkoutId, index));
  const updatedKeys = checkedKeys.filter((eachKey) => !tappedKeys.includes(eachKey));
  if (!checkedKeys.includes(checkKey)) updatedKeys.push(...tappedKeys);
  data.checkedItems = { [getTodayCentralDate()]: updatedKeys };
  saveData();
}

// The moves of a saved workout: figure, name, target, and (today) a circle to check each one off as you go.
export function buildMoveChecklistHtml(savedWorkout, { isCheckable = false, sessionDate = null } = {}) {
  const checkedKeys = getTodaysCheckedKeys();
  const rowsHtml = putGoalLiftsFirst(getSavedWorkoutItems(savedWorkout, sessionDate, { isForToday: isCheckable })).map((item) => {
    const checkKey = makeCheckKey(savedWorkout.id, item.setIndex);
    const isChecked = isCheckable && checkedKeys.includes(checkKey);
    return `
      <div class="plan-row ${isChecked ? "is-checked" : ""} ${item.supersetClasses ?? ""}">
        <button class="exercise-row" data-action="open-move" data-move="${item.moveId}" data-target="${escapeHtml(item.target)}" ${isCheckable ? `data-check-key="${checkKey}"` : ""}>
          ${buildFigureStageHtml(item.moveId)}
          <span class="exercise-row-text">
            <strong>${escapeHtml(item.name)}</strong>
            ${item.target ? `<span class="muted">${escapeHtml(item.target)}</span>` : ""}
          </span>
        </button>
        ${isCheckable ? `<button class="check-circle" data-action="toggle-check" data-check-key="${checkKey}" aria-label="Check off">${isChecked ? "✓" : ""}${HAPTIC_TAP_HTML}</button>` : ""}
      </div>`;
  }).join("");
  return `<div class="exercise-list">${rowsHtml}</div>`;
}

// "4 moves · 20 min", or "6 mi · 30 min" for a run, ride or swim.
export function describeSavedWorkoutSize(savedWorkout) {
  const exerciseSets = withGoalLifts(savedWorkout).targetDetails?.exercise_sets ?? [];
  const moveCount = exerciseSets.length;
  return [
    describeGoalLifts(exerciseSets),
    moveCount ? `${moveCount} ${moveCount === 1 ? "move" : "moves"}` : getSavedWorkoutItems(savedWorkout)[0].target,
    savedWorkout.targetDurationMinutes && `${savedWorkout.targetDurationMinutes} min`,
  ].filter(Boolean).join(" · ");
}

export function getMoveIdForSavedWorkout(savedWorkout) {
  return getSavedWorkoutItems(savedWorkout)[0].moveId;
}

// A saved workout planned for a date, in the shape session-list.js draws.
// planSpot says where it sits on the plan (see "Moving workouts around the plan"). A list hands over its own doneWorkout: any day this week counts.
function makeSavedWorkoutItem(savedWorkout, sessionDate, { canLog = false, planSpot, doneWorkout = findSavedWorkoutLogOnDate(savedWorkout.id, sessionDate) }) {
  const isToday = sessionDate === getTodayCentralDate();
  const itemId = `saved:${savedWorkout.id}:${sessionDate}:${planSpot.listIndex ?? planSpot.index}`;
  return {
    id: itemId,
    savedWorkoutId: savedWorkout.id,
    planSpot,
    name: savedWorkout.name,
    detail: describeSavedWorkoutSize(savedWorkout),
    color: getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).color,
    moveId: getMoveIdForSavedWorkout(savedWorkout),
    doneWorkout,
    logAttributes: canLog && !doneWorkout ? `data-action="start-saved-workout" data-id="${savedWorkout.id}"` : "",
    buildSheetHtml: () => (savedWorkout.targetDetails?.exercise_sets?.length && !doneWorkout ? buildMoveChecklistHtml(savedWorkout, { isCheckable: isToday, sessionDate }) : ""),
    sheetButtonsHtml: `
      ${currentTab === "week" && shownViews.week === "schedule" && !doneWorkout ? `
        <button class="quiet-button accent" data-action="move-in-plan" data-id="${itemId}" data-closes-sheet>Move</button>
        <button class="quiet-button accent" data-action="take-off-plan" data-id="${itemId}" data-closes-sheet>Take off</button>` : ""}
      <button class="quiet-button accent" data-action="show-saved-workout" data-id="${savedWorkout.id}" data-closes-sheet>Open in Workouts ›</button>`,
  };
}

function findSavedWorkoutLogOnDate(savedWorkoutId, centralDate) {
  return data.workouts.find((workout) => workout.savedWorkoutId === savedWorkoutId && getCentralDate(workout.performedAt) === centralDate) ?? null;
}


// ============================================================
// Progress tab: History (newest first, grouped by week in Central time), Goals, Awards, Bests
// ============================================================

function drawProgressTab() {
  const viewDrawers = { history: buildHistoryViewHtml, goals: buildGoalsViewHtml, awards: buildAwardsViewHtml, bests: buildBestsViewHtml };
  return `
    ${buildHeaderBandHtml("Progress", `${data.workouts.length} workout${data.workouts.length === 1 ? "" : "s"}`, buildMedalCountHtml(), buildViewSwitchHtml("progress"))}
    <div class="tab-body">${viewDrawers[shownViews.progress]()}</div>`;
}

function buildHistoryViewHtml() {
  const newestFirst = [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  if (newestFirst.length === 0) return `<div class="empty-state">${buildFigureStageHtml("run", "medium")}<p>No workouts yet</p></div>`;

  // Type chips: All, then each type you've logged. Tap one to see only those.
  const loggedTypeIds = [...new Set(newestFirst.map((workout) => workout.activityTypeId))];
  if (!loggedTypeIds.includes(historyTypeFilter)) historyTypeFilter = "all";
  const filterChipsHtml = loggedTypeIds.length < 2 ? "" : `
    <div class="history-filters">
      <button class="history-filter ${historyTypeFilter === "all" ? "selected" : ""}" data-action="filter-history" data-type="all">All</button>
      ${loggedTypeIds.map((typeId) => {
        const activityType = findActivityType(typeId);
        return `<button class="history-filter ${historyTypeFilter === typeId ? "selected" : ""}" style="--type-color:${activityType?.color ?? "#5b6b78"}"
          data-action="filter-history" data-type="${typeId}">${escapeHtml(activityType?.name ?? "Workout")}</button>`;
      }).join("")}
    </div>`;
  const shownWorkouts = historyTypeFilter === "all" ? newestFirst : newestFirst.filter((workout) => workout.activityTypeId === historyTypeFilter);

  // One card per week (Mon-Sun), with the week's totals on top.
  const thisMonday = getMondayOfThisCentralWeek();
  const getMondayOfWorkout = (workout) => getMondayOfDate(getCentralDate(workout.performedAt));
  const weeksHtml = [...new Set(shownWorkouts.map(getMondayOfWorkout))].map((mondayDate) => {
    const workoutsThatWeek = shownWorkouts.filter((workout) => getMondayOfWorkout(workout) === mondayDate);
    return `
      <div class="week-heading">
        <span>${describeWeek(mondayDate, thisMonday)}</span>
        ${buildTotalsTilesHtml(addUpWorkouts(workoutsThatWeek), { isCompact: true })}
      </div>
      <div class="card session-card">${workoutsThatWeek.map(buildLoggedWorkoutRowHtml).join("")}</div>`;
  }).join("");

  return `
    <div class="history-grid">${buildActivityGridHtml(newestFirst, 20)}</div>
    ${filterChipsHtml}
    ${weeksHtml}`;
}

// "This week", "Last week", or "Dec 7 – 13".
function describeWeek(mondayDate, thisMonday) {
  if (mondayDate === thisMonday) return "This week";
  if (mondayDate === addDaysToDate(thisMonday, -7)) return "Last week";
  const formatShort = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return `${formatShort(mondayDate)} – ${formatShort(addDaysToDate(mondayDate, 6))}`;
}

export function getWorkoutTitle(workout) {
  return workout.details?.activity_name || findSavedWorkout(workout.savedWorkoutId)?.name || findActivityType(workout.activityTypeId)?.name || "Workout";
}

// The numbers of a finished workout: "3 mi", "30 min", "10:00 /mi", "2 moves".
export function listWorkoutNumbers(workout) {
  const details = workout.details ?? {};
  const moveCount = details.exercise_sets?.length ?? 0;
  return [
    details.distance_miles && `${details.distance_miles} mi`,
    describeSwimDistance(details),
    workout.durationMinutes && (Number.isInteger(workout.durationMinutes) ? `${workout.durationMinutes} min` : formatClock(workout.durationMinutes * 60)),
    describePaceOrSpeed(findActivityType(workout.activityTypeId)?.name, details.distance_miles, workout.durationMinutes),
    moveCount && `${moveCount} ${moveCount === 1 ? "move" : "moves"}`,
  ].filter(Boolean);
}

// Makes a past workout's detail page ready to open.
export function rememberLoggedWorkout(workout) {
  return rememberSessionItem({
    id: `log:${workout.id}`, name: getWorkoutTitle(workout), detail: "", color: getWorkoutLook(workout).color,
    moveId: getMoveIdForType(findActivityType(workout.activityTypeId)), doneWorkout: workout,
  });
}

// One line in History: "Push Day   Mon · 44 min · 2 moves". Tap it for everything else.
function buildLoggedWorkoutRowHtml(workout) {
  const item = rememberLoggedWorkout(workout);
  const weekdayName = new Date(workout.performedAt).toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "short" });
  return buildInfoRowHtml({
    name: item.name, detailHtml: escapeHtml([weekdayName, ...listWorkoutNumbers(workout)].join(" · ")),
    color: item.color, moveId: item.moveId, rowId: item.id, attributes: `data-open-session="${item.id}"`,
  });
}

// What the detail page of any finished workout shows, from every tab (session-list.js draws it).
export function describeLoggedWorkout(workout) {
  const exerciseSets = workout.details?.exercise_sets ?? [];
  const feltHtml = workout.howItFelt
    ? `<p class="session-sheet-felt">Felt <span class="felt-dots" aria-label="${workout.howItFelt} of 5">${[1, 2, 3, 4, 5].map((dotNumber) => `<i class="${dotNumber <= workout.howItFelt ? "on" : ""}"></i>`).join("")}</span></p>` : "";
  const notes = [workout.details?.stroke, workout.note, workout.skippedExerciseNames?.length && `Skipped: ${workout.skippedExerciseNames.join(", ")}`].filter(Boolean);
  const attributes = (action) => `data-action="${action}" data-id="${workout.id}" data-closes-sheet`;
  return {
    whenText: `${formatCentralDay(workout.performedAt)}, ${formatCentralTime(workout.performedAt)}`,
    numbers: listWorkoutNumbers(workout),
    detailsHtml: `
      ${feltHtml}
      ${notes.map((note) => `<p class="session-sheet-note">${escapeHtml(note)}</p>`).join("")}
      ${buildExerciseSetsHtml(exerciseSets)}`,
    actions: [
      { icon: "edit", label: "Edit", attributes: attributes("edit-logged-workout") },
      { icon: "duplicate", label: "Duplicate", attributes: attributes("log-again") },
      { icon: "template", label: "Template", attributes: attributes("save-as-template") },
      { icon: "trash", label: "Delete", isDanger: true, attributes: attributes("delete-workout") },
    ],
  };
}

function buildExerciseSetsHtml(exerciseSets = []) {
  if (exerciseSets.length === 0) return "";
  return `<div class="exercise-list">${exerciseSets.map((exerciseSet, setIndex) => buildExerciseRowHtml(exerciseSet, setIndex, exerciseSets)).join("")}</div>`;
}

// Pace (min per mile) for runs and distance types, speed (mph) for bike rides.
export function describePaceOrSpeed(typeName, distanceMiles, durationMinutes) {
  if (!distanceMiles || !durationMinutes) return "";
  if (typeName === "Bike") return `${(distanceMiles / (durationMinutes / 60)).toFixed(1)} mph`;
  const minutesPerMile = durationMinutes / distanceMiles;
  const wholeMinutes = Math.floor(minutesPerMile);
  const leftoverSeconds = String(Math.round((minutesPerMile - wholeMinutes) * 60)).padStart(2, "0");
  return `${wholeMinutes}:${leftoverSeconds} /mi`;
}

// One tap: a logged workout becomes a saved one you can start or plan again.
function saveAsTemplate(workoutId) {
  const workout = data.workouts.find((eachWorkout) => eachWorkout.id === workoutId);
  const newSavedWorkout = {
    id: newId(), name: findFreeWorkoutName(getWorkoutTitle(workout)), activityTypeId: workout.activityTypeId,
    targetDurationMinutes: workout.durationMinutes ?? null, targetDetails: structuredClone(workout.details ?? {}),
  };
  data.savedWorkouts.push(newSavedWorkout);
  saveData();
  drawCurrentTab();
  showToast(`Saved "${newSavedWorkout.name}" to Workouts`, { buttonLabel: "Rename", onTap: () => openWorkoutBuilder({ workoutToEdit: newSavedWorkout }) });
}

// "Push Day", or "Push Day 2" when that name is taken.
export function findFreeWorkoutName(wantedName) {
  const takenNames = new Set(data.savedWorkouts.map((savedWorkout) => savedWorkout.name));
  const baseName = wantedName.replace(/ \d+$/, "");
  if (!takenNames.has(wantedName)) return wantedName;
  let copyNumber = 2;
  while (takenNames.has(`${baseName} ${copyNumber}`)) copyNumber += 1;
  return `${baseName} ${copyNumber}`;
}


// ============================================================
// Plan tab, Workouts page (saved workouts: a named group of exercises, e.g. "Push Day")
// ============================================================

export function findSavedWorkout(savedWorkoutId) {
  return data.savedWorkouts.find((savedWorkout) => savedWorkout.id === savedWorkoutId);
}

// The ones on your plan come first, then the rest. Tap one to see its moves; ▶ starts it.
function drawWorkoutsView() {
  const byName = [...data.savedWorkouts].sort((a, b) => a.name.localeCompare(b.name));
  const plannedOnes = byName.filter((savedWorkout) => describeWhereOnPlan(savedWorkout.id));
  const otherOnes = byName.filter((savedWorkout) => !plannedOnes.includes(savedWorkout));
  const buildGroupHtml = (label, savedWorkouts) => (savedWorkouts.length === 0 ? "" : `
    ${label ? `<h2 class="list-label">${label}</h2>` : ""}
    <div class="card session-card">${savedWorkouts.map(buildSavedWorkoutRowHtml).join("")}</div>`);

  return `
    ${buildHeaderBandHtml("Plan", "", `<button class="header-button" data-action="new-saved-workout">+ New</button>`, buildViewSwitchHtml("week"))}
    <div class="tab-body">
      ${byName.length ? buildGroupHtml("On your plan", plannedOnes) + buildGroupHtml(plannedOnes.length ? "Others" : "", otherOnes)
        : `<div class="empty-state">${buildFigureStageHtml("bench", "medium")}<p>Build a workout once, start it any time</p>
          <button class="primary-button" data-action="new-saved-workout">+ New workout</button></div>`}
    </div>`;
}

// "0 of 2 this week" on the race plan, or "Mon · Thu" on the weekday plan. Empty when it isn't planned.
function describeWhereOnPlan(savedWorkoutId) {
  const raceCount = countSavedWorkoutInRaceWeek(savedWorkoutId);
  return [raceCount && `${raceCount.done} of ${raceCount.total} this week`, describeWhereInPlan(savedWorkoutId)].filter(Boolean).join(" · ");
}

// One row: figure, name, one line, ▶ to start it. Tap it for its moves, where it is on the plan, and its buttons.
function buildSavedWorkoutRowHtml(savedWorkout) {
  const item = rememberSessionItem(makeSavedWorkoutCardItem(savedWorkout));
  return `
    <div class="session-row" data-row-id="${item.id}" style="--type-color:${item.color}">
      <button class="session-row-main" data-open-session="${item.id}">
        ${buildSoftFigureHtml(item.moveId, item.color)}
        <span class="session-row-text">
          <strong>${escapeHtml(savedWorkout.name)}</strong>
          <small>${escapeHtml(item.detail)}</small>
        </span>
      </button>
      <button class="start-button" ${item.logAttributes} aria-label="Start ${escapeHtml(savedWorkout.name)}">${buildIconSvg("play")}</button>
    </div>`;
}

export function makeSavedWorkoutCardItem(savedWorkout) {
  const whereOnPlan = describeWhereOnPlan(savedWorkout.id);
  const lastDoneText = describeLastDone(savedWorkout.id);
  const isShared = isWorkoutShared(savedWorkout.id);
  const attributes = (action) => `data-action="${action}" data-id="${savedWorkout.id}"`;
  return {
    id: `saved-card:${savedWorkout.id}`,
    name: savedWorkout.name,
    detail: describeSavedWorkoutSize(savedWorkout),
    color: getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).color,
    moveId: getMoveIdForSavedWorkout(savedWorkout),
    doneWorkout: null,
    logAttributes: attributes("start-saved-workout"),
    buildSheetHtml: () => `
      ${whereOnPlan || lastDoneText ? `
        <p class="saved-workout-facts">
          ${whereOnPlan ? `<button data-action="go-tab" data-tab="week" data-view="schedule" data-closes-sheet>${whereOnPlan} ›</button>` : ""}
          ${lastDoneText ? `<span>Last done ${lastDoneText}</span>` : ""}
        </p>` : ""}
      ${savedWorkout.targetDetails?.exercise_sets?.length ? buildMoveChecklistHtml(savedWorkout) : ""}`,
    sheetActions: [
      { icon: "edit", label: "Edit", attributes: `${attributes("edit-saved-workout")} data-closes-sheet` },
      { icon: "duplicate", label: "Duplicate", attributes: `${attributes("copy-saved-workout")} data-closes-sheet` },
      ...(canShareWorkouts() ? [{ icon: isShared ? "check" : "share", label: isShared ? "Shared" : "Share", attributes: attributes("share-saved-workout") }] : []),
      { icon: "trash", label: "Delete", isDanger: true, attributes: `${attributes("delete-saved-workout")} data-closes-sheet` },
    ],
  };
}

// From a session's sheet or a search: the Workouts page with that workout already open.
export function showSavedWorkoutOnItsTab(savedWorkoutId) {
  goToTab("week", "workouts");
  document.querySelector(`[data-row-id="saved-card:${savedWorkoutId}"]`)?.scrollIntoView({ block: "center" });
  openSessionSheet(`saved-card:${savedWorkoutId}`);
}

// "today", "yesterday", "5d ago", "3w ago": when this saved workout was last logged.
function describeLastDone(savedWorkoutId) {
  const lastPerformedAt = data.workouts
    .filter((workout) => workout.savedWorkoutId === savedWorkoutId)
    .reduce((latest, workout) => (workout.performedAt > latest ? workout.performedAt : latest), "");
  if (!lastPerformedAt) return "";
  const daysAgo = countDaysBetween(getCentralDate(lastPerformedAt), getTodayCentralDate());
  if (daysAgo <= 0) return "today";
  if (daysAgo === 1) return "yesterday";
  return daysAgo < 14 ? `${daysAgo}d ago` : `${Math.floor(daysAgo / 7)}w ago`;
}

// Duplicate: the builder opens on a copy named "Push Day 2". Nothing is added until you tap Save.
function duplicateSavedWorkout(savedWorkoutId) {
  const originalWorkout = findSavedWorkout(savedWorkoutId);
  openWorkoutBuilder({ workoutToCopy: { ...structuredClone(originalWorkout), name: findFreeWorkoutName(originalWorkout.name) } });
}


// ============================================================
// Plan tab, Schedule page: a Mon-Sun week grid (a blank day is a rest day), or just a list of workouts
// ============================================================

let areWeekdayWorkoutsOpen = false; // with a race plan on, your own workouts fold away

function drawPlanTab() {
  return shownViews.week === "workouts" ? drawWorkoutsView() : drawScheduleView();
}

// With a race plan: this week's race sessions, one row per kind. Without one: your own plan.
// Everything else (race day, goals, your own workouts) is one quiet folded line each.
function drawScheduleView() {
  const switchHtml = buildViewSwitchHtml("week");
  if (isRacePlanActive()) {
    const { subtitle, doneCount, totalCount } = getRaceHeader();
    const ownWorkoutCount = countPlannedWorkouts();
    return `
      ${buildHeaderBandHtml("Plan", subtitle, buildProgressRingHtml("race-week", doneCount, totalCount), switchHtml)}
      <div class="tab-body">
        ${buildRaceWeekHtml()}
        <div class="card fold-card">
          ${buildRaceDayFoldHtml()}
          ${buildPlanGoalSectionHtml()}
          ${data.savedWorkouts.length ? buildFoldHtml({
            iconPath: `<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>`,
            label: "Your own workouts", detail: "Extras on top of your race plan", value: ownWorkoutCount ? String(ownWorkoutCount) : "", isOpen: areWeekdayWorkoutsOpen,
            toggleAttributes: `data-action="toggle-weekday-workouts"`, bodyHtml: buildOwnWorkoutsHtml(),
          }) : ""}
        </div>
      </div>`;
  }

  const foldsHtml = `
    <div class="card fold-card">
      ${buildPlanGoalSectionHtml()}
      ${buildRaceDayFoldHtml()}
    </div>`;
  if (isPlanEmpty()) return `${buildHeaderBandHtml("Plan", "", "", switchHtml)}<div class="tab-body">${buildStartPlanHtml()}${foldsHtml}</div>`;
  if (isListPlan()) {
    const listProgress = getListProgress();
    const doneCount = listProgress.filter((entry) => entry.doneWorkout).length;
    return `
      ${buildHeaderBandHtml("Plan", "Any order, any day", buildProgressRingHtml("plan-list", doneCount, listProgress.length), switchHtml)}
      <div class="tab-body">${buildPlanListHtml()}${foldsHtml}</div>`;
  }
  const trainingDayCount = DAY_NAMES_MONDAY_FIRST.filter((dayName, dayIndex) => getPlannedSavedWorkouts(dayIndex + 1, getViewedPlanMonday()).length > 0).length;
  return `
    ${buildHeaderBandHtml("Plan", "", buildProgressRingHtml("training-days", trainingDayCount, 7), switchHtml + buildPlanWeekNavHtml() + buildWeekdayPickerHtml())}
    <div class="tab-body">${buildPickedDayHtml()}${foldsHtml}</div>`;
}

// With a race plan on: every workout you added yourself this week, Monday first. No day strip, since Today already has one.
function buildOwnWorkoutsHtml() {
  if (countPlannedWorkouts() === 0) return `
    <p class="fold-hint">Want something that isn't in your race plan, like a lift or hoops? Add it here and it shows up on Today on the day you pick.</p>
    <button class="add-workout-button" data-action="open-plan-workout-picker">+ Add workout</button>`;
  if (isListPlan()) return buildPlanListHtml();

  const mondayDate = getMondayOfThisCentralWeek();
  const items = DAY_NAMES_MONDAY_FIRST.flatMap((dayName, dayIndex) => {
    const date = addDaysToDate(mondayDate, dayIndex);
    return getPlannedSavedWorkouts(dayIndex + 1).map((savedWorkout, index) => {
      const item = makeSavedWorkoutItem(savedWorkout, date, { canLog: date === getTodayCentralDate(), planSpot: { mondayDate, dayOfWeek: dayIndex + 1, index } });
      return { ...item, detail: [dayName, item.detail].filter(Boolean).join(" · ") };
    });
  });
  return `
    <div class="card session-card">${items.map((item) => buildSessionRowHtml(item)).join("")}</div>
    <button class="add-workout-button" data-action="open-plan-workout-picker">+ Add workout</button>
    <div class="day-buttons"><button class="quiet-button accent" data-action="edit-plan">Change days</button></div>`;
}

// No plan yet: the ways to start one.
function buildStartPlanHtml() {
  const choices = [
    { attributes: `data-layout="week"`, name: "Week grid", detail: "Workouts on set days", iconPath: `<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M9.5 10v9.5M14.5 10v9.5"/>` },
    { attributes: `data-layout="list"`, name: "Workout list", detail: "Any order, any day", iconPath: `<path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>` },
    { attributes: `data-layout="week" data-templates="1"`, name: "Use a template", detail: "Strength, 5K, triathlon", iconPath: `<path d="M6 4h12v16l-6-4-6 4z"/>` },
  ];
  return `
    <div class="card session-card">
      ${choices.map((choice) => `
        <button class="plan-start-choice" data-action="start-plan" ${choice.attributes}>
          <svg viewBox="0 0 24 24" aria-hidden="true">${choice.iconPath}</svg>
          <span class="session-row-text"><strong>${choice.name}</strong><small>${choice.detail}</small></span>
          <span class="chevron">›</span>
        </button>`).join("")}
    </div>`;
}

function countPlannedWorkouts() {
  if (isListPlan()) return getListProgress().length;
  return DAY_NAMES_MONDAY_FIRST.reduce((count, dayName, dayIndex) => count + getPlannedSavedWorkouts(dayIndex + 1).length, 0);
}

// ---------- Workout list ----------

function getListItems() {
  return getListProgress().map(({ savedWorkout, listIndex, doneWorkout }) =>
    makeSavedWorkoutItem(savedWorkout, getTodayCentralDate(), { canLog: true, doneWorkout, planSpot: { listIndex } }));
}

function buildPlanListHtml() {
  const openListWorkouts = getListProgress().filter((entry) => !entry.doneWorkout).map((entry) => entry.savedWorkout);
  const items = [...getListItems(), ...getAnyDayGoalItems(openListWorkouts)];
  const openFirst = [...items.filter((item) => !item.doneWorkout), ...items.filter((item) => item.doneWorkout)];
  return `
    ${items.length ? `<div class="card session-card">${groupSessionRows(openFirst, "plan-list").map((row) => row.html).join("")}</div>` : ""}
    <button class="add-workout-button" data-action="open-plan-workout-picker">+ Add workout</button>
    <div class="day-buttons"><button class="quiet-button accent" data-action="edit-plan">Edit plan</button></div>`;
}

// ---------- Week grid ----------

const getViewedPlanMonday = () => viewedPlanMonday ?? getMondayOfThisCentralWeek();
const PLAN_WEEKS_AHEAD = 8;

const countWeeksAhead = () => countDaysBetween(getMondayOfThisCentralWeek(), getViewedPlanMonday()) / 7;

// Swiping the blue band turns the week. Swiping under it turns the day (past Sunday comes next Monday).
const PLAN_WEEK_TURNER = {
  partSelector: ".header-band .week-strip",
  canTurn: (step) => countWeeksAhead() + step >= 0 && countWeeksAhead() + step <= PLAN_WEEKS_AHEAD,
  turn(step) {
    viewedPlanMonday = addDaysToDate(getViewedPlanMonday(), step * 7);
    isCopyingPlanDay = false;
    drawCurrentTab();
  },
};
const PLAN_DAY_TURNER = {
  partSelector: ".tab-body",
  canTurn: (step) => (selectedPlanDayOfWeek + step >= 1 && selectedPlanDayOfWeek + step <= 7) || PLAN_WEEK_TURNER.canTurn(step),
  turn(step) {
    const nextDay = selectedPlanDayOfWeek + step;
    selectedPlanDayOfWeek = nextDay < 1 ? 7 : nextDay > 7 ? 1 : nextDay;
    isCopyingPlanDay = false;
    if (nextDay < 1 || nextDay > 7) PLAN_WEEK_TURNER.turn(step); else drawCurrentTab();
  },
};

setPageTurner((target) => {
  if (currentTab !== "week" || shownViews.week !== "schedule" || !screenElement.contains(target)) return null;
  if (isRacePlanActive()) return RACE_WEEK_TURNER;
  if (isPlanEmpty() || isListPlan()) return null;
  return target.closest(".header-band") ? PLAN_WEEK_TURNER : PLAN_DAY_TURNER;
});

// ‹ This week › in the blue band, to look at (or change) a week ahead.
function buildPlanWeekNavHtml() {
  const mondayDate = getViewedPlanMonday();
  const thisMonday = getMondayOfThisCentralWeek();
  const weeksAhead = countDaysBetween(thisMonday, mondayDate) / 7;
  const arrow = (weeks, sign, label, isOff) => `<button class="week-nav-arrow" data-action="show-plan-week" data-monday="${addDaysToDate(mondayDate, weeks * 7)}" ${isOff ? "disabled" : ""} aria-label="${label}">${sign}</button>`;
  return `
    <div class="week-nav band-week-nav">
      ${arrow(-1, "‹", "Week before", weeksAhead <= 0)}
      <span>${weeksAhead === 1 ? "Next week" : describeWeek(mondayDate, thisMonday)}</span>
      ${arrow(1, "›", "Week after", weeksAhead >= PLAN_WEEKS_AHEAD)}
    </div>`;
}

// Mon-Sun: ✓ on days with something done, a filled dot on days with a workout. Tap a day to see or change it.
function buildWeekdayPickerHtml() {
  const mondayDate = getViewedPlanMonday();
  return `
    <div class="week-strip">
      ${DAY_NAMES_MONDAY_FIRST.map((dayName, dayIndex) => {
        const dayOfWeek = dayIndex + 1;
        const date = addDaysToDate(mondayDate, dayIndex);
        const plannedCount = getPlannedSavedWorkouts(dayOfWeek, mondayDate).length;
        return `
          <button class="week-strip-day ${dayOfWeek === selectedPlanDayOfWeek ? "is-picked" : ""} ${plannedCount ? "is-planned" : ""} ${isDateDone(date) ? "is-logged" : ""} ${date === getTodayCentralDate() ? "is-today" : ""}"
            data-action="pick-plan-day" data-day="${dayOfWeek}" aria-label="${dayName} ${getDayOfMonth(date)}">
            ${buildDayLabelHtml(dayName, date)}
            <span class="week-strip-dot" ${buildDayDotStyle(date)}>${isDateDone(date) ? "✓" : plannedCount || ""}</span>
          </button>`;
      }).join("")}
    </div>`;
}

// The picked day: its workouts as rows (tap one to see it, hold it to move it or take it off), + Add, Copy, Edit plan.
function buildPickedDayHtml() {
  const mondayDate = getViewedPlanMonday();
  const dayName = DAY_NAMES_MONDAY_FIRST[selectedPlanDayOfWeek - 1];
  const plannedWorkouts = getPlannedSavedWorkouts(selectedPlanDayOfWeek, mondayDate);
  const pickedDate = addDaysToDate(mondayDate, selectedPlanDayOfWeek - 1);
  const canLog = pickedDate === getTodayCentralDate();
  const items = [
    ...getGoalSessionItems(pickedDate, plannedWorkouts, { canLog }),
    ...plannedWorkouts.map((savedWorkout, index) => makeSavedWorkoutItem(savedWorkout, pickedDate, { canLog, planSpot: { mondayDate, dayOfWeek: selectedPlanDayOfWeek, index } })),
  ];
  const copyRowHtml = isCopyingPlanDay && plannedWorkouts.length ? `
    <div class="copy-day-row">
      <span class="muted">Copy to</span>
      ${DAY_NAMES_MONDAY_FIRST.map((otherDayName, dayIndex) => dayIndex + 1 === selectedPlanDayOfWeek ? "" : `
        <button class="weekday-chip ${isSameAsPickedDay(dayIndex + 1) ? "on" : ""}" data-action="copy-plan-day" data-day="${dayIndex + 1}">${otherDayName.slice(0, 2)}</button>`).join("")}
    </div>` : "";
  const isOnlyThisWeek = hasOwnWeekVersion(mondayDate) || mondayDate !== getMondayOfThisCentralWeek();
  return `
    <h2 class="list-label">${dayName}${isOnlyThisWeek ? ` <small>Changes here stay in this week</small>` : ""}</h2>
    ${items.length ? `<div class="card session-card">${items.map((item) => buildSessionRowHtml(item)).join("")}</div>` : ""}
    <button class="add-workout-button" data-action="open-plan-workout-picker">+ Add workout</button>
    <div class="day-buttons">
      ${plannedWorkouts.length ? `<button class="quiet-button accent" data-action="toggle-copy-day">${isCopyingPlanDay ? "Done copying" : `Copy ${dayName}`}</button>` : ""}
      <button class="quiet-button accent" data-action="edit-plan">Edit plan</button>
    </div>
    ${copyRowHtml}`;
}

let isCopyingPlanDay = false; // Copy: tap other days to give them the same workouts

function isSameAsPickedDay(dayOfWeek) {
  const pickedIds = getPlanDayIds(selectedPlanDayOfWeek, getViewedPlanMonday());
  const otherIds = getPlanDayIds(dayOfWeek, getViewedPlanMonday());
  return pickedIds.length > 0 && pickedIds.join() === otherIds.join();
}

// Tapping a day gives it the picked day's workouts. Tapping it again (already the same) makes it a rest day.
function copyPlanDayTo(targetDayOfWeek) {
  const newIds = isSameAsPickedDay(targetDayOfWeek) ? [] : getPlanDayIds(selectedPlanDayOfWeek, getViewedPlanMonday());
  setPlanDayIds(targetDayOfWeek, newIds, getViewedPlanMonday());
  saveData();
  drawCurrentTab();
}

// A day can hold several workouts in order (warm-up, swim, lift, stretch).
function getPlannedSavedWorkouts(dayOfWeek, mondayDate = getMondayOfThisCentralWeek()) {
  return getPlanDayIds(dayOfWeek, mondayDate).map(findSavedWorkout).filter(Boolean);
}

// ---------- Moving workouts around the plan ----------
// A spot is { mondayDate, dayOfWeek, index } on the week grid, or { listIndex } on a workout list.

const getSpotIds = (spot) => (spot.listIndex != null ? getListIds() : getPlanDayIds(spot.dayOfWeek, spot.mondayDate));
const setSpotIds = (spot, savedWorkoutIds) => (spot.listIndex != null ? setListIds(savedWorkoutIds) : setPlanDayIds(spot.dayOfWeek, savedWorkoutIds, spot.mondayDate));
const getSpotIndex = (spot) => spot.listIndex ?? spot.index;

// Every plan change can be undone from the toast.
function changePlan(toastText, makeTheChange) {
  const planBefore = structuredClone(data.plan);
  makeTheChange();
  saveData();
  drawCurrentTab();
  if (toastText) showToast(toastText, { onTap: () => { data.plan = planBefore; saveData(); drawCurrentTab(); } });
}

function takeOffPlan(spot, toastText) {
  changePlan(toastText, () => setSpotIds(spot, getSpotIds(spot).filter((savedWorkoutId, index) => index !== getSpotIndex(spot))));
}

function moveInsideSpot(spot, newIndex) {
  changePlan("", () => {
    const savedWorkoutIds = getSpotIds(spot);
    savedWorkoutIds.splice(newIndex, 0, ...savedWorkoutIds.splice(getSpotIndex(spot), 1));
    setSpotIds(spot, savedWorkoutIds);
  });
}

function addToPlanDay(savedWorkoutId, dayOfWeek, mondayDate) {
  setPlanDayIds(dayOfWeek, [...getPlanDayIds(dayOfWeek, mondayDate), savedWorkoutId], mondayDate);
}

// From the "+ Add workout" popup. Next to a race plan no day is picked on screen, so it asks which day.
function addWorkoutToPlan(savedWorkoutId) {
  if (isRacePlanActive()) { openAddToPlanMenu(findSavedWorkout(savedWorkoutId)); return; }
  changePlan("", () => {
    if (isListPlan()) setListIds([...getListIds(), savedWorkoutId]);
    else addToPlanDay(savedWorkoutId, selectedPlanDayOfWeek, getViewedPlanMonday());
  });
}

// Move, from a workout already on the plan: another day, or another place in line.
function openMoveInPlanMenu(savedWorkout, spot) {
  const spotIds = getSpotIds(spot);
  const spotIndex = getSpotIndex(spot);
  const orderActions = [
    ...(spotIndex > 0 ? [{ id: "up", label: "Earlier", run: () => moveInsideSpot(spot, spotIndex - 1) }] : []),
    ...(spotIndex < spotIds.length - 1 ? [{ id: "down", label: "Later", run: () => moveInsideSpot(spot, spotIndex + 1) }] : []),
    ...(spot.listIndex != null && spotIndex > 1 ? [{ id: "top", label: "To the top", run: () => moveInsideSpot(spot, 0) }] : []),
  ];
  const dayActions = spot.listIndex != null ? [] : DAY_NAMES_MONDAY_FIRST.map((dayName, dayIndex) => ({
    id: `day-${dayIndex + 1}`, label: dayName, isPicked: dayIndex + 1 === spot.dayOfWeek,
    run: () => {
      if (dayIndex + 1 === spot.dayOfWeek) return;
      changePlan(`Moved to ${dayName}`, () => {
        setSpotIds(spot, spotIds.filter((savedWorkoutId, index) => index !== spotIndex));
        addToPlanDay(savedWorkout.id, dayIndex + 1, spot.mondayDate);
      });
    },
  }));
  openActionMenu(`Move ${savedWorkout.name}`, [...orderActions, ...dayActions]);
}

// Add to plan, from the Workouts page.
export function openAddToPlanMenu(savedWorkout) {
  if (isListPlan()) {
    changePlan(`${savedWorkout.name} is on your list`, () => setListIds([...getListIds(), savedWorkout.id]));
    return;
  }
  openActionMenu(`Add ${savedWorkout.name} to`, DAY_NAMES_MONDAY_FIRST.map((dayName, dayIndex) => ({
    id: `day-${dayIndex + 1}`, label: dayName, isPicked: getPlanDayIds(dayIndex + 1).includes(savedWorkout.id),
    run: () => changePlan(`Added to ${dayName}`, () => addToPlanDay(savedWorkout.id, dayIndex + 1, getMondayOfThisCentralWeek())),
  })));
}

// The "+ Add workout" popup: every saved workout with its stick figure. Tap one to add it to the picked day.
function openPlanWorkoutPicker() {
  document.getElementById("plan-workout-picker-list").innerHTML = [...data.savedWorkouts]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((savedWorkout) => {
      return buildInfoRowHtml({
        name: savedWorkout.name, detailHtml: escapeHtml(describeSavedWorkoutSize(savedWorkout)),
        color: getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).color, moveId: getMoveIdForSavedWorkout(savedWorkout),
        attributes: `type="button" data-action="add-to-day" data-id="${savedWorkout.id}"`, rightHtml: `<span class="picker-plus">${buildIconSvg("plus")}</span>`,
      });
    }).join("");
  document.getElementById("plan-workout-picker").hidden = false;
}

function closePlanWorkoutPicker() {
  document.getElementById("plan-workout-picker").hidden = true;
}

// Tapping the dim area around the picker closes it too.
document.getElementById("plan-workout-picker").addEventListener("click", (event) => {
  if (event.target.id === "plan-workout-picker") closePlanWorkoutPicker();
});

// A plan that ran out of weeks starts repeating again.
function repeatPlan() {
  if (!data.plan) return;
  data.plan.numberOfWeeks = null;
  saveData();
  drawCurrentTab();
}


// ============================================================
// What a swipe or a press and hold can do on each kind of row (row-gestures.js)
// ============================================================

const editSavedWorkout = (savedWorkout) => openWorkoutBuilder({ workoutToEdit: savedWorkout });

function buildLoggedWorkoutActions(workout) {
  return [
    { id: "edit", label: "Edit", run: () => openEditWorkoutSheet(workout.id) },
    { id: "duplicate", label: "Duplicate", run: () => logWorkoutAgain(workout.id) },
    { id: "template", label: "Save as template", run: () => saveAsTemplate(workout.id) },
    { id: "delete", label: "Delete", isDanger: true, run: () => deleteWithUndo("workout", workout.id) },
  ];
}

// Today and Plan rows: a workout from your plan, a race session, or a goal session.
function findSessionRowActions(rowId, row) {
  const item = getSessionItem(rowId);
  if (!item) return null;
  if (item.doneWorkout) return { title: item.name, runDone: null, actions: buildLoggedWorkoutActions(item.doneWorkout) };
  const runDone = item.logAttributes ? () => row.querySelector("[data-quick]").click() : null;
  const savedWorkout = findSavedWorkout(item.savedWorkoutId);
  const { planSpot } = item;
  const spotName = planSpot?.listIndex != null ? "your list" : DAY_NAMES_MONDAY_FIRST[planSpot?.dayOfWeek - 1];
  return {
    title: item.name, runDone,
    actions: [
      ...(savedWorkout ? [
        { id: "edit", label: "Edit", run: () => editSavedWorkout(savedWorkout) },
        { id: "duplicate", label: "Duplicate", run: () => duplicateSavedWorkout(savedWorkout.id) },
      ] : item.logAttributes ? [{ id: "edit", label: "Log with changes", run: () => pressLogButton(item) }] : []),
      ...(planSpot ? [
        { id: "move", label: "Move", run: () => openMoveInPlanMenu(savedWorkout, planSpot) },
        { id: "delete", label: `Take off ${spotName}`, swipeLabel: "Take off", isDanger: true, run: () => takeOffPlan(planSpot, `Off ${spotName}: ${item.name}`) },
      ] : []),
    ],
  };
}

// The same as tapping ✎ next to ✓ Done: opens the filled-in log sheet.
function pressLogButton(item) {
  const holder = document.createElement("div");
  holder.hidden = true;
  holder.innerHTML = `<button ${item.logAttributes}></button>`;
  document.body.append(holder);
  holder.firstElementChild.click();
  holder.remove();
}

for (const prefix of ["saved", "race", "goal"]) setRowActionsFinder(prefix, findSessionRowActions);

setRowActionsFinder("log", (rowId) => {
  const workout = data.workouts.find((eachWorkout) => eachWorkout.id === rowId.slice("log:".length));
  return workout ? { title: getWorkoutTitle(workout), runDone: null, actions: buildLoggedWorkoutActions(workout) } : null;
});

setRowActionsFinder("saved-card", (rowId) => {
  const savedWorkout = findSavedWorkout(rowId.slice("saved-card:".length));
  if (!savedWorkout) return null;
  return {
    title: savedWorkout.name,
    runDone: () => logAsPlanned(() => openLogScreen({ startingWorkout: savedWorkout })),
    actions: [
      { id: "edit", label: "Edit", run: () => editSavedWorkout(savedWorkout) },
      { id: "duplicate", label: "Duplicate", run: () => duplicateSavedWorkout(savedWorkout.id) },
      { id: "move", label: "Add to plan", run: () => openAddToPlanMenu(savedWorkout) },
      { id: "delete", label: "Delete", isDanger: true, run: () => deleteWithUndo("saved-workout", savedWorkout.id) },
    ],
  };
});


// ============================================================
// Exercises tab (every stick figure, tap one to watch it big). Its id stays "moves".
// ============================================================

const MOVE_GROUPS_IN_ORDER = ["Strength", "Core", "Cardio", "Warm-up", "Mobility", "Stretches"];
let movesTabFilters = makeEmptyFilters();
let movesTabSearchText = "";

function drawMovesTab() {
  const searchBoxHtml = `<input id="moves-tab-search" class="band-search" type="search" placeholder="Search ${MOVES.length} exercises" autocomplete="off" value="${escapeHtml(movesTabSearchText)}">`;
  const searchRowHtml = `<div class="search-row">${searchBoxHtml}${buildFilterButtonHtml(movesTabFilters, `data-action="open-moves-filter"`)}</div>`;
  return `
    ${buildHeaderBandHtml("Exercises", "", "", searchRowHtml)}
    <div class="tab-body" id="moves-tab-body">${buildMoveGroupsHtml()}</div>`;
}

function openMovesTabFilter() {
  openFilterSheet({
    filters: movesTabFilters,
    includeMine: false,
    countResults: (draftFilters) => MOVES.filter((move) => doesMovePassFilters(move, draftFilters) && doesMoveMatchSearch(move, movesTabSearchText)).length,
    onApply: (appliedFilters) => { movesTabFilters = appliedFilters; drawCurrentTab(); },
  });
}

function buildMoveGroupsHtml() {
  const groupsHtml = MOVE_GROUPS_IN_ORDER.map((groupName) => {
    const movesInGroup = MOVES.filter((move) => move.group === groupName
      && doesMovePassFilters(move, movesTabFilters) && doesMoveMatchSearch(move, movesTabSearchText));
    if (movesInGroup.length === 0) return "";
    const moveTilesHtml = movesInGroup.map((move) => `
      <button class="move-tile" data-action="open-move" data-move="${move.id}">
        ${isFavoriteMove(move.id) ? `<span class="favorite-mark">★</span>` : ""}
        <div class="figure-stage medium">${buildFigureSvg(move.id)}</div>
        <strong>${escapeHtml(move.name)}</strong>
        <span class="muted">${escapeHtml(move.muscles)}</span>
      </button>`).join("");
    return `<h2 class="move-group-title">${groupName}</h2><div class="move-grid">${moveTilesHtml}</div>`;
  }).join("");
  return groupsHtml || `<p class="muted picker-empty">No match</p>`;
}

// Typing only redraws the tiles, so the search box keeps its focus and the keyboard stays up.
document.addEventListener("input", (event) => {
  if (event.target.id !== "moves-tab-search") return;
  movesTabSearchText = event.target.value;
  element("moves-tab-body").innerHTML = buildMoveGroupsHtml();
});

// From a plan row, the sheet also shows the target and a Mark as done button.
let moveSheetCheckKey = null;
let moveSheetMoveId = null;

export function openMoveSheet(moveId, { target = "", checkKey = "" } = {}) {
  const move = findMove(moveId);
  if (!move) return;
  element("move-sheet-figure").innerHTML = buildFigureSvg(move.id);
  element("move-sheet-name").textContent = move.name;
  element("move-sheet-muscles").textContent = move.muscles;
  element("move-sheet-target").textContent = target;
  element("move-sheet-target").hidden = !target;
  moveSheetCheckKey = checkKey || null;
  moveSheetMoveId = move.id;
  element("favorite-move-button").classList.toggle("selected", isFavoriteMove(move.id));
  element("mark-done-button").hidden = !moveSheetCheckKey;
  drawSwapMoveButton();
  element("mark-done-button").textContent = getTodaysCheckedKeys().includes(moveSheetCheckKey) ? "✓ Done" : "Mark as done";
  element("pause-move-button").innerHTML = `${buildIconSvg("pause")} Pause`;
  element("slow-move-button").classList.remove("selected");
  element("move-sheet").hidden = false;
}

// ⇄ Swap for today: only a move from today's session can be swapped. The saved workout stays as it is.
function findMoveOfCheckKey(checkKey) {
  const [savedWorkoutId, itemIndex] = (checkKey ?? "").split(":");
  const exerciseSets = withGoalLifts(findSavedWorkout(savedWorkoutId))?.targetDetails?.exercise_sets ?? [];
  const exerciseName = exerciseSets[Number(itemIndex)]?.exercise_name;
  return exerciseName ? { exerciseName, swap: listTodaysSwaps(savedWorkoutId, exerciseSets)[Number(itemIndex)] } : null;
}

function drawSwapMoveButton() {
  const plannedMove = findMoveOfCheckKey(moveSheetCheckKey);
  element("swap-move-button").hidden = !plannedMove;
  if (plannedMove) element("swap-move-button").innerHTML = plannedMove.swap ? `${buildIconSvg("undo")} Back to ${escapeHtml(plannedMove.exerciseName)}` : `${buildIconSvg("swap")} Swap for today`;
}

function setTodaysSwap(checkKey, swap) {
  const todayDate = getTodayCentralDate();
  if (data.moveSwaps?.date !== todayDate) data.moveSwaps = { date: todayDate, swaps: {} };
  data.moveSwaps.swaps[checkKey] = swap;
  saveData();
}

// For the Agent: "swap squats for something else today". Returns how many workouts had it.
export function swapExerciseForToday(exerciseName, newExerciseName) {
  let swapCount = 0;
  for (const savedWorkout of data.savedWorkouts) {
    (withGoalLifts(savedWorkout).targetDetails?.exercise_sets ?? []).forEach((exerciseSet, itemIndex) => {
      if (exerciseSet.exercise_name.toLowerCase() !== exerciseName.toLowerCase()) return;
      setTodaysSwap(makeCheckKey(savedWorkout.id, itemIndex), { from: exerciseSet.exercise_name, to: newExerciseName });
      swapCount += 1;
    });
  }
  return swapCount;
}

function saveTodaysSwap(checkKey, swap) {
  setTodaysSwap(checkKey, swap);
  closeMoveSheet();
  drawCurrentTab();
  redrawOpenSessionSheet();
}

element("swap-move-button").addEventListener("click", () => {
  const checkKey = moveSheetCheckKey;
  const { exerciseName, swap } = findMoveOfCheckKey(checkKey);
  if (swap) { saveTodaysSwap(checkKey, { from: exerciseName, to: exerciseName }); return; }
  openMovePicker(({ name }) => saveTodaysSwap(checkKey, { from: exerciseName, to: name }), { title: "Swap for today", alternativesTo: exerciseName });
});

function closeMoveSheet() {
  element("move-sheet").hidden = true;
  element("move-sheet-figure").innerHTML = "";
}

element("mark-done-button").addEventListener("click", () => {
  toggleCheckedItem(moveSheetCheckKey);
  closeMoveSheet();
  drawCurrentTab();
  redrawOpenSessionSheet();
});

// Tapping the dark area around the panel closes it too.
element("move-sheet").addEventListener("click", (event) => {
  if (event.target === element("move-sheet")) closeMoveSheet();
});

element("pause-move-button").addEventListener("click", () => {
  const bigFigure = element("move-sheet-figure").querySelector("svg");
  const isNowPaused = bigFigure.toggleAttribute("data-paused");
  element("pause-move-button").innerHTML = isNowPaused ? `${buildIconSvg("play")} Play` : `${buildIconSvg("pause")} Pause`;
});

// Favorites show a star on the Exercises tab and have their own filter.
element("favorite-move-button").addEventListener("click", () => {
  data.favoriteMoveIds ??= [];
  const isNowFavorite = !data.favoriteMoveIds.includes(moveSheetMoveId);
  data.favoriteMoveIds = isNowFavorite
    ? [...data.favoriteMoveIds, moveSheetMoveId]
    : data.favoriteMoveIds.filter((moveId) => moveId !== moveSheetMoveId);
  saveData();
  element("favorite-move-button").classList.toggle("selected", isNowFavorite);
  if (element("moves-tab-body")) element("moves-tab-body").innerHTML = buildMoveGroupsHtml();
});

element("slow-move-button").addEventListener("click", () => {
  const bigFigure = element("move-sheet-figure").querySelector("svg");
  element("slow-move-button").classList.toggle("selected", bigFigure.toggleAttribute("data-slow"));
});


// ============================================================
// After a workout is logged (the log screen itself is log-screen.js)
// ============================================================

// Every new log goes through here: save it, show it, then the card with what it moved.
// Undo removes only that workout, and puts the plan, goals and race plan back how they were.
export function addLoggedWorkout(loggedWorkout, showIt = () => {}, { canUndo = true } = {}) {
  const progressBefore = takeWeekSnapshot();
  const { plan, goals, racePlan, seenAwardKeys, seenBestKeys } = data;
  const savedBefore = JSON.stringify({ plan, goals, racePlan, seenAwardKeys, seenBestKeys });
  data.workouts.push(loggedWorkout);
  adjustPlanGoalsAfterWorkout(loggedWorkout); // plan goals move ahead, hold, or ease back from what you did
  saveData();
  showIt();
  const undo = () => {
    data.workouts = data.workouts.filter((workout) => workout !== loggedWorkout);
    Object.assign(data, JSON.parse(savedBefore));
    saveData();
    drawCurrentTab();
  };
  celebrateSavedChange(progressBefore, { title: "Logged", nextUp: findNextUp(), onUndo: canUndo ? undo : null });
  refreshCrewsInBackground();
}

// This week in numbers: the days you trained, and how much of the plan is done.
function countThisWeek() {
  const raceHeader = isRacePlanActive() ? getRaceToday()?.weekCounts : null;
  const listItems = isListPlan() ? getListItems() : [];
  return {
    doneDays: countMyWorkoutDaysThisWeek(),
    planDone: raceHeader?.doneCount ?? listItems.filter((item) => item.doneWorkout).length,
    planTotal: raceHeader?.totalCount ?? listItems.length,
  };
}

export function takeWeekSnapshot() {
  return takeProgressSnapshot(countThisWeek());
}

// Shows what changed since the snapshot, with confetti to match. A plain save with nothing new stays quiet.
export function celebrateSavedChange(progressBefore, { title = "Saved", nextUp = null, onUndo = null } = {}) {
  const week = countThisWeek();
  const isLog = title === "Logged";
  const newsSize = showWhatMoved({ title, before: progressBefore, week, nextUp, onUndo });
  const isWeekJustDone = (before, now, total) => total > 0 && before < total && now >= total;
  const isBigWeek = isWeekJustDone(progressBefore.week.doneDays, week.doneDays, getMyWeeklyGoal()) || isWeekJustDone(progressBefore.week.planDone, week.planDone, week.planTotal);
  if (isLog || newsSize) celebrate(isBigWeek ? 2 : newsSize);
}

// What to do after this: the next open workout today, then this week's, then the next planned day.
function findNextUp() {
  const { todaysItems, openListItems, raceToday } = getTodaysPlan();
  const openToday = todaysItems.find((item) => !item.doneWorkout);
  if (openToday) return { name: openToday.name, when: "Also today", tab: "today" };
  const later = openListItems[0] ?? raceToday?.nextItem;
  if (later) return { name: later.name, when: "Next up", tab: "week", view: "schedule" };
  for (let daysAhead = 1; daysAhead <= 7; daysAhead += 1) {
    const date = addDaysToDate(getTodayCentralDate(), daysAhead);
    const dayIndex = (getTodayCentralDayOfWeek() - 1 + daysAhead) % 7;
    const nextWorkout = hasPlanEnded() ? null : getPlannedSavedWorkouts(dayIndex + 1, getMondayOfDate(date))[0];
    if (nextWorkout) return { name: nextWorkout.name, when: daysAhead === 1 ? "Tomorrow" : DAY_NAMES_MONDAY_FIRST[dayIndex], tab: "week", view: "schedule" };
  }
  return null;
}

// The Chat tab logs through the same steps, but stays on the Chat tab.
export function logWorkoutFromChat(loggedWorkout) {
  addLoggedWorkout(loggedWorkout, () => {}, { canUndo: false }); // the chat has its own Undo
  hideToast(); // the answer says it was logged; the card would sit on top of the box you type in
}


// ============================================================
// Small helpers
// ============================================================

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");

removeDayOneToNOnce();
forgetPastWeekVersions();
drawCurrentTab();
