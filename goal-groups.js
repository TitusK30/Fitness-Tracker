// Goals in groups that fold open. Three are built in: Triathlon (swim, bike, run), Lifting, and Physical therapy (your KOT workouts).
// You can rename them, take them away and make your own (goal-group-sheet.js).
// Progress, "Plan toward a goal" and Today share them. Each place remembers which ones you left open.
//
// data.goalGroups = { [groupId]: { name, subtitle, isRemoved } } holds what you changed, and the groups you made.
// goal.groupId: a group you picked, null = on its own, missing = the built-in group that fits its sport.
import { data, saveData, newId, SPORT_COLORS } from "./store.js";
import { getMondayOfThisCentralWeek } from "./dates.js";
import { getGoalSubjectName, getGoalColor, listWorkoutLogsInWeek } from "./goals.js";
import { getGoalMoveId } from "./goal-screens.js";
import { buildIconSvg } from "./icons.js";
import { getListIds, getPlanDayIds } from "./plan-schedule.js";
import { countSavedWorkoutInRaceWeek } from "./race-plan-screens.js";
import { goToTab } from "./app.js";
import { buzz } from "./haptics.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const TRIATHLON_SPORTS = ["swim", "bike", "run"];

const BUILT_IN_GROUPS = {
  triathlon: { label: "Triathlon", get color() { return SPORT_COLORS.swim; }, moveId: "run" },
  lifting: { label: "Lifting", get color() { return SPORT_COLORS.strength; }, moveId: "bench" },
  therapy: { label: "Physical therapy", get color() { return SPORT_COLORS.kot; }, moveId: null }, // shows its first workout's figure
};

export const isTherapyWorkout = (savedWorkoutName) => /kot/i.test(savedWorkoutName ?? "");

const getOwnGroups = () => data.goalGroups ?? {};
export const isGroupRemoved = (groupId) => Boolean(getOwnGroups()[groupId]?.isRemoved);
export const listGroupIds = () => [...new Set([...Object.keys(BUILT_IN_GROUPS), ...Object.keys(getOwnGroups())])].filter((groupId) => !isGroupRemoved(groupId));
export const getActiveGoalsInGroup = (groupId) => (data.goals ?? []).filter((goal) => !goal.completedDate && getGroupIdOfGoal(goal) === groupId);

// A group you made looks like its first goal.
export function getGoalGroup(groupId) {
  const builtIn = BUILT_IN_GROUPS[groupId];
  const own = getOwnGroups()[groupId];
  const [firstGoal] = getActiveGoalsInGroup(groupId);
  return {
    label: own?.name || builtIn?.label || "Group",
    subtitle: own?.subtitle || "", // empty = the names of its goals
    color: builtIn?.color ?? (firstGoal ? getGoalColor(firstGoal) : SPORT_COLORS.other),
    moveId: builtIn?.moveId ?? (firstGoal ? getGoalMoveId(firstGoal) : null),
  };
}

export function getGroupIdOfGoal(goal) {
  const groupId = goal.groupId !== undefined ? goal.groupId
    : goal.savedWorkoutId && isTherapyWorkout(getGoalSubjectName(goal)) ? "therapy"
    : goal.exerciseName ? "lifting"
    : TRIATHLON_SPORTS.includes(goal.activityTypeId) ? "triathlon" : null;
  return listGroupIds().includes(groupId) ? groupId : null;
}

// Name and subtitle of a group: a new one, or a change. Naming a new one after a built-in group you removed brings that one back.
export function saveGoalGroup(groupId, { name, subtitle }) {
  const removedId = Object.keys(BUILT_IN_GROUPS).find((builtInId) => isGroupRemoved(builtInId) && BUILT_IN_GROUPS[builtInId].label.toLowerCase() === name.toLowerCase());
  const savedId = groupId ?? removedId ?? newId();
  data.goalGroups = { ...getOwnGroups(), [savedId]: { name, subtitle } };
  return savedId;
}

// Its goals stay, each on its own.
export function removeGoalGroup(groupId) {
  data.goalGroups = { ...getOwnGroups() };
  if (BUILT_IN_GROUPS[groupId]) data.goalGroups[groupId] = { isRemoved: true };
  else delete data.goalGroups[groupId];
}

// Call it before a change; what it returns puts the groups, and which goal is in which, back (for Undo).
export function rememberGroups() {
  const groupsBefore = structuredClone(getOwnGroups());
  const groupIdsBefore = new Map((data.goals ?? []).map((goal) => [goal.id, goal.groupId]));
  return () => {
    data.goalGroups = groupsBefore;
    for (const goal of data.goals) if (groupIdsBefore.has(goal.id)) goal.groupId = groupIdsBefore.get(goal.id);
  };
}

// The app only makes a group by itself from two goals or more, and a triathlon from two sports. One you picked or changed always counts.
function isGroupReal(groupId, members) {
  if (getOwnGroups()[groupId] || members.some((goal) => goal.groupId === groupId || goal.savedWorkoutId)) return true;
  return (groupId === "triathlon" ? new Set(members.map((goal) => goal.activityTypeId)).size : members.length) > 1;
}

// Splits a list into [{ groupId, members }], built-in groups first. What stays on its own comes after, with groupId null.
// isWholeList: every goal is in the list, so a group shows even with one goal or none. Otherwise one goal alone stays a plain row.
export function splitIntoGroups(goals, { isWholeList = false } = {}) {
  const groups = listGroupIds().map((groupId) => ({ groupId, members: goals.filter((goal) => getGroupIdOfGoal(goal) === groupId) }))
    .filter(({ groupId, members }) => isGroupReal(groupId, members) && (isWholeList ? members.length || groupId !== "therapy" : members.length > 1));
  const groupedGoals = groups.flatMap(({ members }) => members);
  return [...groups, ...goals.filter((goal) => !groupedGoals.includes(goal)).map((goal) => ({ groupId: null, members: [goal] }))];
}

