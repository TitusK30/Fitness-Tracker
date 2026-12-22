// Hold a workout in the plan builder and it lifts off the page. Drag it to another day, or up and down inside a day.
// The other workouts move aside and a soft empty spot shows where it will land. Near the edges the page scrolls along.
// A workout in the "Workouts" popup can be dragged too: the popup steps aside so you can drop it on a day.
//
// This file only watches the finger. Where a workout really goes is up to plan-builder.js (whenDropped).
import { buzz } from "./haptics.js";

const HOLD_MILLISECONDS = 240;          // holding this long picks a workout up; its grip picks it up at once
const MOVEMENT_THAT_ENDS_A_HOLD = 8;    // pixels
const EDGE_ZONE_PIXELS = 70;            // a finger this close to the top or bottom scrolls the page
const FASTEST_SCROLL_PER_FRAME = 12;
const OUTSIDE_MARGIN = 40;              // this far from the days, a workout from the popup isn't dropped
const SMOOTH = "cubic-bezier(0.22, 1, 0.36, 1)";
const isMotionReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const sheet = document.getElementById("plan-sheet");
const infoSheet = document.getElementById("info-sheet");
let options = null;                     // { buildLine(workoutId), whenDropped({ workoutId, from, to }) }
let held = null;                        // a finger resting on a workout: { timer, pointerId, startX, startY }
let drag = null;                        // see liftUp
let ignoreClicksUntil = 0;

export function startPlanDrag(dragOptions) {
  options = dragOptions;
}


// ---------- Gliding ----------
// Days and workouts (anything with data-glide) that moved because of a change slide from their old spot to the new one.
// Returns the names of the things that were there before.
export function glide(container, makeTheChange) {
  const findThings = () => [...container.querySelectorAll("[data-glide]")].filter((thing) => !thing.classList.contains("is-lifted"));
  const oldTops = new Map(findThings().map((thing) => [thing.dataset.glide, thing.getBoundingClientRect().top]));
  makeTheChange();
  if (isMotionReduced()) return oldTops;
  const things = findThings();
  for (const thing of things) for (const animation of thing.getAnimations()) animation.cancel();
  const distances = new Map(things.map((thing) => [thing, (oldTops.get(thing.dataset.glide) ?? NaN) - thing.getBoundingClientRect().top]));
  for (const [thing, distance] of distances) {
    // A workout already moves along with its day, so only the difference is its own.
    const ownDistance = distance - (distances.get(thing.parentElement.closest("[data-glide]")) || 0);
    if (Math.abs(ownDistance) > 0.5) thing.animate([{ transform: `translateY(${ownDistance}px)` }, { transform: "none" }], { duration: 340, easing: SMOOTH });
  }
  return oldTops;
}


// ---------- Picking up ----------

function forgetHeld() {
  clearTimeout(held?.timer);
  held = null;
}

document.addEventListener("pointerdown", (event) => {
  if (drag || !event.isPrimary || event.button > 0 || event.target.closest(".swipe-strip")) return;
  const thing = event.target.closest("#plan-sheet .plan-line, [data-library-drag]");
  if (!thing) return;
  forgetHeld();
  if (event.target.closest(".line-grip")) { event.preventDefault(); liftUp(thing, event); return; }
  held = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, timer: setTimeout(() => { forgetHeld(); liftUp(thing, event); }, HOLD_MILLISECONDS) };
});

