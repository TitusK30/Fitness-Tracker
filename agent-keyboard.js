// Keeps the Agent's chat box right above the iPhone keyboard.
// The iPhone doesn't shrink the page when the keyboard opens, it pushes the page up instead.
// So while you type, the Agent screen is made exactly as tall as the part you can still see (.is-agent-typing in style.css).

const KEYBOARD_IS_AT_LEAST = 120;           // pixels. Less than this missing is a browser bar, not a keyboard
const USUAL_SHARE_LEFT_TO_SEE = 0.63;       // of the screen, until this phone's own keyboard has been measured
const KEYBOARD_OPENS_WITHIN = 900;          // milliseconds
const HEIGHT_STORAGE_KEY = "fitness-height-above-keyboard";

// From iOS 26 the ⌃ ⌄ ✓ bar floats over the page, and the phone doesn't count it as part of the keyboard.
const FLOATING_BAR_HEIGHT = 60;
const isIPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const hasFloatingBar = isIPhone && CSS.supports("animation-timeline: scroll()"); // arrived in iOS 26 too

const visiblePart = window.visualViewport;
let keyboardExpectedUntil = 0;

const isTyping = () => Boolean(document.activeElement?.matches("#chat-input, #chat-key-input"));
const getScreenHeight = () => document.documentElement.clientHeight;
const isKeyboardUp = () => getScreenHeight() - visiblePart.height > KEYBOARD_IS_AT_LEAST;

export function scrollToLatestMessage({ isSmooth = false } = {}) {
  const messagesElement = document.getElementById("chat-messages");
  if (!messagesElement || messagesElement.querySelector(".agent-welcome")) return;
  messagesElement.scrollTo({ top: messagesElement.scrollHeight, behavior: isSmooth ? "smooth" : "auto" });
}

export function fitAgentScreen() {
  const isExpected = Date.now() < keyboardExpectedUntil;
  const shouldFit = isTyping() && (isKeyboardUp() || isExpected);
  const wasFitted = document.body.classList.contains("is-agent-typing");
  document.body.classList.toggle("is-agent-typing", shouldFit);
  if (!shouldFit) { if (wasFitted) scrollToLatestMessage(); return; }

  const expectedHeight = Number(localStorage.getItem(HEIGHT_STORAGE_KEY)) || getScreenHeight() * USUAL_SHARE_LEFT_TO_SEE;
  const heightAboveKeyboard = isKeyboardUp() ? visiblePart.height : expectedHeight;
  const newHeight = `${Math.round(heightAboveKeyboard - (hasFloatingBar ? FLOATING_BAR_HEIGHT : 0))}px`;
  const pageStyle = document.documentElement.style;
  const didHeightChange = !wasFitted || pageStyle.getPropertyValue("--agent-height") !== newHeight;
  pageStyle.setProperty("--agent-top", `${Math.round(visiblePart.offsetTop)}px`); // how far the phone pushed the page up
  pageStyle.setProperty("--agent-height", newHeight);
  if (didHeightChange) scrollToLatestMessage();
}

// The box moves up before the keyboard arrives. The phone then sees it is not covered, and leaves the page where it is.
document.addEventListener("focusin", () => {
  if (!isTyping()) return;
  if (isIPhone && !isKeyboardUp()) {
    keyboardExpectedUntil = Date.now() + KEYBOARD_OPENS_WITHIN;
    setTimeout(fitAgentScreen, KEYBOARD_OPENS_WITHIN + 50); // no keyboard came (a real one is connected): back to normal
  }
  fitAgentScreen();
});

const fitAfterThisTap = () => setTimeout(fitAgentScreen);
document.addEventListener("focusout", fitAfterThisTap);
document.addEventListener("click", fitAfterThisTap); // a redraw can take the box away without a focusout

let rememberTimer = null;
visiblePart.addEventListener("resize", () => {
  fitAgentScreen();
  clearTimeout(rememberTimer);
  rememberTimer = setTimeout(() => {
    if (isTyping() && isKeyboardUp()) localStorage.setItem(HEIGHT_STORAGE_KEY, Math.round(visiblePart.height));
  }, 400);
});
visiblePart.addEventListener("scroll", fitAgentScreen);

// Tapping a button in the chat doesn't put the keyboard away by itself, so nothing moves under your finger.
document.addEventListener("mousedown", (event) => {
  if (isTyping() && event.target.closest(".agent-body button")) event.preventDefault();
});

// While typing only the messages scroll. Dragging anything else would slide the whole page around.
document.addEventListener("touchmove", (event) => {
  if (!document.body.classList.contains("is-agent-typing") || !event.target.closest("#screen")) return;
  const messagesElement = event.target.closest("#chat-messages");
  const canScroll = messagesElement && messagesElement.scrollHeight > messagesElement.clientHeight;
  if (!canScroll && event.target.id !== "chat-input" && event.cancelable) event.preventDefault();
}, { passive: false });
