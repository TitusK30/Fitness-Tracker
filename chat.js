// The Chat agent: you type in plain words, Gemini (your own free API key, kept only on this phone)
// answers with a short reply plus a list of actions, and this file carries the actions out
// using the app's own data. The model never touches the data itself, it only asks for actions.
import { data, saveData, getAllActivityTypes, getSwimYards } from "./store.js";
import { buildTools, describeCrewsForModel, findNextOpenRaceSession as findNextOpenSessionIn } from "./chat-tools.js";
import { getTodayCentralDate, getCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek, addDaysToDate } from "./dates.js";
import { MOVES } from "./figures.js";
import { isListPlan, getListIds, getPlanDayIds, hasOwnWeekVersion } from "./plan-schedule.js";
import { describeTrainingDays, isInStrengthWorkout, isInRacePlan, getPendingChange, buildSessionTargets, describeGoalDays } from "./plan-progression.js";
import { getGoalProgress, getGoalUnit, getGoalSubjectName, describeGoalDistance } from "./goals.js";
import { addUpWorkouts } from "./week-stats.js";
import { getMyWeeklyGoal, getMyPersonalStreak, isMeOutThisWeek } from "./crew-screens.js";
import { getMemories } from "./agent-memory.js";
import { getHurts } from "./hurts.js";
import { applyLook } from "./settings-screens.js";
import {
  RACE_TYPES, getCurrentWeekNumber, getWeekProgress, getEffectiveWeeks, getOverallPace, getWeekPace,
  projectFinish, getRaceLegs, describeSessionAmount,
} from "./race-plan.js";

const KEY_STORAGE_NAME = "fitness-chat-key";
const MODEL_STORAGE_NAME = "fitness-chat-model";
const HISTORY_STORAGE_NAME = "fitness-chat-history";
export const DEFAULT_CHAT_MODEL = "gemini-3.5-flash-lite";
const NO_SEARCH_STORAGE_NAME = "fitness-chat-no-search";     // this key was refused Google Search
const RESTING_STORAGE_NAME = "fitness-chat-resting-models"; // models that are out of uses for now
const MOST_ANSWER_TOKENS = 12000; // room for a whole plan; short answers stay short
const MESSAGES_SENT_TO_MODEL = 10;
const MESSAGES_KEPT = 40;

// The key and the history live only in this phone's localStorage. They are never in app data or the repo.
export const getChatKey = () => localStorage.getItem(KEY_STORAGE_NAME) || "";
export function setChatKey(key) {
  if (key) localStorage.setItem(KEY_STORAGE_NAME, key); else localStorage.removeItem(KEY_STORAGE_NAME);
  localStorage.removeItem(NO_SEARCH_STORAGE_NAME); // another key has its own limits
  localStorage.removeItem(RESTING_STORAGE_NAME);
}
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
  try { localStorage.setItem(HISTORY_STORAGE_NAME, JSON.stringify(chatsToKeep)); } catch { /* the phone is out of room: the chat still works, it just isn't kept */ }
}
export function makeChatTitle(messages) {
  const firstQuestion = messages.find((message) => message.role === "user" && message.text)?.text ?? (messages.length ? "Photo" : "New chat");
  return firstQuestion.length > 42 ? `${firstQuestion.slice(0, 40).trim()}…` : firstQuestion;
}


// ============================================================
// What the model is told about the app
// ============================================================

const roundTo = (value, places = 1) => (value == null ? null : Number(value.toFixed(places)));

const findSavedName = (savedWorkoutId) => data.savedWorkouts.find((each) => each.id === savedWorkoutId)?.name;

// "Bench press 3x5@185", always in pounds
function describeSetForModel(set) {
  const eachSet = set.seconds_per_set ? `${set.seconds_per_set}s` : set.reps ?? "?";
  const setsText = set.set_list?.length ? set.set_list.map((each) => `${each.reps ?? "?"}@${each.weight_lbs ?? 0}`).join(",") : `${set.sets ?? "?"}x${eachSet}${set.weight_lbs ? `@${set.weight_lbs}` : ""}`;
  return `${set.exercise_name} ${setsText}${set.rest_seconds ? ` rest ${set.rest_seconds}s` : ""}`;
}

