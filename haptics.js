// A small tap feel when you check something off.
// Android: navigator.vibrate. iPhone: Safari has no vibrate, but its on/off switch ticks when a FINGER taps it
// (a tap made by code does not count). So check-off buttons carry a see-through label holding a hidden switch:
// your finger flips the switch, the phone ticks, and then the button gets its normal click.
export const HAPTIC_TAP_HTML = `<label class="haptic-tap" aria-hidden="true"><input type="checkbox" switch tabindex="-1"></label>`;

export function buzz(pattern = 8) {
  navigator.vibrate?.(pattern);
}

document.addEventListener("click", (event) => {
  const hapticLabel = event.target.closest?.(".haptic-tap");
  if (!hapticLabel) return;
  // Your finger makes two clicks here: one on the label, then the switch's own. The button hears exactly one.
  event.stopImmediatePropagation();
  if (event.target === hapticLabel) setTimeout(() => hapticLabel.closest("button")?.click());
}, { capture: true });
