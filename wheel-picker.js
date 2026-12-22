// A number wheel, like the iPhone's own timer: flick it and it glides to a stop on a number.
// Tap the number above or below to move by one. Tap the number in the middle to type any number you like.
//
//   buildWheelHtml({ id: "reps", values: [null, 1, 2, 3], value: 10 })   the HTML
//   startWheels(container, whenChanged)                                   call it once the HTML is on screen
//   whenChanged(id, value) runs for every number that passes the middle. null means "none" (shown as –).
//   setWheel(container, id, value) spins the wheel there by itself.
//
// format: how a number is written on the wheel. isClock: the numbers are seconds, typed as minutes and seconds.
// canType false: tapping the middle does nothing.
import { buildTypedClockHtml } from "./typed-number.js";
import { buzz } from "./haptics.js";

const NUMBER_HEIGHT = 44; // the same as .wheel-number in style.css
const NUMBERS_STYLED_EACH_SIDE = 3;
const formats = new Map();       // wheel id -> its format

// A number that isn't one of the wheel's steps (like 152.5) gets its own spot.
const addToValues = (values, value) => (values.includes(value) ? values : [...values, value].sort((first, second) => (first ?? -1) - (second ?? -1)));

export function formatClock(seconds) {
  const wholeSeconds = Math.round(seconds);
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
}

const buildNumbersHtml = (values, format) => values.map((value) => `<span class="wheel-number" data-value="${value ?? ""}">${value == null ? "–" : format(value)}</span>`).join("");

export function buildWheelHtml({ id, label, values, value, format = String, isClock = false, canType = true }) {
  formats.set(id, format);
  return `
    <div class="wheel" data-wheel="${id}" ${isClock ? "data-is-clock" : ""} ${canType ? "" : "data-no-typing"} data-start-value="${value ?? ""}">
      <div class="wheel-scroll" tabindex="0" role="spinbutton" aria-label="${label}">${buildNumbersHtml(addToValues(values, value ?? null), format)}</div>
    </div>`;
}

const getNumbers = (wheel) => [...wheel.querySelectorAll(".wheel-number")];
const readNumber = (number) => (number.dataset.value === "" ? null : Number(number.dataset.value));
const findIndexOf = (wheel, value) => getNumbers(wheel).findIndex((number) => readNumber(number) === (value ?? null));

// The number in the middle is biggest; the ones around it shrink and fade.
function drawWheel(wheel) {
  const { scroller, numbers } = wheel._parts;
  const exactIndex = scroller.scrollTop / NUMBER_HEIGHT;
  const middleIndex = Math.min(Math.max(Math.round(exactIndex), 0), numbers.length - 1);
  for (const number of wheel._parts.styled) number.style.cssText = "";
  wheel._parts.styled = numbers.slice(Math.max(middleIndex - NUMBERS_STYLED_EACH_SIDE, 0), middleIndex + NUMBERS_STYLED_EACH_SIDE + 1);
  for (const number of wheel._parts.styled) {
    const distance = Math.min(Math.abs(numbers.indexOf(number) - exactIndex), 2.5);
    number.style.opacity = Math.max(1 - distance * 0.62, 0.16);
    number.style.transform = `scale(${1 - distance * 0.24})`;
  }
  return middleIndex;
}

