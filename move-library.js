// Hundreds more stick-figure moves, added after the hand-drawn ones in figures.js.
//
// Most poses here are built from angles instead of typed-in joint points (see buildPose), so every
// figure keeps the same limb lengths. Each move is one line: makeMove(id, name, muscles, group, poses, ...looks).
// A "look" adds gear, props (bench, rails, box), a cable, equipment and match words. Props from several looks add up.
//
// New moves face right. Ids never change once added, because plans, goals and logs point at them by name and id.

// ---------- Building poses from angles ----------

// Angles are in degrees: 0 points right, 90 points up, 180 points left, -90 points down.
const LIMB_LENGTHS = { torso: 28, neck: 11, thigh: 20, shin: 19, upperArm: 14, forearm: 13, foot: 8 };

function reach([fromX, fromY], angleInDegrees, length) {
  const angleInRadians = (angleInDegrees * Math.PI) / 180;
  return [Math.round((fromX + Math.cos(angleInRadians) * length) * 10) / 10, Math.round((fromY - Math.sin(angleInRadians) * length) * 10) / 10];
}

// Starts at the hip point and follows each body part's angle outward.
// thigh2/shin2 and arm2/forearm2 are the far leg and arm (left out = same as the near one).
// foot/foot2 add toes, for moves where the ankle matters (calf raises, tibialis raises).
function buildPose(hipPoint, parts = {}) {
  const {
    torso = 90, head = torso, torsoLength = LIMB_LENGTHS.torso,
    thigh = -90, shin = thigh, arm = -88, forearm = arm,
  } = parts;
  const neck = reach(hipPoint, torso, torsoLength);
  const pose = { h: reach(neck, head, LIMB_LENGTHS.neck), n: neck, p: [...hipPoint] };
  pose.k1 = reach(hipPoint, thigh, LIMB_LENGTHS.thigh);
  pose.f1 = reach(pose.k1, shin, LIMB_LENGTHS.shin);
  pose.e1 = reach(neck, arm, LIMB_LENGTHS.upperArm);
  pose.w1 = reach(pose.e1, forearm, LIMB_LENGTHS.forearm);
  if (parts.thigh2 !== undefined) {
    pose.k2 = reach(hipPoint, parts.thigh2, LIMB_LENGTHS.thigh);
    pose.f2 = reach(pose.k2, parts.shin2 ?? parts.thigh2, LIMB_LENGTHS.shin);
  }
  if (parts.arm2 !== undefined) {
    pose.e2 = reach(neck, parts.arm2, LIMB_LENGTHS.upperArm);
    pose.w2 = reach(pose.e2, parts.forearm2 ?? parts.arm2, LIMB_LENGTHS.forearm);
  }
  if (parts.foot !== undefined) {
    pose.t1 = reach(pose.f1, parts.foot, LIMB_LENGTHS.foot);
    pose.t2 = reach(pose.f2 ?? pose.f1, parts.foot2 ?? parts.foot, LIMB_LENGTHS.foot);
  }
  return pose;
}

// Common body positions. Each takes the same parts as buildPose to change arms, legs and lean.
const standing = (parts = {}) => buildPose([50, 52], parts); // feet on the floor at x 50
const onToes = (parts = {}) => buildPose([51, 47], { foot: -38, ...parts }); // heels up, toes still on the floor
const seated = (parts = {}) => buildPose([40, 70], { thigh: 0, shin: -90, ...parts }); // on a seat, feet on the floor
const lyingOnBench = (parts = {}) => buildPose([60, 66], { torso: 180, thigh: -20, shin: -90, ...parts }); // head to the left
const lyingOnFloor = (parts = {}) => buildPose([56, 86], { torso: 180, thigh: 0, shin: 0, arm: -10, ...parts }); // head to the left
const handsAndKnees = (parts = {}) => buildPose([36, 71], { torso: 12, head: 20, thigh: -90, shin: 180, arm: -90, ...parts });
const tallKneeling = (parts = {}) => buildPose([50, 71], { thigh: -90, shin: 180, ...parts }); // knees on the floor, body upright
const hanging = (parts = {}) => buildPose([50, 58], { arm: 90, forearm: 90, ...parts }); // hands on a bar at y 2

const pair = (startPose, endPose) => ({ startPose, endPose });

// Copies the poses of a move that already exists, so its equipment versions move the same way.
let existingMovesById = new Map();
const posesOf = (moveId) => {
  const existingMove = existingMovesById.get(moveId);
  return { startPose: existingMove.startPose, endPose: existingMove.endPose };
};

function makeMove(id, name, muscles, group, poses, ...looks) {
  const move = { id, name, muscles, group, equipment: "Bodyweight", matchWords: [], props: "", ...poses };
  for (const look of looks) {
    const { props = "", matchWords = [], ...otherSettings } = look;
    Object.assign(move, otherSettings);
    move.props += props;
    move.matchWords = [...move.matchWords, ...matchWords];
  }
  return move;
}

// ---------- Looks: gear, props, cables ----------

const BARBELL = { gear: "plate", equipment: "Barbell" };
const EZ_BAR = { gear: "plate", equipment: "EZ bar" };
const DUMBBELLS = { gear: "dumbbell", gearInBothHands: true, equipment: "Dumbbell" };
const DUMBBELL = { gear: "dumbbell", equipment: "Dumbbell" };
const HAMMER_GRIP = { gear: "hammer", gearInBothHands: true, equipment: "Dumbbell" };
const KETTLEBELL = { gear: "kettlebell", equipment: "Kettlebell" };
const PLATE = { gear: "plate", equipment: "Plate" };
const BAND = { equipment: "Band" };
const TRAP_BAR = { gear: "plate", equipment: "Trap bar" };
const LANDMINE = { gear: "plate", equipment: "Landmine", props: `<line x1="10" y1="90" x2="40" y2="70"/>` };
const MACHINE = { gear: "handle", equipment: "Machine" };
const SMITH = { gear: "plate", equipment: "Smith machine", props: `<line x1="74" y1="-10" x2="74" y2="91"/><line x1="26" y1="-10" x2="26" y2="91"/>` };

const TOWER_IN_FRONT = `<line x1="90" y1="-10" x2="90" y2="91"/>`;
const TOWER_BEHIND = `<line x1="8" y1="-10" x2="8" y2="91"/>`;
const CABLE_HIGH_FRONT = { gear: "handle", equipment: "Cable", cableFrom: [88, -6], props: TOWER_IN_FRONT };
const CABLE_MID_FRONT = { gear: "handle", equipment: "Cable", cableFrom: [88, 26], props: TOWER_IN_FRONT };
const CABLE_LOW_FRONT = { gear: "handle", equipment: "Cable", cableFrom: [88, 88], props: TOWER_IN_FRONT };
const CABLE_HIGH_BEHIND = { gear: "handle", equipment: "Cable", cableFrom: [10, -6], props: TOWER_BEHIND };
const CABLE_MID_BEHIND = { gear: "handle", equipment: "Cable", cableFrom: [10, 26], props: TOWER_BEHIND };
const CABLE_LOW_BEHIND = { gear: "handle", equipment: "Cable", cableFrom: [10, 88], props: TOWER_BEHIND };
const BAND_LOW_FRONT = { equipment: "Band", cableFrom: [86, 89] };
const BAND_MID_FRONT = { equipment: "Band", cableFrom: [90, 30], props: TOWER_IN_FRONT };

const FLAT_BENCH = { props: `<rect x="18" y="70" width="48" height="5" rx="2"/><line x1="24" y1="75" x2="24" y2="91"/><line x1="60" y1="75" x2="60" y2="91"/>` };
const INCLINE_BENCH = { props: `<line x1="22" y1="44" x2="42" y2="72"/><rect x="34" y="72" width="22" height="5" rx="2"/><line x1="45" y1="77" x2="45" y2="91"/>` };
const DECLINE_BENCH = { props: `<line x1="18" y1="79" x2="70" y2="66"/><line x1="44" y1="73" x2="44" y2="91"/><line x1="74" y1="66" x2="74" y2="78"/>` };
const SEAT = { props: `<rect x="26" y="72" width="28" height="5" rx="2"/><line x1="40" y1="77" x2="40" y2="91"/>` };
const SEAT_WITH_BACK = { props: `<rect x="26" y="72" width="28" height="5" rx="2"/><line x1="40" y1="77" x2="40" y2="91"/><line x1="28" y1="38" x2="31" y2="72"/>` };
const PREACHER_PAD = { props: `<rect x="26" y="72" width="22" height="5" rx="2"/><line x1="37" y1="77" x2="37" y2="91"/><line x1="52" y1="38" x2="64" y2="56"/>` };
const PULL_UP_BAR = { props: `<line x1="28" y1="2" x2="72" y2="2"/>` };
const DIP_BARS = { props: `<line x1="38" y1="48" x2="66" y2="48"/><line x1="44" y1="48" x2="44" y2="91"/><line x1="62" y1="48" x2="62" y2="91"/>` };
const BOX = { props: `<rect x="64" y="70" width="26" height="21" rx="2"/>` };
const BOX_BEHIND = { props: `<rect x="14" y="74" width="24" height="17" rx="2"/>` };
const STEP = { props: `<rect x="36" y="85" width="34" height="6" rx="1"/>` };
const SLANT_BOARD = { props: `<polygon points="30,91 72,91 30,84"/>` };
const WALL_BEHIND = { props: `<line x1="22" y1="-10" x2="22" y2="91"/>` };
const WALL_IN_FRONT = { props: `<line x1="82" y1="-10" x2="82" y2="91"/>` };
const ANKLE_ANCHOR = { props: `<rect x="76" y="80" width="12" height="7" rx="2"/>` };
const PARALLETTES = { props: `<line x1="40" y1="82" x2="60" y2="82"/><line x1="44" y1="82" x2="44" y2="91"/><line x1="56" y1="82" x2="56" y2="91"/>` };
const MAT = { props: `<rect x="6" y="91" width="88" height="2" rx="1"/>` };

