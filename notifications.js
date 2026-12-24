// Push notifications. This phone works out its own reminders for the next two weeks and sends the list to Supabase
// (supabase/push.sql), which delivers each one on time, even when the app is closed. Log something and the list is
// worked out again, so you are never reminded of a thing you already did. All streak math still comes from streaks.js.
// The on/off choices live in their own storage key: they belong to this phone, so Backup leaves them out.
import { data } from "./store.js";
import { CREW_SERVER } from "./crew-config.js";
import { callCrewFunction, getMyCrews, getMyProfile, getMyWorkoutDates } from "./crew.js";
import { getMyPersonalStreak, getMyWeeklyGoal } from "./crew-screens.js";
import { computeCrewStreak, countWorkoutDaysInWeek, getGoalForWeek, getMondayOfDate } from "./streaks.js";
import { addDaysToDate, getCentralDate, getMondayOfThisCentralWeek, getTodayCentralDate } from "./dates.js";
import { addUpWorkouts, formatMinutesShort } from "./week-stats.js";
import { groupByKind } from "./week-left.js";
import { getThisWeeksItems } from "./app.js";

const NOTIFICATION_STORAGE_KEY = "fitness-tracker-notifications";
const PUSH_PUBLIC_KEY = "BPR9EGUSDrXE7jkYHklvTYHk2E3_Th8Hyo_pubn9cWvkolde0g0KH0wlc4AhOYny5eZFl3Hgb-mNmRrhRrLCBGs"; // the private half is in Supabase Vault
const DAYS_TO_PLAN_AHEAD = 14; // after two weeks without opening the app, the reminders stop by themselves
const STREAK_TIME = "18:00";
const RECAP_TIME = "20:00";
const WAIT_BEFORE_SYNC = 1500; // milliseconds, so a burst of taps sends one update

// The switches in Settings, in order.
export const NOTIFICATION_KINDS = [
  { id: "left", name: "What's left", detail: "Skips days you worked out" },
  { id: "streak", name: "Streak at risk", detail: "6 PM, when every day left counts" },
  { id: "cheers", name: "Cheers and nudges", detail: "When a crewmate sends you one" },
  { id: "crewWorkouts", name: "Crew workouts", detail: "When a crewmate works out" },
  { id: "recap", name: "Weekly recap", detail: "Sunday, 8 PM" },
];


// ============================================================
// What is saved on this phone
// ============================================================

// { isOn, id, secret, leftTime: "17:00", left, streak, cheers, crewWorkouts, recap }
export function getNotificationSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(NOTIFICATION_STORAGE_KEY)) ?? {}; } catch {}
  return { isOn: false, leftTime: "17:00", left: true, streak: true, cheers: true, crewWorkouts: true, recap: true, ...saved };
}

const saveNotificationSettings = (settings) => localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(settings));

// "ready", "needs-home-screen" (iPhone Safari can't get notifications), "blocked" (said no before) or "unsupported".
export function getNotificationSupport() {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return Notification.permission === "denied" ? "blocked" : "ready";
  return /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone ? "needs-home-screen" : "unsupported";
}

export const areNotificationsOn = () => getNotificationSettings().isOn && getNotificationSupport() === "ready" && Notification.permission === "granted";


// ============================================================
// The list of reminders
// ============================================================

const countOf = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// "9 left this week" and what they are. It never says which one to do. null when the week is done.
function describeWhatIsLeft(daysStillNeeded) {
  const kindsLeft = groupByKind(getThisWeeksItems()).filter((kind) => kind.countedItems.length && !kind.isOptional);
  if (kindsLeft.length === 0) {
    return daysStillNeeded > 0 ? { title: `${countOf(daysStillNeeded, "workout day")} left this week`, body: "Any workout counts." } : null;
  }
  const openKinds = kindsLeft.filter((kind) => kind.leftCount > 0);
  if (openKinds.length === 0) return null;
  const leftCount = openKinds.reduce((sum, kind) => sum + kind.leftCount, 0);
  return { title: `${leftCount} left this week`, body: openKinds.map((kind) => (kind.leftCount > 1 ? `${kind.label} ×${kind.leftCount}` : kind.label)).join(", ") };
}

