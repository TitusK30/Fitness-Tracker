// The Agent's coaching tools: charts, what it remembers, sore spots, and the race week. Same shape as chat-tools.js.
// The plain-rules thinking behind the race tools is in coach.js.
import { data, saveData } from "./store.js";
import { addDaysToDate } from "./dates.js";
import { makeChart, CHARTS } from "./agent-charts.js";
import { rememberFact, forgetFact, getMemories } from "./agent-memory.js";
import { HURT_AREAS, reportHurt, markHealed, findHurt, describeHurt, makeMobilityWorkout } from "./hurts.js";
import { getThisRaceWeek, planRaceReshuffle, saveRaceWeekLayout } from "./coach.js";
import { addWeekChange, getEffectiveWeeks, describeSessionName, getLatestChange, undoChange } from "./race-plan.js";
import { putOnPlan } from "./chat-tools-plan.js";
import { tidyExerciseName, readWeekday, getWeekdayName } from "./chat-tool-helpers.js";

const AREA_IDS = Object.keys(HURT_AREAS).join("|");
const SPORTS_TO_AVOID = ["swim", "bike", "run", "strength", "any"];

function readArea(area) {
  if (!HURT_AREAS[area]) throw new Error("I don't have moves to swap for that spot.");
  return area;
}

function needRaceWeek() {
  const weekProgress = getThisRaceWeek();
  if (!weekProgress) throw new Error("There is no race week right now.");
  if (weekProgress.row.kind === "race") throw new Error("It's race week. I'm leaving it as it is.");
  return weekProgress;
}

// Eases runs this week, or next week when this is the plan's first (a change needs a week before it).
function easeRaceRuns(reason) {
  const weekProgress = getThisRaceWeek();
  if (!weekProgress || weekProgress.row.kind === "race") return "";
  const weekNumber = Math.max(weekProgress.weekNumber, 2);
  const row = getEffectiveWeeks()[weekNumber - 1];
  if (!["build", "recovery"].includes(row?.kind) || row.change?.kind === "easeRun") return "";
  addWeekChange(weekNumber, "easeRun", reason);
  return weekNumber === weekProgress.weekNumber ? ", easier runs this week" : ", easier runs next week";
}