// ---------- Shared movement patterns ----------

const SQUAT_BOTTOM = { torso: 55, thigh: 2, shin: -106 };
const BACK_SQUAT = pair(standing({ arm: 210, forearm: 80 }), buildPose([36, 73], { ...SQUAT_BOTTOM, arm: 178, forearm: 50 }));
const FRONT_SQUAT = pair(standing({ arm: 5, forearm: 150 }), buildPose([38, 73], { torso: 70, thigh: 0, shin: -110, arm: -15, forearm: 135 }));
const BODYWEIGHT_SQUAT = pair(standing({ arm: -88 }), buildPose([36, 73], { ...SQUAT_BOTTOM, arm: 0 }));
const OVERHEAD_SQUAT = pair(standing({ arm: 95 }), buildPose([38, 73], { torso: 68, thigh: 0, shin: -110, arm: 100 }));
const DUMBBELL_SQUAT = pair(standing({ arm: -90 }), buildPose([37, 72], { torso: 62, thigh: 2, shin: -108, arm: -90 }));
const SUMO_SQUAT = pair(standing({ thigh: -80, thigh2: -100, arm: -90 }), buildPose([48, 70], { torso: 80, thigh: -30, shin: -80, thigh2: -150, shin2: -100, arm: -90 }));
const WALL_SIT = pair(buildPose([30, 72], { thigh: 0, shin: -90, arm: -90 }), buildPose([30, 72], { thigh: 0, shin: -90, arm: 0 }));
const HACK_SQUAT = pair(buildPose([40, 54], { torso: 100, thigh: -70, shin: -95, arm: 70, forearm: 160 }), buildPose([30, 70], { torso: 110, thigh: -10, shin: -112, arm: 50, forearm: 170 }));
const LEG_PRESS = pair(buildPose([32, 74], { torso: 140, thigh: 62, shin: -18, arm: -60, forearm: -20 }), buildPose([32, 74], { torso: 140, thigh: 30, shin: 30, arm: -60, forearm: -20 }));
const SPLIT_SQUAT = pair(buildPose([46, 54], { thigh: -60, shin: -84, thigh2: -112, shin2: -138, arm: -90 }), buildPose([46, 67], { thigh: -8, shin: -98, thigh2: -92, shin2: -172, arm: -90 }));
const FORWARD_LUNGE = pair(standing({ arm: -90 }), buildPose([46, 67], { thigh: -8, shin: -98, thigh2: -92, shin2: -172, arm: -90 }));
const LATERAL_LUNGE = pair(standing({ thigh: -78, thigh2: -102, arm: -60, forearm: 10 }), buildPose([38, 72], { torso: 75, thigh: -20, shin: -40, thigh2: -125, shin2: -95, arm: -40, forearm: 20 }));
const STEP_UP = pair(buildPose([54, 52], { thigh: 10, shin: -88, thigh2: -100, shin2: -95, arm: -90 }), buildPose([74, 31], { thigh: -88, thigh2: -100, shin2: -150, arm: -90 }));
const HINGE_FROM_FLOOR = pair(buildPose([40, 60], { torso: 32, thigh: -30, shin: -102, arm: -90 }), standing({ arm: -90 }));
const ROMANIAN_HINGE = pair(standing({ arm: -88 }), buildPose([42, 56], { torso: 12, thigh: -80, shin: -100, arm: -90 }));
const SUMO_HINGE = pair(buildPose([44, 64], { torso: 45, thigh: -20, shin: -95, arm: -90 }), standing({ arm: -90 }));
const GOOD_MORNING = pair(standing({ arm: 210, forearm: 80 }), buildPose([44, 55], { torso: 10, thigh: -82, shin: -96, arm: 160, forearm: 20 }));
const SINGLE_LEG_HINGE = pair(standing({ arm: -90 }), buildPose([48, 53], { torso: 8, thigh: -92, thigh2: 175, shin2: 178, arm: -90 }));
const HIP_THRUST = pair(buildPose([42, 84], { torso: 150, thigh: 25, shin: -82, arm: -45, forearm: 20 }), buildPose([46, 66], { torso: 175, thigh: -8, shin: -82, arm: -10, forearm: 20 }));
const SINGLE_LEG_BRIDGE = pair(buildPose([50, 87], { torso: 180, thigh: 40, shin: -60, thigh2: 50, shin2: 50, arm: -10 }), buildPose([50, 72], { torso: 200, thigh: -10, shin: -80, thigh2: 25, shin2: 25, arm: -30 }));
const CALF_RAISE = pair(standing({ foot: 0, arm: -90 }), onToes({ arm: -90 }));
const SINGLE_LEG_CALF_RAISE = pair(standing({ foot: 0, thigh2: -120, shin2: -170, arm: -90 }), onToes({ thigh2: -120, shin2: -170, arm: -90 }));

const BENCH_PRESS = pair(lyingOnBench({ arm: -75, forearm: 92 }), lyingOnBench({ arm: 92 }));
const INCLINE_PRESS = pair(buildPose([46, 69], { torso: 125, thigh: -8, shin: -90, arm: -60, forearm: 100 }), buildPose([46, 69], { torso: 125, thigh: -8, shin: -90, arm: 75, forearm: 80 }));
const DECLINE_PRESS = pair(buildPose([58, 70], { torso: 195, thigh: 15, shin: -60, arm: -80, forearm: 95 }), buildPose([58, 70], { torso: 195, thigh: 15, shin: -60, arm: 98 }));
const FLOOR_PRESS = pair(lyingOnFloor({ thigh: 40, shin: -50, arm: -90, forearm: 90 }), lyingOnFloor({ thigh: 40, shin: -50, arm: 90 }));
const LYING_FLY = pair(lyingOnBench({ arm: -60, forearm: -20 }), lyingOnBench({ arm: 90, forearm: 80 }));
const INCLINE_FLY = pair(buildPose([46, 69], { torso: 125, thigh: -8, shin: -90, arm: -30, forearm: 0 }), buildPose([46, 69], { torso: 125, thigh: -8, shin: -90, arm: 60, forearm: 45 }));
const SEATED_FLY = pair(seated({ arm: 175, arm2: 5, forearm: 160, forearm2: 20 }), seated({ arm: 10, forearm: 0 }));
const STANDING_FLY = pair(buildPose([50, 52], { torso: 82, thigh: -80, thigh2: -100, arm: 150, forearm: 170, arm2: 30, forearm2: 10 }), buildPose([50, 52], { torso: 82, thigh: -80, thigh2: -100, arm: -20, forearm: -10 }));
const LOW_TO_HIGH_FLY = pair(standing({ arm: -130, arm2: -50 }), standing({ arm: 30, forearm: 40 }));
const HIGH_TO_LOW_FLY = pair(standing({ arm: 150, arm2: 30 }), buildPose([50, 52], { torso: 85, arm: -50, forearm: -60 }));
const STANDING_CHEST_PRESS = pair(buildPose([50, 52], { torso: 85, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 190, forearm: 0 }), buildPose([50, 52], { torso: 85, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 0 }));
const SEATED_CHEST_PRESS = pair(seated({ arm: 190, forearm: 10 }), seated({ arm: 2 }));
const PUSH_UP_FROM_FEET = pair(buildPose([40, 74], { torso: 18, head: 20, thigh: 206, arm: -90 }), buildPose([40, 82], { torso: 8, head: 10, thigh: 193, arm: 165, forearm: -55 }));

const STANDING_PRESS = pair(standing({ arm: -55, forearm: 100 }), standing({ arm: 88, forearm: 90 }));
const SEATED_PRESS = pair(seated({ arm: -55, forearm: 100 }), seated({ arm: 88, forearm: 90 }));
const FRONT_RAISE = pair(standing({ arm: -85 }), standing({ arm: 5 }));
const REAR_FLY = pair(buildPose([42, 56], { torso: 22, thigh: -75, shin: -100, arm: -90 }), buildPose([42, 56], { torso: 22, thigh: -75, shin: -100, arm: 170, arm2: 10 }));
const SEATED_REAR_FLY = pair(seated({ arm: 0, forearm: 0 }), seated({ arm: 175, arm2: 5 }));
const UPRIGHT_ROW = pair(standing({ arm: -85 }), standing({ arm: 165, forearm: -10 }));
const SHRUG = pair(standing({ arm: -90 }), standing({ arm: -90, torsoLength: 31 }));
const FACE_PULL = pair(standing({ arm: 5 }), standing({ arm: 175, forearm: 70 }));
const EXTERNAL_ROTATION = pair(standing({ arm: -90, forearm: 180 }), standing({ arm: -90, forearm: 0 }));
const Y_RAISE = pair(buildPose([42, 56], { torso: 25, thigh: -75, shin: -100, arm: -90 }), buildPose([42, 56], { torso: 25, thigh: -75, shin: -100, arm: 45 }));

const BENT_ROW = pair(buildPose([40, 56], { torso: 20, thigh: -72, shin: -102, arm: -90 }), buildPose([40, 56], { torso: 20, thigh: -72, shin: -102, arm: 205, forearm: -70 }));
const SEATED_ROW = pair(seated({ torso: 80, arm: 0 }), seated({ torso: 95, arm: 195, forearm: 0 }));
const CHEST_SUPPORTED_ROW = pair(buildPose([40, 64], { torso: 40, thigh: -40, shin: -95, arm: -90 }), buildPose([40, 64], { torso: 40, thigh: -40, shin: -95, arm: 220, forearm: -70 }));
const SEAL_ROW = pair(buildPose([30, 66], { torso: 0, head: 10, thigh: 180, shin: 180, arm: -90 }), buildPose([30, 66], { torso: 0, head: 10, thigh: 180, shin: 180, arm: 160, forearm: -80 }));
const PULLDOWN = pair(seated({ arm: 88, forearm: 92 }), seated({ torso: 98, arm: 230, forearm: 95 }));
const INVERTED_ROW = pair(buildPose([50, 74], { torso: 168, head: 168, thigh: -10, arm: 90 }), buildPose([52, 58], { torso: 155, head: 155, thigh: -22, arm: -45, forearm: 130 }));
const SINGLE_ARM_STANDING_ROW = pair(buildPose([50, 52], { torso: 82, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 0 }), buildPose([50, 52], { torso: 92, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 200, forearm: 0 }));
const PULLOVER_STANDING = pair(standing({ torso: 80, arm: 80 }), standing({ torso: 80, arm: -70 }));

