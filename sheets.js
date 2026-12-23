// Every popup in the app, handled the same way:
//   1. While any popup is open, the page behind it is frozen (it can't scroll).
//   2. Each popup gets a drag bar at the top. Tap it, or drag it down, to close.
//   3. Scrolling inside a popup never closes it and never scrolls the page.
//   4. A row you tap grows into its detail page, and closing shrinks it back into the row.
//      Anything else slides up, and slides down again.
// Closing always goes through the popup's own close button, so each popup's own
// clean-up code still runs.

const POPUPS = [
  { overlayId: "move-sheet",   movingPartSelector: ".move-sheet-panel", closeButtonSelector: "[data-action='close-move']" },
  { overlayId: "info-sheet",   movingPartSelector: ".move-sheet-panel", closeButtonSelector: "[data-action='close-info']" },
  { overlayId: "move-picker",  movingPartSelector: ".picker-panel",     closeButtonSelector: "[data-picker-close]" },
  { overlayId: "search-sheet", movingPartSelector: ".picker-panel",     closeButtonSelector: "[data-search-close]" },
  { overlayId: "filter-sheet", movingPartSelector: ".picker-panel",     closeButtonSelector: "[data-filter-close]" },
  { overlayId: "plan-workout-picker", movingPartSelector: ".picker-panel", closeButtonSelector: "[data-action='close-plan-workout-picker']" },
  // Full-screen popups: the whole popup slides down, and the drag bar sits in the header.
  { overlayId: "log-sheet",    movingPartSelector: null, closeButtonSelector: "#cancel-log-button",           dragBarParentSelector: ".sheet-header" },
  { overlayId: "builder-sheet", movingPartSelector: null, closeButtonSelector: "#builder-close-button",     dragBarParentSelector: ".sheet-header" },
  { overlayId: "goal-sheet",   movingPartSelector: null, closeButtonSelector: "#goal-close-button", dragBarParentSelector: ".sheet-header" },
  { overlayId: "race-sheet",   movingPartSelector: null, closeButtonSelector: "[data-race-action='cancel-setup']", dragBarParentSelector: ".sheet-header" },
  { overlayId: "plan-sheet",   movingPartSelector: null, closeButtonSelector: "#plan-close-button", dragBarParentSelector: ".sheet-header" },
  { overlayId: "settings-sheet", movingPartSelector: null, closeButtonSelector: "[data-setting='close']", dragBarParentSelector: ".sheet-header" },
];

const DRAG_DISTANCE_THAT_CLOSES = 110;   // pixels pulled down
const FLICK_SPEED_THAT_CLOSES = 0.4;     // pixels per millisecond
const MOVEMENT_THAT_IS_STILL_A_TAP = 6;  // pixels

// ------------------------------------------------------------
// 1. Freeze the page while any popup (or the side menu) is open
// ------------------------------------------------------------

let pageScrollPositionBeforeLock = 0;
let isPageLocked = false;

function isAnyPopupOpen() {
  const anySheetOpen = POPUPS.some((popup) => !document.getElementById(popup.overlayId).hidden);
  const sideMenuOpen = !document.getElementById("side-menu").classList.contains("side-menu-closed");
  return anySheetOpen || sideMenuOpen;
}

// iPhone Safari ignores overflow: hidden on the body, so the body is pinned in place
// at its current scroll spot, then put back exactly there when the last popup closes.
function lockOrUnlockPage() {
  const shouldBeLocked = isAnyPopupOpen();
  if (shouldBeLocked === isPageLocked) return;
  isPageLocked = shouldBeLocked;
  const bodyStyle = document.body.style;
  if (shouldBeLocked) {
    pageScrollPositionBeforeLock = window.scrollY;
    bodyStyle.position = "fixed";
    bodyStyle.top = `-${pageScrollPositionBeforeLock}px`;
    bodyStyle.left = "0";
    bodyStyle.right = "0";
  } else {
    bodyStyle.position = "";
    bodyStyle.top = "";
    bodyStyle.left = "";
    bodyStyle.right = "";
    window.scrollTo(0, pageScrollPositionBeforeLock);
  }
}

