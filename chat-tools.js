// Everything the Chat agent can do. One entry per tool: "help" is what the model reads, "run" does the
// work with the app's own functions and returns a short sentence (or throws Error("what went wrong")).
// Tools marked needsConfirm talk to the crew server (cannot be undone from here), so the person taps first.
import { data, saveData, newId, findActivityType, rememberExerciseNames } from "./store.js";
import { getTodayCentralDate, getCentralDate, addDaysToDate, countDaysBetween } from "./dates.js";
import { ensurePlan, toggleDateMarkedDone, isDateMarkedDone } from "./plan-schedule.js";
import { moveToTrash } from "./trash.js";
import { applyTodaysSwaps } from "./app.js";
import { applyGoalTargetsToDetails } from "./plan-goal-screens.js";
import { withGoalLifts } from "./strength-goals.js";
import { collectDetails, readDraft } from "./workout-draft.js";
import { GOAL_KINDS, YARDS_PER_MILE, findGoalKind, measureGoalStart, getGoalProgress, getGoalSubjectName, changeWorkoutGoal } from "./goals.js";
import { describeGoalTarget } from "./goal-screens.js";
import { isRampGoal, makeStartingNextValue, stretchPlanToDate, spreadDaysOverWeek, describeTrainingDays } from "./plan-progression.js";
import { makeRacePlanDraft, saveRacePlan, RACE_TYPES } from "./race-plan.js";
import { matchGoalsToRace } from "./race-goals.js";
import { positiveNumber, asDate, sameText, cleanExercises, buildDetails, formatMinutes, findSavedWorkoutByName, findGoalById, readActivityType, readWeekday } from "./chat-tool-helpers.js";
import { buildPlanTools } from "./chat-tools-plan.js";
import { buildCoachTools } from "./chat-tools-coach.js";
import { setWorkoutShared, canShareWorkouts, getSharedWorkoutsFrom, copySharedWorkoutToMine } from "./shared-workouts.js";
import { isCrewServerReady, getMyProfile, saveMyProfile, setSharingDetails, getMyCrews, sendCheer, createCrew, joinCrew, leaveCrew, renameCrew, useGracePass, cleanCrewCode, isValidCrewCode, PROFILE_COLORS } from "./crew.js";

// An open session of a sport on this week's race checklist, or null.
export function findNextOpenRaceSession(sport, getWeekProgress, getCurrentWeekNumber) {
  const racePlan = data.racePlan;
  if (!racePlan) return null;
  const weekNumber = getCurrentWeekNumber(racePlan);
  const weekProgress = weekNumber >= 1 ? getWeekProgress(weekNumber, racePlan) : null;
  const session = weekProgress?.sessions.find((eachSession) => eachSession.category === sport && !eachSession.isDone);
  return session ? { weekNumber, sessionKey: session.key } : null;
}

// "3 days a week" is any 3 days; named weekdays are set days. Null when they said neither.
function readTrainingDays(action) {
  const weekdays = [].concat(action.plan_weekdays ?? []).map(readWeekday);
  if (weekdays.length) return { weekdays: [...new Set(weekdays)].sort(), timesPerWeek: null };
  const timesPerWeek = Math.round(Number(action.plan_days_per_week));
  return timesPerWeek >= 1 && timesPerWeek <= 7 ? { weekdays: spreadDaysOverWeek(timesPerWeek), timesPerWeek } : null;
}

// A goal that has a plan keeps its training days; the ramp starts one step up and the plan stretches to the deadline.
function attachPlanning(goal, trainingDays) {
  goal.planning = { autoAdjust: null, changes: [], missStreak: 0, pendingChange: null, nextValue: null, ...goal.planning, ...trainingDays };
  if (isRampGoal(goal)) { goal.planning.nextValue = makeStartingNextValue(goal); goal.planning.pendingChange = null; }
  stretchPlanToDate(goal.deadlineDate);
}

const readGoalMiles = (action) => positiveNumber(action.miles) ?? (positiveNumber(action.yards) && positiveNumber(action.yards) / YARDS_PER_MILE);

// Where the goal starts: the number they said, else their logged best.
function setGoalStart(goal, saidStart) {
  goal.isStartSetByYou = Boolean(positiveNumber(saidStart));
  goal.startValue = positiveNumber(saidStart) ?? measureGoalStart(goal);
  goal.startValueDate = getTodayCentralDate();
}

