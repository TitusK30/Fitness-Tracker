// The streak flame, the streak sheet, the Crew tab and the confetti, modeled on the Holy Bible app's
// streaks and "Together" page. Mostly pictures: flames, rings, avatars and dots, with very few words.
import { data, saveData, findActivityType, getTrainingLook } from "./store.js";
import { buildIconSvg } from "./icons.js";
import { openInfoSheet } from "./sheets.js";
import { showToast } from "./undo-toast.js";
import { findMoveIdForActivityType } from "./figures.js";
import { buildInfoRowHtml, buildSoftFigureHtml } from "./session-list.js";
import { getMondayOfThisCentralWeek, getTodayCentralDate, addDaysToDate } from "./dates.js";
import {
  computePersonalStreak, computeCrewStreak, getGoalForWeek, countWorkoutDaysInWeek,
  getEarnedMilestones, STREAK_MILESTONE_WEEKS,
} from "./streaks.js";
import {
  isCrewServerReady, getMyProfile, saveMyProfile, PROFILE_COLORS, getMyWorkoutDates, isSharingDetails, setSharingDetails,
  getMyCrews, findMyCrew, createCrew, joinCrew, leaveCrew, renameCrew, useGracePass, sendCheer, refreshAllCrews,
  cleanCrewCode, isValidCrewCode, formatCrewCode,
} from "./crew.js";
import { getSharedWorkoutsFrom, loadCrewSharedWorkouts, copySharedWorkoutToMine } from "./shared-workouts.js";
import { buildRingAttributes } from "./ring-animation.js";
import "./week-share.js";
import { buzz, HAPTIC_TAP_HTML } from "./haptics.js";
import { setRowActionsFinder } from "./row-gestures.js";
import { buildHeaderBandHtml, redrawCurrentTab } from "./app.js";

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheetElement = () => document.getElementById("info-sheet");

// ============================================================
// My weekly goal, out weeks, and personal streak
// ============================================================

export function getMyWeeklyGoal() {
  return getGoalForWeek(data.weeklyGoals, getMondayOfThisCentralWeek());
}

export function setMyWeeklyGoal(goalDays) {
  data.weeklyGoals = { ...(data.weeklyGoals ?? {}), [getMondayOfThisCentralWeek()]: goalDays };
  saveData();
}

export function isMeOutThisWeek() {
  return (data.outWeeks ?? []).includes(getMondayOfThisCentralWeek());
}

// "Out this week" can only be set or cleared before the week ends, so only this week is ever changed.
export function toggleMeOutThisWeek() {
  const thisMonday = getMondayOfThisCentralWeek();
  data.outWeeks = isMeOutThisWeek()
    ? data.outWeeks.filter((mondayDate) => mondayDate !== thisMonday)
    : [...(data.outWeeks ?? []), thisMonday];
  saveData();
}

export function getMyPersonalStreak() {
  return computePersonalStreak({ workoutDates: getMyWorkoutDates(), weeklyGoals: data.weeklyGoals, outWeeks: data.outWeeks });
}

// ============================================================
// Pictures: flame, avatar, ring, dots
// ============================================================

export const FLAME_PATH = "M16 1.6c1.2 6.1 5.2 9.6 8.1 13.4 2 2.6 3.3 5.4 3.3 9.1A11.4 11.4 0 0 1 16 35.5 11.4 11.4 0 0 1 4.6 24.1c0-4.6 2.1-7.8 4.6-10.4.4 2.7 1.5 4.6 3.4 5.6-.8-6.4.4-12 3.4-17.7z";
export const FLAME_CORE_PATH = "M16 16.5c.9 3 3 4.6 4.3 6.4 1 1.4 1.6 2.8 1.6 4.4a5.9 5.9 0 0 1-11.8 0c0-2.6 1.5-4.4 3-5.9.3 1.2.8 2 1.6 2.5-.2-2.6.3-5.1 1.3-7.4z";
const FLAME_TOP = 1.6;
const FLAME_BOTTOM = 35.5;
const FULL_GROWN_WEEKS = 12;
const SPARK_SPOTS = [{ weeks: 4, x: 27, y: 9 }, { weeks: 8, x: 5, y: 7 }, { weeks: 12, x: 23, y: 1 }];
let flameIdCounter = 0;

// A flame with the streak number inside. It grows a little every week up to 12, and a lit one throws a spark at 4, 8 and 12 weeks.
// state: "done" lit, "risk" ice, "out" dashed, "due" waiting ember.
// fillShare (0 to 1): a waiting flame fills up from the bottom as the week gets done.
export function buildFlameSvg(count, state, extraClass = "", fillShare = 0) {
  const clipId = `flame-clip-${++flameIdCounter}`;
  const look = { done: "lit", risk: "ice", out: "paused" }[state] ?? "wait";
  const numberText = String(count);
  const fontSize = numberText.length >= 3 ? 8.8 : 11;
  const insideHtml = look === "lit"
    ? `<g clip-path="url(#${clipId})"><rect class="flame-fill" width="32" height="37"/><path class="flame-core" d="${FLAME_CORE_PATH}"/></g>`
    : look === "ice"
      ? `<path class="flame-ice" d="${FLAME_PATH}"/><path class="flame-crack" d="M16.4 2.4l-1.5 5.2 2.1 3-2.6 4.4 2.2 2.8-1.9 3.4"/>`
      : look === "wait" && fillShare > 0
        ? `<g clip-path="url(#${clipId})"><rect class="flame-part-fill" y="${(FLAME_BOTTOM - (FLAME_BOTTOM - FLAME_TOP) * fillShare).toFixed(1)}" width="32" height="37"/></g>`
      : look === "wait" ? `<ellipse class="flame-ember" cx="16" cy="33" rx="3.6" ry="1.5"/>` : "";
  const sparksHtml = look !== "lit" ? "" : SPARK_SPOTS.filter((spark) => count >= spark.weeks)
    .map((spark, sparkIndex) => `<circle class="flame-spark" cx="${spark.x}" cy="${spark.y}" r="1.3" style="animation-delay:${sparkIndex * 0.7}s"/>`).join("");
  return `
    <svg viewBox="0 0 32 37" class="flame ${look} ${extraClass}" style="--flame-growth:${Math.min(count / FULL_GROWN_WEEKS, 1).toFixed(2)}" aria-hidden="true">
      <defs><clipPath id="${clipId}"><path d="${FLAME_PATH}"/></clipPath></defs>
      ${insideHtml}
      ${sparksHtml}
      <path class="flame-edge" d="${FLAME_PATH}"/>
      <text x="16" y="27.4" font-size="${fontSize}" text-anchor="middle" dominant-baseline="middle">${numberText}</text>
    </svg>`;
}