const STANDING_CURL = pair(standing({ arm: -92 }), standing({ arm: -88, forearm: 72 }));
const SEATED_CURL = pair(seated({ arm: -92 }), seated({ arm: -88, forearm: 72 }));
const INCLINE_CURL = pair(buildPose([46, 69], { torso: 120, thigh: -8, shin: -90, arm: -100 }), buildPose([46, 69], { torso: 120, thigh: -8, shin: -90, arm: -100, forearm: 55 }));
const PREACHER_CURL = pair(buildPose([38, 70], { torso: 80, thigh: 0, shin: -90, arm: -50, forearm: -50 }), buildPose([38, 70], { torso: 80, thigh: 0, shin: -90, arm: -50, forearm: 95 }));
const CONCENTRATION_CURL = pair(buildPose([38, 70], { torso: 50, thigh: 10, shin: -90, arm: -90 }), buildPose([38, 70], { torso: 50, thigh: 10, shin: -90, arm: -90, forearm: 110 }));
const SPIDER_CURL = pair(buildPose([40, 62], { torso: 45, thigh: -40, shin: -95, arm: -90 }), buildPose([40, 62], { torso: 45, thigh: -40, shin: -95, arm: -90, forearm: 40 }));
const DRAG_CURL = pair(standing({ arm: -92 }), standing({ arm: -125, forearm: 70 }));
const BAYESIAN_CURL = pair(buildPose([50, 52], { torso: 88, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: -120 }), buildPose([50, 52], { torso: 88, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: -120, forearm: 60 }));
const WRIST_CURL = pair(seated({ torso: 70, arm: -60, forearm: 0 }), seated({ torso: 70, arm: -60, forearm: 25 }));
const PUSHDOWN = pair(standing({ arm: -92, forearm: 25 }), standing({ arm: -92, forearm: -88 }));
const OVERHEAD_EXTENSION = pair(standing({ arm: 95, forearm: 225 }), standing({ arm: 95, forearm: 95 }));
const CABLE_OVERHEAD_EXTENSION = pair(buildPose([50, 52], { torso: 70, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 120, forearm: 210 }), buildPose([50, 52], { torso: 70, thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 120, forearm: 75 }));
const SKULL_CRUSHER = pair(lyingOnBench({ arm: 100, forearm: 190 }), lyingOnBench({ arm: 95, forearm: 92 }));
const KICKBACK = pair(buildPose([40, 56], { torso: 22, thigh: -72, shin: -102, arm: 190, forearm: -90 }), buildPose([40, 56], { torso: 22, thigh: -72, shin: -102, arm: 192, forearm: 195 }));
const BENCH_DIP = pair(buildPose([36, 68], { torso: 92, thigh: 2, shin: 0, arm: 225, forearm: -90 }), buildPose([36, 80], { torso: 92, thigh: 25, shin: -15, arm: 175, forearm: -60 }));
const PARALLEL_DIP = pair(buildPose([52, 50], { torso: 90, thigh: -100, shin: -150, arm: -90 }), buildPose([50, 62], { torso: 75, thigh: -110, shin: -155, arm: 200, forearm: -90 }));

const SEATED_LEG_EXTENSION = pair(seated({ torso: 100, arm: -80 }), seated({ torso: 100, shin: 5, arm: -80 }));
const SEATED_LEG_CURL = pair(seated({ torso: 100, shin: 2, arm: -80 }), seated({ torso: 100, shin: -125, arm: -80 }));
const LYING_LEG_CURL = pair(buildPose([50, 68], { torso: 180, head: 175, thigh: 0, shin: 0, arm: -100 }), buildPose([50, 68], { torso: 180, head: 175, thigh: 0, shin: 115, arm: -100 }));
const STANDING_LEG_CURL = pair(buildPose([50, 52], { torso: 80, thigh2: -90, thigh: -88, arm: -10, forearm: -60 }), buildPose([50, 52], { torso: 80, thigh2: -90, thigh: -80, shin: -175, arm: -10, forearm: -60 }));
const GLUTE_KICKBACK = pair(buildPose([50, 52], { torso: 70, thigh: -85, arm: -20, forearm: -60 }), buildPose([50, 52], { torso: 70, thigh2: -85, thigh: -150, shin: -165, arm: -20, forearm: -60 }));
const QUADRUPED_KICKBACK = pair(handsAndKnees(), handsAndKnees({ thigh: 175, shin: 120, thigh2: -90, shin2: 180 }));
const PULL_THROUGH = pair(buildPose([42, 56], { torso: 15, thigh: -75, shin: -100, arm: -120 }), standing({ arm: -80 }));
const STANDING_ABDUCTION = pair(standing({ arm: -10, forearm: -40 }), standing({ thigh: -140, shin: -140, arm: -10, forearm: -40, thigh2: -90 }));
const BACK_EXTENSION = pair(buildPose([54, 52], { torso: -60, head: -60, thigh: -150, shin: -150, arm: -60, forearm: -60 }), buildPose([54, 52], { torso: 30, thigh: -150, shin: -150, arm: 210, forearm: 30 }));
const REVERSE_HYPER = pair(buildPose([54, 66], { torso: 180, head: 180, thigh: -80, shin: -80, arm: -100 }), buildPose([54, 66], { torso: 180, head: 180, thigh: 5, shin: 5, arm: -100 }));

// Front view (facing you) for moves that work side to side.
const frontViewSeated = (kneeSpread) => ({
  h: [50, 31], n: [50, 42], p: [50, 70], e1: [40, 54], w1: [38, 66], e2: [60, 54], w2: [62, 66],
  k1: [50 - kneeSpread, 76], f1: [50 - kneeSpread * 0.6, 90], k2: [50 + kneeSpread, 76], f2: [50 + kneeSpread * 0.6, 90],
});
const SEATED_ABDUCTION = pair(frontViewSeated(4), frontViewSeated(16));
const SEATED_ADDUCTION = pair(frontViewSeated(16), frontViewSeated(4));
const frontViewStanding = (footSpread, kneeBend = 0) => ({
  h: [50, 13 + kneeBend], n: [50, 24 + kneeBend], p: [50, 52 + kneeBend], e1: [44, 37 + kneeBend], w1: [43, 50 + kneeBend], e2: [56, 37 + kneeBend], w2: [57, 50 + kneeBend],
  k1: [50 - footSpread * 0.6, 72 + kneeBend / 2], f1: [50 - footSpread, 91], k2: [50 + footSpread * 0.6, 72 + kneeBend / 2], f2: [50 + footSpread, 91],
});
const LATERAL_WALK = pair(frontViewStanding(6, 6), frontViewStanding(16, 6));

// ---------- Core ----------

