// The card that slides up after you log: what that workout moved (goals, bests, medals, your streak, your week)
// and what's next. Each line opens its screen. Take a snapshot before saving, then compare after.
import { getGoalProgress, getGoalSubjectName, getGoalUnitLabel, formatGoalValue } from "./goals.js";
import { data } from "./store.js";
import { getMyPersonalStreak, getMyWeeklyGoal } from "./crew-screens.js";
import { settleGoalsAndAwards } from "./goal-screens.js";
import { buildIconSvg } from "./icons.js";
import { showToast } from "./undo-toast.js";

const MOST_LINES = 4; // plus "Next"
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// week: { doneDays, planDone, planTotal } from app.js.
export function takeProgressSnapshot(week) {
  return {
    week,
    streakCount: getMyPersonalStreak().count,
    goalValues: Object.fromEntries((data.goals ?? []).filter((goal) => !goal.completedDate).map((goal) => [goal.id, getGoalProgress(goal).current])),
  };
}

// The lines, most exciting first. Each: { icon, text, note, isBig, attributes }.
function listWhatMoved(before, week, news) {
  const toGoals = (view) => `data-action="go-tab" data-tab="progress" data-view="${view}"`;
  const goalLines = (data.goals ?? []).filter((goal) => goal.id in before.goalValues).flatMap((goal) => {
    const { current } = getGoalProgress(goal);
    const isHit = news.goalsHit.includes(goal);
    const oldValue = before.goalValues[goal.id];
    if (!isHit && (current == null || current === oldValue)) return [];
    const text = getGoalSubjectName(goal);
    if (isHit) return [{ icon: "trophy", text, note: "Goal hit!", isBig: true, attributes: toGoals("goals") }];
    const checkpoint = news.checkpoints.find((each) => each.goal === goal);
    const note = checkpoint ? `Checkpoint ${checkpoint.hitCount} of ${checkpoint.totalCount}`
      : `${oldValue == null ? "" : `${formatGoalValue(goal, oldValue)} → `}${formatGoalValue(goal, current)} ${getGoalUnitLabel(goal)}`;
    return [{ icon: "target", text, note, isBig: Boolean(checkpoint), attributes: toGoals("goals") }];
  });
  const weeklyGoal = getMyWeeklyGoal();
  const isWeeklyGoalJustHit = before.week.doneDays < weeklyGoal && week.doneDays >= weeklyGoal;
  const isPlanJustDone = week.planTotal > 0 && before.week.planDone < week.planTotal && week.planDone >= week.planTotal;
  const streakCount = getMyPersonalStreak().count;

  const lines = [
    ...goalLines,
    ...(news.medals.length ? [{ icon: "medal", text: news.medals.length === 1 ? news.medals[0] : `${news.medals.length} new medals`, note: news.medals.length === 1 ? "New medal" : "", isBig: true, attributes: toGoals("awards") }] : []),
    ...(news.bests.length ? [{ icon: "best", text: news.bests.length === 1 ? news.bests[0].title : `${news.bests.length} new bests`, note: news.bests.length === 1 ? `New best, ${news.bests[0].valueText}` : "", isBig: true, attributes: toGoals("bests") }] : []),
    ...(streakCount > before.streakCount ? [{ icon: "flame", text: "Streak", note: `${streakCount} ${streakCount === 1 ? "week" : "weeks"}`, isBig: true, attributes: `data-action="open-streak"` }] : []),
    ...(week.doneDays !== before.week.doneDays ? [{ icon: "check", text: isWeeklyGoalJustHit ? "Weekly goal hit" : "This week", note: `${week.doneDays} of ${weeklyGoal} days`, isBig: isWeeklyGoalJustHit, attributes: `data-action="go-tab" data-tab="today"` }] : []),
    ...(week.planTotal && week.planDone !== before.week.planDone ? [{ icon: "calendar", text: isPlanJustDone ? "Plan done for the week" : "Plan", note: `${week.planDone} of ${week.planTotal}`, isBig: isPlanJustDone, attributes: `data-action="go-tab" data-tab="week" data-view="schedule"` }] : []),
  ];
  return [...lines.filter((line) => line.isBig), ...lines.filter((line) => !line.isBig)].slice(0, MOST_LINES);
}

// title: "Logged" or "Saved". nextUp: { name, when, tab, view } or null. Returns how exciting it was: 0, 1 or 2, for the confetti.
export function showWhatMoved({ title, before, week, nextUp = null, onUndo = null }) {
  const news = settleGoalsAndAwards();
  const lines = listWhatMoved(before, week, news);
  if (nextUp) lines.push({ icon: "move", text: nextUp.name, note: nextUp.when, attributes: `data-action="go-tab" data-tab="${nextUp.tab}" ${nextUp.view ? `data-view="${nextUp.view}"` : ""}` });
  if (lines.length || onUndo) {
    showToast(`✓ ${title}`, {
      onTap: onUndo,
      rowsHtml: lines.map((line) => `
        <button type="button" class="moved-line ${line.isBig ? "is-big" : ""}" ${line.attributes}>
          ${buildIconSvg(line.icon)}<strong>${escapeHtml(line.text)}</strong><span>${escapeHtml(line.note)}</span><span class="chevron">›</span>
        </button>`).join(""),
    });
  }
  return news.goalsHit.length || news.medals.length ? 2 : news.bests.length || news.checkpoints.length ? 1 : 0;
}
