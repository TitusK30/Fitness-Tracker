// Progress rings and bars glide from where they last were to where they are now.
// Tabs are redrawn as plain HTML, so this remembers each ring's last share (0 to 1) by its data-ring-key.
const lastShareByKey = new Map();

// For a ring's <circle> or a bar's fill: the attributes that let it animate.
export function buildRingAttributes(ringKey, share) {
  return `data-ring-key="${ringKey}" data-ring-share="${Math.min(share, 1) || 0}"`;
}

// Opening a tab fills its rings from empty again.
export function startRingsFromEmpty() {
  lastShareByKey.clear();
}

export function animateRings(container) {
  const isMotionReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animatedElements = [...container.querySelectorAll("[data-ring-key]")];
  for (const element of animatedElements) {
    const { ringKey, ringShare } = element.dataset;
    const newShare = Number(ringShare);
    const lastShare = lastShareByKey.get(ringKey) ?? 0;
    if (isMotionReduced || newShare === lastShare) continue;
    const timing = { duration: 900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
    if (element.tagName === "circle") {
      const ringLength = 2 * Math.PI * element.r.baseVal.value;
      element.animate([{ strokeDasharray: `${ringLength * lastShare} ${ringLength}` }, { strokeDasharray: `${ringLength * newShare} ${ringLength}` }], timing);
    } else {
      element.animate([{ width: `${lastShare * 100}%` }, { width: `${newShare * 100}%` }], timing);
    }
  }
  // Remembered after the loop, because the same ring can be on screen twice (a friend in two crews).
  for (const element of animatedElements) lastShareByKey.set(element.dataset.ringKey, Number(element.dataset.ringShare));
}
