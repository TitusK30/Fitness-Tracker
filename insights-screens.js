// The quiet extras: new-bests feed and body log (views on the Goals tab), the race forecast line (Goals tab),
// and the weekly recap card (Today). All soft, folded or small; none of it asks for attention.
import { findActivityType } from "./store.js";
import { getWeightUnit, toShownWeight, toStoredWeight } from "./units.js";
import { getTodayCentralDate, getMondayOfThisCentralWeek } from "./dates.js";
import { buildTotalsTilesHtml } from "./week-stats.js";
import { formatRaceClock } from "./race-plan-screens.js";
import { redrawCurrentTab } from "./app.js";
import {
  findBestsTimeline, getNewBestKeysNotYetSeen, markAllBestsSeen, BODY_MEASURES, getBodySeries, getBodyEntries, saveBodyEntry,
  getRaceForecast, getWeeklyRecap, dismissRecap,
} from "./insights.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const formatShortDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const MAX_BESTS_SHOWN = 40;

// Body weight follows the lb / kg setting; tape measurements stay in inches.
const getMeasureUnit = (measure) => (measure.unit === "lb" ? getWeightUnit() : measure.unit);
const toShownMeasure = (measure, value) => (measure.unit === "lb" ? toShownWeight(value) : value);

let selectedBodyMeasureId = "weightLbs";
let isBodyFormOpen = false;

// ============================================================
// New bests feed
// ============================================================

export function buildBestsViewHtml() {
  const bests = findBestsTimeline().slice(0, MAX_BESTS_SHOWN);
  if (bests.length === 0) return `<div class="card insight-empty">✨</div>`;
  const freshKeys = new Set(getNewBestKeysNotYetSeen());
  setTimeout(markAllBestsSeen, 2500); // the soft glow shows once, then they are no longer new
  return `
    <div class="card bests-card">
      ${bests.map((best) => `
        <div class="best-row ${freshKeys.has(best.key) ? "is-fresh" : ""}" style="--type-color:${findActivityType(best.activityTypeId)?.color ?? "#5b6b78"}">
          <span class="best-dot"></span>
          <span class="best-title">${escapeHtml(best.title)}</span>
          <b class="best-value">${escapeHtml(best.valueText)}</b>
          <small class="best-date">${formatShortDate(best.date)}</small>
        </div>`).join("")}
    </div>`;
}

// One soft cheer when a log makes a new best (called after a workout is saved).
export function takeNewBestCheer() {
  const newKeys = getNewBestKeysNotYetSeen();
  if (newKeys.length === 0) return null;
  markAllBestsSeen();
  return { html: `<span>✨</span><span>New best${newKeys.length > 1 ? `s ×${newKeys.length}` : ""}</span>`, isBig: false };
}


// ============================================================
// Body log
// ============================================================

function buildBodyChartHtml(series, measure) {
  if (series.length < 2) return "";
  const width = 300, height = 84, padding = 8;
  const values = series.map((point) => point.value);
  const lowest = Math.min(...values), highest = Math.max(...values);
  const spread = highest - lowest || 1;
  const firstTime = new Date(series[0].date).getTime(), timeSpan = new Date(series.at(-1).date).getTime() - firstTime || 1;
  const points = series.map((point) => [
    padding + (new Date(point.date).getTime() - firstTime) / timeSpan * (width - padding * 2),
    height - padding - (point.value - lowest) / spread * (height - padding * 2),
  ]);
  const lastPoint = points.at(-1);
  return `
    <svg class="body-chart" viewBox="0 0 ${width} ${height}" aria-label="${measure.label} over time">
      <polyline points="${points.map((point) => point.map((n) => n.toFixed(1)).join(",")).join(" ")}" />
      <circle cx="${lastPoint[0].toFixed(1)}" cy="${lastPoint[1].toFixed(1)}" r="4.5" />
    </svg>`;
}

