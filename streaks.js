// All streak math lives here, in one place, so every phone in a crew works out the same answer
// from the same shared data (like the Bible app's streak.js).
//
// Rules (from handoff.md):
// - A week runs Monday to Sunday, Central time.
// - A week is "met" when a person worked out on at least their weekly goal of days (any workout counts).
// - Personal streak = consecutive met weeks. The current week never breaks it; it only counts once met.
// - "Out this week" (set before the week ends) freezes the streak: that week neither counts nor breaks it.
// - Crew streak = consecutive weeks where EVERY member (not out) met their goal.
// - Crew grace pass: one per calendar month, used on the week that just ended to save it.
// - Longest streak is kept so a reset is not a total loss.
import { getTodayCentralDate, getTodayCentralDayOfWeek, getMondayOfThisCentralWeek, addDaysToDate } from "./dates.js";

export const DEFAULT_WEEKLY_GOAL = 3;
export const STREAK_MILESTONE_WEEKS = [4, 8, 12, 26, 52];

export function getMondayOfDate(centralDate) {
  const sundayIsZero = new Date(`${centralDate}T12:00:00Z`).getUTCDay();
  const daysSinceMonday = sundayIsZero === 0 ? 6 : sundayIsZero - 1;
  return addDaysToDate(centralDate, -daysSinceMonday);
}

// weeklyGoals is { "monday date": goal } and applies from that week on, so changing your goal never rewrites the past.
export function getGoalForWeek(weeklyGoals, mondayDate) {
  const startWeeks = Object.keys(weeklyGoals || {}).sort();
  if (startWeeks.length === 0) return DEFAULT_WEEKLY_GOAL;
  const latestStartWeek = startWeeks.filter((startWeek) => startWeek <= mondayDate).pop() ?? startWeeks[0];
  return weeklyGoals[latestStartWeek];
}

export function countWorkoutDaysInWeek(workoutDates, mondayDate) {
  const sundayDate = addDaysToDate(mondayDate, 6);
  return new Set(workoutDates.filter((date) => date >= mondayDate && date <= sundayDate)).size;
}

// people: [{ workoutDates: ["YYYY-MM-DD"], weeklyGoals: {}, outWeeks: ["monday"], firstMonday: "monday" }]
// graceWeeks: Mondays of weeks the crew saved with a grace pass.
// Returns { count, longest, state, isLastWeekMissed, peopleThisWeek }
//   state: "done" (this week is met), "due" (not yet), "risk" (someone must work out every day left), "out" (everyone out)
export function computeWeeklyStreak({ people, startMonday, graceWeeks = [] }) {
  const thisMonday = getMondayOfThisCentralWeek();
  const result = { count: 0, longest: 0, state: "due", isLastWeekMissed: false, peopleThisWeek: [] };
  if (!startMonday || people.length === 0) return result;

  const isWeekMet = (mondayDate) => {
    const activePeople = people.filter((person) =>
      (!person.firstMonday || person.firstMonday <= mondayDate) && !(person.outWeeks || []).includes(mondayDate));
    if (activePeople.length === 0) return "neutral";
    return activePeople.every((person) =>
      countWorkoutDaysInWeek(person.workoutDates, mondayDate) >= getGoalForWeek(person.weeklyGoals, mondayDate));
  };

  let streakCount = 0;
  for (let mondayDate = startMonday; mondayDate < thisMonday; mondayDate = addDaysToDate(mondayDate, 7)) {
    const weekResult = isWeekMet(mondayDate);
    if (weekResult === "neutral") continue;
    if (weekResult || graceWeeks.includes(mondayDate)) {
      streakCount += 1;
      result.longest = Math.max(result.longest, streakCount);
    } else {
      // a grace pass is only worth offering when there was a streak to save
      if (mondayDate === addDaysToDate(thisMonday, -7) && streakCount > 0) result.isLastWeekMissed = true;
      streakCount = 0;
    }
  }

  const thisWeekResult = isWeekMet(thisMonday);
  if (thisWeekResult === true) streakCount += 1;
  result.count = streakCount;
  result.longest = Math.max(result.longest, streakCount);

  const daysLeftIncludingToday = 8 - getTodayCentralDayOfWeek();
  result.peopleThisWeek = people.map((person) => {
    const isOut = (person.outWeeks || []).includes(thisMonday);
    const goal = getGoalForWeek(person.weeklyGoals, thisMonday);
    const doneDays = countWorkoutDaysInWeek(person.workoutDates, thisMonday);
    const daysStillNeeded = isOut ? 0 : Math.max(goal - doneDays, 0);
    return { isOut, goal, doneDays, daysStillNeeded, workedOutToday: person.workoutDates.includes(getTodayCentralDate()) };
  });

  if (thisWeekResult === "neutral") result.state = "out";
  else if (thisWeekResult === true) result.state = "done";
  else if (streakCount > 0 && result.peopleThisWeek.some((person) => person.daysStillNeeded >= daysLeftIncludingToday)) result.state = "risk";
  return result;
}

// One person's own streak.
export function computePersonalStreak({ workoutDates, weeklyGoals, outWeeks }) {
  const firstWorkoutDate = [...workoutDates].sort()[0];
  return computeWeeklyStreak({
    people: [{ workoutDates, weeklyGoals, outWeeks }],
    startMonday: firstWorkoutDate ? getMondayOfDate(firstWorkoutDate) : null,
  });
}

// A crew's shared streak. crew: { createdMonday, graceWeeks: [{ week, by }], members: [{ days, goals, outWeeks, joinedMonday }] }
export function computeCrewStreak(crew) {
  const members = crew.members || [];
  const result = computeWeeklyStreak({
    people: members.map((member) => ({
      workoutDates: member.days || [], weeklyGoals: member.goals || {}, outWeeks: member.outWeeks || [], firstMonday: member.joinedMonday,
    })),
    startMonday: crew.createdMonday,
    graceWeeks: (crew.graceWeeks || []).map((grace) => grace.week),
  });
  result.isWaitingForFriends = members.length < 2;
  if (result.isWaitingForFriends) { result.count = 0; result.state = "due"; }
  const lastMonday = addDaysToDate(getMondayOfThisCentralWeek(), -7);
  result.canUseGracePass = result.isLastWeekMissed && !result.isWaitingForFriends &&
    !(crew.graceWeeks || []).some((grace) => grace.week.slice(0, 7) === lastMonday.slice(0, 7));
  return result;
}

export function getEarnedMilestones(longestWeeks) {
  return STREAK_MILESTONE_WEEKS.filter((milestoneWeeks) => longestWeeks >= milestoneWeeks);
}
