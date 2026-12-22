// The plan builder: one full screen to make or change a plan. Nothing is saved until you tap Save.
//   Week grid      drag a workout from the tray onto a day, drag it to another day, or tap a day to add.
//                  "Every week" changes the plan that repeats; "Only this week" gives that week its own version.
//   Workout list   just the workouts, in any order. Drag to put your favorites first.
// How plans are stored is explained in plan-schedule.js.
import { data, saveData, newId, getTrainingLook } from "./store.js";
import { buildIconSvg } from "./icons.js";
import { getMondayOfThisCentralWeek, addDaysToDate, getTodayCentralDate } from "./dates.js";
import { makeEmptyPlan } from "./plan-schedule.js";
import { PLAN_TEMPLATES } from "./plan-templates.js";
import { openActionMenu } from "./action-menu.js";
import { deleteWithUndo } from "./trash.js";
import { showToast } from "./undo-toast.js";
import { buzz } from "./haptics.js";
import { buildSoftFigureHtml } from "./session-list.js";
import { redrawCurrentTab, getMoveIdForSavedWorkout, describeSavedWorkoutSize } from "./app.js";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKS_AHEAD = 8;
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const sheet = document.getElementById("plan-sheet");
const sheetBody = document.getElementById("plan-sheet-body");

// draft: { layout, days, weekVersions, listIds, newWorkouts } — a copy of the plan, plus workouts a template brings along.
let draft = null;
let shownMonday = null;
let isOnlyThisWeek = false;    // the "Only this week" switch for the week on screen
let pickedTrayId = null;       // a tray workout you tapped: the next days you tap get it


// ============================================================
// Open, save, close
// ============================================================

export function openPlanBuilder({ layout = null, mondayDate = getMondayOfThisCentralWeek(), showTemplates = false } = {}) {
  const plan = structuredClone(data.plan ?? makeEmptyPlan());
  draft = { layout: layout ?? plan.layout ?? "week", days: {}, weekVersions: plan.weekVersions ?? {}, listIds: plan.listIds ?? [], newWorkouts: [] };
  for (const dayOfWeek of Object.keys(plan.days ?? {})) draft.days[dayOfWeek] = [].concat(plan.days[dayOfWeek]);
  pickedTrayId = null;
  showWeek(mondayDate);
  sheet.hidden = false;
  sheet.scrollTop = 0;
  if (showTemplates) openTemplateMenu();
}

function closePlanBuilder() {
  sheet.hidden = true;
  draft = null;
}

function savePlan() {
  const planBefore = structuredClone(data.plan);
  const usedIds = new Set([...Object.values(draft.days), ...Object.values(draft.weekVersions).flatMap(Object.values), draft.listIds].flat());
  const addedWorkouts = draft.newWorkouts.filter((savedWorkout) => usedIds.has(savedWorkout.id));
  data.savedWorkouts.push(...addedWorkouts);
  data.plan = { ...(data.plan ?? makeEmptyPlan()), layout: draft.layout, days: draft.days, weekVersions: draft.weekVersions, listIds: draft.listIds };
  saveData();
  closePlanBuilder();
  redrawCurrentTab();
  showToast("Plan saved", { onTap: () => {
    data.plan = planBefore;
    data.savedWorkouts = data.savedWorkouts.filter((savedWorkout) => !addedWorkouts.includes(savedWorkout));
    saveData();
    redrawCurrentTab();
  } });
}


// ============================================================
// Changing the draft
// ============================================================

const getAllWorkouts = () => [...data.savedWorkouts, ...draft.newWorkouts];
const findWorkout = (savedWorkoutId) => getAllWorkouts().find((savedWorkout) => savedWorkout.id === savedWorkoutId);
const isThisWeek = () => shownMonday === getMondayOfThisCentralWeek();

// Another week starts on "Only this week", so building next week never changes this one by surprise.
function showWeek(mondayDate) {
  shownMonday = mondayDate;
  isOnlyThisWeek = Boolean(draft.weekVersions[mondayDate]) || !isThisWeek();
  drawPlanBuilder();
}

function getShownDays() {
  return draft.weekVersions[shownMonday] ?? draft.days;
}

function getDaysToChange() {
  if (isOnlyThisWeek) draft.weekVersions[shownMonday] ??= structuredClone(draft.days);
  return getShownDays();
}

const getDayIds = (dayOfWeek) => [].concat(getShownDays()[dayOfWeek] ?? []);

