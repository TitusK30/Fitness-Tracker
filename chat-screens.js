// The Agent tab (was Chat): talk to Gemini, it answers and acts on the app (chat.js, chat-tools.js).
// Chats are kept on this phone only. A reply that changed something has an Undo.
// Two views: the conversation, and the list of old chats.
import { buildHeaderBandHtml, logWorkoutFromChat, redrawCurrentTab } from "./app.js";
import { buildIconSvg } from "./icons.js";
import { canListen, isListening, startListening, stopListening } from "./voice-input.js";
import {
  getChatKey, setChatKey, getChatModel, loadChats, saveChats, makeChatTitle, askModel, runActions, runConfirmedAction, setUpTools,
} from "./chat.js";

setUpTools((workout) => logWorkoutFromChat(workout));

let chats = loadChats();             // newest first
let currentChat = null;              // null = a brand new chat nobody has typed in yet
let view = "chat";                   // "chat" or "history"
let isWorking = false;
let animatedMessageCount = 0;        // bubbles before this index have already played their entrance
const undoFunctions = new Map();     // undoId -> function (latest reply only, this visit only: an older Undo would also wipe newer changes)

const SUGGESTIONS = [
  [buildIconSvg("check"), "Log a run", "I just ran 3 miles in 30 minutes, log it"],
  [buildIconSvg("template"), "Build a workout", "Build me a push workout focused on strength"],
  [buildIconSvg("flag"), "Race check", "How are my race times and what do I need to improve?"],
  [buildIconSvg("calendar"), "Plan my week", "Help me plan my training week"],
];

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
  sparkle: `<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>`,
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const messagesOfCurrentChat = () => currentChat?.messages ?? [];

function saveCurrentChat() {
  if (!currentChat) return;
  currentChat.title = makeChatTitle(currentChat.messages);
  currentChat.updatedAt = new Date().toISOString();
  chats = [currentChat, ...chats.filter((chat) => chat.id !== currentChat.id)];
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
    if (result.summary) return `<div class="agent-result"><span class="agent-result-check">${icon("check")}</span>${escapeHtml(result.summary)}</div>`;
    return `<div class="agent-result is-pending"><span>${escapeHtml(result.label)}</span>
      <button class="small-button" data-chat-action="confirm" data-message="${messageIndex}" data-result="${resultIndex}">Do it</button></div>`;
  }).join("");
  const undoHtml = message.undoId && undoFunctions.has(message.undoId)
    ? `<button class="agent-undo" data-chat-action="undo" data-message="${messageIndex}">${buildIconSvg("undo")} Undo</button>` : "";
  return resultsHtml + undoHtml;
}

function buildToolbarHtml(message, messageIndex) {
  const button = (action, iconName, label, isOn = false) =>
    `<button class="agent-tool ${isOn ? "is-on" : ""}" data-chat-action="${action}" data-message="${messageIndex}" aria-label="${label}">${icon(iconName)}</button>`;
  return `<div class="agent-toolbar">
    ${button("thumb-up", "thumbUp", "Good answer", message.feedback === 1)}${button("thumb-down", "thumbDown", "Bad answer", message.feedback === -1)}
    ${button("copy", "copy", "Copy")}${button("share", "share", "Share")}</div>`;
}

function buildMessagesHtml() {
  const messages = messagesOfCurrentChat();
  if (!messages.length) {
    return `<div class="agent-welcome">
      <div class="agent-orb">${icon("sparkle")}</div>
      <h2 class="display-title">What can I do for you?</h2>
      <p class="muted">Ask anything. I can also log workouts, build plans and change your goals.</p>
      <div class="agent-suggestions">${SUGGESTIONS.map(([emoji, label, prompt], index) =>
        `<button class="agent-suggestion" style="--i:${index}" data-chat-action="suggest" data-prompt="${escapeHtml(prompt)}"><span>${emoji}</span>${label}</button>`).join("")}</div>
    </div>`;
  }
  const bubblesHtml = messages.map((message, messageIndex) => `
    <div class="agent-row ${message.role === "user" ? "is-mine" : "is-agent"} ${messageIndex >= animatedMessageCount ? "is-new" : ""}">
      <div class="agent-bubble">${escapeHtml(message.text).replace(/\n/g, "<br>")}</div>
      ${message.role === "assistant" ? buildResultsHtml(message, messageIndex) + buildToolbarHtml(message, messageIndex) : ""}
    </div>`).join("");
  const thinkingHtml = isWorking ? `<div class="agent-row is-agent is-new"><div class="agent-bubble agent-typing"><i></i><i></i><i></i></div></div>` : "";
  return bubblesHtml + thinkingHtml;
}