// A colored circle with the first letter, wrapped in a ring that fills toward the weekly goal.
function buildAvatarHtml(member, { size = 44, doneDays = 0, goal = 0, isOut = false } = {}) {
  const ringRadius = size / 2 - 2;
  const ringLength = 2 * Math.PI * ringRadius;
  const filledLength = goal ? ringLength * Math.min(doneDays / goal, 1) : 0;
  const isGoalMet = goal && doneDays >= goal;
  return `
    <span class="avatar ${isOut ? "is-out" : ""}" style="--avatar-color:${escapeHtml(member.color)};width:${size}px;height:${size}px">
      ${goal ? `<svg viewBox="0 0 ${size} ${size}" class="avatar-ring">
        <circle cx="${size / 2}" cy="${size / 2}" r="${ringRadius}" class="avatar-ring-track"/>
        ${filledLength ? `<circle cx="${size / 2}" cy="${size / 2}" r="${ringRadius}" class="avatar-ring-fill" ${buildRingAttributes(`avatar:${member.id}:${size}`, doneDays / goal)} stroke-dasharray="${filledLength} ${ringLength}"/>` : ""}
      </svg>` : ""}
      <span class="avatar-letter" style="font-size:${Math.round(size * 0.4)}px">${escapeHtml((member.name || "?").trim().charAt(0).toUpperCase())}</span>
      ${isGoalMet ? `<span class="avatar-badge">✓</span>` : isOut ? `<span class="avatar-badge out">${buildIconSvg("plane")}</span>` : ""}
    </span>`;
}

// Monday to Sunday dots for one person: filled on days they worked out.
function buildWeekDotsHtml(workoutDates, color) {
  const thisMonday = getMondayOfThisCentralWeek();
  const todayDate = getTodayCentralDate();
  return `<span class="week-dots">${DAY_LETTERS.map((dayLetter, dayIndex) => {
    const date = addDaysToDate(thisMonday, dayIndex);
    const didWorkOut = workoutDates.includes(date);
    return `<i class="${didWorkOut ? "on" : ""} ${date === todayDate ? "today" : ""} ${date > todayDate ? "later" : ""}" ${didWorkOut ? `style="background:${escapeHtml(color)}"` : ""}></i>`;
  }).join("")}</span>`;
}

function buildMilestoneBadgesHtml(longestWeeks) {
  const earnedMilestones = getEarnedMilestones(longestWeeks);
  return `<div class="milestones">${STREAK_MILESTONE_WEEKS.map((milestoneWeeks) => `
    <span class="milestone ${earnedMilestones.includes(milestoneWeeks) ? "earned" : ""}"><b>${milestoneWeeks}</b><small>wk</small></span>`).join("")}</div>`;
}

// ============================================================
// The bottom sheet (streak, member, profile)
// ============================================================

let openMemberSheetFor = null; // { crewCode, memberId } while a friend's sheet is open

function closeInfoSheet() {
  infoSheetElement().hidden = true;
  openMemberSheetFor = null;
}

function drawStreakSheet() {
  const streak = getMyPersonalStreak();
  const weeklyGoal = getMyWeeklyGoal();
  const isOut = isMeOutThisWeek();
  openInfoSheet("Streak", `
    <div class="streak-hero">
      ${buildFlameSvg(streak.count, isOut ? "out" : streak.state, "big")}
      <div><b class="streak-number">${streak.count}</b><span class="streak-unit">${streak.count === 1 ? "week" : "weeks"}</span>
      ${streak.longest > streak.count ? `<span class="streak-best">${buildIconSvg("trophy")} ${streak.longest}</span>` : ""}</div>
    </div>
    ${buildMilestoneBadgesHtml(streak.longest)}
    <p class="sheet-label">Days a week</p>
    <div class="goal-picker">${[1, 2, 3, 4, 5, 6, 7].map((goalDays) => `
      <button class="${goalDays <= weeklyGoal ? "on" : ""}" data-action="set-goal" data-goal="${goalDays}">${goalDays}</button>`).join("")}</div>
    <button class="switch-row" data-action="toggle-out">
      <span class="switch-icon">${buildIconSvg("plane")}</span><span class="switch-text">Out this week</span>
      <span class="switch ${isOut ? "on" : ""}"></span>
    </button>
    <button class="quiet-button accent sheet-share-button" data-week-share="open" data-monday="${getMondayOfThisCentralWeek()}">${buildIconSvg("share")} Share my week</button>`);
}

