// The move picker: every move in a list with its stick figure, narrowed by search and the filter sheet.
// Used to pick an exercise in a workout and to pick the lift for a goal. The Exercises tab uses the same filter sheet.
import { data, saveData } from "./store.js";
import { buildIconSvg } from "./icons.js";
import { MOVES, findMove, buildFigureSvg, findMoveIdForExercise } from "./figures.js";
import { listLastTimeSets, describeLastTime } from "./lift-hints.js";
import { buzz } from "./haptics.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const element = (id) => document.getElementById(id);

// ---------- Filters ----------
// A filter is a few lists of picked chips. Inside one list any chip can match; every list that has picks must match.
// An empty list means "everything".

// Each main muscle group holds detailed muscles. A detailed muscle matches a move when one of its tags
// is in the move's muscle list (lowercase, with any "(...)" note dropped, so "Calves (soleus)" counts as "calves").
// Tapping a group picks all of its muscles; tapping one muscle picks just that one.
export const MUSCLE_GROUPS = [
  { name: "Arms", muscles: [
    { name: "Biceps", tags: ["biceps"] },
    { name: "Triceps", tags: ["triceps"] },
    { name: "Forearms", tags: ["forearms", "grip"] },
  ] },
  { name: "Chest", muscles: [
    { name: "Upper chest", tags: ["upper chest"] },
    { name: "Mid chest", tags: ["chest", "inner chest"] },
    { name: "Lower chest", tags: ["lower chest"] },
  ] },
  { name: "Back", muscles: [
    { name: "Lats", tags: ["lats"] },
    { name: "Upper back", tags: ["upper back", "mid-back"] },
    { name: "Traps", tags: ["traps", "lower traps"] },
    { name: "Lower back", tags: ["lower back", "spine"] },
  ] },
  { name: "Shoulders", muscles: [
    { name: "Front delts", tags: ["front shoulders"] },
    { name: "Side delts", tags: ["side shoulders"] },
    { name: "Rear delts", tags: ["rear shoulders", "rear shoulder", "rotator cuff"] },
  ] },
  { name: "Core", muscles: [
    { name: "Abs", tags: ["abs", "lower abs", "core", "whole core"] },
    { name: "Obliques", tags: ["obliques"] },
    { name: "Deep core", tags: ["deep core"] },
  ] },
  { name: "Legs", muscles: [
    { name: "Quads", tags: ["quads", "knees"] },
    { name: "Hamstrings", tags: ["hamstrings"] },
    { name: "Glutes", tags: ["glutes", "outer glutes"] },
    { name: "Hips", tags: ["hips", "hip flexors", "outer hip", "hip stabilizers"] },
    { name: "Inner thighs", tags: ["inner thighs"] },
    { name: "Calves", tags: ["calves"] },
    { name: "Shins", tags: ["shins"] },
    { name: "Feet & ankles", tags: ["feet", "ankles", "achilles", "big toe"] },
  ] },
  { name: "Full body", muscles: [
    { name: "Full body", tags: ["whole body"] },
  ] },
];
const ALL_DETAILED_MUSCLES = MUSCLE_GROUPS.flatMap((muscleGroup) => muscleGroup.muscles);

// Chip name shown → the move group it picks.
export const TYPE_FILTERS = [
  { name: "Strength", group: "Strength" },
  { name: "Core", group: "Core" },
  { name: "Cardio", group: "Cardio" },
  { name: "Warm-up", group: "Warm-up" },
  { name: "Mobility", group: "Mobility" },
  { name: "Stretch", group: "Stretches" },
];

export function makeEmptyFilters() {
  return { types: [], muscles: [], equipment: [], favoritesOnly: false, mineOnly: false };
}

// A whole picked muscle group counts as one filter, not one per muscle.
function countPickedMuscleChips(pickedMuscleNames) {
  return MUSCLE_GROUPS.reduce((chipCount, muscleGroup) => {
    const pickedInGroup = muscleGroup.muscles.filter((muscle) => pickedMuscleNames.includes(muscle.name)).length;
    return chipCount + (pickedInGroup === muscleGroup.muscles.length ? 1 : pickedInGroup);
  }, 0);
}