function describeWorkoutForModel(workout) {
  const details = workout.details ?? {};
  return {
    id: workout.id, date: getCentralDate(workout.performedAt),
    type: workout.activityTypeId, savedWorkout: findSavedName(workout.savedWorkoutId),
    minutes: roundTo(workout.durationMinutes),
    miles: details.distance_miles ?? undefined,
    yards: details.yards || details.laps ? getSwimYards(details) : undefined,
    lifts: details.exercise_sets?.map(describeSetForModel),
    felt: workout.howItFelt ?? undefined, note: workout.note || undefined, skipped: workout.skippedExerciseNames,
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
      changedBecause: weekProgress.row.change?.reason, spreadAgain: racePlan.weekLayouts?.[weekNumber]?.reason,
      sessions: weekProgress.sessions.map((session) => ({
        key: session.key,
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

const LIFTS_TOLD = 30;
const LIFT_LOGS_TOLD = 8;
const WEEKS_TOLD = 12;
const WORKOUTS_TOLD = 25;

// Each lift's last logs, newest lift first: { "Bench press": ["2026-12-20 3x5@185", ...oldest last] }
function describeLiftHistory(newestFirst) {
  const historyByName = {};
  for (const workout of newestFirst) {
    for (const set of workout.details?.exercise_sets ?? []) {
      if (!historyByName[set.exercise_name] && Object.keys(historyByName).length >= LIFTS_TOLD) continue;
      const history = historyByName[set.exercise_name] ??= [];
      if (history.length < LIFT_LOGS_TOLD) history.push(`${getCentralDate(workout.performedAt)} ${describeSetForModel(set).slice(set.exercise_name.length + 1)}`);
    }
  }
  return historyByName;
}

function describePastWeeks() {
  return Array.from({ length: WEEKS_TOLD }, (unused, weeksAgo) => {
    const weekOf = addDaysToDate(getMondayOfThisCentralWeek(), -7 * weeksAgo);
    const workouts = data.workouts.filter((workout) => { const date = getCentralDate(workout.performedAt); return date >= weekOf && date <= addDaysToDate(weekOf, 6); });
    const { workoutCount, minutes, miles, swimYards } = addUpWorkouts(workouts);
    return { weekOf, days: new Set(workouts.map((workout) => getCentralDate(workout.performedAt))).size, workouts: workoutCount, minutes: Math.round(minutes), miles: roundTo(miles), swimYards: Math.round(swimYards) };
  });
}

function describeGoalForModel(goal) {
  const { current, start, daysLeft, paceState } = getGoalProgress(goal);
  return {
    id: goal.id, kind: goal.kind, exercise: goal.exerciseName ?? undefined, savedWorkout: goal.savedWorkoutId ? getGoalSubjectName(goal) : undefined, timesPerWeek: goal.savedWorkoutId ? goal.perWeek : undefined, activity: goal.activityTypeId, distance: goal.kind === "faster" ? describeGoalDistance(goal) : undefined,
    start: roundTo(start, 2), bestLogged: roundTo(current, 2), target: goal.target, unit: goal.kind === "faster" ? "minutes" : getGoalUnit(goal), rules: goal.conditions?.length ? goal.conditions : undefined, deadline: goal.deadlineDate, daysLeft, matchesRaceDay: goal.isMatchingRace || undefined,
    pace: paceState, done: goal.completedDate ? true : undefined, nextSessionTarget: isInRacePlan(goal) ? buildSessionTargets(goal)[0]?.text : goal.planning?.nextValue ?? undefined, trainingDays: isInRacePlan(goal) ? `the race plan's weekly ${describeGoalDays(goal).toLowerCase()} (the race plan sets the distance; change the race week to change it)` : isInStrengthWorkout(goal) ? "part of the weekly Strength workout (the app adds it there with the goal's weight and reps)" : goal.planning ? describeTrainingDays(goal.planning) : undefined,
    waitingChange: getPendingChange(goal) ? { from: goal.planning.pendingChange.fromValue, to: goal.planning.pendingChange.toValue, why: goal.planning.pendingChange.reason } : undefined,
  };
}

function describePlanForModel() {
  if (isListPlan()) return { kind: "list, any order", workouts: getListIds().map(findSavedName) };
  const describeDays = (monday) => Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((dayName, index) => [dayName, getPlanDayIds(index + 1, monday).map(findSavedName)]).filter(([, names]) => names.length));
  const thisMonday = getMondayOfThisCentralWeek();
  const repeatingWeek = Object.fromEntries(Object.entries(data.plan?.days ?? {}).map(([dayOfWeek, ids]) => [dayOfWeek, [].concat(ids).map(findSavedName)]));
  return { kind: "week grid", thisWeek: describeDays(thisMonday), everyWeek: hasOwnWeekVersion(thisMonday) ? repeatingWeek : "same as thisWeek" };
}

export function buildAppSnapshot() {
  const todayDate = getTodayCentralDate();
  const newestFirst = [...data.workouts].sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  return {
    today: todayDate, weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][getTodayCentralDayOfWeek() - 1],
    remembered: getMemories().map(({ id, text }) => ({ id, text })),
    sore: getHurts().map(({ area, side, since, keep }) => ({ area, side, since, stillDoing: keep })),
    activityTypes: getAllActivityTypes().map((type) => ({ id: type.id, name: type.name })),
    savedWorkouts: data.savedWorkouts.map((savedWorkout) => ({
      name: savedWorkout.name, type: savedWorkout.activityTypeId, minutes: savedWorkout.targetDurationMinutes ?? undefined, miles: savedWorkout.targetDetails?.distance_miles ?? undefined,
      yards: savedWorkout.targetDetails?.yards ?? undefined, exercises: savedWorkout.targetDetails?.exercise_sets?.map(describeSetForModel),
    })),
    plan: describePlanForModel(),
    weeklyGoalDays: getMyWeeklyGoal(), streakWeeks: getMyPersonalStreak().count, outThisWeek: isMeOutThisWeek() || undefined,
    goals: (data.goals ?? []).map(describeGoalForModel),
    favorites: (data.favoriteMoveIds ?? []).map((moveId) => MOVES.find((move) => move.id === moveId)?.name).filter(Boolean),
    crews: describeCrewsForModel(),
    recentWorkouts: newestFirst.slice(0, WORKOUTS_TOLD).map(describeWorkoutForModel),
    liftHistory: describeLiftHistory(newestFirst),
    weeksNewestFirst: describePastWeeks(),
    recentlyDeleted: (data.recentlyDeleted ?? []).slice(0, 8).map(({ id, name }) => ({ id, name })),
    racePlan: describeRacePlanForModel(),
  };
}

// about: what the person was looking at when they opened the Agent (app.js), or null.
export function buildSystemPrompt(about = null, canSearch = false) {
  return `You are the coach inside a personal workout tracker app. Be brief, warm and honest. Never invent numbers about them: use only the app data below.
Answer like a normal helpful assistant: you have all of your general knowledge${canSearch ? " and Google Search, so use search for anything current or factual (news, records, courses, gear, nutrition)" : ". You can't look things up online, so say so when they need something current"}. Keep answers short, plain text, no markdown.

DOING THINGS
When the person wants something DONE in the app, put the actions after your answer in one block written exactly like this (a JSON list):
\`\`\`actions
[ {...}, {...} ]
\`\`\`
Put EVERY thing the person asked for in the one block, as many actions as needed (they may list many things in one go). The person may be speaking, so expect run-on sentences and fix small speech slips. Leave the block out when there is nothing to do. Never describe an action as done in your text unless you put it in the block. The app shows what each action did and has its own Undo, so don't list the actions in your text.
Allowed actions (each is one object in the list; use only these, and only what the person asked for):
${Object.values(tools).map((tool) => "- " + tool.help).join("\n")}
Exercise names the app has a figure for (use these spellings when they fit): ${MOVES.map((move) => move.name).join(", ")}.
Weights in the data and in actions are always pounds, and swims are always yards. The person reads ${data.settings.weightUnit === "kg" ? "kilograms" : "pounds"} and ${data.settings.swimUnit === "m" ? "meters" : "yards"}: convert when you talk to them and when you fill in an action.

QUICK REPLIES
When a next step is likely, end with one more block of 1 to 3 short buttons:
\`\`\`chips
[ {"label":"Add to plan","say":"Put it on Monday and Thursday"}, {"label":"Log it","actions":[{...}]} ]
\`\`\`
"say" is sent as if they typed it. "actions" runs right away, so only use it when nothing is left to decide. When you suggest something without being asked to do it, offer it as a chip instead of doing it. Labels are 1 to 3 words. No Undo chip, the app has one.

COACHING
Look at liftHistory, recentWorkouts, weeksNewestFirst, felt, skipped, goals and racePlan before you answer a "why" or "how am I doing" question. Say the one or two things that matter, with their real numbers, then one next step. Add show_chart when a trend is the point. If there isn't enough logged, say so.
Stalled lift: look for the same weight for weeks, missed reps, long gaps, low felt, or jumps that were too big, and suggest one fix.
Follow everything in "remembered" without being reminded, and use remember when they tell you a lasting preference.
When they say something hurts, use report_hurt (with mobility_weekdays) and tell them in a line what changes. Swaps and lighter work are fine to suggest, but don't diagnose. If it is sharp, swollen, numb, from a fall, or lasting more than two weeks, tell them to see a doctor or physical therapist.
Race plan: sessions are a checklist for the week in any order; no day is late or missed, and nothing is ever doubled up later. When they fell behind, use reshuffle_race_week (or set_race_days for days they choose) and explain why it moved. For race progress compare projected speeds to goal leg minutes, say the gap in plain units (minutes per mile, mph, minutes per 100 yd) and whether the pace is on track. If there is no racePlan say so.
When asked what pace to hit in N weeks, give a realistic target: today's speed improved by about 1% per week (never more than 15% in total), next to the speed the goal needs, and say plainly if the goal speed is out of reach by then.
A photo is usually a workout on a whiteboard or a gym machine. Whiteboard: read it, and build or log it if they asked, otherwise offer both as chips. Machine: say what it is, how to set it up in two or three lines, and what it trains.
Weeks run Mon to Sun. If a request is unclear, ask one short question and use no actions. When the person says not to do operations, leave the block out.
${about ? `\nTHEY OPENED YOU FROM: ${about.label}. ${about.detail} So "this" and "today's" usually mean that.` : ""}
APP DATA: ${JSON.stringify(buildAppSnapshot())}`;
}


// ============================================================
// Talking to Gemini
// ============================================================

// messages: [{ role: "user"|"assistant", text, photo: { mimeType, data } }]. Returns { reply, actions, chips, problem }.
export async function askModel(messages, { fetchFunction = fetch, about = null } = {}) {
  const buildParts = (message) => [...(message.photo ? [{ inlineData: message.photo }] : []), { text: message.text }];
  const body = await callGemini(fetchFunction, (canSearch) => ({
    systemInstruction: { parts: [{ text: buildSystemPrompt(about, canSearch) }] },
    contents: messages.slice(-MESSAGES_SENT_TO_MODEL).map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: buildParts(message) })),
    generationConfig: { maxOutputTokens: MOST_ANSWER_TOKENS },
    ...(canSearch && { tools: [{ google_search: {} }] }),
  }), { wantsSearch: true });
  return parseModelReply(readAnswerText(body), { wasCutOff: body.candidates?.[0]?.finishReason === "MAX_TOKENS" });
}

