// Goals in three sets that fold open: Triathlon (swim, bike, run), Lifting, and Physical therapy (your KOT workouts).
// Progress, "Plan toward a goal" and Today share them. Each place remembers which ones you left open.
import { data, saveData, SPORT_COLORS } from "./store.js";
import { getCentralDate, getMondayOfThisCentralWeek } from "./dates.js";
import { getGoalSubjectName } from "./goals.js";
import { getListIds, getPlanDayIds } from "./plan-schedule.js";
import { countSavedWorkoutInRaceWeek } from "./race-plan-screens.js";
import { goToTab } from "./app.js";
import { buzz } from "./haptics.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const TRIATHLON_SPORTS = ["swim", "bike", "run"];

export const GOAL_GROUPS = {
  triathlon: { label: "Triathlon", get color() { return SPORT_COLORS.swim; }, moveId: "run" },
  lifting: { label: "Lifting", get color() { return SPORT_COLORS.strength; }, moveId: "bench" },
  therapy: { label: "Physical therapy", get color() { return SPORT_COLORS.kot; }, moveId: null }, // shows its first workout's figure
};

export const isTherapyWorkout = (savedWorkoutName) => /kot/i.test(savedWorkoutName ?? "");

function getGroupIdOfGoal(goal) {
  if (goal.exerciseName) return "lifting";
  return TRIATHLON_SPORTS.includes(goal.activityTypeId) ? "triathlon" : null;
}

// Splits a list into [{ groupId, members }], in the order of GOAL_GROUPS. What stays on its own comes after, with groupId null.
// One goal alone isn't a set, and neither are two goals for the same sport a triathlon.
export function splitIntoGroups(goals) {
  const groups = Object.keys(GOAL_GROUPS).map((groupId) => ({ groupId, members: goals.filter((goal) => getGroupIdOfGoal(goal) === groupId) }))
    .filter(({ groupId, members }) => (groupId === "triathlon" ? new Set(members.map((goal) => goal.activityTypeId)).size : members.length) > 1);
  const groupedGoals = groups.flatMap(({ members }) => members);
  return [...groups, ...goals.filter((goal) => !groupedGoals.includes(goal)).map((goal) => ({ groupId: null, members: [goal] }))];
}

// "Swim · Bike · Run"
export const nameGoals = (goals) => [...new Set(goals.map(getGoalSubjectName))].join(" · ");


// ---------- The folding row ----------

const getOpenKeys = () => data.settings.openGoalGroups ?? [];

// place: "today", "plan", "plan-list" or "progress".
export function buildGoalGroupHtml({ place, groupId, detail, figureHtml, valueText = "", rowsHtml }) {
  const { label, color } = GOAL_GROUPS[groupId];
  const key = `${place}:${groupId}`;
  const isOpen = getOpenKeys().includes(key);
  return `
    <div class="kind-group goal-group ${isOpen ? "is-expanded" : ""}">
      <div class="session-row" style="--type-color:${color}">
        <button type="button" class="session-row-main" data-goal-group="${key}" aria-expanded="${isOpen}">
          ${figureHtml}
          <span class="session-row-text"><strong>${label}</strong><small>${escapeHtml(detail)}</small></span>
          <span class="session-row-end">${valueText ? `<span class="goal-group-value">${valueText}</span>` : ""}<span class="chevron">›</span></span>
        </button>
      </div>
      <div class="goal-details"><div class="goal-details-inner"><div class="goal-group-rows">${rowsHtml}</div></div></div>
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
  const key = `progress:${showGoalGroup}`;
  if (!getOpenKeys().includes(key)) data.settings.openGoalGroups = [...getOpenKeys(), key];
  saveData();
  goToTab("progress", "goals");
});


// ---------- Physical therapy: your KOT workouts this week ----------

// [{ savedWorkout, doneCount, totalCount }]. totalCount is 0 for one that isn't on any plan.
export function listTherapyWorkouts() {
  const mondayDate = getMondayOfThisCentralWeek();
  const plannedIds = [...getListIds(), ...[1, 2, 3, 4, 5, 6, 7].flatMap((dayOfWeek) => getPlanDayIds(dayOfWeek))];
  return data.savedWorkouts.filter((savedWorkout) => isTherapyWorkout(savedWorkout.name)).map((savedWorkout) => {
    const raceCount = countSavedWorkoutInRaceWeek(savedWorkout.id);
    return {
      savedWorkout,
      doneCount: raceCount?.done ?? data.workouts.filter((workout) => workout.savedWorkoutId === savedWorkout.id && getCentralDate(workout.performedAt) >= mondayDate).length,
      totalCount: raceCount?.total ?? plannedIds.filter((plannedId) => plannedId === savedWorkout.id).length,
    };
  });
}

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
