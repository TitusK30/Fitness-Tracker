// What the Agent remembers about you: "no running on Mondays", "I hate burpees". You can see and delete every line.
// data.agentMemory = [{ id, text, addedDate, avoidSport, avoidWeekdays }]. The last two are only there for "not on
// these days" preferences, so the race coach can follow them without asking the model.
import { data, saveData, newId } from "./store.js";
import { getTodayCentralDate } from "./dates.js";
import { openInfoSheet } from "./sheets.js";
import { buildIconSvg } from "./icons.js";
import { getHurts, describeHurt, markHealed } from "./hurts.js";
import { redrawCurrentTab } from "./app.js";
import { showToast } from "./undo-toast.js";

const infoSheet = document.getElementById("info-sheet");
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export const getMemories = () => data.agentMemory ?? [];

export function rememberFact({ text, avoidSport = null, avoidWeekdays = [] }) {
  const sameFact = getMemories().find((memory) => memory.text.toLowerCase() === text.toLowerCase());
  const memory = { id: sameFact?.id ?? newId(), text, addedDate: getTodayCentralDate(), ...(avoidSport && avoidWeekdays.length && { avoidSport, avoidWeekdays }) };
  data.agentMemory = [...getMemories().filter((each) => each !== sameFact), memory];
  saveData();
  return memory;
}

export function forgetFact(memoryId) {
  data.agentMemory = getMemories().filter((memory) => memory.id !== memoryId);
  saveData();
}

// "No running on Mondays": sport is swim, bike, run, strength or any; dayOfWeek is 1 = Monday ... 7 = Sunday.
export function isSportOffOnDay(sport, dayOfWeek) {
  return getMemories().some((memory) => [sport, "any"].includes(memory.avoidSport) && memory.avoidWeekdays.includes(dayOfWeek));
}

// ---------- The "What I remember" sheet ----------

export function openMemorySheet() {
  const formatDay = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const buildRow = (title, detail, buttonHtml) => `
    <div class="trash-row"><span class="session-row-text"><strong>${escapeHtml(title)}</strong><small>${detail}</small></span>${buttonHtml}</div>`;
  const memoryRows = getMemories().map((memory) => buildRow(memory.text, `Since ${formatDay(memory.addedDate)}`,
    `<button type="button" class="memory-delete" data-memory-forget="${memory.id}" aria-label="Forget this">${buildIconSvg("trash")}</button>`));
  const hurtRows = getHurts().map((hurt) => buildRow(describeHurt(hurt), `Going easy since ${formatDay(hurt.since)}`,
    `<button type="button" class="pill-button" data-memory-healed="${hurt.area}">It's better</button>`));
  openInfoSheet("What I remember", `
    ${memoryRows.length + hurtRows.length ? `<div class="trash-list">${hurtRows.join("")}${memoryRows.join("")}</div>`
      : `<p class="trash-empty">Nothing yet. Tell the Agent things like "no running on Mondays".</p>`}
    <p class="muted memory-note">Kept on this phone. Sent to Google with your questions.</p>`);
}

infoSheet.addEventListener("click", (event) => {
  const { memoryForget, memoryHealed } = event.target.closest("[data-memory-forget], [data-memory-healed]")?.dataset ?? {};
  if (!memoryForget && !memoryHealed) return;
  const before = { agentMemory: data.agentMemory, hurts: data.hurts };
  if (memoryForget) forgetFact(memoryForget); else markHealed(memoryHealed);
  openMemorySheet();
  redrawCurrentTab();
  showToast(memoryForget ? "Forgotten" : "Back to your usual moves", {
    isOverSheet: true, onTap: () => { Object.assign(data, before); saveData(); openMemorySheet(); redrawCurrentTab(); },
  });
});
