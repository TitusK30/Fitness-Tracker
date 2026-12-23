// Making and changing a group of goals: its name, the line under it, which goals are in it, and taking it away.
// Opened from the last line of an open group, by swiping or holding a group, and from "New group". Nothing is stored until Save.
import { data, saveData } from "./store.js";
import { getTodayCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { getGoalColor, getGoalSubjectName, makeWorkoutGoal, changeWorkoutGoal } from "./goals.js";
import { getGoalMoveId, describeGoalTarget, formatShortDate } from "./goal-screens.js";
import {
  getGoalGroup, getGroupIdOfGoal, getActiveGoalsInGroup, listTherapyWorkouts, nameGoals, saveGoalGroup, removeGoalGroup, rememberGroups, keepGroupOpen, findGoalOfWorkout, isGroupRemoved,
} from "./goal-groups.js";
import { openGoalSheet } from "./goal-builder.js";
import { openInfoSheet } from "./sheets.js";
import { openActionMenu } from "./action-menu.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { buildInfoRowHtml, buildCheckRingHtml, buildSoftFigureHtml } from "./session-list.js";
import { moveToTrash, restoreFromTrash } from "./trash.js";
import { showToast } from "./undo-toast.js";
import { buildIconSvg } from "./icons.js";
import { redrawCurrentTab, getMoveIdForSavedWorkout } from "./app.js";
import { buzz } from "./haptics.js";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = element("info-sheet");
const MOST_NAME_LETTERS = 30;
const MOST_SUBTITLE_LETTERS = 60;

let groupBeingEdited = null; // { groupId (null for a new one), place }
let pickedGoalIds = new Set();
let whenNamed = null;
let therapyDraft = null; // the Physical therapy group only: { deadlineDate, timesPerWeek: Map of saved workout id -> 0 to 7 }

const getActiveGoals = () => (data.goals ?? []).filter((goal) => !goal.completedDate);
const closeSheet = () => infoSheet.querySelector(".close-button").click();


// ---------- The page of one group ----------

export function openGroupSheet({ groupId = null, place }) {
  groupBeingEdited = { groupId, place };
  pickedGoalIds = new Set(groupId ? getActiveGoalsInGroup(groupId).map((goal) => goal.id) : []);
  const { label = "", subtitle = "" } = groupId ? getGoalGroup(groupId) : {};
  therapyDraft = groupId === "therapy" ? makeTherapyDraft() : null;
  const goals = getActiveGoals().filter((goal) => !(therapyDraft?.timesPerWeek.has(goal.savedWorkoutId)));
  openInfoSheet(groupId ? "Edit group" : "New group", `
    <div class="group-form">
      ${therapyDraft ? buildTherapyFormHtml() : ""}
      <label for="group-name-input">Name</label>
      <input id="group-name-input" type="text" maxlength="${MOST_NAME_LETTERS}" placeholder="Physical therapy, marathon..." autocomplete="off" enterkeyhint="done" value="${escapeHtml(label)}">
      <label for="group-subtitle-input">Subtitle</label>
      <input id="group-subtitle-input" type="text" maxlength="${MOST_SUBTITLE_LETTERS}" autocomplete="off" enterkeyhint="done" value="${escapeHtml(subtitle)}">
      ${goals.length ? `<h2 class="list-label">Goals in it</h2><div class="group-goals">${goals.map(buildGoalChoiceHtml).join("")}</div>` : ""}
      ${groupId ? `<button type="button" class="quiet-button danger" data-group-tap="remove" data-group="${groupId}">Remove group</button>` : ""}
      <div class="popup-bar"><p class="error" id="group-message"></p><button type="button" class="primary-button" data-group-tap="save">Save</button></div>
    </div>`);
  showUsualSubtitle();
  if (therapyDraft) showTherapyDraft();
}

// An empty subtitle shows the names of the goals, so that is what the empty box says.
function showUsualSubtitle() {
  const goalNames = nameGoals(getActiveGoals().filter((goal) => pickedGoalIds.has(goal.id)));
  element("group-subtitle-input").placeholder = (therapyDraft ? `Healed by ${formatShortDate(therapyDraft.deadlineDate)}` : goalNames) || "The names of its goals";
}

function buildGoalChoiceHtml(goal) {
  const groupId = getGroupIdOfGoal(goal);
  const isElsewhere = groupId && groupId !== groupBeingEdited.groupId;
  return buildInfoRowHtml({
    name: getGoalSubjectName(goal), color: getGoalColor(goal), moveId: getGoalMoveId(goal),
    detailHtml: escapeHtml([describeGoalTarget(goal), isElsewhere && `in ${getGoalGroup(groupId).label}`].filter(Boolean).join(" · ")),
    rightHtml: buildCheckRingHtml(pickedGoalIds.has(goal.id) ? 1 : 0),
    attributes: `type="button" role="checkbox" aria-checked="${pickedGoalIds.has(goal.id)}" data-group-tap="pick-goal" data-goal-id="${goal.id}"`,
  });
}

function togglePickedGoal({ goalId }, button) {
  const isPicked = !pickedGoalIds.has(goalId);
  if (isPicked) pickedGoalIds.add(goalId); else pickedGoalIds.delete(goalId);
  button.setAttribute("aria-checked", isPicked);
  button.querySelector(".session-row-end").innerHTML = buildCheckRingHtml(isPicked ? 1 : 0);
  showUsualSubtitle();
}

function saveGroup() {
  const { groupId, place } = groupBeingEdited;
  const name = element("group-name-input").value.trim();
  if (!name) { element("group-message").textContent = "Give it a name first"; return; }
  const putGroupsBack = rememberGroups();
  const goalsAsTheyWere = structuredClone(data.goals ?? []);
  // Who was in it is read before the save, because a new group can bring back a removed one with goals of its own.
  const goalsBefore = new Set(groupId ? getActiveGoalsInGroup(groupId) : []);
  const savedId = saveGoalGroup(groupId, { name, subtitle: element("group-subtitle-input").value.trim() });
  for (const goal of getActiveGoals()) {
    if (pickedGoalIds.has(goal.id)) { if (!goalsBefore.has(goal)) goal.groupId = savedId; }
    else if (getGroupIdOfGoal(goal) === savedId) goal.groupId = null;
  }
  if (therapyDraft) saveTherapyGoals();
  keepGroupOpen(place, savedId);
  finish(groupId ? "Saved" : `${name} added`, () => { data.goals = goalsAsTheyWere; putGroupsBack(); });
}


// ---------- Physical therapy: healed by a date, and how often you do each KOT workout until then ----------

const USUAL_DAYS_TO_HEAL = 84;
const MOST_TIMES_A_WEEK = 7;

// A workout without a goal starts at what your plan has it down for this week.
function makeTherapyDraft() {
  const therapyWorkouts = listTherapyWorkouts();
  if (!therapyWorkouts.length) return null;
  return {
    deadlineDate: therapyWorkouts.find(({ goal }) => goal)?.goal.deadlineDate ?? addDaysToDate(getTodayCentralDate(), USUAL_DAYS_TO_HEAL),
    timesPerWeek: new Map(therapyWorkouts.map(({ savedWorkout, goal, totalCount }) => [savedWorkout.id, goal || !therapyWorkouts.some((each) => each.goal) ? totalCount : 0])),
  };
}

function buildTherapyFormHtml() {
  const { color } = getGoalGroup("therapy");
  return `
    <div class="therapy-form" style="--type-color:${color}">
      <label class="therapy-date"><span>Healed by</span><b></b><small></small>${buildIconSvg("calendar")}
        <input type="date" aria-label="Healed by" min="${addDaysToDate(getTodayCentralDate(), 1)}" value="${therapyDraft.deadlineDate}"></label>
      <h2 class="list-label">Times a week</h2>
      ${listTherapyWorkouts().map(({ savedWorkout }) => `
        <div class="therapy-times" data-workout="${savedWorkout.id}">
          ${buildSoftFigureHtml(getMoveIdForSavedWorkout(savedWorkout), color)}
          <strong>${escapeHtml(savedWorkout.name)}</strong>
          <button type="button" class="round-step" data-group-tap="therapy-times" data-id="${savedWorkout.id}" data-step="-1" aria-label="Less ${escapeHtml(savedWorkout.name)}">−</button>
          <b></b>
          <button type="button" class="round-step" data-group-tap="therapy-times" data-id="${savedWorkout.id}" data-step="1" aria-label="More ${escapeHtml(savedWorkout.name)}">+</button>
        </div>`).join("")}
      <p class="therapy-total"></p>
    </div>`;
}

// Changes the numbers in place, so the buttons stay under your finger.
function showTherapyDraft() {
  const { deadlineDate, timesPerWeek } = therapyDraft;
  const form = infoSheet.querySelector(".therapy-form");
  const daysLeft = countDaysBetween(getTodayCentralDate(), deadlineDate);
  form.querySelector(".therapy-date b").textContent = formatShortDate(deadlineDate);
  form.querySelector(".therapy-date small").textContent = daysLeft < 0 ? "its date has passed" : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`;
  for (const row of form.querySelectorAll(".therapy-times")) {
    const times = timesPerWeek.get(row.dataset.workout);
    row.querySelector(":scope > b").textContent = times;
    const [lessButton, moreButton] = row.querySelectorAll(".round-step");
    lessButton.disabled = times === 0;
    moreButton.disabled = times === MOST_TIMES_A_WEEK;
  }
  const total = [...timesPerWeek.values()].reduce((sum, times) => sum + times, 0);
  form.querySelector(".therapy-total").textContent = total ? `${total} ${total === 1 ? "workout" : "workouts"} a week` : "No goal";
  showUsualSubtitle();
}

function stepTherapyTimes({ id, step }) {
  const { timesPerWeek } = therapyDraft;
  timesPerWeek.set(id, Math.min(Math.max(timesPerWeek.get(id) + Number(step), 0), MOST_TIMES_A_WEEK));
  showTherapyDraft();
}

infoSheet.addEventListener("change", (event) => {
  if (!event.target.closest(".therapy-date")) return;
  if (event.target.value > getTodayCentralDate()) therapyDraft.deadlineDate = event.target.value;
  else event.target.value = therapyDraft.deadlineDate;
  showTherapyDraft();
});

// 0 times a week = no goal for that workout.
function saveTherapyGoals() {
  const { deadlineDate, timesPerWeek } = therapyDraft;
  data.goals ??= [];
  for (const [savedWorkoutId, perWeek] of timesPerWeek) {
    const goal = findGoalOfWorkout(savedWorkoutId);
    if (goal && perWeek) changeWorkoutGoal(goal, { perWeek, deadlineDate });
    else if (goal) data.goals = data.goals.filter((each) => each !== goal);
    else if (perWeek) data.goals.push(makeWorkoutGoal(data.savedWorkouts.find((savedWorkout) => savedWorkout.id === savedWorkoutId), { perWeek, deadlineDate, groupId: "therapy" }));
  }
}

// Titus's own goal (Dec 23, 2026): healed by April 9, each KOT workout twice a week. Set once, only on the phone with his
// imported race plan. From then on it is changed like any other goal.
export function makeTherapyGoalsOnce() {
  if (data.hasTherapyGoals || data.racePlan?.source !== "imported" || isGroupRemoved("therapy")) return;
  const therapyWorkouts = listTherapyWorkouts();
  if (!therapyWorkouts.length || getTodayCentralDate() >= "2027-04-09") return;
  data.goals ??= [];
  for (const { savedWorkout, goal } of therapyWorkouts) {
    if (!goal) data.goals.push(makeWorkoutGoal(savedWorkout, { perWeek: 2, deadlineDate: "2027-04-09", groupId: "therapy" }));
  }
  data.hasTherapyGoals = true;
  saveData();
}

function finish(message, undo) {
  saveData();
  closeSheet();
  redrawCurrentTab();
  showToast(message, { onTap: () => { undo(); saveData(); redrawCurrentTab(); } });
}


// ---------- Taking a group away ----------

function removeGroup(groupId) {
  const goals = getActiveGoalsInGroup(groupId);
  if (!goals.length) { removeAndSay(groupId, []); return; }
  const goalsText = goals.length === 1 ? "its goal" : `its ${goals.length} goals`;
  openActionMenu(`Remove ${getGoalGroup(groupId).label}?`, [
    { id: "keep", icon: "open", label: `Keep ${goalsText}`, run: () => removeAndSay(groupId, []) },
    { id: "delete", label: `Delete ${goalsText} too`, isDanger: true, run: () => removeAndSay(groupId, goals) },
  ]);
}

function removeAndSay(groupId, goalsToDelete) {
  const { label } = getGoalGroup(groupId);
  const putGroupsBack = rememberGroups();
  removeGoalGroup(groupId);
  const trashEntries = goalsToDelete.map((goal) => moveToTrash("goal", goal.id));
  finish(`Removed ${label}`, () => {
    trashEntries.reverse().forEach((entry) => restoreFromTrash(entry.id)); // last one out goes back first, so each lands in its old place
    putGroupsBack();
  });
}


// ---------- Just a name (the goal builder's "New group") ----------

export function askForGroupName(whenDone) {
  whenNamed = whenDone;
  openInfoSheet("New group", `
    <input id="new-group-input" type="text" maxlength="${MOST_NAME_LETTERS}" placeholder="Physical therapy, marathon..." autocomplete="off" enterkeyhint="done" aria-label="Name">
    <div class="popup-bar"><button type="button" class="primary-button" data-group-tap="name-done">Done</button></div>`);
  element("new-group-input").focus();
}

function useName() {
  const name = element("new-group-input").value.trim();
  if (!name) return;
  closeSheet();
  whenNamed(name);
}


// ---------- Taps ----------

setRowActionsFinder("goal-group", (rowId) => {
  const [, place, groupId] = rowId.split(":");
  return { title: getGoalGroup(groupId).label, runDone: null, actions: [
    { id: "edit", label: "Edit group", run: () => openGroupSheet({ groupId, place }) },
    { id: "add", icon: "plus", label: "Add goal", run: () => addGoalTo({ group: groupId, place }) },
    { id: "delete", label: "Remove group", swipeLabel: "Remove", isDanger: true, run: () => removeGroup(groupId) },
  ] };
});

const addGoalTo = ({ group, place }) => openGoalSheet(null, { forPlan: place === "plan", groupId: group });

const TAPS = {
  "add-goal": addGoalTo,
  edit: ({ group, place }) => openGroupSheet({ groupId: group, place }),
  new: ({ place }) => openGroupSheet({ place }),
  "pick-goal": togglePickedGoal,
  "therapy-times": stepTherapyTimes,
  save: saveGroup,
  remove: ({ group }) => removeGroup(group),
  "name-done": useName,
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-group-tap]");
  if (!button) return;
  buzz();
  TAPS[button.dataset.groupTap](button.dataset, button);
});

// Return on the keyboard puts it away, so you can see your goals.
infoSheet.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !event.target.closest(".group-form, #new-group-input")) return;
  if (event.target.tagName !== "INPUT") return;
  event.preventDefault();
  if (event.target.id === "new-group-input") useName(); else event.target.blur();
});