// "Swim · Bike · Run"
export const nameGoals = (goals) => [...new Set(goals.map(getGoalSubjectName))].join(" · ");


// ---------- The folding row ----------

const getOpenKeys = () => data.settings.openGoalGroups ?? [];

// Leaves a group open the next time it is drawn there.
export function keepGroupOpen(place, groupId) {
  const key = `${place}:${groupId}`;
  if (!getOpenKeys().includes(key)) data.settings.openGoalGroups = [...getOpenKeys(), key];
}

const PLACES_TO_EDIT = ["plan", "progress"]; // the lists of all your goals

// The last line of an open group.
const buildGroupButtonsHtml = (place, groupId) => `
  <div class="goal-group-buttons">
    <button type="button" data-group-tap="add-goal" data-group="${groupId}" data-place="${place}">${buildIconSvg("plus")}Add goal</button>
    <button type="button" data-group-tap="edit" data-group="${groupId}" data-place="${place}">${buildIconSvg("edit")}Edit</button>
    <button type="button" data-group-tap="remove" data-group="${groupId}">${buildIconSvg("trash")}Remove</button>
  </div>`;

// place: "plan", "plan-list" or "progress". detail shows unless you wrote a subtitle of your own.
export function buildGoalGroupHtml({ place, groupId, detail, figureHtml, valueText = "", rowsHtml }) {
  const { label, subtitle, color } = getGoalGroup(groupId);
  const canEdit = PLACES_TO_EDIT.includes(place);
  const key = `${place}:${groupId}`;
  const isOpen = getOpenKeys().includes(key);
  return `
    <div class="kind-group goal-group ${isOpen ? "is-expanded" : ""}">
      <div class="session-row" ${canEdit ? `data-row-id="goal-group:${key}"` : ""} style="--type-color:${color}">
        <button type="button" class="session-row-main" data-goal-group="${key}" aria-expanded="${isOpen}">
          ${figureHtml}
          <span class="session-row-text"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(subtitle || detail || "No goals yet")}</small></span>
          <span class="session-row-end">${valueText ? `<span class="goal-group-value">${valueText}</span>` : ""}<span class="chevron">›</span></span>
        </button>
      </div>
      <div class="goal-details"><div class="goal-details-inner"><div class="goal-group-rows">${rowsHtml}${canEdit ? buildGroupButtonsHtml(place, groupId) : ""}</div></div></div>
    </div>`;
}

document.addEventListener("click", (event) => {
  const groupButton = event.target.closest("[data-goal-group]");
  if (groupButton) {
    const key = groupButton.dataset.goalGroup;
    const isOpen = !getOpenKeys().includes(key);
    buzz();
    data.settings.openGoalGroups = isOpen ? [...getOpenKeys(), key] : getOpenKeys().filter((each) => each !== key);
    saveData();
    groupButton.closest(".goal-group").classList.toggle("is-expanded", isOpen);
    groupButton.setAttribute("aria-expanded", isOpen);
    return;
  }
  // A group's ring on Today: the Goals page with that group open.
  const { showGoalGroup } = event.target.closest("[data-show-goal-group]")?.dataset ?? {};
  if (!showGoalGroup) return;
  keepGroupOpen("progress", showGoalGroup);
  saveData();
  goToTab("progress", "goals");
});


// ---------- Physical therapy: your KOT workouts this week ----------

// [{ savedWorkout, goal, doneCount, totalCount }]. goal is null until you give it a number of times a week and a date.
// totalCount is 0 for one that isn't on any plan.
export function listTherapyWorkouts() {
  if (isGroupRemoved("therapy")) return [];
  const mondayDate = getMondayOfThisCentralWeek();
  const plannedIds = [...getListIds(), ...[1, 2, 3, 4, 5, 6, 7].flatMap((dayOfWeek) => getPlanDayIds(dayOfWeek))];
  return data.savedWorkouts.filter((savedWorkout) => isTherapyWorkout(savedWorkout.name)).map((savedWorkout) => {
    const raceCount = countSavedWorkoutInRaceWeek(savedWorkout.id);
    const goal = findGoalOfWorkout(savedWorkout.id);
    const loggedCount = listWorkoutLogsInWeek(savedWorkout.id, mondayDate).length;
    return {
      savedWorkout, goal,
      doneCount: goal ? loggedCount : raceCount?.done ?? loggedCount,
      totalCount: goal?.perWeek ?? raceCount?.total ?? plannedIds.filter((plannedId) => plannedId === savedWorkout.id).length,
    };
  });
}

export const findGoalOfWorkout = (savedWorkoutId) => (data.goals ?? []).find((goal) => !goal.completedDate && goal.savedWorkoutId === savedWorkoutId) ?? null;

// "1 of 2 this week"
export const describeTherapyCount = ({ doneCount, totalCount }) => (totalCount ? `${Math.min(doneCount, totalCount)} of ${totalCount} this week` : `${doneCount} this week`);

// All of them together: { doneCount, totalCount }.
export function addUpTherapy(therapyWorkouts) {
  const planned = therapyWorkouts.filter(({ totalCount }) => totalCount);
  return {
    doneCount: planned.reduce((sum, { doneCount, totalCount }) => sum + Math.min(doneCount, totalCount), 0),
    totalCount: planned.reduce((sum, { totalCount }) => sum + totalCount, 0),
  };
}
