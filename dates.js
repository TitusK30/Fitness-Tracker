// Dates are judged in Central time for the whole crew, so a traveling friend never gets a shifted week.
export const CREW_TIME_ZONE = "America/Chicago";

// "YYYY-MM-DD" for a moment, as the calendar date in Central time.
export function getCentralDate(timestamp) {
  return new Date(timestamp).toLocaleDateString("en-CA", { timeZone: CREW_TIME_ZONE });
}

export function getTodayCentralDate() {
  return getCentralDate(new Date());
}

// 1 = Monday ... 7 = Sunday, in Central time.
export function getTodayCentralDayOfWeek() {
  const sundayIsZero = new Date(`${getTodayCentralDate()}T12:00:00Z`).getUTCDay();
  return sundayIsZero === 0 ? 7 : sundayIsZero;
}

export function getMondayOfThisCentralWeek() {
  const todayAtNoonUtc = new Date(`${getTodayCentralDate()}T12:00:00Z`);
  todayAtNoonUtc.setUTCDate(todayAtNoonUtc.getUTCDate() - (getTodayCentralDayOfWeek() - 1));
  return todayAtNoonUtc.toISOString().slice(0, 10);
}

// Whole days from one "YYYY-MM-DD" date to another.
export function countDaysBetween(startDate, endDate) {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  return Math.round((new Date(`${endDate}T12:00:00Z`) - new Date(`${startDate}T12:00:00Z`)) / millisecondsPerDay);
}

export function formatCentralDay(timestamp) {
  return new Date(timestamp).toLocaleDateString("en-US", {
    timeZone: CREW_TIME_ZONE, weekday: "long", month: "short", day: "numeric",
  });
}

export function formatCentralTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString("en-US", {
    timeZone: CREW_TIME_ZONE, hour: "numeric", minute: "2-digit",
  });
}

// <input type="datetime-local"> wants "YYYY-MM-DDTHH:MM" in the phone's own time.
export function toDateTimeLocalValue(dateValue) {
  const localTime = new Date(dateValue.getTime() - dateValue.getTimezoneOffset() * 60 * 1000);
  return localTime.toISOString().slice(0, 16);
}

// "YYYY-MM-DD" plus a number of days, as "YYYY-MM-DD".
export function addDaysToDate(startDate, numberOfDays) {
  const dateAtNoonUtc = new Date(`${startDate}T12:00:00Z`);
  dateAtNoonUtc.setUTCDate(dateAtNoonUtc.getUTCDate() + numberOfDays);
  return dateAtNoonUtc.toISOString().slice(0, 10);
}
