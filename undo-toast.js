// The one short bar above the tab bar: "✓ Logged   Undo   ✕". A new one replaces the last.
// isOverSheet: shown on top of a full-screen popup, just above its main button.
// rowsHtml adds lines under it (what a workout moved, see what-moved.js). Tapping a line closes the bar.
import { buildIconSvg } from "./icons.js";

const SECONDS_SHOWN = 8;
const SECONDS_SHOWN_WITH_ROWS = 14;
let hideTimer = null;
let whenButtonTapped = null;

export function showToast(text, { buttonLabel = "Undo", onTap = null, rowsHtml = "", isOverSheet = false } = {}) {
  let toast = document.getElementById("undo-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "undo-toast";
    toast.setAttribute("role", "status");
    toast.innerHTML = `
      <div class="toast-top">
        <span></span>
        <button type="button" class="toast-button"></button>
        <button type="button" class="toast-close" aria-label="Close">${buildIconSvg("close")}</button>
      </div>
      <div class="toast-rows"></div>`;
    toast.querySelector(".toast-close").addEventListener("click", hideToast);
    toast.querySelector(".toast-rows").addEventListener("click", hideToast);
    toast.querySelector(".toast-button").addEventListener("click", () => {
      const runTap = whenButtonTapped;
      hideToast();
      runTap?.();
    });
    document.body.append(toast);
  }
  whenButtonTapped = onTap;
  toast.querySelector("span").textContent = text;
  toast.querySelector(".toast-button").textContent = buttonLabel;
  toast.querySelector(".toast-button").hidden = !onTap;
  toast.querySelector(".toast-rows").innerHTML = rowsHtml;
  toast.classList.toggle("has-rows", Boolean(rowsHtml));
  toast.classList.toggle("is-over-sheet", isOverSheet);
  toast.hidden = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideToast, (rowsHtml ? SECONDS_SHOWN_WITH_ROWS : SECONDS_SHOWN) * 1000);
}

export function hideToast() {
  document.getElementById("undo-toast")?.setAttribute("hidden", "");
  whenButtonTapped = null;
}
