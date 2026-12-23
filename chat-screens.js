// The Agent tab (was Chat): talk to Gemini, it answers and acts on the app (chat.js, chat-tools.js).
// Chats are kept on this phone only. A reply that changed something has an Undo.
// Two views: the conversation, and the list of old chats.
import { buildHeaderBandHtml, logWorkoutFromChat, redrawCurrentTab } from "./app.js";
import { buildIconSvg } from "./icons.js";
import { showToast } from "./undo-toast.js";
import { openMemorySheet, getMemories } from "./agent-memory.js";
import { getHurts } from "./hurts.js";
import { buildChartHtml } from "./agent-charts.js";
import { readPhoto } from "./agent-photos.js";
import { fitAgentScreen, scrollToLatestMessage } from "./agent-keyboard.js";
import { canListen, isListening, startListening, stopListening } from "./voice-input.js";
import {
  getChatKey, setChatKey, getChatModel, loadChats, saveChats, makeChatTitle, askModel, writeDownSpeech, runActions, runConfirmedAction, setUpTools,
} from "./chat.js";

setUpTools((workout) => logWorkoutFromChat(workout));

let chats = loadChats();             // newest first
let currentChat = null;              // null = a brand new chat nobody has typed in yet
let aboutForNewChat = null;          // the screen "Ask the Agent" was opened from
let view = "chat";                   // "chat" or "history"
let isWorking = false;
let animatedMessageCount = 0;        // bubbles before this index have already played their entrance
let pickedPhoto = null;              // { photo, thumbnail } waiting in the composer
const sentPhotos = new WeakMap();    // message -> full photo, this visit only (the saved chat keeps just the small one)
const undoFunctions = new Map();     // undoId -> function (latest reply only, this visit only: an older Undo would also wipe newer changes)

const SUGGESTIONS = [
  [buildIconSvg("check"), "Log a run", "I just ran 3 miles in 30 minutes, log it"],
  [buildIconSvg("calendar"), "Build my plan", "Build me a 4 day push/pull/legs plan"],
  [buildIconSvg("flame"), "How's my week?", "How is my week going?"],
  [buildIconSvg("flag"), "Race check", "How are my race times and what do I need to improve?"],
];
// Opened from another screen: things that make sense there.
const SUGGESTIONS_BY_TAB = {
  today: [[buildIconSvg("check"), "Log today's", "I did today's workout as planned, log it"], [buildIconSvg("clock"), "I'm short on time", "I only have 20 minutes today. What should I do?"], [buildIconSvg("battery"), "I'm tired", "I'm tired today. What should I do?"], [buildIconSvg("lifebuoy"), "Something hurts", "Something hurts. Can you swap what loads it?"]],
  week: [[buildIconSvg("calendar"), "Build my plan", "Build me a 4 day push/pull/legs plan"], [buildIconSvg("move"), "I fell behind", "I fell behind this week. Fix the rest of it"], [buildIconSvg("swap"), "Move a workout", "Move a workout to another day this week"], [buildIconSvg("battery"), "Easier week", "Make this week easier"]],
  progress: [[buildIconSvg("flame"), "How's my week?", "How is my week going?"], [buildIconSvg("scale"), "Why did it stall?", "Which of my lifts has stalled, and why?"], [buildIconSvg("target"), "Am I on pace?", "Am I on pace for my goals?"], [buildIconSvg("flag"), "Race check", "How are my race times and what do I need to improve?"]],
  moves: [[buildIconSvg("template"), "Build a workout", "Build me a 45 minute push workout"], [buildIconSvg("swap"), "Swap a move", "What can I do instead of squats?"], [buildIconSvg("person"), "Loosen up", "Give me a 10 minute mobility workout"], [buildIconSvg("lifebuoy"), "Something hurts", "Something hurts. Can you swap what loads it?"]],
  "check-in": [], race: [], // from a card on Today: you already know what you want to change
};