const CRUNCH = pair(lyingOnFloor({ thigh: 45, shin: -45, arm: 160, forearm: -10 }), buildPose([56, 86], { torso: 150, thigh: 45, shin: -45, arm: 150, forearm: -20 }));
const SIT_UP = pair(lyingOnFloor({ thigh: 45, shin: -45, arm: 170 }), buildPose([56, 86], { torso: 85, thigh: 45, shin: -45, arm: 10 }));
const DECLINE_SIT_UP = pair(buildPose([56, 74], { torso: 195, thigh: 20, shin: -60, arm: 160, forearm: -20 }), buildPose([56, 74], { torso: 95, thigh: 20, shin: -60, arm: 40, forearm: -60 }));
const REVERSE_CRUNCH = pair(lyingOnFloor({ thigh: 70, shin: -10, arm: 0 }), buildPose([54, 82], { torso: 190, thigh: 120, shin: 40, arm: -10 }));
const KNEELING_CABLE_CRUNCH = pair(tallKneeling({ torso: 75, arm: 120, forearm: 210 }), tallKneeling({ torso: 15, head: -10, thigh: -80, arm: 180, forearm: 220 }));
const BICYCLE_CRUNCH = pair(buildPose([56, 86], { torso: 150, thigh: 60, shin: -10, thigh2: 15, shin2: 10, arm: 150, forearm: -20 }), buildPose([56, 86], { torso: 150, thigh2: 60, shin2: -10, thigh: 15, shin: 10, arm: 150, forearm: -20 }));
const RUSSIAN_TWIST = pair(buildPose([52, 88], { torso: 130, thigh: 30, shin: -30, arm: -10, forearm: 30, arm2: -10 }), buildPose([52, 88], { torso: 130, thigh: 30, shin: -30, arm: 200, forearm: 230, arm2: 200 }));
const V_UP = pair(lyingOnFloor({ arm: 175 }), buildPose([52, 88], { torso: 135, thigh: 45, shin: 45, arm: 60 }));
const HOLLOW_HOLD = pair(buildPose([54, 86], { torso: 168, thigh: 12, shin: 12, arm: 168 }), buildPose([54, 87], { torso: 162, thigh: 15, shin: 15, arm: 165 }));
const FLUTTER_KICKS = pair(buildPose([56, 86], { torso: 172, thigh: 15, shin: 15, thigh2: 5, shin2: 5, arm: -10 }), buildPose([56, 86], { torso: 172, thigh2: 15, shin2: 15, thigh: 5, shin: 5, arm: -10 }));
const AB_WHEEL = pair(buildPose([46, 71], { torso: 50, head: 40, thigh: -90, shin: 180, arm: -80 }), buildPose([40, 79], { torso: 8, head: 10, thigh: -45, shin: 180, arm: 10 }));
const HANGING_LEG_RAISE = pair(hanging(), hanging({ thigh: 2, shin: 2 }));
const TOES_TO_BAR = pair(hanging(), buildPose([50, 52], { torso: 100, arm: 82, forearm: 90, thigh: 70, shin: 70 }));
const L_SIT = pair(buildPose([50, 82], { torso: 90, thigh: 45, shin: -60, arm: -90 }), buildPose([50, 82], { torso: 95, thigh: 0, arm: -90 }));
const MOUNTAIN_CLIMBER = pair(buildPose([44, 74], { torso: 12, head: 15, thigh: -160, shin: -175, thigh2: -45, shin2: -120, arm: -90 }), buildPose([44, 74], { torso: 12, head: 15, thigh2: -160, shin2: -175, thigh: -45, shin: -120, arm: -90 }));
const BIRD_DOG = pair(handsAndKnees(), handsAndKnees({ thigh: 180, shin: 180, thigh2: -90, shin2: 180, arm: 10, arm2: -90 }));
const PALLOF_PRESS = pair(standing({ arm: -60, forearm: 120 }), standing({ arm: 0 }));
const WOODCHOP_HIGH_TO_LOW = pair(standing({ arm: 140 }), buildPose([48, 56], { torso: 70, thigh: -80, shin: -96, arm: -50 }));
const WOODCHOP_LOW_TO_HIGH = pair(buildPose([48, 56], { torso: 70, thigh: -80, shin: -96, arm: -130 }), standing({ arm: 45 }));
const COPENHAGEN_PLANK = pair(buildPose([54, 82], { torso: 175, head: 175, thigh: 5, shin: 5, thigh2: -10, shin2: -60, arm: -70, forearm: 0 }), buildPose([54, 74], { torso: 190, head: 190, thigh: 12, shin: 12, thigh2: 12, shin2: 12, arm: -60, forearm: 0 }));
const DRAGON_FLAG = pair(buildPose([30, 39], { torso: -102, head: 180, thigh: 80, arm: 170, forearm: 100 }), buildPose([51, 59], { torso: 195, head: 185, thigh: 15, arm: 170, forearm: 100 }));
const SUPERMAN = pair(buildPose([54, 87], { torso: 180, thigh: 0, shin: 0, arm: 180 }), buildPose([54, 87], { torso: 168, head: 160, thigh: 10, shin: 10, arm: 165 }));
const JACKKNIFE = pair(lyingOnFloor({ arm: 175 }), buildPose([52, 88], { torso: 120, thigh: 60, shin: 60, arm: 60 }));
const CARRY = pair(standing({ thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: -90 }), standing({ thigh2: -70, shin2: -95, thigh: -110, shin: -88, arm: -90 }));
const OVERHEAD_CARRY = pair(standing({ thigh: -70, shin: -95, thigh2: -110, shin2: -88, arm: 92 }), standing({ thigh2: -70, shin2: -95, thigh: -110, shin: -88, arm: 92 }));
const PLANK_SHOULDER_TAP = pair(buildPose([42, 75], { torso: 10, head: 15, thigh: 185, shin: 188, arm: -90 }), buildPose([42, 75], { torso: 10, head: 15, thigh: 185, shin: 188, arm: -90, arm2: -150, forearm2: 160 }));