function setDayIds(dayOfWeek, savedWorkoutIds) {
  const days = getDaysToChange();
  if (savedWorkoutIds.length) days[dayOfWeek] = savedWorkoutIds;
  else delete days[dayOfWeek];
}

// A spot is { dayOfWeek, index } on the grid or { listIndex } on the list. No index = at the end.
function takeFromSpot({ dayOfWeek, index, listIndex }) {
  if (listIndex != null) return draft.listIds.splice(listIndex, 1)[0];
  const dayIds = getDayIds(dayOfWeek);
  const [takenId] = dayIds.splice(index, 1);
  setDayIds(dayOfWeek, dayIds);
  return takenId;
}

function putInSpot(savedWorkoutId, { dayOfWeek = null, index = null, listIndex = null }) {
  if (dayOfWeek == null) {
    draft.listIds.splice(listIndex ?? draft.listIds.length, 0, savedWorkoutId);
    return;
  }
  const dayIds = getDayIds(dayOfWeek);
  dayIds.splice(index ?? dayIds.length, 0, savedWorkoutId);
  setDayIds(dayOfWeek, dayIds);
}

function switchToEveryWeek() {
  const ownVersion = draft.weekVersions[shownMonday];
  const finish = () => { delete draft.weekVersions[shownMonday]; isOnlyThisWeek = false; drawPlanBuilder(); };
  if (!ownVersion || JSON.stringify(ownVersion) === JSON.stringify(draft.days)) { finish(); return; }
  openActionMenu("This week has its own version", [
    { id: "use", label: "Use it every week", run: () => { draft.days = ownVersion; finish(); } },
    { id: "back", label: "Go back to the usual week", run: finish },
  ]);
}

// The list and the grid keep separate workouts, but the first switch carries them over so you don't start blank.
function switchLayout(layout) {
  if (layout === "list" && !draft.listIds.length) draft.listIds = [1, 2, 3, 4, 5, 6, 7].flatMap(getDayIds);
  draft.layout = layout;
  drawPlanBuilder();
}

function useTemplate(template) {
  const idsByName = {};
  for (const workout of template.workouts) {
    const existing = getAllWorkouts().find((savedWorkout) => savedWorkout.name.toLowerCase() === workout.name.toLowerCase() && savedWorkout.activityTypeId === workout.activityTypeId);
    if (existing) { idsByName[workout.name] = existing.id; continue; }
    const newWorkout = { id: newId(), ...structuredClone(workout) };
    draft.newWorkouts.push(newWorkout);
    idsByName[workout.name] = newWorkout.id;
  }
  if (draft.layout === "list") {
    draft.listIds = Object.values(template.days).flat().map((name) => idsByName[name]);
  } else {
    const days = getDaysToChange();
    for (const dayOfWeek of Object.keys(days)) delete days[dayOfWeek];
    for (const [dayOfWeek, names] of Object.entries(template.days)) days[dayOfWeek] = names.map((name) => idsByName[name]);
  }
  drawPlanBuilder();
}

function openTemplateMenu() {
  openActionMenu("Start from a template", PLAN_TEMPLATES.map((template) => ({
    id: template.id, icon: "template", label: `${template.name} · ${template.detail}`, run: () => useTemplate(template),
  })));
}


// ============================================================
// Drawing
// ============================================================

function describeShownWeek() {
  const formatShort = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const name = isThisWeek() ? "This week" : shownMonday === addDaysToDate(getMondayOfThisCentralWeek(), 7) ? "Next week" : `Week of ${formatShort(shownMonday)}`;
  return { name, dates: `${formatShort(shownMonday)} – ${formatShort(addDaysToDate(shownMonday, 6))}` };
}

function buildChipHtml(savedWorkoutId, spotAttributes) {
  const savedWorkout = findWorkout(savedWorkoutId);
  if (!savedWorkout) return "";
  const { color } = getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name);
  return `
    <button type="button" class="plan-chip ${spotAttributes.includes("data-tray") && savedWorkoutId === pickedTrayId ? "is-picked" : ""}" style="--type-color:${color}" data-chip="${savedWorkoutId}" ${spotAttributes}>
      ${buildSoftFigureHtml(getMoveIdForSavedWorkout(savedWorkout), color)}<span>${escapeHtml(savedWorkout.name)}</span>
    </button>`;
}