function describeRecap(mondayDate) {
  const weeksWorkouts = data.workouts.filter((workout) => getMondayOfDate(getCentralDate(workout.performedAt)) === mondayDate);
  if (weeksWorkouts.length === 0) return null;
  const totals = addUpWorkouts(weeksWorkouts);
  const doneDays = countWorkoutDaysInWeek(getMyWorkoutDates(), mondayDate);
  return {
    title: `Your week: ${countOf(totals.workoutCount, "workout")}`,
    body: [totals.minutes && formatMinutesShort(totals.minutes), totals.miles && `${Math.round(totals.miles * 10) / 10} miles`, `${doneDays} of ${getMyWeeklyGoal()} days`].filter(Boolean).join(" · "),
  };
}

// Every reminder from now on, as if nothing more gets logged. Logging something makes a new list.
// Returns [{ key, at, title, body }]. The server sends each key once.
export function buildUpcomingNotifications(settings = getNotificationSettings()) {
  const workoutDates = getMyWorkoutDates();
  const todayDate = getTodayCentralDate();
  const thisMonday = getMondayOfThisCentralWeek();
  const outWeeks = data.outWeeks ?? [];
  const personalWeeks = getMyPersonalStreak().count;
  const crewWeeks = Math.max(0, ...getMyCrews().filter((crew) => !crew.isGone).map((crew) => computeCrewStreak(crew).count));
  const isThisWeekSafe = outWeeks.includes(thisMonday) || countWorkoutDaysInWeek(workoutDates, thisMonday) >= getMyWeeklyGoal();
  const upcoming = [];
  // The phone's own clock, so 5 PM is 5 PM where you are. Times that already went by are left out.
  const add = (kindId, date, time, message) => {
    const sendAt = new Date(`${date}T${time}`);
    if (message && sendAt > Date.now() - 60 * 1000) upcoming.push({ key: `${kindId}:${date}:${time}`, at: sendAt.toISOString(), ...message });
  };

  for (let daysAhead = 0; daysAhead < DAYS_TO_PLAN_AHEAD; daysAhead += 1) {
    const date = addDaysToDate(todayDate, daysAhead);
    const mondayDate = getMondayOfDate(date);
    const sundayDate = addDaysToDate(mondayDate, 6);
    const isThisWeek = mondayDate === thisMonday;
    if (settings.recap && date === sundayDate) add("recap", date, RECAP_TIME, describeRecap(mondayDate));
    if (outWeeks.includes(mondayDate) || workoutDates.includes(date)) continue;

    const daysStillNeeded = getGoalForWeek(data.weeklyGoals, mondayDate) - countWorkoutDaysInWeek(workoutDates, mondayDate);
    const daysLeftInWeek = 7 - (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const isStreakAlive = (personalWeeks > 0 || crewWeeks > 0) && (isThisWeek || (isThisWeekSafe && mondayDate === addDaysToDate(thisMonday, 7)));
    const isAtRisk = isStreakAlive && daysStillNeeded > 0 && daysStillNeeded === daysLeftInWeek;
    if (settings.streak && isAtRisk) {
      add("streak", date, STREAK_TIME, {
        title: personalWeeks > 0 ? `Your ${personalWeeks} week streak is at risk` : `Your crew's ${crewWeeks} week streak is at risk`,
        body: daysStillNeeded === 1 ? "One workout before midnight keeps it." : `${countOf(daysStillNeeded, "workout day")} to go, ${daysLeftInWeek} days left.`,
      });
    } else if (settings.left) {
      const nextWeeksMessage = date === mondayDate ? { title: "A new week is open", body: "See what's on it. Any day works." }
        : { title: `${countOf(daysStillNeeded, "workout day")} left this week`, body: "Any workout counts." };
      add("left", date, settings.leftTime, isThisWeek ? describeWhatIsLeft(daysStillNeeded) : nextWeeksMessage);
    }
  }
  return upcoming;
}


// ============================================================
// Talking to the server
// ============================================================

const decodeKey = (keyText) => Uint8Array.from(atob(keyText.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0));
const makeRandomId = (byteCount) => [...crypto.getRandomValues(new Uint8Array(byteCount))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

async function getPushSubscription() {
  const { pushManager } = await navigator.serviceWorker.ready;
  return await pushManager.getSubscription() ?? pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(PUSH_PUBLIC_KEY) });
}

