// The climb: a hill from where you are to your goal. The goal builder shows its checkpoints on it,
// and a goal's page on the Plan tab shows you on the way up.
import { buildIconSvg } from "./icons.js";

const CLIMB_WIDTH = 320;
const CLIMB_HEIGHT = 88;
const CLIMB_START = [18, 76];
const CLIMB_BEND_1 = [130, 76];
const CLIMB_BEND_2 = [170, 30];
const CLIMB_END = [298, 30];
const CLIMB_PATH = `M${CLIMB_START} C${CLIMB_BEND_1} ${CLIMB_BEND_2} ${CLIMB_END}`;

// The spot on the hill that is this share of the way across (the curve moves about evenly from left to right).
export function placeOnClimb(share) {
  const mix = (axis) => (1 - share) ** 3 * CLIMB_START[axis] + 3 * (1 - share) ** 2 * share * CLIMB_BEND_1[axis] + 3 * (1 - share) * share ** 2 * CLIMB_BEND_2[axis] + share ** 3 * CLIMB_END[axis];
  return `left:${(mix(0) / CLIMB_WIDTH) * 100}%;top:${(mix(1) / CLIMB_HEIGHT) * 100}%`;
}

// name keeps two hills on one page apart (each has its own shading).
export function buildClimbHtml(name, stopsHtml = "") {
  return `
    <svg viewBox="0 0 ${CLIMB_WIDTH} ${CLIMB_HEIGHT}" aria-hidden="true"><linearGradient class="climb-fade" id="climb-fade-${name}" x2="0" y2="1"><stop/><stop offset="1"/></linearGradient><path class="climb-hill" fill="url(#climb-fade-${name})" d="${CLIMB_PATH} V${CLIMB_HEIGHT} H${CLIMB_START[0]} Z"/><path class="climb-line" pathLength="1" d="${CLIMB_PATH}"/></svg>
    <span class="climb-start" style="${placeOnClimb(0)}"></span>
    ${stopsHtml}
    <span class="climb-flag" style="${placeOnClimb(1)}">${buildIconSvg("flag")}</span>`;
}