// buttonLabel says what comes next when the name is asked for on the way to starting or joining a crew.
function drawProfileSheet(buttonLabel = "Save") {
  const profile = getMyProfile();
  const chosenColor = profile?.color ?? PROFILE_COLORS[Math.floor(Math.random() * PROFILE_COLORS.length)];
  openInfoSheet("You", `
    <div class="profile-form">
      <div class="profile-preview">${buildAvatarHtml({ name: profile?.name || "?", color: chosenColor }, { size: 72 })}</div>
      <input id="profile-name-input" placeholder="Your name" maxlength="30" value="${escapeHtml(profile?.name ?? "")}">
      <div class="color-swatches">${PROFILE_COLORS.map((color) => `
        <button class="swatch ${color === chosenColor ? "selected" : ""}" style="background:${color}" data-action="pick-color" data-color="${color}" aria-label="Color"></button>`).join("")}</div>
    </div>
    <div class="popup-bar"><button class="primary-button" data-action="save-profile">${buttonLabel}</button></div>`);
}

// ============================================================
// Today: the flame and its weeks
// ============================================================

export function buildTodayStreakButtonHtml() {
  const streak = getMyPersonalStreak();
  return `<button class="flame-button" data-action="open-streak" aria-label="Streak, ${streak.count} weeks">${buildFlameSvg(streak.count, isMeOutThisWeek() ? "out" : streak.state)}<span>${streak.count} ${streak.count === 1 ? "week" : "weeks"}</span></button>`;
}

// The top of the side menu: you, this week's days, and your streak. Tap your name to change it, the flame for the streak.
export function buildSideMenuMeHtml() {
  const profile = getMyProfile();
  const streak = getMyPersonalStreak();
  const isOut = isMeOutThisWeek();
  const goal = getMyWeeklyGoal();
  const doneDays = countWorkoutDaysInWeek(getMyWorkoutDates(), getMondayOfThisCentralWeek());
  const me = { id: "me", name: profile?.name, color: profile?.color ?? "#5b6b78" };
  return `
    <div class="side-menu-me-row">
      <button class="side-menu-name" data-action="edit-profile">
        ${buildAvatarHtml(me, { size: 48, doneDays, goal, isOut })}
        <span><strong>${escapeHtml(profile?.name || "Add your name")}</strong><small>${isOut ? "Out this week" : `${doneDays} of ${goal} ${goal === 1 ? "day" : "days"} this week`}</small></span>
      </button>
      <button class="side-menu-flame" data-action="open-streak" aria-label="Streak, ${countWeeks(streak.count)}">${buildFlameSvg(streak.count, isOut ? "out" : streak.state, "medium", Math.min(doneDays / goal, 1))}</button>
    </div>
    ${buildWeekDotsHtml(getMyWorkoutDates(), "#fff")}`;
}

// ============================================================
// Crew tab: one crew on one screen. Flame on top, then who worked out today and who hasn't.
// ============================================================

let openCrewCode = null;       // the crew on screen when you are in more than one; null shows the first
let crewMessage = "";          // what went wrong with the last tap, shown on the tab and in the open sheet
let runAfterProfileSaved = null; // starting or joining a crew asks for your name first, then goes on

const getShownCrew = () => findMyCrew(openCrewCode) ?? getMyCrews()[0] ?? null;
const buildMessageHtml = () => `<p class="error crew-message">${escapeHtml(crewMessage)}</p>`;
const countWeeks = (weeks) => `${weeks} ${weeks === 1 ? "week" : "weeks"}`;

// Everyone in a crew, with this week worked out from the shared data, in one shape.
// My own row comes from this phone, so a new workout or goal shows before the server has it.
function getCrewView(crew) {
  const myId = getMyProfile().id;
  const latestMembers = (crew.members ?? []).map((member) => (member.id === myId
    ? { ...member, days: getMyWorkoutDates(), goals: data.weeklyGoals ?? {}, outWeeks: data.outWeeks ?? [] } : member));
  const streak = computeCrewStreak({ ...crew, members: latestMembers });
  const members = latestMembers.map((member, memberIndex) => ({ ...member, ...streak.peopleThisWeek[memberIndex], isMe: member.id === myId }));
  return { streak, members };
}

// The crew's name, or its people when nobody named it yet.
function getCrewTitle(crew) {
  return crew.name || (crew.members ?? []).filter((member) => member.id !== getMyProfile().id).map((member) => member.name).join(", ") || "New crew";
}

export function drawCrewTab() {
  if (!isCrewServerReady()) return drawCrewWelcome(`<p>Crews are almost ready</p>`);
  const crew = getMyProfile() && getShownCrew();
  if (!crew) {
    return drawCrewWelcome(`
      <p>Hit your days each week and the flame grows. One person misses, it goes out.</p>
      ${buildMessageHtml()}
      <button class="primary-button" data-action="start-crew">Start a crew</button>
      <button class="crew-second-button" data-action="show-join">I have a code</button>`);
  }
  return drawOneCrew(crew);
}

function drawCrewWelcome(insideHtml) {
  return `
    ${buildHeaderBandHtml("Crew")}
    <div class="tab-body"><div class="crew-welcome">
      ${buildFlameSvg("", "done", "huge")}
      <h2 class="display-title">One streak, together</h2>
      ${insideHtml}
    </div></div>`;
}

