// The quiet extras: new-bests feed (the Bests page of Progress), the race forecast line (its Goals page),
// and the weekly recap card (Today). All soft, folded or small; none of it asks for attention.
import { findActivityType } from "./store.js";
import { buildIconSvg } from "./icons.js";
import { findMoveIdForActivityType } from "./figures.js";
import { buildInfoRowHtml } from "./session-list.js";
import { getMondayOfThisCentralWeek } from "./dates.js";
import { buildTotalsTilesHtml } from "./week-stats.js";
import { formatRaceClock } from "./race-plan-screens.js";
import { redrawCurrentTab } from "./app.js";
import {
  findBestsTimeline, getNewBestKeysNotYetSeen, markAllBestsSeen,
  getRaceForecast, getWeeklyRecap, dismissRecap,
} from "./insights.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const formatShortDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const MAX_BESTS_SHOWN = 40;

// ============================================================
// New bests feed
// ============================================================

export function buildBestsViewHtml() {
  const bests = findBestsTimeline().slice(0, MAX_BESTS_SHOWN);
  if (bests.length === 0) return `<div class="card insight-empty">${buildIconSvg("best")}</div>`;
  const freshKeys = new Set(getNewBestKeysNotYetSeen());
  setTimeout(markAllBestsSeen, 2500); // the soft glow shows once, then they are no longer new
  return `
    <div class="card session-card">
      ${bests.map((best) => {
        const activityType = findActivityType(best.activityTypeId);
        return buildInfoRowHtml({
          name: best.title, detailHtml: formatShortDate(best.date), color: activityType?.color ?? "#5b6b78", moveId: findMoveIdForActivityType(best.activityTypeId, activityType?.name),
          rightHtml: `<b class="row-value">${escapeHtml(best.valueText)}</b>`, extraClass: freshKeys.has(best.key) ? "is-fresh" : "",
        });
      }).join("")}
    </div>`;
}

// The bests a log just made, once (called after a workout is saved).
export function takeNewBests() {
  const newKeys = getNewBestKeysNotYetSeen();
  const newBests = findBestsTimeline().filter((best) => newKeys.includes(best.key));
  if (newBests.length) markAllBestsSeen();
  return newBests;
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
      <span class="race-forecast-flag">${buildIconSvg("flag")}</span>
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
      <button class="recap-dismiss" data-insight-action="dismiss-recap" data-monday="${recap.mondayDate}" aria-label="Dismiss">${buildIconSvg("close")}</button>
      <div class="section-label">${recap.mondayDate === getMondayOfThisCentralWeek() ? "Your week" : "Last week"}</div>
      ${buildTotalsTilesHtml(recap.totals, { isCompact: true })}
      <div class="recap-notes">
        ${recap.bestCount ? `<span>${buildIconSvg("best")} ${recap.bestCount}</span>` : ""}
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
  if (action === "dismiss-recap") dismissRecap(actionButton.dataset.monday);
  redrawCurrentTab();
});
