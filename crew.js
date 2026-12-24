// Crews: friends who keep one shared streak, joined with an 8-letter code (like the Bible app's streak circles).
// No accounts: this phone keeps a private member id and secret. The server only holds what is listed in
// supabase/crew.sql. Streak math is NOT done here; it is in streaks.js so every phone gets the same answer.
import { data, saveData, findActivityType, getWorkoutLook } from "./store.js";
import { getCentralDate, addDaysToDate, getTodayCentralDate } from "./dates.js";
import { CREW_SERVER } from "./crew-config.js";

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1, so codes are easy to read out loud
export const PROFILE_COLORS = ["#f2482f", "#ee8a1f", "#e0b21f", "#1fa35b", "#159c92", "#2382e0", "#6c4ee6", "#c84f94"];

function makeRandomText(length, letters) {
  const randomNumbers = crypto.getRandomValues(new Uint32Array(length));
  return [...randomNumbers].map((randomNumber) => letters[randomNumber % letters.length]).join("");
}

export const cleanCrewCode = (typedCode) => String(typedCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isValidCrewCode = (crewCode) => /^[A-HJ-NP-Z2-9]{8}$/.test(crewCode);
export const formatCrewCode = (crewCode) => `${crewCode.slice(0, 4)}-${crewCode.slice(4)}`;

export function isCrewServerReady() {
  return Boolean(CREW_SERVER.url && CREW_SERVER.publishableKey);
}

// ---------- Talking to Supabase (plain fetch to the crew functions) ----------
export async function callCrewFunction(functionName, functionArguments, fetchOptions = {}) {
  const headers = { "Content-Type": "application/json", apikey: CREW_SERVER.publishableKey };
  if (CREW_SERVER.publishableKey.startsWith("eyJ")) headers.Authorization = `Bearer ${CREW_SERVER.publishableKey}`;
  let response;
  try {
    response = await fetch(`${CREW_SERVER.url}/rest/v1/rpc/${functionName}`, {
      method: "POST", headers, body: JSON.stringify(functionArguments), cache: "no-store", ...fetchOptions,
    });
  } catch {
    throw Object.assign(new Error("You're offline"), { isOffline: true });
  }
  if (!response.ok) {
    let errorDetails = {};
    try { errorDetails = await response.json(); } catch {}
    throw Object.assign(new Error(errorDetails.message || `Server error ${response.status}`), {
      isCodeTaken: errorDetails.code === "23505", isOffline: response.status >= 500,
    });
  }
  const responseText = await response.text();
  return responseText ? JSON.parse(responseText) : null;
}

// ---------- Me ----------
export function getMyProfile() {
  return data.crewProfile ?? null;
}

export function saveMyProfile(name, color) {
  data.crewProfile = {
    id: data.crewProfile?.id ?? makeRandomText(16, "abcdefghijkmnpqrstuvwxyz23456789"),
    secret: data.crewProfile?.secret ?? makeRandomText(32, CODE_LETTERS),
    name: name.trim().slice(0, 30),
    color,
  };
  saveData();
}

// The dates (Central) I worked out on, which is all a crew needs for the streak.
export function getMyWorkoutDates() {
  const oldestDateToShare = addDaysToDate(getTodayCentralDate(), -400);
  return [...new Set(data.workouts.map((workout) => getCentralDate(workout.performedAt)))]
    .filter((date) => date >= oldestDateToShare).sort();
}

// Privacy toggle: full workout details, or just "worked out".
export function isSharingDetails() {
  return Boolean(data.isSharingWorkoutDetails);
}

export function setSharingDetails(isSharing) {
  data.isSharingWorkoutDetails = isSharing;
  saveData();
}

function getMyRecentWorkoutsToShare() {
  if (!isSharingDetails()) return null;
  const oldestDateToShare = addDaysToDate(getTodayCentralDate(), -14);
  return data.workouts
    .filter((workout) => getCentralDate(workout.performedAt) >= oldestDateToShare)
    .sort((a, b) => b.performedAt.localeCompare(a.performedAt))
    .slice(0, 30)
    .map((workout) => {
      const activityType = findActivityType(workout.activityTypeId);
      const savedWorkoutName = data.savedWorkouts.find((savedWorkout) => savedWorkout.id === workout.savedWorkoutId)?.name;
      return {
        day: getCentralDate(workout.performedAt),
        title: (workout.details?.activity_name || savedWorkoutName || activityType?.name || "Workout").slice(0, 40),
        typeId: activityType?.id ?? "other",
        typeName: (activityType?.name ?? "Workout").slice(0, 30),
        color: getWorkoutLook(workout).color,
        minutes: workout.durationMinutes ?? null,
      };
    });
}

function buildMySyncArguments(crewCode) {
  const profile = getMyProfile();
  return {
    p_code: crewCode, p_member: profile.id, p_secret: profile.secret, p_name: profile.name, p_color: profile.color,
    p_days: getMyWorkoutDates(), p_goals: data.weeklyGoals ?? {}, p_out_weeks: data.outWeeks ?? [],
    p_recent: getMyRecentWorkoutsToShare(),
  };
}

export const myAuthArguments = (crewCode) => ({ p_code: crewCode, p_member: getMyProfile().id, p_secret: getMyProfile().secret });

// ---------- Crews this phone is in ----------
export function getMyCrews() {
  return Object.values(data.crews ?? {}).sort((a, b) => (a.joinedAt || "").localeCompare(b.joinedAt || ""));
}

export function findMyCrew(crewCode) {
  return data.crews?.[crewCode] ?? null;
}

function rememberCrew(serverCrew, extraFields = {}) {
  data.crews ??= {};
  data.crews[serverCrew.code] = { ...(data.crews[serverCrew.code] ?? {}), ...serverCrew, ...extraFields, lastSyncedAt: new Date().toISOString() };
  saveData();
  return data.crews[serverCrew.code];
}

export async function createCrew() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const newCrewCode = makeRandomText(8, CODE_LETTERS);
    try {
      const serverCrew = await callCrewFunction("crew_sync", { ...buildMySyncArguments(newCrewCode), p_create: true });
      return rememberCrew(serverCrew, { joinedAt: new Date().toISOString() });
    } catch (error) {
      if (!error.isCodeTaken) throw error;
    }
  }
  throw new Error("Could not make a code. Try again.");
}

