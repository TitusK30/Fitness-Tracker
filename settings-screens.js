// Settings (side menu): notifications, colors, what Today shows, units, text size. Saved in data.settings, applied right away.
import { data, saveData, SPORT_COLORS, DEFAULT_SPORT_COLORS } from "./store.js";
import { buildIconSvg } from "./icons.js";
import { getWeightUnit, getSwimUnit } from "./units.js";
import { redrawCurrentTab } from "./app.js";
import { buzz } from "./haptics.js";
import {
  NOTIFICATION_KINDS, areNotificationsOn, changeNotifications, getNotificationSettings, getNotificationSupport, sendTestNotification, turnOffNotifications,
} from "./notifications.js";

const settingsSheet = document.getElementById("settings-sheet");
const settingsBody = document.getElementById("settings-sheet-body");
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);


// ============================================================
// The app's accent color and text size
// ============================================================

// band = the header (dark enough for white text), light = buttons and links on the dark background.
const ACCENTS = [
  { id: "blue",   name: "Blue",   light: "#3d9be9", band: "#0d407a", bandLight: "#1559a3" },
  { id: "teal",   name: "Teal",   light: "#2fb5aa", band: "#0a4a47", bandLight: "#0f6b65" },
  { id: "green",  name: "Green",  light: "#3dbb74", band: "#0d4a2a", bandLight: "#14693c" },
  { id: "purple", name: "Purple", light: "#9a83f7", band: "#352480", bandLight: "#4b34ad" },
  { id: "pink",   name: "Pink",   light: "#ee7ebb", band: "#6b1f4c", bandLight: "#922b68" },
  { id: "orange", name: "Orange", light: "#f59a3c", band: "#71370a", bandLight: "#964a10" },
  { id: "gray",   name: "Gray",   light: "#9fb2c1", band: "#23313c", bandLight: "#364855" },
];

const SMALLEST_TEXT_PERCENT = 90;
const LARGEST_TEXT_PERCENT = 130;

const getAccent = () => ACCENTS.find((accent) => accent.id === data.settings.accentId) ?? ACCENTS[0];
const getTextPercent = () => data.settings.textPercent ?? 100;

export function applyLook() {
  const accent = getAccent();
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--blue", accent.light);
  rootStyle.setProperty("--header-band", accent.band);
  rootStyle.setProperty("--header-band-light", accent.bandLight);
  rootStyle.setProperty("--text-scale", getTextPercent() / 100);
  document.querySelector('meta[name="theme-color"]').content = accent.bandLight;
}
applyLook();


// ============================================================
// What Today shows, in your order
// ============================================================

// "plan" is the top of the screen, so it stays first; the rest go in your order.
const TODAY_CARDS = [
  { id: "plan", name: "What's left this week" },
  { id: "coach", name: "Coach: check-in and nudges" },
  { id: "recap", name: "Weekly recap" },
  { id: "totals", name: "This week's totals", isOffAtFirst: true },
  { id: "goals", name: "Goals" },
];

// [{ id, name, isHidden }]. A card added in a later version shows up at the end.
function getTodayCards() {
  const savedCards = (data.settings.todayCards ?? []).filter((saved) => TODAY_CARDS.some((card) => card.id === saved.id));
  const missingCards = TODAY_CARDS.filter((card) => !savedCards.some((saved) => saved.id === card.id));
  return [...savedCards, ...missingCards].map((card) => ({ ...TODAY_CARDS.find(({ id }) => id === card.id), isHidden: card.isHidden ?? Boolean(card.isOffAtFirst) }))
    .sort((a, b) => (b.id === "plan") - (a.id === "plan"));
}

export function getShownTodayCardIds() {
  return getTodayCards().filter((card) => !card.isHidden).map((card) => card.id);
}

function saveTodayCards(cards) {
  data.settings.todayCards = cards.map(({ id, isHidden }) => ({ id, isHidden }));
}


// ============================================================
// Drawing
// ============================================================

const SPORT_NAMES = { strength: "Lift", run: "Run", bike: "Bike", swim: "Swim", kot: "KOT", basketball: "Basketball", other: "Other" };
const SWATCHES = ["#2382e0", "#159c92", "#1fa35b", "#7a9e1f", "#c99a12", "#ee8a1f", "#d4572b", "#e0457b", "#c84f94", "#6c4ee6", "#6f8596"];
let openSectionId = null;   // one section open at a time
let openColorKey = null;    // the sport whose swatches are showing

// Built-in sports, then any types you added yourself.
function getColorRows() {
  return [
    ...Object.keys(SPORT_NAMES).map((key) => ({ key, name: SPORT_NAMES[key], color: SPORT_COLORS[key] })),
    ...data.customActivityTypes.map((activityType) => ({ key: activityType.id, name: activityType.name, color: activityType.color })),
  ];
}

function buildSwatchesHtml(action, pickedColor) {
  return `<div class="settings-swatches">${SWATCHES.map((color) => `
    <button type="button" class="${color === pickedColor ? "is-picked" : ""}" style="--swatch:${color}" data-setting="${action}" data-color="${color}" aria-label="${color}"></button>`).join("")}</div>`;
}