function drawOneCrew(crew) {
  const { streak, members } = getCrewView(crew);
  const crews = getMyCrews();
  const crewSwitchHtml = crews.length < 2 ? "" : `
    <div class="band-switch crew-switch">${crews.map((eachCrew) => `
      <button class="${eachCrew === crew ? "selected" : ""}" data-action="open-crew" data-code="${eachCrew.code}">${escapeHtml(getCrewTitle(eachCrew))}</button>`).join("")}</div>`;

  // Me first, then whoever still needs the most days.
  const sortedMembers = [...members].sort((a, b) => b.isMe - a.isMe || b.daysStillNeeded - a.daysStillNeeded);
  const isEveryoneDoneToday = members.length > 1 && members.every((member) => member.workedOutToday);

  return `
    ${buildHeaderBandHtml(escapeHtml(crews.length < 2 ? getCrewTitle(crew) : "Crew"), "",
      `<button class="menu-button crew-settings-button" data-action="open-crew-settings" aria-label="Crew settings">${buildIconSvg("settings")}</button>`,
      crewSwitchHtml + buildCrewHeroHtml(streak, members))}
    <div class="tab-body crew-body">
      ${buildMessageHtml()}
      ${streak.canUseGracePass ? `
        <div class="crew-note"><span>Last week was missed</span>
          <button class="small-button" data-action="use-grace" data-code="${crew.code}">${buildIconSvg("lifebuoy")} Save it</button></div>` : ""}
      ${buildCheersForMeHtml()}
      ${buildMemberGroupHtml(isEveryoneDoneToday ? "Everyone worked out today" : "Worked out today", crew, sortedMembers.filter((member) => member.workedOutToday))}
      ${buildMemberGroupHtml("Not yet today", crew, sortedMembers.filter((member) => !member.workedOutToday))}
      <button class="invite-row" data-action="open-invite">
        <span class="invite-plus">${buildIconSvg("plus")}</span><span class="invite-text">Invite a friend</span><span class="invite-code">${formatCrewCode(crew.code)}</span>
      </button>
    </div>`;
}

// The flame, how the week is going, and one bar per person that fills toward their goal. Tap for the streak's details.
function buildCrewHeroHtml(streak, members) {
  return `
    <button class="crew-hero is-${streak.state}" data-action="open-crew-streak">
      ${buildFlameSvg(streak.count, streak.state, "huge", getCrewWeekShare(members))}
      <span class="crew-hero-text">
        <strong class="display-title">${streak.count ? `${streak.count}-week streak` : streak.isWaitingForFriends ? "Just you so far" : "New streak"}</strong>
        <span>${describeCrewWeek(streak, members)}</span>
        <span class="crew-bars" aria-hidden="true">${members.map((member) => `
          <i class="${member.isOut ? "is-out" : ""}"><b style="width:${Math.min(member.doneDays / member.goal, 1) * 100}%;background:${escapeHtml(member.color)}" ${buildRingAttributes(`crew-bar:${member.id}`, member.doneDays / member.goal)}></b></i>`).join("")}</span>
      </span>
    </button>`;
}

// How much of everyone's days are done this week, 0 to 1.
function getCrewWeekShare(members) {
  const activeMembers = members.filter((member) => !member.isOut);
  const goalDays = activeMembers.reduce((sum, member) => sum + member.goal, 0);
  const daysToGo = activeMembers.reduce((sum, member) => sum + member.daysStillNeeded, 0);
  return goalDays ? 1 - daysToGo / goalDays : 0;
}

// "Waiting on Sam: 1 day to go", or how many people have hit their weekly goal (people who are out don't count).
function describeCrewWeek(streak, members) {
  if (streak.isWaitingForFriends) return "Invite a friend to light it";
  const activeMembers = members.filter((member) => !member.isOut);
  const waitingOn = activeMembers.filter((member) => member.daysStillNeeded > 0);
  if (waitingOn.length === 0) return "Everyone's in this week ✓";
  if (waitingOn.length > 1) return `${activeMembers.length - waitingOn.length} of ${activeMembers.length} done this week`;
  const [{ isMe, name, daysStillNeeded }] = waitingOn;
  return `Waiting on ${isMe ? "you" : escapeHtml(name)}: ${daysStillNeeded} ${daysStillNeeded === 1 ? "day" : "days"} to go`;
}

// "Alex cheered you 💪🔥", or "3 friends cheered you 💪👊": today's cheers from every crew, in one line.
function buildCheersForMeHtml() {
  const membersById = new Map();
  const emojis = new Set();
  for (const crew of getMyCrews()) {
    for (const cheer of crew.cheers ?? []) {
      const fromMember = (crew.members ?? []).find((member) => member.id === cheer.from);
      if (cheer.to !== getMyProfile().id || cheer.day !== getTodayCentralDate() || !fromMember) continue;
      membersById.set(fromMember.id, fromMember);
      emojis.add(cheer.emoji);
    }
  }
  if (membersById.size === 0) return "";
  const cheeringMembers = [...membersById.values()];
  const whoText = cheeringMembers.length === 1 ? cheeringMembers[0].name : `${cheeringMembers.length} friends`;
  const isOnlyNudge = emojis.size === 1 && emojis.has("👊");
  return `
    <div class="crew-note is-cheers">
      <span class="cheer-avatars">${cheeringMembers.slice(0, 4).map((member) => buildAvatarHtml(member, { size: 30 })).join("")}</span>
      <span class="cheer-text">${escapeHtml(whoText)} ${isOnlyNudge ? "nudged" : "cheered"} you</span>
      <span class="cheer-emojis">${escapeHtml([...emojis].join(""))}</span>
    </div>`;
}

function buildMemberGroupHtml(label, crew, members) {
  if (members.length === 0) return "";
  return `
    <h2 class="crew-group-label">${label}</h2>
    <div class="card session-card">${members.map((member) => buildMemberRowHtml(crew, member)).join("")}</div>`;
}

