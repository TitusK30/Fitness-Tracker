// The plan builder: one full screen to make or change a plan. Nothing is saved until you tap Save.
//   Week grid      seven days. Tap a day to add to it, tap a workout to pick its days, hold one and drag it (plan-drag.js),
//                  swipe it left to take it off. The pills on top say what you are changing: every week, or just one week.
//   Workout list   just the workouts, in any order. Tap one to say how many times a week.
// How plans are stored is explained in plan-schedule.js.
import { data, saveData, newId, getTrainingLook } from "./store.js";
import { buildIconSvg, buildActionRowHtml } from "./icons.js";
import { getMondayOfThisCentralWeek, addDaysToDate, getTodayCentralDate } from "./dates.js";
import { makeEmptyPlan } from "./plan-schedule.js";
import { PLAN_TEMPLATES } from "./plan-templates.js";
import { openActionMenu } from "./action-menu.js";
import { openInfoSheet } from "./sheets.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { deleteWithUndo } from "./trash.js";
import { showToast, hideToast } from "./undo-toast.js";
import { buzz, HAPTIC_TAP_HTML } from "./haptics.js";
import { buildFigureSvg } from "./figures.js";
import { buildSoftFigureHtml, buildInfoRowHtml, buildBigNumbersHtml } from "./session-list.js";
import { buildWheelHtml, startWheels, makeSteps } from "./wheel-picker.js";
import { startPlanDrag, glide } from "./plan-drag.js";
import { openWorkoutBuilder } from "./workout-builder.js";
import { redrawCurrentTab, getMoveIdForSavedWorkout, describeSavedWorkoutSize } from "./app.js";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAYS = [1, 2, 3, 4, 5, 6, 7];
const LIST = "list";                     // where a workout sits is a day (1 = Monday) or LIST
const WEEKS_AHEAD = 8;
const WORKOUTS_BEFORE_SPORT_FILTER = 8;
const HAS_DRAGGED_KEY = "plan-builder-has-dragged"; // the "hold to move" tip goes away once you have
const SMOOTH = "cubic-bezier(0.22, 1, 0.36, 1)";

const element = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const sheet = element("plan-sheet");
const planBody = element("plan-body");
const infoSheet = element("info-sheet");
const infoBody = infoSheet.querySelector(".info-sheet-body");

// draft: { layout, days, weekVersions, listIds, newWorkouts } — a copy of the plan, plus workouts a template brings along.
let draft = null;
let draftWhenOpened = "";
let shownMonday = null;   // null = the plan that repeats every week; a Monday = only that week
let library = null;       // what the open "Workouts" popup is for: { day, swapSpot, sport }
let page = null;          // the open page of one workout: { workoutId, spot }, or of one day: { day, daysBefore }


// ============================================================
// Open, save, close
// ============================================================

export function openPlanBuilder({ layout = null, mondayDate = getMondayOfThisCentralWeek(), showTemplates = false } = {}) {
  const plan = structuredClone(data.plan ?? makeEmptyPlan());
  const keepKnown = (savedWorkoutIds) => [].concat(savedWorkoutIds ?? []).filter((id) => data.savedWorkouts.some((savedWorkout) => savedWorkout.id === id));
  const copyDays = (days) => Object.fromEntries(DAYS.map((day) => [day, keepKnown(days?.[day])]).filter(([, ids]) => ids.length));
  draft = {
    layout: layout ?? plan.layout ?? "week", days: copyDays(plan.days), listIds: keepKnown(plan.listIds), newWorkouts: [],
    weekVersions: Object.fromEntries(Object.entries(plan.weekVersions ?? {}).map(([monday, days]) => [monday, copyDays(days)])),
  };
  draftWhenOpened = JSON.stringify(draft);
  const isUsualWeek = mondayDate === getMondayOfThisCentralWeek() && !draft.weekVersions[mondayDate];
  shownMonday = isUsualWeek ? null : mondayDate;
  showSheet();
  if (showTemplates) openTemplates();
}

function showSheet() {
  hideToast();
  element("plan-sheet-title").textContent = data.plan ? "Your plan" : "New plan";
  planBody.innerHTML = "";
  sheet.hidden = false;
  sheet.scrollTop = 0;
  drawPlan({ isQuiet: true });
  floatIn(sheet.querySelectorAll(".plan-day, #plan-body > :not(.plan-days)"), 28);
}

// Closing never asks. If you had changed something, one tap brings it all back.
function closePlanBuilder() {
  if (sheet.hidden) return;
  sheet.hidden = true;
  hideToast();
  if (JSON.stringify(draft) === draftWhenOpened) return;
  const kept = { draft, draftWhenOpened, shownMonday };
  showToast("Not saved", { buttonLabel: "Keep building", onTap: () => { ({ draft, draftWhenOpened, shownMonday } = kept); showSheet(); } });
}

