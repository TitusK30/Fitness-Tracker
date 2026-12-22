// "My knee hurts": while something is sore, moves that load it are traded for kinder ones, and there is
// mobility work to add. Saved workouts are never changed: the trade happens when a workout is shown or
// started, and stops as soon as you say it's better. These are gym-sense rules, not a diagnosis.
// data.hurts = [{ id, area, side, since, keep: [exercise names you want to keep doing] }]
import { data, saveData, newId, rememberExerciseNames } from "./store.js";
import { getTodayCentralDate } from "./dates.js";

// rules: the first pattern that fits an exercise's name decides what to do instead (first one not already in the workout).
// isFine: names that fit a pattern but are kind to that area (they are often the rehab itself).
export const HURT_AREAS = {
  knee: {
    label: "Knee", easesRuns: true, isFine: /spanish|terminal|patrick|poliquin|leg press calf/i,
    rules: [{ pattern: /squat|lunge|leg press|leg extension|step-?up|wall sit|jump|burpee|thruster|skater|clean|snatch/i, instead: ["Barbell hip thrust", "Seated leg curl", "Glute bridge", "Romanian deadlift", "Hip abduction machine", "Lateral band walk"] }],
    mobility: ["Foam roll quads", "Terminal knee extension", "Tibialis raise", "Glute bridge", "Lying hamstring stretch", "Wall calf stretch"],
  },
  back: {
    label: "Lower back", easesRuns: true, isFine: /chest-supported|seal row|machine|cable row|inverted/i,
    rules: [
      { pattern: /\brow\b|pendlay/i, instead: ["Chest-supported dumbbell row", "Seated row machine", "Lat pulldown"] },
      { pattern: /squat|thruster|lunge/i, instead: ["Leg press", "Leg extension", "Glute bridge"] },
      { pattern: /deadlift|good morning|rack pull|swing|clean|snatch|high pull|hyper|back extension|superman/i, instead: ["Glute bridge", "Seated leg curl", "Hip abduction machine"] },
      { pattern: /sit-?up|crunch|russian|burpee/i, instead: ["Dead bug", "Bird dog", "Side plank (knees down)"] },
    ],
    mobility: ["Cat-cow", "Bird dog", "Dead bug", "Child's pose", "Lying spinal twist", "Figure-4 glute stretch"],
  },
  shoulder: {
    label: "Shoulder", easesRuns: false, isFine: /landmine|band|floor press|leg/i,
    rules: [
      { pattern: /bench|chest press|incline|decline|\bdip\b|push-?up|\bfly\b|pec deck/i, instead: ["Dumbbell floor press", "Band chest press", "Triceps pushdown"] },
      { pattern: /overhead|shoulder press|arnold|push press|z press|handstand|thruster|snatch|jerk|kettlebell press/i, instead: ["Landmine press", "Band external rotation", "Wall slides"] },
      { pattern: /lateral raise|front raise|upright row|y raise|high pull/i, instead: ["Band external rotation", "Band pull-apart"] },
      { pattern: /pull-?up|chin-?up|muscle-up|pullover/i, instead: ["Seated cable row", "Chest-supported dumbbell row"] },
    ],
    mobility: ["Wall slides", "Band pull-apart", "Band external rotation", "Doorway chest stretch", "Cross-body shoulder stretch", "Open book rotation"],
  },
  elbow: {
    label: "Elbow", easesRuns: false, isFine: /leg curl|nordic|hammer curl|rope triceps/i,
    rules: [
      { pattern: /skull|triceps|\bdip\b|close-grip bench|jm press|diamond/i, instead: ["Rope triceps pushdown", "Dumbbell floor press"] },
      { pattern: /curl/i, instead: ["Hammer curl", "Rope hammer curl"] },
      { pattern: /pull-?up|chin-?up|muscle-up/i, instead: ["Lat pulldown", "Seated cable row"] },
    ],
    mobility: ["Band external rotation", "Wall slides", "Cross-body shoulder stretch", "Thread the needle"],
  },
  wrist: {
    label: "Wrist", easesRuns: false, isFine: /leg curl|nordic|hammer curl/i,
    rules: [
      { pattern: /push-?up|handstand|burpee/i, instead: ["Chest press machine", "Dumbbell floor press"] },
      { pattern: /front squat|clean|snatch|jerk/i, instead: ["Leg press", "Goblet squat"] },
      { pattern: /barbell curl|bar curl|wrist curl|reverse-grip|preacher/i, instead: ["Hammer curl", "Rope hammer curl"] },
    ],
    mobility: ["Wall slides", "Thread the needle", "Open book rotation", "Doorway chest stretch"],
  },
  hip: {
    label: "Hip", easesRuns: true, isFine: /leg press calf/i,
    rules: [
      { pattern: /squat|lunge|leg press|step-?up|sumo|jump|burpee|thruster|adduction/i, instead: ["Glute bridge", "Seated leg curl", "Leg extension", "Hip abduction machine"] },
      { pattern: /leg raise|knee raise|sit-?up|mountain climber/i, instead: ["Dead bug", "Side plank (knees down)"] },
    ],
    mobility: ["90/90 hip switch", "Figure-4 glute stretch", "Kneeling hip flexor stretch", "Hip adductor rock back", "Glute bridge", "Child's pose"],
  },
  ankle: {
    label: "Ankle", easesRuns: true, isFine: /seated leg|hip thrust/i,
    rules: [{ pattern: /calf raise|jump|lunge|split squat|step-?up|pistol|burpee|skater|clean|snatch|sled/i, instead: ["Seated leg curl", "Leg extension", "Barbell hip thrust", "Glute bridge"] }],
    mobility: ["Knee-to-wall ankle mobility", "Wall calf stretch", "Tibialis raise", "Kneeling shin stretch", "Seated calf raise"],
  },
  hamstring: {
    label: "Hamstring", easesRuns: true, isFine: /never/i,
    rules: [{ pattern: /deadlift|leg curl|good morning|nordic|glute-ham|swing|rack pull|sprint/i, instead: ["Hip abduction machine", "Glute bridge", "Leg extension"] }],
    mobility: ["Glute bridge", "Lying hamstring stretch", "Kneeling hip flexor stretch", "Figure-4 glute stretch", "Foam roll quads"],
  },
  neck: {
    label: "Neck", easesRuns: false, isFine: /never/i,
    rules: [{ pattern: /shrug|upright row|overhead press|shoulder press|high pull|back squat|sit-?up|crunch/i, instead: ["Chest-supported dumbbell row", "Leg press", "Dead bug", "Face pull"] }],
    mobility: ["Thread the needle", "Open book rotation", "Wall slides", "Cat-cow", "Child's pose"],
  },
};

