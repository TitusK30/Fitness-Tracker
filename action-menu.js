// The menu that slides up when you press and hold a workout: a title and a few big buttons.
// An action: { id, label, run, isDanger, isPicked }. Tapping one closes the menu, then runs it.
const infoSheet = document.getElementById("info-sheet");
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const ICON_PATHS = {
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  duplicate: "M9 9h11v11H9zM5 15H4V4h11v1",
  move: "M5 12h14M13 6l6 6-6 6",
  template: "M6 4h12v16l-6-4-6 4z",
  delete: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  open: "M4 7h16M4 12h16M4 17h10",
};

let actionsShown = [];

export function buildActionIconSvg(actionId) {
  return ICON_PATHS[actionId] ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[actionId]}"/></svg>` : "";
}

export function openActionMenu(title, actions) {
  actionsShown = actions;
  infoSheet.querySelector(".info-sheet-body").innerHTML = `
    <h2 class="display-title action-menu-title">${escapeHtml(title)}</h2>
    <div class="action-menu">
      ${actions.map((action, actionIndex) => `
        <button type="button" class="${action.isDanger ? "is-danger" : ""} ${action.isPicked ? "is-picked" : ""}" data-menu-action="${actionIndex}">
          ${buildActionIconSvg(action.icon ?? action.id)}<span>${escapeHtml(action.label)}</span>
        </button>`).join("")}
    </div>`;
  infoSheet.hidden = false;
}

infoSheet.addEventListener("click", (event) => {
  const menuButton = event.target.closest("[data-menu-action]");
  if (!menuButton) return;
  infoSheet.hidden = true;
  actionsShown[Number(menuButton.dataset.menuAction)].run();
});
