// Which days you train for a goal: seven circles and a switch between two ways to say it.
//   Specific days   M T W T F S S, tap the ones you train on
//   Times a week    1 to 7, tap how many. No day is picked: any day of the week counts.
// The goal builder and a goal's page on the Plan tab share it. How it is stored: weekdays [1-7] (1 = Monday) and
// timesPerWeek (a number, or null for specific days). See plan-progression.js.
import { spreadDaysOverWeek } from "./plan-progression.js";

const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// A row of choices with one highlight that slides to the picked one. choices: [[value, label]].
// buildAttributes(value) says what a tap on that choice does.
export function buildSlideTabsHtml(choices, pickedValue, buildAttributes) {
  return `
    <div class="slide-tabs" role="group"><i></i>${choices.map(([value, label]) => `
      <button type="button" ${buildAttributes(value)} data-value="${value}" aria-pressed="${value === pickedValue}">${label}</button>`).join("")}
    </div>`;
}

export function placeSlide(tabs) {
  const picked = tabs.querySelector(`[aria-pressed="true"]`);
  tabs.firstElementChild.style.cssText = picked ? `width:${picked.offsetWidth}px;transform:translateX(${picked.offsetLeft}px)` : "opacity:0";
}

export function pickSlideTab(tabs, pickedValue) {
  for (const button of tabs.querySelectorAll("button")) button.setAttribute("aria-pressed", button.dataset.value === String(pickedValue));
  placeSlide(tabs);
}

// buildAttributes("mode" or "circle") says what a tap does; the button also carries data-value or data-day (1 to 7).
export function buildTrainingDaysHtml({ weekdays, timesPerWeek }, buildAttributes) {
  return `
    <div class="training-days">
      ${buildSlideTabsHtml([["times", "Times a week"], ["days", "Specific days"]], timesPerWeek ? "times" : "days", () => buildAttributes("mode"))}
      <div class="day-circles">${WEEKDAY_NAMES.map((dayName, index) => `
        <button type="button" class="day-circle" ${buildAttributes("circle")} data-day="${index + 1}"></button>`).join("")}</div>
    </div>`;
}

// Fills in the circles in place, so they change color smoothly instead of being drawn again.
export function showTrainingDays(container, { weekdays, timesPerWeek }) {
  const box = container.querySelector(".training-days");
  pickSlideTab(box.querySelector(".slide-tabs"), timesPerWeek ? "times" : "days");
  box.querySelectorAll(".day-circle").forEach((circle, index) => {
    const number = index + 1;
    const isOn = timesPerWeek ? number <= timesPerWeek : weekdays.includes(number);
    circle.classList.toggle("is-on", isOn);
    circle.textContent = timesPerWeek ? number : WEEKDAY_NAMES[index][0];
    circle.setAttribute("aria-label", timesPerWeek ? `${number} times a week` : WEEKDAY_NAMES[index]);
    circle.setAttribute("aria-pressed", timesPerWeek ? number === timesPerWeek : isOn);
  });
}

// Going from "3 times" to specific days starts with 3 spread out days, and back again keeps the count.
export function switchTrainingMode({ weekdays, timesPerWeek }, mode) {
  if (mode === "times") return { weekdays, timesPerWeek: timesPerWeek ?? weekdays.length };
  return { weekdays: timesPerWeek && timesPerWeek !== weekdays.length ? spreadDaysOverWeek(timesPerWeek) : weekdays, timesPerWeek: null };
}

export function tapTrainingCircle({ weekdays, timesPerWeek }, number) {
  if (timesPerWeek) return { weekdays, timesPerWeek: number };
  if (weekdays.length === 1 && weekdays[0] === number) return { weekdays, timesPerWeek }; // keep at least one day
  return { weekdays: weekdays.includes(number) ? weekdays.filter((each) => each !== number) : [...weekdays, number].sort(), timesPerWeek };
}
