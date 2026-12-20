// Animated stick figures that show how each move is done.
// Each move has two poses (start and end). The figure glides between them and back, forever.
// A pose is a set of joint points on a 100 x 100 side view, floor at y = 91.
//   h head, n neck/shoulders, p hips, k1/f1 near knee/foot, k2/f2 far knee/foot,
//   e1/w1 near elbow/wrist, e2/w2 far elbow/wrist. A far joint left out copies the near one.

const STANDING = {
  h: [50, 14], n: [50, 25], p: [50, 53], k1: [50, 72], f1: [50, 91], e1: [54, 39], w1: [57, 52],
};

// Gear drawn at a joint: plate (barbell seen end-on), dumbbell, or ball.
// Props are drawn once and never move (bench, pull-up bar, bike, water).
export const MOVES = [
  {
    id: "squat", name: "Squat", muscles: "Quads, glutes, core",
    matchWords: ["squat"], gear: "plate",
    startPose: { ...STANDING, e1: [42, 33], w1: [47, 24] },
    endPose: { h: [60, 38], n: [54, 47], p: [38, 69], k1: [58, 70], f1: [51, 91], e1: [44, 53], w1: [51, 46] },
  },
  {
    id: "deadlift", name: "Deadlift", muscles: "Glutes, hamstrings, back",
    matchWords: ["deadlift", "rdl"], gear: "plate",
    startPose: { h: [70, 41], n: [63, 45], p: [40, 58], k1: [50, 73], f1: [47, 91], e1: [63, 59], w1: [63, 73] },
    endPose: { ...STANDING, p: [48, 53], k1: [49, 72], f1: [47, 91], w1: [50, 56] },
  },
  {
    id: "bench", name: "Bench press", muscles: "Chest, triceps, shoulders",
    matchWords: ["bench", "chest press"], gear: "plate",
    props: `<rect x="18" y="70" width="48" height="5" rx="2"/><line x1="24" y1="75" x2="24" y2="91"/><line x1="60" y1="75" x2="60" y2="91"/>`,
    startPose: { h: [22, 62], n: [31, 66], p: [60, 66], k1: [74, 70], f1: [80, 91], e1: [40, 64], w1: [36, 50] },
    endPose: { h: [22, 62], n: [31, 66], p: [60, 66], k1: [74, 70], f1: [80, 91], e1: [34, 51], w1: [33, 36] },
  },
  {
    id: "overhead", name: "Overhead press", muscles: "Shoulders, triceps",
    matchWords: ["overhead", "shoulder press", "military"], gear: "plate",
    startPose: { ...STANDING, e1: [60, 36], w1: [57, 25] },
    endPose: { ...STANDING, e1: [52, 11], w1: [52, -3] },
  },
  {
    id: "row", name: "Barbell row", muscles: "Back, lats, biceps",
    matchWords: ["row"], gear: "plate",
    startPose: { h: [72, 40], n: [64, 44], p: [38, 54], k1: [45, 72], f1: [42, 91], e1: [64, 58], w1: [64, 72] },
    endPose: { h: [72, 40], n: [64, 44], p: [38, 54], k1: [45, 72], f1: [42, 91], e1: [48, 48], w1: [56, 58] },
  },
  {
    id: "pullup", name: "Pull-up", muscles: "Lats, upper back, biceps",
    matchWords: ["pull-up", "pull up", "pullup", "chin"],
    props: `<line x1="28" y1="2" x2="72" y2="2"/>`,
    startPose: { h: [56, 20], n: [50, 30], p: [50, 58], k1: [52, 75], f1: [46, 89], e1: [46, 16], w1: [50, 2] },
    endPose: { h: [53, -3], n: [50, 10], p: [50, 38], k1: [52, 55], f1: [46, 69], e1: [41, 12], w1: [50, 2] },
  },
  {
    id: "pushup", name: "Push-up", muscles: "Chest, triceps, core",
    matchWords: ["push-up", "push up", "pushup"],
    startPose: { h: [22, 58], n: [30, 64], p: [58, 74], k1: [72, 82], f1: [88, 90], e1: [31, 77], w1: [32, 90] },
    endPose: { h: [22, 78], n: [30, 82], p: [58, 84], k1: [72, 87], f1: [88, 90], e1: [40, 80], w1: [32, 90] },
  },
  {
    id: "lunge", name: "Lunge", muscles: "Quads, glutes",
    matchWords: ["lunge", "split squat"], gear: "dumbbell",
    startPose: { ...STANDING, k1: [58, 71], f1: [64, 91], k2: [44, 72], f2: [36, 91] },
    endPose: { h: [50, 28], n: [50, 39], p: [50, 66], k1: [67, 67], f1: [67, 91], k2: [44, 85], f2: [30, 91], e1: [50, 53], w1: [50, 67] },
  },
  {
    id: "curl", name: "Biceps curl", muscles: "Biceps, forearms",
    matchWords: ["curl"], gear: "dumbbell",
    startPose: { ...STANDING, e1: [52, 40], w1: [53, 55] },
    endPose: { ...STANDING, e1: [52, 40], w1: [60, 30] },
  },
  {
    id: "plank", name: "Plank", muscles: "Core, shoulders",
    matchWords: ["plank", "crunch", "sit-up", "situp", "core"],
    startPose: { h: [24, 70], n: [32, 74], p: [60, 77], k1: [74, 84], f1: [88, 91], e1: [32, 91], w1: [44, 91] },
    endPose: { h: [24, 69], n: [32, 73], p: [60, 73], k1: [74, 82], f1: [88, 91], e1: [32, 91], w1: [44, 91] },
  },
  {
    id: "stretch", name: "Stretch", muscles: "Hamstrings, back, shoulders",
    matchWords: ["stretch", "yoga", "fold", "mobility"],
    startPose: { ...STANDING, e1: [50, 8], w1: [50, -6] },
    endPose: { h: [67, 82], n: [62, 74], p: [44, 53], k1: [47, 72], f1: [50, 91], e1: [63, 83], w1: [61, 90] },
  },
  {
    id: "run", name: "Run", muscles: "Legs, heart and lungs",
    matchWords: ["run", "jog", "sprint"],
    startPose: { h: [57, 15], n: [54, 25], p: [50, 52], k1: [62, 64], f1: [58, 82], k2: [44, 70], f2: [30, 76], e1: [62, 36], w1: [68, 28], e2: [42, 36], w2: [40, 48] },
    endPose: { h: [57, 15], n: [54, 25], p: [50, 52], k2: [62, 64], f2: [58, 82], k1: [44, 70], f1: [30, 76], e2: [62, 36], w2: [68, 28], e1: [42, 36], w1: [40, 48] },
  },
  {
    id: "bike", name: "Bike", muscles: "Legs, heart and lungs",
    matchWords: ["bike", "cycl", "spin"],
    props: `<circle cx="26" cy="76" r="14" fill="none"/><circle cx="76" cy="76" r="14" fill="none"/>
      <polyline points="26,76 50,76 42,52 68,50 76,76" fill="none"/><line x1="50" y1="76" x2="68" y2="50"/>
      <line x1="36" y1="51" x2="47" y2="51"/><line x1="66" y1="46" x2="72" y2="45"/>`,
    startPose: { h: [66, 22], n: [60, 31], p: [42, 48], k1: [58, 58], f1: [56, 80], k2: [54, 54], f2: [44, 72], e1: [64, 40], w1: [70, 46] },
    endPose: { h: [66, 22], n: [60, 31], p: [42, 48], k2: [58, 58], f2: [56, 80], k1: [54, 54], f1: [44, 72], e1: [64, 40], w1: [70, 46] },
  },
  {
    id: "swim", name: "Swim", muscles: "Whole body",
    matchWords: ["swim", "lap", "kick"],
    props: `<rect class="water" x="0" y="57" width="100" height="40"/>`,
    startPose: { h: [20, 54], n: [28, 56], p: [56, 58], k1: [72, 57], f1: [88, 54], k2: [72, 60], f2: [88, 64], e1: [16, 56], w1: [4, 56], e2: [36, 66], w2: [48, 68] },
    endPose: { h: [20, 54], n: [28, 56], p: [56, 58], k2: [72, 57], f2: [88, 54], k1: [72, 60], f1: [88, 64], e2: [16, 56], w2: [4, 56], e1: [30, 44], w1: [16, 50] },
  },
  {
    id: "basketball", name: "Basketball", muscles: "Legs, arms, heart and lungs",
    matchWords: ["basketball", "hoop", "shoot"], gear: "ball",
    startPose: { h: [50, 32], n: [50, 42], p: [46, 66], k1: [58, 76], f1: [50, 91], e1: [58, 48], w1: [56, 36] },
    endPose: { h: [50, 10], n: [50, 21], p: [50, 48], k1: [53, 66], f1: [50, 83], e1: [55, 7], w1: [56, -6] },
  },
  {
    id: "jumpingjack", name: "Jumping jack", muscles: "Whole body",
    matchWords: ["jumping jack", "cardio", "hiit"],
    startPose: { ...STANDING, k1: [46, 72], f1: [46, 91], k2: [54, 72], f2: [54, 91], e1: [42, 38], w1: [40, 52], e2: [58, 38], w2: [60, 52] },
    endPose: { ...STANDING, k1: [42, 72], f1: [34, 91], k2: [58, 72], f2: [66, 91], e1: [38, 16], w1: [34, 4], e2: [62, 16], w2: [66, 4] },
  },
];