// One person: ring toward their weekly goal, what they did today if they share it, this week's dots, and one tap to cheer.
function buildMemberRowHtml(crew, member) {
  const todaysWorkout = (member.recent ?? []).find((workout) => workout.day === getTodayCentralDate());
  const personAttributes = `data-code="${crew.code}" data-member="${member.id}"`;
  const weekText = member.isOut ? "Out this week" : `<span><b>${member.doneDays}</b>/${member.goal} days</span>`;
  return `
    <div class="session-row crew-row" ${member.isMe ? "" : `data-row-id="crewmate:${crew.code}:${member.id}"`}>
      <button class="session-row-main" ${member.isMe ? `data-action="open-streak"` : `data-action="open-member" ${personAttributes}`}>
        ${buildAvatarHtml(member, { size: 42, doneDays: member.doneDays, goal: member.goal, isOut: member.isOut })}
        <span class="session-row-text">
          <strong>${member.isMe ? "You" : escapeHtml(member.name)}${todaysWorkout ? `<em style="color:${getSharedWorkoutColor(todaysWorkout)}">${escapeHtml(todaysWorkout.title)}</em>` : ""}</strong>
          <small>${buildWeekDotsHtml(member.days ?? [], member.color)}${weekText}</small>
        </span>
      </button>
      ${member.isMe ? buildShareWeekButtonHtml(member) : buildQuickCheerHtml(crew, member, personAttributes)}
    </div>`;
}

function buildShareWeekButtonHtml(me) {
  return me.doneDays === 0 ? "" : `
    <button class="round-row-button" data-week-share="open" data-monday="${getMondayOfThisCentralWeek()}" aria-label="Share my week">${buildIconSvg("share")}</button>`;
}

const getMyCheersToday = (crew, memberId) => (crew.cheers ?? [])
  .filter((cheer) => cheer.from === getMyProfile().id && cheer.to === memberId && cheer.day === getTodayCentralDate()).map((cheer) => cheer.emoji);

// 💪 for someone who is on track, 👊 (a nudge) for someone who still has to go. It lights up once sent.
function buildQuickCheerHtml(crew, member, personAttributes) {
  const isOnTrack = member.workedOutToday || member.daysStillNeeded === 0;
  const sentEmojis = getMyCheersToday(crew, member.id).filter((emoji) => !isOnTrack || emoji !== "👊");
  const emoji = sentEmojis[0] ?? (isOnTrack ? "💪" : "👊");
  return `
    <button class="round-row-button quick-cheer ${sentEmojis.length ? "sent" : ""}" data-action="quick-cheer" ${personAttributes} data-emoji="${emoji}"
      aria-label="${isOnTrack ? "Cheer" : "Nudge"} ${escapeHtml(member.name)}"><span>${emoji}</span>${HAPTIC_TAP_HTML}</button>`;
}

// Friends' phones may send old or odd colors, so the sport decides when this phone knows it.
function getSharedWorkoutColor(workout) {
  return escapeHtml(findActivityType(workout.typeId) ? getTrainingLook(workout.typeId, workout.title).color : workout.color);
}

// ============================================================
// Crew sheets: streak, invite, settings, name, join
// ============================================================

function drawCrewStreakSheet() {
  const crew = getShownCrew();
  const { streak, members } = getCrewView(crew);
  const lastMonday = addDaysToDate(getMondayOfThisCentralWeek(), -7);
  const usedGrace = (crew.graceWeeks ?? []).find((grace) => grace.week.slice(0, 7) === lastMonday.slice(0, 7));
  openInfoSheet("Crew streak", `
    <div class="streak-hero">
      ${buildFlameSvg(streak.count, streak.state, "big", getCrewWeekShare(members))}
      <div><b class="streak-number">${streak.count}</b><span class="streak-unit">${streak.count === 1 ? "week" : "weeks"}</span>
      ${streak.longest > streak.count ? `<span class="streak-best">${buildIconSvg("trophy")} Best ${countWeeks(streak.longest)}</span>` : ""}</div>
    </div>
    ${buildMilestoneBadgesHtml(streak.longest)}
    <p class="crew-sheet-line">Grows each week everyone hits their days.</p>
    <p class="crew-sheet-line ${usedGrace ? "is-used" : ""}">${buildIconSvg("lifebuoy")} ${usedGrace
      ? `Grace pass used${usedGrace.by ? ` by ${escapeHtml(usedGrace.by)}` : ""}` : "Grace pass ready: saves one missed week a month"}</p>`);
}

function drawInviteSheet() {
  const crew = getShownCrew();
  openInfoSheet("Invite a friend", `
    <button class="invite-code-big" data-action="copy-code" data-code="${crew.code}" aria-label="Copy the code">
      <b>${formatCrewCode(crew.code)}</b><small>Tap to copy</small></button>
    <p class="crew-sheet-line">They open the Crew tab, tap "I have a code", and type this in.</p>
    <div class="popup-bar"><button class="primary-button" data-action="share-code" data-code="${crew.code}">${buildIconSvg("share")} Send invite</button></div>`);
}

function drawCrewSettingsSheet() {
  const crew = getShownCrew();
  const profile = getMyProfile();
  const buildLineHtml = (action, icon, label, value = "") => `
    <button class="fold-toggle" data-action="${action}" data-code="${crew.code}">${buildIconSvg(icon)}<span class="fold-label">${label}</span><span class="fold-value">${escapeHtml(value)}</span><span class="chevron">›</span></button>`;
  openInfoSheet("Crew settings", `
    <div class="crew-settings">
      ${buildLineHtml("edit-profile", "person", "You", profile.name)}
      ${buildLineHtml("rename-crew", "edit", "Crew name", crew.name ?? "")}
      <button class="fold-toggle" data-action="toggle-sharing" role="switch" aria-checked="${isSharingDetails()}">
        ${buildIconSvg("share")}<span class="fold-label">Share workout details<small>${isSharingDetails() ? "Friends see what you did" : "Friends only see that you worked out"}</small></span>
        <span class="switch ${isSharingDetails() ? "on" : ""}"></span></button>
      ${buildLineHtml("start-crew", "plus", "Start another crew")}
      ${buildLineHtml("show-join", "move", "Join with a code")}
      <button class="fold-toggle is-danger" data-action="leave-crew" data-code="${crew.code}">${buildIconSvg("trash")}<span class="fold-label">Leave this crew</span></button>
    </div>
    ${buildMessageHtml()}`);
}

