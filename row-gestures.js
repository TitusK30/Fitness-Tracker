// Finger shortcuts on workout rows and cards (anything with data-row-id):
//   swipe right     = done
//   swipe left      = Edit and Delete slide out
//   press and hold  = a menu with everything (Edit, Duplicate, Move, Delete)
// Each screen says what its rows can do with setRowActionsFinder. Nothing here changes data itself.
import { openActionMenu, buildActionIconSvg } from "./action-menu.js";
import { buzz } from "./haptics.js";

const HOLD_MILLISECONDS = 450;
const MOVEMENT_BEFORE_SWIPE = 10;     // pixels
const SWIPE_THAT_MARKS_DONE = 96;
const SWIPE_BUTTON_WIDTH = 78;
const actionFinders = {};             // "log" -> (rowId) => { title, runDone, actions }

// The part of a row id before the first ":" picks the finder ("race:3:1.0" -> "race").
// A finder returns { title, runDone (or null), actions: [{ id, label, run, isDanger }] }, or null.
// hasHoldMenu: false leaves press and hold to dragging (the workout builder).
export function setRowActionsFinder(prefix, findActions) {
  actionFinders[prefix] = findActions;
}

function findRowActions(row) {
  const { rowId } = row.dataset;
  return actionFinders[rowId.split(":")[0]]?.(rowId, row) ?? null;
}

let touch = null;                     // the finger that is down: { row, rowActions, startX, startY, startOffset, isSwiping }
let openRow = null;                   // the row whose Edit / Delete are showing
let shouldIgnoreNextClick = false;    // lifting the finger after a swipe or a hold is not a tap

function placeRow(row, offset) {
  row.style.setProperty("--swipe-offset", `${offset}px`);
  row.style.setProperty("--swipe-width", `${Math.abs(offset)}px`);
  row.classList.toggle("is-swiped-right", offset > 0);
  row.classList.toggle("is-past-done", offset >= SWIPE_THAT_MARKS_DONE);
}

function closeRow(row) {
  if (!row) return;
  if (row === openRow) openRow = null;
  row.classList.remove("is-swiping");
  placeRow(row, 0);
  setTimeout(() => {
    if (row === openRow || row === touch?.row) return;
    row.querySelector(":scope > .swipe-strip")?.remove();
    row.classList.remove("has-swipe");
  }, 220);
}

const getSwipeButtons = (rowActions) => rowActions.actions.filter((action) => ["edit", "delete"].includes(action.id));

function addSwipeStrip(row, rowActions) {
  row.querySelector(":scope > .swipe-strip")?.remove();
  const strip = document.createElement("div");
  strip.className = "swipe-strip";
  strip.innerHTML = `
    <span class="swipe-done">✓</span>
    <span class="swipe-buttons">${getSwipeButtons(rowActions).map((action) => `
      <button type="button" class="${action.isDanger ? "is-danger" : ""}" data-swipe-action="${action.id}">${buildActionIconSvg(action.id)}<small>${action.swipeLabel ?? (action.id === "edit" ? "Edit" : "Delete")}</small></button>`).join("")}</span>`;
  row.append(strip);
  row.classList.add("has-swipe");
}

document.addEventListener("pointerdown", (event) => {
  shouldIgnoreNextClick = false;
  if (event.target.closest(".swipe-strip")) return;
  const row = event.target.closest("[data-row-id]");
  if (openRow && openRow !== row) {
    closeRow(openRow);
    shouldIgnoreNextClick = true; // the first tap elsewhere only puts the row back
    return;
  }
  if (!row || !event.isPrimary || event.button > 0) return;
  const rowActions = findRowActions(row);
  if (!rowActions) return;
  touch = {
    row, rowActions, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, isSwiping: false,
    startOffset: row === openRow ? -SWIPE_BUTTON_WIDTH * getSwipeButtons(rowActions).length : 0,
    holdTimer: rowActions.hasHoldMenu === false ? null : setTimeout(openHeldMenu, HOLD_MILLISECONDS),
  };
});

