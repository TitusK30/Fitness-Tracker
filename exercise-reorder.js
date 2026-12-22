// Changing the order of exercises, in the log form (.lift-line) and the workout builder (.build-row).
// Drag the grip on a card, or tap the ▲ ▼ buttons. In the builder you can also hold a row anywhere and then drag it.
// The saved order is simply the order of the cards on screen, read top to bottom.

const CARD_SELECTOR = ".lift-line, .build-row";
const SCROLL_AREA_SELECTOR = "#log-sheet, #builder-sheet";
const HOLD_MILLISECONDS = 280;     // holding a row this long picks it up
const MOVEMENT_THAT_ENDS_A_HOLD = 8;
const EDGE_ZONE_PIXELS = 70;       // finger this close to the top/bottom edge scrolls the sheet
const FASTEST_SCROLL_PER_FRAME = 14;
const SLIDE_MILLISECONDS = 180;

// Slides a card from where it was drawn before to where it is now (so moves look smooth, not jumpy).
function slideFromOldSpot(card, oldTop) {
  const distanceMoved = oldTop - card.offsetTop;
  if (!distanceMoved) return;
  card.animate(
    [{ transform: `translateY(${distanceMoved}px)` }, { transform: "translateY(0)" }],
    { duration: SLIDE_MILLISECONDS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
}

// Tells the workout sheet the order changed (supersets are checked again).
function announceNewOrder(card) {
  card.dispatchEvent(new CustomEvent("lines-reordered", { bubbles: true }));
}

// ---------- ▲ ▼ buttons ----------

document.addEventListener("click", (event) => {
  const moveButton = event.target.closest("[data-move-line]");
  if (!moveButton) return;
  const card = moveButton.closest(".lift-line");
  const isMovingUp = moveButton.dataset.moveLine === "up";
  const neighborCard = isMovingUp ? card.previousElementSibling : card.nextElementSibling;
  if (!neighborCard) return;

  const cardOldTop = card.offsetTop;
  const neighborOldTop = neighborCard.offsetTop;
  if (isMovingUp) neighborCard.before(card);
  else neighborCard.after(card);
  slideFromOldSpot(card, cardOldTop);
  slideFromOldSpot(neighborCard, neighborOldTop);
  navigator.vibrate?.(8);
  announceNewOrder(card);
});

// ---------- Drag by the grip ----------
// The card follows your finger. When its middle passes a neighbor's middle, they swap.
// Near the top or bottom edge, the sheet scrolls so you can drag far.

let draggedCard = null;
let dragPointerId = null;
let latestFingerY = 0;          // on screen
let cardTopAtStart = 0;         // inside the list
let fingerListYAtStart = 0;     // finger position inside the list (counts scrolling)
let autoScrollFrame = null;

function getScrollArea() {
  return draggedCard.closest(SCROLL_AREA_SELECTOR);
}

function getFingerYInsideList() {
  return latestFingerY + getScrollArea().scrollTop;
}

function placeDraggedCard() {
  const wantedTop = cardTopAtStart + (getFingerYInsideList() - fingerListYAtStart);
  const draggedMiddle = wantedTop + draggedCard.offsetHeight / 2;

  const cardAbove = draggedCard.previousElementSibling;
  const cardBelow = draggedCard.nextElementSibling;
  if (cardAbove && draggedMiddle < cardAbove.offsetTop + cardAbove.offsetHeight / 2) {
    const aboveOldTop = cardAbove.offsetTop;
    cardAbove.before(draggedCard);
    slideFromOldSpot(cardAbove, aboveOldTop);
    navigator.vibrate?.(5);
  } else if (cardBelow && draggedMiddle > cardBelow.offsetTop + cardBelow.offsetHeight / 2) {
    const belowOldTop = cardBelow.offsetTop;
    cardBelow.after(draggedCard);
    slideFromOldSpot(cardBelow, belowOldTop);
    navigator.vibrate?.(5);
  }

  // Keep the card under the finger, but not past the ends of the list.
  const listHeight = draggedCard.parentElement.offsetHeight;
  const clampedTop = Math.min(Math.max(wantedTop, 0), listHeight - draggedCard.offsetHeight);
  draggedCard.style.transform = `translate3d(0, ${clampedTop - draggedCard.offsetTop}px, 0) scale(1.02)`;
}

function autoScrollNearEdges() {
  const scrollArea = getScrollArea();
  const header = scrollArea.querySelector(".sheet-header");
  const topEdge = header ? header.getBoundingClientRect().bottom : 0;
  const bottomBar = scrollArea.querySelector(".popup-bar");
  const bottomEdge = bottomBar ? bottomBar.getBoundingClientRect().top : window.innerHeight;

  let scrollStep = 0;
  if (latestFingerY < topEdge + EDGE_ZONE_PIXELS) {
    scrollStep = -FASTEST_SCROLL_PER_FRAME * Math.min(1, (topEdge + EDGE_ZONE_PIXELS - latestFingerY) / EDGE_ZONE_PIXELS);
  } else if (latestFingerY > bottomEdge - EDGE_ZONE_PIXELS) {
    scrollStep = FASTEST_SCROLL_PER_FRAME * Math.min(1, (latestFingerY - (bottomEdge - EDGE_ZONE_PIXELS)) / EDGE_ZONE_PIXELS);
  }
  if (scrollStep) {
    const scrollBefore = scrollArea.scrollTop;
    scrollArea.scrollTop += scrollStep;
    if (scrollArea.scrollTop !== scrollBefore) placeDraggedCard();
  }
  autoScrollFrame = requestAnimationFrame(autoScrollNearEdges);
}

let heldRow = null;                // a finger resting on a row: { timer, pointerId, startX, startY }

function forgetHeldRow() {
  clearTimeout(heldRow?.timer);
  heldRow = null;
}

function pressCard(event) {
  if (draggedCard || !event.isPrimary) return;
  if (!event.target.closest(CARD_SELECTOR)) return; // the plan builder has grips of its own (plan-drag.js)
  const grip = event.target.closest(".line-grip");
  if (grip) { event.preventDefault(); startDrag(grip, event); return; }
  const row = event.target.closest(".build-row");
  if (!row || event.target.closest(".swipe-strip")) return;
  forgetHeldRow();
  heldRow = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, timer: setTimeout(() => { forgetHeldRow(); startDrag(row, event); }, HOLD_MILLISECONDS) };
}

function startDrag(touchedPart, event) {
  draggedCard = touchedPart.closest(CARD_SELECTOR);
  dragPointerId = event.pointerId;
  touchedPart.setPointerCapture(event.pointerId);
  document.activeElement?.blur?.(); // closes the keyboard so the sheet doesn't jump

  latestFingerY = event.clientY;
  cardTopAtStart = draggedCard.offsetTop;
  fingerListYAtStart = getFingerYInsideList();
  draggedCard.classList.add("is-dragging");
  draggedCard.parentElement.classList.add("is-reordering");
  placeDraggedCard();
  autoScrollFrame = requestAnimationFrame(autoScrollNearEdges);
  navigator.vibrate?.(12);
}

function moveDrag(event) {
  if (heldRow?.pointerId === event.pointerId && Math.hypot(event.clientX - heldRow.startX, event.clientY - heldRow.startY) > MOVEMENT_THAT_ENDS_A_HOLD) forgetHeldRow();
  if (!draggedCard || event.pointerId !== dragPointerId) return;
  latestFingerY = event.clientY;
  placeDraggedCard();
}

function finishDrag(event) {
  forgetHeldRow();
  if (!draggedCard || event.pointerId !== dragPointerId) return;
  cancelAnimationFrame(autoScrollFrame);
  const droppedCard = draggedCard;
  draggedCard = null;
  dragPointerId = null;
  ignoreClicksUntil = event.timeStamp + 60; // letting go of a row is not a tap on it

  // Settle into its new spot.
  const currentLift = new DOMMatrixReadOnly(getComputedStyle(droppedCard).transform).m42;
  droppedCard.style.transform = "";
  droppedCard.classList.remove("is-dragging");
  droppedCard.parentElement.classList.remove("is-reordering");
  droppedCard.animate(
    [{ transform: `translateY(${currentLift}px) scale(1.02)` }, { transform: "translateY(0) scale(1)" }],
    { duration: SLIDE_MILLISECONDS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
  );
  announceNewOrder(droppedCard);
}

let ignoreClicksUntil = 0;
window.addEventListener("click", (event) => {
  if (event.timeStamp > ignoreClicksUntil) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, { capture: true });

// Once a row is picked up, the finger moves the row and not the page.
document.addEventListener("touchmove", (event) => { if (draggedCard) event.preventDefault(); }, { passive: false });

document.addEventListener("pointerdown", pressCard);
document.addEventListener("pointermove", moveDrag);
document.addEventListener("pointerup", finishDrag);
document.addEventListener("pointercancel", finishDrag);
