// The menu that slides up when you press and hold a workout: a title and a few big buttons.
// An action: { id, label, run, isDanger, isPicked }. Tapping one closes the menu, then runs it.
import { openInfoSheet } from "./sheets.js";
import { buildIconSvg, hasIcon } from "./icons.js";

const infoSheet = document.getElementById("info-sheet");
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const ICON_NAMES = { delete: "trash" }; // actions whose symbol has another name

let actionsShown = [];

export function buildActionIconSvg(actionId) {
  const iconName = ICON_NAMES[actionId] ?? actionId;
  return hasIcon(iconName) ? buildIconSvg(iconName) : "";
}

export function openActionMenu(title, actions) {
  actionsShown = actions;
  openInfoSheet(title, `
    <div class="action-menu">
      ${actions.map((action, actionIndex) => `
        <button type="button" class="${action.isDanger ? "is-danger" : ""} ${action.isPicked ? "is-picked" : ""}" data-menu-action="${actionIndex}">
          ${buildActionIconSvg(action.icon ?? action.id)}<span>${escapeHtml(action.label)}</span>
        </button>`).join("")}
    </div>`);
}

infoSheet.addEventListener("click", (event) => {
  const menuButton = event.target.closest("[data-menu-action]");
  if (!menuButton) return;
  infoSheet.hidden = true;
  actionsShown[Number(menuButton.dataset.menuAction)].run();
});