// Returns null when no crew has that code.
export async function joinCrew(crewCode) {
  const serverCrew = await callCrewFunction("crew_sync", { ...buildMySyncArguments(crewCode), p_create: false });
  if (!serverCrew) return null;
  return rememberCrew(serverCrew, { joinedAt: new Date().toISOString() });
}

export async function leaveCrew(crewCode) {
  try { await callCrewFunction("crew_leave", myAuthArguments(crewCode)); } catch (error) { if (error.isOffline) throw error; }
  delete data.crews[crewCode];
  saveData();
}

export async function renameCrew(crewCode, newName) {
  await callCrewFunction("crew_rename", { ...myAuthArguments(crewCode), p_name: newName });
  findMyCrew(crewCode).name = newName.trim() || null;
  saveData();
}

export async function useGracePass(crewCode) {
  return rememberCrew(await callCrewFunction("crew_use_grace", myAuthArguments(crewCode)));
}

// emoji: "👊" nudge, "🔥" or "💪" reaction. isOn false takes it back.
export async function sendCheer(crewCode, toMemberId, emoji, isOn, day = getTodayCentralDate()) {
  await callCrewFunction("crew_cheer", { ...myAuthArguments(crewCode), p_to: toMemberId, p_day: day, p_emoji: emoji, p_on: isOn });
  const crew = findMyCrew(crewCode);
  const myId = getMyProfile().id;
  crew.cheers = (crew.cheers ?? []).filter((cheer) => !(cheer.from === myId && cheer.to === toMemberId && cheer.day === day && cheer.emoji === emoji));
  if (isOn) crew.cheers.push({ from: myId, to: toMemberId, day, emoji });
  saveData();
}

// Sends my latest dates, goal and out weeks to every crew and pulls everyone else's.
let isRefreshing = false;
export async function refreshAllCrews() {
  if (!isCrewServerReady() || !getMyProfile() || isRefreshing) return;
  isRefreshing = true;
  try {
    for (const crew of getMyCrews()) {
      try {
        const serverCrew = await callCrewFunction("crew_sync", { ...buildMySyncArguments(crew.code), p_create: false });
        if (serverCrew && serverCrew.members.some((member) => member.id === getMyProfile().id)) rememberCrew(serverCrew, { isGone: false });
        else { crew.isGone = true; saveData(); }
      } catch (error) {
        if (error.isOffline) break;
      }
    }
  } finally {
    isRefreshing = false;
  }
}
