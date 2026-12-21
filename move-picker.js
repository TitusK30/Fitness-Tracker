// The move picker: every move in a list with its stick figure, filtered by category chips.
// Used to pick an exercise in a workout and to pick the lift for a goal. The Moves tab uses the same chips.
import { data, saveData } from "./store.js";
import { MOVES, buildFigureSvg, findMoveIdForExercise } from "./figures.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const element = (id) => document.getElementById(id);

// A move is in a category when its muscles mention one of the words, or its group matches.
export const MOVE_CATEGORIES = [
  { name: "All" },
  { name: "Chest", muscleWords: ["chest"] },
  { name: "Back", muscleWords: ["back", "lats"] },
  { name: "Shoulders", muscleWords: ["shoulder"] },
  { name: "Arms", muscleWords: ["biceps", "triceps", "forearm"] },
  { name: "Legs", muscleWords: ["quads", "hamstring", "calves", "calf", "shin", "tibialis", "adductor", "inner thigh", "knee", "feet", "foot"] },
  { name: "Glutes", muscleWords: ["glute"] },
  { name: "Core", muscleWords: ["core", "abs", "oblique"], group: "Core" },
  { name: "Cardio", group: "Cardio" },
  { name: "Warm-up", group: "Warm-up" },
  { name: "Mobility", group: "Mobility" },
  { name: "Stretch", group: "Stretches" },
  { name: "Mine" }, // exercises you added yourself
];

export function isMoveInCategory(move, categoryName) {
  const category = MOVE_CATEGORIES.find((eachCategory) => eachCategory.name === categoryName);
  if (!category || category.name === "All") return true;
  if (category.group && move.group === category.group) return true;
  if (category.group && !category.muscleWords) return false;
  const lowerCaseMuscles = move.muscles.toLowerCase();
  return (category.muscleWords ?? []).some((muscleWord) => lowerCaseMuscles.includes(muscleWord));
}

// What a move is done with. Moves from move-library.js say it; the first hand-drawn ones are worked out from their gear.
export function describeMoveEquipment(move) {
  if (move.equipment) return move.equipment;
  const lowerCaseName = move.name.toLowerCase();
  if (lowerCaseName.includes("smith")) return "Smith machine";
  if (move.cableFrom) return "Cable";
  if (lowerCaseName.includes("machine")) return "Machine";
  if (move.gear === "plate") return "Barbell";
  if (move.gear === "dumbbell" || move.gear === "hammer") return "Dumbbell";
  return "Bodyweight";
}

// Short words people type for equipment.
const SEARCH_SHORTHAND = { db: "dumbbell", bb: "barbell", kb: "kettlebell", bw: "bodyweight", rdl: "romanian", ohp: "overhead", pec: "chest", tib: "tibialis" };

