// The small charts inside an Agent answer. The app reads the numbers from your logs itself, so a chart can
// never show something the model made up. A chart is saved with its message as
//   { title, unit, shape: "line" | "bars", points: [{ label, value }] }   (values already in the units you read)
import { data, getSwimYards } from "./store.js";
import { getCentralDate, getMondayOfThisCentralWeek, addDaysToDate } from "./dates.js";
import { toShownWeight, getWeightUnit, toShownSwim, getSwimUnit, toShownSwimPace } from "./units.js";
import { formatMinutesAsClock, isSameExercise } from "./goals.js";

const POINTS_SHOWN = 10;
const WEEKS_SHOWN = 8;
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const formatShortDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const listOldestFirst = () => [...data.workouts].sort((first, second) => first.performedAt.localeCompare(second.performedAt));
const isClock = (unit) => unit.startsWith("/"); // paces read as 9:30, not 9.5

// What can be charted. perWorkout gives one number per workout (null = skip it); perWeek adds up a week's workouts.
const sumOf = (workouts, readNumber) => workouts.reduce((sum, workout) => sum + (readNumber(workout) || 0), 0);
const isType = (typeId) => (workout) => workout.activityTypeId === typeId;
const readMiles = (workout) => Number(workout.details?.distance_miles) || 0;
const readPace = (typeId) => (workout) => (isType(typeId)(workout) && readMiles(workout) >= 0.5 && workout.durationMinutes ? workout.durationMinutes / readMiles(workout) : null);
export const CHARTS = {
  days: { title: "Days trained a week", unit: "days", perWeek: (workouts) => new Set(workouts.map((workout) => getCentralDate(workout.performedAt))).size },
  minutes: { title: "Minutes a week", unit: "min", perWeek: (workouts) => sumOf(workouts, (workout) => workout.durationMinutes) },
  run_miles: { title: "Run miles a week", unit: "mi", perWeek: (workouts) => sumOf(workouts.filter(isType("run")), readMiles) },
  bike_miles: { title: "Bike miles a week", unit: "mi", perWeek: (workouts) => sumOf(workouts.filter(isType("bike")), readMiles) },
  swim_distance: { title: "Swim a week", getUnit: getSwimUnit, perWeek: (workouts) => toShownSwim(sumOf(workouts.filter(isType("swim")), (workout) => getSwimYards(workout.details))) },
  run_pace: { title: "Run pace", unit: "/mi", perWorkout: readPace("run") },
  bike_speed: { title: "Bike speed", unit: "mph", perWorkout: (workout) => { const pace = readPace("bike")(workout); return pace && 60 / pace; } },
  swim_pace: {
    title: "Swim pace", getUnit: () => `/100 ${getSwimUnit()}`,
    perWorkout: (workout) => (isType("swim")(workout) && getSwimYards(workout.details) && workout.durationMinutes ? toShownSwimPace(workout.durationMinutes / getSwimYards(workout.details) * 100) : null),
  },
};

// name: a key of CHARTS, or "lift" with an exercise. Throws when there isn't enough logged to draw a line.
export function makeChart(name, exerciseName = "") {
  const chart = name === "lift" ? makeLiftChart(exerciseName) : makeNumberChart(CHARTS[name]);
  if (!chart) throw new Error("I don't have that chart.");
  if (chart.points.filter((point) => point.value > 0).length < 2) throw new Error("Not enough logged for a chart yet.");
  return chart;
}

function makeLiftChart(exerciseName) {
  if (!exerciseName) return null;
  const points = listOldestFirst().flatMap((workout) => {
    const weights = (workout.details?.exercise_sets ?? []).filter((set) => isSameExercise(set.exercise_name, exerciseName) && set.weight_lbs).map((set) => set.weight_lbs);
    return weights.length ? [{ label: formatShortDate(getCentralDate(workout.performedAt)), value: toShownWeight(Math.max(...weights)) }] : [];
  }).slice(-POINTS_SHOWN);
  return { title: `${exerciseName}, top weight`, unit: getWeightUnit(), shape: "line", points };
}

function makeNumberChart(kind) {
  if (!kind) return null;
  const { title, unit = kind.getUnit() } = kind;
  const round = (value) => (isClock(unit) ? value : Math.round(value * 10) / 10);
  if (kind.perWorkout) {
    const points = listOldestFirst().map((workout) => ({ label: formatShortDate(getCentralDate(workout.performedAt)), value: kind.perWorkout(workout) }))
      .filter((point) => point.value).map((point) => ({ ...point, value: round(point.value) })).slice(-POINTS_SHOWN);
    return { title, unit, shape: "line", points };
  }
  const points = Array.from({ length: WEEKS_SHOWN }, (unused, index) => {
    const monday = addDaysToDate(getMondayOfThisCentralWeek(), -7 * (WEEKS_SHOWN - 1 - index));
    const workouts = data.workouts.filter((workout) => { const date = getCentralDate(workout.performedAt); return date >= monday && date <= addDaysToDate(monday, 6); });
    return { label: index === WEEKS_SHOWN - 1 ? "This week" : `Week of ${formatShortDate(monday)}`, value: round(kind.perWeek(workouts)) };
  });
  return { title, unit, shape: "bars", points };
}