function savePlan() {
  const planBefore = structuredClone(data.plan);
  const usedIds = new Set([...Object.values(draft.days), ...Object.values(draft.weekVersions).flatMap(Object.values), draft.listIds].flat());
  const addedWorkouts = draft.newWorkouts.filter((savedWorkout) => usedIds.has(savedWorkout.id));
  data.savedWorkouts.push(...addedWorkouts);
  data.plan = { ...(data.plan ?? makeEmptyPlan()), layout: draft.layout, days: draft.days, weekVersions: draft.weekVersions, listIds: draft.listIds };
  saveData();
  buzz(12);
  sheet.hidden = true;
  redrawCurrentTab();
  showToast("Plan saved", { onTap: () => {
    data.plan = planBefore;
    data.savedWorkouts = data.savedWorkouts.filter((savedWorkout) => !addedWorkouts.includes(savedWorkout));
    saveData();
    redrawCurrentTab();
  } });
}


// ============================================================
// The draft
// ============================================================

const getAllWorkouts = () => [...data.savedWorkouts, ...draft.newWorkouts].sort((first, second) => first.name.localeCompare(second.name));
const findWorkout = (savedWorkoutId) => data.savedWorkouts.find(({ id }) => id === savedWorkoutId) ?? draft.newWorkouts.find(({ id }) => id === savedWorkoutId);
const getColor = (savedWorkout) => getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).color;
const isList = () => draft.layout === "list";
const isEmpty = () => (isList() ? !draft.listIds.length : ![draft.days, ...Object.values(draft.weekVersions)].some((days) => Object.values(days).flat().length));
const isSameWeek = (firstDays, secondDays) => DAYS.every((day) => (firstDays[day] ?? []).join() === (secondDays[day] ?? []).join());
const countTimesAWeek = (savedWorkoutId) => draft.listIds.filter((id) => id === savedWorkoutId).length;
const getShownDays = () => draft.weekVersions[shownMonday] ?? draft.days;

// The workouts on a day. On the list each workout shows once, however many times a week you do it.
const getIds = (day) => (day === LIST ? [...new Set(draft.listIds)] : [...(getShownDays()[day] ?? [])]);

function setIds(day, savedWorkoutIds) {
  if (day === LIST) {
    draft.listIds = savedWorkoutIds.flatMap((id) => Array(Math.max(countTimesAWeek(id), 1)).fill(id));
    return;
  }
  if (shownMonday) draft.weekVersions[shownMonday] ??= structuredClone(draft.days);
  const days = getShownDays();
  if (savedWorkoutIds.length) days[day] = savedWorkoutIds;
  else delete days[day];
  if (shownMonday && isSameWeek(days, draft.days)) delete draft.weekVersions[shownMonday]; // back to the usual week
}

const addTo = (day, savedWorkoutId, index = Infinity) => { const ids = getIds(day); ids.splice(index, 0, savedWorkoutId); setIds(day, ids); };
const takeFrom = (day, index) => setIds(day, getIds(day).filter((id, position) => position !== index));

// Every change goes through here. With a text, a bar offers Undo.
function changeDraft(makeTheChange, { undoText = "", isQuiet = false } = {}) {
  const draftBefore = structuredClone(draft);
  hideToast();
  makeTheChange();
  drawPlan({ isQuiet });
  if (undoText) showToast(undoText, { isOverSheet: true, onTap: () => { draft = draftBefore; drawPlan(); } });
}

function useTemplate(template) {
  changeDraft(() => {
    const idsByName = {};
    for (const workout of template.workouts) {
      const existing = getAllWorkouts().find((savedWorkout) => savedWorkout.name.toLowerCase() === workout.name.toLowerCase() && savedWorkout.activityTypeId === workout.activityTypeId);
      idsByName[workout.name] = existing?.id ?? newId();
      if (!existing) draft.newWorkouts.push({ id: idsByName[workout.name], ...structuredClone(workout) });
    }
    if (isList()) draft.listIds = Object.values(template.days).flat().map((name) => idsByName[name]);
    else for (const day of DAYS) setIds(day, (template.days[day] ?? []).map((name) => idsByName[name]));
  }, { undoText: template.name });
  sheet.scrollTo({ top: 0, behavior: isMotionReduced() ? "auto" : "smooth" });
}

// The list and the week keep separate workouts, but the first switch carries them over so you don't start blank.
function switchLayout(layout) {
  if (layout === draft.layout) return;
  changeDraft(() => {
    if (layout === "list" && !draft.listIds.length) draft.listIds = DAYS.flatMap(getIds);
    draft.layout = layout;
    if (layout === "week" && isEmpty()) {
      const { listIds } = draft;
      listIds.forEach((savedWorkoutId, index) => addTo(listIds.length > 7 ? (index % 7) + 1 : Math.floor((index * 7) / listIds.length) + 1, savedWorkoutId));
    }
  });
}


