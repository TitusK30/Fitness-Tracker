// One calm look for everything you plan to do, shared by Today, Plan and the race week:
//   a row (small figure, name, one quiet line, a ring to tap when it's done),
//   a focus card (the one thing to do now), and
//   a sheet that slides up with the details when you tap a row.
// The screens hand over plain "session items"; nothing here knows where an item came from.
//
// A session item:
//   id             unique text, e.g. "race:1:3.0"
//   name, detail   "Long run", "3 mi · 33–36 min"
//   color, moveId  its type color and stick figure
//   doneWorkout    the logged workout that checked it off, or null
//   logAttributes  data-... attributes that log it (see buildDoneAndEditButtonsHtml), or "" when it can't be logged now
//   buildSheetHtml the extra details for the sheet (targets, moves), optional
//   sheetButtonsHtml  extra quiet buttons at the bottom of the sheet, optional
//   sheetActions   the row of symbol buttons at the bottom (see buildActionRowHtml in icons.js), optional
import { getCentralDate, getTodayCentralDate } from "./dates.js";
import { buildFigureSvg } from "./figures.js";
import { buildActionRowHtml } from "./icons.js";
import { buildRingAttributes } from "./ring-animation.js";
import { HAPTIC_TAP_HTML } from "./haptics.js";
import { openInfoSheet } from "./sheets.js";
import { buildDoneAndEditButtonsHtml, describeLoggedWorkout } from "./app.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = document.getElementById("info-sheet");

const itemsById = new Map();   // every item drawn so far, so a tapped row can find its details
let openSheetItemId = null;


// ============================================================
// Pieces
// ============================================================

// A still stick figure on a soft circle of its type color.
export function buildSoftFigureHtml(moveId, color) {
  return `<span class="soft-figure" style="--type-color:${color}">${buildFigureSvg(moveId, { isStill: true })}</span>`;
}

// A ring that fills with shareDone (0 to 1). Full = a solid circle with a check.
// With a ringKey, a part-filled ring glides to its new share.
export function buildCheckRingHtml(shareDone, ringKey = "") {
  const ringLength = 2 * Math.PI * 16;
  const isFull = shareDone >= 1;
  return `
    <svg class="check-ring ${isFull ? "is-full" : ""}" viewBox="0 0 40 40" aria-hidden="true">
      <circle class="check-ring-track" cx="20" cy="20" r="16"/>
      ${shareDone > 0 && !isFull ? `<circle class="check-ring-fill" ${ringKey ? buildRingAttributes(ringKey, shareDone) : ""} cx="20" cy="20" r="16" stroke-dasharray="${ringLength * shareDone} ${ringLength}"/>` : ""}
      <path class="check-ring-mark" d="M13.5 20.5l4.5 4.5 8.5-9.5"/>
    </svg>`;
}

// ["8 × 50 yd", "15–18 min"] as big numbers, each with its small grey word under it. Text with no number stays small.
export function buildBigNumbersHtml(texts) {
  return `<span class="big-numbers">${texts.filter(Boolean).map((text) => {
    const [, number, unit] = String(text).match(/^([\d.,:–× ]*\d) ?(.*)$/) ?? [];
    return number ? `<span class="big-number"><b>${escapeHtml(number)}</b><small>${escapeHtml(unit)}</small></span>`
      : `<small class="big-numbers-word">${escapeHtml(text)}</small>`;
  }).join("")}</span>`;
}

// The ring as a button. Open: logs the item as planned. Done: opens its sheet. Not loggable (another week): just the ring.
export function buildRingButtonHtml(item, { shareDone = item.doneWorkout ? 1 : 0, ringId = item.id } = {}) {
  if (item.doneWorkout) return `<button class="ring-button" data-open-session="${item.id}" aria-label="${escapeHtml(item.name)}, done">${buildCheckRingHtml(1)}</button>`;
  if (!item.logAttributes) return `<span class="ring-button is-quiet">${buildCheckRingHtml(shareDone, ringId)}</span>`;
  return `<button class="ring-button" ${item.logAttributes} data-quick="1" data-ring-id="${ringId}" data-label="${escapeHtml(item.name)}" data-color="${item.color}"
    aria-label="Done: ${escapeHtml(item.name)}">${buildCheckRingHtml(shareDone, ringId)}${HAPTIC_TAP_HTML}</button>`;
}

