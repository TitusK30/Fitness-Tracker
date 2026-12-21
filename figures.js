// Animated stick figures that show how each move is done.
// Each move has two poses (start and end). The figure glides between them and back, forever.
// A pose is a set of joint points on a 100 x 100 side view, floor at y = 91.
//   h head, n neck/shoulders, p hips, k1/f1 near knee/foot, k2/f2 far knee/foot,
//   e1/w1 near elbow/wrist, e2/w2 far elbow/wrist. A far joint left out copies the near one.

import { buildMoreMoves } from "./move-library.js";

const STANDING = {
  h: [50, 14], n: [50, 25], p: [50, 53], k1: [50, 72], f1: [50, 91], e1: [54, 39], w1: [57, 52],
};

// Gear drawn at the near hand: plate (barbell seen end-on), dumbbell, hammer (dumbbell held upright), ball, board (kickboard),
// kettlebell, or handle (a machine or cable grip).
// gearInBothHands also draws it at the far hand.
// Props are drawn once and never move (bench, pull-up bar, bike, water).
// cableFrom is a pulley point: a thin cable runs from it to the near hand.
export const MOVES = [
  {
    id: "squat", name: "Back squat", muscles: "Quads, glutes, core", group: "Strength",
    matchWords: ["squat"], gear: "plate",
    startPose: { ...STANDING, e1: [42, 33], w1: [47, 24] },
    endPose: { h: [60, 38], n: [54, 47], p: [38, 69], k1: [58, 70], f1: [51, 91], e1: [44, 53], w1: [51, 46] },
  },
  {
    id: "deadlift", name: "Deadlift", muscles: "Glutes, hamstrings, lower back", group: "Strength",
    matchWords: ["deadlift"], gear: "plate",
    startPose: { h: [70, 41], n: [63, 45], p: [40, 58], k1: [50, 73], f1: [47, 91], e1: [63, 59], w1: [63, 73] },
    endPose: { ...STANDING, p: [48, 53], k1: [49, 72], f1: [47, 91], w1: [50, 56] },
  },
  {
    id: "bench", name: "Bench press", muscles: "Chest, triceps, front shoulders", group: "Strength",
    matchWords: ["bench"], gear: "plate",
    props: `<rect x="18" y="70" width="48" height="5" rx="2"/><line x1="24" y1="75" x2="24" y2="91"/><line x1="60" y1="75" x2="60" y2="91"/>`,
    startPose: { h: [22, 62], n: [31, 66], p: [60, 66], k1: [74, 70], f1: [80, 91], e1: [40, 64], w1: [36, 50] },
    endPose: { h: [22, 62], n: [31, 66], p: [60, 66], k1: [74, 70], f1: [80, 91], e1: [34, 51], w1: [33, 36] },
  },
  {
    id: "overhead", name: "Overhead press", muscles: "Front shoulders, side shoulders, triceps", group: "Strength",
    matchWords: ["overhead", "shoulder press", "military"], gear: "plate",
    startPose: { ...STANDING, e1: [60, 36], w1: [57, 25] },
    endPose: { ...STANDING, e1: [52, 11], w1: [52, -3] },
  },
  {
    id: "row", name: "Bent-over barbell row", muscles: "Upper back, lats, biceps", group: "Strength",
    matchWords: ["row"], gear: "plate",
    startPose: { h: [72, 40], n: [64, 44], p: [38, 54], k1: [45, 72], f1: [42, 91], e1: [64, 58], w1: [64, 72] },
    endPose: { h: [72, 40], n: [64, 44], p: [38, 54], k1: [45, 72], f1: [42, 91], e1: [48, 48], w1: [56, 58] },
  },
  {
    id: "pullup", name: "Pull-up", muscles: "Lats, upper back, biceps", group: "Strength",
    matchWords: ["pull-up", "pull up", "pullup", "chin"],
    props: `<line x1="28" y1="2" x2="72" y2="2"/>`,
    startPose: { h: [56, 20], n: [50, 30], p: [50, 58], k1: [52, 75], f1: [46, 89], e1: [46, 16], w1: [50, 2] },
    endPose: { h: [53, -3], n: [50, 10], p: [50, 38], k1: [52, 55], f1: [46, 69], e1: [41, 12], w1: [50, 2] },
  },
  {
    id: "pushup", name: "Push-up", muscles: "Chest, triceps, core", group: "Strength",
    matchWords: ["push-up", "push up", "pushup"],
    startPose: { h: [22, 58], n: [30, 64], p: [58, 74], k1: [72, 82], f1: [88, 90], e1: [31, 77], w1: [32, 90] },
    endPose: { h: [22, 78], n: [30, 82], p: [58, 84], k1: [72, 87], f1: [88, 90], e1: [40, 80], w1: [32, 90] },
  },
  {
    id: "lunge", name: "Walking lunge", muscles: "Quads, glutes", group: "Strength",
    matchWords: ["lunge"], gear: "dumbbell",
    startPose: { ...STANDING, k1: [58, 71], f1: [64, 91], k2: [44, 72], f2: [36, 91] },
    endPose: { h: [50, 28], n: [50, 39], p: [50, 66], k1: [67, 67], f1: [67, 91], k2: [44, 85], f2: [30, 91], e1: [50, 53], w1: [50, 67] },
  },
  {
    id: "curl", name: "Dumbbell curl", muscles: "Biceps, forearms", group: "Strength",
    matchWords: ["curl"], gear: "dumbbell",
    startPose: { ...STANDING, e1: [52, 40], w1: [53, 55] },
    endPose: { ...STANDING, e1: [52, 40], w1: [60, 30] },
  },
  {
    id: "plank", name: "Plank", muscles: "Core, front shoulders", group: "Core",
    matchWords: ["plank", "crunch", "sit-up", "situp", "core"],
    startPose: { h: [24, 70], n: [32, 74], p: [60, 77], k1: [74, 84], f1: [88, 91], e1: [32, 91], w1: [44, 91] },
    endPose: { h: [24, 69], n: [32, 73], p: [60, 73], k1: [74, 82], f1: [88, 91], e1: [32, 91], w1: [44, 91] },
  },
  {
    id: "stretch", name: "Stretch", muscles: "Hamstrings, lower back, rear shoulders", group: "Stretches",
    matchWords: ["stretch", "yoga", "fold", "mobility"],
    startPose: { ...STANDING, e1: [50, 8], w1: [50, -6] },
    endPose: { h: [67, 82], n: [62, 74], p: [44, 53], k1: [47, 72], f1: [50, 91], e1: [63, 83], w1: [61, 90] },
  },
  {
    id: "run", name: "Running", muscles: "Quads, hamstrings, calves, heart and lungs", group: "Cardio",
    matchWords: ["run", "jog", "sprint"],
    startPose: { h: [57, 15], n: [54, 25], p: [50, 52], k1: [62, 64], f1: [58, 82], k2: [44, 70], f2: [30, 76], e1: [62, 36], w1: [68, 28], e2: [42, 36], w2: [40, 48] },
    endPose: { h: [57, 15], n: [54, 25], p: [50, 52], k2: [62, 64], f2: [58, 82], k1: [44, 70], f1: [30, 76], e2: [62, 36], w2: [68, 28], e1: [42, 36], w1: [40, 48] },
  },
  {
    id: "bike", name: "Cycling", muscles: "Quads, glutes, calves, heart and lungs", group: "Cardio",
    matchWords: ["bike", "cycl", "spin"],
    props: `<circle cx="26" cy="76" r="14" fill="none"/><circle cx="76" cy="76" r="14" fill="none"/>
      <polyline points="26,76 50,76 42,52 68,50 76,76" fill="none"/><line x1="50" y1="76" x2="68" y2="50"/>
      <line x1="36" y1="51" x2="47" y2="51"/><line x1="66" y1="46" x2="72" y2="45"/>`,
    startPose: { h: [66, 22], n: [60, 31], p: [42, 48], k1: [58, 58], f1: [56, 80], k2: [54, 54], f2: [44, 72], e1: [64, 40], w1: [70, 46] },
    endPose: { h: [66, 22], n: [60, 31], p: [42, 48], k2: [58, 58], f2: [56, 80], k1: [54, 54], f1: [44, 72], e1: [64, 40], w1: [70, 46] },
  },
  {
    id: "swim", name: "Freestyle swim", muscles: "Whole body", group: "Cardio",
    matchWords: ["swim", "lap", "kick"],
    props: `<rect class="water" x="0" y="57" width="100" height="40"/>`,
    startPose: { h: [20, 54], n: [28, 56], p: [56, 58], k1: [72, 57], f1: [88, 54], k2: [72, 60], f2: [88, 64], e1: [16, 56], w1: [4, 56], e2: [36, 66], w2: [48, 68] },
    endPose: { h: [20, 54], n: [28, 56], p: [56, 58], k2: [72, 57], f2: [88, 54], k1: [72, 60], f1: [88, 64], e2: [16, 56], w2: [4, 56], e1: [30, 44], w1: [16, 50] },
  },
  {
    id: "basketball", name: "Basketball", muscles: "Quads, calves, forearms, heart and lungs", group: "Cardio",
    matchWords: ["basketball", "hoop", "shoot"], gear: "ball",
    startPose: { h: [50, 32], n: [50, 42], p: [46, 66], k1: [58, 76], f1: [50, 91], e1: [58, 48], w1: [56, 36] },
    endPose: { h: [50, 10], n: [50, 21], p: [50, 48], k1: [53, 66], f1: [50, 83], e1: [55, 7], w1: [56, -6] },
  },
  {
    id: "jumpingjack", name: "Jumping jack", muscles: "Whole body", group: "Warm-up",
    matchWords: ["jumping jack", "cardio", "hiit"],
    startPose: { ...STANDING, k1: [46, 72], f1: [46, 91], k2: [54, 72], f2: [54, 91], e1: [42, 38], w1: [40, 52], e2: [58, 38], w2: [60, 52] },
    endPose: { ...STANDING, k1: [42, 72], f1: [34, 91], k2: [58, 72], f2: [66, 91], e1: [38, 16], w1: [34, 4], e2: [62, 16], w2: [66, 4] },
  },
  {
    id: "rdl", name: "Romanian deadlift", muscles: "Hamstrings, glutes, lower back", group: "Strength",
    matchWords: ["romanian", "romanian deadlift", "rdl", "stiff leg"], gear: "plate",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [53, 51] },
    endPose: { h: [79, 43], n: [68, 46], p: [42, 56], k1: [53, 72], f1: [48, 91], e1: [68, 60], w1: [68, 74] },
  },
  {
    id: "dbrdl", name: "Dumbbell Romanian deadlift", muscles: "Hamstrings, glutes, lower back", group: "Strength",
    matchWords: ["dumbbell romanian", "dumbbell romanian deadlift", "dumbbell rdl", "db rdl"], gear: "dumbbell",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [53, 51] },
    endPose: { h: [79, 43], n: [68, 46], p: [42, 56], k1: [53, 72], f1: [48, 91], e1: [68, 60], w1: [68, 74] },
  },
  {
    id: "splitsquat", name: "Bulgarian split squat", muscles: "Quads, glutes, balance", group: "Strength",
    matchWords: ["split squat", "bulgarian"], gear: "dumbbell",
    props: `<rect x="12" y="75" width="22" height="16" rx="2"/>`,
    startPose: { h: [46, 13], n: [46, 24], p: [46, 52], k1: [53, 70], f1: [59, 89], k2: [43, 71], f2: [24, 73], e1: [47, 38], w1: [48, 51] },
    endPose: { h: [47, 28], n: [46, 39], p: [44, 67], k1: [63, 72], f1: [60, 91], k2: [39, 86], f2: [24, 73], e1: [46, 53], w1: [46, 67] },
  },
  {
    id: "calfraise", name: "Standing calf raise", muscles: "Calves, Achilles", group: "Strength",
    matchWords: ["calf raise", "calves"], gear: "dumbbell", gearInBothHands: true,
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [53, 51] },
    endPose: { h: [50, 7], n: [50, 18], p: [50, 46], k1: [50, 66], f1: [50, 85], e1: [51, 32], w1: [53, 45] },
  },
  {
    id: "seatedcalf", name: "Seated calf raise", muscles: "Calves (deep soleus)", group: "Strength",
    matchWords: ["seated calf"], gear: "plate",
    props: `<rect x="26" y="71" width="26" height="5" rx="2"/><line x1="39" y1="76" x2="39" y2="91"/>`,
    startPose: { h: [37, 29], n: [37, 40], p: [38, 68], k1: [57, 72], f1: [58, 91], e1: [45, 51], w1: [53, 62] },
    endPose: { h: [37, 29], n: [37, 40], p: [38, 68], k1: [57, 67], f1: [59, 86], e1: [46, 51], w1: [55, 61] },
  },
  {
    id: "hammercurl", name: "Hammer curl", muscles: "Biceps, forearms", group: "Strength",
    matchWords: ["hammer"], gear: "hammer",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [53, 51] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [50, 38], w1: [62, 31] },
  },
  {
    id: "cablecurl", name: "Cable curl", muscles: "Biceps", group: "Strength",
    matchWords: ["cable curl"], cableFrom: [86,  88],
    props: `<line x1="88" y1="-4" x2="88" y2="91"/>`,
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [53, 51] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [50, 38], w1: [62, 31] },
  },
  {
    id: "ohtriceps", name: "Overhead triceps extension", muscles: "Triceps", group: "Strength",
    matchWords: ["triceps extension", "skull", "french press"], gear: "dumbbell",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [52, 10], w1: [40, 17] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [52, 10], w1: [53, -3] },
  },
  {
    id: "pushdown", name: "Triceps pushdown", muscles: "Triceps", group: "Strength",
    matchWords: ["pushdown", "push down"], cableFrom: [78,  -8],
    props: `<line x1="84" y1="-8" x2="84" y2="91"/>`,
    startPose: { h: [52, 13], n: [51, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [64, 34] },
    endPose: { h: [52, 13], n: [51, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [56, 37], w1: [59, 50] },
  },
  {
    id: "closegrip", name: "Close-grip bench press", muscles: "Triceps, chest", group: "Strength",
    matchWords: ["close-grip", "close grip"], gear: "plate",
    props: `<rect x="18" y="70" width="48" height="5" rx="2"/><line x1="24" y1="75" x2="24" y2="91"/><line x1="60" y1="75" x2="60" y2="91"/>`,
    startPose: { h: [22, 62], n: [32, 66], p: [60, 66], k1: [79, 72], f1: [80, 91], e1: [45, 62], w1: [36, 52] },
    endPose: { h: [22, 62], n: [32, 66], p: [60, 66], k1: [79, 72], f1: [80, 91], e1: [33, 52], w1: [33, 39] },
  },
  {
    id: "dbbench", name: "Dumbbell bench press", muscles: "Chest, front shoulders, triceps", group: "Strength",
    matchWords: ["dumbbell bench", "db bench", "dumbbell press", "chest fly"], gear: "dumbbell",
    props: `<rect x="18" y="70" width="48" height="5" rx="2"/><line x1="24" y1="75" x2="24" y2="91"/><line x1="60" y1="75" x2="60" y2="91"/>`,
    startPose: { h: [22, 62], n: [32, 66], p: [60, 66], k1: [79, 72], f1: [80, 91], e1: [45, 71], w1: [42, 58] },
    endPose: { h: [22, 62], n: [32, 66], p: [60, 66], k1: [79, 72], f1: [80, 91], e1: [33, 52], w1: [33, 39] },
  },
  {
    id: "pullover", name: "Dumbbell pullover", muscles: "Lats, chest", group: "Strength",
    matchWords: ["pullover"], gear: "dumbbell",
    props: `<rect x="18" y="70" width="48" height="5" rx="2"/><line x1="24" y1="75" x2="24" y2="91"/><line x1="60" y1="75" x2="60" y2="91"/>`,
    startPose: { h: [22, 62], n: [32, 66], p: [60, 66], k1: [79, 72], f1: [80, 91], e1: [19, 71], w1: [6, 76] },
    endPose: { h: [22, 62], n: [32, 66], p: [60, 66], k1: [79, 72], f1: [80, 91], e1: [34, 52], w1: [36, 39] },
  },
  {
    id: "inclinedb", name: "Incline dumbbell press", muscles: "Upper chest, front shoulders", group: "Strength",
    matchWords: ["incline dumbbell", "incline"], gear: "dumbbell",
    props: `<line x1="22" y1="44" x2="42" y2="72"/><rect x="34" y="72" width="22" height="5" rx="2"/><line x1="45" y1="77" x2="45" y2="91"/>`,
    startPose: { h: [24, 37], n: [30, 46], p: [46, 69], k1: [65, 72], f1: [68, 91], e1: [27, 32], w1: [38, 40] },
    endPose: { h: [24, 37], n: [30, 46], p: [46, 69], k1: [65, 72], f1: [68, 91], e1: [33, 32], w1: [36, 19] },
  },
  {
    id: "inclinemachine", name: "Incline press machine", muscles: "Upper chest, front shoulders", group: "Strength",
    matchWords: ["incline press machine", "incline machine"],
    props: `<line x1="22" y1="44" x2="42" y2="72"/><rect x="34" y="72" width="22" height="5" rx="2"/><line x1="45" y1="77" x2="45" y2="91"/>`,
    startPose: { h: [24, 37], n: [30, 46], p: [46, 69], k1: [65, 72], f1: [68, 91], e1: [40, 55], w1: [42, 42] },
    endPose: { h: [24, 37], n: [30, 46], p: [46, 69], k1: [65, 72], f1: [68, 91], e1: [38, 34], w1: [45, 23] },
  },
  {
    id: "chestmachine", name: "Chest press machine", muscles: "Chest, front shoulders, triceps", group: "Strength",
    matchWords: ["chest press"],
    props: `<line x1="30" y1="38" x2="34" y2="72"/><rect x="28" y="72" width="26" height="5" rx="2"/><line x1="41" y1="77" x2="41" y2="91"/>`,
    startPose: { h: [37, 31], n: [38, 42], p: [40, 70], k1: [59, 72], f1: [62, 91], e1: [47, 53], w1: [52, 40] },
    endPose: { h: [37, 31], n: [38, 42], p: [40, 70], k1: [59, 72], f1: [62, 91], e1: [52, 41], w1: [65, 40] },
  },
  {
    id: "shouldermachine", name: "Shoulder press machine", muscles: "Front shoulders, side shoulders, triceps", group: "Strength",
    matchWords: ["shoulder press machine"],
    props: `<line x1="30" y1="38" x2="34" y2="72"/><rect x="28" y="72" width="26" height="5" rx="2"/><line x1="41" y1="77" x2="41" y2="91"/>`,
    startPose: { h: [37, 31], n: [38, 42], p: [40, 70], k1: [59, 72], f1: [62, 91], e1: [52, 42], w1: [46, 30] },
    endPose: { h: [37, 31], n: [38, 42], p: [40, 70], k1: [59, 72], f1: [62, 91], e1: [39, 28], w1: [40, 15] },
  },
  {
    id: "dbshoulder", name: "Dumbbell shoulder press", muscles: "Front shoulders, side shoulders, triceps", group: "Strength",
    matchWords: ["dumbbell shoulder", "db shoulder", "arnold"], gear: "dumbbell",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [56, 12], w1: [57, 25] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 10], w1: [52, -3] },
  },
  {
    id: "straightarm", name: "Straight-arm pulldown", muscles: "Lats, core", group: "Strength",
    matchWords: ["straight-arm", "straight arm"], cableFrom: [86,  -6],
    props: `<line x1="90" y1="-8" x2="90" y2="91"/>`,
    startPose: { h: [57, 14], n: [55, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [64, 14], w1: [73, 4] },
    endPose: { h: [57, 14], n: [55, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [56, 38], w1: [58, 52] },
  },
  {
    id: "latpulldown", name: "Lat pulldown", muscles: "Lats, upper back, biceps", group: "Strength",
    matchWords: ["pulldown", "pull down"], cableFrom: [48,  -12],
    props: `<rect x="30" y="71" width="26" height="5" rx="2"/><line x1="39" y1="76" x2="39" y2="91"/><line x1="56" y1="60" x2="70" y2="60"/>`,
    startPose: { h: [41, 31], n: [42, 42], p: [44, 70], k1: [63, 72], f1: [64, 91], e1: [43, 28], w1: [45, 15] },
    endPose: { h: [37, 32], n: [39, 42], p: [44, 70], k1: [63, 72], f1: [64, 91], e1: [37, 29], w1: [50, 30] },
  },
  {
    id: "assistedpullup", name: "Assisted pull-up", muscles: "Lats, upper back, biceps", group: "Strength",
    matchWords: ["assisted"],
    props: `<line x1="28" y1="2" x2="72" y2="2"/>`,
    startPose: { h: [50, 19], n: [50, 30], p: [50, 58], k1: [56, 77], f1: [40, 88], e1: [50, 16], w1: [50, 2] },
    endPose: { h: [51, -1], n: [51, 10], p: [50, 38], k1: [56, 57], f1: [40, 68], e1: [37, 7], w1: [50, 2] },
  },
  {
    id: "cablerow", name: "Seated cable row", muscles: "Mid-back, lats, biceps", group: "Strength",
    matchWords: ["cable row", "seated row"], cableFrom: [94,  60],
    props: `<rect x="20" y="74" width="28" height="5" rx="2"/><line x1="80" y1="74" x2="80" y2="91"/><line x1="94" y1="40" x2="94" y2="91"/>`,
    startPose: { h: [50, 37], n: [46, 47], p: [34, 72], k1: [53, 77], f1: [72, 81], e1: [59, 51], w1: [72, 54] },
    endPose: { h: [31, 33], n: [32, 44], p: [34, 72], k1: [53, 77], f1: [72, 81], e1: [35, 58], w1: [48, 58] },
  },
  {
    id: "dbrow", name: "Single-arm dumbbell row", muscles: "Lats, mid-back, biceps", group: "Strength",
    matchWords: ["single-arm", "one arm row", "dumbbell row", "db row"], gear: "dumbbell",
    props: `<rect x="16" y="71" width="62" height="5" rx="2"/><line x1="22" y1="76" x2="22" y2="91"/><line x1="72" y1="76" x2="72" y2="91"/>`,
    startPose: { h: [79, 51], n: [68, 52], p: [40, 54], k1: [48, 72], f1: [46, 91], k2: [41, 73], f2: [22, 70], e1: [68, 66], w1: [68, 79], e2: [60, 63], w2: [72, 70] },
    endPose: { h: [79, 51], n: [68, 52], p: [40, 54], k1: [48, 72], f1: [46, 91], k2: [41, 73], f2: [22, 70], e1: [55, 45], w1: [60, 58], e2: [60, 63], w2: [72, 70] },
  },
  {
    id: "lateralraise", name: "Lateral raise", muscles: "Side shoulders", group: "Strength",
    matchWords: ["lateral raise", "side raise"], gear: "dumbbell", gearInBothHands: true,
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [47, 38], w1: [44, 51], e2: [53, 38], w2: [56, 51] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [36, 25], w1: [23, 26], e2: [64, 25], w2: [77, 26] },
  },
  {
    id: "cablelateral", name: "Cable lateral raise", muscles: "Side shoulders", group: "Strength",
    matchWords: ["cable lateral raise"], cableFrom: [16,  90],
    props: `<line x1="12" y1="40" x2="12" y2="91"/>`,
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [53, 38], w1: [56, 51], e2: [47, 38], w2: [44, 51] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [64, 25], w1: [77, 26], e2: [47, 38], w2: [44, 51] },
  },
  {
    id: "goblet", name: "Goblet squat", muscles: "Quads, glutes, core", group: "Strength",
    matchWords: ["goblet"], gear: "dumbbell",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [46, 37], w1: [58, 32] },
    endPose: { h: [61, 37], n: [54, 46], p: [38, 69], k1: [57, 73], f1: [51, 91], e1: [50, 60], w1: [62, 54] },
  },
  {
    id: "smithsquat", name: "Smith machine squat", muscles: "Quads, glutes", group: "Strength",
    matchWords: ["smith", "smith machine"], gear: "plate",
    props: `<line x1="72" y1="-10" x2="72" y2="91"/><line x1="28" y1="-10" x2="28" y2="91"/>`,
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [46, 37], w1: [47, 24] },
    endPose: { h: [59, 36], n: [53, 45], p: [38, 69], k1: [57, 73], f1: [51, 91], e1: [53, 59], w1: [51, 46] },
  },
  {
    id: "hipthrust", name: "Barbell hip thrust", muscles: "Glutes, hamstrings", group: "Strength",
    matchWords: ["hip thrust"], gear: "plate",
    props: `<rect x="4" y="71" width="26" height="5" rx="2"/><line x1="12" y1="76" x2="12" y2="91"/>`,
    startPose: { h: [17, 58], n: [25, 65], p: [46, 84], k1: [62, 73], f1: [70, 91], e1: [36, 75], w1: [48, 80] },
    endPose: { h: [10, 72], n: [20, 71], p: [48, 66], k1: [67, 72], f1: [70, 91], e1: [34, 67], w1: [47, 63] },
  },
  {
    id: "reverselunge", name: "Reverse lunge", muscles: "Quads, glutes, balance", group: "Strength",
    matchWords: ["reverse lunge"], gear: "dumbbell",
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [52, 71], f1: [54, 91], k2: [49, 71], f2: [48, 91], e1: [51, 38], w1: [53, 51] },
    endPose: { h: [47, 28], n: [47, 39], p: [46, 67], k1: [65, 72], f1: [62, 91], k2: [45, 86], f2: [26, 91], e1: [45, 53], w1: [48, 66] },
  },
  {
    id: "dbdeadlift", name: "Dumbbell deadlift", muscles: "Glutes, hamstrings, lower back, grip", group: "Strength",
    matchWords: ["dumbbell deadlift", "db deadlift"], gear: "dumbbell",
    startPose: { h: [72, 38], n: [63, 44], p: [40, 60], k1: [55, 73], f1: [48, 91], e1: [63, 58], w1: [64, 71] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [50, 72], f1: [50, 91], e1: [51, 38], w1: [52, 51] },
  },
  {
    id: "kneeraise", name: "Hanging knee raise", muscles: "Lower abs, hip flexors, grip", group: "Core",
    matchWords: ["knee raise", "hanging"],
    props: `<line x1="28" y1="2" x2="72" y2="2"/>`,
    startPose: { h: [50, 19], n: [50, 30], p: [50, 58], k1: [50, 76], f1: [50, 93], e1: [50, 16], w1: [50, 2] },
    endPose: { h: [50, 19], n: [50, 30], p: [50, 58], k1: [69, 57], f1: [68, 76], e1: [50, 16], w1: [50, 2] },
  },
  {
    id: "sideplank", name: "Side plank", muscles: "Obliques, hip stabilizers", group: "Core",
    matchWords: ["side plank"],
    startPose: { h: [26, 63], n: [35, 69], p: [58, 85], k1: [77, 89], f1: [96, 91], e1: [32, 80], w1: [30, 91], e2: [33, 55], w2: [30, 42] },
    endPose: { h: [23, 63], n: [33, 67], p: [58, 79], k1: [76, 86], f1: [95, 91], e1: [31, 79], w1: [30, 91], e2: [31, 53], w2: [30, 40] },
  },
  {
    id: "sideplankknees", name: "Side plank (knees down)", muscles: "Obliques, hips", group: "Core",
    matchWords: ["knees down", "side plank (knees down)", "modified side plank"],
    startPose: { h: [24, 62], n: [33, 68], p: [56, 84], k1: [72, 91], f1: [84, 80], e1: [31, 80], w1: [30, 91], e2: [32, 54], w2: [30, 41] },
    endPose: { h: [21, 62], n: [31, 66], p: [56, 78], k1: [72, 89], f1: [84, 74], e1: [30, 80], w1: [30, 91], e2: [30, 52], w2: [30, 39] },
  },
  {
    id: "deadbug", name: "Dead bug", muscles: "Deep core", group: "Core",
    matchWords: ["dead bug", "deadbug"],
    startPose: { h: [17, 84], n: [28, 84], p: [56, 84], k1: [57, 65], f1: [76, 64], e1: [29, 70], w1: [30, 57] },
    endPose: { h: [17, 84], n: [28, 84], p: [56, 84], k1: [75, 82], f1: [95, 80], k2: [57, 65], f2: [76, 64], e1: [29, 70], w1: [30, 57], e2: [14, 82], w2: [1, 79] },
  },
  {
    id: "legraise", name: "Lying leg raise", muscles: "Lower abs, hip flexors", group: "Core",
    matchWords: ["leg raise"],
    startPose: { h: [19, 88], n: [30, 88], p: [58, 88], k1: [77, 87], f1: [97, 86], e1: [40, 90], w1: [52, 91] },
    endPose: { h: [19, 88], n: [30, 88], p: [58, 88], k1: [60, 69], f1: [62, 49], e1: [40, 90], w1: [52, 91] },
  },
  {
    id: "suitcase", name: "Suitcase carry", muscles: "Obliques, grip, posture", group: "Core",
    matchWords: ["carry", "farmer"], gear: "dumbbell",
    startPose: { h: [50, 15], n: [50, 26], p: [50, 54], k1: [57, 72], f1: [64, 90], k2: [45, 73], f2: [38, 91], e1: [51, 40], w1: [52, 53], e2: [52, 40], w2: [46, 52] },
    endPose: { h: [50, 15], n: [50, 26], p: [50, 54], k1: [45, 73], f1: [38, 91], k2: [57, 72], f2: [64, 90], e1: [51, 40], w1: [52, 53], e2: [48, 40], w2: [54, 52] },
  },
  {
    id: "kickdrill", name: "Kick drill (kickboard)", muscles: "Quads, hips", group: "Cardio",
    matchWords: ["kickboard", "kick drill"], gear: "board",
    props: `<rect class="water" x="0" y="57" width="100" height="40"/>`,
    startPose: { h: [13, 57], n: [24, 58], p: [52, 60], k1: [71, 58], f1: [91, 56], k2: [71, 62], f2: [91, 64], e1: [10, 58], w1: [-3, 58] },
    endPose: { h: [13, 57], n: [24, 58], p: [52, 60], k1: [71, 62], f1: [91, 64], k2: [71, 58], f2: [91, 56], e1: [10, 58], w1: [-3, 58] },
  },
  {
    id: "walk", name: "Easy walk", muscles: "Calves, hamstrings, active recovery", group: "Cardio",
    matchWords: ["walk", "hike"],
    startPose: { h: [50, 14], n: [50, 25], p: [50, 53], k1: [57, 71], f1: [63, 90], k2: [44, 72], f2: [38, 90], e1: [47, 39], w1: [44, 52], e2: [50, 39], w2: [58, 50] },
    endPose: { h: [50, 14], n: [50, 25], p: [50, 53], k1: [44, 72], f1: [38, 90], k2: [57, 71], f2: [63, 90], e1: [50, 39], w1: [58, 50], e2: [47, 39], w2: [44, 52] },
  },
  {
    id: "glutebridge", name: "Glute bridge", muscles: "Glutes, hamstrings", group: "Warm-up",
    matchWords: ["glute bridge", "bridge"],
    startPose: { h: [9, 88], n: [20, 88], p: [48, 87], k1: [61, 73], f1: [68, 91], e1: [30, 90], w1: [42, 91] },
    endPose: { h: [15, 90], n: [24, 85], p: [48, 70], k1: [67, 72], f1: [68, 91], e1: [30, 90], w1: [42, 91] },
  },
  {
    id: "legswing", name: "Leg swings", muscles: "Hip flexors, hamstrings", group: "Warm-up",
    matchWords: ["leg swing"],
    props: `<line x1="30" y1="-6" x2="30" y2="91"/>`,
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [65, 64], f1: [80, 77], k2: [50, 72], f2: [50, 91], e1: [52, 38], w1: [58, 50], e2: [43, 36], w2: [30, 36] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [36, 65], f1: [21, 78], k2: [50, 72], f2: [50, 91], e1: [52, 38], w1: [58, 50], e2: [43, 36], w2: [30, 36] },
  },
  {
    id: "armcircles", name: "Arm circles", muscles: "Front shoulders, side shoulders, rear shoulders", group: "Warm-up",
    matchWords: ["arm circle"],
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [36, 21], w1: [23, 18], e2: [64, 21], w2: [77, 18] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [37, 29], w1: [24, 34], e2: [63, 29], w2: [76, 34] },
  },
  {
    id: "greatest", name: "World's greatest stretch", muscles: "Hips, hamstrings, upper back", group: "Warm-up",
    matchWords: ["greatest", "spiderman"],
    startPose: { h: [82, 64], n: [71, 67], p: [44, 74], k1: [63, 73], f1: [70, 91], k2: [27, 83], f2: [9, 91], e1: [76, 80], w1: [68, 91], e2: [77, 79], w2: [70, 91] },
    endPose: { h: [81, 61], n: [70, 64], p: [44, 74], k1: [63, 73], f1: [70, 91], k2: [27, 83], f2: [9, 91], e1: [72, 78], w1: [68, 91], e2: [69, 50], w2: [68, 37] },
  },
  {
    id: "quadstretch", name: "Standing quad stretch", muscles: "Quads, hip flexors", group: "Stretches",
    matchWords: ["quad stretch"],
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [59, 69], f1: [42, 60], k2: [50, 72], f2: [50, 91], e1: [47, 38], w1: [43, 51], e2: [47, 38], w2: [56, 48] },
    endPose: { h: [50, 13], n: [50, 24], p: [51, 52], k1: [54, 71], f1: [40, 58], k2: [51, 72], f2: [51, 91], e1: [46, 37], w1: [42, 50], e2: [48, 38], w2: [57, 48] },
  },
  {
    id: "hamstretch", name: "Standing hamstring stretch", muscles: "Hamstrings, calves", group: "Stretches",
    matchWords: ["hamstring stretch", "toe touch"],
    startPose: { h: [64, 30], n: [58, 39], p: [42, 62], k1: [57, 75], f1: [72, 87], k2: [54, 77], f2: [40, 91], e1: [58, 53], w1: [62, 66] },
    endPose: { h: [74, 44], n: [64, 49], p: [40, 63], k1: [55, 75], f1: [71, 87], k2: [54, 77], f2: [40, 91], e1: [59, 62], w1: [68, 72] },
  },
  {
    id: "hipflexor", name: "Kneeling hip flexor stretch", muscles: "Hip flexors, quads", group: "Stretches",
    matchWords: ["hip flexor", "couch stretch"],
    startPose: { h: [46, 31], n: [46, 42], p: [46, 70], k1: [65, 72], f1: [68, 91], k2: [39, 88], f2: [20, 91], e1: [54, 54], w1: [61, 65] },
    endPose: { h: [50, 34], n: [50, 45], p: [51, 73], k1: [70, 72], f1: [68, 91], k2: [39, 89], f2: [20, 91], e1: [53, 59], w1: [64, 66] },
  },
  {
    id: "figure4", name: "Figure-4 glute stretch", muscles: "Glutes, outer hip", group: "Stretches",
    matchWords: ["figure-4", "figure 4", "pigeon", "glute stretch"],
    startPose: { h: [7, 88], n: [18, 88], p: [46, 88], k1: [65, 87], f1: [62, 68], k2: [57, 72], f2: [76, 70], e1: [31, 83], w1: [44, 78] },
    endPose: { h: [7, 88], n: [18, 88], p: [46, 88], k1: [65, 83], f1: [60, 64], k2: [54, 70], f2: [72, 62], e1: [30, 81], w1: [42, 74] },
  },
  {
    id: "calfstretch", name: "Wall calf stretch", muscles: "Calves, Achilles", group: "Stretches",
    matchWords: ["calf stretch"],
    props: `<line x1="82" y1="-8" x2="82" y2="91"/>`,
    startPose: { h: [58, 19], n: [55, 29], p: [46, 56], k1: [55, 73], f1: [64, 91], k2: [36, 73], f2: [25, 89], e1: [67, 35], w1: [80, 30] },
    endPose: { h: [66, 22], n: [61, 32], p: [50, 58], k1: [64, 72], f1: [64, 91], k2: [38, 73], f2: [26, 89], e1: [71, 42], w1: [80, 32] },
  },
  {
    id: "doorway", name: "Doorway chest stretch", muscles: "Chest, front shoulders", group: "Stretches",
    matchWords: ["doorway", "chest stretch", "pec stretch"],
    props: `<line x1="34" y1="-10" x2="34" y2="91"/>`,
    startPose: { h: [48, 13], n: [48, 24], p: [48, 52], k1: [51, 71], f1: [54, 91], k2: [46, 71], f2: [44, 91], e1: [34, 23], w1: [36, 10] },
    endPose: { h: [58, 14], n: [57, 25], p: [54, 53], k1: [60, 72], f1: [62, 91], k2: [52, 72], f2: [46, 91], e1: [43, 21], w1: [36, 10] },
  },
  {
    id: "crossbody", name: "Cross-body shoulder stretch", muscles: "Rear shoulder, upper back", group: "Stretches",
    matchWords: ["cross-body", "cross body", "shoulder stretch"],
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [64, 25], w1: [77, 26], e2: [47, 38], w2: [58, 30] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [64, 24], w1: [78, 24], e2: [52, 38], w2: [60, 27] },
  },
  {
    id: "childspose", name: "Child's pose", muscles: "Lats, lower back, hips", group: "Stretches",
    matchWords: ["child", "lat stretch"],
    startPose: { h: [71, 87], n: [61, 84], p: [34, 76], k1: [49, 88], f1: [30, 91], e1: [75, 87], w1: [88, 90] },
    endPose: { h: [70, 88], n: [59, 86], p: [32, 80], k1: [49, 89], f1: [30, 91], e1: [73, 88], w1: [87, 90] },
  },
  {
    id: "ohstretch", name: "Overhead triceps stretch", muscles: "Triceps, lats", group: "Stretches",
    matchWords: ["triceps stretch", "tricep stretch"],
    startPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [53, 10], w1: [46, 22], e2: [63, 20], w2: [56, 9] },
    endPose: { h: [50, 13], n: [50, 24], p: [50, 52], k1: [47, 71], f1: [44, 91], k2: [53, 71], f2: [56, 91], e1: [42, 13], w1: [44, 26], e2: [63, 19], w2: [57, 7] },
  },
];