export function buildMoreMoves(existingMoves) {
  existingMovesById = new Map(existingMoves.map((move) => [move.id, move]));

  return [
    // ---------- Chest ----------
    makeMove("smithbench", "Smith machine bench press", "Chest, triceps, shoulders", "Strength", BENCH_PRESS, SMITH, FLAT_BENCH, { matchWords: ["smith bench"] }),
    makeMove("inclinebench", "Incline barbell bench press", "Upper chest, shoulders, triceps", "Strength", INCLINE_PRESS, BARBELL, INCLINE_BENCH, { matchWords: ["incline bench", "incline barbell"] }),
    makeMove("smithincline", "Smith machine incline press", "Upper chest, shoulders", "Strength", INCLINE_PRESS, SMITH, INCLINE_BENCH, { matchWords: ["smith incline"] }),
    makeMove("declinebench", "Decline barbell bench press", "Lower chest, triceps", "Strength", DECLINE_PRESS, BARBELL, DECLINE_BENCH, { matchWords: ["decline bench", "decline press"] }),
    makeMove("declinedb", "Decline dumbbell press", "Lower chest, triceps", "Strength", DECLINE_PRESS, DUMBBELLS, DECLINE_BENCH, { matchWords: ["decline dumbbell"] }),
    makeMove("floorpress", "Barbell floor press", "Chest, triceps", "Strength", FLOOR_PRESS, BARBELL, { matchWords: ["floor press"] }),
    makeMove("dbfloorpress", "Dumbbell floor press", "Chest, triceps", "Strength", FLOOR_PRESS, DUMBBELLS, { matchWords: ["dumbbell floor press"] }),
    makeMove("dbfly", "Dumbbell fly", "Chest", "Strength", LYING_FLY, DUMBBELLS, FLAT_BENCH, { matchWords: ["dumbbell fly", "dumbbell flye", "db fly", "flat fly"] }),
    makeMove("inclinedbfly", "Incline dumbbell fly", "Upper chest", "Strength", INCLINE_FLY, DUMBBELLS, INCLINE_BENCH, { matchWords: ["incline fly", "incline dumbbell fly"] }),
    makeMove("pecdeck", "Butterfly machine (pec deck)", "Chest", "Strength", SEATED_FLY, MACHINE, SEAT_WITH_BACK, { matchWords: ["butterfly machine", "pec deck", "machine fly", "butterfly"] }),
    makeMove("cablefly", "Cable fly", "Chest", "Strength", STANDING_FLY, CABLE_MID_BEHIND, { matchWords: ["cable fly", "cable crossover", "crossover"] }),
    makeMove("lowhighfly", "Low-to-high cable fly", "Upper chest", "Strength", LOW_TO_HIGH_FLY, CABLE_LOW_BEHIND, { matchWords: ["low to high", "low-to-high"] }),
    makeMove("highlowfly", "High-to-low cable fly", "Lower chest", "Strength", HIGH_TO_LOW_FLY, CABLE_HIGH_BEHIND, { matchWords: ["high to low", "high-to-low"] }),
    makeMove("cablepress", "Standing cable chest press", "Chest, triceps", "Strength", STANDING_CHEST_PRESS, CABLE_MID_BEHIND, { matchWords: ["cable chest press", "cable press"] }),
    makeMove("bandpress", "Band chest press", "Chest, triceps", "Strength", STANDING_CHEST_PRESS, BAND, { cableFrom: [10, 26], props: TOWER_BEHIND, matchWords: ["band chest press", "band press"] }),
    makeMove("seatedchestpress", "Seated cable chest press", "Chest, triceps", "Strength", SEATED_CHEST_PRESS, CABLE_MID_BEHIND, SEAT),
    makeMove("svendpress", "Plate squeeze press (Svend)", "Inner chest", "Strength", pair(standing({ arm: -50, forearm: 120 }), standing({ arm: 0 })), PLATE, { matchWords: ["svend", "plate press", "plate squeeze"] }),
    makeMove("landminepress", "Landmine press", "Upper chest, shoulders", "Strength", pair(standing({ torso: 80, arm: -40, forearm: 110 }), standing({ torso: 80, arm: 50 })), LANDMINE, { matchWords: ["landmine press"] }),
    makeMove("inclinepushup", "Incline push-up", "Chest, triceps", "Strength", pair(buildPose([42, 62], { torso: 35, head: 40, thigh: 215, shin: 215, arm: -90 }), buildPose([46, 68], { torso: 30, head: 35, thigh: 212, shin: 212, arm: -150, forearm: -50 })), { props: `<rect x="62" y="70" width="26" height="21" rx="2"/>`, matchWords: ["incline push"] }),
    makeMove("declinepushup", "Decline push-up", "Upper chest, shoulders, triceps", "Strength", pair(buildPose([48, 66], { torso: -10, head: 0, thigh: 168, shin: 168, arm: -80 }), buildPose([48, 72], { torso: -18, head: -5, thigh: 166, shin: 166, arm: -150, forearm: -40 })), BOX_BEHIND, { props: `<rect x="2" y="62" width="22" height="29" rx="2"/>`, matchWords: ["decline push"] }),
    makeMove("diamondpushup", "Diamond push-up", "Triceps, chest", "Strength", PUSH_UP_FROM_FEET, { matchWords: ["diamond", "close-grip push", "close grip push"] }),
    makeMove("widepushup", "Wide push-up", "Chest, shoulders", "Strength", PUSH_UP_FROM_FEET, { matchWords: ["wide push"] }),
    makeMove("kneepushup", "Knee push-up", "Chest, triceps", "Strength", pair(buildPose([40, 82], { torso: 25, head: 30, thigh: 190, shin: 150, arm: -90 }), buildPose([40, 86], { torso: 12, head: 15, thigh: 185, shin: 150, arm: -150, forearm: -55 })), { matchWords: ["knee push"] }),
    makeMove("chestdip", "Chest dip", "Lower chest, triceps", "Strength", pair(buildPose([54, 50], { torso: 80, thigh: -110, shin: -150, arm: -90 }), buildPose([50, 62], { torso: 60, thigh: -120, shin: -160, arm: 210, forearm: -80 })), DIP_BARS, { matchWords: ["chest dip"] }),

    // ---------- Back ----------
    makeMove("sumodeadlift", "Sumo deadlift", "Glutes, inner thighs, back", "Strength", SUMO_HINGE, BARBELL, { matchWords: ["sumo deadlift", "sumo dl"] }),
    makeMove("trapbardl", "Trap bar deadlift", "Quads, glutes, back", "Strength", pair(buildPose([42, 63], { torso: 45, thigh: -20, shin: -100, arm: -90 }), standing({ arm: -90 })), TRAP_BAR, { matchWords: ["trap bar", "hex bar"] }),
    makeMove("rackpull", "Rack pull", "Upper back, glutes, grip", "Strength", pair(buildPose([44, 54], { torso: 40, thigh: -70, shin: -100, arm: -90 }), standing({ arm: -90 })), BARBELL, { props: `<line x1="64" y1="66" x2="76" y2="66"/><line x1="72" y1="66" x2="72" y2="91"/>`, matchWords: ["rack pull"] }),
    makeMove("kbdeadlift", "Kettlebell deadlift", "Glutes, hamstrings, back", "Strength", HINGE_FROM_FLOOR, KETTLEBELL, { matchWords: ["kettlebell deadlift", "kb deadlift"] }),
    makeMove("stiffleg", "Stiff-leg deadlift", "Hamstrings, glutes, lower back", "Strength", pair(buildPose([44, 55], { torso: 5, thigh: -88, shin: -92, arm: -90 }), standing({ arm: -90 })), BARBELL, { matchWords: ["stiff-leg", "stiff leg deadlift"] }),
    makeMove("singlelegrdl", "Single-leg Romanian deadlift", "Hamstrings, glutes, balance", "Strength", SINGLE_LEG_HINGE, DUMBBELL, { matchWords: ["single-leg rdl", "single leg rdl", "single-leg romanian", "single leg deadlift"] }),
    makeMove("cablerdl", "Cable Romanian deadlift", "Hamstrings, glutes", "Strength", ROMANIAN_HINGE, CABLE_LOW_FRONT, { matchWords: ["cable rdl", "cable romanian"] }),
    makeMove("smithrdl", "Smith machine Romanian deadlift", "Hamstrings, glutes", "Strength", ROMANIAN_HINGE, SMITH, { matchWords: ["smith rdl", "smith romanian"] }),
    makeMove("goodmorning", "Good morning", "Hamstrings, lower back, glutes", "Strength", GOOD_MORNING, BARBELL, { matchWords: ["good morning"] }),
    makeMove("pendlayrow", "Pendlay row", "Upper back, lats", "Strength", pair(buildPose([40, 58], { torso: 5, thigh: -65, shin: -105, arm: -90 }), buildPose([40, 58], { torso: 5, thigh: -65, shin: -105, arm: 210, forearm: -60 })), BARBELL, { matchWords: ["pendlay"] }),
    makeMove("dbbentrow", "Dumbbell bent-over row", "Back, lats, biceps", "Strength", BENT_ROW, DUMBBELLS, { matchWords: ["dumbbell bent", "two arm dumbbell row", "db bent"] }),
    makeMove("smithrow", "Smith machine row", "Back, lats, biceps", "Strength", BENT_ROW, SMITH, { matchWords: ["smith row"] }),
    makeMove("tbarrow", "T-bar row", "Mid-back, lats", "Strength", BENT_ROW, LANDMINE, { matchWords: ["t-bar", "t bar", "landmine row"] }),
    makeMove("chestsupportedrow", "Chest-supported dumbbell row", "Mid-back, lats, rear shoulders", "Strength", CHEST_SUPPORTED_ROW, DUMBBELLS, INCLINE_BENCH, { props: `<line x1="34" y1="72" x2="62" y2="36"/>`, matchWords: ["chest-supported", "chest supported", "incline row"] }),
    makeMove("sealrow", "Seal row", "Mid-back, lats", "Strength", SEAL_ROW, BARBELL, { props: `<rect x="12" y="70" width="62" height="5" rx="2"/><line x1="18" y1="75" x2="18" y2="91"/><line x1="68" y1="75" x2="68" y2="91"/>`, matchWords: ["seal row"] }),
    makeMove("machinerow", "Seated row machine", "Mid-back, lats, biceps", "Strength", SEATED_ROW, MACHINE, SEAT, { props: `<line x1="70" y1="40" x2="70" y2="91"/>`, matchWords: ["row machine", "machine row"] }),
    makeMove("onearmcablerow", "Single-arm cable row", "Lats, mid-back", "Strength", SINGLE_ARM_STANDING_ROW, CABLE_MID_FRONT, { matchWords: ["single-arm cable row", "one arm cable row"] }),
    makeMove("bandrow", "Band row", "Mid-back, lats", "Strength", SINGLE_ARM_STANDING_ROW, BAND_MID_FRONT, { matchWords: ["band row"] }),
    makeMove("closepulldown", "Close-grip lat pulldown", "Lats, biceps", "Strength", PULLDOWN, SEAT, { gear: "handle", equipment: "Cable", cableFrom: [48, -12], matchWords: ["close-grip pulldown", "close grip pulldown", "v-bar pulldown"] }),
    makeMove("machinepulldown", "Lat pulldown machine", "Lats, upper back", "Strength", PULLDOWN, MACHINE, SEAT, { matchWords: ["pulldown machine", "machine pulldown"] }),
    makeMove("cablepullover", "Cable pullover", "Lats", "Strength", PULLOVER_STANDING, CABLE_HIGH_FRONT, { matchWords: ["cable pullover", "rope pullover"] }),
    makeMove("chinup", "Chin-up", "Lats, biceps", "Strength", posesOf("pullup"), PULL_UP_BAR, { matchWords: ["chin-up", "chin up", "chinup"] }),
    makeMove("widepullup", "Wide-grip pull-up", "Lats, upper back", "Strength", posesOf("pullup"), PULL_UP_BAR, { matchWords: ["wide-grip pull", "wide grip pull", "wide pull"] }),
    makeMove("neutralpullup", "Neutral-grip pull-up", "Lats, biceps, forearms", "Strength", posesOf("pullup"), PULL_UP_BAR, { matchWords: ["neutral grip", "neutral-grip", "hammer pull"] }),
    makeMove("weightedpullup", "Weighted pull-up", "Lats, upper back, biceps", "Strength", posesOf("pullup"), PULL_UP_BAR, { gear: "plate", equipment: "Plate", matchWords: ["weighted pull", "weighted chin"] }),
    makeMove("invertedrow", "Inverted row", "Upper back, biceps", "Strength", INVERTED_ROW, { props: `<line x1="14" y1="43" x2="34" y2="43"/><line x1="18" y1="43" x2="18" y2="91"/>`, matchWords: ["inverted row", "australian pull"] }),
    makeMove("trxrow", "TRX row", "Upper back, biceps", "Strength", pair(buildPose([56, 58], { torso: 120, thigh: -60, arm: 115 }), buildPose([52, 54], { torso: 105, thigh: -70, arm: -50, forearm: 110 })), { equipment: "Suspension", cableFrom: [20, -10], matchWords: ["trx", "suspension row", "ring row"] }),
    makeMove("backextension", "Back extension", "Lower back, glutes, hamstrings", "Strength", BACK_EXTENSION, { equipment: "Machine", props: `<line x1="40" y1="60" x2="62" y2="48"/><line x1="24" y1="90" x2="34" y2="84"/><line x1="52" y1="56" x2="52" y2="91"/>`, matchWords: ["back extension", "hyperextension", "hyper extension"] }),
    makeMove("reversehyper", "Reverse hyper", "Glutes, lower back", "Strength", REVERSE_HYPER, { equipment: "Machine", props: `<rect x="22" y="70" width="36" height="5" rx="2"/><line x1="40" y1="75" x2="40" y2="91"/>`, matchWords: ["reverse hyper"] }),
    makeMove("superman", "Superman", "Lower back, glutes", "Core", SUPERMAN, { matchWords: ["superman"] }),
    makeMove("bbshrug", "Barbell shrug", "Traps", "Strength", SHRUG, BARBELL, { matchWords: ["shrug"] }),
    makeMove("dbshrug", "Dumbbell shrug", "Traps", "Strength", SHRUG, DUMBBELLS, { matchWords: ["dumbbell shrug", "db shrug"] }),
    makeMove("smithshrug", "Smith machine shrug", "Traps", "Strength", SHRUG, SMITH, { matchWords: ["smith shrug"] }),
    makeMove("trapbarshrug", "Trap bar shrug", "Traps", "Strength", SHRUG, TRAP_BAR, { matchWords: ["trap bar shrug"] }),
    makeMove("cableshrug", "Cable shrug", "Traps", "Strength", SHRUG, CABLE_LOW_FRONT, { matchWords: ["cable shrug"] }),
    makeMove("facepull", "Face pull", "Rear shoulders, upper back", "Strength", FACE_PULL, CABLE_MID_FRONT, { cableFrom: [88, 22], matchWords: ["face pull"] }),
    makeMove("bandpullapart", "Band pull-apart", "Rear shoulders, upper back", "Warm-up", pair(standing({ arm: 0 }), standing({ arm: 175, arm2: 5 })), BAND, { matchWords: ["pull-apart", "pull apart"] }),

    // ---------- Shoulders ----------
    makeMove("seatedbbpress", "Seated barbell shoulder press", "Shoulders, triceps", "Strength", SEATED_PRESS, BARBELL, SEAT_WITH_BACK, { matchWords: ["seated barbell press", "seated military"] }),
    makeMove("seateddbpress", "Seated dumbbell shoulder press", "Shoulders, triceps", "Strength", SEATED_PRESS, DUMBBELLS, SEAT_WITH_BACK, { matchWords: ["seated dumbbell press", "seated db press", "seated dumbbell shoulder"] }),
    makeMove("smithpress", "Smith machine shoulder press", "Shoulders, triceps", "Strength", SEATED_PRESS, SMITH, SEAT_WITH_BACK, { matchWords: ["smith shoulder", "smith overhead"] }),
    makeMove("arnoldpress", "Arnold press", "Shoulders", "Strength", pair(seated({ arm: -70, forearm: 110 }), seated({ arm: 88, forearm: 90 })), DUMBBELLS, SEAT_WITH_BACK, { matchWords: ["arnold"] }),
    makeMove("kbpress", "Kettlebell press", "Shoulders, triceps, core", "Strength", STANDING_PRESS, KETTLEBELL, { matchWords: ["kettlebell press", "kb press"] }),
    makeMove("zpress", "Z press", "Shoulders, triceps, core", "Strength", pair(buildPose([50, 84], { torso: 90, thigh: 0, shin: 0, arm: -55, forearm: 100 }), buildPose([50, 84], { torso: 90, thigh: 0, shin: 0, arm: 88, forearm: 90 })), BARBELL, { matchWords: ["z press", "z-press"] }),
    makeMove("cablepress1arm", "Single-arm cable shoulder press", "Shoulders, triceps", "Strength", STANDING_PRESS, CABLE_LOW_BEHIND),
    makeMove("machinelateral", "Lateral raise machine", "Side shoulders", "Strength", pair(frontViewSeated(6), { ...frontViewSeated(6), e1: [36, 43], w1: [27, 45], e2: [64, 43], w2: [73, 45] }), MACHINE, { gear: undefined, matchWords: ["lateral raise machine", "machine lateral"] }),
    makeMove("dbfrontraise", "Dumbbell front raise", "Front shoulders", "Strength", FRONT_RAISE, DUMBBELLS, { matchWords: ["front raise"] }),
    makeMove("platefrontraise", "Plate front raise", "Front shoulders", "Strength", FRONT_RAISE, PLATE, { matchWords: ["plate raise", "plate front raise"] }),
    makeMove("bbfrontraise", "Barbell front raise", "Front shoulders", "Strength", FRONT_RAISE, BARBELL, { matchWords: ["barbell front raise"] }),
    makeMove("cablefrontraise", "Cable front raise", "Front shoulders", "Strength", FRONT_RAISE, CABLE_LOW_BEHIND, { matchWords: ["cable front raise"] }),
    makeMove("reardeltfly", "Rear delt fly", "Rear shoulders, upper back", "Strength", REAR_FLY, DUMBBELLS, { matchWords: ["rear delt", "reverse fly", "bent-over fly", "bent over fly"] }),
    makeMove("reversepecdeck", "Reverse pec deck", "Rear shoulders, upper back", "Strength", SEATED_REAR_FLY, MACHINE, SEAT, { matchWords: ["reverse pec deck", "reverse butterfly", "rear delt machine"] }),
    makeMove("cablereardelt", "Cable rear delt fly", "Rear shoulders", "Strength", REAR_FLY, CABLE_LOW_FRONT, { matchWords: ["cable rear delt", "cable reverse fly"] }),
    makeMove("uprightrow", "Barbell upright row", "Side shoulders, traps", "Strength", UPRIGHT_ROW, BARBELL, { matchWords: ["upright row"] }),
    makeMove("dbuprightrow", "Dumbbell upright row", "Side shoulders, traps", "Strength", UPRIGHT_ROW, DUMBBELLS, { matchWords: ["dumbbell upright"] }),
    makeMove("cableuprightrow", "Cable upright row", "Side shoulders, traps", "Strength", UPRIGHT_ROW, CABLE_LOW_FRONT, { matchWords: ["cable upright"] }),
    makeMove("yraise", "Y raise", "Lower traps, shoulders", "Strength", Y_RAISE, DUMBBELLS, { matchWords: ["y raise", "y-raise"] }),
    makeMove("externalrotation", "Cable external rotation", "Rotator cuff", "Warm-up", EXTERNAL_ROTATION, CABLE_MID_BEHIND, { cableFrom: [10, 40], matchWords: ["external rotation", "rotator"] }),
    makeMove("bandexternal", "Band external rotation", "Rotator cuff", "Warm-up", EXTERNAL_ROTATION, BAND, { cableFrom: [10, 40], props: TOWER_BEHIND, matchWords: ["band external"] }),
    makeMove("pikepushup", "Pike push-up", "Shoulders, triceps", "Strength", pair(buildPose([52, 50], { torso: -50, head: -60, thigh: -120, shin: -120, arm: -60 }), buildPose([52, 50], { torso: -62, head: -80, thigh: -120, shin: -120, arm: 10, forearm: -80 })), { matchWords: ["pike push"] }),
    makeMove("hspu", "Handstand push-up", "Shoulders, triceps", "Strength", pair(buildPose([54, 35], { torso: -90, head: -90, thigh: 92, shin: 92, arm: -92 }), buildPose([54, 46], { torso: -90, head: -90, thigh: 92, shin: 92, arm: 10, forearm: -90 })), WALL_IN_FRONT, { matchWords: ["handstand push", "hspu"] }),

    // ---------- Arms ----------
    makeMove("bbcurl", "Barbell curl", "Biceps, forearms", "Strength", STANDING_CURL, BARBELL, { matchWords: ["barbell curl", "bb curl"] }),
    makeMove("ezcurl", "EZ-bar curl", "Biceps, forearms", "Strength", STANDING_CURL, EZ_BAR, { matchWords: ["ez-bar curl", "ez bar curl", "ez curl"] }),
    makeMove("preachercurl", "Preacher curl", "Biceps", "Strength", PREACHER_CURL, EZ_BAR, PREACHER_PAD, { matchWords: ["preacher"] }),
    makeMove("dbpreacher", "Dumbbell preacher curl", "Biceps", "Strength", PREACHER_CURL, DUMBBELL, PREACHER_PAD, { matchWords: ["dumbbell preacher"] }),
    makeMove("machinecurl", "Biceps curl machine", "Biceps", "Strength", PREACHER_CURL, MACHINE, PREACHER_PAD, { matchWords: ["curl machine", "machine curl", "machine preacher"] }),
    makeMove("inclinecurl", "Incline dumbbell curl", "Biceps (long head)", "Strength", INCLINE_CURL, DUMBBELLS, INCLINE_BENCH, { matchWords: ["incline curl", "incline dumbbell curl"] }),
    makeMove("seatedcurl", "Seated dumbbell curl", "Biceps", "Strength", SEATED_CURL, DUMBBELLS, SEAT, { matchWords: ["seated curl"] }),
    makeMove("concentrationcurl", "Concentration curl", "Biceps", "Strength", CONCENTRATION_CURL, DUMBBELL, SEAT, { matchWords: ["concentration"] }),
    makeMove("spidercurl", "Spider curl", "Biceps", "Strength", SPIDER_CURL, DUMBBELLS, INCLINE_BENCH, { props: `<line x1="34" y1="72" x2="60" y2="38"/>`, matchWords: ["spider curl"] }),
    makeMove("reversecurl", "Reverse-grip curl", "Forearms, biceps", "Strength", STANDING_CURL, EZ_BAR, { matchWords: ["reverse curl", "reverse-grip curl", "reverse grip curl"] }),
    makeMove("zottman", "Zottman curl", "Biceps, forearms", "Strength", STANDING_CURL, DUMBBELLS, { matchWords: ["zottman"] }),
    makeMove("ropehammer", "Rope hammer curl", "Biceps, forearms", "Strength", STANDING_CURL, CABLE_LOW_FRONT, { cableFrom: [86, 88], matchWords: ["rope hammer", "rope curl"] }),
    makeMove("bayesiancurl", "Bayesian cable curl", "Biceps (long head)", "Strength", BAYESIAN_CURL, CABLE_LOW_BEHIND, { matchWords: ["bayesian"] }),
    makeMove("dragcurl", "Drag curl", "Biceps", "Strength", DRAG_CURL, BARBELL, { matchWords: ["drag curl"] }),
    makeMove("bandcurl", "Band curl", "Biceps", "Strength", STANDING_CURL, BAND_LOW_FRONT, { cableFrom: [52, 91], matchWords: ["band curl"] }),
    makeMove("wristcurl", "Wrist curl", "Forearms", "Strength", WRIST_CURL, BARBELL, SEAT, { matchWords: ["wrist curl"] }),
    makeMove("reversewristcurl", "Reverse wrist curl", "Forearms", "Strength", pair(seated({ torso: 70, arm: -60, forearm: 0 }), seated({ torso: 70, arm: -60, forearm: -25 })), DUMBBELLS, SEAT, { matchWords: ["reverse wrist"] }),
    makeMove("ropepushdown", "Rope triceps pushdown", "Triceps", "Strength", PUSHDOWN, CABLE_HIGH_FRONT, { cableFrom: [78, -8], matchWords: ["rope pushdown", "rope push down"] }),
    makeMove("onearmpushdown", "Single-arm cable pushdown", "Triceps", "Strength", PUSHDOWN, CABLE_HIGH_FRONT, { cableFrom: [78, -8], matchWords: ["single-arm pushdown", "one arm pushdown"] }),
    makeMove("cableohext", "Cable overhead triceps extension", "Triceps (long head)", "Strength", CABLE_OVERHEAD_EXTENSION, CABLE_LOW_BEHIND, { matchWords: ["cable overhead", "overhead cable", "rope overhead"] }),
    makeMove("skullcrusher", "Skull crusher", "Triceps", "Strength", SKULL_CRUSHER, EZ_BAR, FLAT_BENCH, { matchWords: ["skull crusher", "lying triceps", "lying tricep"] }),
    makeMove("dbskull", "Dumbbell skull crusher", "Triceps", "Strength", SKULL_CRUSHER, DUMBBELLS, FLAT_BENCH, { matchWords: ["dumbbell skull", "db skull"] }),
    makeMove("dbkickback", "Dumbbell triceps kickback", "Triceps", "Strength", KICKBACK, DUMBBELL, { matchWords: ["kickback", "kick back", "tricep kickback"] }),
    makeMove("cablekickback", "Cable triceps kickback", "Triceps", "Strength", KICKBACK, CABLE_LOW_FRONT, { matchWords: ["cable triceps kickback", "cable tricep kickback"] }),
    makeMove("benchdip", "Bench dip", "Triceps", "Strength", BENCH_DIP, { props: `<rect x="2" y="70" width="28" height="5" rx="2"/><line x1="16" y1="75" x2="16" y2="91"/>`, matchWords: ["bench dip"] }),
    makeMove("dip", "Triceps dip", "Triceps, chest, shoulders", "Strength", PARALLEL_DIP, DIP_BARS, { matchWords: ["dip"] }),
    makeMove("assisteddip", "Assisted dip machine", "Triceps, chest", "Strength", PARALLEL_DIP, DIP_BARS, { equipment: "Machine", matchWords: ["assisted dip", "dip machine"] }),
    makeMove("triceppressmachine", "Triceps extension machine", "Triceps", "Strength", pair(seated({ arm: -40, forearm: 80 }), seated({ arm: -40, forearm: -40 })), MACHINE, SEAT_WITH_BACK, { matchWords: ["triceps machine", "tricep machine", "triceps extension machine"] }),
    makeMove("jmpress", "JM press", "Triceps", "Strength", pair(lyingOnBench({ arm: 30, forearm: 160 }), lyingOnBench({ arm: 92 })), BARBELL, FLAT_BENCH, { matchWords: ["jm press"] }),

    // ---------- Legs ----------
    makeMove("frontsquat", "Front squat", "Quads, glutes, core", "Strength", FRONT_SQUAT, BARBELL, { matchWords: ["front squat"] }),
    makeMove("dbfrontsquat", "Dumbbell front squat", "Quads, glutes, core", "Strength", FRONT_SQUAT, DUMBBELLS, { matchWords: ["dumbbell front squat"] }),
    makeMove("dbsquat", "Dumbbell squat", "Quads, glutes", "Strength", DUMBBELL_SQUAT, DUMBBELLS, { matchWords: ["dumbbell squat", "db squat"] }),
    makeMove("kbgoblet", "Kettlebell goblet squat", "Quads, glutes, core", "Strength", posesOf("goblet"), KETTLEBELL, { matchWords: ["kettlebell goblet", "kb goblet"] }),
    makeMove("smithfrontsquat", "Smith machine front squat", "Quads, core", "Strength", FRONT_SQUAT, SMITH, { matchWords: ["smith front squat"] }),
    makeMove("boxsquat", "Box squat", "Glutes, quads, hamstrings", "Strength", pair(BACK_SQUAT.startPose, buildPose([30, 72], { ...SQUAT_BOTTOM, torso: 60, thigh: 0, shin: -100, arm: 180, forearm: 55 })), BARBELL, BOX_BEHIND, { matchWords: ["box squat"] }),
    makeMove("overheadsquat", "Overhead squat", "Quads, shoulders, core", "Strength", OVERHEAD_SQUAT, BARBELL, { matchWords: ["overhead squat"] }),
    makeMove("hacksquat", "Hack squat machine", "Quads, glutes", "Strength", HACK_SQUAT, MACHINE, { gear: undefined, props: `<line x1="14" y1="6" x2="40" y2="90"/>`, matchWords: ["hack squat"] }),
    makeMove("beltsquat", "Belt squat", "Quads, glutes", "Strength", pair(standing({ arm: -20, forearm: -30 }), buildPose([38, 73], { torso: 75, thigh: 0, shin: -108, arm: -20, forearm: -30 })), MACHINE, { gear: undefined, props: `<rect x="20" y="88" width="60" height="3"/>`, matchWords: ["belt squat"] }),
    makeMove("pendulumsquat", "Pendulum squat", "Quads", "Strength", HACK_SQUAT, MACHINE, { gear: undefined, props: `<line x1="10" y1="10" x2="34" y2="88"/>`, matchWords: ["pendulum"] }),
    makeMove("legpress", "Leg press", "Quads, glutes", "Strength", LEG_PRESS, MACHINE, { gear: undefined, props: `<line x1="4" y1="54" x2="30" y2="80"/><line x1="30" y1="80" x2="44" y2="80"/><line x1="54" y1="40" x2="80" y2="62"/>`, matchWords: ["leg press"] }),
    makeMove("singlelegpress", "Single-leg press", "Quads, glutes", "Strength", { startPose: { ...LEG_PRESS.startPose, k2: [36, 76], f2: [46, 90] }, endPose: { ...LEG_PRESS.endPose, k2: [36, 76], f2: [46, 90] } }, MACHINE, { gear: undefined, props: `<line x1="4" y1="54" x2="30" y2="80"/><line x1="30" y1="80" x2="44" y2="80"/><line x1="54" y1="40" x2="80" y2="62"/>`, matchWords: ["single leg press", "single-leg press"] }),
    makeMove("legextension", "Leg extension", "Quads", "Strength", SEATED_LEG_EXTENSION, MACHINE, SEAT_WITH_BACK, { gear: undefined, matchWords: ["leg extension", "quad extension"] }),
    makeMove("seatedlegcurl", "Seated leg curl", "Hamstrings", "Strength", SEATED_LEG_CURL, MACHINE, SEAT_WITH_BACK, { gear: undefined, matchWords: ["seated leg curl", "seated hamstring curl"] }),
    makeMove("lyinglegcurl", "Lying leg curl", "Hamstrings", "Strength", LYING_LEG_CURL, MACHINE, { gear: undefined, props: `<rect x="16" y="72" width="64" height="5" rx="2"/><line x1="24" y1="77" x2="24" y2="91"/><line x1="72" y1="77" x2="72" y2="91"/>`, matchWords: ["lying leg curl", "leg curl", "hamstring curl"] }),
    makeMove("standinglegcurl", "Standing cable leg curl", "Hamstrings", "Strength", STANDING_LEG_CURL, { equipment: "Cable", cableFrom: [86, 88], props: TOWER_IN_FRONT, matchWords: ["standing leg curl", "cable leg curl"] }),
    makeMove("smithsplitsquat", "Smith machine split squat", "Quads, glutes", "Strength", SPLIT_SQUAT, SMITH, { matchWords: ["smith split", "smith lunge"] }),
    makeMove("bbsplitsquat", "Barbell split squat", "Quads, glutes", "Strength", pair({ ...SPLIT_SQUAT.startPose, ...backSquatArms(SPLIT_SQUAT.startPose) }, { ...SPLIT_SQUAT.endPose, ...backSquatArms(SPLIT_SQUAT.endPose) }), BARBELL, { matchWords: ["barbell split squat"] }),
    makeMove("bblunge", "Barbell lunge", "Quads, glutes", "Strength", pair({ ...FORWARD_LUNGE.startPose, ...backSquatArms(FORWARD_LUNGE.startPose) }, { ...FORWARD_LUNGE.endPose, ...backSquatArms(FORWARD_LUNGE.endPose) }), BARBELL, { matchWords: ["barbell lunge"] }),
    makeMove("forwardlunge", "Forward lunge", "Quads, glutes", "Strength", FORWARD_LUNGE, DUMBBELLS, { matchWords: ["forward lunge", "front lunge"] }),
    makeMove("lateralunge", "Lateral lunge", "Inner thighs, glutes, quads", "Strength", LATERAL_LUNGE, { matchWords: ["lateral lunge", "side lunge"] }),
    makeMove("curtsylunge", "Curtsy lunge", "Glutes, quads", "Strength", pair(standing({ arm: -60, forearm: 10 }), buildPose([48, 66], { thigh: -10, shin: -96, thigh2: -80, shin2: -170, arm: -40, forearm: 20 })), { matchWords: ["curtsy"] }),
    makeMove("stepup", "Dumbbell step-up", "Quads, glutes", "Strength", STEP_UP, DUMBBELLS, BOX, { matchWords: ["step-up", "step up", "box step"] }),
    makeMove("bbstepup", "Barbell step-up", "Quads, glutes", "Strength", pair({ ...STEP_UP.startPose, ...backSquatArms(STEP_UP.startPose) }, { ...STEP_UP.endPose, ...backSquatArms(STEP_UP.endPose) }), BARBELL, BOX, { matchWords: ["barbell step"] }),
    makeMove("sumosquat", "Sumo dumbbell squat", "Inner thighs, glutes, quads", "Strength", SUMO_SQUAT, DUMBBELL, { matchWords: ["sumo squat", "plie"] }),
    makeMove("bwsquat", "Bodyweight squat", "Quads, glutes", "Warm-up", BODYWEIGHT_SQUAT, { matchWords: ["air squat", "bodyweight squat"] }),
    makeMove("jumpsquat", "Jump squat", "Quads, glutes, power", "Cardio", pair(buildPose([36, 73], { ...SQUAT_BOTTOM, arm: -110 }), buildPose([50, 40], { thigh: -88, shin: -95, arm: 95 })), { matchWords: ["jump squat", "squat jump"] }),
    makeMove("wallsit", "Wall sit", "Quads", "Strength", WALL_SIT, WALL_BEHIND, { props: "", matchWords: ["wall sit"] }),
    makeMove("smithhipthrust", "Smith machine hip thrust", "Glutes", "Strength", HIP_THRUST, SMITH, { props: `<rect x="4" y="71" width="26" height="5" rx="2"/><line x1="12" y1="76" x2="12" y2="91"/>`, matchWords: ["smith hip thrust"] }),
    makeMove("dbhipthrust", "Dumbbell hip thrust", "Glutes", "Strength", HIP_THRUST, DUMBBELL, { props: `<rect x="4" y="71" width="26" height="5" rx="2"/><line x1="12" y1="76" x2="12" y2="91"/>`, matchWords: ["dumbbell hip thrust"] }),
    makeMove("machinehipthrust", "Hip thrust machine", "Glutes", "Strength", HIP_THRUST, MACHINE, { gear: undefined, props: `<rect x="4" y="71" width="26" height="5" rx="2"/><line x1="12" y1="76" x2="12" y2="91"/>`, matchWords: ["hip thrust machine", "glute drive"] }),
    makeMove("singlelegbridge", "Single-leg glute bridge", "Glutes, hamstrings", "Strength", SINGLE_LEG_BRIDGE, { matchWords: ["single-leg bridge", "single leg bridge", "single-leg glute"] }),
    makeMove("frogpump", "Frog pump", "Glutes", "Strength", pair(lyingOnFloor({ thigh: 50, shin: -40, arm: -5 }), buildPose([52, 74], { torso: 200, thigh: 10, shin: -60, arm: -15 })), { matchWords: ["frog pump"] }),
    makeMove("cableglutekick", "Cable glute kickback", "Glutes", "Strength", GLUTE_KICKBACK, { equipment: "Cable", cableFrom: [86, 88], props: TOWER_IN_FRONT, matchWords: ["glute kickback", "cable glute"] }),
    makeMove("donkeykick", "Donkey kick", "Glutes", "Strength", QUADRUPED_KICKBACK, { matchWords: ["donkey kick"] }),
    makeMove("pullthrough", "Cable pull-through", "Glutes, hamstrings", "Strength", PULL_THROUGH, CABLE_LOW_BEHIND, { matchWords: ["pull-through", "pull through"] }),
    makeMove("hipabduction", "Hip abduction machine", "Outer glutes", "Strength", SEATED_ABDUCTION, MACHINE, { gear: undefined, props: `<rect x="34" y="72" width="32" height="5" rx="2"/>`, matchWords: ["abduction", "abductor"] }),
    makeMove("hipadduction", "Hip adduction machine", "Inner thighs (adductors)", "Strength", SEATED_ADDUCTION, MACHINE, { gear: undefined, props: `<rect x="34" y="72" width="32" height="5" rx="2"/>`, matchWords: ["adduction", "adductor machine"] }),
    makeMove("cableabduction", "Standing cable hip abduction", "Outer glutes", "Strength", STANDING_ABDUCTION, { equipment: "Cable", cableFrom: [12, 88], props: TOWER_BEHIND, matchWords: ["cable abduction", "cable hip abduction"] }),
    makeMove("lateralbandwalk", "Lateral band walk", "Outer glutes", "Warm-up", LATERAL_WALK, BAND, { matchWords: ["band walk", "monster walk", "lateral walk"] }),
    makeMove("smithcalf", "Smith machine calf raise", "Calves", "Strength", CALF_RAISE, SMITH, { matchWords: ["smith calf"] }),
    makeMove("machinecalf", "Standing calf raise machine", "Calves", "Strength", CALF_RAISE, MACHINE, { gear: undefined, props: `<line x1="40" y1="22" x2="62" y2="22"/><line x1="62" y1="22" x2="62" y2="91"/>`, matchWords: ["calf raise machine", "calf machine"] }),
    makeMove("legpresscalf", "Leg press calf raise", "Calves", "Strength", pair(buildPose([32, 74], { torso: 140, thigh: 30, shin: 30, arm: -60, forearm: -20, foot: 100 }), buildPose([32, 74], { torso: 140, thigh: 30, shin: 30, arm: -60, forearm: -20, foot: 60 })), MACHINE, { gear: undefined, props: `<line x1="4" y1="54" x2="30" y2="80"/><line x1="54" y1="40" x2="80" y2="62"/>`, matchWords: ["leg press calf"] }),
    makeMove("singlelegcalf", "Single-leg calf raise", "Calves", "Strength", SINGLE_LEG_CALF_RAISE, DUMBBELL, { matchWords: ["single-leg calf", "single leg calf", "one leg calf"] }),
    makeMove("donkeycalf", "Donkey calf raise", "Calves", "Strength", pair(buildPose([44, 54], { torso: 8, thigh: -88, shin: -90, arm: -90, foot: 0 }), buildPose([45, 49], { torso: 8, thigh: -88, shin: -90, arm: -90, foot: -38 })), MACHINE, { gear: undefined, matchWords: ["donkey calf"] }),

    // ---------- Core ----------
    makeMove("crunch", "Crunch", "Abs", "Core", CRUNCH, { matchWords: ["crunch"] }),
    makeMove("situp", "Sit-up", "Abs, hip flexors", "Core", SIT_UP, { matchWords: ["sit-up", "situp", "sit up"] }),
    makeMove("declinesitup", "Decline sit-up", "Abs, hip flexors", "Core", DECLINE_SIT_UP, DECLINE_BENCH, { matchWords: ["decline sit", "decline crunch"] }),
    makeMove("reversecrunch", "Reverse crunch", "Lower abs", "Core", REVERSE_CRUNCH, { matchWords: ["reverse crunch"] }),
    makeMove("cablecrunch", "Kneeling cable crunch", "Abs", "Core", KNEELING_CABLE_CRUNCH, CABLE_HIGH_FRONT, { cableFrom: [70, -8], props: "", matchWords: ["cable crunch", "rope crunch"] }),
    makeMove("machinecrunch", "Ab crunch machine", "Abs", "Core", pair(seated({ torso: 95, arm: 60, forearm: 200 }), seated({ torso: 45, arm: 20, forearm: 180 })), MACHINE, SEAT, { gear: undefined, matchWords: ["ab machine", "crunch machine"] }),
    makeMove("bicyclecrunch", "Bicycle crunch", "Abs, obliques", "Core", BICYCLE_CRUNCH, { matchWords: ["bicycle"] }),
    makeMove("russiantwist", "Russian twist", "Obliques, abs", "Core", RUSSIAN_TWIST, PLATE, { equipment: "Bodyweight", matchWords: ["russian twist"] }),
    makeMove("vup", "V-up", "Abs, hip flexors", "Core", V_UP, { matchWords: ["v-up", "v up", "vup"] }),
    makeMove("hollowhold", "Hollow body hold", "Abs, deep core", "Core", HOLLOW_HOLD, { matchWords: ["hollow"] }),
    makeMove("flutterkicks", "Flutter kicks", "Lower abs, hip flexors", "Core", FLUTTER_KICKS, { matchWords: ["flutter"] }),
    makeMove("abwheel", "Ab wheel rollout", "Abs, lats, core", "Core", AB_WHEEL, { gear: "ball", equipment: "Ab wheel", matchWords: ["ab wheel", "rollout", "ab roller"] }),
    makeMove("hanginglegraise", "Hanging leg raise", "Lower abs, hip flexors, grip", "Core", HANGING_LEG_RAISE, PULL_UP_BAR, { matchWords: ["hanging leg raise"] }),
    makeMove("toestobar", "Toes to bar", "Abs, hip flexors, lats", "Core", TOES_TO_BAR, PULL_UP_BAR, { matchWords: ["toes to bar", "toes-to-bar", "t2b"] }),
    makeMove("captainschair", "Captain's chair knee raise", "Lower abs, hip flexors", "Core", pair(buildPose([50, 54], { arm: -90, forearm: 0 }), buildPose([50, 54], { arm: -90, forearm: 0, thigh: 10, shin: -80 })), { equipment: "Machine", props: `<line x1="34" y1="18" x2="34" y2="91"/><line x1="36" y1="40" x2="70" y2="40"/>`, matchWords: ["captain", "roman chair"] }),
    makeMove("lsit", "L-sit", "Abs, hip flexors, triceps", "Core", L_SIT, PARALLETTES, { matchWords: ["l-sit", "l sit", "lsit"] }),
    makeMove("mountainclimber", "Mountain climbers", "Core, shoulders, heart and lungs", "Cardio", MOUNTAIN_CLIMBER, { matchWords: ["mountain climber"] }),
    makeMove("birddog", "Bird dog", "Deep core, lower back", "Core", BIRD_DOG, { matchWords: ["bird dog", "bird-dog"] }),
    makeMove("pallofpress", "Pallof press", "Obliques, deep core", "Core", PALLOF_PRESS, CABLE_MID_BEHIND, { matchWords: ["pallof"] }),
    makeMove("woodchop", "Cable woodchop (high to low)", "Obliques, core", "Core", WOODCHOP_HIGH_TO_LOW, CABLE_HIGH_BEHIND, { matchWords: ["woodchop", "wood chop"] }),
    makeMove("lowwoodchop", "Cable woodchop (low to high)", "Obliques, core", "Core", WOODCHOP_LOW_TO_HIGH, CABLE_LOW_BEHIND, { matchWords: ["low woodchop", "low to high chop"] }),
    makeMove("copenhagen", "Copenhagen plank", "Inner thighs (adductors), obliques", "Core", COPENHAGEN_PLANK, { props: `<rect x="70" y="68" width="26" height="5" rx="2"/><line x1="84" y1="73" x2="84" y2="91"/>`, matchWords: ["copenhagen"] }),
    makeMove("dragonflag", "Dragon flag", "Abs, whole core", "Core", DRAGON_FLAG, FLAT_BENCH, { props: "", matchWords: ["dragon flag"] }),
    makeMove("jackknife", "Jackknife", "Abs, hip flexors", "Core", JACKKNIFE, { matchWords: ["jackknife", "jack knife"] }),
    makeMove("farmercarry", "Farmer's carry", "Grip, traps, core", "Core", CARRY, DUMBBELLS, { matchWords: ["farmer's carry", "farmers carry", "farmer carry", "farmer walk"] }),
    makeMove("overheadcarry", "Overhead carry", "Shoulders, core", "Core", OVERHEAD_CARRY, DUMBBELL, { matchWords: ["overhead carry", "waiter"] }),
    makeMove("shouldertap", "Plank shoulder taps", "Core, shoulders", "Core", PLANK_SHOULDER_TAP, { matchWords: ["shoulder tap"] }),
  ];
}

// Arms holding a bar across the back, for any standing lunge or split stance.
function backSquatArms(pose) {
  const armsPose = buildPose(pose.p, { torso: 90, arm: 210, forearm: 80 });
  const shiftX = pose.n[0] - armsPose.n[0];
  const shiftY = pose.n[1] - armsPose.n[1];
  const shift = ([x, y]) => [x + shiftX, y + shiftY];
  return { e1: shift(armsPose.e1), w1: shift(armsPose.w1) };
}