const ICONS = {
  history: `<path d="M12 7v5l3 2M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4 4.5V8h3.5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  up: `<path d="M12 19V6M6 11.5L12 5.5l6 6"/>`,
  close: `<path d="M6 6l12 12M18 6L6 18"/>`,
  copy: `<rect x="8.5" y="8.5" width="10" height="11" rx="2.2"/><path d="M15.5 8.5V6.7A2.2 2.2 0 0 0 13.3 4.5H7.7A2.2 2.2 0 0 0 5.5 6.7v6.6a2.2 2.2 0 0 0 2.2 2.2h.8"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  share: `<path d="M12 15V4M8 7.5L12 3.5l4 4M6 11.5v6.3a1.7 1.7 0 0 0 1.7 1.7h8.6a1.7 1.7 0 0 0 1.7-1.7v-6.3"/>`,
  thumbUp: `<path d="M8 11v8.5H5V11zM8 11l3.3-6.2c1.6 0 2.4 1.2 2.1 2.6L13 10h5a1.8 1.8 0 0 1 1.8 2.1l-1 5.6a2.2 2.2 0 0 1-2.2 1.8H8"/>`,
  thumbDown: `<path d="M8 13V4.5H5V13zM8 13l3.3 6.2c1.6 0 2.4-1.2 2.1-2.6L13 14h5a1.8 1.8 0 0 0 1.8-2.1l-1-5.6A2.2 2.2 0 0 0 16.6 4.5H8"/>`,
  trash: `<path d="M5 7h14M10 7V4.8h4V7M7 7l.8 12h8.4L17 7M10 10.5v5.5M14 10.5v5.5"/>`,
  mic: `<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>`,
  camera: `<path d="M4 8.8A1.8 1.8 0 0 1 5.8 7h2l1.4-2.2h5.6L16.2 7h2A1.8 1.8 0 0 1 20 8.8v8.4a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 17.2z"/><circle cx="12" cy="13" r="3.4"/>`,
  sparkle: `<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>`,
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const messagesOfCurrentChat = () => currentChat?.messages ?? [];

const saveCurrentChat = () => { if (currentChat) saveChatInList(currentChat); };

// An answer can arrive after you opened another chat, so it is saved in the chat that asked.
function saveChatInList(chat) {
  chat.title = makeChatTitle(chat.messages);
  chat.updatedAt = new Date().toISOString();
  chats = [chat, ...chats.filter((each) => each.id !== chat.id)];
  saveChats(chats);
}

function describeAge(isoTime) {
  const minutes = Math.round((Date.now() - new Date(isoTime)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}


// ============================================================
// Drawing
// ============================================================

function buildResultsHtml(message, messageIndex) {
  const resultsHtml = (message.results ?? []).map((result, resultIndex) => {
    if (result.problem) return `<div class="agent-result is-problem">${buildIconSvg("warning")} ${escapeHtml(result.problem)}</div>`;
    if (result.chart) return buildChartHtml(result.chart);
    if (result.summary) return `<div class="agent-result"><span class="agent-result-check">${icon("check")}</span>${escapeHtml(result.summary)}</div>`;
    return `<div class="agent-result is-pending"><span>${escapeHtml(result.label)}</span>
      <button class="small-button" data-chat-action="confirm" data-message="${messageIndex}" data-result="${resultIndex}">Do it</button></div>`;
  }).join("");
  return resultsHtml + buildChipsHtml(message, messageIndex);
}

// An answer that never came: the error stays out of what the model reads, and Try again asks once more.
const OLD_LIMIT_TEXT = "Out of free uses for now. Try again in a bit."; // saved by older versions of the app
const isFailedAnswer = (message) => Boolean(message?.isFailed) || message?.text === OLD_LIMIT_TEXT;

const canUndo = (message) => Boolean(message?.undoId && undoFunctions.has(message.undoId));

// Undo, then up to three next steps. Only the newest answer keeps its next steps.
function buildChipsHtml(message, messageIndex) {
  const isNewest = messageIndex === messagesOfCurrentChat().length - 1 && !isWorking;
  const chips = isNewest ? message.chips ?? [] : [];
  const canTryAgain = isNewest && isFailedAnswer(message);
  if (!canUndo(message) && !canTryAgain && chips.length === 0) return "";
  return `<div class="agent-chips">
    ${canTryAgain ? `<button class="agent-chip is-next" data-chat-action="try-again">Try again</button>` : ""}
    ${canUndo(message) ? `<button class="agent-chip" data-chat-action="undo" data-message="${messageIndex}">${buildIconSvg("undo")} Undo</button>` : ""}
    ${chips.map((chip, chipIndex) => `<button class="agent-chip is-next" data-chat-action="chip" data-message="${messageIndex}" data-chip="${chipIndex}">${escapeHtml(chip.label)}</button>`).join("")}</div>`;
}

function buildToolbarHtml(message, messageIndex) {
  const button = (action, iconName, label, isOn = false) =>
    `<button class="agent-tool ${isOn ? "is-on" : ""}" data-chat-action="${action}" data-message="${messageIndex}" aria-label="${label}">${icon(iconName)}</button>`;
  return `<div class="agent-toolbar">
    ${button("thumb-up", "thumbUp", "Good answer", message.feedback === 1)}${button("thumb-down", "thumbDown", "Bad answer", message.feedback === -1)}
    ${button("copy", "copy", "Copy")}${button("share", "share", "Share")}</div>`;
}

// about = the screen you came from (app.js) or a card on Today (coach-screens.js). It stays with the chat.
const getAbout = () => (currentChat ? currentChat.about : aboutForNewChat) ?? null;
const getSuggestions = () => SUGGESTIONS_BY_TAB[getAbout()?.tab] ?? SUGGESTIONS;

function buildMemoryButtonHtml() {
  const count = getMemories().length + getHurts().length;
  return `<button class="quiet-button accent agent-memory-button" data-chat-action="open-memory">What I remember${count ? ` (${count})` : ""}</button>`;
}

function buildMessagesHtml() {
  const messages = messagesOfCurrentChat();
  if (!messages.length) {
    return `<div class="agent-welcome">
      <div class="agent-orb">${icon("sparkle")}</div>
      <h2 class="display-title">What can I do for you?</h2>
      <p class="muted">Type it, say it, or send a photo.</p>
      <div class="agent-suggestions">${getSuggestions().map(([emoji, label, prompt], index) =>
        `<button class="agent-suggestion" style="--i:${index}" data-chat-action="suggest" data-prompt="${escapeHtml(prompt)}"><span>${emoji}</span>${label}</button>`).join("")}</div>
      ${getAbout() ? "" : buildMemoryButtonHtml()}
    </div>`;
  }
  const bubblesHtml = messages.map((message, messageIndex) => `
    <div class="agent-row ${message.role === "user" ? "is-mine" : "is-agent"} ${messageIndex >= animatedMessageCount ? "is-new" : ""}">
      ${message.thumbnail ? `<img class="agent-photo" src="${message.thumbnail}" alt="Your photo">` : ""}
      ${message.text ? `<div class="agent-bubble">${escapeHtml(message.text).replace(/\n/g, "<br>")}</div>` : ""}
      ${message.role === "assistant" ? buildResultsHtml(message, messageIndex) + (isFailedAnswer(message) ? "" : buildToolbarHtml(message, messageIndex)) : ""}
    </div>`).join("");
  const thinkingHtml = isWorking ? `<div class="agent-row is-agent is-new"><div class="agent-bubble agent-typing"><i></i><i></i><i></i></div></div>` : "";
  return bubblesHtml + thinkingHtml;
}

function redrawMessages({ scrollToEnd = true } = {}) {
  const messagesElement = document.getElementById("chat-messages");
  if (!messagesElement) return;
  messagesElement.innerHTML = buildMessagesHtml();
  animatedMessageCount = messagesOfCurrentChat().length;
  if (scrollToEnd) scrollToLatestMessage({ isSmooth: true });
}

function buildHistoryHtml() {
  const listHtml = chats.length ? chats.map((chat, index) => `
    <div class="agent-chat-item" style="--i:${Math.min(index, 8)}">
      <button class="agent-chat-open" data-chat-action="open-chat" data-chat="${chat.id}">
        <strong>${escapeHtml(chat.title)}</strong>
        <span class="muted">${chat.messages.length} messages · ${describeAge(chat.updatedAt)}</span>
      </button>
      <button class="agent-tool" data-chat-action="delete-chat" data-chat="${chat.id}" aria-label="Delete chat">${icon("trash")}</button>
    </div>`).join("") : `<p class="muted agent-empty">No chats yet.</p>`;
  return `<button class="primary-button" data-chat-action="new-chat">${icon("plus")} New chat</button>
    <div class="agent-chat-list">${listHtml}</div>
    ${buildMemoryButtonHtml()}
    <p class="muted agent-footnote">Model ${escapeHtml(getChatModel())} · <a href="#" data-chat-action="remove-key">Remove key</a></p>`;
}

// Above the box: what you were looking at, and the photo about to be sent. Both can be taken away.
function buildComposerTopHtml() {
  const about = getAbout();
  const buildPill = (contentHtml, action, label) => `<span class="agent-about">${contentHtml}<button type="button" data-chat-action="${action}" aria-label="${label}">${icon("close")}</button></span>`;
  return `
    ${about ? buildPill(`About: ${escapeHtml(about.label)}`, "drop-about", "Don't use this screen") : ""}
    ${pickedPhoto ? buildPill(`<img src="${pickedPhoto.thumbnail}" alt="Photo to send">`, "drop-photo", "Remove photo") : ""}`;
}

function redrawComposerTop() {
  const composerTop = document.getElementById("chat-composer-top");
  if (composerTop) composerTop.innerHTML = buildComposerTopHtml();
}

export function drawChatTab() {
  if (!getChatKey()) {
    return `${buildHeaderBandHtml("Agent", "Your AI coach")}<div class="tab-body"><div class="card agent-setup">
      <div class="agent-orb">${icon("sparkle")}</div>
      <h2 class="display-title">Add your Gemini key</h2>
      <p class="muted">Free at aistudio.google.com/apikey. It stays on this phone and is only sent to Google.</p>
      <input id="chat-key-input" type="password" placeholder="Paste your API key" autocomplete="off" autocapitalize="off" spellcheck="false">
      <button class="primary-button" data-chat-action="save-key">Save key</button></div></div>`;
  }
  const headerButtons = `<div class="header-right">
    <button class="menu-button" data-chat-action="${view === "history" ? "show-chat" : "show-history"}" aria-label="${view === "history" ? "Back to chat" : "Chat history"}">${icon(view === "history" ? "close" : "history")}</button>
    <button class="menu-button" data-chat-action="new-chat" aria-label="New chat">${icon("plus")}</button></div>`;
  if (view === "history") return `${buildHeaderBandHtml("Chats", `${chats.length} saved`, headerButtons)}<div class="tab-body">${buildHistoryHtml()}</div>`;
  animatedMessageCount = 0;
  queueMicrotask(() => { fitAgentScreen(); scrollToLatestMessage(); }); // once it is on the screen
  return `${buildHeaderBandHtml("Agent", "Your AI coach", headerButtons)}<div class="tab-body agent-body">
    <div id="chat-messages">${buildMessagesHtml()}</div>
    <form id="chat-form" class="agent-composer">
      <div id="chat-composer-top" class="agent-composer-top">${buildComposerTopHtml()}</div>
      <div class="agent-input-wrap">
        <label class="agent-camera" aria-label="Add a photo">${icon("camera")}<input id="chat-photo" type="file" accept="image/*"></label>
        <input id="chat-input" placeholder="Ask me anything" autocomplete="off" enterkeyhint="send">
        <button type="button" id="chat-clear" class="agent-clear" data-chat-action="clear-input" aria-label="Clear" hidden>${icon("close")}</button>
      </div>
      ${canListen ? `<button type="button" class="agent-mic" data-chat-action="mic" aria-label="Talk">${icon("mic")}</button>` : ""}
      <button class="agent-send" aria-label="Send">${icon("up")}</button>
    </form></div>`;
}


// ============================================================
// Sending
// ============================================================

async function sendMessage(text) {
  if (isWorking) return;
  if (!currentChat) currentChat = { id: crypto.randomUUID(), title: "", updatedAt: "", messages: [], about: aboutForNewChat };
  const chat = currentChat;
  const userMessage = { role: "user", text };
  if (pickedPhoto) {
    userMessage.thumbnail = pickedPhoto.thumbnail;
    sentPhotos.set(userMessage, pickedPhoto.photo);
    pickedPhoto = null;
  }
  const messageToUndo = findMessageToUndo();
  chat.messages.push(userMessage);
  saveCurrentChat();
  redrawComposerTop();
  // "Undo that" doesn't need the model.
  if (messageToUndo && /^\s*(undo|undo (that|it|this)|take (that|it) back)[.!]?\s*$/i.test(text)) {
    undoMessage(messageToUndo);
    chat.messages.push({ role: "assistant", text: "Done. Everything is back the way it was." });
    saveCurrentChat();
    redrawMessages();
    return;
  }
  await answerChat(chat);
}

// Asks the model about everything said so far in this chat, and adds its answer.
async function answerChat(chat) {
  isWorking = true;
  redrawMessages();
  try {
    const { reply, actions, chips, problem } = await askModel(chat.messages.filter((message) => !isFailedAnswer(message)).map(describeMessageForModel), { about: chat.about });
    const { results, undo } = runActions(actions);
    if (problem) results.push({ problem });
    addAnswer(chat, { role: "assistant", text: reply || (results.length ? "" : "I have no answer for that. Try it another way."), results, chips }, undo);
  } catch (error) {
    chat.messages.push({ role: "assistant", text: error.message || "Something went wrong.", isFailed: true });
  }
  isWorking = false;
  saveChatInList(chat);
  if (document.getElementById("chat-messages")) redrawMessages();
}

function addAnswer(chat, message, undo) {
  if (undo) { undoFunctions.clear(); message.undoId = crypto.randomUUID(); undoFunctions.set(message.undoId, undo); }
  chat.messages.push(message);
}

// The model also hears what its actions did, so "move that to Friday" and "try again" make sense to it.
function describeMessageForModel(message) {
  const outcomes = (message.results ?? []).map((result) => result.summary ?? result.problem ?? (result.pending && `waiting for a tap: ${result.label}`) ?? (result.chart && `showed a chart: ${result.chart.title}`)).filter(Boolean);
  const photo = sentPhotos.get(message);
  const photoNote = message.thumbnail && !photo ? "(sent a photo you can no longer see)" : "";
  return { role: message.role, photo, text: [message.text, photoNote, outcomes.length && `(App: ${outcomes.join("; ")})`].filter(Boolean).join("\n") || "Look at this photo." };
}

const findMessageToUndo = () => messagesOfCurrentChat().find(canUndo) ?? null;

function undoMessage(message) {
  undoFunctions.get(message.undoId)?.();
  undoFunctions.delete(message.undoId);
  message.results = [{ summary: "Undone" }];
}

function updateClearButton() {
  const input = document.getElementById("chat-input");
  const clearButton = document.getElementById("chat-clear");
  if (input && clearButton) clearButton.hidden = !input.value;
}

document.addEventListener("input", (event) => { if (event.target.id === "chat-input") updateClearButton(); });

document.addEventListener("submit", (event) => {
  if (event.target.id !== "chat-form") return;
  event.preventDefault();
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if ((!text && !pickedPhoto) || isWorking) return;
  input.value = "";
  updateClearButton();
  sendMessage(text);
});


document.addEventListener("change", async (event) => {
  if (event.target.id !== "chat-photo" || !event.target.files[0]) return;
  try { pickedPhoto = await readPhoto(event.target.files[0]); } catch (error) { showToast(error.message); }
  event.target.value = ""; // so the same photo can be picked again
  redrawComposerTop();
});


// ============================================================
// Talking
// ============================================================

function talk(micButton) {
  if (isListening()) { stopListening(); return; }
  const input = document.getElementById("chat-input");
  const usualPlaceholder = input.placeholder;
  let heardText = "";
  micButton.classList.add("is-listening");
  input.placeholder = "Listening. Tap to stop";
  startListening({
    writeDownSpeech,
    onWords(words) { heardText = words; input.value = words; updateClearButton(); },
    onWriting() { micButton.classList.remove("is-listening"); input.placeholder = "Writing it down…"; },
    onEnd(errorText) {
      micButton.classList.remove("is-listening");
      input.placeholder = usualPlaceholder;
      if (errorText) showToast(errorText);
      if (heardText && !isWorking && document.getElementById("chat-input") === input) { input.value = ""; updateClearButton(); sendMessage(heardText); }
    },
  });
}


// ============================================================
// Taps
// ============================================================

// Also used by "Ask the Agent" in the + menu, which says what you were looking at.
export function startNewChat(about = null) {
  aboutForNewChat = about;
  pickedPhoto = null;
  currentChat = null;
  view = "chat";
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older iOS: fall back below */ }
  const scratch = document.createElement("textarea");
  scratch.value = text; scratch.style.cssText = "position:fixed;opacity:0";
  document.body.append(scratch); scratch.select();
  const didCopy = document.execCommand("copy");
  scratch.remove();
  return didCopy;
}

function flashButton(button, iconName) {
  const original = button.innerHTML;
  button.innerHTML = icon(iconName);
  button.classList.add("is-on");
  setTimeout(() => { button.innerHTML = original; button.classList.remove("is-on"); }, 1200);
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-chat-action]");
  if (!button) return;
  event.preventDefault();
  const { chatAction } = button.dataset;
  const message = messagesOfCurrentChat()[Number(button.dataset.message)];

  if (chatAction === "save-key") {
    const key = document.getElementById("chat-key-input").value.trim();
    if (key.length >= 12) { setChatKey(key); redrawCurrentTab(); }
  }
  if (chatAction === "remove-key") { if (confirm("Remove the key from this phone?")) { setChatKey(""); redrawCurrentTab(); } }
  if (chatAction === "new-chat") { startNewChat(); redrawCurrentTab(); document.getElementById("chat-input")?.focus(); }
  if (chatAction === "show-history") { view = "history"; redrawCurrentTab(); }
  if (chatAction === "show-chat") { view = "chat"; redrawCurrentTab(); }
  if (chatAction === "open-chat") { currentChat = chats.find((chat) => chat.id === button.dataset.chat) ?? null; view = "chat"; redrawCurrentTab(); }
  if (chatAction === "delete-chat") {
    if (!confirm("Delete this chat?")) return;
    chats = chats.filter((chat) => chat.id !== button.dataset.chat);
    if (currentChat?.id === button.dataset.chat) currentChat = null;
    saveChats(chats);
    redrawCurrentTab();
  }
  if (chatAction === "clear-input") {
    const input = document.getElementById("chat-input");
    input.value = ""; updateClearButton(); input.focus();
  }
  if (chatAction === "mic") talk(button);
  if (chatAction === "open-memory") openMemorySheet();
  if (chatAction === "drop-photo") { pickedPhoto = null; redrawComposerTop(); }
  if (chatAction === "drop-about") {
    aboutForNewChat = null;
    if (currentChat) { currentChat.about = null; saveCurrentChat(); }
    redrawComposerTop();
    redrawMessages();
  }
  if (["chip", "suggest", "try-again"].includes(chatAction)) document.getElementById("chat-input")?.blur(); // the answer gets the whole screen
  if (chatAction === "chip" && !isWorking) {
    const chip = message.chips[Number(button.dataset.chip)];
    if (chip.say) { sendMessage(String(chip.say)); return; }
    const { results, undo } = runActions(chip.actions);
    message.chips = [];
    addAnswer(currentChat, { role: "assistant", text: "", results }, undo);
    saveCurrentChat();
    redrawMessages();
  }
  if (chatAction === "try-again" && !isWorking) {
    currentChat.messages.pop();
    answerChat(currentChat);
  }
  if (chatAction === "suggest" && !isWorking) sendMessage(button.dataset.prompt);

  if (chatAction === "thumb-up" || chatAction === "thumb-down") {
    const wanted = chatAction === "thumb-up" ? 1 : -1;
    message.feedback = message.feedback === wanted ? 0 : wanted;
    saveCurrentChat();
    redrawMessages({ scrollToEnd: false });
    navigator.vibrate?.(8);
  }
  if (chatAction === "copy") { if (await copyText(message.text)) flashButton(button, "check"); }
  if (chatAction === "share") {
    try { await navigator.share({ text: message.text }); }
    catch (error) { if (error.name !== "AbortError" && await copyText(message.text)) flashButton(button, "check"); }
  }
  if (chatAction === "undo") {
    undoMessage(message);
    saveCurrentChat();
    redrawMessages({ scrollToEnd: false });
  }
  if (chatAction === "confirm") {
    const resultIndex = Number(button.dataset.result);
    button.disabled = true;
    message.results[resultIndex] = await runConfirmedAction(message.results[resultIndex].pending);
    saveCurrentChat();
    redrawMessages({ scrollToEnd: false });
  }
});
