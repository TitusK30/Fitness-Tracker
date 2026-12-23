// All race plan math lives here: the week-by-week plan (imported or built from your answers),
// each week's checklist of sessions, what you've done, Ahead / On track / Behind, the projected finish,
// and the weekly re-plan. Nothing in this file draws anything; race-plan-screens.js does that.
//
// How it works, like a GPS for a race:
//   - The plan is a list of weeks (Monday to Sunday, Central time), from the start date to race week.
//     Each week holds a few numbers (long ride miles, long run miles, swim yards...) and interval sets.
//   - Each week turns into a checklist of sessions (swim intervals, long ride, strength...). Do them in
//     any order, on any day: a log checks off a session of the same kind. The weekday a session usually
//     goes on (racePlan.dayWeekdays, Tue Wed Fri Sat Sun by default) is only a soft hint.
//     Nothing is ever assumed done, and a missed session is never doubled up the next week.
//   - When a week ends, its logs are checked against the plan's rules (recovery, sessions done). If something is off, the next week is changed and the reason is saved,
//     with Undo. Weeks after a change grow back toward the plan no faster than a safe weekly cap
//     (running is the most careful). The plan never goes ABOVE the original numbers.
import { listHurtSwaps } from "./hurts.js";
import { data, saveData, newId, getSwimYards } from "./store.js";
import { formatSwim, getSwimUnit, toShownSwimRep, toStoredSwim } from "./units.js";
import { getCentralDate, getTodayCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { YARDS_PER_MILE, isDistanceUnderTime, makeBestTimeGoal } from "./goals.js";


export const RACE_TYPES = {
  sprint:  { id: "sprint",  label: "Sprint",  swimYards: 820,  bikeMiles: 12.4, runMiles: 3.1,  transitionMinutes: 4, peak: { swimYards: 1200, bikeMiles: 18, longRunMiles: 4.5, easyRunMiles: 3, brickMinutes: 20 } },
  olympic: { id: "olympic", label: "Olympic", swimYards: 1640, bikeMiles: 24.9, runMiles: 6.2,  transitionMinutes: 5, peak: { swimYards: 2200, bikeMiles: 28, longRunMiles: 6.5, easyRunMiles: 4, brickMinutes: 35 } },
  half:    { id: "half",    label: "Half",    swimYards: 2110, bikeMiles: 56,   runMiles: 13.1, transitionMinutes: 8, peak: { swimYards: 2800, bikeMiles: 56, longRunMiles: 11, easyRunMiles: 6, brickMinutes: 40 } },
};

// How a goal time splits across the race (from the imported plan's 35 / 3 / 80 / 2 / 59 for an Olympic).
const GOAL_SPLIT_SHARES = {
  sprint:  { swim: 0.18, transitions: 0.05, bike: 0.47, run: 0.30 },
  olympic: { swim: 35 / 179, transitions: 5 / 179, bike: 80 / 179, run: 59 / 179 },
  half:    { swim: 0.12, transitions: 0.03, bike: 0.52, run: 0.33 },
};

// The weekly numbers that grow. cap = the most a number may grow week to week after a re-plan.
const GROWING_NUMBERS = {
  swimYards:    { cap: 0.15, roundTo: 100 },
  bikeMiles:    { cap: 0.15, roundTo: 1 },
  easyRunMiles: { cap: 0.10, roundTo: 0.5 },
  longRunMiles: { cap: 0.10, roundTo: 0.5 },
  brickMinutes: { cap: 0.25, roundTo: 5 },
};
const RUN_NUMBERS = ["easyRunMiles", "longRunMiles", "brickMinutes"];

function roundTo(value, step) {
  return Math.round(value / step) * step;
}


// The 1 hr strength session (required).
const STRENGTH_EXERCISES = [
  { exercise_name: "Romanian Deadlift", sets: 3, reps: 8 },
  { exercise_name: "Goblet Squat", sets: 2, reps: 8, isKneeLoading: true },
  { exercise_name: "Step-up", sets: 2, reps: 8, isKneeLoading: true },
  { exercise_name: "Calf Raise", sets: 3, reps: 15 },
  { exercise_name: "Tibialis Raise", sets: 2, reps: 15 },
  { exercise_name: "Lat Pulldown", sets: 3, reps: 8 },
  { exercise_name: "Seated Row", sets: 3, reps: 10 },
  { exercise_name: "Dumbbell Bench Press", sets: 3, reps: 8 },
  { exercise_name: "Plank", sets: 3, reps: null, exercise_note: "30–45 sec" },
];


// ============================================================
// Building weeks from your answers (race type, date, starting point, days a week)
// ============================================================

// The number of Monday-Sunday weeks from the start Monday through race week.
export function countPlanWeeks(startDate, raceDate) {
  return Math.floor(countDaysBetween(startDate, raceDate) / 7) + 1;
}

// The Monday of the week a date falls in.
export function getMondayOfDate(centralDate) {
  const sundayIsZero = new Date(`${centralDate}T12:00:00Z`).getUTCDay();
  return addDaysToDate(centralDate, -((sundayIsZero + 6) % 7));
}

// Interval sets get longer through the plan: 50s, then 100s, 200s, 300s (bike: 3, 4, 6, 10 minutes).
const INTERVAL_STAGES = [
  { upTo: 0.3,  swimReps: 8, swimRepYards: 50,  bikeReps: 4, bikeRepMinutes: 3 },
  { upTo: 0.55, swimReps: 8, swimRepYards: 100, bikeReps: 5, bikeRepMinutes: 4 },
  { upTo: 0.8,  swimReps: 6, swimRepYards: 200, bikeReps: 4, bikeRepMinutes: 6 },
  { upTo: 1.01, swimReps: 4, swimRepYards: 300, bikeReps: 3, bikeRepMinutes: 10 },
];

// Works back from race day: race week last, then a taper (two weeks if there is room),
// every 4th week easier, and the weeks in between climbing evenly from where you are now
// to a peak a little above race distance, never faster than the weekly caps.
// Returns { weekRows, warnings } in the same shape as IMPORTED_WEEK_ROWS.
export function buildWeekRowsFromAnswers(racePlan) {
  const race = RACE_TYPES[racePlan.raceType];
  const totalWeeks = Math.max(countPlanWeeks(racePlan.startDate, racePlan.raceDate), 3);
  const taperWeekCount = totalWeeks >= 10 ? 2 : 1;
  const lastBuildWeek = totalWeeks - 1 - taperWeekCount;
  const isRecoveryWeek = (weekNumber) => weekNumber % 4 === 0 && weekNumber < lastBuildWeek;
  const climbingWeekNumbers = [];
  for (let weekNumber = 1; weekNumber <= lastBuildWeek; weekNumber += 1) if (!isRecoveryWeek(weekNumber)) climbingWeekNumbers.push(weekNumber);

  const baseline = racePlan.baseline;
  const peak = { ...race.peak };
  const start = {
    // Long sessions start at what you can already do, never less.
    swimYards: Math.max(roundTo(baseline.swimYards, 100), 400),
    bikeMiles: Math.max(baseline.bikeMiles, 5),
    longRunMiles: roundTo(Math.max(baseline.runMiles, 1), 0.5),
    brickMinutes: 5,
  };
  start.easyRunMiles = roundTo(Math.max(start.longRunMiles * 0.66, 1), 0.5);
  // Already past the usual peak? Peak a bit above where you are (runs only as far as you are now).
  peak.swimYards = Math.max(peak.swimYards, roundTo(start.swimYards * 1.2, 100));
  peak.bikeMiles = Math.max(peak.bikeMiles, Math.round(start.bikeMiles * 1.2));
  peak.longRunMiles = Math.max(peak.longRunMiles, start.longRunMiles);
  peak.easyRunMiles = Math.max(peak.easyRunMiles, start.easyRunMiles);

  // Even climb (same % each week) from start to peak, held under the cap.
  const warnings = [];
  const climbSteps = Math.max(climbingWeekNumbers.length - 1, 1);
  const weeklyGrowth = {};
  for (const [numberName, { cap }] of Object.entries(GROWING_NUMBERS)) {
    const neededGrowth = Math.pow(peak[numberName] / start[numberName], 1 / climbSteps) - 1;
    weeklyGrowth[numberName] = Math.min(Math.max(neededGrowth, 0), cap);
    if (neededGrowth > cap) warnings.push(numberName);
  }

  const weekRows = [];
  let lastClimbRow = null;
  for (let weekNumber = 1; weekNumber <= totalWeeks; weekNumber += 1) {
    if (weekNumber === totalWeeks) { weekRows.push({ kind: "race" }); continue; }
    if (weekNumber > lastBuildWeek) {
      const taperShare = weekNumber === totalWeeks - 1 ? 0.55 : 0.75;
      const row = { kind: "taper", isRelaxed: weekNumber === totalWeeks - 1 };
      for (const [numberName, { roundTo: step }] of Object.entries(GROWING_NUMBERS)) row[numberName] = roundTo(lastClimbRow[numberName] * taperShare, step) || step;
      Object.assign(row, weekNumber === totalWeeks - 1
        ? { swimReps: 6, swimRepYards: 50, bikeReps: 3, bikeRepMinutes: 3 }
        : { swimReps: 3, swimRepYards: 200, bikeReps: 2, bikeRepMinutes: 8 });
      weekRows.push(row);
      continue;
    }
    if (isRecoveryWeek(weekNumber)) {
      const row = { kind: "recovery" };
      for (const [numberName, { roundTo: step }] of Object.entries(GROWING_NUMBERS)) row[numberName] = roundTo(lastClimbRow[numberName] * 0.75, step) || step;
      row.swimReps = Math.max(lastClimbRow.swimReps - 2, 3); row.swimRepYards = lastClimbRow.swimRepYards;
      row.bikeReps = Math.max(lastClimbRow.bikeReps - 1, 2); row.bikeRepMinutes = lastClimbRow.bikeRepMinutes;
      weekRows.push(row);
      continue;
    }
    const climbIndex = climbingWeekNumbers.indexOf(weekNumber);
    const row = { kind: "build" };
    for (const [numberName, { roundTo: step }] of Object.entries(GROWING_NUMBERS)) {
      row[numberName] = roundTo(start[numberName] * Math.pow(1 + weeklyGrowth[numberName], climbIndex), step) || step;
    }
    const shareOfBuild = climbIndex / climbSteps;
    const stage = INTERVAL_STAGES.find((eachStage) => shareOfBuild < eachStage.upTo);
    Object.assign(row, { swimReps: stage.swimReps, swimRepYards: stage.swimRepYards, bikeReps: stage.bikeReps, bikeRepMinutes: stage.bikeRepMinutes });
    weekRows.push(row);
    lastClimbRow = row;
  }
  return { weekRows, warnings };
}

function getTemplateWeekRows(racePlan) {
  // An imported plan carries its own weeks inside the saved plan (see storeImportedPlanWeeksOnce).
  if (racePlan.source === "imported" && racePlan.importedWeekRows) return racePlan.importedWeekRows.map((row, rowIndex) => ({ kind: "build", ...row, weekNumber: rowIndex + 1 }));
  return buildWeekRowsFromAnswers(racePlan).weekRows.map((row, rowIndex) => ({ ...row, weekNumber: rowIndex + 1 }));
}


// ============================================================
// Changes: the plan's own repeat / reduce rules, applied to whole weeks
// ============================================================

// What each change does to its week (a share of the reference week, the week before it).
// Numbers not listed stay as planned. Interval-free weeks swap intervals for steady work.
const CHANGE_KINDS = {
  repeat:  { label: "Repeat week",   shareOfReference: { swimYards: 1, bikeMiles: 1, easyRunMiles: 1, longRunMiles: 1, brickMinutes: 1 }, keepReferenceIntervals: true },
  easy:    { label: "Easy week",     shareOfReference: { swimYards: 0.7, bikeMiles: 0.7, easyRunMiles: 0.7, longRunMiles: 0.7, brickMinutes: 0 }, dropIntervals: true },
  easeRun: { label: "Easier runs",   shareOfReference: { easyRunMiles: 0.8, longRunMiles: 0.8, brickMinutes: 0.5 } },
  holdRun: { label: "Runs held",     shareOfReference: { easyRunMiles: 1, longRunMiles: 1, brickMinutes: 1 } },
  rebase:  { label: "From your logs", growFromReference: true },
};

export function getActiveChanges(racePlan) {
  return (racePlan.changes ?? []).filter((change) => !change.isUndone);
}

export function getLatestChange(racePlan) {
  return [...(racePlan.changes ?? [])].reverse().find((change) => !change.isUndone) ?? null;
}

// Changes one week's numbers by hand (the Agent and the Monday check-in use it). kind: see CHANGE_KINDS.
// A change needs the week before it to build on, so week 1 can't have one.
export function addWeekChange(weekNumber, kind, reason) {
  data.racePlan.changes = [...(data.racePlan.changes ?? []), { id: newId(), weekNumber, createdDate: getTodayCentralDate(), isUndone: false, kind, reason }];
  saveData();
}

export function undoChange(changeId) {
  const change = data.racePlan?.changes?.find((eachChange) => eachChange.id === changeId);
  if (!change) return;
  change.isUndone = true;
  saveData();
}

// The plan as it stands now: the template weeks with every active change applied in order.
// After the first change, each growing number may climb at most its cap above the biggest
// of the last two weeks, and is never above the template.
export function getEffectiveWeeks(racePlan = data.racePlan) {
  if (!racePlan) return [];
  const templateRows = getTemplateWeekRows(racePlan);
  const activeChanges = getActiveChanges(racePlan);
  const effectiveRows = [];
  let hasChangeBefore = false;

  for (const templateRow of templateRows) {
    const row = { ...templateRow };
    const previousRow = effectiveRows[effectiveRows.length - 1];
    const rowBeforePrevious = effectiveRows[effectiveRows.length - 2];
    const change = activeChanges.findLast((eachChange) => eachChange.weekNumber === row.weekNumber);

    if (row.kind !== "race" && change && previousRow && previousRow.kind !== "race") {
      const changeKind = CHANGE_KINDS[change.kind];
      const reference = { ...previousRow, ...(change.referenceNumbers ?? {}) };
      for (const [numberName, { cap, roundTo: step }] of Object.entries(GROWING_NUMBERS)) {
        let changedValue = row[numberName];
        if (changeKind.growFromReference) changedValue = reference[numberName] * (1 + cap);
        else if (changeKind.shareOfReference[numberName] != null) changedValue = reference[numberName] * changeKind.shareOfReference[numberName];
        const isKeptAsIs = changeKind.shareOfReference?.[numberName] === 1;
        row[numberName] = Math.min(isKeptAsIs ? changedValue : roundTo(changedValue, step), templateRow[numberName]);
      }
      if (changeKind.keepReferenceIntervals) Object.assign(row, { swimReps: previousRow.swimReps, swimRepYards: previousRow.swimRepYards, bikeReps: previousRow.bikeReps, bikeRepMinutes: previousRow.bikeRepMinutes });
      if (changeKind.dropIntervals) row.noIntervals = true;
      row.change = change;
      delete row.upTo;
      hasChangeBefore = true;
    } else if (hasChangeBefore && row.kind !== "race" && previousRow) {
      // Grow back toward the plan, one safe step a week.
      for (const [numberName, { cap, roundTo: step }] of Object.entries(GROWING_NUMBERS)) {
        const biggestRecent = Math.max(previousRow[numberName] ?? 0, rowBeforePrevious?.[numberName] ?? 0);
        const isPlannedDownWeek = (templateRow[numberName] ?? 0) < (templateRows[row.weekNumber - 2]?.[numberName] ?? 0);
        const allowed = isPlannedDownWeek ? templateRow[numberName] : Math.max(roundTo(biggestRecent * (1 + cap), step), step);
        if (allowed < row[numberName]) { row[numberName] = allowed; row.isCatchingUp = true; delete row.upTo; }
      }
    }
    raiseToStartingPoint(row, racePlan);
    effectiveRows.push(row);
  }
  return effectiveRows;
}


// Long swim, long ride and long run never drop below the starting point you entered, in build
// AND easy (recovery) weeks. Only the taper and race week may go lower.
const STARTING_POINT_FLOORS = { swimYards: "swimYards", bikeMiles: "bikeMiles", longRunMiles: "runMiles" };
function raiseToStartingPoint(row, racePlan) {
  if (!["build", "recovery"].includes(row.kind)) return;
  if (row.change && ["easy", "easeRun"].includes(row.change.kind)) return;
  for (const [numberName, baselineName] of Object.entries(STARTING_POINT_FLOORS)) {
    const floor = racePlan.baseline?.[baselineName] ?? 0;
    if (row[numberName] < floor) { row[numberName] = floor; row.isRaisedToStart = true; }
  }
}


// ============================================================
// Sessions: a week's numbers turned into sessions (grouped the way the plan usually spreads them over the week)
// ============================================================

// A session is one swim, ride, run or strength block:
// { sport: "swim"|"bike"|"run"|"strength"|"race", style, yards, miles, minutes, reps, repYards, repMinutes, isOptional, upTo }
function buildSwimIntervals(row, racePlan) {
  if (row.noIntervals) {
    // Steady swim in place of intervals: the main set plus warm-up and cool-down, at least 3/4 of your usual swim.
    const yards = Math.max(row.swimReps * row.swimRepYards + 500, roundTo((racePlan.baseline?.swimYards ?? 0) * 0.75, 100));
    return { sport: "swim", style: "steady", yards, isStandIn: true };
  }
  return { sport: "swim", style: row.isRelaxed ? "relaxed" : "intervals", reps: row.swimReps, repYards: row.swimRepYards };
}

function buildBikeIntervals(row, racePlan) {
  if (row.noIntervals) {
    const minutes = Math.max(roundTo(25 + row.bikeReps * row.bikeRepMinutes, 5), roundTo((racePlan.baseline?.bikeMinutes ?? 0) * 0.75, 5));
    return { sport: "bike", style: "steady", minutes, isStandIn: true };
  }
  return { sport: "bike", style: row.isRelaxed ? "easy" : "intervals", reps: row.bikeReps, repMinutes: row.bikeRepMinutes };
}

// A saved workout of yours riding on a race day, found by name ("KOT Hard", "KOT Easy"). Null if you do not have one.
// Closest name wins: exact name first, then any name with "kot" and the word (hard / easy) in it.
export function findSavedWorkoutByKotName(kotName) {
  const wantedName = kotName.toLowerCase();
  const wantedWord = wantedName.replace("kot", "").trim();
  const savedWorkouts = data.savedWorkouts ?? [];
  return savedWorkouts.find((savedWorkout) => savedWorkout.name.trim().toLowerCase() === wantedName)
    ?? (wantedName.includes("kot") ? savedWorkouts.find((savedWorkout) => { const name = savedWorkout.name.toLowerCase(); return name.includes("kot") && name.includes(wantedWord); }) : null)
    ?? null;
}

function buildSavedWorkoutSession(kotName) {
  const savedWorkout = findSavedWorkoutByKotName(kotName);
  if (!savedWorkout) return null;
  return { sport: "saved", style: "saved", savedWorkoutId: savedWorkout.id, savedWorkoutName: savedWorkout.name, minutes: savedWorkout.targetDurationMinutes ?? null };
}

// The plan has each KOT workout twice a week. A goal for it sets the number instead, from this week up to the goal's date.
// (Without the imported plan the goal's workouts come on their own: listWorkoutGoalItems in plan-goal-screens.js.)
const THERAPY_TIMES_A_WEEK = 2;
function getTherapyTimesInWeek(kotName, row, racePlan) {
  const savedWorkoutId = findSavedWorkoutByKotName(kotName)?.id;
  const goal = savedWorkoutId && (data.goals ?? []).find((each) => each.savedWorkoutId === savedWorkoutId && each.planning && !each.completedDate);
  const weekStart = getWeekStartDate(racePlan, row.weekNumber);
  const isGoalWeek = goal && weekStart <= goal.deadlineDate && addDaysToDate(weekStart, 6) >= getTodayCentralDate();
  return isGoalWeek ? goal.perWeek : THERAPY_TIMES_A_WEEK;
}

// Your saved "Strength" workout as the D2 session. It always counts as a 1 hr session. Null if you do not have one.
function buildSavedStrengthSession() {
  const savedStrength = buildSavedWorkoutSession("Strength");
  return savedStrength && { ...savedStrength, minutes: 60 };
}

// A week of the race plan is on: it has started, and race day isn't over.
export const isRaceWeekOn = (racePlan = data.racePlan) => Boolean(racePlan) && getTodayCentralDate() <= racePlan.raceDate && getCurrentWeekNumber(racePlan) >= 1;

// How many strength sessions a normal week of the race plan has. 0 while no race week is on.
export function countRaceStrengthSessions(racePlan = data.racePlan) {
  if (!isRaceWeekOn(racePlan)) return 0;
  return buildDaysForWeek(getEffectiveWeeks(racePlan)[0], racePlan).flat().filter((session) => getSessionCategory(session) === "strength").length;
}

// The one long swim, ride or run of each week from this week on (in race week, that leg of the race).
// [{ session, weekNumber, date (the usual day), isDone }]. Empty while no race week is on.
export function listLongSessions(sport, racePlan = data.racePlan) {
  if (!isRaceWeekOn(racePlan)) return [];
  const currentWeekNumber = getCurrentWeekNumber(racePlan);
  const isLongSession = (session) => session.sport === sport && ["long", "race"].includes(session.style);
  return getEffectiveWeeks(racePlan).slice(currentWeekNumber - 1).flatMap((row) => {
    if (row.weekNumber === currentWeekNumber) { // only this week can have something done
      const session = getWeekProgress(currentWeekNumber, racePlan).sessions.find(isLongSession);
      return session ? [{ session, weekNumber: row.weekNumber, date: session.hintDate, isDone: session.isDone }] : [];
    }
    const days = buildDaysForWeek(row, racePlan);
    const dayIndex = days.findIndex((daySessions) => daySessions.some(isLongSession));
    if (dayIndex < 0) return [];
    const date = getDayDates(racePlan, row, getWeekStartDate(racePlan, row.weekNumber), days.length)[dayIndex];
    return [{ session: days[dayIndex].find(isLongSession), weekNumber: row.weekNumber, date, isDone: false }];
  });
}

function buildStrengthSession(racePlan) {
  const plannedExercises = STRENGTH_EXERCISES.map(({ isKneeLoading, ...exercise }) => exercise);
  const hurtSwaps = listHurtSwaps(plannedExercises); // something sore: kinder moves until it's better
  const exercises = plannedExercises.map((exercise, index) => (hurtSwaps[index] ? { ...exercise, exercise_name: hurtSwaps[index].to } : exercise));
  return { sport: "strength", style: "strength", minutes: 60, exercises };
}

// Race week: short and easy, then race day.
function buildRaceWeekDays(racePlan) {
  const race = RACE_TYPES[racePlan.raceType];
  return [
    [{ sport: "swim", style: "relaxed", yards: 400 }],
    [{ sport: "bike", style: "easy", minutes: 20 }],
    [{ sport: "run", style: "shakeout", miles: 1, isOptional: true }],
    [
      { sport: "swim", style: "race", yards: race.swimYards },
      { sport: "bike", style: "race", miles: race.bikeMiles },
      { sport: "run", style: "race", miles: race.runMiles },
    ],
  ];
}

// Which sessions go on which day, for 3 to 6 training days a week.
// 5 days is the imported plan's own layout.
export function buildDaysForWeek(row, racePlan = data.racePlan) {
  if (row.kind === "race") return buildRaceWeekDays(racePlan);
  const swimIntervals = buildSwimIntervals(row, racePlan);
  const bikeIntervals = buildBikeIntervals(row, racePlan);
  const easyRun = row.easyRunMiles > 0 ? { sport: "run", style: "easy", miles: row.easyRunMiles } : null;
  const continuousSwim = { sport: "swim", style: "long", yards: row.swimYards };
  const longBike = { sport: "bike", style: "long", miles: row.bikeMiles };
  const brickRun = row.brickMinutes > 0 ? { sport: "run", style: "brick", minutes: row.brickMinutes, upTo: row.upTo?.brickMinutes } : null;
  const longRun = { sport: "run", style: "long", miles: row.longRunMiles, upTo: row.upTo?.longRunMiles };
  const strength = buildStrengthSession(racePlan);
  // D2 short easy run: 1 mi when the long run is 3, climbing to 3 mi when the long run is 6 (your own pick).
  const shortRun = { sport: "run", style: "short", miles: roundTo(Math.min(3, Math.max(1, 1 + (row.longRunMiles - 3) * 2 / 3)), 0.5) };
  const daysPerWeek = getRaceDaysPerWeek(racePlan);

  // The imported plan: swim + bike intervals share a day, strength is its own day, the long swim and
  // long bike each get their own day, and the brick run is dropped (never all three events on one day).
  if (racePlan.source === "imported") {
    // The KOT sessions go last on their day, so the earlier sessions keep their numbers.
    const timesLeft = { "KOT Hard": getTherapyTimesInWeek("KOT Hard", row, racePlan), "KOT Easy": getTherapyTimesInWeek("KOT Easy", row, racePlan) };
    const buildTherapySession = (kotName) => (timesLeft[kotName]-- > 0 ? buildSavedWorkoutSession(kotName) : null);
    const days = [
      [swimIntervals, bikeIntervals, buildTherapySession("KOT Hard")],
      [buildSavedStrengthSession() ?? strength, shortRun],
      [continuousSwim, buildTherapySession("KOT Hard")],
      [longBike, buildTherapySession("KOT Easy")],
      [longRun, buildTherapySession("KOT Easy")],
    ];
    // More than twice a week: the rest goes on the strength day first, then around the week.
    for (const kotName of Object.keys(timesLeft)) {
      for (let dayIndex = 1; timesLeft[kotName] > 0; dayIndex += 1) days[dayIndex % days.length].push(buildTherapySession(kotName));
    }
    return days.map((daySessions) => daySessions.filter(Boolean)).filter((daySessions) => daySessions.length > 0);
  }

  const layouts = {
    3: [[continuousSwim], [longBike, brickRun], [longRun]],
    4: [[swimIntervals], [bikeIntervals, easyRun], [continuousSwim, longBike, brickRun], [longRun]],
    5: [[swimIntervals], [bikeIntervals], [easyRun, strength], [continuousSwim, longBike, brickRun], [longRun]],
    6: [[swimIntervals], [bikeIntervals], [easyRun, strength], [continuousSwim, longBike, brickRun], [longRun], [{ sport: "swim", style: "easy", yards: roundTo(row.swimYards * 0.6, 100) }]],
  };
  return (layouts[daysPerWeek] ?? layouts[5]).map((daySessions) => daySessions.filter(Boolean));
}

// "8 × 50 yd", "12 mi", "5–10 min", "1,640 yd".
export function describeSessionAmount(session) {
  if (session.sport === "saved") return session.savedWorkoutName;
  const formatNumber = (value) => Number(value).toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (session.reps && session.repYards) return `${session.reps} × ${toShownSwimRep(session.repYards)} ${getSwimUnit()}`;
  if (session.reps && session.repMinutes) return `${session.reps} × ${session.repMinutes} min`;
  const upToText = (value) => (session.upTo ? `–${formatNumber(session.upTo)}` : "") + "";
  if (session.yards) return formatSwim(session.yards);
  if (session.miles) return `${formatNumber(session.miles)}${upToText()} mi`;
  if (session.minutes) return `${formatNumber(session.minutes)}${upToText()} min`;
  return "";
}

// Turns a session into the log sheet's fields.
export function buildSessionLogDetails(session) {
  if (session.sport === "saved") return structuredClone(data.savedWorkouts.find((savedWorkout) => savedWorkout.id === session.savedWorkoutId)?.targetDetails ?? {});
  if (session.sport === "strength") return { exercise_sets: session.exercises.map((exercise) => ({ ...exercise })) };
  if (session.sport === "swim") {
    const totalYards = session.yards ?? toStoredSwim(session.reps * toShownSwimRep(session.repYards));
    return { yards: totalYards, stroke: "Freestyle" };
  }
  return { distance_miles: session.miles ?? null };
}

// "Swim intervals", "Long swim", "Short run", "Strength", or the saved workout's name.
export function describeSessionName(session) {
  if (session.sport === "saved") return session.savedWorkoutName;
  const sportNames = { swim: "swim", bike: "ride", run: "run", strength: "Strength" };
  if (session.sport === "strength") return "Strength";
  if (session.style === "intervals") return `${session.sport === "bike" ? "Bike" : "Swim"} intervals`;
  if (session.style === "race") return `Race ${sportNames[session.sport]}`;
  const styleNames = { steady: "Steady", long: "Long", easy: "Easy", brick: "Brick", short: "Short", relaxed: "Easy", shakeout: "Shakeout" };
  return `${styleNames[session.style] ?? ""} ${sportNames[session.sport]}`.trim();
}

export function getActivityTypeIdForSport(sport) {
  return sport === "strength" ? "lift" : sport;
}


// ============================================================
// Where you are: week number and the usual weekday for each group of sessions
// ============================================================

// The usual weekdays (1 = Monday), only a hint. The long sessions land on the weekend.
const DEFAULT_RACE_WEEKDAYS = { 3: [3, 6, 7], 4: [2, 4, 6, 7], 5: [2, 3, 5, 6, 7], 6: [1, 2, 3, 5, 6, 7] };

const IMPORTED_RACE_WEEKDAYS = [2, 3, 5, 6, 7];

export function getRaceDaysPerWeek(racePlan = data.racePlan) {
  return racePlan.source === "imported" ? 5 : racePlan.daysPerWeek;
}

export function getDefaultRaceWeekdays(daysPerWeek) {
  return DEFAULT_RACE_WEEKDAYS[daysPerWeek] ?? DEFAULT_RACE_WEEKDAYS[5];
}

// Your own picks, if they still fit the number of days a week.
export function getRaceWeekdays(racePlan = data.racePlan) {
  const daysPerWeek = getRaceDaysPerWeek(racePlan);
  if (racePlan.dayWeekdays?.length === daysPerWeek) return [...racePlan.dayWeekdays].sort();
  // Imported plan: Tue swim + bike intervals, Wed strength, Fri long swim, Sat long bike, Sun long run.
  return racePlan.source === "imported" ? IMPORTED_RACE_WEEKDAYS : getDefaultRaceWeekdays(daysPerWeek);
}

function getDayOfWeek(centralDate) {
  const sundayIsZero = new Date(`${centralDate}T12:00:00Z`).getUTCDay();
  return sundayIsZero === 0 ? 7 : sundayIsZero;
}

// The date of each day in a week. Race week counts back from race day (easy swim, ride, shakeout, race).
function getDayDates(racePlan, row, weekStart, dayCount) {
  if (row.kind === "race") {
    const daysBeforeRace = [5, 3, 1, 0].slice(-dayCount);
    return daysBeforeRace.map((daysBefore) => {
      const date = addDaysToDate(racePlan.raceDate, -daysBefore);
      return date < weekStart ? weekStart : date;
    });
  }
  return getRaceWeekdays(racePlan).slice(0, dayCount)
    .map((weekday) => addDaysToDate(weekStart, (weekday - getDayOfWeek(weekStart) + 7) % 7));
}

export function getWeekStartDate(racePlan, weekNumber) {
  return addDaysToDate(racePlan.startDate, (weekNumber - 1) * 7);
}

// 1 = the first week. 0 = not started yet. Past the last week = the race is over.
export function getCurrentWeekNumber(racePlan = data.racePlan, todayDate = getTodayCentralDate()) {
  const daysIn = countDaysBetween(racePlan.startDate, todayDate);
  return daysIn < 0 ? 0 : Math.floor(daysIn / 7) + 1;
}


// ============================================================
// This week's sessions: one checklist for the week, done in any order, on any day
// ============================================================
//
// Like a grocery list instead of a timetable: the week holds a list of sessions (two swims, two rides,
// a long run, strength...). Whatever you log that week checks off a session of the same kind, on
// whatever day you did it. The weekday a session usually goes on is only a soft hint ("usually Tue"):
// nothing is ever late, early or missed because of the day you did it.

// The kind a session or workout belongs to. Saved KOT workouts are their own kind (matched only by the
// saved workout itself); your saved "Strength" workout counts as strength.
const SESSION_CATEGORY_ORDER = ["swim", "bike", "run", "strength", "saved"];

function getSessionCategory(session) {
  if (session.sport !== "saved") return session.sport;
  return session.savedWorkoutId && session.savedWorkoutId === findSavedWorkoutByKotName("Strength")?.id ? "strength" : "saved";
}

const isMobilityWorkout = (workout) => /mobility/i.test(data.savedWorkouts.find((savedWorkout) => savedWorkout.id === workout.savedWorkoutId)?.name ?? "");

function getSportOfWorkout(workout) {
  // Your KOT workouts are their own sessions, not strength sessions, so they never fill a strength slot.
  if (workout.savedWorkoutId && ["KOT Hard", "KOT Easy"].some((kotName) => findSavedWorkoutByKotName(kotName)?.id === workout.savedWorkoutId)) return null;
  if (isMobilityWorkout(workout)) return null; // stretching isn't the strength session
  if (workout.activityTypeId === "lift") return "strength";
  return ["swim", "bike", "run"].includes(workout.activityTypeId) ? workout.activityTypeId : null;
}

// About how many minutes a session or a logged workout is, so a 2,000 yd swim checks off the long swim and not the intervals.
function estimateSessionMinutes(session) {
  if (session.reps && session.repYards) return session.reps * session.repYards / 40 + 15;
  if (session.reps && session.repMinutes) return session.reps * session.repMinutes + 25;
  if (session.minutes) return session.minutes;
  if (session.yards) return session.yards / 40;
  if (session.miles) return session.miles * (session.sport === "bike" ? 4 : 11);
  return null;
}

function estimateWorkoutMinutes(workout) {
  if (workout.durationMinutes) return workout.durationMinutes;
  const details = workout.details ?? {};
  if (workout.activityTypeId === "swim" && getSwimYards(details)) return getSwimYards(details) / 40;
  if (details.distance_miles) return details.distance_miles * (workout.activityTypeId === "bike" ? 4 : 11);
  return null;
}

// "1.2" style keys from the plan's own layout (day 1, session 2). Older logs saved { dayNumber, sessionIndex }.
function getSessionKeyOfTag(tag) {
  return tag.sessionKey ?? `${tag.dayNumber}.${tag.sessionIndex}`;
}

function doesWorkoutFitSession(workout, session) {
  if (session.savedWorkoutId && workout.savedWorkoutId === session.savedWorkoutId) return true;
  return session.category !== "saved" && getSportOfWorkout(workout) === session.category;
}

// The week's sessions with what checked each one off. A log from the checklist goes to its own session;
// a saved workout goes to its own session; anything else goes to the open session of its kind that is
// closest in size (first in the list when it's a tie). Nothing is stored, so editing or deleting a log
// simply re-checks the list.
export function getWeekProgress(weekNumber, racePlan = data.racePlan) {
  const weeks = getEffectiveWeeks(racePlan);
  const row = weeks[weekNumber - 1];
  if (!row) return null;
  const days = buildDaysForWeek(row, racePlan);
  const weekStart = getWeekStartDate(racePlan, weekNumber);
  const weekEnd = addDaysToDate(weekStart, 6);
  const workoutsThisWeek = data.workouts
    .filter((workout) => { const date = getCentralDate(workout.performedAt); return date >= weekStart && date <= weekEnd; })
    .sort((first, second) => first.performedAt.localeCompare(second.performedAt));
  const hintDates = getDayDates(racePlan, row, weekStart, days.length);
  const isRaceWeek = row.kind === "race";
  const layout = racePlan.weekLayouts?.[weekNumber]; // this week spread out again (coach.js): other usual days, some sessions optional

  const sessions = days.flatMap((daySessions, dayIndex) => daySessions.map((session, sessionIndex) => ({
    ...session,
    key: `${dayIndex + 1}.${sessionIndex}`,
    category: getSessionCategory(session),
    hintDate: layout?.hintDates[`${dayIndex + 1}.${sessionIndex}`] ?? hintDates[dayIndex],
    isOptional: Boolean(session.isOptional || layout?.optionalKeys.includes(`${dayIndex + 1}.${sessionIndex}`)),
    isRaceDay: isRaceWeek && dayIndex === days.length - 1,
    workout: null,
  })));
  const openSessions = () => sessions.filter((session) => !session.workout);
  const unmatchedWorkouts = new Set(workoutsThisWeek);

  for (const workout of workoutsThisWeek) {
    const tag = workout.raceSession;
    if (tag?.weekNumber !== weekNumber) continue;
    const session = openSessions().find((eachSession) => eachSession.key === getSessionKeyOfTag(tag));
    if (session && doesWorkoutFitSession(workout, session)) { session.workout = workout; unmatchedWorkouts.delete(workout); }
  }
  for (const workout of [...unmatchedWorkouts]) {
    if (!workout.savedWorkoutId) continue;
    const session = openSessions().find((eachSession) => eachSession.savedWorkoutId === workout.savedWorkoutId);
    if (session) { session.workout = workout; unmatchedWorkouts.delete(workout); }
  }
  for (const workout of [...unmatchedWorkouts]) {
    const candidates = openSessions().filter((session) => doesWorkoutFitSession(workout, session));
    if (candidates.length === 0) continue;
    const workoutMinutes = estimateWorkoutMinutes(workout);
    const sizeGap = (session) => {
      const sessionMinutes = estimateSessionMinutes(session);
      return workoutMinutes && sessionMinutes ? Math.abs(Math.log(workoutMinutes / sessionMinutes)) : 0;
    };
    const bestSession = candidates.reduce((best, session) => (sizeGap(session) < sizeGap(best) - 0.01 ? session : best));
    bestSession.workout = workout;
    unmatchedWorkouts.delete(workout);
  }
  for (const session of sessions) session.isDone = Boolean(session.workout);

  const requiredSessions = sessions.filter((session) => !session.isOptional);
  const categories = SESSION_CATEGORY_ORDER.map((category) => {
    const categorySessions = requiredSessions.filter((session) => session.category === category);
    return { id: category, total: categorySessions.length, done: categorySessions.filter((session) => session.isDone).length };
  }).filter((category) => category.total > 0);

  return {
    weekNumber, row, weekStart, weekEnd, sessions, categories, workoutsThisWeek,
    doneSessionCount: requiredSessions.filter((session) => session.isDone).length,
    requiredSessionCount: requiredSessions.length,
  };
}

// Points a logged workout at another session of the same kind (the ⇄ on a checked session).
// If that session was already checked, the two logs trade places.
export function moveWorkoutToNextSession(weekNumber, sessionKey) {
  const weekProgress = getWeekProgress(weekNumber);
  const fromSession = weekProgress?.sessions.find((session) => session.key === sessionKey);
  if (!fromSession?.workout) return;
  const others = getOtherSessionsOfKind(weekProgress, fromSession);
  const toSession = others[0];
  if (!toSession) return;
  if (toSession.workout) toSession.workout.raceSession = { weekNumber, sessionKey: fromSession.key };
  fromSession.workout.raceSession = { weekNumber, sessionKey: toSession.key };
  saveData();
}

// The sessions a checked session's log could move to: same kind, a different session (not a copy of the same one).
export function getOtherSessionsOfKind(weekProgress, fromSession) {
  const startIndex = weekProgress.sessions.indexOf(fromSession);
  const inOrderAfter = [...weekProgress.sessions.slice(startIndex + 1), ...weekProgress.sessions.slice(0, startIndex)];
  return inOrderAfter.filter((session) => session.category === fromSession.category && session.key !== fromSession.key
    && (session.style !== fromSession.style || describeSessionAmount(session) !== describeSessionAmount(fromSession))
    && (!fromSession.workout.savedWorkoutId || doesWorkoutFitSession(fromSession.workout, session))
    && (!session.workout || doesWorkoutFitSession(session.workout, fromSession)));
}

// On track / Ahead / Behind for one week, from how much of the list is checked, never from which day.
// A finished week: all done = on track. This week: ahead when well ahead of the days gone by,
// behind only when more is left than three sessions a day could still cover.
export function getWeekPace(weekProgress, todayDate = getTodayCentralDate()) {
  const share = weekProgress.requiredSessionCount ? weekProgress.doneSessionCount / weekProgress.requiredSessionCount : 1;
  if (todayDate > weekProgress.weekEnd) return share >= 0.99 ? "on" : share >= 0.6 ? "behind" : "missed";
  const daysLeft = countDaysBetween(todayDate, weekProgress.weekEnd) + 1;
  const sessionsLeft = weekProgress.requiredSessionCount - weekProgress.doneSessionCount;
  if (sessionsLeft > daysLeft * 3) return "behind";
  const shareOfWeekGone = countDaysBetween(weekProgress.weekStart, todayDate) / 7;
  return share >= 0.99 || share >= shareOfWeekGone + 0.25 ? "ahead" : "on";
}

// The open sessions whose usual weekday is this date (a soft hint for colors on Today's strip), or null.
export function getRaceHintOnDate(centralDate, racePlan = data.racePlan) {
  if (!racePlan || centralDate < racePlan.startDate) return null;
  const weekProgress = getWeekProgress(getCurrentWeekNumber(racePlan, centralDate), racePlan);
  const sessions = weekProgress?.sessions.filter((session) => session.hintDate === centralDate && !session.isDone) ?? [];
  return sessions.length ? { sessions, isRaceDay: sessions.some((session) => session.isRaceDay) } : null;
}

// The whole plan: how much of the planned training in finished weeks got done (last 3 weeks count most).
export function getOverallPace(racePlan = data.racePlan) {
  const currentWeekNumber = getCurrentWeekNumber(racePlan);
  const finishedWeekNumbers = [];
  for (let weekNumber = Math.max(currentWeekNumber - 3, 1); weekNumber < currentWeekNumber; weekNumber += 1) finishedWeekNumbers.push(weekNumber);
  if (finishedWeekNumbers.length === 0) {
    const thisWeek = currentWeekNumber >= 1 ? getWeekProgress(currentWeekNumber, racePlan) : null;
    return thisWeek ? getWeekPace(thisWeek) : "on";
  }
  const shares = finishedWeekNumbers.map((weekNumber) => {
    const weekProgress = getWeekProgress(weekNumber, racePlan);
    return weekProgress ? weekProgress.doneSessionCount / weekProgress.requiredSessionCount : 1;
  });
  const averageShare = shares.reduce((sum, share) => sum + share, 0) / shares.length;
  const thisWeek = getWeekProgress(currentWeekNumber, racePlan);
  if (averageShare >= 0.99 && thisWeek && getWeekPace(thisWeek) === "ahead") return "ahead";
  return averageShare >= 0.8 ? "on" : "behind";
}


// ============================================================
// After a week ends: check it against the plan's rules and change next week if needed
// ============================================================

function readChecks(workouts) {
  const checks = workouts.map((workout) => workout.raceCheck).filter(Boolean);
  return {
    poorRecoveryCount: checks.filter((check) => check.recovery === "poor").length,
  };
}

// The biggest swim, ride and run of a week, in plan units.
function measureWeekBests(workouts) {
  const bests = { swimYards: 0, bikeMiles: 0, longRunMiles: 0 };
  for (const workout of workouts) {
    const details = workout.details ?? {};
    if (workout.activityTypeId === "swim") bests.swimYards = Math.max(bests.swimYards, getSwimYards(details));
    if (workout.activityTypeId === "bike") bests.bikeMiles = Math.max(bests.bikeMiles, details.distance_miles ?? 0);
    if (workout.activityTypeId === "run") bests.longRunMiles = Math.max(bests.longRunMiles, details.distance_miles ?? 0);
  }
  return bests;
}

// One rule decides, in this order (the plan's own order of importance):
// too little done or poor recovery > long sessions well short.
export function decideChangeForFinishedWeek(weekProgress, nextRow) {
  if (!weekProgress || !nextRow || nextRow.kind === "race") return null;
  const checks = readChecks(weekProgress.workoutsThisWeek);
  const weekNumber = weekProgress.weekNumber;
  const nextIsPlannedEasier = nextRow.kind === "recovery" || nextRow.kind === "taper";

  const shareDone = weekProgress.doneSessionCount / weekProgress.requiredSessionCount;
  if (!nextIsPlannedEasier && (shareDone < 0.6 || checks.poorRecoveryCount >= 2)) {
    const why = shareDone < 0.6 ? `${weekProgress.doneSessionCount} of ${weekProgress.requiredSessionCount} sessions done` : "Recovery was poor";
    return { kind: "repeat", reason: `${why} in week ${weekNumber}: repeating it instead of adding more.` };
  }
  if (!nextIsPlannedEasier && shareDone >= 0.6) {
    const bests = measureWeekBests(weekProgress.workoutsThisWeek);
    const plannedRow = weekProgress.row;
    const shortNumbers = ["swimYards", "bikeMiles", "longRunMiles"].filter((numberName) => bests[numberName] > 0 && bests[numberName] < plannedRow[numberName] * 0.75);
    if (shortNumbers.length) {
      const referenceNumbers = Object.fromEntries(shortNumbers.map((numberName) => [numberName, bests[numberName]]));
      if (referenceNumbers.longRunMiles) referenceNumbers.easyRunMiles = Math.min(plannedRow.easyRunMiles, referenceNumbers.longRunMiles);
      const sportNames = { swimYards: "swim", bikeMiles: "ride", longRunMiles: "run" };
      return { kind: "rebase", referenceNumbers, reason: `Longest ${shortNumbers.map((numberName) => sportNames[numberName]).join(" & ")} came in short: next week builds from what you did.` };
    }
  }
  return null;
}

// Runs once per finished week (at start-up and after each log). Saves a change with its reason.
export function reviewFinishedWeeks() {
  const racePlan = data.racePlan;
  if (!racePlan) return;
  racePlan.reviewedWeekNumbers ??= [];
  racePlan.changes ??= [];
  const currentWeekNumber = getCurrentWeekNumber(racePlan);
  let changed = false;
  for (let weekNumber = 1; weekNumber < currentWeekNumber; weekNumber += 1) {
    if (racePlan.reviewedWeekNumbers.includes(weekNumber)) continue;
    racePlan.reviewedWeekNumbers.push(weekNumber);
    changed = true;
    // Only the week just before the current one can still shape what's ahead.
    if (weekNumber !== currentWeekNumber - 1) continue;
    const decision = decideChangeForFinishedWeek(getWeekProgress(weekNumber, racePlan), getEffectiveWeeks(racePlan)[weekNumber]);
    if (decision) racePlan.changes.push({ id: newId(), weekNumber: weekNumber + 1, createdDate: getTodayCentralDate(), isUndone: false, ...decision });
  }
  if (changed) saveData();
}


// ============================================================
// Projected finish: "if you raced today", from your recent logs (or your starting point)
// ============================================================

function getRecentWorkouts(activityTypeId, todayDate) {
  return data.workouts.filter((workout) => workout.activityTypeId === activityTypeId && workout.durationMinutes
    && countDaysBetween(getCentralDate(workout.performedAt), todayDate) <= 28);
}

// Swim intervals are timed with the rests in, so their time says nothing about how fast you swim.
function isSwimIntervalsWorkout(workout, racePlan) {
  const weekNumber = getCurrentWeekNumber(racePlan, getCentralDate(workout.performedAt));
  const session = weekNumber >= 1 && getWeekProgress(weekNumber, racePlan)?.sessions.find((eachSession) => eachSession.workout?.id === workout.id);
  return session ? session.sport === "swim" && session.style === "intervals" : false;
}

// Minutes per 100 yd, mph, minutes per mile: your best in the last 4 weeks (interval days with
// long rests would make a middle value look slow), else the starting point you entered.
export function getCurrentSpeeds(racePlan = data.racePlan, todayDate = getTodayCentralDate()) {
  const baseline = racePlan.baseline;
  const swimPaces = getRecentWorkouts("swim", todayDate).filter((workout) => getSwimYards(workout.details) >= 400 && !isSwimIntervalsWorkout(workout, racePlan))
    .map((workout) => workout.durationMinutes / (getSwimYards(workout.details) / 100));
  const bikeSpeeds = getRecentWorkouts("bike", todayDate).filter((workout) => workout.details?.distance_miles >= 5 && workout.durationMinutes >= 15)
    .map((workout) => workout.details.distance_miles / (workout.durationMinutes / 60));
  const runPaces = getRecentWorkouts("run", todayDate).filter((workout) => workout.details?.distance_miles >= 1)
    .map((workout) => workout.durationMinutes / workout.details.distance_miles);
  const bestOf = (values, isLowerBetter) => (values.length ? (isLowerBetter ? Math.min(...values) : Math.max(...values)) : null);
  return {
    swimMinutesPer100Yards: bestOf(swimPaces, true) ?? baseline.swimMinutes / (baseline.swimYards / 100),
    bikeMph: bestOf(bikeSpeeds, false) ?? baseline.bikeMiles / (baseline.bikeMinutes / 60),
    runMinutesPerMile: bestOf(runPaces, true) ?? baseline.runMinutesPerMile ?? 12,
    isRunPaceGuessed: runPaces.length === 0 && !baseline.runMinutesPerMile,
  };
}

// Goal splits from the goal time, using typical race shares.
export function getGoalSplits(raceType, goalMinutes) {
  const shares = GOAL_SPLIT_SHARES[raceType];
  return {
    swim: goalMinutes * shares.swim, transitions: goalMinutes * shares.transitions,
    bike: goalMinutes * shares.bike, run: goalMinutes * shares.run,
  };
}

// The race at today's speeds. The run gets 5% slower for coming off the bike.
// warnings: each leg where the goal needs a big jump (over 15%) from today.
export function projectFinish(racePlan = data.racePlan, todayDate = getTodayCentralDate()) {
  const race = RACE_TYPES[racePlan.raceType];
  const speeds = getCurrentSpeeds(racePlan, todayDate);
  const splits = {
    swim: speeds.swimMinutesPer100Yards * race.swimYards / 100,
    transitions: race.transitionMinutes,
    bike: race.bikeMiles / speeds.bikeMph * 60,
    run: speeds.runMinutesPerMile * 1.05 * race.runMiles,
  };
  const totalMinutes = splits.swim + splits.transitions + splits.bike + splits.run;
  if (!racePlan.goalMinutes) return { splits, totalMinutes, speeds, goalSplits: null, needed: null, warnings: [], isStretch: false };

  const goalSplits = getGoalSplits(racePlan.raceType, racePlan.goalMinutes);
  const needed = {
    swim: goalSplits.swim / (race.swimYards / 100),   // min per 100 yd
    bike: race.bikeMiles / (goalSplits.bike / 60),    // mph
    run: goalSplits.run / race.runMiles / 1.05,       // min per mile on fresh legs
  };
  const warnings = [];
  if (splits.swim > goalSplits.swim * 1.15) warnings.push({ sport: "swim", now: speeds.swimMinutesPer100Yards, needed: needed.swim });
  if (splits.bike > goalSplits.bike * 1.15) warnings.push({ sport: "bike", now: speeds.bikeMph, needed: needed.bike });
  if (splits.run > goalSplits.run * 1.15) warnings.push({ sport: "run", now: speeds.runMinutesPerMile, needed: needed.run });

  // Honest check: about 1% faster a week of steady training, at most 15% over the whole plan.
  const weeksLeft = Math.max(countPlanWeeks(getMondayOfDate(todayDate), racePlan.raceDate) - 1, 0);
  const realisticGain = Math.min(weeksLeft * 0.01, 0.15);
  const isStretch = totalMinutes * (1 - realisticGain) > racePlan.goalMinutes;
  return { splits, totalMinutes, speeds, goalSplits, needed, warnings, isStretch };
}


// ============================================================
// Session goal times: a gentle target for the long swim, long ride and runs (never intervals)
// ============================================================

// Endurance sessions only. Intervals, steady stand-ins, strength, shakeouts and race day get none.
export function hasSessionGoal(session) {
  return (session.sport === "swim" && session.style === "long")
    || (session.sport === "bike" && session.style === "long")
    || (session.sport === "run" && ["easy", "long", "brick", "short"].includes(session.style));
}

// ---------- The long swim's time: from your starting pace to your goal pace, a little faster every week ----------

// The pace to reach, in minutes per 100 yd: your own timed swim goal ("1 mi in 35:00") if you plan toward one of
// about race length, else the swim leg of the race goal. Null when the goal is just to finish.
function getSwimGoalPace(racePlan) {
  const race = RACE_TYPES[racePlan.raceType];
  const timedSwimGoal = (data.goals ?? [])
    .filter((goal) => goal.activityTypeId === "swim" && goal.planning && (goal.kind === "faster" || isDistanceUnderTime(goal)))
    .map((goal) => (goal.kind === "faster" ? goal : makeBestTimeGoal(goal)))
    .find((goal) => goal.distanceMiles * YARDS_PER_MILE >= race.swimYards * 0.6);
  if (timedSwimGoal) return timedSwimGoal.target / (timedSwimGoal.distanceMiles * YARDS_PER_MILE / 100);
  return racePlan.goalMinutes ? getGoalSplits(racePlan.raceType, racePlan.goalMinutes).swim / (race.swimYards / 100) : null;
}

// One week's long swim pace, in minutes per 100 yd. Like stairs with even steps: the first step is the starting
// point you entered ("Where you are now" on the race setup sheet), the last is the goal pace in the last week
// before race week. Swim a long one faster than its step and the rest of the stairs start from there.
export function getLongSwimPace(weekNumber, racePlan = data.racePlan, todayDate = getTodayCentralDate()) {
  const { swimMinutes, swimYards } = racePlan.baseline;
  const goalPace = getSwimGoalPace(racePlan);
  const lastWeekNumber = getEffectiveWeeks(racePlan).length - 1;
  let stepWeekNumber = racePlan.swimStartWeekNumber ?? 1;
  let stepPace = swimMinutes / (swimYards / 100);
  const getPaceInWeek = (eachWeekNumber) => {
    const weeksOn = Math.max(eachWeekNumber - stepWeekNumber, 0);
    if (goalPace === null) return stepPace * Math.pow(0.995, weeksOn); // just finishing: barely faster each week
    const shareOfTheWay = Math.min(weeksOn / Math.max(lastWeekNumber - stepWeekNumber, 1), 1);
    return stepPace + Math.min(goalPace - stepPace, 0) * shareOfTheWay;
  };

  const lastLoggedWeekNumber = Math.min(weekNumber - 1, getCurrentWeekNumber(racePlan, todayDate), lastWeekNumber);
  for (let eachWeekNumber = stepWeekNumber; eachWeekNumber <= lastLoggedWeekNumber; eachWeekNumber += 1) {
    const longSwim = getWeekProgress(eachWeekNumber, racePlan).sessions.find((session) => session.sport === "swim" && session.style === "long");
    const loggedYards = getSwimYards(longSwim?.workout?.details ?? {});
    if (!longSwim?.workout?.durationMinutes || loggedYards < longSwim.yards * 0.75) continue; // a short one is no measure of the long pace
    const loggedPace = longSwim.workout.durationMinutes / (loggedYards / 100);
    if (loggedPace < getPaceInWeek(eachWeekNumber)) { stepPace = loggedPace; stepWeekNumber = eachWeekNumber; }
  }
  return getPaceInWeek(weekNumber);
}

// Bike speed climbs a little each week toward race-goal pace: just enough to reach it by
// the last climbing week, never more than 1% a week (0.5% when the goal is just to finish).
// Runs never get a faster target from the calendar (the plan's rule): their window comes only
// from runs you've logged, so it moves when you do.
function getWeeklyGain(racePlan, sport, nowPace, goalPace, weeksToPeak) {
  if (sport === "run") return 0;
  if (!racePlan.goalMinutes) return 0.005;
  if (nowPace <= goalPace) return 0;
  const neededPerWeek = 1 - Math.pow(goalPace / nowPace, 1 / Math.max(weeksToPeak, 1));
  return Math.min(neededPerWeek, 0.01);
}

// The latest swim / ride / run you logged in the last 4 weeks with a time, as minutes per unit
// (per 100 yd for swims, per mile for rides and runs).
function findLatestPacedWorkout(sport, todayDate) {
  const unitsOf = (workout) => sport === "swim" ? getSwimYards(workout.details) / 100 : workout.details?.distance_miles ?? 0;
  const minimumUnits = { swim: 4, bike: 5, run: 1 }[sport];
  const workout = data.workouts
    .filter((eachWorkout) => eachWorkout.activityTypeId === sport && eachWorkout.durationMinutes && unitsOf(eachWorkout) >= minimumUnits
      && !(sport === "swim" && isSwimIntervalsWorkout(eachWorkout, data.racePlan))
      && countDaysBetween(getCentralDate(eachWorkout.performedAt), todayDate) <= 28)
    .sort((first, second) => second.performedAt.localeCompare(first.performedAt))[0];
  return workout ? { workout, minutesPerUnit: workout.durationMinutes / unitsOf(workout) } : null;
}

// A long swim has one time to aim for (targetMinutes); rides and runs have a window.
// { targetMinutes, lowMinutesPerUnit, highMinutesPerUnit, lowMinutes, highMinutes, unitsInSession, reason, state, comparedPace, isLogged }
// state: "ahead" | "on" | "behind" | "fast" (a run quicker than easy), from the session's own
// logged workout if there is one, else from your latest one of that sport.
export function getSessionGoal(session, weekNumber, loggedWorkout = null, racePlan = data.racePlan, todayDate = getTodayCentralDate()) {
  if (!hasSessionGoal(session)) return null;
  const race = RACE_TYPES[racePlan.raceType];
  const speeds = getCurrentSpeeds(racePlan, todayDate);
  const weeks = getEffectiveWeeks(racePlan);
  const peakWeekNumber = Math.max(weeks.filter((row) => row.kind === "build").map((row) => row.weekNumber).pop() ?? weeks.length, 1);
  const currentWeekNumber = Math.max(getCurrentWeekNumber(racePlan, todayDate), 1);
  const weeksAhead = Math.max(Math.min(weekNumber, peakWeekNumber) - currentWeekNumber, 0);
  const goalSplits = racePlan.goalMinutes ? getGoalSplits(racePlan.raceType, racePlan.goalMinutes) : null;

  let centerMinutesPerUnit;
  let windowShare;
  let reason;
  if (session.sport === "swim") {
    centerMinutesPerUnit = getLongSwimPace(weekNumber, racePlan, todayDate);
    windowShare = 0.05;
    const isGettingFaster = getLongSwimPace(weeks.length - 1, racePlan, todayDate) < centerMinutesPerUnit - 0.001;
    reason = isGettingFaster ? "A little faster every week until race week." : "Steady, comfortable pace";
  } else if (session.sport === "bike") {
    const nowMinutesPerMile = 60 / speeds.bikeMph;
    const goalMinutesPerMile = goalSplits ? goalSplits.bike / race.bikeMiles : nowMinutesPerMile;
    const gain = getWeeklyGain(racePlan, "bike", nowMinutesPerMile, goalMinutesPerMile, peakWeekNumber - currentWeekNumber);
    centerMinutesPerUnit = nowMinutesPerMile * Math.pow(1 - gain, weeksAhead) / 0.92; // long ride: conversational, ~92% of race speed
    windowShare = 0.06;
    reason = gain > 0 && goalSplits ? `+${(gain * 100).toFixed(1)}%/wk toward ${(race.bikeMiles / (goalSplits.bike / 60)).toFixed(1)} mph` : "Conversational, don't chase speed";
  } else {
    // Easy, long and brick runs: a conversational window from your own runs. No speed push.
    centerMinutesPerUnit = speeds.runMinutesPerMile + 0.5;
    windowShare = 0.5 / centerMinutesPerUnit; // ±30 s a mile
    reason = speeds.isRunPaceGuessed ? "Easy pace · log a run to set it" : "Easy pace from your runs";
  }
  const lowMinutesPerUnit = centerMinutesPerUnit * (1 - windowShare);
  const highMinutesPerUnit = centerMinutesPerUnit * (1 + windowShare);

  const unitsInSession = session.sport === "swim" ? session.yards / 100 : session.miles ?? null;
  const goal = {
    lowMinutesPerUnit, highMinutesPerUnit, unitsInSession, reason,
    targetMinutesPerUnit: session.sport === "swim" ? centerMinutesPerUnit : null,
    targetMinutes: session.sport === "swim" ? centerMinutesPerUnit * unitsInSession : null,
    lowMinutes: unitsInSession ? lowMinutesPerUnit * unitsInSession : null,
    highMinutes: unitsInSession ? highMinutesPerUnit * unitsInSession : null,
    state: null, comparedPace: null, isLogged: false,
  };

  // Compare: this session's own log, else your latest of that sport.
  let compared = null;
  if (loggedWorkout?.durationMinutes) {
    const units = session.sport === "swim" ? getSwimYards(loggedWorkout.details) / 100 : loggedWorkout.details?.distance_miles ?? 0;
    if (units > 0) compared = { minutesPerUnit: loggedWorkout.durationMinutes / units };
    goal.isLogged = true;
  }
  compared ??= findLatestPacedWorkout(session.sport, todayDate);
  if (compared) {
    goal.comparedPace = compared.minutesPerUnit;
    if (compared.minutesPerUnit > highMinutesPerUnit) goal.state = "behind";
    else if (compared.minutesPerUnit < lowMinutesPerUnit) goal.state = session.sport === "run" ? "fast" : "ahead";
    else goal.state = "on";
  }
  return goal;
}

// The race legs with exact miles and goal times (or today's times when the goal is just to finish).
// Transitions split 60 / 40 between T1 and T2, like the imported plan's 3:00 and 2:00.
export function getRaceLegs(racePlan = data.racePlan) {
  const race = RACE_TYPES[racePlan.raceType];
  const times = racePlan.goalMinutes ? getGoalSplits(racePlan.raceType, racePlan.goalMinutes) : projectFinish(racePlan).splits;
  return [
    { id: "swim", miles: race.swimYards / 1760, minutes: times.swim },
    { id: "t1", miles: null, minutes: times.transitions * 0.6 },
    { id: "bike", miles: race.bikeMiles, minutes: times.bike },
    { id: "t2", miles: null, minutes: times.transitions * 0.4 },
    { id: "run", miles: race.runMiles, minutes: times.run },
  ];
}


// ============================================================
// Saving the race plan
// ============================================================

export function makeRacePlanDraft(source = "imported") {
  const startDate = getMondayOfDate(addDaysToDate(getTodayCentralDate(), 1));
  return {
    source: "built", raceType: "olympic", startDate, raceDate: addDaysToDate(startDate, 7 * 16 - 1),
    baseline: { swimYards: 1000, swimMinutes: 30, bikeMiles: 10, bikeMinutes: 50, runMiles: 2, runMinutesPerMile: null },
    goalMinutes: null, daysPerWeek: 5,
  };
}

// Saving keeps past reviews and changes when the plan's shape didn't change.
export function saveRacePlan(draft) {
  const previous = data.racePlan;
  const isSameShape = previous && previous.source === draft.source && previous.startDate === draft.startDate && previous.raceDate === draft.raceDate
    && previous.raceType === draft.raceType && previous.daysPerWeek === draft.daysPerWeek;
  data.racePlan = {
    ...draft,
    changes: isSameShape ? previous.changes ?? [] : [],
    weekLayouts: isSameShape ? previous.weekLayouts ?? {} : {},
    reviewedWeekNumbers: isSameShape ? previous.reviewedWeekNumbers ?? [] : [],
    createdDate: previous?.createdDate ?? getTodayCentralDate(),
  };
  // A new swim starting point counts from this week on, not from the plan's first week.
  const isSameSwimStart = isSameShape && previous.baseline.swimYards === draft.baseline.swimYards && previous.baseline.swimMinutes === draft.baseline.swimMinutes;
  if (!isSameSwimStart) data.racePlan.swimStartWeekNumber = Math.max(getCurrentWeekNumber(data.racePlan), 1);
  // Weeks that ended before the plan was set up aren't judged.
  const currentWeekNumber = getCurrentWeekNumber(data.racePlan);
  if (!isSameShape) for (let weekNumber = 1; weekNumber < currentWeekNumber; weekNumber += 1) data.racePlan.reviewedWeekNumbers.push(weekNumber);
  saveData();
}

// An older saved "imported" plan has no weeks stored yet: fetch the plan file once, keep its weeks inside the plan, and
// keep the newest version note. Phones with no imported plan never fetch it. If the fetch fails, the generic planner fills in until next open.
export async function storeImportedPlanWeeksOnce() {
  const racePlan = data.racePlan;
  if (racePlan?.source !== "imported" || racePlan.importedWeekRows) return;
  try {
    const importedFile = await import("./imported-plan.js");
    racePlan.importedWeekRows = structuredClone(importedFile.IMPORTED_WEEK_ROWS);
    if ((racePlan.importVersion ?? 1) < importedFile.IMPORTED_PLAN_VERSION) {
      racePlan.importVersion = importedFile.IMPORTED_PLAN_VERSION;
      racePlan.dayWeekdays = [...IMPORTED_RACE_WEEKDAYS];
    }
    saveData();
  } catch { /* offline or file gone: try again next open */ }
}

// Titus's own plan came with his best mile of the year (45 min) as its starting point. His first week back starts at
// a 50 min mile (Dec 23, 2026). Runs once, so a starting point he sets later stays.
export function startImportedSwimAtFiftyMinuteMileOnce() {
  const racePlan = data.racePlan;
  if (racePlan?.source !== "imported" || racePlan.isSwimStartUpdated) return;
  const { swimYards, swimMinutes } = racePlan.baseline;
  racePlan.baseline.swimMinutes = Math.max(swimMinutes, Math.round(50 * swimYards / YARDS_PER_MILE));
  racePlan.isSwimStartUpdated = true;
  saveData();
}
