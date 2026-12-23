// The Today tab: your week at a glance, then what is left of it. Nothing says what to do first; that is up to you.
//   Seven days    a tall day each, with a big colored figure for every workout you did
//   "9 left"      one number for the whole week
//   Tiles         one per kind of training (Swim, Strength, Physical therapy...). The ring has a piece per workout and
//                 fills as you do them. Tap a tile for its workouts, and check one off there.
// app.js hands over the days and the week's session items (see session-list.js); nothing here knows where they came from.
import { SPORT_COLORS, findActivityType } from "./store.js";
import { buildFigureSvg } from "./figures.js";
import { buildIconSvg } from "./icons.js";
import { buildRingAttributes } from "./ring-animation.js";
import { buildSessionRowHtml, rememberSessionItem } from "./session-list.js";
import { openInfoSheet } from "./sheets.js";
import { getGoalGroup } from "./goal-groups.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = document.getElementById("info-sheet");


// ============================================================
// Seven days
// ============================================================

const MOST_FIGURES_IN_A_DAY = 2; // a third workout turns the last figure into "+2"

function buildDayFiguresHtml({ workoutItems, isMarked }) {
  if (workoutItems.length === 0) return `<span class="day-figure is-empty">${isMarked ? buildIconSvg("check") : ""}</span>`;
  const shownItems = workoutItems.length > MOST_FIGURES_IN_A_DAY ? workoutItems.slice(0, MOST_FIGURES_IN_A_DAY - 1) : workoutItems;
  const hiddenCount = workoutItems.length - shownItems.length;
  return shownItems.map((item) => `<span class="day-figure" style="--type-color:${item.color}">${buildFigureSvg(item.moveId, { isStill: true })}</span>`).join("")
    + (hiddenCount ? `<span class="day-figure is-more">+${hiddenCount}</span>` : "");
}

// days: [{ date, name, isToday, isFuture, isMarked, tag, workoutItems }].
// Tap a day with a workout to see it. Tap an empty one (today or earlier) to mark it done, and again to undo.
export function buildWeekDaysHtml(days) {
  return `
    <div class="week-days">${days.map((day) => {
      const { date, name, workoutItems, isToday, isFuture, isMarked, tag } = day;
      workoutItems.forEach(rememberSessionItem);
      const dayOfMonth = Number(date.slice(-2));
      const attributes = workoutItems.length === 1 ? `data-open-session="${workoutItems[0].id}"`
        : workoutItems.length ? `data-action="open-day" data-date="${date}"`
        : isFuture ? "disabled" : `data-action="toggle-day-done" data-date="${date}"`;
      const whatHappened = workoutItems.map((item) => item.name).join(", ") || (isFuture ? "" : isMarked ? "undo done" : "mark done");
      return `
        <button class="week-day ${isToday ? "is-today" : ""} ${isFuture ? "is-future" : ""} ${isMarked ? "is-marked" : ""} ${workoutItems.length ? "is-active" : ""}" ${attributes}
          aria-label="${escapeHtml([`${name} ${dayOfMonth}`, tag, whatHappened].filter(Boolean).join(", "))}">
          <small>${tag || name.slice(0, 3)}</small>
          <b>${dayOfMonth}</b>
          ${buildDayFiguresHtml(day)}
        </button>`;
    }).join("")}
    </div>`;
}


// ============================================================
// Kinds of training
// ============================================================

const KIND_LOOKS = {
  swim:     { label: "Swim", get color() { return SPORT_COLORS.swim; }, moveId: "swim" },
  bike:     { label: "Bike", get color() { return SPORT_COLORS.bike; }, moveId: "bike" },
  run:      { label: "Run", get color() { return SPORT_COLORS.run; }, moveId: "run" },
  strength: { label: "Strength", get color() { return SPORT_COLORS.strength; } },
  therapy:  { get label() { return getGoalGroup("therapy").label; }, get color() { return SPORT_COLORS.kot; } },
};
const ENDURANCE_KINDS = ["swim", "bike", "run"];

