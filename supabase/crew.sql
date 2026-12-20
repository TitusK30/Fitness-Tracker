-- =============================================================================
--  Fitness Tracker · Crews (friends + shared streak) · Supabase setup
--  Paste ALL of this into Supabase > SQL Editor > New query, then press Run.
--  Safe to run again. Use the "Fitness Tracker" project only.
--
--  Same privacy design as the Holy Bible app's "Together":
--  * No accounts. The 8-letter crew code is the only key to a crew.
--  * Tables are closed (row level security on, no policies, no table rights).
--    The app can only call the functions below, and each one needs the crew code.
--  * Each phone keeps a private member secret, so nobody else can change your entry.
--  * Stored per person: name, color, the dates you worked out, your weekly goal,
--    "out" weeks, and (only if you turn on sharing) your recent workout names.
-- =============================================================================

create table if not exists public.crews (
  code        text primary key check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  name        text check (name is null or char_length(name) between 1 and 40),
  grace_weeks jsonb not null default '[]'::jsonb check (jsonb_typeof(grace_weeks) = 'array' and pg_column_size(grace_weeks) <= 8000),
  created_at  timestamptz not null default now()
);

create table if not exists public.crew_members (
  code       text not null references public.crews(code) on delete cascade,
  id         text not null check (id ~ '^[a-z0-9]{6,32}$'),
  secret     text not null check (char_length(secret) between 16 and 64),
  name       text not null check (char_length(name) between 1 and 30),
  color      text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  days       jsonb not null default '[]'::jsonb check (jsonb_typeof(days) = 'array' and pg_column_size(days) <= 20000),
  goals      jsonb not null default '{}'::jsonb check (jsonb_typeof(goals) = 'object' and pg_column_size(goals) <= 4000),
  out_weeks  jsonb not null default '[]'::jsonb check (jsonb_typeof(out_weeks) = 'array' and pg_column_size(out_weeks) <= 4000),
  recent     jsonb check (recent is null or (jsonb_typeof(recent) = 'array' and pg_column_size(recent) <= 12000)),
  joined_at  timestamptz not null default now(),
  seen_at    timestamptz not null default now(),
  primary key (code, id)
);

-- Nudges (👊) and reactions (🔥 💪): one tap, no text.
create table if not exists public.crew_cheers (
  code         text not null,
  from_member  text not null,
  to_member    text not null,
  day          date not null,
  emoji        text not null check (emoji in ('👊', '🔥', '💪')),
  primary key (code, from_member, to_member, day, emoji),
  foreign key (code, from_member) references public.crew_members(code, id) on delete cascade,
  foreign key (code, to_member)   references public.crew_members(code, id) on delete cascade
);

alter table public.crews        enable row level security;
alter table public.crew_members enable row level security;
alter table public.crew_cheers  enable row level security;
revoke all on public.crews, public.crew_members, public.crew_cheers from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.crews, public.crew_members, public.crew_cheers from %I', r);
    end if;
  end loop;
end $$;

-- ---------- internal helpers (not callable from the app) ----------
-- Monday of this week, Central time (Postgres weeks start on Monday)
create or replace function public.crew_this_monday()
returns date language sql stable set search_path = public as $$
  select date_trunc('week', now() at time zone 'America/Chicago')::date;
$$;

create or replace function public.crew_auth(p_code text, p_member text, p_secret text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from crew_members where code = p_code and id = p_member and secret = p_secret) then
    raise exception 'not in this crew' using errcode = '42501';
  end if;
end $$;

-- ---------- what the app calls ----------

-- Everything about one crew (never the member secrets)
create or replace function public.crew_get(p_code text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', c.code, 'name', c.name, 'graceWeeks', c.grace_weeks,
    'createdMonday', date_trunc('week', c.created_at at time zone 'America/Chicago')::date,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'color', m.color, 'days', m.days, 'goals', m.goals,
               'outWeeks', m.out_weeks, 'recent', m.recent,
               'joinedMonday', date_trunc('week', m.joined_at at time zone 'America/Chicago')::date) order by m.joined_at)
      from crew_members m where m.code = c.code), '[]'::jsonb),
    'cheers', coalesce((
      select jsonb_agg(jsonb_build_object('from', x.from_member, 'to', x.to_member, 'day', x.day, 'emoji', x.emoji))
      from crew_cheers x where x.code = c.code and x.day >= current_date - 14), '[]'::jsonb))
  from crews c where c.code = p_code;
$$;