function openHeldMenu() {
  const { row, rowActions } = touch;
  touch = null;
  shouldIgnoreNextClick = true;
  closeRow(row);
  if (!rowActions.actions.length) return;
  buzz(12);
  openActionMenu(rowActions.title, rowActions.actions);
}

function forgetTouch() {
  clearTimeout(touch?.holdTimer);
  touch = null;
}

document.addEventListener("pointermove", (event) => {
  if (!touch || event.pointerId !== touch.pointerId) return;
  if (touch.row.classList.contains("is-dragging")) { forgetTouch(); return; }
  const movedX = event.clientX - touch.startX;
  const movedY = event.clientY - touch.startY;
  if (!touch.isSwiping) {
    if (Math.hypot(movedX, movedY) < MOVEMENT_BEFORE_SWIPE) return;
    if (Math.abs(movedX) < Math.abs(movedY) * 1.3) { forgetTouch(); return; } // scrolling the page
    clearTimeout(touch.holdTimer);
    touch.isSwiping = true;
    touch.row.setPointerCapture(event.pointerId);
    if (touch.row !== openRow) addSwipeStrip(touch.row, touch.rowActions);
    touch.row.classList.add("is-swiping");
  }
  // Past the last useful spot the row only gives a little, like a rubber band.
  const farthestLeft = -SWIPE_BUTTON_WIDTH * getSwipeButtons(touch.rowActions).length;
  const farthestRight = touch.rowActions.runDone ? SWIPE_THAT_MARKS_DONE + 20 : 0;
  let offset = touch.startOffset + movedX;
  if (offset < farthestLeft) offset = farthestLeft + (offset - farthestLeft) * 0.2;
  if (offset > farthestRight) offset = farthestRight + (offset - farthestRight) * 0.2;
  const wasPastDone = touch.offset >= SWIPE_THAT_MARKS_DONE;
  if (!wasPastDone && offset >= SWIPE_THAT_MARKS_DONE && touch.rowActions.runDone) buzz(10);
  touch.offset = offset;
  placeRow(touch.row, offset);
});

document.addEventListener("pointerup", (event) => {
  if (!touch || event.pointerId !== touch.pointerId) return;
  const { row, rowActions, isSwiping, offset } = touch;
  forgetTouch();
  if (!isSwiping) {
    if (row === openRow) { closeRow(row); shouldIgnoreNextClick = true; }
    return;
  }
  shouldIgnoreNextClick = true;
  row.classList.remove("is-swiping");
  const buttonsWidth = SWIPE_BUTTON_WIDTH * getSwipeButtons(rowActions).length;
  if (buttonsWidth && offset < -buttonsWidth * 0.45) {
    openRow = row;
    placeRow(row, -buttonsWidth);
    return;
  }
  closeRow(row);
  if (rowActions.runDone && offset >= SWIPE_THAT_MARKS_DONE) rowActions.runDone();
});

document.addEventListener("pointercancel", (event) => {
  if (!touch || event.pointerId !== touch.pointerId) return;
  const { row, isSwiping } = touch;
  forgetTouch();
  if (isSwiping) closeRow(row);
});

// On window, so it hears the tap before anything else does.
window.addEventListener("click", (event) => {
  const swipeButton = event.target.closest("[data-swipe-action]");
  if (swipeButton) {
    const row = swipeButton.closest("[data-row-id]");
    const action = findRowActions(row).actions.find((each) => each.id === swipeButton.dataset.swipeAction);
    event.stopImmediatePropagation();
    closeRow(row);
    action.run();
    return;
  }
  if (!event.isTrusted || !shouldIgnoreNextClick) return;
  shouldIgnoreNextClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, { capture: true });

// A right click (or Android's own long press) opens the same menu instead of the browser's.
document.addEventListener("contextmenu", (event) => {
  if (event.target.closest("[data-row-id]")) event.preventDefault();
});