// Which figure stands for each built-in activity type. Custom types get a jumping jack.
const MOVE_FOR_ACTIVITY_TYPE = {
  lift: "deadlift", run: "run", bike: "bike", swim: "swim", basketball: "basketball", other: "stretch",
};

export function findMove(moveId) {
  return MOVES.find((move) => move.id === moveId);
}

// "Romanian deadlift" -> deadlift, "Bulgarian split squat" -> lunge. Unknown lifts show a curl.
export function findMoveIdForExercise(exerciseName) {
  return findMoveIdByLongestMatchingWord(exerciseName) ?? "curl";
}

// The longest matching word wins, so "split squat" beats "squat".
function findMoveIdByLongestMatchingWord(name) {
  const lowerCaseName = String(name ?? "").toLowerCase();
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

// isStill: draw the end pose and never move (small thumbnails in lists).
export function buildFigureSvg(moveId, { isStill = false } = {}) {
  const move = findMove(moveId) ?? findMove("jumpingjack");
  const limbLines = LIMB_SEGMENTS.map(([, , depth]) => `<line class="limb ${depth}"/>`).join("");
  const gearHtml = {
    plate: `<g class="gear"><circle r="6" class="plate"/><circle r="1.6" class="plate-hole"/></g>`,
    dumbbell: `<g class="gear"><rect x="-5" y="-2.5" width="10" height="5" rx="1.5" class="plate"/></g>`,
    ball: `<g class="gear"><circle r="6" class="ball"/><path d="M-6 0h12M0-6v12" class="ball-seam"/></g>`,
  }[move.gear] ?? "";

  return `
    <svg class="figure" viewBox="0 -12 100 106" data-move="${move.id}" ${isStill ? "data-still" : ""} aria-hidden="true">
      <line class="floor" x1="4" y1="93" x2="96" y2="93"/>
      <g class="props">${move.props ?? ""}</g>
      ${limbLines}
      <circle class="head" r="6.5"/>
      ${gearHtml}
    </svg>`;
}

function fillInFarJoints(pose) {
  return { ...pose, k2: pose.k2 ?? pose.k1, f2: pose.f2 ?? pose.f1, e2: pose.e2 ?? pose.e1, w2: pose.w2 ?? pose.w1 };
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
  LIMB_SEGMENTS.forEach(([fromJoint, toJoint], index) => {
    limbLines[index].setAttribute("x1", pose[fromJoint][0]);
    limbLines[index].setAttribute("y1", pose[fromJoint][1]);
    limbLines[index].setAttribute("x2", pose[toJoint][0]);
    limbLines[index].setAttribute("y2", pose[toJoint][1]);
  });
  const head = figureSvg.querySelector(".head");
  head.setAttribute("cx", pose.h[0]);
  head.setAttribute("cy", pose.h[1]);
  figureSvg.querySelector(".gear")?.setAttribute("transform", `translate(${pose.w1[0]} ${pose.w1[1]})`);
}

// One loop moves every figure on screen.
// data-paused stops a figure; data-slow plays it at a third of the speed.
const SECONDS_PER_REP = 2.4;
const progressThroughRep = new WeakMap();
let lastFrameTime = performance.now();

function moveAllFigures(frameTime) {
  const secondsSinceLastFrame = Math.min((frameTime - lastFrameTime) / 1000, 0.1);
  lastFrameTime = frameTime;

  for (const figureSvg of document.querySelectorAll("svg.figure")) {
    const move = findMove(figureSvg.dataset.move);
    if (figureSvg.hasAttribute("data-still")) {
      if (!progressThroughRep.has(figureSvg)) placeFigure(figureSvg, move, 1);
      progressThroughRep.set(figureSvg, 0);
      continue;
    }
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