// Hundreds more moves (move-library.js), many of them equipment versions of the moves above.
MOVES.push(...buildMoreMoves(MOVES));

// Which figure stands for each built-in activity type. Custom types get a jumping jack.
const MOVE_FOR_ACTIVITY_TYPE = {
  lift: "deadlift", run: "run", bike: "bike", swim: "swim", basketball: "basketball", other: "stretch",
};

const MOVES_BY_ID = new Map(MOVES.map((move) => [move.id, move]));
const MOVES_BY_LOWER_CASE_NAME = new Map(MOVES.map((move) => [move.name.toLowerCase(), move]));

export function findMove(moveId) {
  return MOVES_BY_ID.get(moveId);
}

// "Romanian deadlift" -> deadlift, "Bulgarian split squat" -> lunge. Unknown lifts show a curl.
export function findMoveIdForExercise(exerciseName) {
  return findMoveIdByLongestMatchingWord(exerciseName) ?? "curl";
}

// Same as above, but null when no move matches the name (so two unknown names never count as the same lift).
export function findMoveIdByName(exerciseName) {
  return findMoveIdByLongestMatchingWord(exerciseName);
}

// A move's exact name always finds its own figure. Otherwise the longest matching word wins, so "split squat" beats "squat".
function findMoveIdByLongestMatchingWord(name) {
  const lowerCaseName = String(name ?? "").toLowerCase();
  const moveWithThisExactName = MOVES_BY_LOWER_CASE_NAME.get(lowerCaseName.trim());
  if (moveWithThisExactName) return moveWithThisExactName.id;
  let bestMoveId = null;
  let bestWordLength = 0;
  for (const move of MOVES) {
    for (const word of move.matchWords) {
      if (lowerCaseName.includes(word) && word.length > bestWordLength) {
        bestMoveId = move.id;
        bestWordLength = word.length;
      }
    }
  }
  return bestMoveId;
}

