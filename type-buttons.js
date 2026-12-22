// The round buttons to pick a type of workout, the same in the workout builder and on the log screen.
// tapAttribute is the data-... each screen listens to: data-build="pick-type" data-type="run".
import { getAllActivityTypes, addCustomActivityType } from "./store.js";
import { buildFigureSvg } from "./figures.js";
import { buildIconSvg } from "./icons.js";
import { openInfoSheet } from "./sheets.js";
import { getMoveIdForType } from "./app.js";

export const CUSTOM_TYPE = "__new__";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheet = document.getElementById("info-sheet");
let whenTypeAdded = null;

// extraTypes: more buttons only one screen has, like "Any" for goals: { id, name, color, moveId }.
export function buildTypeButtonsHtml(pickedTypeId, tapAttribute, extraTypes = []) {
  const typesHtml = [...getAllActivityTypes(), ...extraTypes].map((activityType) => `
    <button type="button" class="type-button ${activityType.id === pickedTypeId ? "is-picked" : ""}" ${tapAttribute}="pick-type" data-type="${activityType.id}" style="--own-color:${activityType.color}">
      <span>${buildFigureSvg(activityType.moveId ?? getMoveIdForType(activityType), { isStill: activityType.id !== pickedTypeId })}</span>${escapeHtml(activityType.name)}
    </button>`).join("");
  return `${typesHtml}
    <button type="button" class="type-button" ${tapAttribute}="pick-type" data-type="${CUSTOM_TYPE}"><span>${buildIconSvg("plus")}</span>New</button>`;
}

// Only the picked figure moves.
export function markPickedType(container, pickedTypeId) {
  for (const typeButton of container.querySelectorAll(".type-button")) {
    const isPicked = typeButton.dataset.type === pickedTypeId;
    typeButton.classList.toggle("is-picked", isPicked);
    typeButton.querySelector(".figure")?.toggleAttribute("data-still", !isPicked);
  }
}

export function askForNewType(whenAdded) {
  whenTypeAdded = whenAdded;
  openInfoSheet("New type", `
    <input id="new-type-input" type="text" maxlength="30" placeholder="Hike, yoga, tennis...">
    <label class="check-row"><input id="new-type-distance" type="checkbox"> Track distance</label>
    <div class="popup-bar"><button type="button" id="save-new-type-button" class="primary-button">Add type</button></div>`);
  document.getElementById("new-type-input").focus();
}

infoSheet.addEventListener("click", (event) => {
  if (event.target.id !== "save-new-type-button") return;
  const name = document.getElementById("new-type-input").value.trim();
  if (!name) return;
  const newType = addCustomActivityType(name, document.getElementById("new-type-distance").checked);
  infoSheet.querySelector(".close-button").click();
  whenTypeAdded(newType);
});