function drawRenameSheet() {
  const crew = getShownCrew();
  openInfoSheet("Crew name", `
    <input id="crew-name-input" placeholder="Name your crew" maxlength="40" autocomplete="off" value="${escapeHtml(crew.name ?? "")}">
    <div class="popup-bar">${buildMessageHtml()}<button class="primary-button" data-action="save-crew-name" data-code="${crew.code}">Save</button></div>`);
  document.getElementById("crew-name-input").focus();
}

function drawJoinSheet() {
  openInfoSheet("Join a crew", `
    <input id="crew-code-input" placeholder="ABCD-EFGH" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Crew code">
    <div class="popup-bar">${buildMessageHtml()}<button class="primary-button" data-action="join-crew">Join</button></div>`);
  document.getElementById("crew-code-input").focus();
}

// Pasting the whole invite works too: the code is picked out of it.
function readTypedCrewCode() {
  const typedText = document.getElementById("crew-code-input").value.toUpperCase();
  return cleanCrewCode(typedText.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0] ?? typedText);
}

// ============================================================
// A friend's sheet: their streak, this week, 👊 🔥 💪, recent workouts if they share them, and workouts to copy
// ============================================================

const CHEERS = [{ emoji: "👊", label: "Nudge" }, { emoji: "🔥", label: "On fire" }, { emoji: "💪", label: "Strong" }];

function drawMemberSheet() {
  const crew = findMyCrew(openMemberSheetFor?.crewCode);
  const member = crew?.members?.find((eachMember) => eachMember.id === openMemberSheetFor.memberId);
  if (!member) return closeInfoSheet();
  const thisMonday = getMondayOfThisCentralWeek();
  const goal = getGoalForWeek(member.goals, thisMonday);
  const doneDays = countWorkoutDaysInWeek(member.days ?? [], thisMonday);
  const isOut = (member.outWeeks ?? []).includes(thisMonday);
  const theirStreak = computeWeeklyPersonalStreakOf(member);
  const myCheers = getMyCheersToday(crew, member.id);

  const cheerButtonsHtml = CHEERS.map(({ emoji, label }) => `
    <button class="cheer ${myCheers.includes(emoji) ? "sent" : ""}" data-action="cheer" data-emoji="${emoji}"><b>${emoji}</b><small>${label}</small>${HAPTIC_TAP_HTML}</button>`).join("");

  const otherCheersHtml = (crew.cheers ?? []).filter((cheer) => cheer.to === member.id && cheer.day === getTodayCentralDate() && cheer.from !== getMyProfile().id)
    .map((cheer) => ({ emoji: cheer.emoji, fromMember: crew.members.find((eachMember) => eachMember.id === cheer.from) })).filter((cheer) => cheer.fromMember)
    .map(({ emoji, fromMember }) => `<span>${buildAvatarHtml(fromMember, { size: 24 })}${escapeHtml(emoji)}</span>`).join("");

  const recentHtml = (member.recent ?? []).slice(0, 8).map((workout) => buildInfoRowHtml({
    name: workout.title, color: getSharedWorkoutColor(workout), moveId: findMoveIdForActivityType(workout.typeId, workout.typeName),
    detailHtml: escapeHtml([describeRecentDay(workout.day), workout.minutes && `${Math.round(workout.minutes)} min`].filter(Boolean).join(" · ")), rightHtml: "",
  })).join("");

  const sharedWorkoutsHtml = getSharedWorkoutsFrom(crew.code, member.id).map(({ workout }, sharedIndex) => {
    const { name: typeName, color } = getTrainingLook(workout.activityTypeId, workout.name);
    return `
      <div class="session-row" style="--type-color:${color}">
        <div class="session-row-main">${buildSoftFigureHtml(findMoveIdForActivityType(workout.activityTypeId, workout.activityTypeName), color)}
          <span class="session-row-text"><strong>${escapeHtml(workout.name)}</strong><small>${escapeHtml(findActivityType(workout.activityTypeId) ? typeName : workout.activityTypeName ?? typeName)}</small></span></div>
        <button class="pill-button copy-shared" data-action="copy-shared" data-index="${sharedIndex}">Copy</button>
      </div>`;
  }).join("");
  loadCrewSharedWorkouts(crew.code).then((hasChanged) => { if (hasChanged && openMemberSheetFor?.memberId === member.id) drawMemberSheet(); });

  openInfoSheet(member.name, `
    <div class="member-hero">
      ${buildAvatarHtml(member, { size: 84, doneDays, goal, isOut })}
      <div class="member-facts">
        <span><b>${isOut ? "Out" : `${doneDays}/${goal}`}</b><small>${isOut ? "this week" : "days"}</small></span>
        <span>${buildFlameSvg(theirStreak.count, isOut ? "out" : theirStreak.state, "medium")}<small>${theirStreak.longest > theirStreak.count ? `best ${theirStreak.longest}` : theirStreak.count === 1 ? "week" : "weeks"}</small></span>
      </div>
    </div>
    <div class="member-week">
      <span class="week-dots letters">${DAY_LETTERS.map((dayLetter) => `<i>${dayLetter}</i>`).join("")}</span>
      ${buildWeekDotsHtml(member.days ?? [], member.color)}
    </div>
    <div class="cheer-buttons">${cheerButtonsHtml}</div>
    ${otherCheersHtml ? `<div class="cheers-received">${otherCheersHtml}</div>` : ""}
    ${recentHtml ? `<p class="sheet-label">Lately</p><div class="member-list">${recentHtml}</div>` : ""}
    ${sharedWorkoutsHtml ? `<p class="sheet-label">Workouts to copy</p><div class="member-list">${sharedWorkoutsHtml}</div>` : ""}`);
}