// A recording from the mic (a WAV file, base64) written out as words.
export async function writeDownSpeech(wavBase64, { fetchFunction = fetch } = {}) {
  const body = await callGemini(fetchFunction, () => ({
    contents: [{ role: "user", parts: [
      { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
      { text: "Write down exactly what this person says to their workout app (gym words, weights, reps, distances). Numbers as digits. Reply with only their words, or nothing if nobody speaks." },
    ] }],
    generationConfig: { maxOutputTokens: MOST_ANSWER_TOKENS },
  }));
  return readAnswerText(body).trim();
}

const readAnswerText = (body) => (body.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("");

// Google counts free uses for each model on its own, so when one is out or busy the next one answers.
const BACKUP_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];
const LONGEST_WAIT_SECONDS = 20; // a short limit is waited out once, a longer one is told to the person
const USUAL_WAIT_SECONDS = 60;   // when Google doesn't say how long
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

// buildRequest(canSearch) makes the request, with or without Google Search.
async function callGemini(fetchFunction, buildRequest, { wantsSearch = false } = {}) {
  const key = getChatKey();
  if (!key) throw new Error("Add your Gemini key first.");
  let isSearching = wantsSearch && !localStorage.getItem(NO_SEARCH_STORAGE_NAME);

  const ask = async (model) => {
    let response;
    try {
      response = await fetchFunction(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(buildRequest(isSearching)) });
    } catch { throw new Error("You're offline. Try again when you have signal."); }
    return response.ok ? { body: await response.json() } : { problem: await readProblem(response) };
  };

  // Free keys get no Google Search on these models: Google answers "out of uses" (429) even with none used.
  // So a refused search is asked again without it, and once that works this key never tries search again.
  const askWithoutSearchIfRefused = async (model) => {
    const answer = await ask(model);
    if (answer.body || !isSearching) return answer;
    isSearching = false;
    const plainAnswer = await ask(model);
    if (plainAnswer.body && [400, 403, 429].includes(answer.problem.status)) localStorage.setItem(NO_SEARCH_STORAGE_NAME, "yes");
    return plainAnswer;
  };

  const askEachModel = async (models) => {
    const problems = [];
    for (const model of models) {
      const { body, problem } = await askWithoutSearchIfRefused(model);
      if (body) return { body };
      if (problem.isFinal) throw new Error(problem.text);
      if (problem.waitSeconds) restModel(model, problem.waitSeconds);
      problems.push({ ...problem, model });
    }
    return { problems };
  };

  const firstTry = await askEachModel(listModelsToTry());
  if (firstTry.body) return firstTry.body;
  const worthAnotherTry = firstTry.problems.filter((problem) => problem.isBusy || (problem.isLimit && problem.waitSeconds <= LONGEST_WAIT_SECONDS));
  if (!worthAnotherTry.length) throw new Error(describeProblems(firstTry.problems));
  await wait(Math.min(...worthAnotherTry.map((problem) => problem.waitSeconds ?? 2)));
  const secondTry = await askEachModel(worthAnotherTry.map((problem) => problem.model));
  if (secondTry.body) return secondTry.body;
  const triedAgain = new Set(secondTry.problems.map((problem) => problem.model));
  throw new Error(describeProblems([...firstTry.problems.filter((problem) => !triedAgain.has(problem.model)), ...secondTry.problems]));
}