function startWheel(wheel, whenChanged) {
  const scroller = wheel.querySelector(".wheel-scroll");
  wheel._parts = { scroller, numbers: getNumbers(wheel), styled: [] };
  const startValue = wheel.dataset.startValue === "" ? null : Number(wheel.dataset.startValue);
  let middleIndex = findIndexOf(wheel, startValue);
  scroller.scrollTop = middleIndex * NUMBER_HEIGHT;
  drawWheel(wheel);
  describeForScreenReader();

  function describeForScreenReader() {
    scroller.setAttribute("aria-valuetext", wheel._parts.numbers[middleIndex].textContent);
  }

  // Gliding there by itself: the number it is going to counts right away, the ones it passes don't.
  let glideTarget = null;
  wheel._glideTo = (index) => {
    if (!wheel._parts.numbers[index]) return;
    glideTarget = Math.abs(scroller.scrollTop - index * NUMBER_HEIGHT) < 1 ? null : index; // null: it is already there
    middleIndex = index;
    describeForScreenReader();
    whenChanged(wheel.dataset.wheel, readNumber(wheel._parts.numbers[index]));
    const isMotionReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({ top: index * NUMBER_HEIGHT, behavior: isMotionReduced ? "auto" : "smooth" });
  };
  scroller.addEventListener("touchmove", () => { glideTarget = null; }, { passive: true });
  scroller.addEventListener("wheel", () => { glideTarget = null; }, { passive: true });

  // A finger can stop a glide halfway. Once the wheel rests, the number in the middle is the one that counts.
  let restTimer = null;
  const settle = () => {
    glideTarget = null;
    showMiddle(drawWheel(wheel));
  };
  function showMiddle(newIndex) {
    if (newIndex === middleIndex) return;
    middleIndex = newIndex;
    describeForScreenReader();
    whenChanged(wheel.dataset.wheel, readNumber(wheel._parts.numbers[middleIndex]));
  }

  scroller.addEventListener("scroll", () => {
    const newIndex = drawWheel(wheel);
    clearTimeout(restTimer);
    restTimer = setTimeout(() => { if (scroller.clientHeight) settle(); }, 160); // no height: the page was closed
    if (glideTarget !== null) {
      if (Math.abs(scroller.scrollTop - glideTarget * NUMBER_HEIGHT) < 1) glideTarget = null;
      return;
    }
    if (newIndex !== middleIndex) buzz(4);
    showMiddle(newIndex);
  }, { passive: true });

  scroller.addEventListener("click", (event) => {
    const number = event.target.closest(".wheel-number");
    if (!number) return;
    const tappedIndex = wheel._parts.numbers.indexOf(number);
    // Tapping fast: the number you tapped is still on its way to the middle, so go one further.
    if (glideTarget !== null) wheel._glideTo(tappedIndex === glideTarget ? tappedIndex + Math.sign(tappedIndex * NUMBER_HEIGHT - scroller.scrollTop) : tappedIndex);
    else if (tappedIndex === middleIndex) { if (!("noTyping" in wheel.dataset)) typeNumber(readNumber(number)); }
    else wheel._glideTo(tappedIndex);
  });

  scroller.addEventListener("keydown", (event) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    wheel._glideTo(middleIndex + step);
  });

  // Puts a typed number on the wheel, in the middle.
  wheel._placeValue = (value) => {
    const values = wheel._parts.numbers.map(readNumber);
    if (!values.includes(value)) {
      scroller.innerHTML = buildNumbersHtml(addToValues(values, value), formats.get(wheel.dataset.wheel));
      wheel._parts = { scroller, numbers: getNumbers(wheel), styled: [] };
    }
    middleIndex = findIndexOf(wheel, value);
    scroller.scrollTop = middleIndex * NUMBER_HEIGHT;
    drawWheel(wheel);
    describeForScreenReader();
    whenChanged(wheel.dataset.wheel, value);
  };

  function typeNumber(value) {
    const typingBox = document.createElement("div");
    typingBox.className = "wheel-typing";
    if ("isClock" in wheel.dataset) {
      typingBox.innerHTML = buildTypedClockHtml("wheel", value == null ? null : value / 60);
      typingBox.addEventListener("number-typed", ({ detail }) => {
        whenChanged(wheel.dataset.wheel, Math.round(detail.value * 60) || null); // a Save right after typing already has it
        if (detail.isDone) wheel._placeValue(Math.round(detail.value * 60) || null);
      });
    } else {
      typingBox.innerHTML = `<input inputmode="decimal" enterkeyhint="done" autocomplete="off" maxlength="6" aria-label="Type a number" value="${value ?? ""}">`;
      const input = typingBox.firstElementChild;
      const readTyped = () => Math.round((parseFloat(input.value.replace(",", ".")) || 0) * 100) / 100 || null;
      input.addEventListener("input", () => whenChanged(wheel.dataset.wheel, readTyped()));
      input.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); input.blur(); } });
      input.addEventListener("blur", () => wheel._placeValue(readTyped()));
    }
    typingBox.addEventListener("focusout", () => setTimeout(() => {
      if (typingBox.contains(document.activeElement)) return;
      typingBox.remove();
      wheel.classList.remove("is-typing");
    }, 10));
    wheel.append(typingBox);
    wheel.classList.add("is-typing");
    const firstInput = typingBox.querySelector("input");
    firstInput.focus({ preventScroll: true });
    firstInput.select();
  }
}

export function startWheels(container, whenChanged) {
  for (const wheel of container.querySelectorAll("[data-wheel]")) startWheel(wheel, whenChanged);
}

export function setWheel(container, id, value) {
  const wheel = container.querySelector(`[data-wheel="${id}"]`);
  const index = findIndexOf(wheel, value);
  if (index < 0) wheel._placeValue(value);
  else wheel._glideTo(index);
}

// makeSteps(5, 20, 5) -> [5, 10, 15, 20]
export function makeSteps(first, last, step) {
  return Array.from({ length: Math.round((last - first) / step) + 1 }, (unused, index) => Math.round((first + index * step) * 100) / 100);
}