// Going to another tab from a popup: the page opens at its top, not at the old spot.
export function forgetPageScroll() {
  pageScrollPositionBeforeLock = 0;
}

// Watch every popup open and close, so no open/close function has to remember to do this.
const popupWatcher = new MutationObserver(lockOrUnlockPage);
for (const popup of POPUPS) {
  popupWatcher.observe(document.getElementById(popup.overlayId), { attributes: true, attributeFilter: ["hidden"] });
}
popupWatcher.observe(document.getElementById("side-menu"), { attributes: true, attributeFilter: ["class"] });

// ------------------------------------------------------------
// 2. The drag bar
// ------------------------------------------------------------
// You can grab the drag bar or anywhere on the popup's header (not its buttons)
// and pull down. The popup follows your finger. Tapping the drag bar closes it.

const SPRING_BACK = "transform 0.32s cubic-bezier(0.32, 0.72, 0, 1)";
const SLIDE_AWAY_MILLISECONDS = 240;

function addDragBar(popup) {
  const overlayElement = document.getElementById(popup.overlayId);
  const movingElement = popup.movingPartSelector ? overlayElement.querySelector(popup.movingPartSelector) : overlayElement;
  const dragBarParent = popup.dragBarParentSelector ? overlayElement.querySelector(popup.dragBarParentSelector) : movingElement;
  const headerElement = movingElement.querySelector(".picker-header, .sheet-header");

  const dragBar = document.createElement("div");
  dragBar.className = "drag-bar";
  dragBar.setAttribute("role", "button");
  dragBar.setAttribute("aria-label", "Close");
  dragBar.innerHTML = `<span class="drag-bar-pill"></span>`;
  dragBarParent.prepend(dragBar);

  let dragStartY = null;
  let startedOnDragBar = false;
  let latestPull = 0;
  let lastMoveY = 0;
  let lastMoveTime = 0;
  let downwardSpeed = 0;
  let isFramePending = false;

  function showPull() {
    isFramePending = false;
    movingElement.style.transform = latestPull > 0 ? `translate3d(0, ${latestPull}px, 0)` : "";
  }

  function springBack() {
    movingElement.style.transition = SPRING_BACK;
    movingElement.style.transform = "";
  }

  popup.closeWithSlide = function closePopupWithSlide() {
    const easing = `${SLIDE_AWAY_MILLISECONDS}ms cubic-bezier(0.4, 0, 1, 1)`;
    movingElement.style.transition = `transform ${easing}`;
    movingElement.style.transform = "translate3d(0, 100%, 0)";
    if (movingElement !== overlayElement) {
      overlayElement.style.transition = `opacity ${easing}`;
      overlayElement.style.opacity = "0";
    }
    setTimeout(() => {
      overlayElement.querySelector(popup.closeButtonSelector).click();
      for (const element of [movingElement, overlayElement]) {
        element.style.transition = "";
        element.style.transform = "";
        element.style.opacity = "";
      }
    }, SLIDE_AWAY_MILLISECONDS);
  };

  function startDrag(event) {
    startedOnDragBar = dragBar.contains(event.target);
    // On the header, buttons (X, Cancel, Save, Reset) keep working as buttons.
    if (!startedOnDragBar && event.target.closest("button, input, a, select, textarea")) return;
    dragStartY = event.clientY;
    latestPull = 0;
    lastMoveY = event.clientY;
    lastMoveTime = event.timeStamp;
    downwardSpeed = 0;
    movingElement.style.transition = "none";
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event) {
    if (dragStartY === null) return;
    const elapsedMilliseconds = event.timeStamp - lastMoveTime;
    if (elapsedMilliseconds > 0) downwardSpeed = (event.clientY - lastMoveY) / elapsedMilliseconds;
    lastMoveY = event.clientY;
    lastMoveTime = event.timeStamp;
    latestPull = Math.max(0, event.clientY - dragStartY);
    if (!isFramePending) {
      isFramePending = true;
      requestAnimationFrame(showPull);
    }
  }

  function finishDrag(event) {
    if (dragStartY === null) return;
    const totalMovement = Math.abs(event.clientY - dragStartY);
    const finalPull = Math.max(0, event.clientY - dragStartY);
    dragStartY = null;
    const wasTapOnDragBar = startedOnDragBar && totalMovement < MOVEMENT_THAT_IS_STILL_A_TAP;
    const pulledFarOrFast = finalPull > DRAG_DISTANCE_THAT_CLOSES || (finalPull > 20 && downwardSpeed > FLICK_SPEED_THAT_CLOSES);
    if (wasTapOnDragBar || pulledFarOrFast) popup.closeWithSlide();
    else springBack();
  }

  function cancelDrag() {
    if (dragStartY === null) return;
    dragStartY = null;
    springBack();
  }

  for (const dragZone of [dragBar, headerElement].filter(Boolean)) {
    dragZone.addEventListener("pointerdown", startDrag);
    dragZone.addEventListener("pointermove", moveDrag);
    dragZone.addEventListener("pointerup", finishDrag);
    dragZone.addEventListener("pointercancel", cancelDrag);
  }
}

