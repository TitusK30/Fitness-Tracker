// The Chat agent: you type in plain words, Gemini (your own free API key, kept only on this phone)
// answers with a short reply plus a list of actions, and this file carries the actions out
// using the app's own data. The model never touches the data itself, it only asks for actions.
import { data, saveData, getAllActivityTypes, getSwimYards } from "./store.js";
import { buildTools, describeCrewsForModel, findNextOpenRaceSession as findNextOpenSessionIn } from "./chat-tools.js";
import { getTodayCentralDate, getCentralDate, getTodayCentralDayOfWeek } from "./dates.js";
import { MOVES } from "./figures.js";
import { isListPlan, getListIds } from "./plan-schedule.js";
import {
  RACE_TYPES, getCurrentWeekNumber, getWeekProgress, getEffectiveWeeks, getOverallPace, getWeekPace,
  projectFinish, getRaceLegs, describeSessionAmount,
} from "./race-plan.js";

const KEY_STORAGE_NAME = "fitness-chat-key";
const MODEL_STORAGE_NAME = "fitness-chat-model";
const HISTORY_STORAGE_NAME = "fitness-chat-history";
export const DEFAULT_CHAT_MODEL = "gemini-3.5-flash-lite";
const MESSAGES_SENT_TO_MODEL = 10;
const MESSAGES_KEPT = 40;

// The key and the history live only in this phone's localStorage. They are never in app data or the repo.
export const getChatKey = () => localStorage.getItem(KEY_STORAGE_NAME) || "";
export const setChatKey = (key) => (key ? localStorage.setItem(KEY_STORAGE_NAME, key) : localStorage.removeItem(KEY_STORAGE_NAME));
export const getChatModel = () => localStorage.getItem(MODEL_STORAGE_NAME) || DEFAULT_CHAT_MODEL;
// Many chats: [{ id, title, updatedAt, messages }], newest first. An older single conversation becomes the first chat.
const CHATS_KEPT = 30;
export function loadChats() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_STORAGE_NAME)) ?? [];
    if (saved.length && saved[0].role) return [{ id: crypto.randomUUID(), title: makeChatTitle(saved), updatedAt: new Date().toISOString(), messages: saved }];
    return saved;
  } catch { return []; }
}
export function saveChats(chats) {
  const chatsToKeep = chats.slice(0, CHATS_KEPT).map((chat) => ({ ...chat, messages: chat.messages.slice(-MESSAGES_KEPT) }));
  localStorage.setItem(HISTORY_STORAGE_NAME, JSON.stringify(chatsToKeep));
}
export function makeChatTitle(messages) {
  const firstQuestion = messages.find((message) => message.role === "user")?.text ?? "New chat";
  return firstQuestion.length > 42 ? `${firstQuestion.slice(0, 40).trim()}…` : firstQuestion;
}


// ============================================================
// What the model is told about the app
// ============================================================

const roundTo = (value, places = 1) => (value == null ? null : Number(value.toFixed(places)));

function describeWorkoutForModel(workout) {
  const details = workout.details ?? {};
  return {
    id: workout.id, date: getCentralDate(workout.performedAt),
    type: workout.activityTypeId,
    minutes: roundTo(workout.durationMinutes),
    miles: details.distance_miles ?? undefined,
    yards: details.yards || details.laps ? getSwimYards(details) : undefined,
    lifts: details.exercise_sets?.map((set) => `${set.exercise_name} ${set.sets ?? "?"}x${set.reps ?? "?"}${set.weight_lbs ? ` @${set.weight_lbs}lb` : ""}`),
  };
}

const findNextOpenRaceSession = (sport) => findNextOpenSessionIn(sport, getWeekProgress, getCurrentWeekNumber);