let kindsById = new Map();          // what the tiles show now, so a tapped tile can find its workouts
const lastDoneCounts = new Map();   // kind -> how many were done when last drawn, so a new one can pop
let openKindId = null;

// Sorts the week's items into kinds: [{ id, label, color, moveId, items, countedItems, doneCount, leftCount, isOptional }].
// An optional workout is shown but never counts as left. Open workouts come first.
export function groupByKind(items) {
  const kindIds = [...new Set([...Object.keys(KIND_LOOKS), ...items.map((item) => item.kind)])];
  return kindIds.flatMap((id) => {
    const kindItems = items.filter((item) => item.kind === id);
    if (kindItems.length === 0) return [];
    const requiredItems = kindItems.filter((item) => !item.isOptional);
    const isOptional = requiredItems.length === 0;
    const countedItems = isOptional ? kindItems : requiredItems;
    const doneCount = countedItems.filter((item) => item.doneWorkout).length;
    const openFirst = [...kindItems.filter((item) => !item.doneWorkout), ...kindItems.filter((item) => item.doneWorkout)];
    const look = KIND_LOOKS[id];
    const names = new Set(kindItems.map((item) => item.name));
    // One workout under its own name ("Push Day") says more than "Strength". Sports keep their short name.
    const hasOwnName = names.size === 1 && !ENDURANCE_KINDS.includes(id) && id !== "therapy";
    return [{
      id, items: openFirst, countedItems, doneCount, isOptional,
      leftCount: isOptional ? 0 : countedItems.length - doneCount,
      label: hasOwnName ? kindItems[0].name : look?.label ?? findActivityType(id)?.name ?? "Other",
      color: look?.color ?? kindItems[0].color,
      moveId: look?.moveId ?? openFirst[0].moveId,
    }];
  });
}

const RING_RADIUS = 34;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const GAP_BETWEEN_PIECES = 14; // round ends reach into it, so it looks about half as wide

// A ring cut into one piece per workout (whole once all are done), with the kind's figure in the middle. The cuts are a mask over one plain ring, so it can glide.
function buildPieceRingHtml(kind, place) {
  const pieceCount = kind.countedItems.length;
  const pieceLength = RING_LENGTH / pieceCount - GAP_BETWEEN_PIECES;
  const shareDone = kind.doneCount / pieceCount;
  const cutAttributes = pieceLength > 1 && pieceCount > 1 && shareDone < 1 ? `stroke-dasharray="${pieceLength} ${GAP_BETWEEN_PIECES}" stroke-dashoffset="${-GAP_BETWEEN_PIECES / 2}"` : "";
  const maskId = `pieces-${place}-${kind.id}`;
  return `
    <span class="piece-ring ${shareDone === 1 ? "is-full" : ""}">
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="80" height="80"><circle cx="40" cy="40" r="${RING_RADIUS}" stroke="#fff" stroke-width="7" stroke-linecap="round" ${cutAttributes}/></mask>
        <g mask="url(#${maskId})">
          <circle class="piece-ring-track" cx="40" cy="40" r="${RING_RADIUS}"/>
          ${shareDone ? `<circle class="piece-ring-fill" cx="40" cy="40" r="${RING_RADIUS}" ${buildRingAttributes(`left:${place}:${kind.id}`, shareDone)} stroke-dasharray="${RING_LENGTH * shareDone} ${RING_LENGTH}"/>` : ""}
        </g>
      </svg>
      ${buildFigureSvg(kind.moveId, { isStill: true })}
      <i class="piece-ring-check">${buildIconSvg("check")}</i>
    </span>`;
}

const describeLeft = (kind) => (kind.doneCount === kind.countedItems.length ? "Done" : kind.isOptional ? "Optional" : `${kind.leftCount} left`);