let lastSentText = "";

async function sendToServer(settings) {
  const { endpoint, keys } = (await getPushSubscription()).toJSON();
  const profile = getMyProfile();
  const functionArguments = {
    p_id: settings.id, p_secret: settings.secret, p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth,
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, p_member: profile?.id ?? null, p_member_secret: profile?.secret ?? null,
    p_wants_cheers: settings.cheers, p_wants_crew_workouts: settings.crewWorkouts, p_upcoming: buildUpcomingNotifications(settings),
  };
  const textToSend = JSON.stringify(functionArguments);
  if (textToSend === lastSentText) return;
  await callCrewFunction("push_save", functionArguments, { keepalive: true }); // finishes even if you close the app right away
  lastSentText = textToSend;
}

// Quiet: when it fails (offline), the next change or the next open tries again.
let syncTimer = null;
async function syncNow() {
  clearTimeout(syncTimer);
  syncTimer = null;
  if (!areNotificationsOn()) return;
  try { await sendToServer(getNotificationSettings()); } catch (error) { console.warn("Notifications not updated:", error.message); }
}

function syncSoon() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, WAIT_BEFORE_SYNC);
}

// Turn on, or change a switch. Call it from a tap, because the iPhone only asks for permission then.
// Returns "" or a sentence that says what went wrong; then nothing was changed.
export async function changeNotifications(changes) {
  const settings = { ...getNotificationSettings(), ...changes, isOn: true };
  if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") return "Notifications were not allowed.";
  settings.id ??= makeRandomId(12);
  settings.secret ??= makeRandomId(20);
  try { await sendToServer(settings); } catch (error) { return error.isOffline ? "You're offline. Try again in a moment." : `That didn't work: ${error.message}`; }
  saveNotificationSettings(settings);
  return "";
}

// The phone stops first, so it is quiet even when the server can't be reached. Your switches are remembered.
export async function turnOffNotifications() {
  const { id, secret, ...switches } = getNotificationSettings();
  saveNotificationSettings({ ...switches, isOn: false });
  lastSentText = "";
  try { await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); } catch {}
  if (id) callCrewFunction("push_remove", { p_id: id, p_secret: secret }).catch(() => {}); // if this fails, the server drops the phone at its next send
}

// Sends one to this phone right now. Returns what happened, in words.
export async function sendTestNotification() {
  const { id, secret } = getNotificationSettings();
  try {
    lastSentText = "";
    await sendToServer(getNotificationSettings());
    const response = await fetch(`${CREW_SERVER.url}/functions/v1/send-push`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: CREW_SERVER.publishableKey }, body: JSON.stringify({ test: { id, secret } }),
    });
    const result = await response.json();
    return result.isSent ? "Sent. It shows up in a few seconds." : `Not sent: ${result.message}${result.status ? ` (${result.status})` : ""}`;
  } catch {
    return "Couldn't reach the server. Try again in a moment.";
  }
}

// Called once when the app opens.
export function startNotifications() {
  syncSoon();
  window.addEventListener("fitness-data-saved", syncSoon);
  window.addEventListener("online", syncSoon);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncSoon(); else if (syncTimer) syncNow(); });
}
