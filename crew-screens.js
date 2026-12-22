// The streak flame, the streak sheet, the Crew tab and the confetti, modeled on the Holy Bible app's
// streaks and "Together" page. Mostly pictures: flames, rings, avatars and dots, with very few words.
import { data, saveData, findActivityType, getTrainingLook } from "./store.js";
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
import { buzz } from "./haptics.js";
import { buildHeaderBandHtml, buildFigureStageHtml, redrawCurrentTab } from "./app.js";

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const infoSheetElement = () => document.getElementById("info-sheet");

// ============================================================
// My weekly goal, out weeks, and personal streak
// ============================================================

export function getMyWeeklyGoal() {
  return getGoalForWeek(data.weeklyGoals, getMondayOfThisCentralWeek());
}

function setMyWeeklyGoal(goalDays) {
  data.weeklyGoals = { ...(data.weeklyGoals ?? {}), [getMondayOfThisCentralWeek()]: goalDays };
  saveData();
}

function isMeOutThisWeek() {
  return (data.outWeeks ?? []).includes(getMondayOfThisCentralWeek());
}

// "Out this week" can only be set or cleared before the week ends, so only this week is ever changed.
function toggleMeOutThisWeek() {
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
const FULL_GROWN_WEEKS = 12;
const SPARK_SPOTS = [{ weeks: 4, x: 27, y: 9 }, { weeks: 8, x: 5, y: 7 }, { weeks: 12, x: 23, y: 1 }];
let flameIdCounter = 0;

// A flame with the streak number inside. It grows a little every week up to 12, and a lit one throws a spark at 4, 8 and 12 weeks.
// state: "done" lit, "risk" ice, "out" dashed, "due" waiting ember.
export function buildFlameSvg(count, state, extraClass = "") {
  const clipId = `flame-clip-${++flameIdCounter}`;
  const look = { done: "lit", risk: "ice", out: "paused" }[state] ?? "wait";
  const numberText = String(count);
  const fontSize = numberText.length >= 3 ? 8.8 : 11;
  const insideHtml = look === "lit"
    ? `<g clip-path="url(#${clipId})"><rect class="flame-fill" width="32" height="37"/><path class="flame-core" d="${FLAME_CORE_PATH}"/></g>`
    : look === "ice"
      ? `<path class="flame-ice" d="${FLAME_PATH}"/><path class="flame-crack" d="M16.4 2.4l-1.5 5.2 2.1 3-2.6 4.4 2.2 2.8-1.9 3.4"/>`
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
      ${isGoalMet ? `<span class="avatar-badge">✓</span>` : isOut ? `<span class="avatar-badge out">✈</span>` : ""}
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

export function openInfoSheet(innerHtml) {
  infoSheetElement().querySelector(".info-sheet-body").innerHTML = innerHtml;
  infoSheetElement().hidden = false;
}

function closeInfoSheet() {
  infoSheetElement().hidden = true;
  openMemberSheetFor = null;
}

let openMemberSheetFor = null; // { crewCode, memberId } while a friend's sheet is open

function drawStreakSheet() {
  const streak = getMyPersonalStreak();
  const weeklyGoal = getMyWeeklyGoal();
  const isOut = isMeOutThisWeek();
  openInfoSheet(`
    <div class="streak-hero">
      ${buildFlameSvg(streak.count, isOut ? "out" : streak.state, "big")}
      <div><b class="streak-number">${streak.count}</b><span class="streak-unit">${streak.count === 1 ? "week" : "weeks"}</span>
      ${streak.longest > streak.count ? `<span class="streak-best">🏆 ${streak.longest}</span>` : ""}</div>
    </div>
    ${buildMilestoneBadgesHtml(streak.longest)}
    <p class="sheet-label">Days a week</p>
    <div class="goal-picker">${[1, 2, 3, 4, 5, 6, 7].map((goalDays) => `
      <button class="${goalDays <= weeklyGoal ? "on" : ""}" data-action="set-goal" data-goal="${goalDays}">${goalDays}</button>`).join("")}</div>
    <button class="switch-row" data-action="toggle-out">
      <span class="switch-icon">✈</span><span class="switch-text">Out this week</span>
      <span class="switch ${isOut ? "on" : ""}"></span>
    </button>`);
}

function drawProfileSheet() {
  const profile = getMyProfile();
  const chosenColor = profile?.color ?? PROFILE_COLORS[Math.floor(Math.random() * PROFILE_COLORS.length)];
  openInfoSheet(`
    <div class="profile-form">
      <div class="profile-preview">${buildAvatarHtml({ name: profile?.name || "?", color: chosenColor }, { size: 72 })}</div>
      <input id="profile-name-input" placeholder="Your name" maxlength="30" value="${escapeHtml(profile?.name ?? "")}">
      <div class="color-swatches">${PROFILE_COLORS.map((color) => `
        <button class="swatch ${color === chosenColor ? "selected" : ""}" style="background:${color}" data-action="pick-color" data-color="${color}" aria-label="Color"></button>`).join("")}</div>
      <button class="primary-button" data-action="save-profile">Save</button>
    </div>`);
}

// ============================================================
// Today: the flame next to the ring
// ============================================================

export function buildTodayStreakButtonHtml() {
  const streak = getMyPersonalStreak();
  return `<button class="flame-button" data-action="open-streak" aria-label="Streak">${buildFlameSvg(streak.count, isMeOutThisWeek() ? "out" : streak.state)}</button>`;
}

// ============================================================
// Crew tab
// ============================================================

let openCrewCode = null;      // a crew's own page, or null for the list
let isJoiningWithCode = false;
let crewMessage = "";

// Everyone in a crew, with this week worked out from the shared data, in one shape.
function getCrewView(crew) {
  const streak = computeCrewStreak(crew);
  const members = (crew.members ?? []).map((member, memberIndex) => ({ ...member, ...streak.peopleThisWeek[memberIndex] }));
  return { streak, members };
}

export function drawCrewTab() {
  if (!isCrewServerReady()) {
    return `${buildHeaderBandHtml("Crew")}
      <div class="tab-body empty-state">${buildFigureStageHtml("jumpingjack", "medium")}<p>Crews are almost ready</p></div>`;
  }
  const profile = getMyProfile();
  if (!profile) {
    return `${buildHeaderBandHtml("Crew")}
      <div class="tab-body"><div class="card hero-card">${buildFigureStageHtml("jumpingjack", "medium")}
        <button class="primary-button" data-action="edit-profile">Pick a name and color</button></div></div>`;
  }
  const openCrew = findMyCrew(openCrewCode);
  return openCrew ? drawOneCrew(openCrew) : drawCrewList(profile);
}

function drawCrewList(profile) {
  const crews = getMyCrews();
  const todayDate = getTodayCentralDate();

  // Everyone I'm connected to, once each: lit when they worked out today (the Bible app's "who read today" row)
  const seenMemberIds = new Set([profile.id]);
  const glanceHtml = crews.flatMap((crew) => (crew.members ?? []).filter((member) => {
    if (seenMemberIds.has(member.id)) return false;
    seenMemberIds.add(member.id);
    return true;
  }).map((member) => {
    const workedOutToday = (member.days ?? []).includes(todayDate);
    const isCheered = (crew.cheers ?? []).some((cheer) => cheer.from === profile.id && cheer.to === member.id && cheer.day === todayDate && cheer.emoji === "💪");
    return `
    <span class="glance-wrap">
      <button class="glance-person ${workedOutToday ? "worked-out" : ""}" data-action="open-member" data-code="${crew.code}" data-member="${member.id}">
        ${buildAvatarHtml(member, { size: 46 })}<span>${escapeHtml(member.name)}</span>
      </button>
      ${workedOutToday ? `<button class="glance-cheer ${isCheered ? "sent" : ""}" data-action="quick-cheer" data-code="${crew.code}" data-member="${member.id}" aria-label="Cheer ${escapeHtml(member.name)}">💪</button>` : ""}
    </span>`;
  }).join("")).join("");

  const cheersForMe = crews.flatMap((crew) => (crew.cheers ?? [])
    .filter((cheer) => cheer.to === profile.id && cheer.day === todayDate)
    .map((cheer) => ({ member: (crew.members ?? []).find((member) => member.id === cheer.from), emoji: cheer.emoji })).filter((cheer) => cheer.member));

  const crewCardsHtml = crews.map((crew) => {
    const { streak, members } = getCrewView(crew);
    const title = crew.name || members.filter((member) => member.id !== profile.id).map((member) => member.name).join(", ") || "New crew";
    return `
      <button class="card crew-card" data-action="open-crew" data-code="${crew.code}">
        <span class="crew-card-avatars">${members.slice(0, 5).map((member) => buildAvatarHtml(member, { size: 36, doneDays: member.doneDays, goal: member.goal, isOut: member.isOut })).join("")}</span>
        <span class="crew-card-name">${escapeHtml(title)}<small>${streak.isWaitingForFriends ? formatCrewCode(crew.code) : describeCrewWeek(members)}</small></span>
        ${buildFlameSvg(streak.count, streak.state, "medium")}
      </button>`;
  }).join("");

  const joinFormHtml = isJoiningWithCode ? `
    <div class="card join-card">
      <input id="crew-code-input" placeholder="ABCD-EFGH" maxlength="9" autocapitalize="characters" autocomplete="off" spellcheck="false">
      <button class="small-button" data-action="join-crew">Join</button>
    </div>` : "";

  return `
    ${buildHeaderBandHtml("Crew", "", `<button data-action="edit-profile" aria-label="Edit name and color">${buildAvatarHtml(profile, { size: 46 })}</button>`,
      glanceHtml ? `<div class="glance-row">${glanceHtml}</div>` : "")}
    <div class="tab-body">
      ${cheersForMe.map((cheer) => `<div class="nudge-banner">${buildAvatarHtml(cheer.member, { size: 30 })}<span>${cheer.emoji}</span></div>`).join("")}
      ${buildMyWeekCardHtml(profile)}
      ${crews.length ? `<div class="section-label">Crews</div>` : ""}
      ${crewCardsHtml}
      ${joinFormHtml}
      ${crewMessage ? `<p class="error">${escapeHtml(crewMessage)}</p>` : ""}
      <div class="crew-actions">
        <button class="crew-action-tile" data-action="start-crew"><b>+</b><span>Start a crew</span></button>
        <button class="crew-action-tile ${isJoiningWithCode ? "selected" : ""}" data-action="show-join"><b>#</b><span>Join with code</span></button>
      </div>
      <button class="switch-row" data-action="toggle-sharing">
        <span class="switch-icon"><svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><path d="M15 6.5h5.5M18 4l2.5 2.5L18 9"/></svg></span><span class="switch-text">Share workout details</span>
        <span class="switch ${isSharingDetails() ? "on" : ""}"></span>
      </button>
    </div>`;
}

// "2 of 3 done this week": how many have hit their weekly goal (out this week counts as fine).
function describeCrewWeek(members) {
  const doneCount = members.filter((member) => member.isOut || member.daysStillNeeded === 0).length;
  return doneCount === members.length ? "Everyone's in ✓" : `${doneCount} of ${members.length} in this week`;
}

// Crew tab top card: my flame, this week's dots, and days done out of my goal. Tap to change the goal or go out.
function buildMyWeekCardHtml(profile) {
  const streak = getMyPersonalStreak();
  const weeklyGoal = getMyWeeklyGoal();
  const isOut = isMeOutThisWeek();
  const myDates = getMyWorkoutDates();
  const doneDays = countWorkoutDaysInWeek(myDates, getMondayOfThisCentralWeek());
  return `
    <button class="card my-week-card" data-action="open-streak">
      ${buildFlameSvg(streak.count, isOut ? "out" : streak.state, "medium")}
      <span class="my-week-middle">
        <span class="my-week-title">${isOut ? "Out this week ✈" : doneDays >= weeklyGoal ? "Week done ✓" : `${weeklyGoal - doneDays} to go`}</span>
        ${buildWeekDotsHtml(myDates, profile.color)}
      </span>
      <span class="my-week-count"><b>${doneDays}</b><small>/${weeklyGoal}</small></span>
    </button>
    ${doneDays > 0 ? `<button class="quiet-button accent share-week-button" data-week-share="open" data-monday="${getMondayOfThisCentralWeek()}">Share my week</button>` : ""}`;
}

function drawOneCrew(crew) {
  const profile = getMyProfile();
  const { streak, members } = getCrewView(crew);
  const thisMonday = getMondayOfThisCentralWeek();
  const graceUsedThisMonth = (crew.graceWeeks ?? []).find((grace) => grace.week.slice(0, 7) === addDaysToDate(thisMonday, -7).slice(0, 7));

  const heroHtml = `
    <div class="crew-hero">
      ${buildFlameSvg(streak.count, streak.state, "huge")}
      <div class="crew-hero-side">
        <span class="streak-number">${streak.count}</span><span class="streak-unit">${streak.count === 1 ? "week" : "weeks"}</span>
        ${streak.longest > streak.count ? `<span class="streak-best">🏆 ${streak.longest}</span>` : ""}
        <span class="grace-chip ${graceUsedThisMonth ? "used" : ""}" title="Grace pass">🛟</span>
      </div>
    </div>`;

  const membersHtml = members.map((member) => `
    <button class="crew-member" data-action="open-member" data-code="${crew.code}" data-member="${member.id}">
      ${buildAvatarHtml(member, { size: 62, doneDays: member.doneDays, goal: member.goal, isOut: member.isOut })}
      <span>${escapeHtml(member.id === profile.id ? "You" : member.name)}</span>
      <small class="member-to-go ${member.isOut || member.daysStillNeeded === 0 ? "is-in" : ""}">${member.isOut ? "Out" : member.daysStillNeeded === 0 ? "In ✓" : `${member.daysStillNeeded} to go`}</small>
    </button>`).join("");

  const weekBoardHtml = `
    <div class="card week-board">
      <div class="week-board-row header"><span></span><span class="week-dots letters">${DAY_LETTERS.map((dayLetter, dayIndex) => `<i class="${addDaysToDate(thisMonday, dayIndex) === getTodayCentralDate() ? "today" : ""}">${dayLetter}</i>`).join("")}</span></div>
      ${members.map((member) => `
        <div class="week-board-row">${buildAvatarHtml(member, { size: 26 })}${buildWeekDotsHtml(member.days ?? [], member.color)}</div>`).join("")}
    </div>`;

  return `
    ${buildHeaderBandHtml(escapeHtml(crew.name || "Crew"), "", `<button class="header-back" data-action="close-crew" aria-label="Back">‹</button>`, heroHtml)}
    <div class="tab-body">
      ${streak.canUseGracePass ? `<button class="primary-button grace-button" data-action="use-grace" data-code="${crew.code}">🛟 Save last week</button>` : ""}
      <div class="crew-members">${membersHtml}</div>
      ${weekBoardHtml}
      ${buildMilestoneBadgesHtml(streak.longest)}
      <button class="card code-card" data-action="share-code" data-code="${crew.code}">
        <span class="code-text">${formatCrewCode(crew.code)}</span><span class="code-share">Share</span>
      </button>
      ${crewMessage ? `<p class="error">${escapeHtml(crewMessage)}</p>` : ""}
      <div class="crew-footer">
        <button class="quiet-button" data-action="rename-crew" data-code="${crew.code}">✎ Name</button>
        <button class="quiet-button danger" data-action="leave-crew" data-code="${crew.code}">Leave</button>
      </div>
    </div>`;
}

// A friend's sheet: their streak, this week, recent workouts if they share them, and 👊 🔥 💪.
function drawMemberSheet() {
  const crew = findMyCrew(openMemberSheetFor?.crewCode);
  const member = crew?.members?.find((eachMember) => eachMember.id === openMemberSheetFor.memberId);
  if (!member) return closeInfoSheet();
  const profile = getMyProfile();
  const isMe = member.id === profile.id;
  const thisMonday = getMondayOfThisCentralWeek();
  const goal = getGoalForWeek(member.goals, thisMonday);
  const doneDays = countWorkoutDaysInWeek(member.days ?? [], thisMonday);
  const isOut = (member.outWeeks ?? []).includes(thisMonday);
  const theirStreak = computeWeeklyPersonalStreakOf(member);
  const todayDate = getTodayCentralDate();

  const cheersToThemToday = (crew.cheers ?? []).filter((cheer) => cheer.to === member.id && cheer.day === todayDate);
  const cheerButtonsHtml = isMe ? "" : `<div class="cheer-buttons">${["👊", "🔥", "💪"].map((emoji) => {
    const isSentByMe = cheersToThemToday.some((cheer) => cheer.from === profile.id && cheer.emoji === emoji);
    return `<button class="cheer ${isSentByMe ? "sent" : ""}" data-action="cheer" data-emoji="${emoji}">${emoji}</button>`;
  }).join("")}</div>`;

  const cheersForThemHtml = cheersToThemToday.length
    ? `<div class="cheers-received">${cheersToThemToday.map((cheer) => {
        const fromMember = crew.members.find((eachMember) => eachMember.id === cheer.from);
        return `<span>${fromMember ? buildAvatarHtml(fromMember, { size: 22 }) : ""}${cheer.emoji}</span>`;
      }).join("")}</div>` : "";

  const recentHtml = (member.recent ?? []).slice(0, 8).map((workout) => `
    <div class="recent-workout"><span class="type-pill" style="background:${escapeHtml(findActivityType(workout.typeId) ? getTrainingLook(workout.typeId, workout.title).color : workout.color)}">${escapeHtml(workout.typeName)}</span>
      <span class="recent-title">${escapeHtml(workout.title)}</span><span class="muted">${escapeHtml(workout.day.slice(5).replace("-", "/"))}</span></div>`).join("");

  const sharedWorkoutsHtml = isMe ? "" : getSharedWorkoutsFrom(crew.code, member.id).map((shared, sharedIndex) => `
    <div class="recent-workout shared-workout"><span class="type-pill" style="background:${getTrainingLook(shared.workout.activityTypeId, shared.workout.name).color}">${escapeHtml(findActivityType(shared.workout.activityTypeId)?.name ?? shared.workout.activityTypeName ?? "Workout")}</span>
      <span class="recent-title">${escapeHtml(shared.workout.name)}</span>
      <button class="copy-shared" data-action="copy-shared" data-index="${sharedIndex}" aria-label="Copy to my workouts">＋</button></div>`).join("");
  if (!isMe) loadCrewSharedWorkouts(crew.code).then((hasChanged) => { if (hasChanged && openMemberSheetFor?.memberId === member.id) drawMemberSheet(); });

  openInfoSheet(`
    <div class="member-hero">
      ${buildAvatarHtml(member, { size: 84, doneDays, goal, isOut })}
      <div><h2 class="display-title">${escapeHtml(isMe ? "You" : member.name)}</h2>
        <div class="member-streak">${buildFlameSvg(theirStreak.count, isOut ? "out" : theirStreak.state, "medium")}
        ${theirStreak.longest > theirStreak.count ? `<span class="streak-best">🏆 ${theirStreak.longest}</span>` : ""}</div></div>
    </div>
    <div class="member-week">${buildWeekDotsHtml(member.days ?? [], member.color)}</div>
    ${cheersForThemHtml}
    ${cheerButtonsHtml}
    ${sharedWorkoutsHtml ? `<div class="recent-list">${sharedWorkoutsHtml}</div>` : ""}
    ${recentHtml ? `<div class="recent-list">${recentHtml}</div>` : ""}`);
}

function computeWeeklyPersonalStreakOf(member) {
  return computePersonalStreak({ workoutDates: member.days ?? [], weeklyGoals: member.goals ?? {}, outWeeks: member.outWeeks ?? [] });
}

// ============================================================
// Buttons
// ============================================================

async function runCrewTask(task) {
  crewMessage = "";
  try {
    await task();
  } catch (error) {
    crewMessage = error.isOffline ? "You're offline" : error.message;
  }
  redrawCurrentTab();
}

document.addEventListener("click", async (event) => {
  const actionButton = event.target.closest("[data-action]");
  if (!actionButton) return;
  const { action, code, member, emoji } = actionButton.dataset;

  if (action === "open-streak") drawStreakSheet();
  if (action === "set-goal") { setMyWeeklyGoal(Number(actionButton.dataset.goal)); drawStreakSheet(); redrawCurrentTab(); refreshAllCrews(); }
  if (action === "toggle-out") { toggleMeOutThisWeek(); drawStreakSheet(); redrawCurrentTab(); refreshAllCrews(); }
  if (action === "close-info") closeInfoSheet();

  if (action === "edit-profile") drawProfileSheet();
  if (action === "pick-color") {
    for (const swatch of document.querySelectorAll(".swatch")) swatch.classList.toggle("selected", swatch === actionButton);
    document.querySelector(".profile-preview .avatar").style.setProperty("--avatar-color", actionButton.dataset.color);
  }
  if (action === "save-profile") {
    const typedName = document.getElementById("profile-name-input").value.trim();
    if (!typedName) { document.getElementById("profile-name-input").focus(); return; }
    saveMyProfile(typedName, document.querySelector(".swatch.selected").dataset.color);
    closeInfoSheet();
    runCrewTask(refreshAllCrews);
  }

  if (action === "toggle-sharing") { setSharingDetails(!isSharingDetails()); runCrewTask(refreshAllCrews); }
  if (action === "start-crew") runCrewTask(async () => { openCrewCode = (await createCrew()).code; });
  if (action === "show-join") { isJoiningWithCode = !isJoiningWithCode; redrawCurrentTab(); document.getElementById("crew-code-input")?.focus(); }
  if (action === "join-crew") {
    const typedCode = cleanCrewCode(document.getElementById("crew-code-input").value);
    if (!isValidCrewCode(typedCode)) { crewMessage = "That code doesn't look right"; redrawCurrentTab(); return; }
    runCrewTask(async () => {
      const joinedCrew = await joinCrew(typedCode);
      if (!joinedCrew) throw new Error("No crew has that code");
      isJoiningWithCode = false;
      openCrewCode = joinedCrew.code;
    });
  }
  if (action === "open-crew") { openCrewCode = code; crewMessage = ""; redrawCurrentTab(); window.scrollTo(0, 0); }
  if (action === "close-crew") { openCrewCode = null; crewMessage = ""; redrawCurrentTab(); }
  if (action === "use-grace") runCrewTask(() => useGracePass(code));
  if (action === "share-code") shareCrewCode(code);
  if (action === "rename-crew") {
    const newName = prompt("Crew name", findMyCrew(code)?.name ?? "");
    if (newName !== null) runCrewTask(() => renameCrew(code, newName));
  }
  if (action === "leave-crew") {
    if (!actionButton.dataset.isSure) {
      actionButton.dataset.isSure = "1";
      actionButton.textContent = "Tap again to leave";
      return;
    }
    runCrewTask(async () => { await leaveCrew(code); openCrewCode = null; });
  }

  if (action === "open-member") { openMemberSheetFor = { crewCode: code, memberId: member }; drawMemberSheet(); }
  if (action === "quick-cheer") {
    const isAlreadySent = actionButton.classList.contains("sent");
    actionButton.classList.toggle("sent", !isAlreadySent);
    try { await sendCheer(code, member, "💪", !isAlreadySent); } catch { actionButton.classList.toggle("sent", isAlreadySent); }
  }
  if (action === "copy-shared") {
    const sharedList = getSharedWorkoutsFrom(openMemberSheetFor.crewCode, openMemberSheetFor.memberId);
    copySharedWorkoutToMine(sharedList[Number(actionButton.dataset.index)].workout);
    actionButton.textContent = "✓";
    actionButton.disabled = true;
  }
  if (action === "cheer") {
    const crewCode = openMemberSheetFor.crewCode;
    const toMemberId = openMemberSheetFor.memberId;
    const isAlreadySent = actionButton.classList.contains("sent");
    actionButton.classList.toggle("sent", !isAlreadySent);
    if (!isAlreadySent) popConfetti(actionButton.getBoundingClientRect(), 10);
    try { await sendCheer(crewCode, toMemberId, emoji, !isAlreadySent); } catch { actionButton.classList.toggle("sent", isAlreadySent); }
  }
});

async function shareCrewCode(crewCode) {
  const shareText = `Join my workout crew: ${formatCrewCode(crewCode)}\n${location.origin}${location.pathname}`;
  try {
    if (navigator.share) await navigator.share({ text: shareText });
    else { await navigator.clipboard.writeText(formatCrewCode(crewCode)); crewMessage = "Code copied"; redrawCurrentTab(); }
  } catch {}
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

export function showCheerWord(text) {
  const word = document.createElement("div");
  word.className = "cheer-word";
  word.innerHTML = text;
  document.body.append(word);
  word.animate([
    { transform: "translate(-50%,-30%) scale(.5)", opacity: 0 },
    { transform: "translate(-50%,-50%) scale(1.08)", opacity: 1, offset: 0.2 },
    { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: 0.8 },
    { transform: "translate(-50%,-80%) scale(.95)", opacity: 0 },
  ], { duration: 2000, easing: "ease-out" }).onfinish = () => word.remove();
}

// Call with the week's workout-day count before and after a log, and whether it finished the race plan's week.
export function celebrateLoggedWorkout(doneDaysBefore, doneDaysAfter, isRaceWeekJustDone = false) {
  const weeklyGoal = getMyWeeklyGoal();
  const middleOfScreen = { left: innerWidth / 2, top: innerHeight * 0.55, width: 0, height: 0 };
  const isWeeklyGoalJustHit = doneDaysBefore < weeklyGoal && doneDaysAfter >= weeklyGoal;
  buzz(isWeeklyGoalJustHit || isRaceWeekJustDone ? [15, 60, 40] : 15); // a bigger bump when the week's ring fills
  if (isWeeklyGoalJustHit || isRaceWeekJustDone) {
    popConfetti({ ...middleOfScreen, left: innerWidth * 0.25 }, 24);
    popConfetti({ ...middleOfScreen, left: innerWidth * 0.75 }, 24);
    setTimeout(() => popConfetti(middleOfScreen, 28), 160);
    showCheerWord(`${buildFlameSvg(getMyPersonalStreak().count, "done", "medium")}<span>${isRaceWeekJustDone ? "Week done!" : "Weekly goal hit!"}</span>`);
  } else {
    popConfetti(middleOfScreen, 22);
    showCheerWord(`<span>💪</span>`);
  }
}
