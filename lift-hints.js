// Two soft hints under each lift's numbers: what you did last time (tap to fill it in)
// and the plates to load on each side of the bar for the weight typed.
import { data } from "./store.js";

const BAR_STORAGE_NAME = "fitness-bar-weight";
const BAR_WEIGHTS = [45, 35, 25];
const PLATE_WEIGHTS = [45, 35, 25, 10, 5, 2.5];

const getBarWeight = () => Number(localStorage.getItem(BAR_STORAGE_NAME)) || 45;
const escapeText = (text) => String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// The newest logged set for this exercise, or null.
export function findLastTimeSet(exerciseName) {
  if (!exerciseName) return null;
  const newestFirst = [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  for (const workout of newestFirst) {
    const matchingSet = workout.details?.exercise_sets?.find((set) => set.exercise_name === exerciseName);
    if (matchingSet) return matchingSet;
  }
  return null;
}

export function describeLastTime(exerciseSet) {
  const setsAndReps = exerciseSet.sets && exerciseSet.reps ? `${exerciseSet.sets} × ${exerciseSet.reps}` : exerciseSet.sets ? `${exerciseSet.sets} sets` : exerciseSet.reps ? `${exerciseSet.reps} reps` : "";
  return [setsAndReps, exerciseSet.weight_lbs ? `${exerciseSet.weight_lbs} lb` : ""].filter(Boolean).join(" · ");
}

// Plates for ONE side, biggest first. Returns null when the weight is under the bar or can't be made.
export function listPlatesPerSide(totalWeight, barWeight) {
  let weightPerSide = (totalWeight - barWeight) / 2;
  if (!(weightPerSide > 0)) return null;
  const plates = [];
  for (const plate of PLATE_WEIGHTS) {
    while (weightPerSide >= plate - 1e-9) { plates.push(plate); weightPerSide -= plate; }
  }
  return weightPerSide < 1e-9 ? plates : null;
}

export function refreshLiftHints(liftLine) {
  const hints = liftLine.querySelector(".lift-hints");
  if (!hints) return;
  const lastSet = findLastTimeSet(liftLine.querySelector(".exercise-name-input").value);
  const lastButton = hints.querySelector(".last-time-button");
  lastButton.hidden = !lastSet;
  if (lastSet) { lastButton.textContent = `Last ${describeLastTime(lastSet)}`; lastButton._lastSet = lastSet; }

  const plates = listPlatesPerSide(Number(liftLine.querySelector(".weight-input").value), getBarWeight());
  const plateButton = hints.querySelector(".plate-button");
  plateButton.hidden = !plates;
  if (plates) plateButton.innerHTML = `${plates.join(" · ")} <small>a side · ${getBarWeight()} bar</small>`;
}

export function attachLiftHints(liftLine) {
  liftLine.querySelector(".numbers").insertAdjacentHTML("afterend", `
    <div class="lift-hints">
      <button type="button" class="last-time-button" hidden></button>
      <button type="button" class="plate-button" hidden aria-label="Plates per side. Tap to change the bar weight"></button>
    </div>`);
  const refresh = () => setTimeout(() => refreshLiftHints(liftLine), 0);
  liftLine.querySelector(".numbers").addEventListener("input", refresh);
  liftLine.querySelector(".numbers").addEventListener("click", refresh);
  liftLine.querySelector(".last-time-button").addEventListener("click", (event) => {
    const { sets, reps, weight_lbs: weight } = event.currentTarget._lastSet;
    liftLine.querySelector(".sets-input").value = sets ?? "";
    liftLine.querySelector(".reps-input").value = reps ?? "";
    liftLine.querySelector(".weight-input").value = weight ?? "";
    refreshLiftHints(liftLine);
    navigator.vibrate?.(8);
  });
  // Tap the plates to switch the bar (45 → 35 → 25 → 45).
  liftLine.querySelector(".plate-button").addEventListener("click", () => {
    const nextBar = BAR_WEIGHTS[(BAR_WEIGHTS.indexOf(getBarWeight()) + 1) % BAR_WEIGHTS.length];
    localStorage.setItem(BAR_STORAGE_NAME, String(nextBar));
    refreshLiftHints(liftLine);
  });
}

// For saved-workout cards: one soft line, or "".
export function buildLastTimeLineHtml(exerciseName) {
  const lastSet = findLastTimeSet(exerciseName);
  return lastSet ? `<span class="last-time-line">Last ${escapeText(describeLastTime(lastSet))}</span>` : "";
}