POPUPS.forEach(addDragBar);


// ------------------------------------------------------------
// 3. The shared detail page (#info-sheet): a title, then whatever the screen hands over
// ------------------------------------------------------------

const infoSheet = document.getElementById("info-sheet");

export function openInfoSheet(title, innerHtml) {
  const isAlreadyOpen = !infoSheet.hidden;
  document.getElementById("info-sheet-title").textContent = title;
  infoSheet.querySelector(".info-sheet-body").innerHTML = innerHtml;
  infoSheet.hidden = false;
  if (!isAlreadyOpen) infoSheet.querySelector(".move-sheet-panel").scrollTop = 0; // only works once it shows
}


// ------------------------------------------------------------
// 4. Rows grow into their detail page
// ------------------------------------------------------------
// The panel starts exactly over the tapped row (clipped to its size) and opens up to its own spot.
// The row's figure flies to the big figure. Closing plays the same thing backwards.

const THINGS_THAT_GROW = ".session-row, .goal-option, .left-tile, .week-day, .move-tile, .exercise-row, .today-goal, .plan-day-name, .flame-button, .crew-hero";
const SMALL_FIGURES = ".piece-ring, .soft-figure, .day-figure, .figure-stage, .goal-ring, .avatar";
const BIG_FIGURES = ".session-sheet-figure, .kind-sheet-top .piece-ring, #move-sheet-figure, .member-hero .avatar, .streak-hero .flame";
const GROW_TIMING = { duration: 360, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
const SHRINK_TIMING = { duration: 280, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };

const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let tappedThing = null;         // what the finger just tapped, until the tap is over
const thingsOpened = new Map(); // popup -> { thing, rowId } it grew out of

window.addEventListener("click", (event) => {
  tappedThing = event.target.closest?.(THINGS_THAT_GROW) ?? null;
  setTimeout(() => { tappedThing = null; });
}, { capture: true });

const isOnScreen = (rectangle) => rectangle.width > 0 && rectangle.bottom > 0 && rectangle.top < innerHeight;

// The row may have been redrawn while its page was open, so it is looked up again by its id.
function findThing({ thing, rowId }) {
  if (thing.isConnected) return thing;
  return rowId ? document.querySelector(`[data-row-id="${CSS.escape(rowId)}"]`) : null;
}

function playGrow(panel, thing, timing, isShrinking) {
  const rowBox = thing.getBoundingClientRect();
  const panelBox = panel.getBoundingClientRect();
  const lift = rowBox.top - panelBox.top;
  const cutRight = Math.max(panelBox.right - rowBox.right, 0);
  const cutBottom = Math.max(panelBox.height - rowBox.height, 0);
  const cutLeft = Math.max(rowBox.left - panelBox.left, 0);
  const play = (element, rowLook, pageLook) => element.animate(isShrinking ? [pageLook, rowLook] : [rowLook, pageLook], { ...timing, fill: "both" });

  const animations = [play(panel,
    { transform: `translateY(${lift}px)`, clipPath: `inset(0px ${cutRight}px ${cutBottom}px ${cutLeft}px round 20px)`, opacity: 1 },
    { transform: "translateY(0px)", clipPath: "inset(0px 0px 0px 0px round 24px)", opacity: 1 })];

  const smallFigure = thing.matches(SMALL_FIGURES) ? thing : thing.querySelector(SMALL_FIGURES);
  const bigFigure = panel.querySelector(BIG_FIGURES);
  if (smallFigure && bigFigure) {
    const from = smallFigure.getBoundingClientRect();
    const to = bigFigure.getBoundingClientRect();
    const moveX = from.left + from.width / 2 - (to.left + to.width / 2);
    const moveY = from.top + from.height / 2 - (to.top + to.height / 2 + lift);
    animations.push(play(bigFigure, { transform: `translate(${moveX}px, ${moveY}px) scale(${from.height / to.height})` }, { transform: "none" }));
  }
  for (const part of panel.querySelectorAll(".drag-bar, .picker-header, .info-sheet-body > *, .session-sheet > *, .move-sheet-panel > *")) {
    if (part.contains(bigFigure)) continue;
    animations.push(part.animate(isShrinking ? [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1 }], { duration: timing.duration, fill: "both" }));
  }
  return animations;
}