function describeRacePlanForModel() {
  const racePlan = data.racePlan;
  if (!racePlan) return null;
  const todayDate = getTodayCentralDate();
  const weekNumber = getCurrentWeekNumber(racePlan, todayDate);
  const weekProgress = weekNumber >= 1 ? getWeekProgress(weekNumber, racePlan) : null;
  const projection = projectFinish(racePlan, todayDate);
  const goalSplits = projection.goalSplits;
  return {
    race: RACE_TYPES[racePlan.raceType].label, raceDate: racePlan.raceDate, goalTotalMinutes: racePlan.goalMinutes ?? null,
    weekNumber, totalWeeks: getEffectiveWeeks(racePlan).length, overallPace: getOverallPace(racePlan),
    thisWeek: weekProgress && {
      pace: getWeekPace(weekProgress, todayDate), sessionsDone: weekProgress.doneSessionCount, sessionsInWeek: weekProgress.requiredSessionCount,
      note: "A checklist: sessions can be done in any order on any day. usualDay is only a hint, never late or missed.",
      sessions: weekProgress.sessions.map((session) => ({
        session: `${session.sport} ${session.style ?? ""} ${describeSessionAmount(session)}`.replace(/\s+/g, " ").trim(),
        usualDay: session.hintDate, done: session.isDone, doneOn: session.workout ? getCentralDate(session.workout.performedAt) : undefined,
        optional: session.isOptional || undefined,
      })),
    },
    projectedFinishMinutes: roundTo(projection.totalMinutes),
    projectedLegMinutes: Object.fromEntries(Object.entries(projection.splits).map(([leg, minutes]) => [leg, roundTo(minutes)])),
    currentSpeeds: { swimMinPer100yd: roundTo(projection.speeds.swimMinutesPer100Yards, 2), bikeMph: roundTo(projection.speeds.bikeMph), runMinPerMile: roundTo(projection.speeds.runMinutesPerMile, 2) },
    goalLegMinutes: goalSplits && Object.fromEntries(Object.entries(goalSplits).map(([leg, minutes]) => [leg, roundTo(minutes)])),
    legsNeededForGoal: racePlan.goalMinutes ? getRaceLegs(racePlan).map((leg) => ({ leg: leg.id, miles: roundTo(leg.miles, 2), minutes: roundTo(leg.minutes) })) : undefined,
    speedWarnings: projection.warnings,
    goalLooksLikeAStretch: projection.isStretch,
  };
}

export function buildAppSnapshot() {
  const todayDate = getTodayCentralDate();
  return {
    today: todayDate, weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][getTodayCentralDayOfWeek() - 1],
    activityTypes: getAllActivityTypes().map((type) => ({ id: type.id, name: type.name })),
    savedWorkouts: data.savedWorkouts.map((savedWorkout) => ({ name: savedWorkout.name, type: savedWorkout.activityTypeId, exercises: savedWorkout.targetDetails?.exercise_sets?.map((set) => set.exercise_name) })),
    planKind: isListPlan() ? "list, any order" : "week grid",
    planList: getListIds().map((id) => data.savedWorkouts.find((each) => each.id === id)?.name),
    weeklyPlan: isListPlan() ? {} : Object.fromEntries(Object.entries(data.plan?.days ?? {}).map(([dayOfWeek, ids]) => [dayOfWeek, [].concat(ids).map((id) => data.savedWorkouts.find((each) => each.id === id)?.name)])),
    goals: (data.goals ?? []).map((goal) => ({ id: goal.id, kind: goal.kind, exercise: goal.exerciseName, activity: goal.activityTypeId, target: goal.target, deadline: goal.deadlineDate })),
    crews: describeCrewsForModel(),
    last12Workouts: [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt)).slice(0, 12).map(describeWorkoutForModel),
    racePlan: describeRacePlanForModel(),
  };
}

const KNOWN_LIFT_NAMES = () => MOVES.filter((move) => ["Strength", "Core"].includes(move.group)).map((move) => move.name);

export function buildSystemPrompt() {
  return `You are the helper inside a personal workout tracker app. Be brief, friendly and honest. Never invent numbers: use only the app data below.
Answer like a normal helpful assistant: you have all of your general knowledge and Google Search, so use search for anything current or factual (news, records, courses, gear, nutrition). Keep answers short, plain text, no markdown tables.
When the person wants something DONE in the app, put the actions after your answer in one block written exactly like this (a JSON list, nothing after it):
\`\`\`actions
[ {...}, {...} ]
\`\`\`
Put EVERY thing the person asked for in the one block, as many actions as needed (they may list many things in one go, e.g. a whole week of workouts). The person may be speaking, so expect run-on sentences and fix small speech slips. Leave the block out when there is nothing to do. Never describe an action as done in your text unless you put it in the block.
Allowed actions (each is one object in the list; use only these, and only what the person asked for):
${Object.values(tools).map((tool) => "- " + tool.help).join("\n")}
Prefer these exercise names when they fit: ${KNOWN_LIFT_NAMES().join(", ")}.
For questions about race progress or how much to improve, use racePlan: compare projected speeds to goal leg minutes, say the gap in plain units (minutes per mile, mph, minutes per 100 yd) and whether the pace is on track. Mon to Sun weeks only. If there is no racePlan say so.
Weights in the data and in actions are always pounds, and swims are always yards. The person reads ${data.settings.weightUnit === "kg" ? "kilograms" : "pounds"} and ${data.settings.swimUnit === "m" ? "meters" : "yards"}: convert when you talk to them and when you fill in an action.
You may also answer general fitness questions (what is a good mile time, how to train) from general knowledge, briefly, with no actions block. When asked what pace to hit in N weeks, give a realistic target: today's speed improved by about 1% per week (never more than 15% in total), next to the speed the goal needs, and say plainly if the goal speed is out of reach by then. When the person says not to do operations, leave the block out.
If a request is unclear, ask one short question and use no actions. Do not give medical advice.
APP DATA: ${JSON.stringify(buildAppSnapshot())}`;
}


