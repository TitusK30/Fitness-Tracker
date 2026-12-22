// "Share my week": draws one week as a picture (1080 x 1350) you can send to your crew.
// It is made on this phone and goes nowhere until you tap Share. With "Share workout details" off,
// it only shows which days you worked out and your streak.
import { getSwimUnitName, toShownSwim } from "./units.js";
import { data, getWorkoutLook } from "./store.js";
import { getCentralDate, addDaysToDate } from "./dates.js";
import { getMyProfile, isSharingDetails } from "./crew.js";
import { addUpWorkouts, formatMinutesShort } from "./week-stats.js";
import { openInfoSheet } from "./sheets.js";
import { getMyPersonalStreak, FLAME_PATH, FLAME_CORE_PATH } from "./crew-screens.js";

const IMAGE_WIDTH = 1080;
const IMAGE_HEIGHT = 1350;
const SIDE_MARGIN = 90;
const TEXT_COLOR = "#f2f5f7";
const MUTED_COLOR = "#8c9ba7";
const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

let shareableFile = null;
let previewUrl = null;

function formatShortDate(centralDate) {
  return new Date(`${centralDate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}

// Everything the picture shows, worked out before any drawing.
function gatherWeek(mondayDate) {
  const weekDates = DAY_LETTERS.map((dayLetter, dayIndex) => addDaysToDate(mondayDate, dayIndex));
  const hasDetails = isSharingDetails();
  const plainColor = getMyProfile()?.color ?? "#3d9be9";
  const workoutsByDay = weekDates.map((date) => data.workouts.filter((workout) => getCentralDate(workout.performedAt) === date));
  const colorsByDay = workoutsByDay.map((workouts) =>
    [...new Set(workouts.map((workout) => (hasDetails ? getWorkoutLook(workout).color : plainColor)))]);

  const totals = addUpWorkouts(workoutsByDay.flat());
  const activeDays = workoutsByDay.filter((workouts) => workouts.length > 0).length;
  const bigNumbers = [{ value: String(activeDays), label: activeDays === 1 ? "day" : "days" }];
  if (hasDetails) {
    bigNumbers.push({ value: String(totals.workoutCount), label: totals.workoutCount === 1 ? "workout" : "workouts" });
    if (totals.minutes) bigNumbers.push({ value: formatMinutesShort(totals.minutes), label: "time" });
    if (totals.miles) bigNumbers.push({ value: String(Math.round(totals.miles * 10) / 10), label: "miles" });
    if (totals.swimYards) bigNumbers.push({ value: toShownSwim(totals.swimYards).toLocaleString("en-US"), label: getSwimUnitName().toLowerCase() });
  }

  const sportsByName = new Map();
  if (hasDetails) {
    for (const workout of workoutsByDay.flat()) {
      const { name, color } = getWorkoutLook(workout);
      sportsByName.set(name, { name, color, count: (sportsByName.get(name)?.count ?? 0) + 1 });
    }
  }
  return {
    name: getMyProfile()?.name, dateText: `${formatShortDate(weekDates[0])} – ${formatShortDate(weekDates[6])}`,
    colorsByDay, bigNumbers, sports: [...sportsByName.values()].slice(0, 6), streakWeeks: getMyPersonalStreak().count,
  };
}


// ============================================================
// Drawing
// ============================================================

function drawText(context, text, x, y, { size, color = TEXT_COLOR, align = "left", family = "Barlow Semi Condensed", weight = 700, maxWidth }) {
  context.font = `${weight} ${size}px "${family}", sans-serif`;
  context.fillStyle = color;
  context.textAlign = align;
  context.fillText(text, x, y, maxWidth);
}

function drawBackground(context, glowColors) {
  const nightGradient = context.createLinearGradient(0, 0, 0, IMAGE_HEIGHT);
  nightGradient.addColorStop(0, "#1559a3");
  nightGradient.addColorStop(0.42, "#0f2a42");
  nightGradient.addColorStop(1, "#0b141a");
  context.fillStyle = nightGradient;
  context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  glowColors.slice(0, 2).forEach((color, glowIndex) => {
    const centerX = glowIndex === 0 ? IMAGE_WIDTH : 0;
    const centerY = glowIndex === 0 ? 760 : 1250;
    const glow = context.createRadialGradient(centerX, centerY, 0, centerX, centerY, 620);
    glow.addColorStop(0, `${color}55`);
    glow.addColorStop(1, `${color}00`);
    context.fillStyle = glow;
    context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  });
}

// One day: a circle in its sport's color, sliced evenly when the day had several sports, or faint when empty.
function drawDayDot(context, colors, centerX, centerY, radius) {
  if (colors.length === 0) {
    context.fillStyle = "rgba(255, 255, 255, 0.12)";
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, 2 * Math.PI);
    context.fill();
    return;
  }
  colors.forEach((color, colorIndex) => {
    const sliceAngle = (2 * Math.PI) / colors.length;
    const startAngle = -Math.PI / 2 + colorIndex * sliceAngle;
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(centerX, centerY);
    context.arc(centerX, centerY, radius, startAngle, startAngle + sliceAngle);
    context.fill();
  });
  context.strokeStyle = "#fff";
  context.lineWidth = 9;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(centerX - 19, centerY + 2);
  context.lineTo(centerX - 5, centerY + 16);
  context.lineTo(centerX + 21, centerY - 14);
  context.stroke();
}

function drawFlame(context, x, y, scale) {
  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.fillStyle = "#ff9a1f";
  context.fill(new Path2D(FLAME_PATH));
  context.fillStyle = "#ffd25a";
  context.fill(new Path2D(FLAME_CORE_PATH));
  context.restore();
}

async function drawWeekImage(week) {
  await Promise.all([document.fonts.load('700 40px "Barlow Semi Condensed"'), document.fonts.load('600 40px "Barlow"')]);
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const context = canvas.getContext("2d");
  const contentWidth = IMAGE_WIDTH - 2 * SIDE_MARGIN;
  drawBackground(context, [...new Set(week.colorsByDay.flat())]);

  drawText(context, week.name ? `${week.name}’s week` : "My week", SIDE_MARGIN, 190, { size: 104, maxWidth: contentWidth });
  drawText(context, week.dateText, SIDE_MARGIN, 252, { size: 42, color: "#c4d6ea", family: "Barlow", weight: 600 });

  const dotRadius = 50;
  week.colorsByDay.forEach((colors, dayIndex) => {
    const centerX = SIDE_MARGIN + dotRadius + dayIndex * ((contentWidth - 2 * dotRadius) / 6);
    drawText(context, DAY_LETTERS[dayIndex], centerX, 372, { size: 34, color: "#c4d6ea", align: "center", family: "Barlow", weight: 600 });
    drawDayDot(context, colors, centerX, 446, dotRadius);
  });

  // Big numbers, two to a row, each with its small grey word under it
  week.bigNumbers.forEach(({ value, label }, numberIndex) => {
    const x = SIDE_MARGIN + (numberIndex % 2) * (contentWidth / 2);
    const y = 690 + Math.floor(numberIndex / 2) * 184;
    drawText(context, value, x, y, { size: 124, maxWidth: contentWidth / 2 - 30 });
    drawText(context, label, x, y + 46, { size: 36, color: MUTED_COLOR, family: "Barlow", weight: 600 });
  });

  if (week.streakWeeks > 0) {
    drawFlame(context, SIDE_MARGIN, 1192, 2.4);
    drawText(context, `${week.streakWeeks} week streak`, SIDE_MARGIN + 100, 1252, { size: 48 });
  }

  // Which color is which sport: right-hand side of the bottom, two to a row
  week.sports.forEach((sport, sportIndex) => {
    const x = IMAGE_WIDTH / 2 + (sportIndex % 2) * (contentWidth / 4);
    const y = 1192 + Math.floor(sportIndex / 2) * 46;
    context.fillStyle = sport.color;
    context.beginPath();
    context.arc(x + 11, y - 11, 11, 0, 2 * Math.PI);
    context.fill();
    drawText(context, `${sport.name} ${sport.count}`, x + 34, y, { size: 32, color: "#c4d6ea", family: "Barlow", weight: 600, maxWidth: contentWidth / 4 - 44 });
  });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}


// ============================================================
// The sheet: see the picture first, then share it
// ============================================================

// iPhone only opens its share menu straight from a tap, so the picture is ready before the Share button shows.
async function openWeekShareSheet(mondayDate) {
  const imageBlob = await drawWeekImage(gatherWeek(mondayDate));
  shareableFile = new File([imageBlob], `my-week-${mondayDate}.png`, { type: "image/png" });
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(imageBlob);
  openInfoSheet("My week", `
    <img class="week-share-image" src="${previewUrl}" alt="Picture of my week">
    <div class="popup-bar"><button class="primary-button" data-week-share="send">Share</button></div>`);
}

async function sendWeekImage() {
  if (navigator.canShare?.({ files: [shareableFile] })) {
    try { await navigator.share({ files: [shareableFile] }); } catch { /* closed the share menu */ }
    return;
  }
  const downloadLink = document.createElement("a"); // no share menu (a computer): save the picture instead
  downloadLink.href = previewUrl;
  downloadLink.download = shareableFile.name;
  downloadLink.click();
}

document.addEventListener("click", (event) => {
  const shareButton = event.target.closest("[data-week-share]");
  if (!shareButton) return;
  if (shareButton.dataset.weekShare === "send") sendWeekImage();
  else openWeekShareSheet(shareButton.dataset.monday);
});