function liftUp(thing, event) {
  const isFromLibrary = "libraryDrag" in thing.dataset;
  const workoutId = isFromLibrary ? thing.dataset.libraryDrag : thing.dataset.workout;
  const box = thing.getBoundingClientRect();
  const lines = sheet.querySelector(".plan-lines");
  const width = isFromLibrary ? lines.offsetWidth : box.width;

  const ghost = options.buildLine(workoutId);
  ghost.classList.add("plan-ghost");
  ghost.style.width = `${width}px`;
  ghost.style.left = `${isFromLibrary ? lines.getBoundingClientRect().left : box.left}px`;
  ghost.style.top = `${isFromLibrary ? event.clientY - 31 : box.top}px`;
  document.body.append(ghost);

  const slot = document.createElement("div");
  slot.className = "plan-slot";
  const height = isFromLibrary ? ghost.offsetHeight : box.height;
  slot.style.height = `${height}px`;
  slot.style.setProperty("--type-color", ghost.style.getPropertyValue("--type-color"));

  drag = {
    thing, workoutId, ghost, slot, isFromLibrary, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
    from: isFromLibrary ? null : { day: thing.closest("[data-day]").dataset.day, index: Number(thing.dataset.index) }, scrollFrame: 0,
    height, middleAtStart: isFromLibrary ? event.clientY : box.top + box.height / 2, layout: rememberLayout(),
  };
  thing.setPointerCapture(event.pointerId);
  // The pressed row stays where it is (hidden), because a phone stops following a finger whose row is taken away.
  if (isFromLibrary) infoSheet.classList.add("is-stepped-aside");
  else { thing.after(slot); thing.classList.add("is-lifted", "is-dragging"); showTargetDay(); }
  sheet.classList.add("is-dragging-plan");
  requestAnimationFrame(() => ghost.classList.add("is-up"));
  drag.scrollFrame = requestAnimationFrame(scrollNearEdges);
  buzz(12);
}


// ---------- Following the finger ----------

// Where every day and workout was when the drag began. Aiming by that (and not by what has moved aside since)
// means Thursday stays where you saw it, however the days in between open up.
function rememberLayout() {
  const measure = (part) => { const box = part.getBoundingClientRect(); return { top: box.top + sheet.scrollTop, bottom: box.bottom + sheet.scrollTop }; };
  return [...sheet.querySelectorAll("[data-day]")].map((day) => ({
    day, ...measure(day), lines: [...day.querySelectorAll(".plan-line")].map((line) => ({ line, ...measure(line) })),
  }));
}

// The day the lifted workout is over, and the workout that comes right after it there (null = it is the last).
function findSpotUnderFinger() {
  const { layout, thing } = drag;
  const middle = drag.middleAtStart + drag.y - drag.startY + sheet.scrollTop;
  if (drag.isFromLibrary && (middle < layout[0].top - OUTSIDE_MARGIN || middle > layout.at(-1).bottom + OUTSIDE_MARGIN)) return null;
  const { day, lines } = layout.find(({ bottom }) => middle < bottom) ?? layout.at(-1);
  const ownIndex = lines.findIndex(({ line }) => line === thing);
  const nextLine = lines.find(({ line, top, bottom }, index) => {
    if (line === thing) return false;
    // On its own day half a row is enough to change places: its edge counts there, and its middle on other days.
    const edge = ownIndex < 0 ? middle : middle + (index > ownIndex ? drag.height / 2 : -drag.height / 2);
    return edge < (top + bottom) / 2;
  })?.line ?? null;
  return { day, nextLine };
}

function showTargetDay() {
  const targetDay = drag?.slot.closest("[data-day]");
  for (const day of sheet.querySelectorAll("[data-day]")) day.classList.toggle("is-target", day === targetDay);
}

function follow() {
  drag.ghost.style.transform = `translate3d(${drag.x - drag.startX}px, ${drag.y - drag.startY}px, 0)`;
  const spot = findSpotUnderFinger();
  const { slot } = drag;
  if (!spot) {
    if (slot.isConnected) { glide(sheet, () => slot.remove()); showTargetDay(); }
    return;
  }
  const holder = spot.day.querySelector(".plan-lines");
  const { nextLine } = spot;
  const linesAndSlot = [...holder.querySelectorAll(".plan-line:not(.is-lifted), .plan-slot")];
  const isThereAlready = slot.parentElement === holder && (linesAndSlot[linesAndSlot.indexOf(slot) + 1] ?? null) === nextLine;
  if (isThereAlready) return;
  glide(sheet, () => (nextLine ? nextLine.before(slot) : holder.append(slot)));
  showTargetDay();
  buzz(5);
}