// ============================================================
// Drawing
// ============================================================

const formatShort = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

function describeWeek(mondayDate) {
  if (!mondayDate) return "Every week";
  const thisMonday = getMondayOfThisCentralWeek();
  if (mondayDate === thisMonday) return "This week";
  return mondayDate === addDaysToDate(thisMonday, 7) ? "Next week" : formatShort(mondayDate);
}

function describeTotal() {
  const workouts = (isList() ? draft.listIds : DAYS.flatMap(getIds)).map(findWorkout);
  const minutes = Math.round(workouts.reduce((total, savedWorkout) => total + (savedWorkout.targetDurationMinutes ?? 0), 0));
  const hoursText = [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)}h`, minutes % 60 && `${minutes % 60}m`].filter(Boolean).join(" ");
  return workouts.length ? [`${workouts.length} ${workouts.length === 1 ? "workout" : "workouts"}`, hoursText].filter(Boolean).join(" · ") : "";
}

function floatIn(parts, delayEach = 45) {
  if (isMotionReduced()) return;
  [...parts].forEach((part, index) => part.animate(
    [{ opacity: 0, transform: "translateY(16px) scale(0.97)" }, { opacity: 1, transform: "none" }],
    { duration: 420, delay: index * delayEach, easing: SMOOTH, fill: "backwards" },
  ));
}

// What was there glides to its new spot, and new workouts float in. isQuiet: everything is already where it should be.
function drawPlan({ isQuiet = false } = {}) {
  drawTop();
  const drawBody = () => { planBody.innerHTML = isList() ? buildListHtml() : buildWeekHtml(); };
  if (isQuiet) { drawBody(); return; }
  const namesBefore = glide(sheet, drawBody);
  floatIn([...planBody.querySelectorAll(".plan-line")].filter((line) => !namesBefore.has(line.dataset.glide)));
}

function drawTop() {
  element("plan-facts").innerHTML = `
    <button type="button" class="builder-fact" data-plan-tap="layout">${buildIconSvg(isList() ? "open" : "calendar")}${isList() ? "Workout list" : "Week grid"}${buildIconSvg("down")}</button>
    <span class="builder-set-count">${describeTotal()}</span>`;
  element("plan-save-button").hidden = !data.plan && isEmpty(); // nothing to save yet
  drawWeekPills();
}

function drawWeekPills() {
  const strip = element("plan-weeks");
  strip.hidden = isList() || (isEmpty() && !shownMonday); // a new plan starts with just the week
  const thisMonday = getMondayOfThisCentralWeek();
  const mondays = [null, ...makeSteps(0, WEEKS_AHEAD, 1).map((week) => addDaysToDate(thisMonday, 7 * week))];
  if (!strip.children.length || strip.dataset.first !== thisMonday) {
    strip.dataset.first = thisMonday;
    strip.innerHTML = mondays.map((monday) => `<button type="button" class="plan-week" data-plan-tap="show-week" data-monday="${monday ?? ""}">${describeWeek(monday)}<i></i></button>`).join("");
  }
  for (const pill of strip.children) {
    const monday = pill.dataset.monday || null;
    pill.classList.toggle("is-picked", monday === shownMonday);
    pill.setAttribute("aria-pressed", monday === shownMonday);
    pill.classList.toggle("is-different", Boolean(draft.weekVersions[monday]));
  }
  const picked = strip.querySelector(".is-picked");
  if (picked && !strip.hidden) strip.scrollTo({ left: picked.offsetLeft - (strip.clientWidth - picked.offsetWidth) / 2, behavior: isMotionReduced() ? "auto" : "smooth" });
}

function buildLineHtml(savedWorkoutId, { day, index = 0, name = "" } = {}) {
  const savedWorkout = findWorkout(savedWorkoutId);
  const times = day === LIST ? countTimesAWeek(savedWorkoutId) : 1;
  const detail = [times > 1 && `${times}× a week`, describeSavedWorkoutSize(savedWorkout)].filter(Boolean).join(" · ");
  return `
    <div class="session-row plan-line" data-row-id="planned:${name}" data-glide="${name}" data-workout="${savedWorkoutId}" data-index="${index}" style="--type-color:${getColor(savedWorkout)}">
      <button type="button" class="session-row-main" data-plan-tap="open-workout">
        ${buildSoftFigureHtml(getMoveIdForSavedWorkout(savedWorkout), getColor(savedWorkout))}
        <span class="session-row-text"><strong>${escapeHtml(savedWorkout.name)}</strong><small>${escapeHtml(detail)}</small></span>
      </button>
      ${day === LIST ? `<span class="line-grip" aria-hidden="true"><i></i><i></i></span>` : ""}
    </div>`;
}

// Each line is named after its day and workout ("3:abc:0"), so it is the same line after a redraw.
function buildLinesHtml(day) {
  const ids = getIds(day);
  return ids.map((savedWorkoutId, index) => {
    const timesBefore = ids.slice(0, index).filter((id) => id === savedWorkoutId).length;
    return buildLineHtml(savedWorkoutId, { day, index, name: `${day}:${savedWorkoutId}:${timesBefore}` });
  }).join("");
}

function buildDayHtml(day) {
  const dayName = DAY_NAMES[day - 1];
  const date = shownMonday && addDaysToDate(shownMonday, day - 1);
  return `
    <div class="plan-day ${date === getTodayCentralDate() ? "is-today" : ""}" data-day="${day}" data-glide="day-${day}">
      <button type="button" class="plan-day-name" data-plan-tap="open-day" aria-label="${dayName}">${dayName.slice(0, 3)}${date ? `<small>${Number(date.slice(8))}</small>` : ""}</button>
      <div class="plan-lines">${buildLinesHtml(day)}<span class="plan-rest">Rest</span></div>
      <button type="button" class="plan-day-add" data-plan-tap="add-to-day" aria-label="Add to ${dayName}">${buildIconSvg("plus")}</button>
    </div>`;
}

function buildWeekHtml() {
  return `
    <div class="card session-card plan-days">${DAYS.map(buildDayHtml).join("")}</div>
    ${isEmpty() ? buildStartFromHtml() : shownMonday ? buildWeekNoteHtml() : buildTipHtml("Hold a workout to move it")}`;
}

function buildListHtml() {
  if (isEmpty()) return `
    <button type="button" class="builder-first-add" data-plan-tap="add-to-list"><span>${buildIconSvg("plus")}</span><strong>Add workouts</strong></button>
    ${buildStartFromHtml()}`;
  return `
    <div class="card session-card plan-days"><div data-day="${LIST}" class="plan-list"><div class="plan-lines">${buildLinesHtml(LIST)}</div></div></div>
    <p class="plan-note">Any order, any day. Starts over every Monday.</p>`;
}

const buildTipHtml = (text) => (localStorage.getItem(HAS_DRAGGED_KEY) ? "" : `<p class="plan-note">${text}</p>`);

function buildWeekNoteHtml() {
  if (!draft.weekVersions[shownMonday]) return `<p class="plan-note">Same as every week. What you change here stays in this week.</p>`;
  return `
    <p class="plan-note">Only this week looks like this</p>
    <div class="plan-note-buttons">
      <button type="button" class="quiet-button accent" data-plan-tap="back-to-usual">Back to usual</button>
      <button type="button" class="quiet-button accent" data-plan-tap="use-every-week">Use it every week</button>
    </div>`;
}

// A template as a row: its name, and a dot for each day in the color of that day's sport.
function buildTemplateRowsHtml() {
  return PLAN_TEMPLATES.map((template) => {
    const findNamed = (name) => template.workouts.find((workout) => workout.name === name);
    const firstWorkout = findNamed(Object.values(template.days)[0][0]);
    const dotsHtml = DAYS.map((day) => `<i ${template.days[day] ? `style="background:${getColor(findNamed(template.days[day][0]))}"` : ""}></i>`).join("");
    return buildInfoRowHtml({
      name: template.name, detailHtml: escapeHtml(template.detail), color: getColor(firstWorkout), moveId: getMoveIdForSavedWorkout(firstWorkout),
      attributes: `type="button" data-plan-tap="use-template" data-template="${template.id}"`,
      rightHtml: isList() ? `<span class="picker-plus">${buildIconSvg("plus")}</span>` : `<span class="week-preview" aria-hidden="true">${dotsHtml}</span>`,
    });
  }).join("");
}

const buildStartFromHtml = () => `<h2 class="list-label">Or start from</h2><div class="card session-card">${buildTemplateRowsHtml()}</div>`;

function openTemplates() {
  openInfoSheet("Templates", `<div class="plan-library">${buildTemplateRowsHtml()}</div>`);
}

const scrollInfoToTop = () => { infoSheet.querySelector(".move-sheet-panel").scrollTop = 0; };
const closeInfoSheet = () => infoSheet.querySelector(".close-button").click();


// ============================================================
// The Workouts popup: pick what goes on a day (or on the list)
// ============================================================

// day: tapping puts a workout on that day or takes it off, and the popup stays open for more.
// swapSpot: the picked one takes that place. Neither: the picked one opens its own page, to choose its days.
function openLibrary({ day = null, swapSpot = null } = {}) {
  library = { day, swapSpot, sport: null };
  page = null;
  drawLibrary();
  scrollInfoToTop();
}

function drawLibrary() {
  const { day, swapSpot, sport } = library;
  const workouts = getAllWorkouts();
  const sports = [...new Set(workouts.map((savedWorkout) => getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).name))];
  const getSport = (savedWorkout) => getTrainingLook(savedWorkout.activityTypeId, savedWorkout.name).name;
  const swappedId = swapSpot && getIds(swapSpot.day)[swapSpot.index];
  const shownWorkouts = workouts.filter((savedWorkout) => (!sport || getSport(savedWorkout) === sport) && savedWorkout.id !== swappedId && !(swapSpot?.day === LIST && getIds(LIST).includes(savedWorkout.id)));
  const canDrag = !isList() && !swapSpot;
  const title = swapSpot ? `Instead of ${findWorkout(swappedId).name}` : day && day !== LIST ? `Add to ${DAY_NAMES[day - 1]}` : day ? "Add workouts" : "Workouts";
  openInfoSheet(title, `
    <div class="plan-library">
      ${workouts.length > WORKOUTS_BEFORE_SPORT_FILTER && sports.length > 1 ? `
        <div class="plan-sports">${[null, ...sports].map((name) => `<button type="button" class="filter-chip ${name === sport ? "selected" : ""}" data-plan-tap="pick-sport" data-sport="${escapeHtml(name ?? "")}">${escapeHtml(name ?? "All")}</button>`).join("")}</div>` : ""}
      <div class="session-row"><button type="button" class="session-row-main" data-plan-tap="new-workout">
        <span class="soft-figure plan-new">${buildIconSvg("plus")}</span><span class="session-row-text"><strong>New workout</strong></span>
      </button></div>
      ${shownWorkouts.map((savedWorkout) => {
        const isPicked = Boolean(day) && getIds(day).includes(savedWorkout.id);
        return `
          <div class="session-row ${isPicked ? "is-picked" : ""}" data-row-id="library:${savedWorkout.id}" ${canDrag ? `data-library-drag="${savedWorkout.id}"` : ""} style="--type-color:${getColor(savedWorkout)}">
            <button type="button" class="session-row-main" data-plan-tap="pick-workout" data-id="${savedWorkout.id}" ${day ? `aria-pressed="${isPicked}"` : ""}>
              ${buildSoftFigureHtml(getMoveIdForSavedWorkout(savedWorkout), getColor(savedWorkout))}
              <span class="session-row-text"><strong>${escapeHtml(savedWorkout.name)}</strong><small>${escapeHtml(describeSavedWorkoutSize(savedWorkout))}</small></span>
              <span class="pick-mark">${day || swapSpot ? buildIconSvg("plus") + buildIconSvg("check") : escapeHtml(describeDaysOf(savedWorkout.id)) || buildIconSvg("plus")}</span>
              ${day ? HAPTIC_TAP_HTML : ""}
            </button>
          </div>`;
      }).join("")}
    </div>
    ${day ? `<div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>` : ""}`);
}

const getDaysOf = (savedWorkoutId) => DAYS.filter((day) => getIds(day).includes(savedWorkoutId));
const describeDaysOf = (savedWorkoutId) => getDaysOf(savedWorkoutId).map((day) => DAY_NAMES[day - 1].slice(0, getDaysOf(savedWorkoutId).length > 3 ? 2 : 3)).join(" ");

function pickFromLibrary(savedWorkoutId, row) {
  const { day, swapSpot } = library;
  if (swapSpot) {
    changeDraft(() => {
      const ids = getIds(swapSpot.day);
      ids[swapSpot.index] = savedWorkoutId;
      setIds(swapSpot.day, ids);
    });
    closeInfoSheet();
    return;
  }
  if (!day) { openWorkoutPage(savedWorkoutId); return; }
  const isPicked = getIds(day).includes(savedWorkoutId);
  toggleOnDay(savedWorkoutId, day);
  row?.classList.toggle("is-picked", !isPicked);
  row?.querySelector("button").setAttribute("aria-pressed", !isPicked);
}

function toggleOnDay(savedWorkoutId, day) {
  const ids = getIds(day);
  changeDraft(() => setIds(day, ids.includes(savedWorkoutId) ? ids.filter((id) => id !== savedWorkoutId) : [...ids, savedWorkoutId]));
}

// A brand-new workout is made in the workout builder, on top of this screen, and lands where you were.
function makeNewWorkout() {
  const { day, swapSpot } = library;
  closeInfoSheet();
  openWorkoutBuilder({ whenSaved: (savedWorkout) => {
    redrawCurrentTab();
    if (day || swapSpot) { library = { day, swapSpot }; pickNewWorkout(savedWorkout.id); } else openWorkoutPage(savedWorkout.id);
  } });
}

function pickNewWorkout(savedWorkoutId) {
  pickFromLibrary(savedWorkoutId, null);
  showToast(`Added ${findWorkout(savedWorkoutId).name}`, { isOverSheet: true });
}


// ============================================================
// One workout's page: which days (or how many times a week), and what you can do with it
// ============================================================

function buildDayCirclesHtml(tap, isOn, fixedDay = null) {
  return `<div class="day-circles">${DAYS.map((day) => `
    <button type="button" class="day-circle ${isOn(day) ? "is-on" : ""}" data-plan-tap="${tap}" data-pick-day="${day}" aria-pressed="${isOn(day)}" aria-label="${DAY_NAMES[day - 1]}" ${day === fixedDay ? "disabled" : ""}>${DAY_NAMES[day - 1][0]}${HAPTIC_TAP_HTML}</button>`).join("")}
  </div>`;
}

function redrawDayCircles(isOn) {
  for (const circle of infoBody.querySelectorAll(".day-circle")) {
    circle.classList.toggle("is-on", isOn(Number(circle.dataset.pickDay)));
    circle.setAttribute("aria-pressed", isOn(Number(circle.dataset.pickDay)));
  }
}

// spot: { day, index }, where it was tapped. Without one it isn't on the plan yet.
function openWorkoutPage(savedWorkoutId, spot = null) {
  page = { workoutId: savedWorkoutId, spot };
  const savedWorkout = findWorkout(savedWorkoutId);
  openInfoSheet(savedWorkout.name, `
    <div class="session-sheet exercise-editor plan-page" style="--type-color:${getColor(savedWorkout)}">
      <span class="session-sheet-figure">${buildFigureSvg(getMoveIdForSavedWorkout(savedWorkout))}</span>
      <div class="session-sheet-detail">${buildBigNumbersHtml(describeSavedWorkoutSize(savedWorkout).split(" · "))}</div>
      ${isList() ? `
        <div class="wheel-labels"><span>times a week</span></div>
        <div class="wheels">${buildWheelHtml({ id: "times", label: "times a week", values: makeSteps(1, 7, 1), value: countTimesAWeek(savedWorkoutId) || 1 })}</div>` : `
        <p class="plan-page-label">${shownMonday ? `${describeWeek(shownMonday)} only` : "Every week on"}</p>
        ${buildDayCirclesHtml("toggle-day", (day) => getIds(day).includes(savedWorkoutId))}`}
      <div class="plan-page-actions"></div>
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
  drawPageActions();
  scrollInfoToTop();
  if (isList()) startWheels(infoBody, (wheelId, times) => changeDraft(() => {
    draft.listIds = getIds(LIST).flatMap((id) => Array(id === savedWorkoutId ? times : countTimesAWeek(id)).fill(id));
  }));
}