export function countActiveFilters(filters) {
  return filters.types.length + countPickedMuscleChips(filters.muscles) + filters.equipment.length
    + (filters.favoritesOnly ? 1 : 0) + (filters.mineOnly ? 1 : 0);
}

export function isFavoriteMove(moveId) {
  return (data.favoriteMoveIds ?? []).includes(moveId);
}

function listMoveMuscleTags(move) {
  return move.muscles.toLowerCase().split(",").map((muscleText) => muscleText.replace(/\(.*?\)/g, "").trim());
}

function doesMoveWorkMuscle(move, detailedMuscleName) {
  const detailedMuscle = ALL_DETAILED_MUSCLES.find((eachMuscle) => eachMuscle.name === detailedMuscleName);
  const moveMuscleTags = listMoveMuscleTags(move);
  return (detailedMuscle?.tags ?? []).some((tag) => moveMuscleTags.includes(tag));
}

// The filter names a move falls under, so search finds "legs" or "delts" too: ["Legs", "Quads", "Glutes"].
function listMuscleFilterNames(move) {
  return MUSCLE_GROUPS.flatMap((muscleGroup) => {
    const workedMuscleNames = muscleGroup.muscles.filter((muscle) => doesMoveWorkMuscle(move, muscle.name)).map((muscle) => muscle.name);
    return workedMuscleNames.length ? [muscleGroup.name, ...workedMuscleNames] : [];
  });
}

export function doesMovePassFilters(move, filters) {
  if (filters.mineOnly) return false; // "Mine" shows only exercises you added yourself
  if (filters.favoritesOnly && !isFavoriteMove(move.id)) return false;
  if (filters.types.length && !filters.types.some((typeName) => TYPE_FILTERS.find((type) => type.name === typeName)?.group === move.group)) return false;
  if (filters.muscles.length && !filters.muscles.some((muscleName) => doesMoveWorkMuscle(move, muscleName))) return false;
  if (filters.equipment.length && !filters.equipment.includes(describeMoveEquipment(move))) return false;
  return true;
}

// Your own exercises show with no filters on, or with only "Mine" on.
export function shouldShowCustomExercises(filters) {
  return countActiveFilters(filters) === (filters.mineOnly ? 1 : 0);
}

