// The page of a run, ride, swim or anything else without exercises: two number wheels, how far and how long.
// Swims add yards or laps and the stroke; "Other" adds a name. The workout builder and the log screen share it.
import { findActivityType, SWIM_STROKES, POOL_LAP_YARDS } from "./store.js";
import { buildWheelHtml, startWheels, makeSteps, formatClock } from "./wheel-picker.js";
import { isMetricSwim, getSwimUnit, toShownSwim, toStoredSwim } from "./units.js";
import { getDraftFields } from "./workout-draft.js";
import { buzz } from "./haptics.js";
import { describePaceOrSpeed } from "./app.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

let container = null;
let draft = null;           // see workout-draft.js; the wheels write straight into it
let whenChanged = () => {};
let activityNames = [];     // names to tap for an "Other" instead of typing one

export function showDials(newContainer, newDraft, options) {
  container = newContainer;
  draft = newDraft;
  whenChanged = options.whenChanged;
  activityNames = options.activityNames ?? [];
  drawDials();
}

function drawDials() {
  container.innerHTML = buildDialsHtml();
  startWheels(container, changeDistanceOrTime);
}

const isSwimInLaps = () => draft.laps != null;

function getDistance() {
  if (!getDraftFields(draft).includes("yards")) return draft.miles;
  return isSwimInLaps() ? draft.laps || null : draft.yards == null ? null : toShownSwim(draft.yards);
}

function buildDialsHtml() {
  const fields = getDraftFields(draft);
  const isSwim = fields.includes("yards");
  const milesStep = draft.activityTypeId === "bike" ? 0.5 : 0.25;
  const distanceWheel = isSwim
    ? { label: isSwimInLaps() ? "laps" : getSwimUnit(), values: isSwimInLaps() ? makeSteps(1, 300, 1) : makeSteps(50, 6000, 50), format: (number) => number.toLocaleString("en-US") }
    : fields.includes("distance_miles") ? { label: "miles", values: makeSteps(milesStep, draft.activityTypeId === "bike" ? 120 : 50, milesStep) } : null;
  const minuteSteps = [...makeSteps(1, 90, 1), ...makeSteps(95, 480, 5)];
  return `
    ${fields.includes("activity_name") ? `<input class="activity-input" type="text" maxlength="60" placeholder="Yoga, hiking, golf..." aria-label="What kind of workout" enterkeyhint="done" value="${escapeHtml(draft.activityName)}">
      ${buildActivityChipsHtml()}` : ""}
    <div class="card dials">
      <div class="wheel-labels">${distanceWheel ? `<span>${distanceWheel.label}</span>` : ""}<span>time</span></div>
      <div class="wheels">
        ${distanceWheel ? buildWheelHtml({ id: "distance", values: [null, ...distanceWheel.values], value: getDistance(), label: distanceWheel.label, format: distanceWheel.format }) : ""}
        ${buildWheelHtml({ id: "time", label: "time", isClock: true, values: [null, ...minuteSteps.map((minutes) => minutes * 60)], value: draft.minutes == null ? null : Math.round(draft.minutes * 60), format: formatClock })}
      </div>
      <p class="dial-pace">${describePace()}</p>
    </div>
    ${isSwim ? `
      <div class="segmented">
        <button type="button" data-dial-tap="swim-unit" data-unit="distance" class="${isSwimInLaps() ? "" : "selected"}">${isMetricSwim() ? "Meters" : "Yards"}</button>
        <button type="button" data-dial-tap="swim-unit" data-unit="laps" class="${isSwimInLaps() ? "selected" : ""}">Laps</button>
      </div>` : ""}
    ${fields.includes("stroke") ? `
      <div class="dial-chips">${SWIM_STROKES.map((stroke) => `
        <button type="button" class="filter-chip ${stroke === draft.stroke ? "selected" : ""}" data-dial-tap="stroke" data-stroke="${stroke}">${stroke}</button>`).join("")}</div>` : ""}`;
}

const describePace = () => (getDraftFields(draft).includes("distance_miles") ? describePaceOrSpeed(findActivityType(draft.activityTypeId).name, draft.miles, draft.minutes) : "");

function changeDistanceOrTime(wheelId, value) {
  if (wheelId === "time") draft.minutes = value == null ? null : Math.round((value / 60) * 100) / 100;
  else if (!getDraftFields(draft).includes("yards")) draft.miles = value;
  // A lap is 25 yards, or 25 meters when you picked meters.
  else if (isSwimInLaps()) { draft.laps = value ?? 0; draft.yards = value == null ? null : toStoredSwim(value * POOL_LAP_YARDS); }
  else draft.yards = value == null ? null : toStoredSwim(value);
  container.querySelector(".dial-pace").textContent = describePace();
  whenChanged();
}

const buildActivityChipsHtml = () => (activityNames.length ? `
  <div class="dial-chips">${activityNames.map((name) => `
    <button type="button" class="filter-chip ${name === draft.activityName.trim() ? "selected" : ""}" data-dial-tap="activity" data-name="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join("")}</div>` : "");

const markPicked = (tapName, isPicked) => container.querySelectorAll(`[data-dial-tap="${tapName}"]`).forEach((chip) => chip.classList.toggle("selected", isPicked(chip.dataset)));

function nameActivity(name) {
  draft.activityName = name;
  markPicked("activity", (chip) => chip.name === name.trim());
  whenChanged();
}

const TAPS = {
  "swim-unit": ({ unit }) => {
    if ((unit === "laps") === isSwimInLaps()) return;
    draft.laps = unit === "laps" ? Math.round(toShownSwim(draft.yards ?? 0) / POOL_LAP_YARDS) : null;
    whenChanged();
    drawDials();
  },
  stroke: ({ stroke }) => {
    draft.stroke = draft.stroke === stroke ? null : stroke;
    markPicked("stroke", (chip) => chip.stroke === draft.stroke);
  },
  activity: ({ name }) => { container.querySelector(".activity-input").value = name; nameActivity(name); },
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-dial-tap]");
  if (!button) return;
  buzz();
  TAPS[button.dataset.dialTap](button.dataset);
});

document.addEventListener("input", (event) => {
  if (event.target.matches(".activity-input")) nameActivity(event.target.value);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches?.(".activity-input")) event.target.blur();
});
