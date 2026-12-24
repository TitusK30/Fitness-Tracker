-- =============================================================================
--  Fitness Tracker · Push notifications · Supabase setup ("Fitness Tracker" project only)
--  Already run by Claude on 2026-12-24. Safe to run again.
--
--  Who does what:
--  * The phone works out its own reminders (streak math stays in streaks.js) and sends a short list:
--    [{ key, at, title, body }]. It sends a new list whenever something changes.
--  * The database adds the crew ones (cheers, crewmates who worked out) and says what is due.
--  * Every minute pg_cron looks. Only when something is due does it call the send-push function, which delivers it.
--  * No keys in this file. The private push key and the cron password are made on the server and stay in Supabase Vault.
-- =============================================================================

create table if not exists public.push_phones (
  id            text primary key check (char_length(id) between 16 and 40),        -- made by the phone
  secret        text not null check (char_length(secret) between 24 and 64),       -- proves it is that phone
  -- only the real push services, so nobody can make the server call some other site
  endpoint      text not null check (char_length(endpoint) <= 1000 and
                  endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  p256dh        text not null check (char_length(p256dh) <= 200),
  auth          text not null check (char_length(auth) <= 100),
  time_zone     text not null default 'America/Chicago',
  member_id     text,                                                              -- who I am in my crews, if any
  member_secret text,
  wants_cheers  boolean not null default false,
  wants_crew_workouts boolean not null default false,
  upcoming      jsonb not null default '[]'::jsonb check (jsonb_typeof(upcoming) = 'array' and pg_column_size(upcoming) <= 20000),
  sent_keys     text[] not null default '{}',                                      -- so nothing is ever sent twice
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.push_phones enable row level security; -- no policies: only the functions below touch it
revoke all on public.push_phones from public, anon, authenticated;

-- When a cheer was sent, so an old one is never pushed.
alter table public.crew_cheers add column if not exists created_at timestamptz not null default now();

-- ---------- what the app calls ----------

create or replace function public.push_save(p_id text, p_secret text, p_endpoint text, p_p256dh text, p_auth text, p_time_zone text,
  p_member text, p_member_secret text, p_wants_cheers boolean, p_wants_crew_workouts boolean, p_upcoming jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pg_timezone_names where name = p_time_zone) then p_time_zone := 'America/Chicago'; end if;
  perform (u->>'at')::timestamptz from jsonb_array_elements(p_upcoming) u; -- a broken time fails here, so it can't stop push_due for everyone
  insert into push_phones (id, secret, endpoint, p256dh, auth, time_zone, member_id, member_secret, wants_cheers, wants_crew_workouts, upcoming)
  values (p_id, p_secret, p_endpoint, p_p256dh, p_auth, p_time_zone, p_member, p_member_secret, p_wants_cheers, p_wants_crew_workouts, p_upcoming)
  on conflict (id) do update set
    endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, time_zone = excluded.time_zone,
    member_id = excluded.member_id, member_secret = excluded.member_secret, wants_cheers = excluded.wants_cheers,
    wants_crew_workouts = excluded.wants_crew_workouts, upcoming = excluded.upcoming, updated_at = now()
  where push_phones.secret = p_secret;
  if not found then raise exception 'not this phone' using errcode = '42501'; end if;
end $$;

create or replace function public.push_remove(p_id text, p_secret text)
returns void language sql security definer set search_path = public as $$
  delete from push_phones where id = p_id and secret = p_secret;
$$;

-- ---------- what the send-push function calls ----------

-- Everything that should go out now. Anything more than 2 hours late is dropped.
create or replace function public.push_due()
returns table (phone_id text, endpoint text, p256dh text, auth text, keys text[], tag text, title text, body text)
language sql stable security definer set search_path = public as $$
  with phones as (
    select p.*, extract(hour from now() at time zone p.time_zone) between 7 and 21 as is_daytime  -- crew news waits for morning
    from push_phones p
  ),
  my_crews as (
    select p.id as phone_id, m.code, m.id as member_id, p.created_at, p.sent_keys, p.wants_cheers, p.wants_crew_workouts
    from phones p join crew_members m on m.id = p.member_id and m.secret = p.member_secret
    where p.is_daytime
  ),
  due as (
    -- 1. the phone's own reminders
    select p.id as phone_id, array[u->>'key'] as keys, split_part(u->>'key', ':', 1) as tag, u->>'title' as title, u->>'body' as body
    from phones p, jsonb_array_elements(p.upcoming) u
    where (u->>'at')::timestamptz between now() - interval '2 hours' and now() and not (u->>'key') = any (p.sent_keys)
    union all
    -- 2. cheers and nudges, one per friend
    select c.phone_id, array_agg(distinct c.key), 'cheer-' || c.from_member,
      case when bool_or(c.emoji = '👊') then c.name || ' nudged you 👊' else c.name || ' cheered you on ' || min(c.emoji) end, 'Tap to open the app.'
    from (
      select mine.phone_id, x.from_member, friend.name, x.emoji, concat_ws(':', 'cheer', x.code, x.from_member, x.day, x.emoji) as key, mine.sent_keys
      from my_crews mine
      join crew_cheers x on x.code = mine.code and x.to_member = mine.member_id and x.from_member <> mine.member_id
      join crew_members friend on friend.code = x.code and friend.id = x.from_member
      where mine.wants_cheers and x.created_at > greatest(mine.created_at, now() - interval '12 hours')
    ) c where not c.key = any (c.sent_keys) group by c.phone_id, c.from_member, c.name
    union all
    -- 3. crewmates who worked out today, together in one
    select w.phone_id, array_agg(w.key), 'crew-workout', string_agg(w.name, ', ' order by w.name) || ' worked out today', 'Send a cheer from the Crew tab.'
    from (
      select distinct on (mine.phone_id, friend.id) mine.phone_id, friend.name, concat_ws(':', 'workout', friend.id, today.day) as key, mine.sent_keys
      from my_crews mine
      join crew_members friend on friend.code = mine.code and friend.id <> mine.member_id
      cross join (select (now() at time zone 'America/Chicago')::date::text as day) today
      where mine.wants_crew_workouts and friend.days ? today.day
    ) w where not w.key = any (w.sent_keys) group by w.phone_id
  )
  select p.id, p.endpoint, p.p256dh, p.auth, due.keys, due.tag, left(due.title, 120), left(due.body, 300)
  from due join phones p on p.id = due.phone_id;
$$;

-- After a send: remember it, or forget the phone when it is gone (app deleted, notifications turned off).
create or replace function public.push_finish(p_id text, p_keys text[], p_is_gone boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_is_gone then delete from push_phones where id = p_id;
  else update push_phones set sent_keys = (sent_keys || p_keys)[greatest(1, cardinality(sent_keys) + cardinality(p_keys) - 299):] where id = p_id;
  end if;
end $$;

-- One phone, for the "Send a test" button.
create or replace function public.push_find_phone(p_id text, p_secret text)
returns table (endpoint text, p256dh text, auth text) language sql stable security definer set search_path = public as $$
  select endpoint, p256dh, auth from push_phones where id = p_id and secret = p_secret;
$$;

-- The keys, kept in Vault: { push_public_key, push_private_key, push_cron_password }
create or replace function public.push_read_keys()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb) from vault.decrypted_secrets
  where name in ('push_public_key', 'push_private_key', 'push_cron_password');
$$;

-- The send-push function makes the key pair itself the first time it runs. Never replaces one that is there.
create or replace function public.push_store_key_pair(p_public text, p_private text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from vault.secrets where name = 'push_public_key') then return; end if;
  perform vault.create_secret(p_public, 'push_public_key');
  perform vault.create_secret(p_private, 'push_private_key');
end $$;

-- ---------- who may call what ----------
revoke all on function public.push_save(text, text, text, text, text, text, text, text, boolean, boolean, jsonb) from public;
revoke all on function public.push_remove(text, text) from public;
grant execute on function public.push_save(text, text, text, text, text, text, text, text, boolean, boolean, jsonb) to anon, authenticated;
grant execute on function public.push_remove(text, text) to anon, authenticated;

revoke all on function public.push_due() from public, anon, authenticated;
revoke all on function public.push_finish(text, text[], boolean) from public, anon, authenticated;
revoke all on function public.push_find_phone(text, text) from public, anon, authenticated;
revoke all on function public.push_read_keys() from public, anon, authenticated;
revoke all on function public.push_store_key_pair(text, text) from public, anon, authenticated;
grant usage on schema public to service_role;
grant execute on function public.push_due(), public.push_finish(text, text[], boolean), public.push_find_phone(text, text),
  public.push_read_keys(), public.push_store_key_pair(text, text) to service_role;