export function findMoveIdForActivityType(activityTypeId, customName = "") {
  if (MOVE_FOR_ACTIVITY_TYPE[activityTypeId]) return MOVE_FOR_ACTIVITY_TYPE[activityTypeId];
  return findMoveIdByLongestMatchingWord(customName) ?? "jumpingjack";
}


// ---------- Drawing ----------

const LIMB_SEGMENTS = [
  ["p", "k2", "far"], ["k2", "f2", "far"], ["n", "e2", "far"], ["e2", "w2", "far"],
  ["n", "p", "near"], ["n", "h", "near"],
  ["p", "k1", "near"], ["k1", "f1", "near"], ["n", "e1", "near"], ["e1", "w1", "near"],
];

// Moves whose poses have toe points (t1, t2) also draw feet, for calf, shin and foot work.
function getLimbSegments(move) {
  if (!move.startPose.t1) return LIMB_SEGMENTS;
  return [["f2", "t2", "far"], ...LIMB_SEGMENTS, ["f1", "t1", "near"]];
}

// isStill: draw the end pose and never move (small thumbnails in lists).
export function buildFigureSvg(moveId, { isStill = false } = {}) {
  const move = findMove(moveId) ?? findMove("jumpingjack");
  const limbLines = getLimbSegments(move).map(([, , depth]) => `<line class="limb ${depth}"/>`).join("");
  const gearHtml = {
    plate: `<g class="gear"><circle r="6" class="plate"/><circle r="1.6" class="plate-hole"/></g>`,
    dumbbell: `<g class="gear"><rect x="-5" y="-2.5" width="10" height="5" rx="1.5" class="plate"/></g>`,
    hammer: `<g class="gear"><rect x="-2.5" y="-5" width="5" height="10" rx="1.5" class="plate"/></g>`,
    ball: `<g class="gear"><circle r="6" class="ball"/><path d="M-6 0h12M0-6v12" class="ball-seam"/></g>`,
    board: `<g class="gear"><rect x="-3" y="-3" width="15" height="6" rx="2" class="board"/></g>`,
    kettlebell: `<g class="gear"><path d="M-3 1.5a3 3 0 0 1 6 0" class="kettlebell-handle"/><circle cy="5" r="4.5" class="plate"/></g>`,
    handle: `<g class="gear"><rect x="-1.5" y="-4.5" width="3" height="9" rx="1.5" class="handle"/></g>`,
  }[move.gear] ?? "";
  const farHandGearHtml = move.gearInBothHands ? gearHtml.replace('class="gear"', 'class="gear far-hand"') : "";
  const cableHtml = move.cableFrom ? `<line class="cable"/>` : "";

  return `
    <svg class="figure" viewBox="0 -12 100 106" data-move="${move.id}" ${isStill ? "data-still" : ""} aria-hidden="true">
      <line class="floor" x1="4" y1="93" x2="96" y2="93"/>
      <g class="props">${move.props ?? ""}</g>
      ${cableHtml}
      ${limbLines}
      <circle class="head" r="6.5"/>
      ${gearHtml}
      ${farHandGearHtml}
    </svg>`;
}

