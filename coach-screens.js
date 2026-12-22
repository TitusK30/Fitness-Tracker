// The coach on Today: the Monday check-in, or one gentle nudge (never both). The thinking is in coach.js.
import { data, saveData } from "./store.js";
import { buildIconSvg } from "./icons.js";
import { askTheAgent, goToTab, redrawCurrentTab } from "./app.js";
import { openLogScreen } from "./log-screen.js";
import { runActions } from "./chat.js";
import { showToast } from "./undo-toast.js";
import { getTodayCentralDate } from "./dates.js";
import { getWeeklyCheckIn, answerCheckIn, getNudge, dismissNudge } from "./coach.js";

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

let shownCheckIn = null;
let shownNudge = null;

export function buildCoachCardHtml() {
  shownCheckIn = getWeeklyCheckIn();
  shownNudge = shownCheckIn ? null : getNudge();
  if (shownCheckIn) return buildCheckInHtml(shownCheckIn);
  return shownNudge ? buildNudgeHtml(shownNudge) : "";
}

export const isCheckInShowing = () => Boolean(getWeeklyCheckIn());

const buildDismissHtml = (action) => `<button class="recap-dismiss" data-coach="${action}" aria-label="Dismiss">${buildIconSvg("close")}</button>`;

function buildCheckInHtml({ summary, raceNote, suggestions }) {
  return `
    <div class="card coach-card">
      ${buildDismissHtml("dismiss-check-in")}
      <div class="section-label">Weekly check-in</div>
      <p class="coach-text">${escapeHtml(summary)}</p>
      ${raceNote ? `<p class="muted coach-detail">${escapeHtml(raceNote)}</p>` : ""}
      ${suggestions.length ? `<ul class="coach-suggestions">${suggestions.map(({ text, why }) => `<li><b>${escapeHtml(text)}</b><small>${escapeHtml(why)}</small></li>`).join("")}</ul>`
        : `<p class="muted coach-detail">Nothing to change. Same plan this week.</p>`}
      <div class="coach-buttons">
        <button class="small-button" data-coach="accept-check-in">${suggestions.length ? "Accept" : "Sounds good"}</button>
        <button class="quiet-button accent" data-coach="edit-check-in">Edit</button>
      </div>
    </div>`;
}

function buildNudgeHtml({ text, detail, button, secondButton, canEdit }) {
  return `
    <div class="card coach-card">
      ${buildDismissHtml("dismiss-nudge")}
      <p class="coach-text">${escapeHtml(text)}</p>
      ${detail ? `<p class="muted coach-detail">${escapeHtml(detail)}</p>` : ""}
      <div class="coach-buttons">
        <button class="small-button" data-coach="nudge-button">${button.label}</button>
        ${secondButton ? `<button class="quiet-button accent" data-coach="nudge-second-button">${secondButton.label}</button>` : ""}
        ${canEdit ? `<button class="quiet-button accent" data-coach="edit-nudge">Edit</button>` : ""}
      </div>
    </div>`;
}

// Runs the Agent's own actions, then says what happened with one Undo for all of it.
function acceptActions(actions, { putCardBack }) {
  const { results, undo } = runActions(actions);
  redrawCurrentTab();
  const summaries = results.filter((result) => result.summary).map((result) => result.summary);
  const problem = results.find((result) => result.problem)?.problem;
  showToast(problem ?? (summaries.length > 1 ? `Made ${summaries.length} changes` : summaries[0].length > 44 ? "Changed. It's on your Plan" : summaries[0]), {
    onTap: undo && (() => { undo(); putCardBack(); redrawCurrentTab(); }),
  });
}

function runNudgeButton(nudge, button) {
  if (button.kind === "log") { openLogScreen(); return; }
  if (button.kind === "goals") { dismissNudge(nudge.key); goToTab("progress", "goals"); return; }
  if (button.kind === "still-sore") {
    data.hurts = data.hurts.map((hurt) => (hurt.area === button.area ? { ...hurt, askedDate: getTodayCentralDate() } : hurt)); // asks again in a week
    saveData();
    redrawCurrentTab();
    showToast("OK, still going easy on it");
    return;
  }
  acceptActions(button.actions, { putCardBack: () => {} });
}

const TAPS = {
  "accept-check-in"() {
    const { mondayDate, suggestions } = shownCheckIn;
    answerCheckIn(mondayDate);
    if (suggestions.length === 0) { redrawCurrentTab(); return; }
    acceptActions(suggestions.flatMap(({ actions }) => actions), { putCardBack: () => answerCheckIn(mondayDate, false) });
  },
  "edit-check-in"() {
    const { summary, suggestions } = shownCheckIn;
    askTheAgent({ tab: "check-in", label: "Weekly check-in", detail: `${summary} Suggested, not done yet: ${JSON.stringify(suggestions)}` });
  },
  "dismiss-check-in"() { answerCheckIn(shownCheckIn.mondayDate); redrawCurrentTab(); },
  "nudge-button": () => runNudgeButton(shownNudge, shownNudge.button),
  "nudge-second-button": () => runNudgeButton(shownNudge, shownNudge.secondButton),
  "edit-nudge": () => askTheAgent({ tab: "race", label: "This race week", detail: `${shownNudge.text}. Suggested, not done yet: ${shownNudge.detail}` }),
  "dismiss-nudge"() { dismissNudge(shownNudge.key); redrawCurrentTab(); },
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-coach]");
  if (button) TAPS[button.dataset.coach]();
});
