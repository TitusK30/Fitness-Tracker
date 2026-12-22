// The side menu (three-bar button): you and your week on top, the tabs, then Settings, Backup and Recently deleted.
// The tab rows are filled in by app.js, from the same list as the bottom bar.
// Any button in it closes the menu. So does tapping beside it, or pushing it to the left with a finger.
import { data } from "./store.js";
import { buildSideMenuMeHtml } from "./crew-screens.js";
import { animateRings } from "./ring-animation.js";
import { openSettings } from "./settings-screens.js";
import { openBackupSheet } from "./backup.js";
import { openTrashSheet } from "./trash.js";

const MOVEMENT_BEFORE_SWIPE = 10;     // pixels
const DISTANCE_THAT_CLOSES = 80;
const FLICK_SPEED_THAT_CLOSES = 0.4;  // pixels per millisecond
const OPENING_MILLISECONDS = 700;

const sideMenu = document.getElementById("side-menu");
const panel = document.getElementById("side-menu-panel");
const openers = { settings: openSettings, backup: openBackupSheet, trash: openTrashSheet };

export function openSideMenu() {
  document.getElementById("side-menu-me").innerHTML = buildSideMenuMeHtml();
  document.getElementById("side-menu-trash-count").textContent = data.recentlyDeleted?.length || "";
  panel.scrollTop = 0;
  sideMenu.classList.remove("side-menu-closed");
  sideMenu.classList.add("is-opening"); // the rows slide in one after another
  setTimeout(() => sideMenu.classList.remove("is-opening"), OPENING_MILLISECONDS);
  sideMenu.setAttribute("aria-hidden", "false");
  animateRings(panel);
}

function closeSideMenu() {
  sideMenu.classList.add("side-menu-closed");
  sideMenu.setAttribute("aria-hidden", "true");
}

sideMenu.addEventListener("click", (event) => {
  const tappedButton = event.target.closest("button");
  if (event.target !== sideMenu && !tappedButton) return;
  closeSideMenu();
  openers[tappedButton?.dataset.more]?.();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sideMenu.classList.contains("side-menu-closed")) closeSideMenu();
});


// ---------- Push it away: the menu follows your finger to the left ----------

let touch = null; // { pointerId, startX, startY, startTime, movedX, isSwiping }
let shouldIgnoreNextClick = false; // lifting the finger after a swipe is not a tap

document.addEventListener("pointerdown", () => { shouldIgnoreNextClick = false; }, { capture: true });

sideMenu.addEventListener("pointerdown", (event) => {
  if (event.isPrimary) touch = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startTime: event.timeStamp, movedX: 0, isSwiping: false };
});

sideMenu.addEventListener("pointermove", (event) => {
  if (event.pointerId !== touch?.pointerId) return;
  touch.movedX = Math.min(event.clientX - touch.startX, 0);
  if (!touch.isSwiping) {
    const movedY = Math.abs(event.clientY - touch.startY);
    if (movedY > MOVEMENT_BEFORE_SWIPE && movedY > -touch.movedX) { touch = null; return; } // scrolling the menu
    if (-touch.movedX < MOVEMENT_BEFORE_SWIPE) return;
    touch.isSwiping = true;
    panel.style.transition = "none";
  }
  panel.style.transform = `translateX(${touch.movedX}px)`;
});

function finishSwipe(event) {
  if (event.pointerId !== touch?.pointerId) return;
  const { movedX, startTime, isSwiping } = touch;
  touch = null;
  if (!isSwiping) return;
  shouldIgnoreNextClick = true;
  panel.style.transition = "";
  panel.style.transform = ""; // glides on to closed, or back to open
  const isFarOrFast = -movedX > DISTANCE_THAT_CLOSES || -movedX / (event.timeStamp - startTime) > FLICK_SPEED_THAT_CLOSES;
  if (event.type === "pointerup" && isFarOrFast) closeSideMenu();
}
sideMenu.addEventListener("pointerup", finishSwipe);
sideMenu.addEventListener("pointercancel", finishSwipe);

window.addEventListener("click", (event) => {
  if (!event.isTrusted || !shouldIgnoreNextClick) return;
  shouldIgnoreNextClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, { capture: true });