function fillInFarJoints(pose) {
  const filledPose = { ...pose, k2: pose.k2 ?? pose.k1, f2: pose.f2 ?? pose.f1, e2: pose.e2 ?? pose.e1, w2: pose.w2 ?? pose.w1 };
  if (pose.t1) filledPose.t2 = pose.t2 ?? pose.t1;
  return filledPose;
}

function blendPoses(startPose, endPose, amount) {
  const blendedPose = {};
  for (const jointName of Object.keys(startPose)) {
    const [startX, startY] = startPose[jointName];
    const [endX, endY] = endPose[jointName];
    blendedPose[jointName] = [startX + (endX - startX) * amount, startY + (endY - startY) * amount];
  }
  return blendedPose;
}

function placeFigure(figureSvg, move, amount) {
  const pose = blendPoses(fillInFarJoints(move.startPose), fillInFarJoints(move.endPose), amount);
  const limbLines = figureSvg.querySelectorAll(".limb");
  getLimbSegments(move).forEach(([fromJoint, toJoint], index) => {
    limbLines[index].setAttribute("x1", pose[fromJoint][0]);
    limbLines[index].setAttribute("y1", pose[fromJoint][1]);
    limbLines[index].setAttribute("x2", pose[toJoint][0]);
    limbLines[index].setAttribute("y2", pose[toJoint][1]);
  });
  const head = figureSvg.querySelector(".head");
  head.setAttribute("cx", pose.h[0]);
  head.setAttribute("cy", pose.h[1]);
  figureSvg.querySelector(".gear")?.setAttribute("transform", `translate(${pose.w1[0]} ${pose.w1[1]})`);
  figureSvg.querySelector(".gear.far-hand")?.setAttribute("transform", `translate(${pose.w2[0]} ${pose.w2[1]})`);
  const cable = figureSvg.querySelector(".cable");
  if (cable) {
    cable.setAttribute("x1", move.cableFrom[0]);
    cable.setAttribute("y1", move.cableFrom[1]);
    cable.setAttribute("x2", pose.w1[0]);
    cable.setAttribute("y2", pose.w1[1]);
  }
}