function drawPageActions() {
  const isOnPlan = Boolean(page.spot);
  infoBody.querySelector(".plan-page-actions").innerHTML = buildActionRowHtml([
    { icon: "edit", label: "Edit", attributes: `data-plan-tap="edit-workout"` },
    ...(isOnPlan ? [{ icon: "swap", label: "Swap", attributes: `data-plan-tap="swap-workout"` }] : []),
    ...(isOnPlan && !isList() ? [{ icon: "duplicate", label: "Duplicate", attributes: `data-plan-tap="duplicate-workout"` }] : []),
    ...(isOnPlan ? [{ icon: "trash", label: "Remove", isDanger: true, attributes: `data-plan-tap="remove-workout"` }] : []),
  ]);
}

// Swap, Duplicate and Remove are about the day it was opened from, or the last one you turned on.
function toggleDayOfPage(day) {
  const { workoutId } = page;
  toggleOnDay(workoutId, day);
  redrawDayCircles((each) => getIds(each).includes(workoutId));
  const spotDay = getIds(day).includes(workoutId) ? day : page.spot?.day !== day && page.spot?.day || getDaysOf(workoutId)[0];
  page.spot = spotDay ? { day: spotDay, index: getIds(spotDay).indexOf(workoutId) } : null;
  drawPageActions();
}