const sameText = (first, second) => String(first).toLowerCase() === String(second).toLowerCase();
export const getHurts = () => data.hurts ?? [];
export const findHurt = (area) => getHurts().find((hurt) => hurt.area === area) ?? null;
// "Left knee", "Lower back"
export const describeHurt = (hurt) => (hurt.side ? `${hurt.side[0].toUpperCase()}${hurt.side.slice(1)} ${HURT_AREAS[hurt.area].label.toLowerCase()}` : HURT_AREAS[hurt.area].label);

export function reportHurt(area, side = null, keep = []) {
  const hurt = findHurt(area) ?? { id: newId(), area, side: null, since: getTodayCentralDate(), keep: [] };
  if (side) hurt.side = side;
  hurt.keep = [...new Set([...hurt.keep, ...keep])];
  data.hurts = [...getHurts().filter((each) => each !== hurt), hurt];
  saveData();
  return hurt;
}

export function markHealed(area) {
  data.hurts = getHurts().filter((hurt) => hurt.area !== area);
  saveData();
}

function findRule(exerciseName) {
  for (const hurt of getHurts()) {
    const area = HURT_AREAS[hurt.area];
    if (!area || area.isFine.test(exerciseName) || hurt.keep.some((name) => sameText(name, exerciseName))) continue;
    const rule = area.rules.find(({ pattern }) => pattern.test(exerciseName));
    if (rule) return { hurt, rule };
  }
  return null;
}

// For each exercise: null (fine as it is) or { to, hurt }. KOT sessions are knee rehab already, so they stay whole.
export function listHurtSwaps(exerciseSets, workoutName = "") {
  if (getHurts().length === 0 || /kot|mobility/i.test(workoutName)) return exerciseSets.map(() => null);
  const namesInWorkout = new Set(exerciseSets.map((exerciseSet) => exerciseSet.exercise_name.toLowerCase()));
  return exerciseSets.map((exerciseSet) => {
    const found = findRule(exerciseSet.exercise_name);
    if (!found) return null;
    const isKind = (name) => !findRule(name); // a second sore spot can rule it out
    const to = found.rule.instead.find((name) => isKind(name) && !namesInWorkout.has(name.toLowerCase()));
    if (!to) return null;
    namesInWorkout.add(to.toLowerCase());
    return { to, hurt: found.hurt };
  });
}

// Makes "Knee Mobility" as a saved workout (or finds the one already there). Returns it.
export function makeMobilityWorkout(area) {
  const name = `${HURT_AREAS[area].label} Mobility`;
  const existing = data.savedWorkouts.find((savedWorkout) => sameText(savedWorkout.name, name));
  if (existing) return existing;
  const isHeld = (moveName) => /stretch|pose|twist|foam roll|plank/i.test(moveName);
  const mobilityWorkout = {
    id: newId(), name, activityTypeId: "lift", targetDurationMinutes: 10,
    targetDetails: {
      exercise_sets: HURT_AREAS[area].mobility.map((moveName) => ({
        exercise_name: moveName, sets: 2, reps: isHeld(moveName) ? null : 12, weight_lbs: null, exercise_note: null,
        ...(isHeld(moveName) && { seconds_per_set: 30 }),
      })),
    },
  };
  data.savedWorkouts.push(mobilityWorkout);
  rememberExerciseNames(HURT_AREAS[area].mobility);
  saveData();
  return mobilityWorkout;
}
