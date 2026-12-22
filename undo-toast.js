// The one short bar above the tab bar: "✓ Logged   ↶ Undo". A new one replaces the last.
const SECONDS_SHOWN = 8;
let hideTimer = null;
let whenButtonTapped = null;

export function showToast(text, { buttonLabel = "↶ Undo", onTap = null } = {}) {
  let toast = document.getElementById("undo-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "undo-toast";
    toast.setAttribute("role", "status");
    toast.innerHTML = `<span></span><button type="button"></button>`;
    toast.querySelector("button").addEventListener("click", () => {
      const runTap = whenButtonTapped;
      hideToast();
      runTap?.();
    });
    document.body.append(toast);
  }
  whenButtonTapped = onTap;
  toast.querySelector("span").textContent = text;
  toast.querySelector("button").textContent = buttonLabel;
  toast.querySelector("button").hidden = !onTap;
  toast.hidden = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideToast, SECONDS_SHOWN * 1000);
}

export function hideToast() {
  document.getElementById("undo-toast")?.setAttribute("hidden", "");
  whenButtonTapped = null;
}
