# Fitness Tracker

A Home Screen web app for iPhone that tracks workouts. Plain HTML, CSS and JavaScript (no build step, no account).

## How it works
- **Everything lives on the phone** (localStorage), like the Holy Bible app. No sign-in. Delete the app or clear its data and the workouts go with it.
- Share the app by sending its link. Anyone can tap Share > Add to Home Screen.
- Works offline after the first open.
- Crews join with an 8-letter code, like the Bible app's streak circles. That is the only part that uses an online database (Supabase, `supabase/crew.sql`). No accounts: each phone keeps a private member secret.

## What's built
- **Today:** the one thing to do now with a ✓ Done button, today's other sessions as quiet rows, and a line to the whole week
- **Log workout:** pick a type (Lift, Run, Bike, Swim, Basketball, Other, or your own) and the fields change. Duration, how it felt (1-5), a note, and a 24-hour backfill.
- **History:** newest first, grouped by day in Central time
- **Workouts:** save a named workout like Push Day, with targets and notes per exercise. The ones on your plan come first
- **Plan:** arrange saved workouts Mon-Sun. With a race plan it shows the week as one row per sport: tap a ring to check off the next session, tap a row for the rest
- **Moves:** animated stick figures for each exercise. Tap any exercise to watch it, pause, or slow it down
- **Streak:** a flame on Today with your streak in weeks. Tap it to set days a week, mark "out this week", and see milestones (4, 8, 12, 26, 52 weeks)
- **Crew:** friends with one shared flame. Rings fill toward each person's goal, Mon-Sun dots, 👊 nudges, 🔥 💪 reactions, a monthly 🛟 grace pass, and a "share workout details" toggle

## Files
| File | What it does |
|---|---|
| `index.html` | The page shell and the log sheet |
| `app.js` | The screens and all button logic |
| `session-list.js` | The rows, rings, focus card and details sheet that Today and Plan share |
| `store.js` | Saved data, activity types, exercises |
| `dates.js` | Central-time week and day helpers |
| `figures.js` | The animated stick figures (two poses per move) |
| `style.css` | Look and feel (dark navy, blue header, Barlow font in `fonts/`) |
| `streaks.js` | All streak math, in one place, so every phone gets the same answer |
| `crew.js` | Talks to the crew functions in Supabase |
| `crew-config.js` | Supabase URL and publishable key (never the service key) |
| `crew-screens.js` | Flame, streak sheet, Crew tab, confetti |
| `supabase/crew.sql` | Crew tables (closed, RLS on) and the functions the app calls |
| `sw.js` | Offline support |

## Put it online
GitHub repo > Settings > Pages > Deploy from branch `main`, folder `/ (root)`. The link is `https://<your-name>.github.io/Fitness-Tracker/`.