function buildGridHtml() {
  const { name, dates } = describeShownWeek();
  const lastMonday = addDaysToDate(getMondayOfThisCentralWeek(), 7 * WEEKS_AHEAD);
  const weekButton = (days, label, isOff) => `<button type="button" class="week-nav-arrow" data-builder-action="show-week" data-monday="${addDaysToDate(shownMonday, days)}" ${isOff ? "disabled" : ""} aria-label="${label}">${days < 0 ? "‹" : "›"}</button>`;
  return `
    <div class="week-nav">
      ${weekButton(-7, "Week before", isThisWeek())}
      <div class="week-nav-title"><h2 class="display-title">${name}</h2><small>${dates}</small></div>
      ${weekButton(7, "Week after", shownMonday >= lastMonday)}
    </div>
    <div class="segmented">
      <button type="button" class="${isOnlyThisWeek ? "" : "selected"}" data-builder-action="every-week">Every week</button>
      <button type="button" class="${isOnlyThisWeek ? "selected" : ""}" data-builder-action="only-this-week">Only this week</button>
    </div>
    <div class="plan-grid">
      ${DAY_NAMES.map((dayName, dayIndex) => {
        const dayIds = getDayIds(dayIndex + 1);
        const isToday = addDaysToDate(shownMonday, dayIndex) === getTodayCentralDate();
        return `
          <div class="plan-grid-day ${isToday ? "is-today" : ""}" data-drop-day="${dayIndex + 1}">
            <button type="button" class="plan-grid-name" data-builder-action="tap-day" data-day="${dayIndex + 1}" aria-label="${dayName}">${dayName.slice(0, 3)}</button>
            <div class="plan-grid-chips">
              ${dayIds.map((savedWorkoutId, index) => buildChipHtml(savedWorkoutId, `data-day="${dayIndex + 1}" data-index="${index}"`)).join("")}
              ${dayIds.length ? "" : `<span class="plan-grid-rest">Rest</span>`}
            </div>
            <button type="button" class="plan-grid-add" data-builder-action="tap-day" data-day="${dayIndex + 1}" aria-label="Add to ${dayName}">+</button>
          </div>`;
      }).join("")}
    </div>`;
}

function buildListHtml() {
  return `
    <p class="builder-hint">Do these in any order, any day. The checks start over every Monday.</p>
    <div class="plan-list" data-drop-list>
      ${draft.listIds.map((savedWorkoutId, listIndex) => {
        const savedWorkout = findWorkout(savedWorkoutId);
        if (!savedWorkout) return "";
        const { color } = getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name);
        return `
          <div class="plan-list-row" style="--type-color:${color}" data-chip="${savedWorkoutId}" data-list-index="${listIndex}">
            <svg class="grip-dots" viewBox="0 0 10 16" aria-hidden="true"><circle cx="2" cy="2" r="1.6"/><circle cx="8" cy="2" r="1.6"/><circle cx="2" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="2" cy="14" r="1.6"/><circle cx="8" cy="14" r="1.6"/></svg>
            ${buildSoftFigureHtml(getMoveIdForSavedWorkout(savedWorkout), color)}
            <span class="session-row-text"><strong>${escapeHtml(savedWorkout.name)}</strong><small>${escapeHtml(describeSavedWorkoutSize(savedWorkout))}</small></span>
            <button type="button" class="icon-button" data-builder-action="remove-from-list" data-list-index="${listIndex}" aria-label="Take off the list">${buildIconSvg("trash")}</button>
          </div>`;
      }).join("")}
      ${draft.listIds.length ? "" : `<p class="plan-list-empty">Tap a workout below to add it</p>`}
    </div>`;
}