function removeWorkout({ day, index }) {
  const { name } = findWorkout(getIds(day)[index]);
  changeDraft(() => takeFrom(day, index), { undoText: day === LIST ? `Removed ${name}` : `${name} is off ${DAY_NAMES[day - 1]}` });
}

setRowActionsFinder("planned", (rowId, row) => ({
  runDone: null, hasHoldMenu: false,
  actions: [{ id: "delete", label: "Remove", swipeLabel: "Remove", isDanger: true, run: () => removeWorkout(readSpot(row)) }],
}));

const readDay = (part) => { const { day } = part.closest("[data-day]").dataset; return day === LIST ? LIST : Number(day); };
const readSpot = (line) => ({ day: readDay(line), index: Number(line.dataset.index) });


// ============================================================
// One day's page: copy it to other days, swap it, or make it a rest day
// ============================================================

function openDayPage(day) {
  if (!getIds(day).length) { openLibrary({ day }); return; }
  page = { day, daysBefore: Object.fromEntries(DAYS.map((each) => [each, getIds(each)])) };
  openInfoSheet(DAY_NAMES[day - 1], `
    <div class="plan-page session-sheet exercise-editor" style="--type-color:var(--blue)">
      <p class="plan-page-names">${getIds(day).map((id) => escapeHtml(findWorkout(id).name)).join(", ")}</p>
      <p class="plan-page-label">Copy to</p>
      ${buildDayCirclesHtml("copy-day", (each) => isCopyOfPage(each), day)}
      ${buildActionRowHtml([
        { icon: "plus", label: "Add", attributes: `data-plan-tap="add-to-page-day"` },
        { icon: "swap", label: "Swap days", attributes: `data-plan-tap="swap-days"` },
        { icon: "trash", label: "Rest day", isDanger: true, attributes: `data-plan-tap="clear-day"` },
      ])}
      <div class="popup-bar"><button type="button" class="primary-button" data-action="close-info">Done</button></div>
    </div>`);
}

