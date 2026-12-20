# Fitness Tracker

A Home Screen web app for iPhone that tracks workouts. Plain HTML, CSS and JavaScript (no build step, no account).

## How it works
- **Everything lives on the phone** (localStorage), like the Holy Bible app. No sign-in. Delete the app or clear its data and the workouts go with it.
- Share the app by sending its link. Anyone can tap Share > Add to Home Screen.
- Works offline after the first open.
- Friends and crews (Step 4) will join with a short app code. That is the only part that will use an online database (Supabase).

## What's built
- **Today:** "Today: Push Day" with a Start button, then "Done ✅"
- **Log workout:** pick a type (Lift, Run, Bike, Swim, Basketball, Other, or your own) and the fields change. Duration, how it felt (1-5), a note, and a 24-hour backfill.
- **History:** newest first, grouped by day in Central time
- **Workouts:** save a named workout like Push Day, with targets and notes per exercise
- **Week:** arrange saved workouts Mon-Sun, repeat forever or for a set number of weeks
- **Moves:** animated stick figures for each exercise. Tap any exercise to watch it, pause, or slow it down

## Files
| File | What it does |
|---|---|
| `index.html` | The page shell and the log sheet |
| `app.js` | The screens and all button logic |
| `store.js` | Saved data, activity types, exercises |
| `dates.js` | Central-time week and day helpers |
| `figures.js` | The animated stick figures (two poses per move) |
| `style.css` | Look and feel (dark navy, blue header, Barlow font in `fonts/`) |
| `sw.js` | Offline support |

## Put it online
GitHub repo > Settings > Pages > Deploy from branch `main`, folder `/ (root)`. The link is `https://<your-name>.github.io/Fitness-Tracker/`.