function drawPlanBuilder() {
  const trayScroll = sheetBody.querySelector(".plan-tray-chips")?.scrollLeft ?? 0;
  const isList = draft.layout === "list";
  const trayWorkouts = getAllWorkouts().sort((a, b) => a.name.localeCompare(b.name));
  const hintText = pickedTrayId ? `Tap the days for ${findWorkout(pickedTrayId)?.name}` : isList ? "Tap to add" : "Drag onto a day, or tap it and then tap days";
  sheetBody.innerHTML = `
    <div class="segmented layout-choice">
      <button type="button" class="${isList ? "" : "selected"}" data-builder-action="layout" data-layout="week">Week grid</button>
      <button type="button" class="${isList ? "selected" : ""}" data-builder-action="layout" data-layout="list">Workout list</button>
    </div>
    ${isList ? buildListHtml() : buildGridHtml()}
    <div class="session-sheet-links">
      ${!isList && !isThisWeekLast() ? `<button type="button" class="quiet-button accent" data-builder-action="copy-forward">Copy to the week after</button>` : ""}
      <button type="button" class="quiet-button accent" data-builder-action="templates">Templates</button>
      ${data.plan ? `<button type="button" class="quiet-button danger" data-builder-action="delete-plan">Delete plan</button>` : ""}
    </div>
    <div class="popup-bar">
      ${trayWorkouts.length ? `
        <small>${escapeHtml(hintText)}</small>
        <div class="plan-tray-chips">${trayWorkouts.map((savedWorkout) => buildChipHtml(savedWorkout.id, "data-tray")).join("")}</div>` : `<small>No workouts yet. Start from a template, or build one on the Workouts tab.</small>`}
      <button type="button" class="primary-button" data-builder-action="save">Save plan</button>
    </div>`;
  if (sheetBody.querySelector(".plan-tray-chips")) sheetBody.querySelector(".plan-tray-chips").scrollLeft = trayScroll;
}

const isThisWeekLast = () => shownMonday >= addDaysToDate(getMondayOfThisCentralWeek(), 7 * WEEKS_AHEAD);


// ============================================================
// Taps
// ============================================================

function openDayMenu(dayOfWeek) {
  const dayIds = getDayIds(dayOfWeek);
  openActionMenu(DAY_NAMES[dayOfWeek - 1], [
    ...(dayIds.length ? [{ id: "rest", label: "Make it a rest day", icon: "delete", run: () => { setDayIds(dayOfWeek, []); drawPlanBuilder(); } }] : []),
    ...getAllWorkouts().sort((a, b) => a.name.localeCompare(b.name)).map((savedWorkout) => ({
      id: savedWorkout.id, label: `+ ${savedWorkout.name}`, run: () => { putInSpot(savedWorkout.id, { dayOfWeek }); drawPlanBuilder(); },
    })),
  ]);
}

function openChipMenu(chip) {
  const spot = { dayOfWeek: Number(chip.dataset.day), index: Number(chip.dataset.index) };
  const savedWorkoutId = chip.dataset.chip;
  openActionMenu(findWorkout(savedWorkoutId).name, [
    { id: "move", label: "Move to another day", run: () => openActionMenu("Move to", DAY_NAMES.map((dayName, dayIndex) => ({
      id: `day-${dayIndex + 1}`, label: dayName, isPicked: dayIndex + 1 === spot.dayOfWeek,
      run: () => { putInSpot(takeFromSpot(spot), { dayOfWeek: dayIndex + 1 }); drawPlanBuilder(); },
    }))) },
    { id: "duplicate", label: "Do it another day too", run: () => { pickedTrayId = savedWorkoutId; drawPlanBuilder(); } },
    { id: "delete", label: `Take off ${DAY_NAMES[spot.dayOfWeek - 1]}`, isDanger: true, run: () => { takeFromSpot(spot); drawPlanBuilder(); } },
  ]);
}

function tapChip(chip) {
  if (chip.dataset.listIndex != null) return; // list rows only drag; the trash can takes them off
  if (chip.dataset.day) { openChipMenu(chip); return; }
  if (draft.layout === "list") putInSpot(chip.dataset.chip, {});
  else pickedTrayId = pickedTrayId === chip.dataset.chip ? null : chip.dataset.chip;
  buzz();
  drawPlanBuilder();
}

sheet.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-builder-action]");
  if (!actionButton) {
    const chip = event.target.closest("[data-chip]");
    const isDayTap = event.target.closest("[data-drop-day]");
    if (chip) tapChip(chip);
    else if (isDayTap && pickedTrayId) { putInSpot(pickedTrayId, { dayOfWeek: Number(isDayTap.dataset.dropDay) }); buzz(); drawPlanBuilder(); }
    return;
  }
  const { builderAction, day, listIndex } = actionButton.dataset;
  if (builderAction === "cancel") closePlanBuilder();
  if (builderAction === "save") savePlan();
  if (builderAction === "layout") switchLayout(actionButton.dataset.layout);
  if (builderAction === "show-week") showWeek(actionButton.dataset.monday);
  if (builderAction === "every-week") switchToEveryWeek();
  if (builderAction === "only-this-week") { isOnlyThisWeek = true; getDaysToChange(); drawPlanBuilder(); }
  if (builderAction === "templates") openTemplateMenu();
  if (builderAction === "delete-plan") { closePlanBuilder(); deleteWithUndo("plan"); }
  if (builderAction === "remove-from-list") { takeFromSpot({ listIndex: Number(listIndex) }); drawPlanBuilder(); }
  if (builderAction === "copy-forward") {
    const nextMonday = addDaysToDate(shownMonday, 7);
    draft.weekVersions[nextMonday] = structuredClone(getShownDays());
    showWeek(nextMonday);
  }
  if (builderAction === "tap-day") {
    if (!pickedTrayId) { openDayMenu(Number(day)); return; }
    putInSpot(pickedTrayId, { dayOfWeek: Number(day) });
    buzz();
    drawPlanBuilder();
  }
});


