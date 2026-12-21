// The Chat tab: type what you did or what you want, the agent answers and acts (see chat.js, chat-tools.js).
// The conversation is kept on this phone only. Every reply that changed something gets an Undo button.
import { buildHeaderBandHtml, logWorkoutFromChat, redrawCurrentTab } from "./app.js";
import {
  getChatKey, setChatKey, getChatModel, loadChatMessages, saveChatMessages, askModel, runActions, runConfirmedAction, setUpTools,
} from "./chat.js";

setUpTools((workout) => logWorkoutFromChat(workout));

let messages = loadChatMessages();   // { role, text, results?, undoId? }
const undoFunctions = new Map();     // undoId -> function (latest reply only, this visit only: an older Undo would also wipe newer changes)
let isWorking = false;

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function buildResultsHtml(message, messageIndex) {
  const resultsHtml = (message.results ?? []).map((result, resultIndex) => {
    if (result.problem) return `<div class="chat-result is-problem">⚠ ${escapeHtml(result.problem)}</div>`;
    if (result.summary) return `<div class="chat-result">✓ ${escapeHtml(result.summary)}</div>`;
    if (result.isDone) return `<div class="chat-result">${escapeHtml(result.label)} · done</div>`;
    return `<div class="chat-result is-pending">${escapeHtml(result.label)}
      <button class="small-button" data-chat-action="confirm" data-message="${messageIndex}" data-result="${resultIndex}">Do it</button></div>`;
  }).join("");
  const undoHtml = message.undoId && undoFunctions.has(message.undoId)
    ? `<button class="pill-button" data-chat-action="undo" data-message="${messageIndex}">↩ Undo</button>` : "";
  return resultsHtml + undoHtml;
}

function buildMessagesHtml() {
  if (!messages.length) {
    return `<div class="chat-hint card"><p>Tell me what you did or what you want.</p>
      <ul><li>"Log a 10.2 mi bike in 54:32 as my next race day"</li><li>"Build me a biceps and back workout for strength"</li>
      <li>"How far off am I from my race goal?"</li><li>"Put Push Day on Mondays"</li></ul></div>`;
  }
  return messages.map((message, messageIndex) => `
    <div class="chat-bubble ${message.role === "user" ? "is-mine" : "is-agent"}">
      <div>${escapeHtml(message.text).replace(/\n/g, "<br>")}</div>${message.role === "assistant" ? buildResultsHtml(message, messageIndex) : ""}
    </div>`).join("") + (isWorking ? `<div class="chat-bubble is-agent muted">Thinking…</div>` : "");
}

function redrawMessages() {
  const messagesElement = document.getElementById("chat-messages");
  if (!messagesElement) return;
  messagesElement.innerHTML = buildMessagesHtml();
  window.scrollTo(0, document.body.scrollHeight);
}

export function drawChatTab() {
  const header = buildHeaderBandHtml("Chat", "Your AI helper",
    getChatKey() ? `<button class="menu-button" data-chat-action="clear" aria-label="Clear chat" title="Clear chat">⌫</button>` : "");
  if (!getChatKey()) {
    return `${header}<div class="tab-body"><div class="card chat-setup">
      <h2 class="display-title">Add your Gemini key</h2>
      <p class="muted">Free at aistudio.google.com/apikey. It stays on this phone and is only sent to Google.</p>
      <input id="chat-key-input" type="password" placeholder="Paste your API key" autocomplete="off" autocapitalize="off" spellcheck="false">
      <button class="primary-button" data-chat-action="save-key">Save key</button></div></div>`;
  }
  return `${header}<div class="tab-body">
    <div id="chat-messages">${buildMessagesHtml()}</div>
    <form id="chat-form" class="chat-form"><input id="chat-input" placeholder="Message" autocomplete="off" enterkeyhint="send"><button class="small-button">Send</button></form>
    <p class="muted chat-footnote"><a href="#" data-chat-action="remove-key">Remove key</a> · model ${escapeHtml(getChatModel())}</p>
  </div>`;
}

async function sendMessage(text) {
  messages.push({ role: "user", text });
  isWorking = true;
  redrawMessages();
  try {
    const { reply, actions } = await askModel(messages.map(({ role, text: messageText }) => ({ role, text: messageText })));
    const { results, undo } = runActions(actions);
    const assistantMessage = { role: "assistant", text: reply || (results.length ? "Done." : "…"), results };
    if (undo) { undoFunctions.clear(); assistantMessage.undoId = crypto.randomUUID(); undoFunctions.set(assistantMessage.undoId, undo); }
    messages.push(assistantMessage);
  } catch (error) {
    messages.push({ role: "assistant", text: error.message || "Something went wrong." });
  }
  isWorking = false;
  saveChatMessages(messages);
  redrawMessages();
}

document.addEventListener("submit", (event) => {
  if (event.target.id !== "chat-form") return;
  event.preventDefault();
  const input = document.getElementById("chat-input");
  const text = input.value.trim();
  if (!text || isWorking) return;
  input.value = "";
  sendMessage(text);
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-chat-action]");
  if (!button) return;
  event.preventDefault();
  const { chatAction } = button.dataset;
  if (chatAction === "save-key") {
    const key = document.getElementById("chat-key-input").value.trim();
    if (key.length >= 12) { setChatKey(key); redrawCurrentTab(); }
  }
  if (chatAction === "remove-key") { if (confirm("Remove the key from this phone?")) { setChatKey(""); redrawCurrentTab(); } }
  if (chatAction === "clear") { messages = []; saveChatMessages(messages); redrawMessages(); }
  if (chatAction === "undo") {
    const message = messages[Number(button.dataset.message)];
    undoFunctions.get(message.undoId)?.();
    undoFunctions.delete(message.undoId);
    message.results = [{ summary: "Undone. Everything is back the way it was." }];
    saveChatMessages(messages);
    redrawCurrentTab(); // other tabs' numbers may have changed
  }
  if (chatAction === "confirm") {
    const message = messages[Number(button.dataset.message)];
    const result = message.results[Number(button.dataset.result)];
    button.disabled = true;
    message.results[Number(button.dataset.result)] = await runConfirmedAction(result.pending);
    saveChatMessages(messages);
    redrawMessages();
  }
});