// "Today", "Yesterday", "Mon, Dec 14"
function describeRecentDay(day) {
  if (day === getTodayCentralDate()) return "Today";
  if (day === addDaysToDate(getTodayCentralDate(), -1)) return "Yesterday";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

function computeWeeklyPersonalStreakOf(member) {
  return computePersonalStreak({ workoutDates: member.days ?? [], weeklyGoals: member.goals ?? {}, outWeeks: member.outWeeks ?? [] });
}

// ============================================================
// Buttons
// ============================================================

// Runs something that needs the server. While it runs its button is off; what goes wrong shows on the tab and in the open sheet.
async function runCrewTask(task, taskButton = null) {
  crewMessage = "";
  if (taskButton) taskButton.disabled = true;
  try {
    await task();
  } catch (error) {
    crewMessage = error.isOffline ? "You're offline" : error.message;
  }
  if (taskButton) taskButton.disabled = false;
  redrawCurrentTab();
  showCrewMessage();
}

function showCrewMessage() {
  for (const messageElement of document.querySelectorAll(".crew-message")) messageElement.textContent = crewMessage;
}

function askNameThen(goOn) {
  if (getMyProfile()) { goOn(); return; }
  runAfterProfileSaved = goOn;
  drawProfileSheet("Next");
}

function startCrew(taskButton) {
  return runCrewTask(async () => {
    openCrewCode = (await createCrew()).code;
    drawInviteSheet();
  }, taskButton);
}

// The button lights up right away and goes dark again if the server didn't get it.
async function toggleCheer(cheerButton, crewCode, memberId, emoji) {
  const isTurningOn = !cheerButton.classList.contains("sent");
  cheerButton.classList.toggle("sent", isTurningOn);
  buzz();
  if (isTurningOn) popConfetti(cheerButton.getBoundingClientRect(), 10);
  try {
    await sendCheer(crewCode, memberId, emoji, isTurningOn);
  } catch (error) {
    cheerButton.classList.toggle("sent", !isTurningOn);
    showToast(error.isOffline ? "You're offline" : "That didn't send");
  }
}

// Press and hold a friend: all three cheers.
setRowActionsFinder("crewmate", (rowId) => {
  const [, crewCode, memberId] = rowId.split(":");
  const crew = findMyCrew(crewCode);
  const member = crew?.members?.find((eachMember) => eachMember.id === memberId);
  if (!member) return null;
  const sentEmojis = getMyCheersToday(crew, memberId);
  return {
    title: member.name, runDone: null,
    actions: CHEERS.map(({ emoji, label }) => ({
      id: `cheer-${emoji}`, label: `${emoji}  ${label}`, isPicked: sentEmojis.includes(emoji),
      run: async () => {
        try { await sendCheer(crewCode, memberId, emoji, !sentEmojis.includes(emoji)); } catch { showToast("That didn't send"); }
        redrawCurrentTab({ onlyTab: "crew" });
      },
    })),
  };
});

document.addEventListener("click", async (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const { action, code, member, emoji } = actionButton.dataset;

  if (action === "open-streak") drawStreakSheet();
  if (action === "set-goal") { setMyWeeklyGoal(Number(actionButton.dataset.goal)); drawStreakSheet(); redrawCurrentTab(); refreshAllCrews(); }
  if (action === "toggle-out") { toggleMeOutThisWeek(); drawStreakSheet(); redrawCurrentTab(); refreshAllCrews(); }
  if (action === "close-info") closeInfoSheet();

  if (action === "edit-profile") { runAfterProfileSaved = null; drawProfileSheet(); }
  if (action === "pick-color") {
    for (const swatch of document.querySelectorAll(".swatch")) swatch.classList.toggle("selected", swatch === actionButton);
    document.querySelector(".profile-preview .avatar").style.setProperty("--avatar-color", actionButton.dataset.color);
  }
  if (action === "save-profile") {
    const typedName = document.getElementById("profile-name-input").value.trim();
    if (!typedName) { document.getElementById("profile-name-input").focus(); return; }
    saveMyProfile(typedName, document.querySelector(".swatch.selected").dataset.color);
    closeInfoSheet();
    const goOn = runAfterProfileSaved ?? (() => runCrewTask(refreshAllCrews));
    runAfterProfileSaved = null;
    goOn();
  }

  if (action === "open-crew") { openCrewCode = code; crewMessage = ""; redrawCurrentTab(); }
  if (action === "open-crew-streak") drawCrewStreakSheet();
  if (action === "open-invite") drawInviteSheet();
  if (action === "open-crew-settings") { crewMessage = ""; drawCrewSettingsSheet(); }
  if (action === "toggle-sharing") { setSharingDetails(!isSharingDetails()); drawCrewSettingsSheet(); runCrewTask(refreshAllCrews); }
  if (action === "start-crew") askNameThen(() => startCrew(actionButton));
  if (action === "show-join") askNameThen(() => { crewMessage = ""; drawJoinSheet(); });
  if (action === "join-crew") {
    runCrewTask(async () => {
      const typedCode = readTypedCrewCode();
      if (!isValidCrewCode(typedCode)) throw new Error("That code doesn't look right");
      const joinedCrew = await joinCrew(typedCode);
      if (!joinedCrew) throw new Error("No crew has that code");
      openCrewCode = joinedCrew.code;
      closeInfoSheet();
      celebrate(1);
    }, actionButton);
  }
  if (action === "use-grace") runCrewTask(() => useGracePass(code), actionButton);
  if (action === "share-code") shareCrewCode(code);
  if (action === "copy-code") copyCrewCode(code);
  if (action === "rename-crew") { crewMessage = ""; drawRenameSheet(); }
  if (action === "save-crew-name") {
    runCrewTask(async () => {
      await renameCrew(code, document.getElementById("crew-name-input").value);
      closeInfoSheet();
    }, actionButton);
  }
  if (action === "leave-crew") {
    if (!actionButton.dataset.isSure) {
      actionButton.dataset.isSure = "1";
      actionButton.querySelector(".fold-label").textContent = "Tap again to leave";
      return;
    }
    runCrewTask(async () => { await leaveCrew(code); openCrewCode = null; closeInfoSheet(); }, actionButton);
  }

  if (action === "open-member") { openMemberSheetFor = { crewCode: code, memberId: member }; drawMemberSheet(); }
  if (action === "quick-cheer") toggleCheer(actionButton, code, member, emoji);
  if (action === "cheer") {
    await toggleCheer(actionButton, openMemberSheetFor.crewCode, openMemberSheetFor.memberId, emoji);
    redrawCurrentTab({ onlyTab: "crew" });
  }
  if (action === "copy-shared") {
    const sharedList = getSharedWorkoutsFrom(openMemberSheetFor.crewCode, openMemberSheetFor.memberId);
    copySharedWorkoutToMine(sharedList[Number(actionButton.dataset.index)].workout);
    actionButton.textContent = "Copied ✓";
    actionButton.disabled = true;
  }
});

// Return on the keyboard does what the big button does.
infoSheetElement().addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !event.target.matches("#crew-code-input, #crew-name-input, #profile-name-input")) return;
  event.preventDefault();
  infoSheetElement().querySelector(".popup-bar .primary-button").click();
});