// ============================================================
// Dragging a chip or a list row
// ============================================================
// A see-through copy follows your finger; the day (or the gap in the list) under it lights up.
// In the tray, sideways scrolls the tray and up picks the workout up.

const MOVEMENT_BEFORE_DRAG = 8; // pixels
let drag = null;                // { chip, pointerId, startX, startY, ghost, target }

sheet.addEventListener("pointerdown", (event) => {
  const chip = event.target.closest("[data-chip]");
  if (!chip || event.target.closest(".icon-button") || !event.isPrimary) return;
  drag = { chip, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, ghost: null, target: null };
});

function startDragging() {
  const box = drag.chip.getBoundingClientRect();
  drag.ghost = drag.chip.cloneNode(true);
  drag.ghost.classList.add("drag-ghost");
  drag.ghost.style.cssText += `;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  document.body.append(drag.ghost);
  drag.chip.classList.add("is-lifted");
  drag.chip.setPointerCapture(drag.pointerId);
  buzz(12);
}

// What is under the finger: a day, or a place in the list.
function findDropTarget(x, y) {
  const elementBelow = document.elementFromPoint(x, y);
  const dayRow = elementBelow?.closest("[data-drop-day]");
  if (dayRow) return { element: dayRow, spot: { dayOfWeek: Number(dayRow.dataset.dropDay) } };
  const list = elementBelow?.closest("[data-drop-list]");
  if (!list) return null;
  const rows = [...list.querySelectorAll(".plan-list-row")];
  const rowBelow = rows.find((row) => y < row.getBoundingClientRect().top + row.offsetHeight / 2);
  return { element: rowBelow ?? list, spot: { listIndex: rowBelow ? Number(rowBelow.dataset.listIndex) : draft.listIds.length } };
}

sheet.addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const movedX = event.clientX - drag.startX;
  const movedY = event.clientY - drag.startY;
  if (!drag.ghost) {
    if (Math.hypot(movedX, movedY) < MOVEMENT_BEFORE_DRAG) return;
    startDragging();
  }
  drag.ghost.style.transform = `translate3d(${movedX}px, ${movedY}px, 0) scale(1.05)`;
  const target = findDropTarget(event.clientX, event.clientY);
  if (target?.element !== drag.target?.element) {
    drag.target?.element.classList.remove("is-drop-target");
    target?.element.classList.add("is-drop-target");
    if (target) buzz(5);
  }
  drag.target = target;
});

function finishDragging(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { chip, ghost, target } = drag;
  drag = null;
  if (!ghost) return;
  ghost.remove();
  chip.classList.remove("is-lifted");
  target?.element.classList.remove("is-drop-target");
  sheet.addEventListener("click", ignoreClick, { capture: true, once: true });
  setTimeout(() => sheet.removeEventListener("click", ignoreClick, { capture: true }), 50);
  if (event.type === "pointercancel" || !target) return;
  dropChip(chip, target.spot);
  drawPlanBuilder();
}

function ignoreClick(event) {
  event.stopPropagation();
  event.preventDefault();
}

function dropChip(chip, spot) {
  const { chip: savedWorkoutId, day, index, listIndex } = chip.dataset;
  if (listIndex != null) {
    const fromIndex = Number(listIndex);
    takeFromSpot({ listIndex: fromIndex });
    putInSpot(savedWorkoutId, { listIndex: spot.listIndex > fromIndex ? spot.listIndex - 1 : spot.listIndex });
    return;
  }
  if (day) takeFromSpot({ dayOfWeek: Number(day), index: Number(index) });
  putInSpot(savedWorkoutId, spot);
}

sheet.addEventListener("pointerup", finishDragging);
sheet.addEventListener("pointercancel", finishDragging);