function buildColorsHtml() {
  return `
    <p class="sheet-label">App</p>
    <div class="settings-swatches">${ACCENTS.map((accent) => `
      <button type="button" class="${accent === getAccent() ? "is-picked" : ""}" style="--swatch:${accent.light}" data-setting="accent" data-accent="${accent.id}" aria-label="${accent.name}"></button>`).join("")}</div>
    <p class="sheet-label">Sports</p>
    ${getColorRows().map((row) => `
      <button type="button" class="settings-row" data-setting="open-color" data-key="${row.key}" aria-expanded="${row.key === openColorKey}">
        <span class="settings-dot" style="background:${row.color}"></span><span class="settings-row-name">${escapeHtml(row.name)}</span>
      </button>
      ${row.key === openColorKey ? buildSwatchesHtml("sport-color", row.color) : ""}`).join("")}
    <button type="button" class="quiet-button accent" data-setting="reset-colors">Back to the usual colors</button>`;
}

function buildTodayCardsHtml() {
  const cards = getTodayCards();
  return cards.map((card, cardIndex) => `
    <div class="settings-row">
      <span class="settings-row-name">${card.name}</span>
      <button type="button" class="settings-arrow" data-setting="move-card" data-index="${cardIndex}" data-step="-1" ${cardIndex <= 1 ? "disabled" : ""} aria-label="Move ${card.name} up">${buildIconSvg("up")}</button>
      <button type="button" class="settings-arrow" data-setting="move-card" data-index="${cardIndex}" data-step="1" ${card.id === "plan" || cardIndex === cards.length - 1 ? "disabled" : ""} aria-label="Move ${card.name} down">${buildIconSvg("down")}</button>
      <button type="button" class="settings-switch" role="switch" aria-checked="${!card.isHidden}" data-setting="toggle-card" data-index="${cardIndex}" aria-label="Show ${card.name}"><span class="switch ${card.isHidden ? "" : "on"}"></span></button>
    </div>`).join("");
}

function buildUnitsHtml() {
  const choice = (settingName, unit, label, current) => `<button type="button" class="${unit === current ? "selected" : ""}" data-setting="unit" data-name="${settingName}" data-unit="${unit}">${label}</button>`;
  return `
    <p class="sheet-label">Weights</p>
    <div class="segmented">${choice("weightUnit", "lb", "Pounds", getWeightUnit())}${choice("weightUnit", "kg", "Kilograms", getWeightUnit())}</div>
    <p class="sheet-label">Swims</p>
    <div class="segmented">${choice("swimUnit", "yd", "Yards", getSwimUnit())}${choice("swimUnit", "m", "Meters", getSwimUnit())}</div>
    <p class="muted">Past workouts switch over too. Nothing is lost if you switch back.</p>`;
}

function buildTextSizeHtml() {
  return `
    <div class="text-size-row">
      <span class="text-size-small">A</span>
      <input id="text-size-slider" type="range" min="${SMALLEST_TEXT_PERCENT}" max="${LARGEST_TEXT_PERCENT}" step="5" value="${getTextPercent()}" aria-label="Text size">
      <span class="text-size-large">A</span>
    </div>`;
}

let notificationMessage = "";      // what the last tap did, under the switches
let lastNotificationTask = Promise.resolve();

const NOTIFICATION_HELP = {
  "needs-home-screen": "First add the app to your Home Screen: Share, then Add to Home Screen. Open it from there and come back here.",
  blocked: "Notifications are blocked. Turn them on in iPhone Settings > Notifications > Fitness, then come back here.",
  unsupported: "This phone or browser can't get notifications. iPhones need iOS 16.4 or newer.",
};

function buildNotificationsHtml() {
  const support = getNotificationSupport();
  if (support !== "ready") return `<p class="muted">${NOTIFICATION_HELP[support]}</p>`;
  const settings = getNotificationSettings();
  const isOn = areNotificationsOn();
  const switchHtml = (kindId, name, isKindOn) => `<button type="button" class="settings-switch" role="switch" aria-checked="${isKindOn}" data-notification="${kindId}" aria-label="${name}"><span class="switch ${isKindOn ? "on" : ""}"></span></button>`;
  return `
    <div class="settings-row"><span class="settings-row-name">Allow notifications</span>${switchHtml("all", "Allow notifications", isOn)}</div>
    ${isOn ? `
      ${NOTIFICATION_KINDS.map((kind) => `
        <div class="settings-row has-detail">
          <span class="settings-row-name">${kind.name}<small>${kind.detail}</small></span>
          ${kind.id === "left" && settings.left ? `<input id="notification-time" type="time" value="${settings.leftTime}" aria-label="Time for ${kind.name}">` : ""}
          ${switchHtml(kind.id, kind.name, settings[kind.id])}
        </div>`).join("")}
      <button type="button" class="quiet-button accent" data-notification="test">Send a test</button>` : ""}
    ${notificationMessage ? `<p class="muted" role="status">${escapeHtml(notificationMessage)}</p>` : ""}`;
}

