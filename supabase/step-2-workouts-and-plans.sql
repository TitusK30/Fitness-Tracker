-- Fitness Tracker: Step 2 (saved workouts, then weekly plans)
-- Run this once in Supabase AFTER schema.sql: SQL Editor > New query > paste > Run.
-- Lego blocks: exercise -> saved workout -> weekly plan. (Programs come in Step 6.)


-- ============================================================
-- Saved workouts: a named, reusable workout ("Push Day")
-- ============================================================
-- target_details has the same shape as workouts.details, so starting a saved
-- workout just pre-fills the log form. Example for a lift:
--   {"exercise_sets": [{"exercise_name": "Bench Press", "sets": 3, "reps": 8,
--                       "weight_lbs": 135, "exercise_note": "slow tempo"}]}
-- Example for a run: {"distance_miles": 3}

create table public.saved_workouts (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name                    text not null check (length(trim(name)) > 0),
  activity_type_id        uuid not null references public.activity_types (id),
  target_duration_minutes numeric check (target_duration_minutes is null or target_duration_minutes >= 0),
  target_details          jsonb not null default '{}',
  created_at              timestamptz not null default now()
);

alter table public.saved_workouts enable row level security;

create policy "People can read their own saved workouts"
  on public.saved_workouts for select to authenticated
  using (user_id = auth.uid());

create policy "People can add their own saved workouts"
  on public.saved_workouts for insert to authenticated
  with check (user_id = auth.uid());

create policy "People can edit their own saved workouts"
  on public.saved_workouts for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "People can delete their own saved workouts"
  on public.saved_workouts for delete to authenticated
  using (user_id = auth.uid());


-- A logged workout remembers which saved workout it came from (empty if off-plan).
alter table public.workouts
  add column saved_workout_id uuid references public.saved_workouts (id) on delete set null;


-- ============================================================
-- Weekly plans: saved workouts arranged across Mon-Sun
-- ============================================================
-- number_of_weeks empty = repeat every week. Otherwise it runs that many weeks, then ends.
-- Only one plan per person can be active at a time.

create table public.plans (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name            text not null check (length(trim(name)) > 0),
  start_date      date not null,
  number_of_weeks int check (number_of_weeks is null or number_of_weeks > 0),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

create unique index one_active_plan_per_person on public.plans (user_id) where is_active;

alter table public.plans enable row level security;

create policy "People can read their own plans"
  on public.plans for select to authenticated
  using (user_id = auth.uid());

create policy "People can add their own plans"
  on public.plans for insert to authenticated
  with check (user_id = auth.uid());

create policy "People can edit their own plans"
  on public.plans for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "People can delete their own plans"
  on public.plans for delete to authenticated
  using (user_id = auth.uid());


-- One row per training day. A day with no row is a rest day.
-- day_of_week: 1 = Monday ... 7 = Sunday (the crew's week runs Mon-Sun).

create table public.plan_days (
  id               uuid primary key default gen_random_uuid(),
  plan_id          uuid not null references public.plans (id) on delete cascade,
  day_of_week      smallint not null check (day_of_week between 1 and 7),
  saved_workout_id uuid not null references public.saved_workouts (id) on delete cascade,
  unique (plan_id, day_of_week)
);

alter table public.plan_days enable row level security;

-- A plan day is yours if its plan is yours, and it may only point at your own saved workouts.
create policy "People can read days of their own plans"
  on public.plan_days for select to authenticated
  using (exists (select 1 from public.plans where plans.id = plan_id and plans.user_id = auth.uid()));

create policy "People can add days to their own plans"
  on public.plan_days for insert to authenticated
  with check (
    exists (select 1 from public.plans where plans.id = plan_id and plans.user_id = auth.uid())
    and exists (select 1 from public.saved_workouts where saved_workouts.id = saved_workout_id and saved_workouts.user_id = auth.uid())
  );

create policy "People can delete days from their own plans"
  on public.plan_days for delete to authenticated
  using (exists (select 1 from public.plans where plans.id = plan_id and plans.user_id = auth.uid()));
