-- =============================================================================
--  Fitness Tracker · Shared workouts (copy a friend's saved workout)
--  Paste ALL of this into Supabase > SQL Editor > New query, then press Run.
--  Safe to run again. Run crew.sql first (it is already done).
--  Cheers (💪 on the Crew tab) need nothing new: crew.sql already has them.
--  Until this is run, the Share button just quietly does nothing.
-- =============================================================================

create table if not exists public.crew_shared_workouts (
  code        text not null,
  member_id   text not null,
  workout_id  text not null check (char_length(workout_id) between 1 and 64),
  workout     jsonb not null check (jsonb_typeof(workout) = 'object' and pg_column_size(workout) <= 8000),
  shared_at   timestamptz not null default now(),
  primary key (code, member_id, workout_id),
  foreign key (code, member_id) references public.crew_members(code, id) on delete cascade
);

alter table public.crew_shared_workouts enable row level security;
revoke all on public.crew_shared_workouts from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.crew_shared_workouts from %I', r);
    end if;
  end loop;
end $$;

-- Share (p_on = true) or stop sharing (false) one saved workout. Keeps the newest 20 per person.
create or replace function public.crew_share_workout(p_code text, p_member text, p_secret text, p_workout_id text, p_workout jsonb, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform crew_auth(p_code, p_member, p_secret);
  if p_on then
    insert into crew_shared_workouts (code, member_id, workout_id, workout) values (p_code, p_member, p_workout_id, p_workout)
      on conflict (code, member_id, workout_id) do update set workout = excluded.workout, shared_at = now();
    delete from crew_shared_workouts where code = p_code and member_id = p_member and workout_id not in (
      select workout_id from crew_shared_workouts where code = p_code and member_id = p_member order by shared_at desc limit 20);
  else
    delete from crew_shared_workouts where code = p_code and member_id = p_member and workout_id = p_workout_id;
  end if;
end $$;

-- Everything shared in one crew (the crew code is the key, like crew_get)
create or replace function public.crew_shared_get(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('member', member_id, 'id', workout_id, 'workout', workout) order by shared_at desc), '[]'::jsonb)
  from crew_shared_workouts where code = p_code;
$$;

revoke all on function public.crew_share_workout(text, text, text, text, jsonb, boolean) from public;
revoke all on function public.crew_shared_get(text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant usage on schema public to %I', r);
      execute format('grant execute on function public.crew_share_workout(text, text, text, text, jsonb, boolean) to %I', r);
      execute format('grant execute on function public.crew_shared_get(text) to %I', r);
    end if;
  end loop;
end $$;
