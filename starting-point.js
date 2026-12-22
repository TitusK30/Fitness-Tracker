// "Where you start": one small row, shared by goals, plan goals and the race plan, so a plan
// never thinks you begin at 0 lb, 0 reps or 0 seconds.
// It draws a stepper for the number and, under it, your logged number as a chip you tap to accept.
//
// The row keeps no data of its own. Each button carries the new value, so a screen only has to
// read the tap and store the number wherever it keeps it:
//
//   buildStartingPointHtml({
//     key: "goal-start",      // unique name for this number ("race-run", "race-swim"...)
//     value: 185,             // the starting point now
//     unit: "lb",
//     steps: [5, 25],         // small and big step
//     fromLogsValue: 185,     // your logged number, or null with nothing logged
//     isClock: false,         // minutes shown as 24:10, minutes and seconds typed in their own boxes
//   })
//
//   const startTap = readStartingPointTap(event);      // in a "click" listener: { key, value } or null
//   const startTyped = readStartingPointTyped(event);  // in a "change" listener: { key, value } or null
//   A clock start sends a "number-typed" event instead (see typed-number.js), with the same key.
import { formatMinutesAsClock } from "./goals.js";
import { buildIconSvg } from "./icons.js";
import { buildTypedClockHtml } from "./typed-number.js";

function formatStartNumber(value, isClock) {
  if (isClock) return formatMinutesAsClock(value);
  return String(Math.round(value * 100) / 100);
}

function formatStepLabel(step, isClock) {
  if (!isClock) return String(step);
  return step < 1 ? `${Math.round(step * 60)}s` : `${step}m`;
}

// Never below zero; two decimals at most so 0.1 mi steps stay clean.
function addStep(value, step) {
  return Math.max(Math.round((value + step) * 100) / 100, 0);
}

export function buildStartingPointHtml({ key, value, unit = "", steps = [1, 5], fromLogsValue = null, isClock = false }) {
  const [smallStep, bigStep] = steps;
  const stepButton = (step) => `
    <button type="button" data-start-key="${key}" data-start-value="${addStep(value, step)}">${step < 0 ? "−" : "+"}${formatStepLabel(Math.abs(step), isClock)}</button>`;
  const valueHtml = isClock
    ? `<span class="big-stepper-value">${buildTypedClockHtml(key, value)}</span>`
    : `<input class="big-stepper-value" data-start-input="${key}" inputmode="decimal" value="${formatStartNumber(value, false)}">`;

  // Your logs: a chip to accept them, a quiet check when they already match, or a nudge to set it.
  let logsHtml;
  if (fromLogsValue == null) logsHtml = `<p class="start-logs muted">No logs yet · set your start</p>`;
  else if (fromLogsValue === value) logsHtml = `<p class="start-logs matched">${buildIconSvg("open")} From your logs ✓</p>`;
  else logsHtml = `
    <button type="button" class="pill-button start-logs-chip" data-start-key="${key}" data-start-value="${fromLogsValue}">
      ${buildIconSvg("open")} From your logs: <b>${formatStartNumber(fromLogsValue, isClock)}${unit ? ` ${unit}` : ""}</b></button>`;

  return `
    <div class="starting-point">
      <div class="big-stepper">
        ${stepButton(-bigStep)}${stepButton(-smallStep)}
        <div class="big-stepper-middle">${valueHtml}<small>${unit}</small></div>
        ${stepButton(smallStep)}${stepButton(bigStep)}
      </div>
      ${logsHtml}
    </div>`;
}

export function readStartingPointTap(event) {
  const startButton = event.target.closest?.("[data-start-key]");
  if (!startButton) return null;
  return { key: startButton.dataset.startKey, value: Number(startButton.dataset.startValue) };
}

export function readStartingPointTyped(event) {
  const key = event.target.dataset?.startInput;
  const typedNumber = Number(event.target.value);
  if (!key || event.target.value === "" || !(typedNumber >= 0)) return null;
  return { key, value: typedNumber };
}
