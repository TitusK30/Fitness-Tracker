// The one set of symbols for the whole app. Each symbol always means the same thing:
//   edit (pencil) = change it      trash = delete it, or take it off      close (✕) = only closes or hides
// They are drawn as lines in the color and size of the text around them.
const ICON_PATHS = {
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  undo: "M9 6L4.5 10.5 9 15M5 10.5h9a5 5 0 0 1 0 10h-3",
  duplicate: "M9 9h11v11H9zM5 15H4V4h11v1",
  template: "M6 4h12v16l-6-4-6 4z",
  save: "M12 4v11M8 11l4 4 4-4M5 19.5h14",
  share: "M12 15V4M8 7.5L12 3.5l4 4M6 12v8h12v-8",
  swap: "M4 8.5h14M14.5 5L18 8.5 14.5 12M20 15.5H6M9.5 12L6 15.5 9.5 19",
  move: "M5 12h14M13 6l6 6-6 6",
  up: "M6 14.5l6-6 6 6",
  down: "M6 9.5l6 6 6-6",
  left: "M14.5 6l-6 6 6 6",
  right: "M9.5 6l6 6-6 6",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  play: "M8 5.5v13l10.5-6.5z",
  pause: "M8.5 6v12M15.5 6v12",
  auto: "M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4h-4",
  calendar: "M4 6.5h16v13H4zM4 10.5h16M8.5 3.5v4M15.5 3.5v4",
  flag: "M6 21V4M6 5h11l-2.5 4L17 13H6",
  target: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.5l3 2",
  pin: "M12 21c-4-4.5-6-7.6-6-10.5a6 6 0 0 1 12 0c0 2.9-2 6-6 10.5zM12 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  battery: "M3.5 8h14v8h-14zM20.5 11v2M7 11v2M10.5 11v2",
  warning: "M12 4.5L21 19.5H3zM12 10.5v4M12 17v.1",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5c0 3 1.5 4.5 3.5 4.8M16 6h3c0 3-1.5 4.5-3.5 4.8M12 13v4M8.5 20h7M10 17h4",
  best: "M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z",
  medal: "M9 3l2 5M15 3l-2 5M12 9a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z",
  checkpoint: "M12 5l7 7-7 7-7-7z",
  flame: "M12 3c.8 4 5.5 6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.2-4.2 2.6-5.6.2 1.4.8 2.4 1.7 2.9C10.4 8.2 10.7 5.5 12 3z",
  scale: "M5 5h14v14H5zM8.5 9.5a5 5 0 0 1 7 0M12 11.5l1.5-2.5",
  plane: "M3.5 11.5l17-7-5.5 16-3.5-6.5zM11.5 14l4-4.5",
  lifebuoy: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6.5 6.5l3.3 3.3M14.2 14.2l3.3 3.3M17.5 6.5l-3.3 3.3M9.8 14.2l-3.3 3.3",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  addSquare: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM12 8.5v7M8.5 12h7",
  search: "M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5",
  agent: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z",
  person: "M12 4.5a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6",
  settings: "M4 8h9M19 8h1M4 16h1M11 16h9M16 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
  open: "M4 7h16M4 12h16M4 17h10",
};

export function hasIcon(iconName) {
  return Boolean(ICON_PATHS[iconName]);
}

export function buildIconSvg(iconName) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[iconName]}"/></svg>`;
}

// The same row of buttons at the bottom of every detail page: a symbol over one word.
// An action: { icon, label, attributes, isDanger }. attributes are the data-... that say what it does.
export function buildActionRowHtml(actions) {
  return `
    <div class="action-row">${actions.map((action) => `
      <button type="button" class="${action.isDanger ? "is-danger" : ""}" ${action.attributes}>${buildIconSvg(action.icon)}<span>${action.label}</span></button>`).join("")}
    </div>`;
}

// Symbols in index.html are written as <i data-icon="close"></i> and filled in once.
for (const holder of document.querySelectorAll("[data-icon]")) holder.outerHTML = buildIconSvg(holder.dataset.icon);