// A goal that measures something else from now on, like "swim 1,760 yd" becoming "1 mi in 35:00".
function changeGoalKind(goal, action) {
  const goalKind = findGoalKind(action.kind);
  if (!goalKind) throw new Error("I don't know that kind of goal.");
  if ((goalKind.needs === "exercise") !== Boolean(goal.exerciseName)) throw new Error("That needs a new goal.");
  if (!positiveNumber(action.target)) throw new Error("What number should the goal reach?");
  if (goalKind.id === "faster" && !readGoalMiles(action)) throw new Error("Over what distance?");
  Object.assign(goal, { kind: goalKind.id, scope: goalKind.scopes.includes(goal.scope) ? goal.scope : goalKind.scopes[0], conditions: [], startDate: getTodayCentralDate(), swimUnit: "yd" });
}

export function buildTools({ logWorkout, findNextOpenSession }) {
  return {
    log_workout: {
      help: `{"do":"log_workout","type":"run|bike|swim|lift|basketball|other|<custom type id>","minutes":54.53,"miles":10.2,"yards":1000,"stroke":"Freestyle","activity_name":"for other","note":"","exercises":[{"exercise_name":"","sets":3,"reps":8,"weight_lbs":135}],"saved_workout":"name, if it was one of theirs","skipped":["exercise names"],"felt":4,"hours_ago":0,"race_next":false}
  Log something the person already did. Leave out what they did not say. With saved_workout and no exercises, it is logged as planned (minus skipped). felt is 1 rough to 5 great. hours_ago up to 24 for earlier today or last night. Sets that differ: "set_list":[{"reps":10,"weight_lbs":135},{"reps":8,"weight_lbs":155}] on that exercise instead of sets and reps. race_next true ONLY if they want it checked off on this week's race plan list, for run, bike, swim or lift (any swim/ride/run/lift logged this week counts anyway).`,
      run(action) {
        const savedWorkout = action.saved_workout ? findSavedWorkoutByName(action.saved_workout) : null;
        const activityType = readActivityType(savedWorkout?.activityTypeId ?? action.type);
        if (!activityType) throw new Error(`I don't know the activity "${action.type}".`);
        const details = savedWorkout ? fillFromSavedWorkout(action, savedWorkout, activityType) : buildDetails(action, activityType);
        const minutes = positiveNumber(action.minutes) ?? savedWorkout?.targetDurationMinutes ?? null;
        const skippedNames = Array.isArray(action.skipped) ? action.skipped.map(String) : [];
        const isSkipped = (set) => skippedNames.some((name) => sameText(name, set.exercise_name));
        const skippedExerciseNames = (details.exercise_sets ?? []).filter(isSkipped).map((set) => set.exercise_name);
        if (details.exercise_sets) details.exercise_sets = details.exercise_sets.filter((set) => !isSkipped(set));
        const hoursAgo = Math.min(positiveNumber(action.hours_ago) ?? 0, 24);
        const workout = {
          id: newId(), activityTypeId: activityType.id, performedAt: new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString(), durationMinutes: minutes,
          howItFelt: readFeeling(action.felt), note: action.note ? String(action.note) : null, details, savedWorkoutId: savedWorkout?.id ?? null,
          ...(skippedExerciseNames.length && { skippedExerciseNames }), // a skipped goal lift counts as a miss
        };
        let raceNote = "";
        if (action.race_next) {
          const nextSession = findNextOpenSession(activityType.id === "lift" ? "strength" : activityType.id);
          if (nextSession) { workout.raceSession = nextSession; raceNote = " on this week's race list"; }
          else raceNote = " (nothing of that kind left on this week's race list, so just logged)";
        }
        rememberExerciseNames((details.exercise_sets ?? []).map((set) => set.exercise_name));
        logWorkout(workout);
        const facts = [minutes && formatMinutes(minutes), details.distance_miles && `${details.distance_miles} mi`, details.yards && `${details.yards} yd`].filter(Boolean).join(" · ");
        return `Logged ${savedWorkout?.name ?? activityType.name}${facts ? ` (${facts})` : ""}${skippedExerciseNames.length ? `, skipped ${skippedExerciseNames.join(", ")}` : ""}${raceNote}`;
      },
    },

    edit_workout: {
      help: `{"do":"edit_workout","id":"<id from recentWorkouts>","minutes":45,"miles":3,"yards":1000,"stroke":"","note":"","felt":4,"date":"YYYY-MM-DD","exercises":[...all exercises, replaces the list]}  Fix a logged workout. Leave out what stays.`,
      run(action) {
        const workout = data.workouts.find((each) => each.id === action.id);
        if (!workout) throw new Error("I can't find that workout.");
        const date = action.date ? asDate(action.date) : null;
        if (date > getTodayCentralDate()) throw new Error("That date hasn't happened yet.");
        if (date) {
          const movedTime = new Date(workout.performedAt);
          movedTime.setUTCDate(movedTime.getUTCDate() + countDaysBetween(getCentralDate(workout.performedAt), date));
          workout.performedAt = new Date(Math.min(movedTime.getTime(), Date.now())).toISOString();
        }
        if (positiveNumber(action.minutes)) workout.durationMinutes = positiveNumber(action.minutes);
        if (positiveNumber(action.miles)) workout.details.distance_miles = positiveNumber(action.miles);
        if (positiveNumber(action.yards)) Object.assign(workout.details, { yards: positiveNumber(action.yards), laps: null });
        if (action.stroke) workout.details.stroke = String(action.stroke);
        if (action.note != null) workout.note = String(action.note) || null;
        if (readFeeling(action.felt)) workout.howItFelt = readFeeling(action.felt);
        if (Array.isArray(action.exercises)) workout.details.exercise_sets = cleanExercises(action.exercises);
        saveData();
        return `Updated your ${findActivityType(workout.activityTypeId)?.name ?? "workout"} log`;
      },
    },

    delete_workout: {
      help: `{"do":"delete_workout","id":"<id from recentWorkouts>"}  Removes one logged workout.`,
      run(action) {
        if (!moveToTrash("workout", action.id)) throw new Error("I can't find that workout.");
        return "Deleted that logged workout";
      },
    },

    ...buildPlanTools(),
    ...buildCoachTools(),

    set_plan_auto_adjust: {
      help: `{"do":"set_plan_auto_adjust","on":true}  Turns automatic plan-goal adjusting on or off.`,
      run(action) { ensurePlan().autoAdjust = Boolean(action.on); saveData(); return `Auto-adjust ${action.on ? "on" : "off"}`; },
    },

    mark_day_done: {
      help: `{"do":"mark_day_done","date":"YYYY-MM-DD or today","done":true}  Checks a day off on the Plan (or unchecks it).`,
      run(action) {
        const date = action.date === "today" ? getTodayCentralDate() : asDate(action.date);
        if (!date) throw new Error("Which date?");
        if (isDateMarkedDone(date) !== Boolean(action.done)) toggleDateMarkedDone(date);
        saveData();
        return `${date} ${action.done ? "checked off" : "unchecked"}`;
      },
    },

    add_goal: {
      help: `{"do":"add_goal","kind":"${GOAL_KINDS.map((kind) => kind.id).join("|")}","scope":"one|total|week","exercise_name":"for heavier/reps","activity_type":"run|bike|swim|lift|any|<id>","target":225,"start":185,"miles":3.1,"yards":1760,"per_week":3,"deadline_days":56,"plan_days_per_week":null,"plan_weekdays":null}
  plan_days_per_week (1 to 7) turns it into a "plan toward a goal": the app builds a step-by-step ramp of sessions up to the deadline, and adjusts it from the logs. Any days of the week count. plan_weekdays (["monday","thursday"]) instead, only when they name the days.
  kinds: heavier = max weight (lb), reps = most reps, farther = distance (mi; swim in yd), faster = best time over a fixed distance (target and start in minutes; distance in "miles", or "yards" for a swim), time = longest workout in minutes (more is better), showup = days (per_week target). deadline_days counts from today. start = what they can do now, only when they say it.
  "I can go this far, I want to do it faster" is always kind faster, never farther or time.`,
      run(action) {
        const goalKind = findGoalKind(action.kind);
        if (!goalKind) throw new Error("I don't know that kind of goal.");
        const scope = goalKind.scopes.includes(action.scope) ? action.scope : goalKind.scopes[0];
        const goal = {
          kind: goalKind.id, scope, exerciseName: goalKind.needs === "exercise" ? String(action.exercise_name ?? "").trim() : null,
          activityTypeId: readActivityType(action.activity_type)?.id ?? "any",
          target: positiveNumber(action.target), distanceMiles: readGoalMiles(action) ?? 3.1, perWeek: positiveNumber(action.per_week) ?? 3,
          swimUnit: "yd", deadlineDate: addDaysToDate(getTodayCentralDate(), Math.round(positiveNumber(action.deadline_days) ?? 56)),
          checkpointCount: 3, conditions: [], startDate: getTodayCentralDate(), completedDate: null, id: newId(),
        };
        if (!goal.target) throw new Error("What number should the goal reach?");
        if (goalKind.needs === "exercise" && !goal.exerciseName) throw new Error("Which exercise is the goal for?");
        setGoalStart(goal, action.start);
        goal.celebratedCheckpointCount = getGoalProgress(goal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
        const trainingDays = readTrainingDays(action);
        if (trainingDays) attachPlanning(goal, trainingDays);
        (data.goals ??= []).push(goal);
        saveData();
        return `New goal: ${getGoalSubjectName(goal)}, ${describeGoalTarget(goal)}${goal.planning ? `, planned ${describeTrainingDays(goal.planning)}` : ""}`;
      },
    },

    edit_goal: {
      help: `{"do":"edit_goal","id":"<goal id>","kind":"faster","target":235,"start":205,"deadline_days":70,"miles":3.1,"yards":1760,"per_week":4,"exercise_name":"","plan_days_per_week":3,"plan_weekdays":null}
  Changes a goal (leave out what stays). kind only when what it measures changes, together with a target in the new unit (a swim distance goal that should be about time: kind faster, yards, start and target in minutes). A goal with savedWorkout (physical therapy) only takes per_week and deadline_days; its target follows. A goal that has a plan gets a fresh ramp when its target, deadline or days change. A goal with matchesRaceDay takes its distance, time and date from the race plan; a new one of those here makes it stop following the race.`,
      run(action) {
        const goal = findGoalById(action.id);
        if (goal.savedWorkoutId) {
          const daysAway = positiveNumber(action.deadline_days);
          changeWorkoutGoal(goal, { perWeek: positiveNumber(action.per_week ?? action.plan_days_per_week) ?? goal.perWeek, deadlineDate: daysAway ? addDaysToDate(getTodayCentralDate(), Math.round(daysAway)) : goal.deadlineDate });
          saveData();
          return `Goal is now ${getGoalSubjectName(goal)}, ${goal.perWeek} times a week, ${describeGoalTarget(goal)}`;
        }
        const kindBefore = goal.kind;
        const milesBefore = goal.distanceMiles;
        if (action.kind && action.kind !== goal.kind) changeGoalKind(goal, action);
        const before = JSON.stringify([goal.target, goal.deadlineDate, goal.planning?.weekdays, goal.planning?.timesPerWeek]);
        if (positiveNumber(action.target)) goal.target = positiveNumber(action.target);
        if (positiveNumber(action.deadline_days)) goal.deadlineDate = addDaysToDate(getTodayCentralDate(), Math.round(positiveNumber(action.deadline_days)));
        if (readGoalMiles(action)) goal.distanceMiles = readGoalMiles(action);
        if (positiveNumber(action.per_week)) goal.perWeek = positiveNumber(action.per_week);
        if (action.exercise_name && goal.exerciseName) goal.exerciseName = String(action.exercise_name).trim();
        if (action.kind || action.target || action.deadline_days || readGoalMiles(action)) goal.isMatchingRace = false; // its own numbers from now on
        const trainingDays = readTrainingDays(action);
        if (trainingDays) attachPlanning(goal, trainingDays);
        const isNewSubject = goal.kind !== kindBefore || (goal.kind === "faster" && goal.distanceMiles !== milesBefore);
        if (isNewSubject || positiveNumber(action.start)) setGoalStart(goal, action.start);
        if (isNewSubject) goal.celebratedCheckpointCount = getGoalProgress(goal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
        if (isNewSubject && goal.planning) Object.assign(goal.planning, { changes: [], missStreak: 0 }); // the old steps were about something else
        goal.completedDate = null;
        if (goal.planning && (isNewSubject || positiveNumber(action.start) || JSON.stringify([goal.target, goal.deadlineDate, goal.planning.weekdays, goal.planning.timesPerWeek]) !== before)) attachPlanning(goal);
        saveData();
        return `Goal is now ${getGoalSubjectName(goal)}, ${describeGoalTarget(goal)}`;
      },
    },

    race_check_in: {
      help: `{"do":"race_check_in","recovery":"good|ok|poor"}
  The race plan check-in, saved on the most recent logged workout (so use it after log_workout in the same reply). Leave out what they did not say.`,
      run(action) {
        const latestWorkout = [...data.workouts].sort((first, second) => second.performedAt.localeCompare(first.performedAt))[0];
        if (!latestWorkout) throw new Error("Log a workout first, then I can attach the check-in.");
        const checkChoices = { recovery: ["good", "ok", "poor"] };
        const raceCheck = { ...latestWorkout.raceCheck };
        for (const [key, allowed] of Object.entries(checkChoices)) if (allowed.includes(action[key])) raceCheck[key] = action[key];
        if (!Object.keys(raceCheck).length) throw new Error("What should the check-in say?");
        latestWorkout.raceCheck = raceCheck;
        saveData();
        return `Check-in saved: ${Object.entries(raceCheck).map(([key, value]) => `${key} ${value}`).join(", ")}`;
      },
    },

    delete_goal: {
      help: `{"do":"delete_goal","id":"<goal id>"}`,
      run(action) {
        moveToTrash("goal", findGoalById(action.id).id);
        return "Deleted that goal";
      },
    },

    setup_race_plan: {
      help: `{"do":"setup_race_plan","source":"built","race_type":"sprint|olympic|half","race_date":"YYYY-MM-DD","goal_minutes":null,"days_per_week":5}
  Builds a new race plan. Replaces any current race plan. Only use when asked to set up or change the race plan.`,
      run(action) {
        const draft = makeRacePlanDraft("built");
        {
          if (RACE_TYPES[action.race_type]) draft.raceType = action.race_type;
          const raceDate = asDate(action.race_date);
          if (raceDate) {
            if (countDaysBetween(draft.startDate, raceDate) < 21) throw new Error("The race date has to be at least 3 weeks out.");
            draft.raceDate = raceDate;
          }
          if ([3, 4, 5, 6].includes(Number(action.days_per_week))) draft.daysPerWeek = Number(action.days_per_week);
        }
        if (action.goal_minutes !== undefined) draft.goalMinutes = positiveNumber(action.goal_minutes);
        saveRacePlan(draft);
        matchGoalsToRace();
        return `Race plan set (${RACE_TYPES[draft.raceType].label}, race ${draft.raceDate})`;
      },
    },

    remove_race_plan: {
      help: `{"do":"remove_race_plan"}  Logged workouts stay.`,
      run() { if (!data.racePlan) throw new Error("There is no race plan."); moveToTrash("race-plan"); return "Removed the race plan"; },
    },

    set_sharing: {
      help: `{"do":"set_sharing","full_details":true}  Crew privacy: share full workout details (true) or just "worked out" (false).`,
      run(action) { setSharingDetails(Boolean(action.full_details)); return action.full_details ? "Crew can see workout details" : "Crew only sees 'worked out'"; },
    },

    set_profile: {
      help: `{"do":"set_profile","name":"","color":"#hex from ${PROFILE_COLORS.join(" ")}"}  The name and color friends see.`,
      run(action) {
        const name = String(action.name ?? getMyProfile()?.name ?? "").trim();
        if (!name) throw new Error("What name should I use?");
        saveMyProfile(name, PROFILE_COLORS.includes(action.color) ? action.color : getMyProfile()?.color ?? PROFILE_COLORS[5]);
        return `Profile is now ${name}`;
      },
    },

    // ---- Crew actions go to the server, so they wait for a tap on Do it ----
    create_crew: {
      needsConfirm: true,
      help: `{"do":"create_crew"}  Starts a new crew with a fresh code.`,
      async run() { needCrewReady(); const crew = await createCrew(); return `Made a crew. Code: ${crew.code}`; },
    },
    join_crew: {
      needsConfirm: true,
      help: `{"do":"join_crew","code":"8 letters"}`,
      async run(action) {
        needCrewReady();
        const code = cleanCrewCode(action.code);
        if (!isValidCrewCode(code)) throw new Error("That crew code doesn't look right.");
        const crew = await joinCrew(code);
        if (!crew) throw new Error("No crew has that code.");
        return `Joined crew ${crew.name || code}`;
      },
    },
    leave_crew: {
      needsConfirm: true,
      help: `{"do":"leave_crew","code":"8 letters"}`,
      async run(action) { needCrewReady(); await leaveCrew(cleanCrewCode(action.code)); return "Left the crew"; },
    },
    rename_crew: {
      needsConfirm: true,
      help: `{"do":"rename_crew","code":"8 letters","name":""}`,
      async run(action) { needCrewReady(); await renameCrew(cleanCrewCode(action.code), String(action.name ?? "")); return `Renamed the crew to ${action.name}`; },
    },
    send_cheer: {
      needsConfirm: true,
      help: `{"do":"send_cheer","to":"member name","emoji":"👊|🔥|💪"}  Cheers a crew friend today. 👊 is a nudge for someone who hasn't trained yet, 🔥 and 💪 are for someone who has.`,
      async run(action) {
        needCrewReady();
        const { crew, member } = findCrewMember(action.to);
        await sendCheer(crew.code, member.id, ["👊", "🔥", "💪"].includes(action.emoji) ? action.emoji : "💪", true);
        return `Sent ${member.name} a cheer`;
      },
    },
    share_workout: {
      needsConfirm: true,
      help: `{"do":"share_workout","name":"saved workout name","on":true}  Lets the crew copy a saved workout (or stops sharing it).`,
      async run(action) {
        needCrewReady();
        if (!canShareWorkouts()) throw new Error("Join a crew first.");
        const savedWorkout = findSavedWorkoutByName(action.name);
        await setWorkoutShared(savedWorkout, action.on !== false);
        return action.on === false ? `Stopped sharing "${savedWorkout.name}"` : `Shared "${savedWorkout.name}" with your crew`;
      },
    },
    copy_shared_workout: {
      help: `{"do":"copy_shared_workout","from":"member name","name":"shared workout name"}  Saves a friend's shared workout as the person's own.`,
      run(action) {
        const { crew, member } = findCrewMember(action.from);
        const sharedWorkout = getSharedWorkoutsFrom(crew.code, member.id).map(({ workout }) => workout).find((workout) => sameText(workout.name, action.name));
        if (!sharedWorkout) throw new Error(`${member.name} isn't sharing a workout called "${action.name}".`);
        copySharedWorkoutToMine(sharedWorkout);
        return `Saved ${member.name}'s "${sharedWorkout.name}"`;
      },
    },
    use_grace_pass: {
      needsConfirm: true,
      help: `{"do":"use_grace_pass","code":"8 letters"}  Spends the crew's monthly grace pass.`,
      async run(action) { needCrewReady(); await useGracePass(cleanCrewCode(action.code)); return "Used the grace pass"; },
    },
  };
}

function needCrewReady() {
  if (!isCrewServerReady()) throw new Error("Crews aren't connected on this phone.");
  if (!getMyProfile()) throw new Error("Pick a name and color on the Crew tab first.");
}

function findCrewMember(name) {
  for (const crew of getMyCrews()) {
    const member = (crew.members ?? []).find((each) => each.id !== getMyProfile()?.id && sameText(each.name, name));
    if (member) return { crew, member };
  }
  throw new Error(`I can't find "${name}" in your crew.`);
}

const readFeeling = (felt) => (Number(felt) >= 1 && Number(felt) <= 5 ? Math.round(Number(felt)) : null);

// A saved workout logged by name: its planned numbers (with today's swaps and goal targets), changed where the person said so.
function fillFromSavedWorkout(action, savedWorkout, activityType) {
  const details = applyGoalTargetsToDetails(applyTodaysSwaps(savedWorkout.id, withGoalLifts(savedWorkout).targetDetails), getTodayCentralDate());
  const planned = collectDetails(readDraft({ activityTypeId: activityType.id, details }));
  const { exercise_sets: saidExercises = [], ...said } = buildDetails(action, activityType);
  for (const [field, value] of Object.entries(said)) if (value) planned[field] = value;
  for (const saidExercise of saidExercises) {
    const plannedExercise = planned.exercise_sets.find((set) => sameText(set.exercise_name, saidExercise.exercise_name));
    if (!plannedExercise) { planned.exercise_sets.push(saidExercise); continue; }
    delete plannedExercise.set_list;
    for (const [field, value] of Object.entries(saidExercise)) if (value) plannedExercise[field] = value;
  }
  return planned;
}

export const describeCrewsForModel = () => getMyCrews().map((crew) => ({
  code: crew.code, name: crew.name ?? null,
  friends: (crew.members ?? []).filter((member) => member.id !== getMyProfile()?.id).map((member) => ({
    name: member.name, trainedToday: (member.days ?? []).includes(getTodayCentralDate()),
    sharedWorkouts: getSharedWorkoutsFrom(crew.code, member.id).map(({ workout }) => workout.name),
  })),
}));
