// Ready-made weeks to start from and then change. Weights are left blank on purpose: you fill in your own.
// days: { 1: [workout names] } with 1 = Monday. In a Workout list plan the same workouts go in as a plain list.
const lift = (name, minutes, moves) => ({
  name, activityTypeId: "lift", targetDurationMinutes: minutes,
  targetDetails: { exercise_sets: moves.map(([exerciseName, sets, reps]) => ({ exercise_name: exerciseName, sets, reps, weight_lbs: null, exercise_note: null })) },
});
const distance = (name, activityTypeId, miles, minutes) => ({ name, activityTypeId, targetDurationMinutes: minutes, targetDetails: { distance_miles: miles } });
const swim = (name, yards, minutes) => ({ name, activityTypeId: "swim", targetDurationMinutes: minutes, targetDetails: { yards, laps: null, stroke: "Freestyle" } });

export const PLAN_TEMPLATES = [
  {
    id: "strength-3", name: "3-day strength", detail: "Full body, Mon Wed Fri",
    workouts: [
      lift("Full Body A", 45, [["Back squat", 3, 5], ["Bench press", 3, 5], ["Bent-over barbell row", 3, 8], ["Plank", 3, null]]),
      lift("Full Body B", 45, [["Deadlift", 3, 5], ["Overhead press", 3, 5], ["Lat pulldown", 3, 8], ["Side plank", 3, null]]),
      lift("Full Body C", 45, [["Goblet squat", 3, 10], ["Incline dumbbell press", 3, 8], ["Seated cable row", 3, 10], ["Dead bug", 3, 10]]),
    ],
    days: { 1: ["Full Body A"], 3: ["Full Body B"], 5: ["Full Body C"] },
  },
  {
    id: "push-pull-legs", name: "Push, pull, legs", detail: "3 lifts, Mon Wed Fri",
    workouts: [
      lift("Push", 45, [["Bench press", 3, 8], ["Overhead press", 3, 8], ["Lateral raise", 3, 12], ["Triceps pushdown", 3, 12]]),
      lift("Pull", 45, [["Pull-up", 3, 6], ["Bent-over barbell row", 3, 8], ["Seated cable row", 3, 10], ["Dumbbell curl", 3, 12]]),
      lift("Legs", 45, [["Back squat", 3, 8], ["Romanian deadlift", 3, 8], ["Bulgarian split squat", 3, 10], ["Standing calf raise", 3, 15]]),
    ],
    days: { 1: ["Push"], 3: ["Pull"], 5: ["Legs"] },
  },
  {
    id: "5k", name: "5K builder", detail: "3 runs and a short lift",
    workouts: [
      distance("Easy Run", "run", 2, 24),
      distance("Faster Run", "run", 2, 20),
      distance("Long Run", "run", 3.5, 42),
      lift("Runner Strength", 25, [["Goblet squat", 3, 10], ["Reverse lunge", 3, 10], ["Glute bridge", 3, 12], ["Standing calf raise", 3, 15]]),
    ],
    days: { 2: ["Easy Run"], 3: ["Runner Strength"], 4: ["Faster Run"], 6: ["Long Run"] },
  },
  {
    id: "sprint-triathlon", name: "Sprint triathlon", detail: "2 swims, 2 rides, 2 runs",
    workouts: [
      swim("Easy Swim", 800, 25), swim("Long Swim", 1200, 35),
      distance("Easy Ride", "bike", 8, 35), distance("Long Ride", "bike", 14, 60),
      distance("Easy Run", "run", 2, 24), distance("Long Run", "run", 3.5, 42),
    ],
    days: { 1: ["Easy Swim"], 2: ["Easy Run"], 3: ["Easy Ride"], 5: ["Long Swim"], 6: ["Long Ride"], 7: ["Long Run"] },
  },
  {
    id: "home", name: "No equipment", detail: "3 short sessions at home",
    workouts: [
      lift("Home Full Body", 25, [["Push-up", 3, 10], ["Reverse lunge", 3, 10], ["Glute bridge", 3, 15], ["Plank", 3, null]]),
      lift("Home Core and Mobility", 20, [["Dead bug", 3, 10], ["Side plank", 3, null], ["World's greatest stretch", 2, 5], ["Child's pose", 2, null]]),
    ],
    days: { 1: ["Home Full Body"], 3: ["Home Core and Mobility"], 5: ["Home Full Body"] },
  },
];