const isCopyOfPage = (day) => getIds(day).join() === getIds(page.day).join();

// Turning a day off again gives it back what it had.
function toggleCopyOfDay(day) {
  const { daysBefore } = page;
  const wasTheSame = daysBefore[day].join() === getIds(page.day).join();
  changeDraft(() => setIds(day, isCopyOfPage(day) ? (wasTheSame ? [] : daysBefore[day]) : getIds(page.day)));
  redrawDayCircles(isCopyOfPage);
}

function openSwapDaysMenu(day) {
  openActionMenu(`Swap ${DAY_NAMES[day - 1]} with`, DAYS.filter((other) => other !== day).map((other) => ({
    id: `day-${other}`, label: DAY_NAMES[other - 1],
    run: () => changeDraft(() => { const idsBefore = getIds(day); setIds(day, getIds(other)); setIds(other, idsBefore); }, { undoText: `Swapped ${DAY_NAMES[day - 1]} and ${DAY_NAMES[other - 1]}` }),
  })));
}


// ============================================================
// Weeks and the ⋯ menu
// ============================================================

function showWeek(mondayDate) {
  if (mondayDate === shownMonday) return;
  const direction = (mondayDate ?? "") > (shownMonday ?? "") ? 1 : -1;
  shownMonday = mondayDate;
  hideToast();
  drawPlan({ isQuiet: true });
  if (!isMotionReduced()) planBody.animate([{ opacity: 0, transform: `translateX(${direction * 48}px)` }, { opacity: 1, transform: "none" }], { duration: 360, easing: SMOOTH });
}

