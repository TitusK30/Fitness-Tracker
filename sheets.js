// Every popup in the app, handled the same way:
//   1. While any popup is open, the page behind it is frozen (it can't scroll).
//   2. Each popup gets a drag bar at the top. Tap it, or drag it down, to close.
//   3. Scrolling inside a popup never closes it and never scrolls the page.
// Closing always goes through the popup's own close button, so each popup's own
// clean-up code still runs.

const POPUPS = [
  { overlayId: "move-sheet",   movingPartSelector: ".move-sheet-panel", closeButtonSelector: "[data-action='close-move']" },
  { overlayId: "info-sheet",   movingPartSelector: ".move-sheet-panel", closeButtonSelector: "[data-action='close-info']" },
  { overlayId: "move-picker",  movingPartSelector: ".picker-panel",     closeButtonSelector: "[data-picker-close]" },
  { overlayId: "filter-sheet", movingPartSelector: ".picker-panel",     closeButtonSelector: "[data-filter-close]" },
  { overlayId: "plan-workout-picker", movingPartSelector: ".picker-panel", closeButtonSelector: "[data-action='close-plan-workout-picker']" },
  // Full-screen popups: the whole popup slides down, and the drag bar sits in the header.
  { overlayId: "log-sheet",    movingPartSelector: null, closeButtonSelector: "#cancel-log-button",           dragBarParentSelector: ".sheet-header" },
  { overlayId: "goal-sheet",   movingPartSelector: null, closeButtonSelector: "[data-goal-action='cancel-goal']", dragBarParentSelector: ".sheet-header" },
  { overlayId: "race-sheet",   movingPartSelector: null, closeButtonSelector: "[data-race-action='cancel-setup']", dragBarParentSelector: ".sheet-header" },
  { overlayId: "plan-sheet",   movingPartSelector: null, closeButtonSelector: "[data-builder-action='cancel']", dragBarParentSelector: ".sheet-header" },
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

  function closePopupWithSlide() {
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
  }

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
    if (wasTapOnDragBar || pulledFarOrFast) closePopupWithSlide();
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