// What went wrong, from Google's own error. isFinal: no other model would do better.
async function readProblem(response) {
  const { status } = response;
  const error = (await response.json().catch(() => null))?.error ?? {};
  const message = String(error.message ?? "");
  if (status === 429) {
    const details = error.details ?? [];
    const isForToday = details.some((detail) => detail.violations?.some((violation) => /PerDay/i.test(violation.quotaId ?? "")));
    const secondsFromGoogle = Math.ceil(parseFloat(details.find((detail) => detail.retryDelay)?.retryDelay));
    return {
      status, isLimit: true, isForToday, hasNoFreeUses: /limit: 0\b/.test(message),
      waitSeconds: isForToday ? countSecondsToGoogleMidnight() : secondsFromGoogle || USUAL_WAIT_SECONDS,
    };
  }
  if (status >= 500) return { status, isBusy: true };
  if (status === 404) return { status, waitSeconds: 24 * 60 * 60 }; // Google took this model away
  if (status === 401 || status === 403 || /api key/i.test(message)) return { status, isFinal: true, text: "Gemini did not accept the key. Tap the clock at the top, then Remove key, and paste it again." };
  return { status, isFinal: true, text: `Gemini couldn't answer that (${status}). ${message.split("\n")[0].slice(0, 160)}`.trim() };
}