// One loop moves every figure on screen.
// data-paused stops a figure; data-slow plays it at a third of the speed.
const SECONDS_PER_REP = 2.4;
const progressThroughRep = new WeakMap();
let lastFrameTime = performance.now();

// With hundreds of figures in a list, only the ones you can see are moved each frame.
const figuresOffScreen = new WeakSet();
const watchedFigures = new WeakSet();
const offScreenWatcher = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) figuresOffScreen.delete(entry.target);
    else figuresOffScreen.add(entry.target);
  }
}, { rootMargin: "200px" });

function moveAllFigures(frameTime) {
  const secondsSinceLastFrame = Math.min((frameTime - lastFrameTime) / 1000, 0.1);
  lastFrameTime = frameTime;

  for (const figureSvg of document.querySelectorAll("svg.figure")) {
    if (!watchedFigures.has(figureSvg)) { watchedFigures.add(figureSvg); offScreenWatcher.observe(figureSvg); }
    const move = findMove(figureSvg.dataset.move);
    if (figureSvg.hasAttribute("data-still")) {
      if (!progressThroughRep.has(figureSvg)) placeFigure(figureSvg, move, 1);
      progressThroughRep.set(figureSvg, 0);
      continue;
    }
    if (figuresOffScreen.has(figureSvg) && progressThroughRep.has(figureSvg)) continue;
    let repProgress = progressThroughRep.get(figureSvg) ?? 0;
    if (!figureSvg.hasAttribute("data-paused")) {
      const speed = figureSvg.hasAttribute("data-slow") ? 1 / 3 : 1;
      repProgress = (repProgress + (secondsSinceLastFrame / SECONDS_PER_REP) * speed) % 1;
    }
    progressThroughRep.set(figureSvg, repProgress);
    const smoothAmount = (1 - Math.cos(repProgress * 2 * Math.PI)) / 2; // eases out and back
    placeFigure(figureSvg, move, smoothAmount);
  }
  requestAnimationFrame(moveAllFigures);
}

requestAnimationFrame(moveAllFigures);
