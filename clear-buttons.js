// A grey round x inside the right side of every text box. It shows once the box has text,
// clears the whole box in one tap, and keeps the keyboard up.
// Boxes drawn later (tabs redraw often) get one too: the page is watched for new boxes.

const TEXT_BOX_SELECTOR = 'input[placeholder]:not([type]), input[placeholder][type="text"], input[placeholder][type="search"]';

function addClearButton(textBox) {
  textBox.dataset.hasClearButton = "true";
  const wasTyping = document.activeElement === textBox;

  // The wrapper takes the box's place in the layout, so rows and spacing look the same as before.
  const textBoxStyle = getComputedStyle(textBox);
  const wrapper = document.createElement("span");
  wrapper.className = "clear-wrap";
  wrapper.style.margin = textBoxStyle.margin;
  wrapper.style.flex = textBoxStyle.flex;
  textBox.style.margin = "0";

  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "clear-button";
  clearButton.setAttribute("aria-label", "Clear");
  clearButton.innerHTML = `<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/><path d="M7 7l6 6M13 7l-6 6"/></svg>`;
  // Stop the tap from taking focus away from the box, so the keyboard stays up.
  clearButton.addEventListener("pointerdown", (event) => event.preventDefault());
  clearButton.addEventListener("click", () => {
    textBox.value = "";
    textBox.dispatchEvent(new Event("input", { bubbles: true })); // searches redraw as if you typed
    textBox.focus();
  });

  textBox.before(wrapper);
  wrapper.append(textBox, clearButton);
  if (wasTyping) textBox.focus();
}

function addClearButtonsToNewTextBoxes() {
  document.querySelectorAll(TEXT_BOX_SELECTOR).forEach((textBox) => {
    if (!textBox.dataset.hasClearButton) addClearButton(textBox);
  });
}

addClearButtonsToNewTextBoxes();
new MutationObserver(addClearButtonsToNewTextBoxes).observe(document.body, { childList: true, subtree: true });