// "Today · 45 min" or "Mon · 45 min" for a finished item.
function describeWhenDone(workout) {
  const doneDate = getCentralDate(workout.performedAt);
  const dayText = doneDate === getTodayCentralDate() ? "Today"
    : new Date(`${doneDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" });
  return [dayText, workout.durationMinutes && `${Math.round(workout.durationMinutes)} min`].filter(Boolean).join(" · ");
}


// ============================================================
// Row and focus card
// ============================================================

// Remembers an item so tapping data-open-session="its id" can show its sheet.
export function rememberSessionItem(item) {
  itemsById.set(item.id, item);
  return item;
}

export function getSessionItem(itemId) {
  return itemsById.get(itemId);
}

export function buildSessionRowHtml(item, { hasFigure = true } = {}) {
  rememberSessionItem(item);
  return `
    <div class="session-row ${item.doneWorkout ? "is-done" : ""}" data-row-id="${item.id}" style="--type-color:${item.color}">
      <button class="session-row-main" data-open-session="${item.id}">
        ${hasFigure ? buildSoftFigureHtml(item.moveId, item.color) : ""}
        <span class="session-row-text">
          <strong>${escapeHtml(item.name)}</strong>
          <small>${escapeHtml(item.doneWorkout ? describeWhenDone(item.doneWorkout) : item.detail)}</small>
        </span>
      </button>
      ${buildRingButtonHtml(item)}
    </div>`;
}

// The same row for things you don't check off: a past workout, a goal, a medal, a record.
// attributes say what a tap does. rightHtml sits at the end (a ring, a value); without it there is an arrow.
export function buildInfoRowHtml({ name, detailHtml, color, moveId, figureHtml = buildSoftFigureHtml(moveId, color), attributes = "", rowId = "", rightHtml = `<span class="chevron">›</span>`, extraClass = "" }) {
  const tag = attributes ? "button" : "div";
  return `
    <div class="session-row ${extraClass}" ${rowId ? `data-row-id="${rowId}"` : ""} style="--type-color:${color}">
      <${tag} class="session-row-main" ${attributes}>
        ${figureHtml}
        <span class="session-row-text"><strong>${escapeHtml(name)}</strong>${detailHtml ? `<small>${detailHtml}</small>` : ""}</span>
        <span class="session-row-end">${rightHtml}</span>
      </${tag}>
    </div>`;
}

// The one thing to do now: big figure, name, one line, ✓ Done. Tap the top for its details.
export function buildFocusCardHtml(item, label) {
  rememberSessionItem(item);
  return `
    <div class="focus-card" data-row-id="${item.id}" style="--type-color:${item.color}">
      <button class="focus-card-main" data-open-session="${item.id}">
        <span class="focus-card-text">
          <small>${escapeHtml(label)}</small>
          <strong class="display-title">${escapeHtml(item.name)}</strong>
          ${buildBigNumbersHtml(item.detail.split(" · "))}
        </span>
        <span class="focus-card-figure">${buildFigureSvg(item.moveId, { isStill: true })}</span>
      </button>
      ${buildDoneAndEditButtonsHtml(item.logAttributes, item.name, item.color)}
    </div>`;
}

// "This week 4 of 11 ›": opens the Plan tab.
export function buildWeekLinkHtml(doneCount, totalCount) {
  const shareDone = doneCount / totalCount;
  return `
    <button class="week-link" data-action="go-tab" data-tab="week">
      <span>This week</span>
      <span class="week-link-bar"><span ${buildRingAttributes("week-link", shareDone)} style="width:${shareDone * 100}%"></span></span>
      <span class="week-link-count"><b>${doneCount}</b> of ${totalCount}</span>
      <span class="chevron">›</span>
    </button>`;
}

// A quiet line that folds open: icon, label, a short value, ›. toggleAttributes says which click handler opens it.
export function buildFoldHtml({ iconPath, label, value = "", isOpen, toggleAttributes, bodyHtml }) {
  return `
    <div class="fold ${isOpen ? "is-expanded" : ""}">
      <button class="fold-toggle" ${toggleAttributes} aria-expanded="${isOpen}">
        <svg class="fold-icon" viewBox="0 0 24 24" aria-hidden="true">${iconPath}</svg>
        <span class="fold-label">${escapeHtml(label)}</span>
        <span class="fold-value">${escapeHtml(value)}</span>
        <span class="chevron">›</span>
      </button>
      <div class="goal-details"><div class="goal-details-inner">${bodyHtml}</div></div>
    </div>`;
}

// Opens or closes a fold in place, so it slides instead of jumping.
export function toggleFold(toggleButton, isOpen) {
  toggleButton.closest(".fold").classList.toggle("is-expanded", isOpen);
  toggleButton.setAttribute("aria-expanded", isOpen);
}


// ============================================================
// The details sheet
// ============================================================

// Every detail page is built the same way: figure, numbers, the details, then the buttons.
// A finished one shows what you really did.
function drawSessionSheet(item) {
  const logged = item.doneWorkout ? describeLoggedWorkout(item.doneWorkout) : null;
  const numbers = logged ? logged.numbers : item.detail.split(" · ");
  const actions = logged ? logged.actions : item.sheetActions;
  openInfoSheet(item.name, `
    <div class="session-sheet" style="--type-color:${item.color}">
      <span class="session-sheet-figure">${buildFigureSvg(item.moveId)}</span>
      ${logged ? `<p class="session-sheet-when">${escapeHtml(logged.whenText)}</p>` : ""}
      <div class="session-sheet-detail">${buildBigNumbersHtml(numbers)}</div>
      ${logged?.detailsHtml ?? ""}
      ${item.buildSheetHtml?.() ?? ""}
      ${item.sheetButtonsHtml?.trim() ? `<div class="session-sheet-links">${item.sheetButtonsHtml}</div>` : ""}
      ${actions?.length ? buildActionRowHtml(actions) : ""}
      ${!logged && item.logAttributes ? `<div class="popup-bar" data-closes-sheet>${buildDoneAndEditButtonsHtml(item.logAttributes, item.name, item.color)}</div>` : ""}
    </div>`);
}

export function openSessionSheet(itemId) {
  const item = itemsById.get(itemId);
  if (!item) return;
  openSheetItemId = itemId;
  drawSessionSheet(item);
}

// After a move is checked off inside the sheet, show the new check.
export function redrawOpenSessionSheet() {
  if (infoSheet.hidden || !infoSheet.querySelector(".session-sheet-figure") || !itemsById.has(openSheetItemId)) return;
  drawSessionSheet(itemsById.get(openSheetItemId));
}

document.addEventListener("click", (event) => {
  const openButton = event.target.closest("[data-open-session]");
  if (openButton) openSessionSheet(openButton.dataset.openSession);

  // A tapped ring pops, and the next focus card floats in, once the tab has been redrawn.
  const { ringId } = event.target.closest(".ring-button[data-quick]")?.dataset ?? {};
  const isFocusDone = event.target.closest(".focus-card [data-quick]");
  if (ringId || isFocusDone) setTimeout(() => {
    if (ringId) document.querySelector(`[data-ring-id="${CSS.escape(ringId)}"], .ring-button[data-open-session="${CSS.escape(ringId)}"]`)?.classList.add("just-tapped");
    if (isFocusDone) document.querySelector(".today-card")?.classList.add("is-fresh");
  });
});

// Buttons that lead somewhere else close the sheet first (before their own handler runs).
infoSheet.addEventListener("click", (event) => {
  const closingArea = event.target.closest("[data-closes-sheet]");
  if (closingArea && event.target.closest("button")) infoSheet.hidden = true;
}, { capture: true });