export function buildBodyViewHtml() {
  const measuresWithNumbers = BODY_MEASURES.filter((measure) => getBodySeries(measure.id).length > 0);
  if (!measuresWithNumbers.some((measure) => measure.id === selectedBodyMeasureId)) selectedBodyMeasureId = measuresWithNumbers[0]?.id ?? "weightLbs";
  const measure = BODY_MEASURES.find((eachMeasure) => eachMeasure.id === selectedBodyMeasureId);
  const series = getBodySeries(measure.id);
  const latest = series.at(-1);
  const change = series.length > 1 ? Math.round((toShownMeasure(measure, latest.value) - toShownMeasure(measure, series[0].value)) * 10) / 10 : 0;

  const chipsHtml = measuresWithNumbers.length < 2 ? "" : `
    <div class="body-chips">
      ${measuresWithNumbers.map((eachMeasure) => `<button class="body-chip ${eachMeasure.id === measure.id ? "selected" : ""}" data-insight-action="pick-measure" data-measure="${eachMeasure.id}">${eachMeasure.label}</button>`).join("")}
    </div>`;
  const summaryHtml = latest ? `
    ${chipsHtml}
    <div class="body-summary">
      <b>${toShownMeasure(measure, latest.value)}</b><span>${getMeasureUnit(measure)}</span>
      ${change ? `<small>${change > 0 ? "+" : "−"}${Math.abs(change)} since ${formatShortDate(series[0].date)}</small>` : ""}
    </div>
    ${buildBodyChartHtml(series, measure)}` : `<div class="insight-empty">⚖️</div>`;

  const latestEntry = getBodyEntries().at(-1);
  const formHtml = isBodyFormOpen ? `
    <div class="body-form">
      ${BODY_MEASURES.map((eachMeasure) => `
        <label><span>${eachMeasure.label}</span>
          <input class="body-input" data-measure="${eachMeasure.id}" type="text" inputmode="decimal" placeholder="${latestEntry?.[eachMeasure.id] ? toShownMeasure(eachMeasure, latestEntry[eachMeasure.id]) : getMeasureUnit(eachMeasure)}" autocomplete="off">
        </label>`).join("")}
      <button class="primary-button" data-insight-action="save-body">Save</button>
    </div>` : "";

  return `
    <div class="card body-card">
      ${summaryHtml}
      <button class="body-add-button" data-insight-action="toggle-body-form">${isBodyFormOpen ? "✕" : "+ Add"}</button>
      ${formHtml}
    </div>`;
}


// ============================================================
// Race countdown (a single quiet line at the top of Goals)
// ============================================================

export function buildRaceForecastHtml() {
  const forecast = getRaceForecast();
  if (!forecast) return "";
  const mood = forecast.minutesOverGoal === null ? "" : forecast.minutesOverGoal <= 1 ? "is-on-goal" : "is-behind-goal";
  return `
    <div class="card race-forecast ${mood}">
      <span class="race-forecast-count"><b>${forecast.daysToRace < 14 ? forecast.daysToRace : forecast.weeksToRace}</b><small>${forecast.daysToRace < 14 ? "days" : "wk"}</small></span>
      <span class="race-forecast-flag">🏁</span>
      ${forecast.predictedMinutes !== null ? `<span class="race-forecast-time"><b>${formatRaceClock(forecast.predictedMinutes)}</b>${forecast.goalMinutes ? `<small>goal ${formatRaceClock(forecast.goalMinutes)}</small>` : ""}</span>` : ""}
    </div>`;
}


// ============================================================
// Weekly recap (Today)
// ============================================================

// nextUpText: e.g. "Tue · D1", from the plan; left out when nothing is planned.
export function buildRecapCardHtml(nextUpText = "") {
  const recap = getWeeklyRecap();
  if (!recap) return "";
  return `
    <div class="card recap-card">
      <button class="recap-dismiss" data-insight-action="dismiss-recap" data-monday="${recap.mondayDate}" aria-label="Dismiss">✕</button>
      <div class="section-label">${recap.mondayDate === getMondayOfThisCentralWeek() ? "Your week" : "Last week"}</div>
      ${buildTotalsTilesHtml(recap.totals, { isCompact: true })}
      <div class="recap-notes">
        ${recap.bestCount ? `<span>✨ ${recap.bestCount}</span>` : ""}
        ${nextUpText ? `<span>Next ${escapeHtml(nextUpText)}</span>` : ""}
        <button data-week-share="open" data-monday="${recap.mondayDate}">Share</button>
      </div>
    </div>`;
}

// ============================================================
// Taps
// ============================================================

document.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-insight-action]");
  if (!actionButton) return;
  const action = actionButton.dataset.insightAction;
  if (action === "pick-measure") selectedBodyMeasureId = actionButton.dataset.measure;
  if (action === "toggle-body-form") isBodyFormOpen = !isBodyFormOpen;
  if (action === "dismiss-recap") dismissRecap(actionButton.dataset.monday);
  if (action === "save-body") {
    const numbersByMeasureId = {};
    for (const inputElement of document.querySelectorAll(".body-input")) {
      const typedText = inputElement.value.trim();
      if (typedText) numbersByMeasureId[inputElement.dataset.measure] = Number(typedText.replace(",", "."));
    }
    if (numbersByMeasureId.weightLbs) numbersByMeasureId.weightLbs = toStoredWeight(numbersByMeasureId.weightLbs);
    const validNumbers = Object.fromEntries(Object.entries(numbersByMeasureId).filter(([, number]) => number > 0));
    if (Object.keys(validNumbers).length) saveBodyEntry(getTodayCentralDate(), validNumbers);
    isBodyFormOpen = false;
    selectedBodyMeasureId = Object.keys(validNumbers)[0] ?? selectedBodyMeasureId;
  }
  redrawCurrentTab();
});