function buildTileHtml(kind) {
  const isFresh = kind.doneCount > (lastDoneCounts.get(kind.id) ?? kind.doneCount);
  lastDoneCounts.set(kind.id, kind.doneCount);
  const isDone = kind.doneCount === kind.countedItems.length;
  return `
    <button class="left-tile ${isDone ? "is-done" : ""} ${isFresh ? "is-fresh" : ""}" style="--type-color:${kind.color}" data-kind-tile="${escapeHtml(kind.id)}"
      ${kind.items.length === 1 ? `data-open-session="${kind.items[0].id}"` : `data-open-kind="${escapeHtml(kind.id)}"`}>
      ${buildPieceRingHtml(kind, "tile")}
      <span class="left-tile-text"><strong>${escapeHtml(kind.label)}</strong><small>${describeLeft(kind)}</small></span>
    </button>`;
}

// Swim, bike and run stand side by side. Everything else goes two to a row, and a last one alone gets the full width.
function buildTilesHtml(kinds) {
  const enduranceKinds = kinds.filter((kind) => ENDURANCE_KINDS.includes(kind.id));
  const isTriathlon = enduranceKinds.length === ENDURANCE_KINDS.length;
  const otherKinds = isTriathlon ? kinds.filter((kind) => !enduranceKinds.includes(kind)) : kinds;
  return `
    ${isTriathlon ? `<div class="left-tiles is-three">${enduranceKinds.map(buildTileHtml).join("")}</div>` : ""}
    ${otherKinds.length ? `<div class="left-tiles">${otherKinds.map(buildTileHtml).join("")}</div>` : ""}`;
}

// "9 left this week" and the tiles. daysText: "1 of 5 days".
export function buildWeekLeftHtml(items, daysText) {
  items.forEach(rememberSessionItem);
  const kinds = groupByKind(items);
  kindsById = new Map(kinds.map((kind) => [kind.id, kind]));
  const requiredItems = items.filter((item) => !item.isOptional);
  const doneCount = requiredItems.filter((item) => item.doneWorkout).length;
  const leftCount = requiredItems.length - doneCount;
  const isFresh = kinds.some((kind) => kind.doneCount > (lastDoneCounts.get(kind.id) ?? kind.doneCount));
  return `
    <section class="week-left">
      <button class="left-headline ${isFresh ? "is-fresh" : ""}" data-action="go-tab" data-tab="week" data-view="schedule">
        <b>${leftCount || buildIconSvg("check")}</b>
        <span><strong>${leftCount ? "left this week" : "Week done"}</strong><small>${doneCount} of ${requiredItems.length} done · ${daysText}</small></span>
        <span class="chevron">›</span>
      </button>
      ${buildTilesHtml(kinds)}
    </section>`;
}

// Nothing on the plan: one line, and a button to change that.
export function buildNothingLeftHtml({ title, detail = "", buttonHtml }) {
  kindsById = new Map();
  return `
    <section class="week-left is-empty">
      <h2 class="display-title">${escapeHtml(title)}</h2>
      ${detail ? `<p>${escapeHtml(detail)}</p>` : ""}
      ${buttonHtml}
    </section>`;
}


// ============================================================
// A kind's page: its workouts, each with a ring to check off
// ============================================================

function drawKindSheet(kind) {
  openInfoSheet(kind.label, `
    <div class="kind-sheet" style="--type-color:${kind.color}">
      <div class="kind-sheet-top">${buildPieceRingHtml(kind, "sheet")}<p>${describeLeft(kind)}</p></div>
      <div class="card session-card">${kind.items.map((item) => buildSessionRowHtml(item, { hasFigure: false })).join("")}</div>
    </div>`);
}

// After something on the page changed (a workout taken off the plan), show the new list.
export function redrawOpenKindSheet() {
  if (infoSheet.hidden || !infoSheet.querySelector(".kind-sheet")) return;
  const kind = kindsById.get(openKindId);
  if (kind) drawKindSheet(kind); else infoSheet.hidden = true;
}

document.addEventListener("click", (event) => {
  const { openKind } = event.target.closest("[data-open-kind]")?.dataset ?? {};
  if (!openKind) return;
  openKindId = openKind;
  drawKindSheet(kindsById.get(openKind));
});

// Checking one off closes the page first, so you see its ring fill on Today.
infoSheet.addEventListener("click", (event) => {
  if (event.target.closest(".kind-sheet [data-quick]")) infoSheet.hidden = true;
}, { capture: true });
