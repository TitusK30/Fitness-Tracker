// Everything the Chat agent can do. One entry per tool: "help" is what the model reads, "run" does the
// work with the app's own functions and returns a short sentence (or throws Error("what went wrong")).
// Tools marked needsConfirm talk to the crew server (cannot be undone from here), so the person taps first.
import { data, saveData, newId, findActivityType, rememberExerciseNames } from "./store.js";
import { getTodayCentralDate, getMondayOfThisCentralWeek, addDaysToDate, countDaysBetween } from "./dates.js";
import { ensurePlan, setListIds, toggleDateMarkedDone, isDateMarkedDone } from "./plan-schedule.js";
import { moveToTrash } from "./trash.js";
import { cleanSupersets } from "./supersets.js";
import { GOAL_KINDS, findGoalKind, measureGoalStart, getGoalProgress } from "./goals.js";
import { isRampGoal, makeStartingNextValue, stretchPlanToDate, spreadDaysOverWeek } from "./plan-progression.js";
import { makeRacePlanDraft, saveRacePlan, RACE_TYPES } from "./race-plan.js";
import { isCrewServerReady, getMyProfile, saveMyProfile, setSharingDetails, getMyCrews, createCrew, joinCrew, leaveCrew, renameCrew, useGracePass, cleanCrewCode, isValidCrewCode, PROFILE_COLORS } from "./crew.js";

const positiveNumber = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);
const asDate = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : null);
const sameText = (first, second) => String(first ?? "").trim().toLowerCase() === String(second ?? "").trim().toLowerCase();
const WEEKDAY_NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

function cleanExercises(exercises) {
  return cleanSupersets((Array.isArray(exercises) ? exercises : [])
    .map((exercise) => ({
      exercise_name: String(exercise.exercise_name ?? "").trim(),
      sets: positiveNumber(exercise.sets), reps: positiveNumber(exercise.reps), weight_lbs: positiveNumber(exercise.weight_lbs),
      exercise_note: null, superset_id: exercise.superset || null,
    }))
    .filter((exercise) => exercise.exercise_name));
}

function buildDetails(action, activityType) {
  const details = {};
  if (activityType.fields.includes("exercise_sets")) details.exercise_sets = cleanExercises(action.exercises);
  if (activityType.fields.includes("distance_miles")) details.distance_miles = positiveNumber(action.miles);
  if (activityType.fields.includes("yards")) { details.yards = positiveNumber(action.yards); details.stroke = action.stroke || null; }
  if (activityType.fields.includes("activity_name")) details.activity_name = String(action.activity_name ?? "").trim();
  return details;
}

function formatMinutes(minutes) {
  const wholeMinutes = Math.floor(minutes);
  const seconds = Math.round((minutes - wholeMinutes) * 60);
  return seconds ? `${wholeMinutes}:${String(seconds).padStart(2, "0")}` : `${wholeMinutes} min`;
}

function findSavedWorkoutByName(name) {
  const savedWorkout = data.savedWorkouts.find((each) => sameText(each.name, name));
  if (!savedWorkout) throw new Error(`I can't find a saved workout called "${name}".`);
  return savedWorkout;
}

function findGoalById(goalId) {
  const goal = (data.goals ?? []).find((each) => each.id === goalId);
  if (!goal) throw new Error("I can't find that goal.");
  return goal;
}

// An open session of a sport on this week's race checklist, or null.
export function findNextOpenRaceSession(sport, getWeekProgress, getCurrentWeekNumber) {
  const racePlan = data.racePlan;
  if (!racePlan) return null;
  const weekNumber = getCurrentWeekNumber(racePlan);
  const weekProgress = weekNumber >= 1 ? getWeekProgress(weekNumber, racePlan) : null;
  const session = weekProgress?.sessions.find((eachSession) => eachSession.category === sport && !eachSession.isDone);
  return session ? { weekNumber, sessionKey: session.key } : null;
}

// A goal that has a plan keeps its training weekdays; the ramp starts one step up and the plan stretches to the deadline.
function attachPlanning(goal, weekdays) {
  goal.planning = { autoAdjust: null, changes: [], missStreak: 0, pendingChange: null, nextValue: null, ...goal.planning, weekdays };
  if (isRampGoal(goal)) { goal.planning.nextValue = makeStartingNextValue(goal); goal.planning.pendingChange = null; }
  stretchPlanToDate(goal.deadlineDate);
}