function redrawMessages({ scrollToEnd = true } = {}) {
  const messagesElement = document.getElementById("chat-messages");
  if (!messagesElement) return;
  messagesElement.innerHTML = buildMessagesHtml();
  animatedMessageCount = messagesOfCurrentChat().length;
  if (scrollToEnd) window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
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
    <p class="muted agent-footnote">Model ${escapeHtml(getChatModel())} · <a href="#" data-chat-action="remove-key">Remove key</a></p>`;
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
  return `${buildHeaderBandHtml("Agent", "Your AI coach", headerButtons)}<div class="tab-body agent-body">
    <div id="chat-messages">${buildMessagesHtml()}</div>
    <form id="chat-form" class="agent-composer">
      <div class="agent-input-wrap">
        <input id="chat-input" placeholder="Ask or tell me anything" autocomplete="off" enterkeyhint="send">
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
  if (!currentChat) currentChat = { id: crypto.randomUUID(), title: "", updatedAt: "", messages: [] };
  currentChat.messages.push({ role: "user", text });
  saveCurrentChat();
  isWorking = true;
  redrawMessages();
  try {
    const { reply, actions } = await askModel(currentChat.messages.map(({ role, text: messageText }) => ({ role, text: messageText })));
    const { results, undo } = runActions(actions);
    const assistantMessage = { role: "assistant", text: reply || (results.length ? "Done." : "…"), results };
    if (undo) { undoFunctions.clear(); assistantMessage.undoId = crypto.randomUUID(); undoFunctions.set(assistantMessage.undoId, undo); }
    currentChat.messages.push(assistantMessage);
  } catch (error) {
    currentChat.messages.push({ role: "assistant", text: error.message || "Something went wrong." });
  }
  isWorking = false;
  saveCurrentChat();
  if (document.getElementById("chat-messages")) redrawMessages();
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
  if (!text || isWorking) return;
  input.value = "";
  updateClearButton();
  sendMessage(text);
});


// ============================================================
// Taps
// ============================================================

// Also used by "Ask the Agent" in the + menu.
export function startNewChat() {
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
  if (chatAction === "open-chat") { currentChat = chats.find((chat) => chat.id === button.dataset.chat) ?? null; view = "chat"; redrawCurrentTab(); window.scrollTo(0, document.body.scrollHeight); }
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
  if (chatAction === "mic") {
    if (isListening()) { stopListening(); return; }
    const input = document.getElementById("chat-input");
    const micButton = button;
    micButton.classList.add("is-listening");
    let heardText = "";
    startListening((words) => { heardText = words; input.value = words; updateClearButton(); }, () => {
      micButton.classList.remove("is-listening");
      if (heardText && !isWorking && document.getElementById("chat-input") === input) { input.value = ""; updateClearButton(); sendMessage(heardText); }
    });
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
    undoFunctions.get(message.undoId)?.();
    undoFunctions.delete(message.undoId);
    message.results = [{ summary: "Undone. Everything is back the way it was." }];
    saveCurrentChat();
    redrawCurrentTab(); // other tabs' numbers may have changed
  }
  if (chatAction === "confirm") {
    const resultIndex = Number(button.dataset.result);
    button.disabled = true;
    message.results[resultIndex] = await runConfirmedAction(message.results[resultIndex].pending);
    saveCurrentChat();
    redrawMessages({ scrollToEnd: false });
  }
});