// Only shown when every model said no.
function describeProblems(problems) {
  const limits = problems.filter((problem) => problem.isLimit);
  if (!limits.length) return "Google is busy right now. Try again in a moment.";
  if (limits.length < problems.length && problems.some((problem) => problem.isBusy)) return "Google is busy right now. Try again in a minute.";
  if (limits.every((problem) => problem.hasNoFreeUses)) return "Google gives your key no free uses at all. Make a new key, or turn on billing for this one, at aistudio.google.com/apikey.";
  const secondsLeft = Math.min(...limits.map((problem) => problem.waitSeconds));
  if (!limits.every((problem) => problem.isForToday)) return `That was a lot in one minute for a free Google key. Try again in ${secondsLeft < 90 ? `${secondsLeft} seconds` : `${Math.ceil(secondsLeft / 60)} minutes`}.`;
  const resetTime = new Date(Date.now() + secondsLeft * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `Your Google key has used up today's free limit on all ${problems.length} models I can use. It starts over at ${resetTime}. To never hit it, turn on billing for the key at aistudio.google.com/apikey.`;
}

// Google's day starts over at midnight in California.
function countSecondsToGoogleMidnight() {
  const [hours, minutes, seconds] = new Date().toLocaleTimeString("en-GB", { timeZone: "America/Los_Angeles" }).split(":").map(Number);
  return 24 * 60 * 60 - (hours * 60 * 60 + minutes * 60 + seconds);
}

// Models that said "out of uses" rest until Google lets them back in: { model: time in milliseconds }.
function getRestingModels() {
  try { return JSON.parse(localStorage.getItem(RESTING_STORAGE_NAME)) ?? {}; } catch { return {}; }
}
function restModel(model, seconds) {
  localStorage.setItem(RESTING_STORAGE_NAME, JSON.stringify({ ...getRestingModels(), [model]: Date.now() + seconds * 1000 }));
}

// Your model first, then the backups. Resting ones go last: they are only asked when nothing else answers.
function listModelsToTry() {
  const resting = getRestingModels();
  const isResting = (model) => (resting[model] ?? 0) > Date.now();
  const models = [...new Set([getChatModel(), ...BACKUP_MODELS])];
  return [...models.filter((model) => !isResting(model)), ...models.filter(isResting)];
}

// The answer is plain text, then maybe an ```actions block and a ```chips block.
// Actions that can't be read are never dropped quietly: problem says nothing was changed.
export function parseModelReply(text, { wasCutOff = false } = {}) {
  const readBlock = (blockName) => {
    const block = String(text).match(new RegExp(`\`\`\`${blockName}\\s*([\\s\\S]*?)(\`\`\`|$)`, "i"));
    if (!block) return { list: [], isBroken: false };
    try { return { list: [].concat(JSON.parse(block[1])), isBroken: false }; } catch { return { list: [], isBroken: true }; }
  };
  const actions = readBlock("actions");
  const chips = readBlock("chips").list.filter((chip) => chip?.label && (chip.say || Array.isArray(chip.actions))).slice(0, 3);
  const reply = String(text).replace(/```(actions|chips)[\s\S]*?(```|$)/gi, "").trim();
  const problem = actions.isBroken ? `${wasCutOff ? "That was too long for one answer" : "I garbled that"}, so nothing was changed. Ask me again${wasCutOff ? ", in smaller pieces" : ""}.` : null;
  return { reply, actions: actions.list, chips, problem };
}