function copyToNextWeek() {
  const nextMonday = addDaysToDate(shownMonday, 7);
  const days = structuredClone(getShownDays());
  const mondayBefore = shownMonday;
  const versionBefore = structuredClone(draft.weekVersions[nextMonday]);
  showWeek(nextMonday);
  changeDraft(() => { for (const day of DAYS) setIds(day, days[day] ?? []); }, { isQuiet: true });
  showToast(`Copied to ${describeWeek(nextMonday).replace("Next", "next")}`, { isOverSheet: true, onTap: () => {
    if (versionBefore) draft.weekVersions[nextMonday] = versionBefore; else delete draft.weekVersions[nextMonday];
    showWeek(mondayBefore);
  } });
}

function openMoreMenu() {
  const isLastWeek = shownMonday >= addDaysToDate(getMondayOfThisCentralWeek(), 7 * WEEKS_AHEAD);
  const canClear = isList() ? draft.listIds.length : DAYS.some((day) => getIds(day).length);
  openActionMenu(element("plan-sheet-title").textContent, [
    { id: "template", label: "Start from a template", run: openTemplates },
    ...(!isList() && shownMonday && !isLastWeek ? [{ id: "duplicate", label: "Copy to the week after", run: copyToNextWeek }] : []),
    ...(canClear ? [{ id: "clear", icon: "trash", label: isList() ? "Clear the list" : shownMonday ? "Clear this week" : "Clear the week", run: () => changeDraft(() => {
      if (isList()) draft.listIds = []; else for (const day of DAYS) setIds(day, []);
    }, { undoText: "Cleared" }) }] : []),
    ...(data.plan ? [{ id: "delete", label: "Delete plan", isDanger: true, run: () => { sheet.hidden = true; hideToast(); deleteWithUndo("plan"); } }] : []),
  ]);
}


