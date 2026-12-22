// One search (the magnifier in every tab's blue band): saved workouts, goals, exercises and past logs in one list.
// Tap a result to go to its tab with it open.
import { data, findActivityType, getTrainingLook } from "./store.js";
import { MOVES } from "./figures.js";
import { getCentralDate } from "./dates.js";
import { doesMoveMatchSearch } from "./move-picker.js";
import { buildInfoRowHtml, openSessionSheet } from "./session-list.js";
import { getGoalColor, getGoalSubjectName } from "./goals.js";
import { describeGoalTarget, getGoalMoveId, openGoalPage } from "./goal-screens.js";
import {
  goToTab, showSavedWorkoutOnItsTab, openMoveSheet, describeSavedWorkoutSize, getMoveIdForSavedWorkout, listWorkoutNumbers, rememberLoggedWorkout,
} from "./app.js";

const RESULTS_SHOWN_PER_GROUP = 4;
const EXERCISE_COLOR = "#6f8596";
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const searchSheet = document.getElementById("search-sheet");
const searchInput = document.getElementById("search-input");
const searchResults = document.getElementById("search-results");
let openGroupIds = new Set(); // groups showing every match, not just the first few


// ============================================================
// What can be found. find(searchText) lists the matches; buildRow says how one looks; open(id) goes to it.
// ============================================================

// Every word you typed has to be somewhere in the text.
function hasEveryWord(text, searchText) {
  const lowerText = text.toLowerCase();
  return searchText.toLowerCase().split(/\s+/).filter(Boolean).every((word) => lowerText.includes(word));
}

const listExerciseNames = (details) => (details?.exercise_sets ?? []).map((exerciseSet) => exerciseSet.exercise_name).join(" ");

function describeLogDate(workout) {
  const isThisYear = getCentralDate(workout.performedAt).slice(0, 4) === getCentralDate(new Date()).slice(0, 4);
  return new Date(workout.performedAt).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", ...(isThisYear ? {} : { year: "numeric" }) });
}

const GROUPS = [
  {
    id: "workouts", label: "Workouts",
    find: (searchText) => data.savedWorkouts.filter((savedWorkout) =>
      hasEveryWord([savedWorkout.name, findActivityType(savedWorkout.activityTypeId)?.name, listExerciseNames(savedWorkout.targetDetails)].join(" "), searchText)),
    getName: (savedWorkout) => savedWorkout.name,
    buildRow: (savedWorkout) => ({
      detailHtml: escapeHtml(describeSavedWorkoutSize(savedWorkout)),
      color: getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).color, moveId: getMoveIdForSavedWorkout(savedWorkout),
    }),
    open: showSavedWorkoutOnItsTab,
  },
  {
    id: "goals", label: "Goals",
    find: (searchText) => (data.goals ?? []).filter((goal) => hasEveryWord(`${getGoalSubjectName(goal)} ${describeGoalTarget(goal)}`, searchText)),
    getName: getGoalSubjectName,
    buildRow: (goal) => ({ detailHtml: escapeHtml(describeGoalTarget(goal)), color: getGoalColor(goal), moveId: getGoalMoveId(goal) }),
    open(goalId) {
      goToTab("progress", "goals");
      openGoalPage(data.goals.find((goal) => goal.id === goalId));
    },
  },
  {
    id: "exercises", label: "Exercises",
    find: (searchText) => MOVES.filter((move) => doesMoveMatchSearch(move, searchText)),
    getName: (move) => move.name,
    buildRow: (move) => ({ detailHtml: escapeHtml(move.muscles), color: EXERCISE_COLOR, moveId: move.id }),
    open(moveId) {
      goToTab("moves");
      openMoveSheet(moveId);
    },
  },
  {
    id: "history", label: "History", isNewestFirst: true,
    find: (searchText) => data.workouts
      .filter((workout) => hasEveryWord([
        rememberLoggedWorkout(workout).name, findActivityType(workout.activityTypeId)?.name, workout.note, listExerciseNames(workout.details), describeLogDate(workout),
      ].join(" "), searchText))
      .sort((a, b) => b.performedAt.localeCompare(a.performedAt)),
    getName: (workout) => rememberLoggedWorkout(workout).name,
    buildRow: (workout) => ({
      detailHtml: escapeHtml([describeLogDate(workout), ...listWorkoutNumbers(workout)].join(" · ")),
      color: rememberLoggedWorkout(workout).color, moveId: rememberLoggedWorkout(workout).moveId,
    }),
    open(workoutId) {
      goToTab("progress", "history");
      openSessionSheet(`log:${workoutId}`);
    },
  },
];

// Names that start with what you typed come first, then names that have it, then the rest.
function sortBestFirst(matches, group, searchText) {
  if (group.isNewestFirst) return matches;
  const typed = searchText.toLowerCase();
  const getRank = (match) => {
    const name = group.getName(match).toLowerCase();
    return name.startsWith(typed) ? 0 : name.includes(typed) ? 1 : 2;
  };
  return [...matches].sort((a, b) => getRank(a) - getRank(b));
}


// ============================================================
// Drawing and taps
// ============================================================

function drawResults() {
  const searchText = searchInput.value.trim();
  if (!searchText) {
    searchResults.innerHTML = `<p class="muted picker-empty">Workouts, goals, exercises and past logs</p>`;
    return;
  }
  const groupsHtml = GROUPS.map((group) => {
    const matches = sortBestFirst(group.find(searchText), group, searchText);
    if (matches.length === 0) return "";
    const shownMatches = openGroupIds.has(group.id) ? matches : matches.slice(0, RESULTS_SHOWN_PER_GROUP);
    return `
      <h3 class="list-label">${group.label}</h3>
      ${shownMatches.map((match) => buildInfoRowHtml({
        name: group.getName(match), ...group.buildRow(match), attributes: `type="button" data-search-group="${group.id}" data-search-id="${match.id}"`,
      })).join("")}
      ${shownMatches.length < matches.length ? `<button type="button" class="quiet-button accent" data-search-more="${group.id}">Show all ${matches.length}</button>` : ""}`;
  }).join("");
  searchResults.innerHTML = groupsHtml || `<p class="muted picker-empty">No match</p>`;
}

export function openSearch() {
  searchInput.value = "";
  openGroupIds = new Set();
  drawResults();
  searchSheet.hidden = false;
  searchInput.focus();
}

function closeSearch() {
  searchInput.blur();
  searchSheet.hidden = true;
}

searchInput.addEventListener("input", () => {
  openGroupIds = new Set();
  drawResults();
  searchResults.scrollTop = 0;
});
searchInput.addEventListener("keydown", (event) => { if (event.key === "Enter") searchInput.blur(); }); // puts the keyboard away

searchSheet.addEventListener("click", (event) => {
  if (event.target === searchSheet || event.target.closest("[data-search-close]")) { closeSearch(); return; }
  const moreButton = event.target.closest("[data-search-more]");
  if (moreButton) { openGroupIds.add(moreButton.dataset.searchMore); drawResults(); return; }
  const resultButton = event.target.closest("[data-search-id]");
  if (!resultButton) return;
  closeSearch();
  GROUPS.find((group) => group.id === resultButton.dataset.searchGroup).open(resultButton.dataset.searchId);
});