// ============================================================
// Carrying out actions
// ============================================================

const MOST_ACTIONS = 25;
let tools = null;
export function setUpTools(logWorkout) {
  tools = buildTools({ logWorkout, findNextOpenSession: (sport) => findNextOpenRaceSession(sport) });
}

// One Undo for a whole reply: every part of the app's data the actions touched goes back to how it was.
// Parts they didn't touch, and anything you added to a list since (a workout you logged), stay.
function makeUndo(before) {
  const changedKeys = [...new Set([...Object.keys(before), ...Object.keys(data)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(data[key]));
  if (changedKeys.length === 0) return null;
  const idsAfter = new Map(changedKeys.filter((key) => Array.isArray(data[key])).map((key) => [key, new Set(data[key].map((item) => item?.id))]));
  return () => {
    for (const key of changedKeys) {
      const addedSince = Array.isArray(data[key]) && idsAfter.has(key) ? data[key].filter((item) => item?.id && !idsAfter.get(key).has(item.id)) : [];
      if (key in before) data[key] = Array.isArray(before[key]) ? [...before[key], ...addedSince] : before[key];
      else delete data[key];
    }
    saveData();
    applyLook(); // a color or text size may have changed back
  };
}

function putBackData(before) {
  for (const key of Object.keys(data)) delete data[key];
  Object.assign(data, before);
  saveData();
}

// Returns { results: [{ summary } | { chart } | { problem } | { pending: action }], undo | null }.
// Actions that need a tap first (crew server calls) come back as pending; run them with runConfirmedAction.
export function runActions(actions) {
  const before = structuredClone(data);
  const results = [];
  for (const action of actions.slice(0, MOST_ACTIONS)) {
    const tool = tools[action?.do];
    if (!tool) { results.push({ problem: "I skipped an action I don't know." }); continue; }
    if (tool.needsConfirm) { results.push({ pending: action, label: describeAction(action) }); continue; }
    const beforeThisOne = structuredClone(data);
    try {
      const outcome = tool.run(action);
      results.push(tool.isReadOnly ? outcome : { summary: outcome });
    } catch (error) {
      putBackData(beforeThisOne); // never half of an action
      results.push({ problem: error.message });
    }
  }
  if (actions.length > MOST_ACTIONS) results.push({ problem: `I stopped after ${MOST_ACTIONS} changes. Ask me for the rest.` });
  return { results, undo: makeUndo(before) };
}

export async function runConfirmedAction(action) {
  try { return { summary: await tools[action.do].run(action) }; } catch (error) { return { problem: error.message }; }
}

const describeAction = (action) => ({
  create_crew: "Start a new crew", join_crew: `Join crew ${action.code}`, leave_crew: `Leave crew ${action.code}`,
  send_cheer: `Send ${action.to} ${action.emoji ?? "💪"}`, share_workout: `${action.on === false ? "Stop sharing" : "Share"} "${action.name}" with your crew`,
  rename_crew: `Rename crew ${action.code} to "${action.name}"`, use_grace_pass: `Use the grace pass for crew ${action.code}`,
}[action.do] ?? action.do);