function growWhenOpened(popup) {
  const overlay = document.getElementById(popup.overlayId);
  const panel = overlay.querySelector(popup.movingPartSelector);
  new MutationObserver(() => {
    if (overlay.hidden) { thingsOpened.delete(popup); panel.style.animation = ""; return; }
    if (!tappedThing || isMotionReduced() || !isOnScreen(tappedThing.getBoundingClientRect())) return;
    thingsOpened.set(popup, { thing: tappedThing, rowId: tappedThing.dataset.rowId ?? tappedThing.closest("[data-row-id]")?.dataset.rowId });
    panel.style.animation = "none"; // instead of the usual slide up
    const animations = playGrow(panel, tappedThing, GROW_TIMING, false);
    animations[0].finished.then(() => animations.forEach((animation) => animation.cancel())).catch(() => {});
  }).observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
}
POPUPS.filter((popup) => ["info-sheet", "move-sheet"].includes(popup.overlayId)).forEach(growWhenOpened);

// The ✕ and the dim area around a popup: play the way out first, then really close it.
function closeNicely(popup) {
  const overlay = document.getElementById(popup.overlayId);
  const opened = thingsOpened.get(popup);
  const thing = opened && findThing(opened);
  if (!thing || !isOnScreen(thing.getBoundingClientRect())) { popup.closeWithSlide(); return; }
  const animations = playGrow(overlay.querySelector(popup.movingPartSelector), thing, SHRINK_TIMING, true);
  const fade = overlay.animate([{ backgroundColor: getComputedStyle(overlay).backgroundColor, backdropFilter: "blur(4px)" }, { backgroundColor: "transparent", backdropFilter: "blur(0px)" }], { ...SHRINK_TIMING, fill: "both" });
  setTimeout(() => {
    overlay.querySelector(popup.closeButtonSelector).click();
    [...animations, fade].forEach((animation) => animation.cancel());
  }, SHRINK_TIMING.duration);
}

let popupOnItsWayOut = null;
let whereFingerWentDown = null; // a finger that pressed a row before its menu opened isn't a tap on the dim area
document.addEventListener("pointerdown", (event) => { whereFingerWentDown = event.target; }, { capture: true });

window.addEventListener("click", (event) => {
  if (!event.isTrusted || isMotionReduced()) return; // the click that really closes it comes from the code above
  const popup = POPUPS.find(({ overlayId, movingPartSelector, closeButtonSelector }) => {
    const overlay = document.getElementById(overlayId);
    if (overlay.hidden || !overlay.contains(event.target)) return false;
    const isDimArea = movingPartSelector && event.target === overlay && whereFingerWentDown === overlay;
    return overlay === popupOnItsWayOut || isDimArea || event.target.closest(closeButtonSelector);
  });
  if (!popup) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const overlay = document.getElementById(popup.overlayId);
  if (overlay === popupOnItsWayOut) return;
  popupOnItsWayOut = overlay;
  setTimeout(() => { popupOnItsWayOut = null; }, SHRINK_TIMING.duration);
  closeNicely(popup);
}, { capture: true });
