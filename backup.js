// Save everything to one file, and restore it later (so deleting the Home Screen app loses nothing).
// The file holds EVERY localStorage key as it is (except this phone's notification switches): workouts, plans, race plan, goals, awards, streaks,
// crew profile and secret, the Gemini key and chat history. Restore puts them all back and reloads.
import { openInfoSheet } from "./sheets.js";

const FILE_APP_NAME = "fitness-tracker";
const FILE_FORMAT_VERSION = 1;
const SAFETY_COPY_KEY = "fitness-before-restore-copy"; // the data we replaced, kept once, never put in a save file
const NOTIFICATION_STORAGE_KEY = "fitness-tracker-notifications"; // same as in notifications.js, which would load the whole app too early here
const MAIN_DATA_KEY = "fitness-tracker-data";

function readEveryStoredKey() {
  const storedValues = {};
  for (let position = 0; position < localStorage.length; position++) {
    const keyName = localStorage.key(position);
    if (keyName !== SAFETY_COPY_KEY && keyName !== NOTIFICATION_STORAGE_KEY) storedValues[keyName] = localStorage.getItem(keyName);
  }
  return storedValues;
}

export function buildBackupFileText() {
  return JSON.stringify({
    app: FILE_APP_NAME,
    formatVersion: FILE_FORMAT_VERSION,
    savedAt: new Date().toISOString(),
    storage: readEveryStoredKey(),
  }, null, 1);
}

// Counts shown before you confirm a restore.
export function summarizeBackup(storedValues) {
  const mainData = JSON.parse(storedValues[MAIN_DATA_KEY] || "{}");
  return {
    logs: (mainData.workouts || []).length,
    savedWorkouts: (mainData.savedWorkouts || []).length,
    goals: (mainData.goals || []).length,
    hasRacePlan: Boolean(mainData.racePlan),
    hasCrew: Boolean(mainData.crewProfile),
  };
}

// Returns the stored keys, or throws a sentence that says what is wrong with the file.
export function readBackupFileText(fileText) {
  let parsedFile;
  try { parsedFile = JSON.parse(fileText); } catch { throw new Error("That is not a Fitness Tracker save file."); }
  if (parsedFile?.app !== FILE_APP_NAME || typeof parsedFile.storage !== "object" || parsedFile.storage === null) {
    throw new Error("That is not a Fitness Tracker save file.");
  }
  if (parsedFile.formatVersion > FILE_FORMAT_VERSION) throw new Error("This file is from a newer version of the app. Update the app first.");
  if (!(MAIN_DATA_KEY in parsedFile.storage)) throw new Error("This file has no workout data in it.");
  JSON.parse(parsedFile.storage[MAIN_DATA_KEY]); // throws if the data blob is damaged
  return parsedFile.storage;
}

// Replace everything on this phone with the file's data. The old data is kept once as a safety copy.
export function restoreFromStoredValues(storedValues) {
  localStorage.setItem(SAFETY_COPY_KEY, JSON.stringify({ savedAt: new Date().toISOString(), storage: readEveryStoredKey() }));
  for (const keyName of Object.keys(readEveryStoredKey())) localStorage.removeItem(keyName);
  for (const [keyName, value] of Object.entries(storedValues)) localStorage.setItem(keyName, value);
  location.reload(); // the app starts again and reads the restored data the usual way
}

// ---------- The Backup sheet (side menu → Backup) ----------

const backupSheet = document.getElementById("info-sheet");
let pendingStoredValues = null;

export function openBackupSheet() {
  pendingStoredValues = null;
  openInfoSheet("Backup", `
    <div class="backup-sheet">
      <p class="muted">Your workouts live only on this phone. Save a copy so you never lose them.</p>
      <button type="button" class="primary-button" data-backup-action="save">Save my data</button>
      <button type="button" class="quiet-button accent" data-backup-action="restore">Restore from file</button>
      <input id="backup-file-input" type="file" accept=".json,application/json" hidden>
      <p id="backup-message"></p>
      <div id="backup-confirm-buttons"></div>
    </div>`);
}

// The sheet may have been closed while the share sheet or the file picker was up.
function showMessage(messageHtml, buttonsHtml = "") {
  if (!backupSheet.querySelector(".backup-sheet")) return;
  backupSheet.querySelector("#backup-message").innerHTML = messageHtml;
  backupSheet.querySelector("#backup-confirm-buttons").innerHTML = buttonsHtml;
}

async function saveBackupFile() {
  const dateText = new Date().toISOString().slice(0, 10);
  const backupFile = new File([buildBackupFileText()], `fitness-backup-${dateText}.json`, { type: "application/json" });
  // On iPhone the share sheet lets you pick "Save to Files" (or AirDrop / iCloud), which survives deleting the app.
  if (navigator.canShare?.({ files: [backupFile] })) {
    try { await navigator.share({ files: [backupFile] }); showMessage("Saved. Keep the file somewhere safe."); }
    catch { showMessage("Save cancelled."); }
    return;
  }
  const downloadLink = document.createElement("a");
  downloadLink.href = URL.createObjectURL(backupFile);
  downloadLink.download = backupFile.name;
  downloadLink.click();
  showMessage("Saved to your downloads.");
}

async function chooseRestoreFile(chosenFile) {
  try {
    pendingStoredValues = readBackupFileText(await chosenFile.text());
  } catch (problem) {
    pendingStoredValues = null;
    showMessage(problem.message);
    return;
  }
  const counts = summarizeBackup(pendingStoredValues);
  showMessage(
    `This file has <b>${counts.logs}</b> logged workouts, <b>${counts.savedWorkouts}</b> saved workouts, <b>${counts.goals}</b> goals` +
    `${counts.hasRacePlan ? ", a race plan" : ""}${counts.hasCrew ? ", and your crew" : ""}. ` +
    `Restoring <b>replaces</b> what is on this phone now (a safety copy is kept once).`,
    `<button type="button" class="primary-button" data-backup-action="confirm-restore">Replace with this file</button><button type="button" class="quiet-button" data-backup-action="cancel">Cancel</button>`,
  );
}

backupSheet.addEventListener("click", (event) => {
  const action = event.target.closest("[data-backup-action]")?.dataset.backupAction;
  if (action === "save") saveBackupFile();
  if (action === "restore") backupSheet.querySelector("#backup-file-input").click();
  if (action === "confirm-restore") restoreFromStoredValues(pendingStoredValues);
  if (action === "cancel") { pendingStoredValues = null; showMessage(""); }
});
backupSheet.addEventListener("change", (event) => {
  if (event.target.id !== "backup-file-input") return;
  const chosenFile = event.target.files[0];
  event.target.value = "";
  if (chosenFile) chooseRestoreFile(chosenFile);
});
