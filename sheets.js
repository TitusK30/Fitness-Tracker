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
  // Full-screen popups: the whole popup slides down, and the drag bar sits in the header.
  { overlayId: "log-sheet",    movingPartSelector: null, closeButtonSelector: "#cancel-log-button",           dragBarParentSelector: ".sheet-header" },
  { overlayId: "goal-sheet",   movingPartSelector: null, closeButtonSelector: "[data-goal-action='cancel-goal']", dragBarParentSelector: ".sheet-header" },
];

const DRAG_DISTANCE_THAT_CLOSES = 110;   // pixels pulled down
const FLICK_SPEED_THAT_CLOSES = 0.6;     // pixels per millisecond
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

function addDragBar(popup) {
  const overlayElement = document.getElementById(popup.overlayId);
  const movingElement = popup.movingPartSelector ? overlayElement.querySelector(popup.movingPartSelector) : overlayElement;
  const dragBarParent = popup.dragBarParentSelector ? overlayElement.querySelector(popup.dragBarParentSelector) : movingElement;

  const dragBar = document.createElement("div");
  dragBar.className = "drag-bar";
  dragBar.setAttribute("role", "button");
  dragBar.setAttribute("aria-label", "Close");
  dragBar.innerHTML = `<span class="drag-bar-pill"></span>`;
  dragBarParent.prepend(dragBar);

  let dragStartY = null;
  let lastMoveY = 0;
  let lastMoveTime = 0;
  let downwardSpeed = 0;

  function pullDistance(currentY) {
    return Math.max(0, currentY - dragStartY);
  }

  function closePopupWithSlide() {
    movingElement.style.transition = "transform 0.2s ease-in";
    movingElement.style.transform = "translateY(100%)";
    setTimeout(() => {
      overlayElement.querySelector(popup.closeButtonSelector).click();
      movingElement.style.transition = "";
      movingElement.style.transform = "";
    }, 200);
  }

  dragBar.addEventListener("pointerdown", (event) => {
    dragStartY = event.clientY;
    lastMoveY = event.clientY;
    lastMoveTime = event.timeStamp;
    downwardSpeed = 0;
    movingElement.style.transition = "none";
    dragBar.setPointerCapture(event.pointerId);
  });

  dragBar.addEventListener("pointermove", (event) => {
    if (dragStartY === null) return;
    const elapsedMilliseconds = event.timeStamp - lastMoveTime;
    if (elapsedMilliseconds > 0) downwardSpeed = (event.clientY - lastMoveY) / elapsedMilliseconds;
    lastMoveY = event.clientY;
    lastMoveTime = event.timeStamp;
    movingElement.style.transform = `translateY(${pullDistance(event.clientY)}px)`;
  });

  function finishDrag(event) {
    if (dragStartY === null) return;
    const finalPull = pullDistance(event.clientY);
    const totalMovement = Math.abs(event.clientY - dragStartY);
    dragStartY = null;
    const wasTap = totalMovement < MOVEMENT_THAT_IS_STILL_A_TAP;
    const pulledFarOrFast = finalPull > DRAG_DISTANCE_THAT_CLOSES || (finalPull > 30 && downwardSpeed > FLICK_SPEED_THAT_CLOSES);
    if (wasTap || pulledFarOrFast) {
      closePopupWithSlide();
    } else {
      // Not far enough: spring back up.
      movingElement.style.transition = "transform 0.22s ease-out";
      movingElement.style.transform = "";
    }
  }
  dragBar.addEventListener("pointerup", finishDrag);
  dragBar.addEventListener("pointercancel", () => {
    dragStartY = null;
    movingElement.style.transition = "transform 0.22s ease-out";
    movingElement.style.transform = "";
  });
}

POPUPS.forEach(addDragBar);