// ============================================================
// Taps and drops
// ============================================================

const TAPS = {
  save: savePlan,
  more: openMoreMenu,
  layout: () => openActionMenu("How your plan works", [
    { id: "week", icon: "calendar", label: "Week grid: workouts on set days", isPicked: !isList(), run: () => switchLayout("week") },
    { id: "list", icon: "open", label: "Workout list: any order, any day", isPicked: isList(), run: () => switchLayout("list") },
  ]),
  "show-week": ({ monday }) => showWeek(monday || null),
  "back-to-usual": () => changeDraft(() => { delete draft.weekVersions[shownMonday]; }, { undoText: "Back to your usual week" }),
  "use-every-week": () => {
    changeDraft(() => { draft.days = draft.weekVersions[shownMonday]; delete draft.weekVersions[shownMonday]; }, { undoText: "Every week looks like this now" });
  },
  library: () => openLibrary(isList() ? { day: LIST } : {}),
  "add-to-list": () => openLibrary({ day: LIST }),
  "add-to-day": (dataset, button) => openLibrary({ day: readDay(button) }),
  "open-day": (dataset, button) => openDayPage(readDay(button)),
  "open-workout": (dataset, button) => {
    const line = button.closest(".plan-line");
    openWorkoutPage(line.dataset.workout, readSpot(line));
  },
  "use-template": ({ template }) => {
    if (!infoSheet.hidden) closeInfoSheet();
    useTemplate(PLAN_TEMPLATES.find(({ id }) => id === template));
  },
  "pick-sport": ({ sport }) => { library.sport = sport || null; drawLibrary(); },
  "pick-workout": ({ id }, button) => pickFromLibrary(id, button.closest(".session-row")),
  "new-workout": makeNewWorkout,
  "toggle-day": ({ pickDay }) => toggleDayOfPage(Number(pickDay)),
  "edit-workout": () => {
    const savedWorkout = findWorkout(page.workoutId);
    closeInfoSheet();
    openWorkoutBuilder({ workoutToEdit: savedWorkout, whenSaved: () => { redrawCurrentTab(); drawPlan(); } });
  },
  "swap-workout": () => openLibrary({ swapSpot: page.spot }),
  "duplicate-workout": () => {
    const { workoutId, spot } = page;
    closeInfoSheet();
    changeDraft(() => addTo(spot.day, workoutId, spot.index + 1), { undoText: `Twice on ${DAY_NAMES[spot.day - 1]}` });
  },
  "remove-workout": () => { const { spot } = page; closeInfoSheet(); removeWorkout(spot); },
  "copy-day": ({ pickDay }) => toggleCopyOfDay(Number(pickDay)),
  "add-to-page-day": () => openLibrary({ day: page.day }),
  "swap-days": () => openSwapDaysMenu(page.day),
  "clear-day": () => {
    const { day } = page;
    closeInfoSheet();
    changeDraft(() => setIds(day, []), { undoText: `${DAY_NAMES[day - 1]} is a rest day` });
  },
};

document.addEventListener("click", (event) => {
  if (!draft) return;
  const button = event.target.closest("[data-plan-tap]");
  if (button) { buzz(); TAPS[button.dataset.planTap](button.dataset, button); return; }
  const restDay = event.target.closest("#plan-sheet .plan-day"); // anywhere on a day's empty space adds to it
  if (restDay) openLibrary({ day: readDay(restDay) });
});

element("plan-close-button").addEventListener("click", closePlanBuilder);

startPlanDrag({
  buildLine(savedWorkoutId) {
    const holder = document.createElement("div");
    holder.innerHTML = buildLineHtml(savedWorkoutId, { day: isList() ? LIST : null });
    return holder.firstElementChild;
  },
  whenDropped({ workoutId, from, to }) {
    const toDay = to.day === LIST ? LIST : Number(to.day);
    const fromDay = from && (from.day === LIST ? LIST : Number(from.day));
    if (from) localStorage.setItem(HAS_DRAGGED_KEY, "1");
    const hasMoved = !from || fromDay !== toDay || from.index !== to.index;
    if (!hasMoved) return;
    changeDraft(() => {
      if (fromDay === LIST) { // taking it off first would forget how many times a week
        const ids = getIds(LIST).filter((id) => id !== workoutId);
        ids.splice(to.index, 0, workoutId);
        setIds(LIST, ids);
        return;
      }
      if (from) takeFrom(fromDay, from.index);
      addTo(toDay, workoutId, to.index);
    }, { isQuiet: true });
  },
});
