// The Agent's tools for saved workouts, the plan, plan goals and settings. Same shape as chat-tools.js:
// "help" is what the model reads, "run" does the work and returns a short sentence (or throws what went wrong).
import { data, saveData, newId, rememberExerciseNames, addCustomActivityType } from "./store.js";
import { getMondayOfThisCentralWeek } from "./dates.js";
import { ensurePlan, isPlanEmpty, isListPlan, getListIds, setListIds } from "./plan-schedule.js";
import { moveToTrash, restoreFromTrash } from "./trash.js";
import { cleanSupersets } from "./supersets.js";
import { estimateMinutes, readDraft } from "./workout-draft.js";
import { findFreeWorkoutName, swapExerciseForToday } from "./app.js";
import { getGoalSubjectName, formatGoalValue, getGoalUnitLabel } from "./goals.js";
import { isInRacePlan, acceptPendingChange, skipPendingChange, setNextValueByHand, undoLatestChange, getLatestChange } from "./plan-progression.js";
import { setMyWeeklyGoal, isMeOutThisWeek, toggleMeOutThisWeek } from "./crew-screens.js";
import { MOVES } from "./figures.js";
import { applyLook } from "./settings-screens.js";
import { positiveNumber, sameText, tidyExerciseName, cleanExercise, cleanExercises, buildDetails, findSavedWorkoutByName, findGoalById, readActivityType, readWeekday, getWeekdayName } from "./chat-tool-helpers.js";

const NUMBER_RULES = "Never guess weights: use one they gave or logged before, or null.";

// Adds a saved workout from the model's description. Its time is worked out from the sets when none was given.
function addSavedWorkout(action) {
  const activityType = readActivityType(action.type ?? "lift");
  const wantedName = String(action.name ?? "").trim();
  if (!activityType || !wantedName) throw new Error("I need a name and a type to build that workout.");
  const targetDetails = buildDetails(action, activityType);
  if (activityType.fields.includes("exercise_sets") && !targetDetails.exercise_sets.length) throw new Error(`"${wantedName}" had no exercises.`);
  rememberExerciseNames((targetDetails.exercise_sets ?? []).map((set) => set.exercise_name));
  const savedWorkout = {
    id: newId(), name: findFreeWorkoutName(wantedName), activityTypeId: activityType.id,
    targetDurationMinutes: positiveNumber(action.minutes) ?? estimateMinutes(readDraft({ activityTypeId: activityType.id, details: targetDetails }).exercises), targetDetails,
  };
  data.savedWorkouts.push(savedWorkout);
  return savedWorkout;
}

// The day maps an edit has to touch: one week's own version, or the repeating week (plus this week's version when it has one).
function getDayMapsToChange(isOnlyThisWeek) {
  const plan = ensurePlan();
  const thisMonday = getMondayOfThisCentralWeek();
  if (isOnlyThisWeek && !plan.weekVersions?.[thisMonday]) plan.weekVersions = { ...plan.weekVersions, [thisMonday]: structuredClone(plan.days) };
  const thisWeek = plan.weekVersions?.[thisMonday];
  return isOnlyThisWeek ? [thisWeek] : [plan.days, thisWeek].filter(Boolean);
}
const readDayIds = (days, dayOfWeek) => [].concat(days[dayOfWeek] ?? []);
function writeDayIds(days, dayOfWeek, savedWorkoutIds) {
  if (savedWorkoutIds.length) days[dayOfWeek] = savedWorkoutIds; else delete days[dayOfWeek];
}
const describeWeek = (isOnlyThisWeek) => (isOnlyThisWeek ? " (just this week)" : "");

// Runs editOne on every place an exercise sits in saved workouts (or in one workout). Returns the workouts it touched.
function editExerciseEverywhere(exerciseName, workoutName, editOne) {
  const savedWorkouts = workoutName ? [findSavedWorkoutByName(workoutName)] : data.savedWorkouts;
  const touched = savedWorkouts.filter((savedWorkout) => (savedWorkout.targetDetails?.exercise_sets ?? []).some((set) => sameText(set.exercise_name, exerciseName)));
  if (!touched.length) throw new Error(`I can't find ${exerciseName}${workoutName ? ` in "${workoutName}"` : " in your saved workouts"}.`);
  for (const savedWorkout of touched) {
    const newSets = savedWorkout.targetDetails.exercise_sets.flatMap((set) => (sameText(set.exercise_name, exerciseName) ? editOne(set) : [set]));
    if (!newSets.length) throw new Error(`That's the only exercise in "${savedWorkout.name}". Delete the workout instead.`);
    savedWorkout.targetDetails = { ...savedWorkout.targetDetails, exercise_sets: cleanSupersets(newSets) };
  }
  return touched;
}

