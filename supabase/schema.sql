-- Fitness Tracker: Step 1 schema (activity types, exercises, workouts)
-- Run this once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Row-level security is on for every table from day one.


-- ============================================================
-- Activity types: a list, not hardcoded (like a restaurant menu)
-- ============================================================
-- Built-in types have created_by = null. Custom types belong to whoever made them.
-- type_specific_fields lists which extra inputs the log form shows for this type.
-- Allowed field names (the app knows how to draw each one):
--   exercise_sets   -> lines of exercise, sets, reps, weight (lifting)
--   distance_miles  -> distance
--   laps            -> laps (swimming)
--   stroke          -> stroke (swimming)
--   activity_name   -> free-text name ("Hiking", "Yoga", "Golf")
-- Every workout also gets: when, duration, how it felt (1-5), and a note.

create table public.activity_types (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (length(trim(name)) > 0),
  type_specific_fields text[] not null default '{}',
  sort_order           int not null default 100,
  created_by           uuid references auth.users (id) on delete cascade default auth.uid(),
  created_at           timestamptz not null default now()
);

alter table public.activity_types enable row level security;

-- Any signed-in person can see every type, so the crew sees custom types too.
-- (Can be narrowed to "my crew only" when crews arrive in Step 4.)
create policy "Signed-in people can read activity types"
  on public.activity_types for select
  to authenticated
  using (true);

create policy "People can add their own custom types"
  on public.activity_types for insert
  to authenticated
  with check (created_by = auth.uid());

create policy "People can delete their own custom types"
  on public.activity_types for delete
  to authenticated
  using (created_by = auth.uid());

insert into public.activity_types (name, type_specific_fields, sort_order, created_by) values
  ('Lift',       '{exercise_sets}',  1, null),
  ('Run',        '{distance_miles}', 2, null),
  ('Bike',       '{distance_miles}', 3, null),
  ('Swim',       '{laps,stroke}',    4, null),
  ('Basketball', '{}',               5, null),
  ('Other',      '{activity_name}',  6, null);


-- ============================================================
-- Exercises: the named moves you pick when logging a lift
-- ============================================================
-- Built-in exercises have created_by = null. Your own are private to you.

create table public.exercises (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  created_by uuid references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.exercises enable row level security;

create policy "People can read built-in exercises and their own"
  on public.exercises for select
  to authenticated
  using (created_by is null or created_by = auth.uid());

create policy "People can add their own exercises"
  on public.exercises for insert
  to authenticated
  with check (created_by = auth.uid());

create policy "People can delete their own exercises"
  on public.exercises for delete
  to authenticated
  using (created_by = auth.uid());

insert into public.exercises (name, created_by) values
  ('Bench Press', null),
  ('Squat', null),
  ('Deadlift', null),
  ('Overhead Press', null),
  ('Barbell Row', null),
  ('Pull-up', null);


-- ============================================================
-- Workouts: one row per logged workout
-- ============================================================
-- details holds the type-specific values, for example:
--   Lift:  {"exercise_sets": [{"exercise_name": "Squat", "sets": 3, "reps": 8, "weight_lbs": 185}]}
--   Run:   {"distance_miles": 3.1}
--   Swim:  {"laps": 40, "stroke": "Freestyle"}
--   Other: {"activity_name": "Yoga"}

create table public.workouts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade default auth.uid(),
  activity_type_id uuid not null references public.activity_types (id),
  performed_at     timestamptz not null default now(),
  duration_minutes numeric check (duration_minutes is null or duration_minutes >= 0),
  how_it_felt      smallint check (how_it_felt between 1 and 5),
  note             text,
  details          jsonb not null default '{}',
  created_at       timestamptz not null default now()
);

create index workouts_by_user_and_time on public.workouts (user_id, performed_at desc);

alter table public.workouts enable row level security;

-- Only you can see your workouts for now. Crew visibility arrives in Step 4.
create policy "People can read their own workouts"
  on public.workouts for select
  to authenticated
  using (user_id = auth.uid());

-- 24-hour backfill rule lives here in the database, so no app can get around it.
-- (5 minutes of future slack covers phone clocks that run a little fast.)
create policy "People can log their own workouts from the last 24 hours"
  on public.workouts for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and performed_at >= now() - interval '24 hours'
    and performed_at <= now() + interval '5 minutes'
  );

create policy "People can delete their own workouts"
  on public.workouts for delete
  to authenticated
  using (user_id = auth.uid());