export function buildCoachTools() {
  return {
    show_chart: {
      help: `{"do":"show_chart","chart":"lift|${Object.keys(CHARTS).join("|")}","exercise":"for lift"}
  Draws one small chart from their logs under your answer. Use it for "why did my bench stall?", "how is my running?", "how was my week?". One chart per answer. Say what it means in words, don't list its numbers.`,
      isReadOnly: true,
      run: (action) => ({ chart: makeChart(action.chart, tidyExerciseName(action.exercise)) }),
    },

    remember: {
      help: `{"do":"remember","text":"No running on Mondays","avoid_sport":"${SPORTS_TO_AVOID.join("|")}","avoid_weekdays":["monday"]}
  Keep a lasting preference or fact they tell you (likes, dislikes, equipment, schedule, how they want to be coached). Short, in their words. avoid_sport and avoid_weekdays only for "not on these days". Not for sore spots (report_hurt) or one-off things.`,
      run(action) {
        const text = String(action.text ?? "").trim().slice(0, 200);
        if (!text) throw new Error("What should I remember?");
        const avoidSport = SPORTS_TO_AVOID.includes(action.avoid_sport) ? action.avoid_sport : null;
        rememberFact({ text, avoidSport, avoidWeekdays: [].concat(action.avoid_weekdays ?? []).map(readWeekday) });
        return `I'll remember: ${text}`;
      },
    },
    forget: {
      help: `{"do":"forget","id":"<id from remembered>"}`,
      run(action) {
        const memory = getMemories().find((each) => each.id === action.id);
        if (!memory) throw new Error("I don't have that one.");
        forgetFact(memory.id);
        return `Forgot: ${memory.text}`;
      },
    },

    report_hurt: {
      help: `{"do":"report_hurt","area":"${AREA_IDS}","side":"left|right","keep":["exercises they still want to do"],"mobility_weekdays":["monday","thursday"],"ease_runs":true}
  When something is sore: from now on the app trades moves that load it for kinder ones (saved workouts stay as they are) until healed. mobility_weekdays also builds a 10 minute mobility workout for it and puts it on those days: pick 2 to 3 days unless they don't want it. ease_runs lightens the race plan's runs, for legs and back. Quads or shin: use knee or ankle. Achilles or foot: ankle. Groin or glute: hip.`,
      run(action) {
        const area = readArea(action.area);
        const hurt = reportHurt(area, ["left", "right"].includes(action.side) ? action.side : null, [].concat(action.keep ?? []).map(String));
        const mobilityDays = [].concat(action.mobility_weekdays ?? []);
        if (mobilityDays.length) putOnPlan(makeMobilityWorkout(area), mobilityDays);
        const easedText = action.ease_runs && HURT_AREAS[area].easesRuns ? easeRaceRuns(`Easier runs for your ${HURT_AREAS[area].label.toLowerCase()}.`) : "";
        return `Going easy on your ${describeHurt(hurt).toLowerCase()}: kinder moves${mobilityDays.length ? ", mobility added" : ""}${easedText}`;
      },
    },
    healed: {
      help: `{"do":"healed","area":"${AREA_IDS}"}  It's better: usual moves come back.`,
      run(action) {
        const hurt = findHurt(readArea(action.area));
        if (!hurt) throw new Error("I wasn't tracking that one.");
        markHealed(hurt.area);
        return `${describeHurt(hurt)} is better: your usual moves are back`;
      },
    },
    add_mobility: {
      help: `{"do":"add_mobility","area":"${AREA_IDS}","weekdays":["tuesday"]}  Builds a short mobility workout for an area and puts it on the plan, when nothing hurts.`,
      run: (action) => putOnPlan(makeMobilityWorkout(readArea(action.area)), action.weekdays),
    },

    reshuffle_race_week: {
      help: `{"do":"reshuffle_race_week"}  Spreads this week's open race sessions over the days left: at most two a day, never all three sports in a day, nothing doubled, their "not on these days" respected. Use it when they fell behind and gave no days of their own. The app writes down why.`,
      run() {
        needRaceWeek();
        const layout = planRaceReshuffle();
        if (!layout) throw new Error("Nothing needs moving. Every open session still has its day.");
        saveRaceWeekLayout(layout);
        return layout.reason;
      },
    },
    set_race_days: {
      help: `{"do":"set_race_days","moves":[{"key":"3.0","weekday":"friday"}],"optional":["1.2"],"reason":"short, why"}  Moves this week's race sessions to days they ask for (keys from racePlan.thisWeek), or makes some optional ("skip Thursday's swim"). Days are only hints: any day counts.`,
      run(action) {
        const weekProgress = needRaceWeek();
        const findSession = (key) => {
          const session = weekProgress.sessions.find((each) => each.key === String(key));
          if (!session) throw new Error("I can't find that session this week.");
          if (session.isDone) throw new Error(`${describeSessionName(session)} is already done.`);
          return session;
        };
        const moves = [].concat(action.moves ?? []).map((move) => ({ session: findSession(move.key), dayOfWeek: readWeekday(move.weekday) }));
        const optionalSessions = [].concat(action.optional ?? []).map(findSession);
        if (!moves.length && !optionalSessions.length) throw new Error("Which session should move?");
        const whatText = [...moves.map(({ session, dayOfWeek }) => `${describeSessionName(session)} to ${getWeekdayName(dayOfWeek)}`), ...optionalSessions.map((session) => `${describeSessionName(session)} is optional`)].join(", ");
        saveRaceWeekLayout({
          weekNumber: weekProgress.weekNumber, reason: String(action.reason ?? "").trim() || `${whatText}.`,
          hintDates: Object.fromEntries(moves.map(({ session, dayOfWeek }) => [session.key, addDaysToDate(weekProgress.weekStart, dayOfWeek - 1)])),
          optionalKeys: optionalSessions.map((session) => session.key),
        });
        return `This week: ${whatText}`;
      },
    },
    change_race_week: {
      help: `{"do":"change_race_week","kind":"easy|repeat|easeRun|holdRun","next_week":false,"reason":"short, why"}  Lightens a race week: easy = everything down 30%, repeat = same as last week, easeRun = lighter runs, holdRun = runs don't grow. Later weeks climb back safely. Not possible for the plan's first week (use next_week true).`,
      run(action) {
        const weekProgress = needRaceWeek();
        if (!["easy", "repeat", "easeRun", "holdRun"].includes(action.kind)) throw new Error("How should that week change?");
        const weekNumber = weekProgress.weekNumber + (action.next_week ? 1 : 0);
        if (weekNumber < 2) throw new Error("The first week can't change, but next week can.");
        if (!["build", "recovery"].includes(getEffectiveWeeks()[weekNumber - 1]?.kind)) throw new Error("That week is already a light one.");
        const labels = { easy: "Easy week", repeat: "Same as last week", easeRun: "Easier runs", holdRun: "Runs stay the same" };
        addWeekChange(weekNumber, action.kind, String(action.reason ?? "").trim() || `${labels[action.kind]}.`);
        return `${action.next_week ? "Next week" : "This week"}: ${labels[action.kind].toLowerCase()}`;
      },
    },
    undo_race_change: {
      help: `{"do":"undo_race_change"}  Puts the race plan's last change back.`,
      run() {
        const change = data.racePlan && getLatestChange(data.racePlan);
        if (!change) throw new Error("The race plan has no change to undo.");
        undoChange(change.id);
        saveData();
        return `Put back week ${change.weekNumber}`;
      },
    },
  };
}