// ============================================================
// Drawing
// ============================================================

const WIDTH = 300;
const HEIGHT = 108;
const TOP = 14;
const BOTTOM = 86;        // the baseline
const SIDE = 10;

const formatValue = (value, unit) => (isClock(unit) ? `${formatMinutesAsClock(value)} ${unit}` : `${value.toLocaleString("en-US")} ${unit}`);

// One color, thin marks, the newest value written out. Tap (or slide over) a point to read it on the top line.
export function buildChartHtml({ title, unit, shape, points }) {
  const values = points.map((point) => point.value);
  const highest = Math.max(...values);
  const lowest = Math.min(...values);
  const floor = shape === "bars" ? 0 : lowest - (highest - lowest || highest * 0.1) * 0.35; // a line may zoom in; bars always start at 0
  const slotWidth = (WIDTH - SIDE * 2) / points.length;
  const getX = (index) => SIDE + slotWidth * (index + 0.5);
  const getY = (value) => BOTTOM - ((value - floor) / (highest - floor || 1)) * (BOTTOM - TOP);
  const lastIndex = points.length - 1;

  const barWidth = Math.min(slotWidth - 6, 20);
  const marksSvg = shape === "bars"
    ? points.map(({ value }, index) => {
      const top = getY(value);
      const radius = Math.min(4, (BOTTOM - top) / 2);
      const left = getX(index) - barWidth / 2;
      return value > 0 ? `<path class="agent-chart-bar ${index === lastIndex ? "is-picked" : ""}" data-mark="${index}" d="M${left} ${BOTTOM}V${top + radius}q0 ${-radius} ${radius} ${-radius}h${barWidth - radius * 2}q${radius} 0 ${radius} ${radius}V${BOTTOM}z"/>` : "";
    }).join("")
    : `<polyline class="agent-chart-line" points="${points.map(({ value }, index) => `${getX(index)},${getY(value)}`).join(" ")}"/>
      ${points.map(({ value }, index) => `<circle class="agent-chart-dot ${index === lastIndex ? "is-picked" : ""}" data-mark="${index}" cx="${getX(index)}" cy="${getY(value)}" r="4"/>`).join("")}`;
  const tapAreasSvg = points.map(({ label, value }, index) => `
    <rect class="agent-chart-tap" x="${SIDE + slotWidth * index}" y="0" width="${slotWidth}" height="${HEIGHT}" data-chart-point="${index}" data-label="${escapeHtml(label)}" data-value="${escapeHtml(formatValue(value, unit))}"/>`).join("");
  const describedValues = points.map(({ label, value }) => `${label}: ${formatValue(value, unit)}`).join(", ");
  return `
    <figure class="agent-chart">
      <figcaption><span>${escapeHtml(title)}</span><b data-chart-value>${escapeHtml(formatValue(values[lastIndex], unit))}</b></figcaption>
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${escapeHtml(`${title}. ${describedValues}`)}">
        <line class="agent-chart-base" x1="${SIDE}" x2="${WIDTH - SIDE}" y1="${BOTTOM}" y2="${BOTTOM}"/>
        ${marksSvg}
        <text x="${SIDE}" y="${HEIGHT - 5}">${escapeHtml(points[0].label.replace("Week of ", ""))}</text>
        <text class="agent-chart-when" x="${WIDTH - SIDE}" y="${HEIGHT - 5}" text-anchor="end">${escapeHtml(points[lastIndex].label)}</text>
        ${tapAreasSvg}
      </svg>
    </figure>`;
}

function pickPoint(event) {
  const tapArea = event.target.closest?.("[data-chart-point]");
  if (!tapArea) return;
  const chart = tapArea.closest(".agent-chart");
  chart.querySelector("[data-chart-value]").textContent = tapArea.dataset.value;
  chart.querySelector(".agent-chart-when").textContent = tapArea.dataset.label;
  for (const mark of chart.querySelectorAll("[data-mark]")) mark.classList.toggle("is-picked", mark.dataset.mark === tapArea.dataset.chartPoint);
}
document.addEventListener("click", pickPoint);
document.addEventListener("pointerover", pickPoint);