export function buildPlanTools() {
  return {
    create_workout: {
      help: `{"do":"create_workout","name":"short name","type":"lift","minutes":45,"exercises":[{"exercise_name":"","sets":4,"reps":5,"weight_lbs":null,"rest_seconds":90,"seconds_per_set":null,"superset":null,"note":""}]}
  Builds a saved workout, kept under Plan > Workouts (not logged). Lift plans: 4 to 7 exercises. Strength (not size): heavy compound lifts, 3 to 5 sets of 3 to 6 reps, 120 to 180 s rest. Size (hypertrophy): 3 to 4 sets of 8 to 12, 60 to 90 s rest. ${NUMBER_RULES} seconds_per_set is for holds like planks and stretches (then no reps). Exercises done back to back (a superset) go next to each other with the same letter in "superset", like "a". Cardio types can use miles or yards as the target.`,
      run(action) {
        const savedWorkout = addSavedWorkout(action);
        saveData();
        const exerciseCount = savedWorkout.targetDetails.exercise_sets?.length;
        return `Built "${savedWorkout.name}"${exerciseCount ? ` (${exerciseCount} exercises)` : ""}`;
      },
    },

    create_plan: {
      help: `{"do":"create_plan","layout":"week|list","workouts":[{"name":"Push","type":"lift","weekdays":["monday"],"exercises":[...as in create_workout]},{"name":"an existing saved workout","weekdays":["friday"]}]}
  Builds a whole plan in one go (a 4 day push/pull/legs, a 5K plan) and puts it on the week, replacing the current weekly plan. Workouts without exercises, miles or yards must already be saved. layout list = any order, any day, no weekdays. Leave rest between days that train the same muscles, and keep to what the person remembers and dislikes. Not for the race plan.`,
      run(action) {
        const described = (Array.isArray(action.workouts) ? action.workouts : []).slice(0, 10);
        if (!described.length) throw new Error("That plan had no workouts.");
        const isNew = (each) => each.exercises?.length || positiveNumber(each.miles) || positiveNumber(each.yards) || !data.savedWorkouts.some((saved) => sameText(saved.name, each.name));
        const planned = described.map((each) => ({ savedWorkout: isNew(each) ? addSavedWorkout(each) : findSavedWorkoutByName(each.name), weekdays: action.layout === "list" ? [] : [].concat(each.weekdays ?? []).map(readWeekday) }));
        const isList = action.layout === "list" || planned.every(({ weekdays }) => !weekdays.length);
        const autoAdjust = data.plan?.autoAdjust;
        if (!isPlanEmpty()) moveToTrash("plan"); // the old plan waits in Recently deleted
        data.plan = null;
        const plan = ensurePlan();
        if (autoAdjust !== undefined) plan.autoAdjust = autoAdjust;
        plan.layout = isList ? "list" : "week";
        if (isList) setListIds(planned.map(({ savedWorkout }) => savedWorkout.id));
        else for (const { savedWorkout, weekdays } of planned) for (const dayOfWeek of weekdays) (plan.days[dayOfWeek] ??= []).push(savedWorkout.id);
        saveData();
        if (isList) return `New plan, any order: ${planned.map(({ savedWorkout }) => savedWorkout.name).join(", ")}`;
        return `New plan: ${Object.keys(plan.days).map((dayOfWeek) => `${getWeekdayName(dayOfWeek).slice(0, 3)} ${plan.days[dayOfWeek].map((id) => data.savedWorkouts.find((saved) => saved.id === id).name).join(" + ")}`).join(", ")}`;
      },
    },

    edit_exercise: {
      help: `{"do":"edit_exercise","exercise":"Bench press","workout":"saved workout name, or leave out for all of them","sets":5,"reps":5,"weight_lbs":185,"rest_seconds":120,"seconds_per_set":null,"swap_to":"other exercise name","remove":false}
  Change one exercise in saved workouts ("make bench 5x5", "swap squats for leg press for good"). Leave out what stays.`,
      run(action) {
        const exerciseName = tidyExerciseName(action.exercise);
        const newName = action.swap_to ? tidyExerciseName(action.swap_to) : null;
        const changes = Object.fromEntries(["sets", "reps", "weight_lbs", "rest_seconds", "seconds_per_set"].filter((field) => positiveNumber(action[field])).map((field) => [field, positiveNumber(action[field])]));
        if (!action.remove && !newName && !Object.keys(changes).length) throw new Error("What should change about it?");
        const touched = editExerciseEverywhere(exerciseName, action.workout, (set) => {
          if (action.remove) return [];
          const { set_list: setList, ...plainSet } = set;
          if (changes.reps) delete plainSet.seconds_per_set;
          return [{ ...plainSet, ...(newName && { exercise_name: newName, weight_lbs: null }), ...changes, ...(changes.seconds_per_set && { reps: null }) }];
        });
        if (newName) rememberExerciseNames([newName]);
        saveData();
        const where = touched.length === 1 ? `in "${touched[0].name}"` : `in ${touched.length} workouts`;
        if (action.remove) return `Took ${exerciseName} out ${where}`;
        const setsText = changes.sets && changes.reps ? `${changes.sets} × ${changes.reps}` : "";
        return newName ? `${newName} instead of ${exerciseName} ${where}` : `${exerciseName}${setsText ? ` is ${setsText}` : " updated"} ${where}`;
      },
    },

    add_exercise: {
      help: `{"do":"add_exercise","workout":"saved workout name","exercise":{"exercise_name":"","sets":3,"reps":10,"weight_lbs":null,"rest_seconds":60},"after":"exercise name, or leave out for the end"}`,
      run(action) {
        const savedWorkout = findSavedWorkoutByName(action.workout);
        const exercise = cleanExercise(action.exercise ?? {});
        if (!exercise.exercise_name || !savedWorkout.targetDetails?.exercise_sets) throw new Error("I can't add an exercise there.");
        const exerciseSets = [...savedWorkout.targetDetails.exercise_sets];
        const afterIndex = exerciseSets.findIndex((set) => sameText(set.exercise_name, action.after));
        exerciseSets.splice(afterIndex < 0 ? exerciseSets.length : afterIndex + 1, 0, exercise);
        savedWorkout.targetDetails = { ...savedWorkout.targetDetails, exercise_sets: cleanSupersets(exerciseSets) };
        rememberExerciseNames([exercise.exercise_name]);
        saveData();
        return `Added ${exercise.exercise_name} to "${savedWorkout.name}"`;
      },
    },

    edit_saved_workout: {
      help: `{"do":"edit_saved_workout","name":"existing name","new_name":"","minutes":45,"miles":4,"yards":1500,"exercises":[...all exercises, replaces the list]}  Change a saved workout. Leave out what stays. For one exercise use edit_exercise.`,
      run(action) {
        const savedWorkout = findSavedWorkoutByName(action.name);
        if (action.new_name) savedWorkout.name = findFreeWorkoutName(String(action.new_name).trim());
        if (positiveNumber(action.minutes)) savedWorkout.targetDurationMinutes = positiveNumber(action.minutes);
        if (positiveNumber(action.miles)) savedWorkout.targetDetails = { ...savedWorkout.targetDetails, distance_miles: positiveNumber(action.miles) };
        if (positiveNumber(action.yards)) savedWorkout.targetDetails = { ...savedWorkout.targetDetails, yards: positiveNumber(action.yards), laps: null };
        if (Array.isArray(action.exercises)) {
          const exerciseSets = cleanExercises(action.exercises);
          if (!exerciseSets.length) throw new Error("That would leave the workout empty.");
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

    swap_today: {
      help: `{"do":"swap_today","exercise":"Back squat","to":"Leg press"}  Trades an exercise for today only. The saved workout stays as it is.`,
      run(action) {
        const exerciseName = tidyExerciseName(action.exercise);
        const newName = tidyExerciseName(action.to);
        if (!newName) throw new Error("Swap it for what?");
        if (!swapExerciseForToday(exerciseName, newName)) throw new Error(`I can't find ${exerciseName} in your saved workouts.`);
        return `Today: ${newName} instead of ${exerciseName}`;
      },
    },

    set_favorite: {
      help: `{"do":"set_favorite","exercise":"library exercise name","on":true}  Stars an exercise (or takes the star off).`,
      run(action) {
        const move = MOVES.find(({ name }) => sameText(name, action.exercise));
        if (!move) throw new Error(`"${action.exercise}" isn't in the exercise library.`);
        const otherIds = (data.favoriteMoveIds ?? []).filter((moveId) => moveId !== move.id);
        data.favoriteMoveIds = action.on === false ? otherIds : [...otherIds, move.id];
        saveData();
        return action.on === false ? `${move.name} is no longer a favorite` : `${move.name} is a favorite`;
      },
    },

    set_plan_day: {
      help: `{"do":"set_plan_day","weekday":"monday..sunday","workouts":["saved workout names in order"],"only_this_week":false}  Sets what the weekly Plan holds on that weekday ([] clears the day). Saved workouts must already exist. Turns the plan into a week grid.`,
      run(action) {
        const dayOfWeek = readWeekday(action.weekday);
        const savedWorkouts = (action.workouts ?? []).map(findSavedWorkoutByName);
        ensurePlan().layout = "week";
        for (const days of getDayMapsToChange(Boolean(action.only_this_week))) writeDayIds(days, dayOfWeek, savedWorkouts.map((each) => each.id));
        saveData();
        return `${getWeekdayName(dayOfWeek)}${describeWeek(action.only_this_week)}: ${savedWorkouts.map((each) => each.name).join(", ") || "rest"}`;
      },
    },

    move_planned: {
      help: `{"do":"move_planned","workout":"saved workout name","from":"thursday","to":"friday","only_this_week":true}  Moves a workout to another day of the weekly plan. only_this_week true when they mean this week's one; leave it out to move it for good. Race plan sessions use set_race_days instead.`,
      run(action) {
        const savedWorkout = findSavedWorkoutByName(action.workout);
        if (isListPlan()) throw new Error("Your plan is a list, so any day already works.");
        const toDay = readWeekday(action.to);
        let didMove = false;
        for (const days of getDayMapsToChange(Boolean(action.only_this_week))) {
          const fromDay = action.from ? readWeekday(action.from) : Number(Object.keys(days).find((dayOfWeek) => readDayIds(days, dayOfWeek).includes(savedWorkout.id)));
          const fromIds = readDayIds(days, fromDay);
          const index = fromIds.indexOf(savedWorkout.id);
          if (index < 0) continue;
          fromIds.splice(index, 1);
          writeDayIds(days, fromDay, fromIds);
          writeDayIds(days, toDay, [...readDayIds(days, toDay), savedWorkout.id]);
          didMove = true;
        }
        if (!didMove) throw new Error(`"${savedWorkout.name}" isn't planned${action.from ? ` on ${getWeekdayName(readWeekday(action.from))}` : ""}.`);
        saveData();
        return `Moved ${savedWorkout.name} to ${getWeekdayName(toDay)}${describeWeek(action.only_this_week)}`;
      },
    },

    add_to_plan: {
      help: `{"do":"add_to_plan","workout":"saved workout name","weekdays":["monday"],"only_this_week":false}  Puts a saved workout on more days, next to what is already there (or on the list, for a list plan).`,
      run(action) {
        const savedWorkout = findSavedWorkoutByName(action.workout);
        return putOnPlan(savedWorkout, action.weekdays, Boolean(action.only_this_week));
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

    plan_goal_change: {
      help: `{"do":"plan_goal_change","id":"<goal id>","choice":"accept|skip|set|undo","value":190}  For a goal with a plan: take or skip its waitingChange, set the next session's number yourself (value), or undo its last change.`,
      run(action) {
        const goal = findGoalById(action.id);
        const name = getGoalSubjectName(goal);
        if (!goal.planning) throw new Error("That goal has no plan.");
        if (isInRacePlan(goal)) throw new Error(`${name} follows the race plan's long sessions. Change the race week instead.`);
        if (["accept", "skip"].includes(action.choice) && !goal.planning.pendingChange) throw new Error(`Nothing is waiting on ${name}.`);
        if (action.choice === "accept") acceptPendingChange(goal);
        else if (action.choice === "skip") { skipPendingChange(goal); return `${name}: skipped that change`; }
        else if (action.choice === "undo") { if (!getLatestChange(goal)) throw new Error("There is no change to undo."); undoLatestChange(goal); }
        else if (action.choice === "set" && positiveNumber(action.value)) setNextValueByHand(goal, positiveNumber(action.value));
        else throw new Error("What should happen with that change?");
        return `${name}: next time ${formatGoalValue(goal, goal.planning.nextValue)} ${getGoalUnitLabel(goal)}`;
      },
    },

    set_weekly_goal: {
      help: `{"do":"set_weekly_goal","days":4}  Days to train each week (1 to 7), for the streak.`,
      run(action) {
        const days = Math.round(Number(action.days));
        if (!(days >= 1 && days <= 7)) throw new Error("Pick 1 to 7 days a week.");
        setMyWeeklyGoal(days);
        return `Weekly goal: ${days} ${days === 1 ? "day" : "days"}`;
      },
    },

    set_out_this_week: {
      help: `{"do":"set_out_this_week","out":true}  Sick, traveling or resting this week: the streak is frozen, not broken.`,
      run(action) {
        if (isMeOutThisWeek() !== (action.out !== false)) toggleMeOutThisWeek();
        return action.out === false ? "You're back in this week" : "Marked out this week. Your streak is safe";
      },
    },

    set_setting: {
      help: `{"do":"set_setting","weight_unit":"lb|kg","swim_unit":"yd|m","color":"blue|teal|green|purple|pink|orange|gray","text_percent":100}  App settings. Give only the one to change. text_percent is 90 to 130.`,
      run(action) {
        const changed = [];
        if (["lb", "kg"].includes(action.weight_unit)) { data.settings.weightUnit = action.weight_unit; changed.push(`weights in ${action.weight_unit}`); }
        if (["yd", "m"].includes(action.swim_unit)) { data.settings.swimUnit = action.swim_unit; changed.push(`swims in ${action.swim_unit === "m" ? "meters" : "yards"}`); }
        if (["blue", "teal", "green", "purple", "pink", "orange", "gray"].includes(action.color)) { data.settings.accentId = action.color; changed.push(`${action.color} look`); }
        if (positiveNumber(action.text_percent)) { data.settings.textPercent = Math.min(Math.max(Math.round(action.text_percent / 10) * 10, 90), 130); changed.push(`text at ${data.settings.textPercent}%`); }
        if (!changed.length) throw new Error("I can't change that setting.");
        saveData();
        applyLook();
        return `Settings: ${changed.join(", ")}`;
      },
    },

    add_activity_type: {
      help: `{"do":"add_activity_type","name":"Rowing","tracks_distance":true}  A new kind of activity to log. Its name then works as "type" in the same reply.`,
      run(action) {
        const name = String(action.name ?? "").trim();
        if (!name) throw new Error("What is the activity called?");
        addCustomActivityType(name, Boolean(action.tracks_distance));
        return `Added ${name} to your activities`;
      },
    },

    restore_deleted: {
      help: `{"do":"restore_deleted","id":"<id from recentlyDeleted>"}  Brings back something deleted in the last 30 days.`,
      run(action) {
        const entry = (data.recentlyDeleted ?? []).find((each) => each.id === action.id);
        if (!entry) throw new Error("I can't find that in Recently deleted.");
        restoreFromTrash(entry.id);
        return `Brought back ${entry.name}`;
      },
    },
  };
}

// Also used for mobility work (chat-tools-coach.js).
export function putOnPlan(savedWorkout, weekdays, isOnlyThisWeek = false) {
  ensurePlan();
  if (isListPlan()) {
    if (!getListIds().includes(savedWorkout.id)) setListIds([...getListIds(), savedWorkout.id]);
    saveData();
    return `${savedWorkout.name} is on your list`;
  }
  const dayNumbers = [].concat(weekdays ?? []).map(readWeekday);
  if (!dayNumbers.length) throw new Error("Which weekday?");
  for (const days of getDayMapsToChange(isOnlyThisWeek)) {
    for (const dayOfWeek of dayNumbers) if (!readDayIds(days, dayOfWeek).includes(savedWorkout.id)) writeDayIds(days, dayOfWeek, [...readDayIds(days, dayOfWeek), savedWorkout.id]);
  }
  saveData();
  return `${savedWorkout.name} on ${dayNumbers.map(getWeekdayName).join(", ")}${describeWeek(isOnlyThisWeek)}`;
}