export function buildTools({ logWorkout, findNextOpenSession }) {
  return {
    log_workout: {
      help: `{"do":"log_workout","type":"run|bike|swim|lift|basketball|other|<custom type id>","minutes":54.53,"miles":10.2,"yards":1000,"stroke":"Freestyle","activity_name":"for other","note":"","exercises":[{"exercise_name":"","sets":3,"reps":8,"weight_lbs":135}],"race_next":false}
  Log something the person already did, as of now. Leave out what they did not say. race_next true ONLY if they want it checked off on this week's race plan list, for run, bike, swim or lift (any swim/ride/run/lift logged this week counts anyway).`,
      run(action) {
        const activityType = findActivityType(action.type);
        if (!activityType) throw new Error(`I don't know the activity "${action.type}".`);
        const details = buildDetails(action, activityType);
        const minutes = positiveNumber(action.minutes);
        const workout = {
          id: newId(), activityTypeId: activityType.id, performedAt: new Date().toISOString(), durationMinutes: minutes,
          howItFelt: null, note: action.note ? String(action.note) : null, details, savedWorkoutId: null,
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
        return `Logged ${activityType.name}${facts ? ` (${facts})` : ""}${raceNote}`;
      },
    },

    delete_workout: {
      help: `{"do":"delete_workout","id":"<id from last workouts>"}  Removes one logged workout.`,
      run(action) {
        if (!moveToTrash("workout", action.id)) throw new Error("I can't find that workout.");
        return "Deleted that logged workout";
      },
    },

    create_workout: {
      help: `{"do":"create_workout","name":"short name","type":"lift","minutes":45,"exercises":[{"exercise_name":"","sets":4,"reps":5,"weight_lbs":null,"superset":null}]}
  Builds a saved workout, kept under Plan > Workouts (not logged). Lift plans: 4 to 7 exercises. Strength (not size): heavy compound lifts, 3 to 5 sets of 3 to 6 reps. Size (hypertrophy): 3 to 4 sets of 8 to 12. Never guess weights, use null. Exercises done back to back (a superset) go next to each other with the same letter in "superset", like "a". Cardio types can use miles or yards as the target.`,
      run(action) {
        const activityType = findActivityType(action.type ?? "lift");
        const name = String(action.name ?? "").trim();
        if (!activityType || !name) throw new Error("I need a name and a type to build that workout.");
        const details = buildDetails(action, activityType);
        if (activityType.id === "lift" && !details.exercise_sets.length) throw new Error("That workout had no exercises.");
        rememberExerciseNames((details.exercise_sets ?? []).map((set) => set.exercise_name));
        data.savedWorkouts.push({ id: newId(), name, activityTypeId: activityType.id, targetDurationMinutes: positiveNumber(action.minutes), targetDetails: details });
        saveData();
        return `Built "${name}", under Plan > Workouts${details.exercise_sets ? ` (${details.exercise_sets.length} exercises)` : ""}`;
      },
    },

    edit_saved_workout: {
      help: `{"do":"edit_saved_workout","name":"existing name","new_name":"","minutes":45,"exercises":[...all exercises, replaces the list]}  Change a saved workout. Leave out what stays.`,
      run(action) {
        const savedWorkout = findSavedWorkoutByName(action.name);
        if (action.new_name) savedWorkout.name = String(action.new_name).trim();
        if (action.minutes) savedWorkout.targetDurationMinutes = positiveNumber(action.minutes);
        if (action.exercises) {
          const exerciseSets = cleanExercises(action.exercises);
          savedWorkout.targetDetails = { ...savedWorkout.targetDetails, exercise_sets: exerciseSets };
          rememberExerciseNames(exerciseSets.map((set) => set.exercise_name));
        }
        saveData();
        return `Updated "${savedWorkout.name}"`;
      },
    },

    delete_saved_workout: {
      help: `{"do":"delete_saved_workout","name":"saved workout name"}  Removes it from the saved workouts and from the plan.`,
      run(action) {
        const savedWorkout = findSavedWorkoutByName(action.name);
        moveToTrash("saved-workout", savedWorkout.id);
        return `Deleted "${savedWorkout.name}"`;
      },
    },

    set_plan_day: {
      help: `{"do":"set_plan_day","weekday":"monday..sunday","workouts":["saved workout names in order"]}  Sets what the weekly Plan holds on that weekday ([] clears the day). Saved workouts must already exist. Turns the plan into a week grid.`,
      run(action) {
        const dayOfWeek = WEEKDAY_NAMES.indexOf(String(action.weekday).toLowerCase()) + 1;
        if (!dayOfWeek) throw new Error("Which weekday?");
        const savedWorkouts = (action.workouts ?? []).map(findSavedWorkoutByName);
        const plan = ensurePlan();
        plan.layout = "week";
        delete plan.weekVersions?.[getMondayOfThisCentralWeek()]; // the repeating week is what they asked to change, so show it
        plan.days[dayOfWeek] = savedWorkouts.map((each) => each.id);
        if (!savedWorkouts.length) delete plan.days[dayOfWeek];
        saveData();
        return `${WEEKDAY_NAMES[dayOfWeek - 1][0].toUpperCase()}${WEEKDAY_NAMES[dayOfWeek - 1].slice(1)}: ${savedWorkouts.map((each) => each.name).join(", ") || "rest"}`;
      },
    },

    set_plan_list: {
      help: `{"do":"set_plan_list","workouts":["saved workout names"]}  Makes the Plan a plain workout list for people who don't want set weekdays: any order, any day, checks start over each Monday. Saved workouts must already exist.`,
      run(action) {
        const savedWorkouts = (action.workouts ?? []).map(findSavedWorkoutByName);
        ensurePlan().layout = "list";
        setListIds(savedWorkouts.map((each) => each.id));
        saveData();
        return `Your list: ${savedWorkouts.map((each) => each.name).join(", ") || "empty"}`;
      },
    },

    clear_plan: {
      help: `{"do":"clear_plan"}  Removes the weekly Plan (saved workouts and logs stay).`,
      run() { moveToTrash("plan"); return "Cleared the weekly plan"; },
    },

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
      help: `{"do":"add_goal","kind":"${GOAL_KINDS.map((kind) => kind.id).join("|")}","scope":"one|total|week","exercise_name":"for heavier/reps","activity_type":"run|bike|swim|lift|any|<id>","target":225,"miles":3.1,"per_week":3,"deadline_days":56,"plan_days_per_week":null}
  plan_days_per_week (1 to 7) turns it into a "plan toward a goal": the app builds a step-by-step ramp of sessions on those weekdays up to the deadline, and adjusts it from the logs.
  kinds: heavier = max weight (lb), reps = most reps, farther = distance (mi; swim in yd), faster = pace over "miles" (target minutes), time = minutes, showup = days (per_week target). deadline_days counts from today.`,
      run(action) {
        const goalKind = findGoalKind(action.kind);
        if (!goalKind) throw new Error("I don't know that kind of goal.");
        const scope = goalKind.scopes.includes(action.scope) ? action.scope : goalKind.scopes[0];
        const goal = {
          kind: goalKind.id, scope, exerciseName: goalKind.needs === "exercise" ? String(action.exercise_name ?? "").trim() : null,
          activityTypeId: findActivityType(action.activity_type) ? action.activity_type : "any",
          target: positiveNumber(action.target), distanceMiles: positiveNumber(action.miles) ?? 3.1, perWeek: positiveNumber(action.per_week) ?? 3,
          swimUnit: "yd", deadlineDate: addDaysToDate(getTodayCentralDate(), Math.round(positiveNumber(action.deadline_days) ?? 56)),
          checkpointCount: 3, conditions: [], startDate: getTodayCentralDate(), completedDate: null, id: newId(),
        };
        if (!goal.target) throw new Error("What number should the goal reach?");
        if (goalKind.needs === "exercise" && !goal.exerciseName) throw new Error("Which exercise is the goal for?");
        goal.startValue = measureGoalStart(goal);
        goal.startValueDate = getTodayCentralDate();
        goal.celebratedCheckpointCount = getGoalProgress(goal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
        const planDays = Math.round(Number(action.plan_days_per_week));
        if (planDays >= 1 && planDays <= 7) attachPlanning(goal, spreadDaysOverWeek(planDays));
        (data.goals ??= []).push(goal);
        saveData();
        return `New ${goalKind.label.toLowerCase()} goal: ${goal.exerciseName || goal.activityTypeId} to ${goal.target}${goal.planning ? `, planned ${planDays}x a week` : ""}`;
      },
    },

    edit_goal: {
      help: `{"do":"edit_goal","id":"<goal id>","target":235,"deadline_days":70,"miles":3.1,"per_week":4,"exercise_name":"","plan_days_per_week":3}
  Changes a goal (leave out what stays). Its kind cannot change: make a new goal for that. A goal that has a plan gets a fresh ramp when its target, deadline or days change.`,
      run(action) {
        const goal = findGoalById(action.id);
        const before = JSON.stringify([goal.target, goal.deadlineDate, goal.planning?.weekdays]);
        if (positiveNumber(action.target)) goal.target = positiveNumber(action.target);
        if (positiveNumber(action.deadline_days)) goal.deadlineDate = addDaysToDate(getTodayCentralDate(), Math.round(positiveNumber(action.deadline_days)));
        if (positiveNumber(action.miles)) goal.distanceMiles = positiveNumber(action.miles);
        if (positiveNumber(action.per_week)) goal.perWeek = positiveNumber(action.per_week);
        if (action.exercise_name && goal.exerciseName) goal.exerciseName = String(action.exercise_name).trim();
        const planDays = Math.round(Number(action.plan_days_per_week));
        if (planDays >= 1 && planDays <= 7) attachPlanning(goal, spreadDaysOverWeek(planDays));
        goal.completedDate = null;
        if (goal.planning && JSON.stringify([goal.target, goal.deadlineDate, goal.planning.weekdays]) !== before) attachPlanning(goal, goal.planning.weekdays);
        saveData();
        return `Updated the ${goal.exerciseName || goal.activityTypeId} goal (target ${goal.target})`;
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

export const describeCrewsForModel = () => getMyCrews().map((crew) => ({ code: crew.code, name: crew.name ?? null }));
