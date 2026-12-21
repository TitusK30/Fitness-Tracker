// Small totals and pictures for a set of workouts: big-number tiles and a Mon-Sun activity grid.
// Used by Today ("This week") and History (each week's totals, the 12-week grid on top).
import { findActivityType, getSwimYards } from "./store.js";
import { getCentralDate, getTodayCentralDate, getMondayOfThisCentralWeek, addDaysToDate } from "./dates.js";

// The Monday (Central time) of the week a "YYYY-MM-DD" date falls in.
export function getMondayOfDate(centralDate) {
  const sundayIsZero = new Date(`${centralDate}T12:00:00Z`).getUTCDay();
  const daysSinceMonday = sundayIsZero === 0 ? 6 : sundayIsZero - 1;
  return addDaysToDate(centralDate, -daysSinceMonday);
}

// Workouts, minutes, miles and swim yards added up.
export function addUpWorkouts(workouts) {
  const totals = { workoutCount: workouts.length, minutes: 0, miles: 0, swimYards: 0 };
  for (const workout of workouts) {
    totals.minutes += workout.durationMinutes || 0;
    totals.miles += Number(workout.details?.distance_miles) || 0;
    totals.swimYards += getSwimYards(workout.details);
  }
  return totals;
}

// 95 → "1h 35m", 40 → "40m"
export function formatMinutesShort(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = Math.round(totalMinutes % 60);
  if (!hours) return `${minutes}m`;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

// Big numbers with a tiny word under each. Tiles with nothing in them are left out (except workouts).
export function buildTotalsTilesHtml(totals, { isCompact = false } = {}) {
  const tiles = [
    { value: totals.workoutCount, unit: totals.workoutCount === 1 ? "workout" : "workouts", color: "var(--action)" },
    totals.minutes && { value: formatMinutesShort(totals.minutes), unit: "time", color: "var(--blue)" },
    totals.miles && { value: Math.round(totals.miles * 10) / 10, unit: "miles", color: "#1fa35b" },
    totals.swimYards && { value: totals.swimYards.toLocaleString("en-US"), unit: "yards", color: "#2382e0" },
  ].filter(Boolean);
  return `
    <div class="totals-tiles ${isCompact ? "is-compact" : ""}">
      ${tiles.map((tile) => `
        <div class="totals-tile" style="--tile-color:${tile.color}">
          <b>${tile.value}</b><small>${tile.unit}</small>
        </div>`).join("")}
    </div>`;
}

// A grid of little squares, one per day (rows Mon-Sun, a column per week, newest week on the right).
// A day you worked out is filled with that workout's type color; more workouts = brighter.
export function buildActivityGridHtml(workouts, numberOfWeeks = 12) {
  const workoutsByDate = new Map();
  for (const workout of workouts) {
    const centralDate = getCentralDate(workout.performedAt);
    if (!workoutsByDate.has(centralDate)) workoutsByDate.set(centralDate, []);
    workoutsByDate.get(centralDate).push(workout);
  }
  const todayDate = getTodayCentralDate();
  const firstMonday = addDaysToDate(getMondayOfThisCentralWeek(), -7 * (numberOfWeeks - 1));
  let cellsHtml = "";
  for (let weekIndex = 0; weekIndex < numberOfWeeks; weekIndex += 1) {
    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      const cellDate = addDaysToDate(firstMonday, weekIndex * 7 + dayIndex);
      const workoutsThatDay = workoutsByDate.get(cellDate) ?? [];
      const typeColor = workoutsThatDay.length ? findActivityType(workoutsThatDay[0].activityTypeId)?.color ?? "#5b6b78" : "";
      const cellStyle = typeColor ? `style="background:${typeColor};opacity:${Math.min(0.65 + workoutsThatDay.length * 0.2, 1)}"` : "";
      const cellClass = [cellDate === todayDate && "is-today", cellDate > todayDate && "is-future"].filter(Boolean).join(" ");
      cellsHtml += `<span class="activity-cell ${cellClass}" ${cellStyle}></span>`;
    }
  }
  return `
    <div class="activity-grid-wrap">
      <div class="activity-grid-days"><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span><span>S</span></div>
      <div class="activity-grid" style="--weeks:${numberOfWeeks}">${cellsHtml}</div>
    </div>`;
}
