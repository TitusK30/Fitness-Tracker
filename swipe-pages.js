// Swipe sideways to turn to the next day or week, like turning a page. The part that turns follows your finger.
// The screen says what turns with setPageTurner. Rows keep their own swipes (row-gestures.js).
const MOVEMENT_BEFORE_SWIPE = 12;    // pixels
const DISTANCE_THAT_TURNS = 60;
const FLICK_SPEED_THAT_TURNS = 0.45; // pixels per millisecond
const SLIDE_DISTANCE = 70;
const PARTS_WITH_THEIR_OWN_SWIPE = "[data-row-id], .session-ramp, .goal-strip, .week-bars, input, select";

let findPageTurner = () => null;
let touch = null;                    // { turner, startX, startY, startTime, movedX, isSwiping }
let shouldIgnoreNextClick = false;   // lifting the finger after a swipe is not a tap

// findTurner(target) returns null, or { partSelector, canTurn(step), turn(step) }. step is 1 for next, -1 for before.
export function setPageTurner(findTurner) {
  findPageTurner = findTurner;
}

const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function slide(part, fromX, toX, duration) {
  const fade = (x) => 1 - Math.min(Math.abs(x) / SLIDE_DISTANCE, 1);
  return part?.animate([{ transform: `translateX(${fromX}px)`, opacity: Math.max(fade(fromX), 0) }, { transform: `translateX(${toX}px)`, opacity: Math.max(fade(toX), 0) }],
    { duration: isMotionReduced() ? 0 : duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }).finished ?? Promise.resolve();
}

const getFollowDistance = (movedX, canTurn) => Math.max(Math.min(movedX * (canTurn ? 0.5 : 0.15), SLIDE_DISTANCE), -SLIDE_DISTANCE);

document.addEventListener("pointerdown", (event) => {
  shouldIgnoreNextClick = false;
  touch = null;
  if (!event.isPrimary || event.button > 0 || event.target.closest(PARTS_WITH_THEIR_OWN_SWIPE)) return;
  const turner = findPageTurner(event.target);
  if (turner) touch = { turner, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startTime: event.timeStamp, movedX: 0, isSwiping: false };
});

document.addEventListener("pointermove", (event) => {
  if (!touch || event.pointerId !== touch.pointerId) return;
  touch.movedX = event.clientX - touch.startX;
  const movedY = event.clientY - touch.startY;
  if (!touch.isSwiping) {
    if (Math.hypot(touch.movedX, movedY) < MOVEMENT_BEFORE_SWIPE) return;
    if (Math.abs(touch.movedX) < Math.abs(movedY) * 1.3) { touch = null; return; } // scrolling the page
    touch.isSwiping = true;
  }
  const part = document.querySelector(touch.turner.partSelector);
  const offset = getFollowDistance(touch.movedX, touch.turner.canTurn(touch.movedX < 0 ? 1 : -1));
  part.style.transform = `translateX(${offset}px)`;
  part.style.opacity = 1 - Math.abs(offset) / SLIDE_DISTANCE * 0.6;
});

async function finishSwipe(event) {
  if (!touch || event.pointerId !== touch.pointerId) return;
  const { turner, movedX, startTime, isSwiping } = touch;
  touch = null;
  if (!isSwiping) return;
  shouldIgnoreNextClick = true;
  const step = movedX < 0 ? 1 : -1;
  const canTurn = turner.canTurn(step);
  const isFarOrFast = Math.abs(movedX) > DISTANCE_THAT_TURNS || (Math.abs(movedX) > 24 && Math.abs(movedX) / (event.timeStamp - startTime) > FLICK_SPEED_THAT_TURNS);
  const part = document.querySelector(turner.partSelector);
  part.style.transform = "";
  part.style.opacity = "";
  const offset = getFollowDistance(movedX, canTurn);
  if (event.type === "pointercancel" || !canTurn || !isFarOrFast) { slide(part, offset, 0, 240); return; }
  await slide(part, offset, -step * SLIDE_DISTANCE, 90);
  turnPage(turner, step);
}

// Also used by the ‹ › arrows, so a tap and a swipe look the same.
export function turnPage(turner, step) {
  turner.turn(step);
  slide(document.querySelector(turner.partSelector), step * SLIDE_DISTANCE, 0, 300);
}

document.addEventListener("pointerup", finishSwipe);
document.addEventListener("pointercancel", finishSwipe);

window.addEventListener("click", (event) => {
  if (!event.isTrusted || !shouldIgnoreNextClick) return;
  shouldIgnoreNextClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, { capture: true });
