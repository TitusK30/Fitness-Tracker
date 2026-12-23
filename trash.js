// Deleting never asks "are you sure?". It moves the thing to Recently deleted, shows Undo,
// and keeps it for 30 days (side menu → Recently deleted).
// data.recentlyDeleted = [{ id, kind, name, deletedAt, item, planSpots }]
import { openInfoSheet } from "./sheets.js";
import { data, saveData, newId, getWorkoutLook } from "./store.js";
import { getCentralDate } from "./dates.js";
import { removeSavedWorkoutFromPlan, findPlanSpots, putBackInPlan } from "./plan-schedule.js";
import { showToast } from "./undo-toast.js";
import { redrawCurrentTab } from "./app.js";
import { getGoalSubjectName } from "./goals.js";

const DAYS_KEPT = 30;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = document.getElementById("info-sheet");

const formatDay = (timestamp) => new Date(`${getCentralDate(timestamp)}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

function takeFromList(listName, id) {
  const item = data[listName].find((each) => each.id === id);
  data[listName] = data[listName].filter((each) => each !== item);
  return item;
}

// One entry per kind of thing: how to take it out (returning what to keep) and how to put it back.
const KINDS = {
  workout: {
    label: "Logged workout",
    takeOut(id) {
      const item = takeFromList("workouts", id);
      const savedName = data.savedWorkouts.find((savedWorkout) => savedWorkout.id === item?.savedWorkoutId)?.name;
      return item && { item, name: `${item.details?.activity_name || savedName || getWorkoutLook(item).name}, ${formatDay(item.performedAt)}` };
    },
    putBack: ({ item }) => data.workouts.push(item),
  },
  "saved-workout": {
    label: "Workout",
    takeOut(id) {
      const planSpots = findPlanSpots(id);
      const item = takeFromList("savedWorkouts", id);
      removeSavedWorkoutFromPlan(id);
      return item && { item, planSpots, name: item.name };
    },
    putBack({ item, planSpots }) {
      data.savedWorkouts.push(item);
      putBackInPlan(item.id, planSpots);
    },
  },
  goal: {
    label: "Goal",
    takeOut(id) {
      const listIndex = data.goals.findIndex((goal) => goal.id === id);
      const item = takeFromList("goals", id);
      return item && { item, listIndex, name: getGoalSubjectName(item) };
    },
    putBack: ({ item, listIndex = data.goals.length }) => data.goals.splice(listIndex, 0, item), // back in its old place on the list
  },
  // A plan put back while another is on swaps places with it, so neither is lost.
  plan: makeOnlyOneKind("Plan", "plan", "Weekly plan"),
  "race-plan": makeOnlyOneKind("Race plan", "racePlan", "Race plan"),
};

function makeOnlyOneKind(label, fieldName, name) {
  const kind = fieldName === "plan" ? "plan" : "race-plan";
  return {
    label,
    takeOut() {
      const item = data[fieldName];
      data[fieldName] = null;
      return item && { item, name };
    },
    putBack({ item }) {
      if (data[fieldName]) addToTrash(kind, { item: data[fieldName], name });
      data[fieldName] = item;
    },
  };
}

function addToTrash(kind, taken) {
  const entry = { id: newId(), kind, deletedAt: new Date().toISOString(), ...taken };
  data.recentlyDeleted = [entry, ...(data.recentlyDeleted ?? [])];
  return entry;
}

// Takes the thing out and keeps it. Returns the kept entry, or null when there was nothing to delete.
export function moveToTrash(kind, id = null) {
  const taken = KINDS[kind].takeOut(id);
  if (!taken) return null;
  const entry = addToTrash(kind, taken);
  saveData();
  return entry;
}

export function restoreFromTrash(entryId) {
  const entry = (data.recentlyDeleted ?? []).find((each) => each.id === entryId);
  if (!entry) return;
  data.recentlyDeleted = data.recentlyDeleted.filter((each) => each !== entry);
  KINDS[entry.kind].putBack(entry);
  saveData();
}

// What every delete button uses.
export function deleteWithUndo(kind, id = null) {
  const entry = moveToTrash(kind, id);
  redrawCurrentTab();
  if (entry) showToast(`Deleted ${entry.name}`, { onTap: () => { restoreFromTrash(entry.id); redrawCurrentTab(); } });
}

function forgetOldEntries() {
  const oldestKept = new Date(Date.now() - DAYS_KEPT * MILLISECONDS_PER_DAY).toISOString();
  const kept = (data.recentlyDeleted ?? []).filter((entry) => entry.deletedAt >= oldestKept);
  if (kept.length === (data.recentlyDeleted ?? []).length) return;
  data.recentlyDeleted = kept;
  saveData();
}
forgetOldEntries();


// ---------- The Recently deleted sheet ----------

function drawTrashSheet() {
  const entries = data.recentlyDeleted ?? [];
  openInfoSheet("Recently deleted", `
    <p class="muted">Kept for ${DAYS_KEPT} days.</p>
    ${entries.length ? `<div class="trash-list">${entries.map((entry) => {
      const daysLeft = Math.max(Math.ceil(DAYS_KEPT - (Date.now() - new Date(entry.deletedAt)) / MILLISECONDS_PER_DAY), 1);
      return `
        <div class="trash-row">
          <span class="session-row-text"><strong>${escapeHtml(entry.name)}</strong><small>${KINDS[entry.kind].label} · ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left</small></span>
          <button type="button" class="pill-button" data-trash-restore="${entry.id}">Restore</button>
        </div>`;
    }).join("")}</div>
      <button type="button" class="quiet-button danger" data-trash-empty>Delete all for good</button>` : `<p class="trash-empty">Nothing here</p>`}`);
}

export function openTrashSheet() {
  forgetOldEntries();
  drawTrashSheet();
}

infoSheet.addEventListener("click", (event) => {
  const restoreButton = event.target.closest("[data-trash-restore]");
  if (restoreButton) {
    restoreFromTrash(restoreButton.dataset.trashRestore);
    drawTrashSheet();
    redrawCurrentTab();
  }
  if (event.target.closest("[data-trash-empty]") && confirm("Delete these for good?")) {
    data.recentlyDeleted = [];
    saveData();
    drawTrashSheet();
  }
});