// One change at a time, in the order you tapped. The list is drawn again after each, so it always shows what is true.
function runNotificationTask(task) {
  lastNotificationTask = lastNotificationTask.then(async () => {
    notificationMessage = await task() ?? "";
    drawSettings();
  });
}

settingsSheet.addEventListener("click", (event) => {
  const tappedButton = event.target.closest("[data-notification]");
  if (!tappedButton) return;
  const kindId = tappedButton.dataset.notification;
  buzz();
  tappedButton.querySelector(".switch")?.classList.toggle("on"); // moves right away; the server answers a moment later
  runNotificationTask(() => {
    if (kindId === "test") return sendTestNotification();
    if (kindId === "all") return areNotificationsOn() ? turnOffNotifications() : changeNotifications({});
    return changeNotifications({ [kindId]: !getNotificationSettings()[kindId] });
  });
});

// When you leave the time box, not on "change": the iPhone's time wheel fires "change" on every turn.
settingsSheet.addEventListener("focusout", (event) => {
  if (event.target.id !== "notification-time" || !event.target.value || event.target.value === getNotificationSettings().leftTime) return;
  const leftTime = event.target.value;
  runNotificationTask(() => changeNotifications({ leftTime }));
});

const SECTIONS = [
  { id: "notifications", label: "Notifications", describe: () => (areNotificationsOn() ? "On" : "Off"), buildHtml: buildNotificationsHtml },
  { id: "colors", label: "Colors", describe: () => getAccent().name, buildHtml: buildColorsHtml },
  { id: "today", label: "Today screen", describe: () => `${getShownTodayCardIds().length} of ${TODAY_CARDS.length} cards`, buildHtml: buildTodayCardsHtml },
  { id: "units", label: "Units", describe: () => `${getWeightUnit()}, ${getSwimUnit()}`, buildHtml: buildUnitsHtml },
  { id: "text", label: "Text size", describe: () => `${getTextPercent()}%`, buildHtml: buildTextSizeHtml },
];

function drawSettings() {
  settingsBody.innerHTML = `
    <div class="card fold-card">${SECTIONS.map((section) => `
      <div class="fold ${section.id === openSectionId ? "is-expanded" : ""}">
        <button type="button" class="fold-toggle" data-setting="open-section" data-section="${section.id}" aria-expanded="${section.id === openSectionId}">
          <span class="fold-label">${section.label}</span><span class="fold-value" data-value-of="${section.id}">${section.describe()}</span><span class="chevron">›</span>
        </button>
        ${section.id === openSectionId ? `<div class="settings-section">${section.buildHtml()}</div>` : ""}
      </div>`).join("")}
    </div>`;
}


// ============================================================
// Taps
// ============================================================

export function openSettings() {
  openSectionId = null;
  notificationMessage = "";
  drawSettings();
  settingsSheet.hidden = false;
  settingsSheet.scrollTop = 0;
}

settingsSheet.addEventListener("click", (event) => {
  const settingButton = event.target.closest("[data-setting]");
  if (!settingButton) return;
  const { setting, index, step, color, key } = settingButton.dataset;

  if (setting === "close") { settingsSheet.hidden = true; return; }
  if (setting === "open-section") { openSectionId = openSectionId === settingButton.dataset.section ? null : settingButton.dataset.section; openColorKey = null; }
  if (setting === "open-color") openColorKey = openColorKey === key ? null : key;
  if (setting === "accent") data.settings.accentId = settingButton.dataset.accent;
  if (setting === "sport-color") {
    const customType = data.customActivityTypes.find((activityType) => activityType.id === openColorKey);
    if (customType) customType.color = color;
    else {
      SPORT_COLORS[openColorKey] = color;
      data.settings.sportColors = { ...data.settings.sportColors, [openColorKey]: color };
    }
  }
  if (setting === "reset-colors") {
    delete data.settings.accentId;
    delete data.settings.sportColors;
    Object.assign(SPORT_COLORS, DEFAULT_SPORT_COLORS);
  }
  if (setting === "unit") data.settings[settingButton.dataset.name] = settingButton.dataset.unit;
  if (setting === "toggle-card" || setting === "move-card") {
    const cards = getTodayCards();
    if (setting === "toggle-card") cards[index].isHidden = !cards[index].isHidden;
    else cards.splice(Number(index) + Number(step), 0, ...cards.splice(Number(index), 1));
    saveTodayCards(cards);
  }
  saveData();
  applyLook();
  buzz();
  drawSettings();
  redrawCurrentTab();
});

// The slider changes the text live while you drag it.
settingsSheet.addEventListener("input", (event) => {
  if (event.target.id !== "text-size-slider") return;
  data.settings.textPercent = Number(event.target.value);
  saveData();
  applyLook();
  settingsSheet.querySelector('[data-value-of="text"]').textContent = `${getTextPercent()}%`;
});