async function copyCrewCode(crewCode) {
  try {
    await navigator.clipboard.writeText(formatCrewCode(crewCode));
    document.querySelector(".invite-code-big small").textContent = "Copied ✓";
  } catch {}
}

async function shareCrewCode(crewCode) {
  const shareText = `Join my workout crew: ${formatCrewCode(crewCode)}\n${location.origin}${location.pathname}`;
  if (!navigator.share) { copyCrewCode(crewCode); return; }
  try { await navigator.share({ text: shareText }); } catch {}
}

// Tapping the dark area around the sheet closes it.
document.addEventListener("click", (event) => {
  if (event.target === infoSheetElement()) closeInfoSheet();
});

// Pull fresh crew data now and every 30 seconds while the Crew tab is open.
export function refreshCrewsInBackground() {
  if (!isCrewServerReady() || !getMyProfile()) return;
  refreshAllCrews().then(() => {
    redrawCurrentTab({ onlyTab: "crew" });
    if (openMemberSheetFor && !infoSheetElement().hidden) drawMemberSheet();
  });
}
setInterval(() => { if (!document.hidden) refreshCrewsInBackground(); }, 30000);

// ============================================================
// Confetti when a workout is logged (bigger when it hits the weekly goal)
// ============================================================

const CONFETTI_COLORS = ["#f2482f", "#ee8a1f", "#e0b21f", "#1fa35b", "#3d9be9", "#6c4ee6"];

export function popConfetti(fromRectangle, pieceCount) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const startX = fromRectangle.left + fromRectangle.width / 2;
  const startY = fromRectangle.top + fromRectangle.height / 2;
  for (let pieceIndex = 0; pieceIndex < pieceCount; pieceIndex++) {
    const piece = document.createElement("i");
    piece.className = "confetti-piece";
    const pieceSize = 6 + Math.random() * 6;
    piece.style.cssText = `left:${startX}px;top:${startY}px;width:${pieceSize}px;height:${pieceSize * (Math.random() < 0.5 ? 1 : 1.8)}px;` +
      `background:${CONFETTI_COLORS[pieceIndex % CONFETTI_COLORS.length]};border-radius:${Math.random() < 0.4 ? "50%" : "2px"}`;
    document.body.append(piece);
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.2;
    const speed = 80 + Math.random() * 120;
    const moveX = Math.cos(angle) * speed;
    const moveY = Math.sin(angle) * speed;
    piece.animate([
      { transform: "translate(-50%,-50%) scale(.4)", opacity: 1 },
      { transform: `translate(calc(-50% + ${moveX}px), calc(-50% + ${moveY}px)) rotate(200deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${moveX * 1.2}px), calc(-50% + ${moveY + 160}px)) rotate(400deg)`, opacity: 0 },
    ], { duration: 1000 + Math.random() * 400, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = () => piece.remove();
  }
}

// How big a burst a log gets: 0 a small one, 1 a medium one, 2 a big one from three spots.
export function celebrate(size) {
  const middleOfScreen = { left: innerWidth / 2, top: innerHeight * 0.55, width: 0, height: 0 };
  buzz(size === 2 ? [15, 60, 40] : 15);
  if (size < 2) { popConfetti(middleOfScreen, size ? 32 : 18); return; }
  popConfetti({ ...middleOfScreen, left: innerWidth * 0.25 }, 24);
  popConfetti({ ...middleOfScreen, left: innerWidth * 0.75 }, 24);
  setTimeout(() => popConfetti(middleOfScreen, 28), 160);
}