-- Make a crew (p_create), or join one / update my own entry. Returns null when there is no such crew.
-- "Out" weeks can only be added or removed for this week or later; the past stays as it was.
create or replace function public.crew_sync(p_code text, p_member text, p_secret text, p_name text, p_color text,
  p_days jsonb, p_goals jsonb, p_out_weeks jsonb, p_recent jsonb, p_create boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  old_secret text;
  old_out jsonb;
  is_member boolean;
  this_monday text := crew_this_monday()::text;
  new_out jsonb;
begin
  if p_create then
    insert into crews (code) values (p_code);  -- a used code fails with 23505
  elsif not exists (select 1 from crews where code = p_code) then
    return null;
  end if;
  select secret, out_weeks into old_secret, old_out from crew_members where code = p_code and id = p_member;
  is_member := found;
  new_out := coalesce((select jsonb_agg(w) from jsonb_array_elements_text(coalesce(p_out_weeks, '[]'::jsonb)) w where w >= this_monday), '[]'::jsonb);
  if is_member then
    if old_secret <> p_secret then raise exception 'not in this crew' using errcode = '42501'; end if;
    new_out := coalesce((select jsonb_agg(w) from jsonb_array_elements_text(old_out) w where w < this_monday), '[]'::jsonb) || new_out;
    update crew_members set name = p_name, color = p_color, days = p_days, goals = p_goals, out_weeks = new_out,
      recent = p_recent, seen_at = now() where code = p_code and id = p_member;
  else
    if (select count(*) from crew_members where code = p_code) >= 30 then
      raise exception 'This crew is full.' using errcode = '54000';
    end if;
    insert into crew_members (code, id, secret, name, color, days, goals, out_weeks, recent)
      values (p_code, p_member, p_secret, p_name, p_color, p_days, p_goals, new_out, p_recent);
  end if;
  return crew_get(p_code);
end $$;

create or replace function public.crew_rename(p_code text, p_member text, p_secret text, p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform crew_auth(p_code, p_member, p_secret);
  update crews set name = nullif(left(trim(p_name), 40), '') where code = p_code;
end $$;

-- Grace pass: one per calendar month, saves the week that just ended.
create or replace function public.crew_use_grace(p_code text, p_member text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  last_monday text := (crew_this_monday() - 7)::text;
  by_name text;
begin
  perform crew_auth(p_code, p_member, p_secret);
  if exists (select 1 from crews c, jsonb_array_elements(c.grace_weeks) g
             where c.code = p_code and left(g->>'week', 7) = left(last_monday, 7)) then
    raise exception 'The grace pass for this month is already used.' using errcode = '54000';
  end if;
  select name into by_name from crew_members where code = p_code and id = p_member;
  update crews set grace_weeks = grace_weeks || jsonb_build_array(jsonb_build_object('week', last_monday, 'by', by_name))
    where code = p_code;
  return crew_get(p_code);
end $$;

-- Nudge or react (p_on = false takes it back)
create or replace function public.crew_cheer(p_code text, p_member text, p_secret text, p_to text, p_day date, p_emoji text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform crew_auth(p_code, p_member, p_secret);
  if p_day not between current_date - 8 and current_date + 1 then raise exception 'bad day'; end if;
  if p_on then
    insert into crew_cheers (code, from_member, to_member, day, emoji) values (p_code, p_member, p_to, p_day, p_emoji) on conflict do nothing;
  else
    delete from crew_cheers where code = p_code and from_member = p_member and to_member = p_to and day = p_day and emoji = p_emoji;
  end if;
  delete from crew_cheers where code = p_code and day < current_date - 30;
end $$;

-- Leave a crew (the last one out removes it)
create or replace function public.crew_leave(p_code text, p_member text, p_secret text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform crew_auth(p_code, p_member, p_secret);
  delete from crew_members where code = p_code and id = p_member;
  if not exists (select 1 from crew_members where code = p_code) then
    delete from crews where code = p_code;
  end if;
end $$;

-- Only these functions may be called with the public (anon) key.
revoke all on function public.crew_this_monday() from public;
revoke all on function public.crew_auth(text, text, text) from public;
revoke all on function public.crew_get(text) from public;
revoke all on function public.crew_sync(text, text, text, text, text, jsonb, jsonb, jsonb, jsonb, boolean) from public;
revoke all on function public.crew_rename(text, text, text, text) from public;
revoke all on function public.crew_use_grace(text, text, text) from public;
revoke all on function public.crew_cheer(text, text, text, text, date, text, boolean) from public;
revoke all on function public.crew_leave(text, text, text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('grant usage on schema public to %I', r);
      execute format('revoke all on function public.crew_this_monday() from %I', r);
      execute format('revoke all on function public.crew_auth(text, text, text) from %I', r);
      execute format('grant execute on function public.crew_get(text) to %I', r);
      execute format('grant execute on function public.crew_sync(text, text, text, text, text, jsonb, jsonb, jsonb, jsonb, boolean) to %I', r);
      execute format('grant execute on function public.crew_rename(text, text, text, text) to %I', r);
      execute format('grant execute on function public.crew_use_grace(text, text, text) to %I', r);
      execute format('grant execute on function public.crew_cheer(text, text, text, text, date, text, boolean) to %I', r);
      execute format('grant execute on function public.crew_leave(text, text, text) to %I', r);
    end if;
  end loop;
end $$;
-- Done. Send Claude the "Publishable key" from Project Settings > API Keys.