// The funnel button to the right of a search box. A badge shows how many filters are on.
export function buildFilterButtonHtml(filters, extraButtonAttributes = "") {
  const activeFilterCount = countActiveFilters(filters);
  return `<button type="button" class="filter-button ${activeFilterCount ? "is-active" : ""}" aria-label="Filter" ${extraButtonAttributes}>
    <svg viewBox="0 0 24 24"><path d="M4 7h16M7 12h10M10 17h4"/></svg>
    ${activeFilterCount ? `<span class="filter-badge">${activeFilterCount}</span>` : ""}
  </button>`;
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

// A name for a list of moves by what they mostly train: "Legs", "Chest & Shoulders", "Full Body".
// Each move counts for the first muscle it lists.
export function nameMainMuscles(moves) {
  const moveCountByGroup = new Map();
  for (const move of moves) {
    const firstTag = listMoveMuscleTags(move)[0];
    const groupName = MUSCLE_GROUPS.find((muscleGroup) => muscleGroup.muscles.some((muscle) => muscle.tags.includes(firstTag)))?.name ?? "Full body";
    moveCountByGroup.set(groupName, (moveCountByGroup.get(groupName) ?? 0) + 1);
  }
  const groupNames = [...moveCountByGroup.entries()].sort((first, second) => second[1] - first[1]).map(([groupName]) => groupName);
  return groupNames.length > 2 || groupNames.includes("Full body") ? "Full Body" : groupNames.join(" & ");
}

// Short words people type for equipment.
const SEARCH_SHORTHAND = { db: "dumbbell", bb: "barbell", kb: "kettlebell", bw: "bodyweight", rdl: "romanian", ohp: "overhead", pec: "chest", tib: "tibialis" };

// Every typed word has to show up in the move's name, muscles, group, equipment or match words.
// "db fly" finds Dumbbell fly; "smith" finds every Smith machine move; "calves" finds every calf move.
export function doesMoveMatchSearch(move, searchText) {
  const searchWords = String(searchText ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (searchWords.length === 0) return true;
  const moveText = [move.name, move.muscles, ...listMuscleFilterNames(move), move.group, describeMoveEquipment(move), ...move.matchWords].join(" ").toLowerCase();
  return searchWords.every((searchWord) => moveText.includes(searchWord) || moveText.includes(SEARCH_SHORTHAND[searchWord] ?? "\u0000"));
}

// ---------- The picker sheet ----------

let pickerFilters = makeEmptyFilters();
let whenMovePicked = null; // called with { name, moveId }
let pickerOptions = {};
let pickedCount = 0;       // with isMultiPick: how many you've added so far
const RECENT_EXERCISES_SHOWN = 8;
const ALTERNATIVES_SHOWN = 15;

// onPick gets { name, moveId }. The picker closes itself after a pick, unless isMultiPick (then each tap adds one more).
// alternativesTo: an exercise name; the list starts with moves that work the same muscles.
// whenClosed runs once the picker is gone, whether or not anything was picked.
export function openMovePicker(onPick, { title = "Pick an exercise", isMultiPick = false, alternativesTo = null, whenClosed = null } = {}) {
  whenMovePicked = onPick;
  pickerOptions = { isMultiPick, alternativesTo, whenClosed };
  pickedCount = 0;
  element("move-picker-title").textContent = title;
  element("move-picker-done").hidden = !isMultiPick;
  element("move-picker-done").textContent = "Done";
  pickerFilters = makeEmptyFilters();
  element("move-search-input").value = "";
  drawMovePicker();
  element("move-picker").hidden = false;
  element("move-picker-list").scrollTop = 0;
}

function closeMovePicker() {
  element("move-picker").hidden = true;
  element("move-picker-list").innerHTML = "";
  whenMovePicked = null;
  pickerOptions.whenClosed?.();
}

function drawMovePicker() {
  element("move-picker-filter-slot").innerHTML = buildFilterButtonHtml(pickerFilters, "data-open-picker-filter");
  const searchText = element("move-search-input").value.trim().toLowerCase();
  const matchesSearch = (text) => !searchText || text.toLowerCase().includes(searchText);

  // The last time you did each exercise is its line of text: "Last 3 × 8 · 155 lb".
  const lastSets = listLastTimeSets();
  const buildRowHtml = (exerciseName, moveId, subtitle) => {
    const lastTimeText = lastSets.has(exerciseName) ? describeLastTime(lastSets.get(exerciseName)) : "";
    return buildPickerRowHtml(exerciseName, moveId, lastTimeText ? `Last ${lastTimeText}` : subtitle);
  };
  const buildSectionHtml = (label, rowsHtml) => (rowsHtml ? `<p class="picker-section">${label}</p>${rowsHtml}` : "");
  const isBrowsing = !searchText && countActiveFilters(pickerFilters) === 0;
  let topRowsHtml = "";
  if (isBrowsing && pickerOptions.alternativesTo) {
    topRowsHtml = buildSectionHtml("Works the same muscles", listAlternatives(pickerOptions.alternativesTo).map((move) => buildRowHtml(move.name, move.id, move.muscles)).join(""));
  } else if (isBrowsing) {
    topRowsHtml = buildSectionHtml("Recent", [...lastSets.keys()].slice(0, RECENT_EXERCISES_SHOWN).map((name) => buildRowHtml(name, findMoveIdForExercise(name), "")).join(""));
  }

  const customExerciseNames = (data.customExercises ?? []).filter(matchesSearch);
  const showCustom = shouldShowCustomExercises(pickerFilters);
  const customRowsHtml = showCustom ? customExerciseNames.map((exerciseName) =>
    buildRowHtml(exerciseName, findMoveIdForExercise(exerciseName), "Mine")).join("") : "";

  const moveRowsHtml = MOVES
    .filter((move) => doesMovePassFilters(move, pickerFilters) && doesMoveMatchSearch(move, searchText))
    .map((move) => buildRowHtml(move.name, move.id, move.muscles)).join("");

  element("move-picker-list").innerHTML = `
    ${topRowsHtml}
    ${topRowsHtml ? buildSectionHtml("All exercises", customRowsHtml + moveRowsHtml) : customRowsHtml + moveRowsHtml}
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
      <span class="picker-plus">${buildIconSvg("plus")}</span>
    </button>`;
}

// Moves that work the same muscles, most muscles in common first.
function listAlternatives(exerciseName) {
  const oldMove = findMove(findMoveIdForExercise(exerciseName));
  const oldMuscles = listMoveMuscleTags(oldMove);
  const countSharedMuscles = (move) => listMoveMuscleTags(move).filter((muscle) => oldMuscles.includes(muscle)).length;
  return MOVES
    .filter((move) => move !== oldMove && move.name !== exerciseName && move.group === oldMove.group && countSharedMuscles(move) > 0)
    .sort((first, second) => countSharedMuscles(second) - countSharedMuscles(first))
    .slice(0, ALTERNATIVES_SHOWN);
}

function pickMove(name, moveId) {
  if (pickerOptions.isMultiPick) {
    whenMovePicked({ name, moveId });
    pickedCount += 1;
    element("move-picker-done").textContent = `Done · ${pickedCount} added`;
    buzz();
    return;
  }
  const onPick = whenMovePicked;
  closeMovePicker();
  onPick?.({ name, moveId });
}

element("move-picker").addEventListener("click", (event) => {
  if (event.target === element("move-picker") || event.target.closest("[data-picker-close]")) { closeMovePicker(); return; }
  if (event.target.closest("[data-open-picker-filter]")) {
    const searchText = element("move-search-input").value.trim().toLowerCase();
    openFilterSheet({
      filters: pickerFilters,
      includeMine: (data.customExercises ?? []).length > 0,
      countResults: (draftFilters) => MOVES.filter((move) => doesMovePassFilters(move, draftFilters) && doesMoveMatchSearch(move, searchText)).length
        + (shouldShowCustomExercises(draftFilters) ? (data.customExercises ?? []).filter((name) => !searchText || name.toLowerCase().includes(searchText)).length : 0),
      onApply: (appliedFilters) => { pickerFilters = appliedFilters; drawMovePicker(); element("move-picker-list").scrollTop = 0; },
    });
    return;
  }
  const pickerRow = event.target.closest(".picker-row");
  if (pickerRow) {
    // A quick wiggle so you see the figure move before the sheet closes.
    pickerRow.querySelector("svg")?.removeAttribute("data-still");
    pickerRow.classList.add("is-picked");
    pickerRow.querySelector(".picker-plus").innerHTML = buildIconSvg("check");
    if (pickerOptions.isMultiPick) { pickMove(pickerRow.dataset.pickName, pickerRow.dataset.pickMove); return; }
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
    if (pickerOptions.isMultiPick) { element("move-search-input").value = ""; drawMovePicker(); }
  }
});

element("move-search-input").addEventListener("input", drawMovePicker);


// ---------- The filter sheet ----------
// Tap chips to narrow the list. Nothing changes until you tap the Show button, which counts the results live.

let filterSheetDraft = null;
let filterSheetOptions = null; // { filters, includeMine, countResults(draft), onApply(draft) }

// Equipment chips: every kind a move uses, most common first.
function listEquipmentNames() {
  const moveCountByEquipment = new Map();
  for (const move of MOVES) {
    const equipmentName = describeMoveEquipment(move);
    moveCountByEquipment.set(equipmentName, (moveCountByEquipment.get(equipmentName) ?? 0) + 1);
  }
  return [...moveCountByEquipment.entries()].sort((first, second) => second[1] - first[1]).map(([equipmentName]) => equipmentName);
}

export function openFilterSheet(options) {
  filterSheetOptions = options;
  filterSheetDraft = structuredClone(options.filters);
  drawFilterSheet();
  element("filter-sheet").hidden = false;
}

function closeFilterSheet() {
  element("filter-sheet").hidden = true;
  filterSheetOptions = null;
  filterSheetDraft = null;
}

function buildFilterChipHtml(listName, chipName, label = chipName) {
  const isPicked = filterSheetDraft[listName].includes(chipName);
  return `<button type="button" class="filter-chip ${isPicked ? "selected" : ""}" data-filter-list="${listName}" data-filter-chip="${escapeHtml(chipName)}">${escapeHtml(label)}</button>`;
}

// One muscle group: its main chip (all, some or none picked) and its detailed muscles beside it.
function buildMuscleGroupHtml(muscleGroup) {
  const pickedCount = muscleGroup.muscles.filter((muscle) => filterSheetDraft.muscles.includes(muscle.name)).length;
  const groupState = pickedCount === muscleGroup.muscles.length ? "selected" : pickedCount ? "partial" : "";
  const groupChipHtml = `<button type="button" class="filter-chip muscle-group-chip ${groupState}" data-muscle-group="${escapeHtml(muscleGroup.name)}">${escapeHtml(muscleGroup.name)}</button>`;
  const hasDetails = muscleGroup.muscles.length > 1;
  const detailChipsHtml = hasDetails ? muscleGroup.muscles.map((muscle) => buildFilterChipHtml("muscles", muscle.name)).join("") : "";
  return `<div class="filter-chips muscle-group-row">${groupChipHtml}${detailChipsHtml}</div>`;
}

function drawFilterSheet() {
  const draft = filterSheetDraft;
  const toggleTilesHtml = `
    <button type="button" class="filter-toggle ${draft.favoritesOnly ? "selected" : ""}" data-filter-toggle="favoritesOnly">
      <svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>Favorites</button>
    ${filterSheetOptions.includeMine ? `
    <button type="button" class="filter-toggle ${draft.mineOnly ? "selected" : ""}" data-filter-toggle="mineOnly">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5"/></svg>Mine</button>` : ""}`;
  element("filter-sheet-body").innerHTML = `
    <div class="filter-toggles">${toggleTilesHtml}</div>
    <h3 class="filter-section-title">Type</h3>
    <div class="filter-chips">${TYPE_FILTERS.map((type) => buildFilterChipHtml("types", type.name)).join("")}</div>
    <h3 class="filter-section-title">Muscle</h3>
    ${MUSCLE_GROUPS.map(buildMuscleGroupHtml).join("")}
    <h3 class="filter-section-title">Equipment</h3>
    <div class="filter-chips">${listEquipmentNames().map((equipmentName) => buildFilterChipHtml("equipment", equipmentName)).join("")}</div>`;
  const resultCount = filterSheetOptions.countResults(draft);
  const applyButton = element("filter-apply-button");
  applyButton.textContent = resultCount ? `Show ${resultCount}` : "No match";
  applyButton.disabled = resultCount === 0;
  element("filter-reset-button").disabled = countActiveFilters(draft) === 0;
}

element("filter-sheet").addEventListener("click", (event) => {
  if (event.target === element("filter-sheet") || event.target.closest("[data-filter-close]")) { closeFilterSheet(); return; }
  const chip = event.target.closest("[data-filter-chip]");
  if (chip) {
    const pickedList = filterSheetDraft[chip.dataset.filterList];
    const chipName = chip.dataset.filterChip;
    filterSheetDraft[chip.dataset.filterList] = pickedList.includes(chipName)
      ? pickedList.filter((eachName) => eachName !== chipName)
      : [...pickedList, chipName];
    drawFilterSheet();
    return;
  }
  const groupChip = event.target.closest("[data-muscle-group]");
  if (groupChip) {
    const groupMuscleNames = MUSCLE_GROUPS.find((muscleGroup) => muscleGroup.name === groupChip.dataset.muscleGroup).muscles.map((muscle) => muscle.name);
    const isWholeGroupPicked = groupMuscleNames.every((muscleName) => filterSheetDraft.muscles.includes(muscleName));
    const musclesOutsideGroup = filterSheetDraft.muscles.filter((muscleName) => !groupMuscleNames.includes(muscleName));
    filterSheetDraft.muscles = isWholeGroupPicked ? musclesOutsideGroup : [...musclesOutsideGroup, ...groupMuscleNames];
    drawFilterSheet();
    return;
  }
  const toggle = event.target.closest("[data-filter-toggle]");
  if (toggle) { filterSheetDraft[toggle.dataset.filterToggle] = !filterSheetDraft[toggle.dataset.filterToggle]; drawFilterSheet(); return; }
  if (event.target.closest("#filter-reset-button")) { filterSheetDraft = makeEmptyFilters(); drawFilterSheet(); return; }
  if (event.target.closest("#filter-apply-button")) {
    const onApply = filterSheetOptions.onApply;
    const appliedFilters = filterSheetDraft;
    closeFilterSheet();
    onApply(appliedFilters);
  }
});
