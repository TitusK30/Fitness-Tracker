// Keeps the app working offline (gyms often have bad signal).
// Network first, so updates arrive as soon as there is a connection; the saved copy is the fallback.
const CACHE_NAME = "fitness-tracker-files-v87";
const FILES_TO_KEEP = [
  "./", "index.html", "style.css", "app.js", "backup.js", "insights.js", "insights-screens.js", "store.js", "dates.js", "figures.js", "move-library.js", "streaks.js", "crew.js", "shared-workouts.js", "crew-config.js", "crew-screens.js", "goals.js", "goal-screens.js", "goal-builder.js", "goal-forms.js", "race-goals.js", "goal-climb.js", "goal-groups.js", "goal-group-sheet.js", "strength-goals.js", "training-days.js", "plan-progression.js", "plan-goal-screens.js", "race-plan.js", "race-plan-screens.js", "session-list.js", "week-left.js", "ring-animation.js", "week-share.js", "plan-schedule.js", "typed-number.js", "move-picker.js", "clear-buttons.js", "sheets.js", "icons.js", "what-moved.js", "search.js", "swipe-pages.js", "exercise-reorder.js", "week-stats.js", "chat.js", "chat-tools.js", "chat-screens.js", "lift-hints.js", "units.js", "haptics.js", "undo-toast.js", "trash.js", "action-menu.js", "side-menu.js", "row-gestures.js", "supersets.js", "plan-templates.js", "plan-builder.js", "plan-drag.js", "workout-builder.js", "log-screen.js", "workout-draft.js", "exercise-list.js", "distance-dials.js", "type-buttons.js", "set-by-set.js", "wheel-picker.js", "settings-screens.js", "notifications.js", "install-screen.js", "voice-input.js", "agent-memory.js", "agent-charts.js", "agent-photos.js", "agent-keyboard.js", "hurts.js", "coach.js", "coach-screens.js", "chat-tool-helpers.js", "chat-tools-plan.js", "chat-tools-coach.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png",
  "fonts/barlow-400.woff2", "fonts/barlow-600.woff2", "fonts/barlow-700.woff2", "fonts/barlow-semi-condensed-700.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(FILES_TO_KEEP)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request, { cache: "no-cache" }) // always ask the server, so a new deploy shows up on the next open (not after the browser's 10-minute cache)
      .then((freshResponse) => {
        const copyForCache = freshResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copyForCache));
        return freshResponse;
      })
      .catch(() => caches.match(event.request))
  );
});

// A push from the server (supabase/functions/send-push). iPhone rule: every push must show something, or it stops them all.
self.addEventListener("push", (event) => {
  let message = {};
  try { message = event.data.json(); } catch {}
  event.waitUntil(self.registration.showNotification(message.title || "Fitness Tracker", {
    body: message.body || "", tag: message.tag || "general", icon: "icon-192.png", badge: "icon-192.png", // the same tag replaces the older one
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(([openWindow]) => (openWindow ? openWindow.focus() : self.clients.openWindow("./"))));
});
