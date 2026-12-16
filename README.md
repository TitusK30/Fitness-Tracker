# Fitness Tracker

A Home Screen web app for iPhone that tracks workouts for a small crew of friends.
Plain HTML, CSS and JavaScript (no build step), with Supabase as the backend.

## What's built (Step 1)
- Activity types stored as a list in the database: Lift, Run, Bike, Swim, Basketball, Other, plus custom types anyone can add
- Exercises for lifting (built-in list plus your own)
- One "Log workout" button: pick a type and the fields change
- 24-hour backfill, enforced by the database
- History, newest first, grouped by day in Central time

## What's built (Step 2)
- Saved workouts: a named group of exercises with targets (sets, reps, weight, distance, laps, duration) and per-exercise notes
- Start a saved workout to log it pre-filled. Swap or change anything before saving; the saved workout stays the same.
- Weekly plan: pick a saved workout or Rest for each day Mon-Sun. Repeat weekly or run for a set number of weeks.
- Today card: "Today: Push Day" with a Start button, then "Done ✅" once logged

## Files
| File | What it does |
|---|---|
| `index.html` | The screens |
| `app.js` | All app logic |
| `style.css` | Look and feel |
| `config.js` | Your Supabase URL and anon key |
| `supabase/schema.sql` | Step 1 tables and row-level security rules |
| `supabase/step-2-workouts-and-plans.sql` | Step 2 tables (saved workouts, plans) |

## One-time setup
1. **Create a Supabase project** at supabase.com (free tier).
2. **Create the tables:** Supabase > SQL Editor > New query > paste `supabase/schema.sql` > Run. Then do the same with `supabase/step-2-workouts-and-plans.sql`.
3. **Turn on sign-in codes:** Supabase > Authentication > Emails > "Magic Link" template. Add `{{ .Token }}` to the email body so it includes the 6-digit code.
   (A code is used instead of a link, because a link opens Safari instead of the Home Screen app.)
4. **Connect the app:** copy Project URL and the `anon` `public` key from Supabase > Project Settings > API into `config.js`.
   Never use the `service_role` key here.
5. **Host it:** GitHub repo > Settings > Pages > Deploy from branch `main`, folder `/ (root)`.
6. **Add to Home Screen:** open the Pages URL in Safari > Share > Add to Home Screen.