// Every typed word has to show up in the move's name, muscles, group, equipment or match words.
// "db fly" finds Dumbbell fly; "smith" finds every Smith machine move; "calves" finds every calf move.
export function doesMoveMatchSearch(move, searchText) {
  const searchWords = String(searchText ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (searchWords.length === 0) return true;
  const moveText = [move.name, move.muscles, move.group, describeMoveEquipment(move), ...move.matchWords].join(" ").toLowerCase();
  return searchWords.every((searchWord) => moveText.includes(searchWord) || moveText.includes(SEARCH_SHORTHAND[searchWord] ?? "\u0000"));
}

// A sideways-scrolling row of category chips.
// includeMine adds a chip for your own exercises (only once you have some).
export function buildCategoryChipsHtml(selectedCategoryName, extraButtonAttributes = "", { includeMine = true } = {}) {
  const categoryNames = MOVE_CATEGORIES.map((category) => category.name)
    .filter((categoryName) => categoryName !== "Mine" || (includeMine && (data.customExercises ?? []).length > 0));
  return `<div class="category-chips">${categoryNames.map((categoryName) => `
    <button type="button" class="category-chip ${categoryName === selectedCategoryName ? "selected" : ""}"
      data-category="${categoryName}" ${extraButtonAttributes}>${categoryName}</button>`).join("")}</div>`;
}


// ---------- The picker sheet ----------

let pickerCategoryName = "All";
let whenMovePicked = null; // called with { name, moveId }

// onPick gets { name, moveId }. The picker closes itself after a pick.
export function openMovePicker(onPick) {
  whenMovePicked = onPick;
  pickerCategoryName = "All";
  element("move-search-input").value = "";
  drawMovePicker();
  element("move-picker").hidden = false;
  element("move-picker-list").scrollTop = 0;
}

function closeMovePicker() {
  element("move-picker").hidden = true;
  element("move-picker-list").innerHTML = "";
  whenMovePicked = null;
}

function drawMovePicker() {
  element("move-picker-categories").innerHTML = buildCategoryChipsHtml(pickerCategoryName);
  const searchText = element("move-search-input").value.trim().toLowerCase();
  const matchesSearch = (text) => !searchText || text.toLowerCase().includes(searchText);

  const customExerciseNames = (data.customExercises ?? []).filter(matchesSearch);
  const showCustom = pickerCategoryName === "Mine" || (pickerCategoryName === "All" && customExerciseNames.length);
  const customRowsHtml = showCustom ? customExerciseNames.map((exerciseName) =>
    buildPickerRowHtml(exerciseName, findMoveIdForExercise(exerciseName), "Mine")).join("") : "";

  const moveRowsHtml = pickerCategoryName === "Mine" ? "" : MOVES
    .filter((move) => isMoveInCategory(move, pickerCategoryName) && doesMoveMatchSearch(move, searchText))
    .map((move) => buildPickerRowHtml(move.name, move.id, move.muscles)).join("");

  element("move-picker-list").innerHTML = `
    ${customRowsHtml}${moveRowsHtml}
    ${!customRowsHtml && !moveRowsHtml ? `<p class="muted picker-empty">No match</p>` : ""}
    <div class="picker-add-own">
      <input id="own-exercise-input" placeholder="Not here? Add your own" maxlength="40" value="${escapeHtml(element("move-search-input").value)}">
      <button type="button" class="small-button" data-add-own-exercise>Add</button>
    </div>`;
}

function buildPickerRowHtml(exerciseName, moveId, subtitle) {
  return `
    <button type="button" class="picker-row" data-pick-name="${escapeHtml(exerciseName)}" data-pick-move="${moveId}">
      <span class="figure-stage small">${buildFigureSvg(moveId, { isStill: true })}</span>
      <span class="exercise-row-text"><strong>${escapeHtml(exerciseName)}</strong><span class="muted">${escapeHtml(subtitle)}</span></span>
      <span class="picker-plus">+</span>
    </button>`;
}

function pickMove(name, moveId) {
  const onPick = whenMovePicked;
  closeMovePicker();
  onPick?.({ name, moveId });
}

element("move-picker").addEventListener("click", (event) => {
  if (event.target === element("move-picker") || event.target.closest("[data-picker-close]")) { closeMovePicker(); return; }
  const categoryChip = event.target.closest(".category-chip");
  if (categoryChip) { pickerCategoryName = categoryChip.dataset.category; drawMovePicker(); return; }
  const pickerRow = event.target.closest(".picker-row");
  if (pickerRow) {
    // A quick wiggle so you see the figure move before the sheet closes.
    pickerRow.querySelector("svg")?.removeAttribute("data-still");
    pickerRow.classList.add("is-picked");
    setTimeout(() => pickMove(pickerRow.dataset.pickName, pickerRow.dataset.pickMove), 260);
    return;
  }
  if (event.target.closest("[data-add-own-exercise]")) {
    const ownExerciseName = element("own-exercise-input").value.trim();
    if (!ownExerciseName) return;
    const isAlreadyKnown = [...MOVES.map((move) => move.name), ...(data.customExercises ?? [])]
      .some((knownName) => knownName.toLowerCase() === ownExerciseName.toLowerCase());
    if (!isAlreadyKnown) { data.customExercises.push(ownExerciseName); saveData(); }
    pickMove(ownExerciseName, findMoveIdForExercise(ownExerciseName));
  }
});

element("move-search-input").addEventListener("input", drawMovePicker);