const getIndexOfSlot = () => [...drag.slot.parentElement.querySelectorAll(".plan-line:not(.is-lifted), .plan-slot")].indexOf(drag.slot);

function scrollNearEdges() {
  const topEdge = sheet.querySelector(".sheet-header").getBoundingClientRect().bottom + EDGE_ZONE_PIXELS;
  const bottomEdge = sheet.querySelector(".popup-bar").getBoundingClientRect().top - EDGE_ZONE_PIXELS;
  const pastEdge = drag.y < topEdge ? drag.y - topEdge : drag.y > bottomEdge ? drag.y - bottomEdge : 0;
  const scrollBefore = sheet.scrollTop;
  if (pastEdge) sheet.scrollTop += FASTEST_SCROLL_PER_FRAME * Math.max(Math.min(pastEdge / EDGE_ZONE_PIXELS, 1), -1);
  if (sheet.scrollTop !== scrollBefore) follow();
  drag.scrollFrame = requestAnimationFrame(scrollNearEdges);
}

document.addEventListener("pointermove", (event) => {
  if (held?.pointerId === event.pointerId && Math.hypot(event.clientX - held.startX, event.clientY - held.startY) > MOVEMENT_THAT_ENDS_A_HOLD) forgetHeld();
  if (!drag || drag.isDropping || event.pointerId !== drag.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  follow();
});

// Once a workout is picked up, the finger moves it and not the page.
document.addEventListener("touchmove", (event) => { if (drag) event.preventDefault(); }, { passive: false });


// ---------- Letting go ----------

async function letGo(event) {
  forgetHeld();
  if (!drag || drag.isDropping || event.pointerId !== drag.pointerId) return;
  drag.isDropping = true;
  cancelAnimationFrame(drag.scrollFrame);
  ignoreClicksUntil = event.timeStamp + 80; // letting go is not a tap
  const { ghost, slot, from, workoutId, isFromLibrary, thing } = drag;
  const isDropped = slot.isConnected && event.type !== "pointercancel";
  const to = isDropped ? { day: slot.closest("[data-day]").dataset.day, index: getIndexOfSlot() } : null;

  ghost.classList.remove("is-up");
  if (!isMotionReduced()) {
    const target = isDropped ? slot : thing;
    const targetBox = target.getBoundingClientRect();
    const ghostBox = ghost.getBoundingClientRect();
    const moveX = drag.x - drag.startX;
    const moveY = drag.y - drag.startY;
    await ghost.animate([
      { transform: `translate3d(${moveX}px, ${moveY}px, 0)`, opacity: 1 },
      { transform: `translate3d(${moveX + targetBox.left - ghostBox.left}px, ${moveY + targetBox.top - ghostBox.top}px, 0)`, opacity: isDropped ? 1 : 0 },
    ], { duration: 220, easing: SMOOTH, fill: "forwards" }).finished.catch(() => {});
  }
  if (isFromLibrary && isDropped) infoSheet.hidden = true;
  infoSheet.classList.remove("is-stepped-aside");
  thing.classList.remove("is-lifted", "is-dragging");
  sheet.classList.remove("is-dragging-plan");
  slot.remove();
  drag = null;
  showNoTarget();
  if (to) { buzz(8); options.whenDropped({ workoutId, from, to }); }
  ghost.remove();
}

const showNoTarget = () => sheet.querySelectorAll(".is-target").forEach((day) => day.classList.remove("is-target"));

document.addEventListener("pointerup", letGo);
document.addEventListener("pointercancel", letGo);

window.addEventListener("click", (event) => {
  if (event.timeStamp > ignoreClicksUntil) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, { capture: true });