// ============================================================
// Talking to Gemini
// ============================================================

// messages: [{ role: "user"|"assistant", text }]. Returns { reply, actions }.
export async function askModel(messages, { fetchFunction = fetch } = {}) {
  const key = getChatKey();
  if (!key) throw new Error("Add your Gemini key first.");
  const recentMessages = messages.slice(-MESSAGES_SENT_TO_MODEL);
  const buildRequestBody = (withSearch) => JSON.stringify({
    systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
    contents: recentMessages.map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.text }] })),
    ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: { maxOutputTokens: 2000 },
  });
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(getChatModel())}:generateContent`;
  const send = (withSearch) => fetchWithRetry(fetchFunction, url,
    { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: buildRequestBody(withSearch) });
  // Google Search is tried first. If the model refuses the search tool (400), ask again without it.
  let response = await send(true);
  if (response.status === 400) response = await send(false);
  if (!response.ok) {
    if (response.status === 400 || response.status === 403) throw new Error("Gemini did not accept the key.");
    if (response.status === 429) throw new Error("Out of free uses for now. Try again in a bit.");
    if (response.status === 503) throw new Error("Google is busy right now. Send it again in a moment.");
    throw new Error(`Gemini failed (${response.status}).`);
  }
  const body = await response.json();
  const text = (body.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
  return parseModelReply(text);
}

// Google answers 503 (busy) or 429 now and then. Waiting a moment and asking again usually works.
const BUSY_STATUSES = [429, 500, 502, 503, 504];
async function fetchWithRetry(fetchFunction, url, options, tries = 3, waitMilliseconds = 1200) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetchFunction(url, options);
    if (!BUSY_STATUSES.includes(response.status) || attempt >= tries) return response;
    await new Promise((resolve) => setTimeout(resolve, waitMilliseconds * attempt));
  }
}

// The answer is plain text. Actions, if any, sit in one ```actions block at the end.
export function parseModelReply(text) {
  const actionsBlock = String(text).match(/```actions\s*([\s\S]*?)```/i);
  let actions = [];
  if (actionsBlock) {
    try { const parsed = JSON.parse(actionsBlock[1]); actions = Array.isArray(parsed) ? parsed : [parsed]; } catch { actions = []; }
  }
  const reply = String(text).replace(/```actions[\s\S]*?(```|$)/i, "").trim();
  return { reply, actions };
}


// ============================================================
// Carrying out actions
// ============================================================

let tools = null;
export function setUpTools(logWorkout) {
  tools = buildTools({ logWorkout, findNextOpenSession: (sport) => findNextOpenRaceSession(sport) });
}

// One Undo for a whole reply: put the app's data back exactly as it was before the actions ran.
function takeDataSnapshot() {
  const snapshot = structuredClone(data);
  return () => {
    for (const key of Object.keys(data)) delete data[key];
    Object.assign(data, snapshot);
    saveData();
  };
}

// Returns { results: [{ summary } | { problem } | { pending: action }], undo | null }.
// Actions that need a tap first (crew server calls) come back as pending; run them with runConfirmedAction.
export function runActions(actions) {
  const restoreData = takeDataSnapshot();
  const results = [];
  for (const action of actions.slice(0, 25)) {
    const tool = tools[action?.do];
    if (!tool) { results.push({ problem: "I skipped an action I don't know." }); continue; }
    if (tool.needsConfirm) { results.push({ pending: action, label: describeAction(action) }); continue; }
    try { results.push({ summary: tool.run(action) }); } catch (error) { results.push({ problem: error.message }); }
  }
  const didChangeAnything = results.some((result) => result.summary);
  return { results, undo: didChangeAnything ? restoreData : null };
}

export async function runConfirmedAction(action) {
  try { return { summary: await tools[action.do].run(action) }; } catch (error) { return { problem: error.message }; }
}

const describeAction = (action) => ({
  create_crew: "Start a new crew", join_crew: `Join crew ${action.code}`, leave_crew: `Leave crew ${action.code}`,
  rename_crew: `Rename crew ${action.code} to "${action.name}"`, use_grace_pass: `Use the grace pass for crew ${action.code}`,
}[action.do] ?? action.do);
