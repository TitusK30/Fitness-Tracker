# Fitness Tracker

A Home Screen web app for iPhone that tracks workouts. Plain HTML, CSS and JavaScript (no build step, no account).

## How it works
- **Everything lives on the phone** (localStorage), like the Holy Bible app. No sign-in. Delete the app or clear its data and the workouts go with it.
- Share the app by sending its link. On a phone it opens with the steps to add it to the Home Screen.
- Works offline after the first open.
- Crews join with an 8-letter code, like the Bible app's streak circles. That is the only part that uses an online database (Supabase, `supabase/crew.sql`). No accounts: each phone keeps a private member secret.

## What's built
- **Six tabs:** Today, Plan (Schedule, Workouts), Progress (History, Goals, Awards, Bests), Exercises, Agent, Crew
- **+ button** in the middle of the bar: log a workout, new workout, new goal, ask the Agent
- **Search** (magnifier on every tab): saved workouts, goals, exercises and past logs in one list
- **Agent:** talk, type or send a photo and it does it: logs, builds plans, moves and changes workouts, goals and race weeks. Every change has Undo. It answers from your logs with small charts. Runs on Gemini with your own key, and the key and chats stay on this phone
- **Coach cards on Today:** a Monday check-in with Accept and Edit, and one gentle nudge at a time. Off in Settings > Today screen
- **Sore spots:** tell the Agent what hurts. Lifts that load it are swapped until you say it's better
- **Today:** seven big days with a colored figure for each workout you did, then what is left this week: one tile per kind, its ring has a piece per workout. Tap a tile to see them or check one off, any order, any day. Goal rings below
- **Log workout:** pick a type (Lift, Run, Bike, Swim, Basketball, Other, or your own) and the fields change. Duration, how it felt (1-5), a note, and a 24-hour backfill.
- **History:** newest first, grouped by day in Central time
- **Workouts:** save a named workout like Push Day, with targets, notes and supersets per exercise. Quick-add shows your last weights. The ones on your plan come first
- **Workout builder:** name, type and one list. Tap an exercise for number wheels (sets, reps or time, weight, rest), hold and drag to reorder, swipe left to remove. Ready-made workouts to start from, supersets, swaps, notes, and a time worked out for you
- **Goal builder:** pick a type or an idea made from your own logs, then turn three wheels: now, goal, by when. A small climb shows the checkpoints, and one line says what it takes. Extra rules (reps, sets, time limit), checkpoints and "Put it on my plan" sit under it
- **Plan:** a Mon-Sun week grid, or just a list of workouts for any order and any day. In the plan builder you tap a day to add to it, tap a workout to pick its days, and hold one to drag it. It has templates, and weeks that differ from the usual one. With a race plan it shows the week as one row per sport: tap a ring to check off the next session, tap a row for the rest
- **Touch:** swipe a workout right for done, left for edit and delete, or press and hold for everything. Deletes have Undo and stay in Recently deleted for 30 days
- **Settings** (side menu): sport colors, app color, Today cards, lb/kg, yards/meters, text size, notifications
- **Notifications:** what's left this week (at your time), streak at risk, cheers and nudges, crew workouts, Sunday recap. Each has its own switch in Settings. They arrive with the app closed. Needs the Home Screen app on iOS 16.4 or newer
- **Moves:** animated stick figures for each exercise. Tap any exercise to watch it, pause, or slow it down
- **Streak:** a flame on Today with your streak in weeks. Tap it to set days a week, mark "out this week", and see milestones (4, 8, 12, 26, 52 weeks)
- **Crew:** friends with one shared flame that fills as the week gets done. One screen: who worked out today and who hasn't, rings toward each person's goal, Mon-Sun dots, one-tap 👊 nudges, 🔥 💪 reactions, a monthly 🛟 grace pass, and a "share workout details" toggle

## Files
| File | What it does |
|---|---|
| `index.html` | The page shell and the empty popups |
| `app.js` | The screens and all button logic |
| `session-list.js` | The rows, rings and details sheet that Today and Plan share |
| `week-left.js` | Today: the seven days, "9 left this week" and its tiles |
| `search.js` | The one search and where each result goes |
| `chat.js`, `chat-screens.js` | The Agent: what it is told, reading its answer, Undo, and its screen |
| `chat-tools.js`, `chat-tools-plan.js`, `chat-tools-coach.js`, `chat-tool-helpers.js` | Everything the Agent can do |
| `voice-input.js`, `agent-photos.js`, `agent-charts.js` | Talking, photos and charts in the chat |
| `agent-keyboard.js` | Keeps the chat box right above the iPhone keyboard |
| `coach.js`, `coach-screens.js` | The weekly check-in, race week reshuffles and nudges |
| `hurts.js`, `agent-memory.js` | Sore spots and swaps, and what the Agent remembers |
| `plan-builder.js`, `plan-drag.js`, `plan-templates.js`, `plan-schedule.js` | The plan builder, ready-made weeks, and how a plan is stored |
| `log-screen.js` | The log screen: a new workout, or changing an old one |
| `workout-builder.js` | The workout builder |
| `exercise-list.js`, `distance-dials.js`, `type-buttons.js`, `workout-draft.js`, `wheel-picker.js` | What the builder and the log screen share: the exercise list and page, the distance and time wheels, the types, the draft |
| `set-by-set.js` | Sets with their own reps and weight |
| `supersets.js` | Exercises done back to back |
| `row-gestures.js`, `action-menu.js`, `haptics.js` | Swipes, the press and hold menu, and the tap feel |
| `trash.js`, `undo-toast.js` | Delete with Undo, and Recently deleted |
| `settings-screens.js`, `units.js` | Settings, and lb/kg and yards/meters |
| `notifications.js` | Works out this phone's reminders and keeps the server up to date |
| `store.js` | Saved data, activity types, exercises |
| `dates.js` | Central-time week and day helpers |
| `figures.js` | The animated stick figures (two poses per move) |
| `style.css` | Look and feel (dark navy, blue header, Barlow font in `fonts/`) |
| `streaks.js` | All streak math, in one place, so every phone gets the same answer |
| `crew.js` | Talks to the crew functions in Supabase |
| `crew-config.js` | Supabase URL and publishable key (never the service key) |
| `crew-screens.js` | Flame, streak sheet, Crew tab, confetti |
| `supabase/crew.sql` | Crew tables (closed, RLS on) and the functions the app calls |
| `supabase/push.sql`, `supabase/push-schedule.sql` | Notifications: the phones, what is due, and the every-minute check. No keys in them |
| `supabase/functions/send-push/` | Delivers the notifications |
| `sw.js` | Offline support, and showing notifications |

## Put it online
GitHub repo > Settings > Pages > Deploy from branch `main`, folder `/ (root)`. The link is `https://<your-name>.github.io/Fitness-Tracker/`.
