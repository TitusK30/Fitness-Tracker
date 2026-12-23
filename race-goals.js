// Swim, bike and run goals that match race day: each takes its distance, its time and its date from the race plan,
// the same numbers as on the Race day card. Change the race's date, goal time or type and they follow.
//
// goal.isMatchingRace is on for those goals. You switch it in the goal builder; changing the distance, time or date
// by hand turns it off. How the goal is measured and a starting point you set yourself stay yours.
import { data, saveData } from "./store.js";
import { getTodayCentralDate } from "./dates.js";
import { getRaceLegs } from "./race-plan.js";
import { getGoalProgress, getGoalStart } from "./goals.js";
import { isDistanceGoal, readDistance, milesToGoalUnit } from "./goal-forms.js";
import { isRampGoal, makeStartingNextValue, stretchPlanToDate } from "./plan-progression.js";

const RACE_SPORTS = ["swim", "bike", "run"];

const toWholeSeconds = (minutes) => Math.round(minutes * 60) / 60;
const isSameDistance = (miles, otherMiles) => Math.abs(miles - otherMiles) < 0.001;

// What race day asks of this goal: { miles, minutes, deadlineDate }. Null without a race ahead, or for any other kind of goal.
// A race you only want to finish has no goal times: then the goal keeps its own pace (or no time at all).
export function getRaceTarget(goal) {
  const racePlan = data.racePlan;
  if (!racePlan || getTodayCentralDate() > racePlan.raceDate || !RACE_SPORTS.includes(goal.activityTypeId) || !isDistanceGoal(goal)) return null;
  const leg = getRaceLegs(racePlan).find(({ id }) => id === goal.activityTypeId);
  const now = readDistance(goal);
  const minutes = racePlan.goalMinutes ? leg.minutes : now.minutes && now.minutes * (leg.miles / now.miles);
  return { miles: leg.miles, minutes: minutes && toWholeSeconds(minutes), deadlineDate: racePlan.raceDate };
}

// A starting time you set by hand ("1 mi in 50:00") keeps its pace over the race's distance.
export const stretchStartTime = (startMinutes, fromMiles, toMiles) => toWholeSeconds(startMinutes * (toMiles / fromMiles));

function matchGoalToRace(goal) {
  const raceTarget = getRaceTarget(goal);
  if (!raceTarget) return false;
  const { miles, minutes, deadlineDate } = raceTarget;
  const before = readDistance(goal);
  const isNewDistance = !isSameDistance(miles, before.miles);
  if (!isNewDistance && minutes === before.minutes && deadlineDate === goal.deadlineDate) return false;

  goal.deadlineDate = deadlineDate;
  if (goal.kind === "faster") {
    goal.target = minutes;
    if (isNewDistance) {
      goal.distanceMiles = miles;
      goal.startValue = goal.isStartSetByYou ? stretchStartTime(goal.startValue, before.miles, miles) : null;
      goal.startValue ??= getGoalStart(goal); // your best over the new distance from before the goal began, or a guess
    }
  } else {
    if (isNewDistance) goal.target = milesToGoalUnit(goal, miles);
    goal.conditions = minutes == null ? [] : [{ id: "underMinutes", value: minutes }];
  }
  // Checkpoints already behind you count as seen, so only new ones get confetti.
  goal.celebratedCheckpointCount = getGoalProgress(goal).checkpoints.filter((checkpoint) => checkpoint.isHit).length;
  if (goal.planning) {
    if (isNewDistance) Object.assign(goal.planning, { changes: [], missStreak: 0 }); // the old steps were about another distance
    Object.assign(goal.planning, { nextValue: isRampGoal(goal) ? makeStartingNextValue(goal) : null, pendingChange: null });
    stretchPlanToDate(deadlineDate);
  }
  return true;
}

// Call this after the race plan changes. Goals you already reached stay as they were.
export function matchGoalsToRace() {
  const goalsToMatch = (data.goals ?? []).filter((goal) => goal.isMatchingRace && !goal.completedDate);
  if (goalsToMatch.filter(matchGoalToRace).length) saveData();
}

// Goals from before this existed: one per sport in the Triathlon group starts matching the race, if it is for about the race's distance.
// The one on your plan goes first, then the closest distance. Runs once, so a goal you switch off later stays off.
export function linkGoalsToRaceOnce() {
  if (!data.racePlan || data.areGoalsLinkedToRace) return;
  for (const sport of RACE_SPORTS) {
    const listed = (data.goals ?? [])
      .filter((goal) => goal.activityTypeId === sport && !goal.completedDate && [undefined, "triathlon"].includes(goal.groupId) && getRaceTarget(goal))
      .map((goal) => ({ goal, timesTheRace: readDistance(goal).miles / getRaceTarget(goal).miles }))
      .filter(({ timesTheRace }) => timesTheRace >= 0.6 && timesTheRace <= 1.6)
      .sort((first, second) => Boolean(second.goal.planning) - Boolean(first.goal.planning) || Math.abs(first.timesTheRace - 1) - Math.abs(second.timesTheRace - 1));
    if (listed.length) listed[0].goal.isMatchingRace = true;
  }
  data.areGoalsLinkedToRace = true;
  saveData();
}
