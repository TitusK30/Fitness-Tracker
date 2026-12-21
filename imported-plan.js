// Titus's own imported triathlon plan. NOT loaded by the app for new visitors and not in the offline file list.
// It is fetched once, only by a phone that already has an "imported" race plan saved without its weeks,
// and the weeks are then stored inside that saved plan (so Save my data keeps every detail).
// After his phone has stored them this file can be deleted.

// ============================================================
// The imported plan: 18 weeks, Dec 21, 2026 to the race on Sunday, Apr 25, 2027
// ============================================================

export const IMPORTED_PLAN = {
  raceType: "olympic", startDate: "2026-12-21", raceDate: "2027-04-25",
  baseline: { swimYards: 1760, swimMinutes: 45, bikeMiles: 12, bikeMinutes: 60, runMiles: 3, runMinutesPerMile: null },
  goalMinutes: 180, daysPerWeek: 5,
};

// Version 2 (Dec 21, 2026): long swims start at your mile (1,760 yd), not 800, and climb to 2,300;
// easy weeks hold the mile; week 4's long run is 3 mi (what you already run). Saved plans pick it up.
//
// Version 3 (Dec 21, 2026): two runs a week instead of three. The extra easy run (D3) is gone
// (easyRunMiles 0); the brick run and the long run stay. Swim and bike are unchanged.
//
// Version 5 (Dec 21, 2026): a short easy run joins the strength day (D2), still 5 days.
// Version 6: that run is in miles. Version 7: it starts at 1 mi and ramps to 3 mi (Titus's choice, so this run
// is the one exception to the never-below-your-starting-point rule).
//
// Version 4 (Dec 21, 2026): five training days. Swim and bike intervals share D1, strength is a required
// 1 hr session (D2), and the old all-three-events D4 is split: long swim D3, long bike D4. The brick run
// is dropped, so the long run (D5) is the one run a week. The numbers in the table are unchanged.
//
// Version 8 (Dec 21, 2026): your saved workouts "KOT Hard" (D1 and D3) and "KOT Easy" (D4 and D5) ride along on those days.
// They are looked up by name each time, so a deleted or renamed one just disappears from the plan.
//
// Version 9 (Dec 21, 2026): your saved workout "Strength" is the D2 strength routine, in place of the generic
// session. Still a required 1 hr session plus the short easy run. Found by name (any capitals); renamed or
// deleted, D2 goes back to the generic strength session.
//
// Version 10 (Dec 21, 2026): training days are Tue, Wed, Fri, Sat, Sun (D3 long swim moves Thu -> Fri). Saved plans get
// racePlan.dayWeekdays set to those days. Logs and marked days stay as they are.
export const IMPORTED_PLAN_VERSION = 10;

// One row per week, from the plan's table (with the version 2 fixes above):
// swim interval reps × yards, bike interval reps × minutes, Day 3 easy run, Day 4 continuous swim,
// Day 4 long bike, (unused now: the brick run is dropped), Day 5 long run. upTo = the optional top of a range.
export const IMPORTED_WEEK_ROWS = [
  { swimReps: 8, swimRepYards: 50,  bikeReps: 4, bikeRepMinutes: 3,  easyRunMiles: 0,   swimYards: 1760, bikeMiles: 12, brickMinutes: 5,  longRunMiles: 3 },
  { swimReps: 8, swimRepYards: 50,  bikeReps: 4, bikeRepMinutes: 3,  easyRunMiles: 0,   swimYards: 1760, bikeMiles: 14, brickMinutes: 10, longRunMiles: 3 },
  { swimReps: 8, swimRepYards: 50,  bikeReps: 4, bikeRepMinutes: 3,  easyRunMiles: 0,   swimYards: 1800, bikeMiles: 15, brickMinutes: 10, longRunMiles: 3.5 },
  { swimReps: 6, swimRepYards: 50,  bikeReps: 3, bikeRepMinutes: 3,  easyRunMiles: 0,   swimYards: 1760, bikeMiles: 12, brickMinutes: 5,  longRunMiles: 3,   kind: "recovery" },
  { swimReps: 8, swimRepYards: 100, bikeReps: 5, bikeRepMinutes: 4,  easyRunMiles: 0,   swimYards: 1850, bikeMiles: 16, brickMinutes: 12, longRunMiles: 3.5 },
  { swimReps: 8, swimRepYards: 100, bikeReps: 5, bikeRepMinutes: 4,  easyRunMiles: 0,   swimYards: 1900, bikeMiles: 18, brickMinutes: 15, longRunMiles: 4 },
  { swimReps: 8, swimRepYards: 100, bikeReps: 5, bikeRepMinutes: 4,  easyRunMiles: 0,   swimYards: 1950, bikeMiles: 20, brickMinutes: 15, longRunMiles: 4.5 },
  { swimReps: 6, swimRepYards: 100, bikeReps: 3, bikeRepMinutes: 4,  easyRunMiles: 0,   swimYards: 1760, bikeMiles: 15, brickMinutes: 10, longRunMiles: 3, kind: "recovery" },
  { swimReps: 6, swimRepYards: 200, bikeReps: 4, bikeRepMinutes: 6,  easyRunMiles: 0,   swimYards: 2000, bikeMiles: 21, brickMinutes: 20, longRunMiles: 4.5 },
  { swimReps: 6, swimRepYards: 200, bikeReps: 4, bikeRepMinutes: 6,  easyRunMiles: 0,   swimYards: 2050, bikeMiles: 22, brickMinutes: 20, longRunMiles: 5 },
  { swimReps: 6, swimRepYards: 200, bikeReps: 4, bikeRepMinutes: 6,  easyRunMiles: 0,   swimYards: 2100, bikeMiles: 24, brickMinutes: 25, longRunMiles: 5.5 },
  { swimReps: 4, swimRepYards: 200, bikeReps: 3, bikeRepMinutes: 5,  easyRunMiles: 0,   swimYards: 1760, bikeMiles: 17, brickMinutes: 10, longRunMiles: 4, kind: "recovery" },
  { swimReps: 4, swimRepYards: 300, bikeReps: 3, bikeRepMinutes: 10, easyRunMiles: 0,   swimYards: 2100, bikeMiles: 25, brickMinutes: 25, longRunMiles: 6 },
  { swimReps: 4, swimRepYards: 300, bikeReps: 3, bikeRepMinutes: 10, easyRunMiles: 0,   swimYards: 2200, bikeMiles: 25, brickMinutes: 30, longRunMiles: 6 },
  { swimReps: 4, swimRepYards: 300, bikeReps: 3, bikeRepMinutes: 10, easyRunMiles: 0,   swimYards: 2300, bikeMiles: 28, brickMinutes: 35, longRunMiles: 6, upTo: { longRunMiles: 7 } },
  { swimReps: 3, swimRepYards: 200, bikeReps: 2, bikeRepMinutes: 8,  easyRunMiles: 0,   swimYards: 1760, bikeMiles: 20, brickMinutes: 20, longRunMiles: 5, kind: "taper" },
  { swimReps: 6, swimRepYards: 50,  bikeReps: 3, bikeRepMinutes: 3,  easyRunMiles: 0,   swimYards: 1200, bikeMiles: 12, brickMinutes: 5,  longRunMiles: 3, upTo: { brickMinutes: 10, longRunMiles: 4 }, kind: "taper", isRelaxed: true },
  { kind: "race" },
];

