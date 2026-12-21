// Tap the big number on a stepper to type it. The −/+ buttons keep working beside it.
//
// A time shows as separate boxes, so you tap the left side for minutes and the right side
// for seconds (and hours on the far left once it passes an hour):
//
//   buildTypedClockHtml("goal-target", 35)      // 35:00  -> two boxes
//   buildTypedClockHtml("race-goal", 250)       // 4:10:00 -> three boxes
//   buildTypedNumberHtml("condition:reps", 8)   // one box
//
// Each keystroke, and leaving the boxes (or tapping Done), sends a "number-typed" event that bubbles:
//   event.detail = { key: "goal-target", value: 35.5, isDone: false }   // clocks give minutes (35:30 -> 35.5)
// While isDone is false a screen only stores the number, so the box you're typing in stays put
// (and a Save tap right after typing already has it). On isDone the screen redraws.
// Seconds past 59 roll into minutes (0:90 -> 1:30), and minutes past 59 into hours on redraw.

// Hours are one digit wide; minutes and seconds keep room for two.
function getBoxWidth(part, valueText) {
  return `${Math.max(valueText.length, part === "hours" ? 1 : 2)}ch`;
}

function buildBoxHtml(part, valueText) {
  const keyboard = part === "number" ? 'inputmode="decimal"' : 'inputmode="numeric" pattern="[0-9]*"';
  return `<input class="typed-part" data-part="${part}" type="text" ${keyboard}
    autocomplete="off" enterkeyhint="done" aria-label="${part}" value="${valueText}" style="width:${getBoxWidth(part, valueText)}">`;
}

// minutes can be null: the boxes start empty.
export function buildTypedClockHtml(key, minutes) {
  if (minutes == null) {
    return `<span class="typed-number" data-typed-key="${key}">${buildBoxHtml("minutes", "")}<i>:</i>${buildBoxHtml("seconds", "")}</span>`;
  }
  const totalSeconds = Math.round(minutes * 60);
  const hours = Math.floor(totalSeconds / 3600);
  const minutesPart = Math.floor((totalSeconds % 3600) / 60);
  const secondsText = String(totalSeconds % 60).padStart(2, "0");
  const hoursHtml = hours ? `${buildBoxHtml("hours", String(hours))}<i>:</i>` : "";
  const minutesText = hours ? String(minutesPart).padStart(2, "0") : String(minutesPart);
  return `<span class="typed-number" data-typed-key="${key}">${hoursHtml}${buildBoxHtml("minutes", minutesText)}<i>:</i>${buildBoxHtml("seconds", secondsText)}</span>`;
}

export function buildTypedNumberHtml(key, value) {
  const valueText = value == null ? "" : String(Math.round(value * 100) / 100);
  return `<span class="typed-number" data-typed-key="${key}">${buildBoxHtml("number", valueText)}</span>`;
}

function sendTypedNumber(wrapper, isDone) {
  const value = readTypedValue(wrapper);
  if (value == null) return;
  wrapper.dispatchEvent(new CustomEvent("number-typed", { bubbles: true, detail: { key: wrapper.dataset.typedKey, value, isDone } }));
}

function readTypedValue(wrapper) {
  const boxes = [...wrapper.querySelectorAll(".typed-part")];
  if (boxes.every((box) => box.value === "")) return null;
  const readBox = (part) => Number(wrapper.querySelector(`[data-part="${part}"]`)?.value || 0);
  if (boxes[0].dataset.part === "number") return readBox("number");
  return readBox("hours") * 60 + readBox("minutes") + readBox("seconds") / 60;
}

// Tapping a box selects what's there, so the first digit you type replaces it.
document.addEventListener("focusin", (event) => {
  if (!event.target.matches?.(".typed-part")) return;
  const box = event.target;
  setTimeout(() => box.setSelectionRange(0, box.value.length), 0); // iOS needs the delay
});

// Digits only (one dot for plain numbers), three at most for a clock box; the box grows as you type.
document.addEventListener("input", (event) => {
  if (!event.target.matches?.(".typed-part")) return;
  const box = event.target;
  box.value = box.dataset.part === "number"
    ? box.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1").slice(0, 6)
    : box.value.replace(/\D/g, "").slice(0, 3);
  box.style.width = getBoxWidth(box.dataset.part, box.value);
  sendTypedNumber(box.closest(".typed-number"), false);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches?.(".typed-part")) { event.preventDefault(); event.target.blur(); }
});

// Moving from the minutes box to the seconds box isn't "leaving", and neither is hopping to another
// number's box: the screen only redraws once you leave them all, so it never redraws under your finger.
document.addEventListener("focusout", (event) => {
  if (!event.target.matches?.(".typed-part")) return;
  const wrapper = event.target.closest(".typed-number");
  setTimeout(() => {
    if (!wrapper.isConnected || wrapper.contains(document.activeElement)) return;
    sendTypedNumber(wrapper, !document.activeElement?.matches(".typed-part"));
  }, 0);
});
