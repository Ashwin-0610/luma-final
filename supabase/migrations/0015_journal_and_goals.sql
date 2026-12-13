-- 0015: a private, date-tagged study journal (separate from the planner) + practice goals per exam (mocks, past papers, flashcard level).

-- ───────────── Journal ─────────────
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  title text not null default '' check (char_length(title) <= 120),
  body text not null check (char_length(body) between 1 and 20000),
  mood smallint check (mood between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journal_entries_user_day on public.journal_entries (user_id, day desc, created_at desc);
alter table public.journal_entries enable row level security;
create policy journal_entries_own on public.journal_entries for select to authenticated using (user_id = auth.uid());

create function public.save_journal_entry(p_id uuid, p_day date, p_title text, p_body text, p_mood int) returns uuid language plpgsql security definer set search_path = public as $$
declare u uuid := app_private.uid(); rid uuid;
begin
  if u is null then raise exception 'Not signed in'; end if;
  if p_day is null or p_day > current_date + 1 or p_day < current_date - 3650 then raise exception 'Choose a date for this entry'; end if;
  if nullif(btrim(coalesce(p_body, '')), '') is null or char_length(p_body) > 20000 then raise exception 'Write something (up to 20,000 characters)'; end if;
  if char_length(coalesce(p_title, '')) > 120 then raise exception 'The title can be up to 120 characters'; end if;
  if p_mood is not null and p_mood not between 1 and 5 then raise exception 'Mood is 1 to 5'; end if;
  if p_id is null then
    if (select count(*) from journal_entries where user_id = u) >= 5000 then raise exception 'You can keep at most 5,000 journal entries'; end if;
    insert into journal_entries(user_id, day, title, body, mood) values (u, p_day, btrim(coalesce(p_title, '')), p_body, p_mood) returning id into rid;
  else
    update journal_entries set day = p_day, title = btrim(coalesce(p_title, '')), body = p_body, mood = p_mood, updated_at = now() where id = p_id and user_id = u returning id into rid;
    if rid is null then raise exception 'Entry not found'; end if;
  end if;
  return rid;
end $$;

create function public.delete_journal_entry(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from journal_entries where id = p_id and user_id = app_private.uid(); if not found then raise exception 'Entry not found'; end if; end $$;

-- Newest first. All three filters are optional; the text search is a plain, case-insensitive match (no wildcards).
create function public.list_journal(p_from date default null, p_to date default null, p_q text default null, p_limit int default 100)
returns table (id uuid, day date, title text, body text, mood smallint, updated_at timestamptz) language sql stable security definer set search_path = public as $$
  select j.id, j.day, j.title, j.body, j.mood, j.updated_at from journal_entries j
  where j.user_id = app_private.uid() and (p_from is null or j.day >= p_from) and (p_to is null or j.day <= p_to)
    and (nullif(btrim(coalesce(p_q, '')), '') is null or position(lower(btrim(p_q)) in lower(j.title || ' ' || j.body)) > 0)
  order by j.day desc, j.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)
$$;

-- ───────────── Practice goals per exam ─────────────
-- { "mocks": 6, "papers": 10, "cards": 80 }: full mocks and past papers to complete before the exam, and the flashcard level (% of the exam's topic cards that are solid) to reach.
alter table public.target_settings add column practice jsonb not null default '{}' check (jsonb_typeof(practice) = 'object');

create function public.set_target_practice(p_exam uuid, p_goals jsonb) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := app_private.target_exam(p_exam); k text; clean jsonb := '{}';
begin
  if jsonb_typeof(p_goals) <> 'object' then raise exception 'Goals must be an object'; end if;
  for k in select jsonb_object_keys(p_goals) loop
    if k not in ('mocks', 'papers', 'cards') then raise exception 'Unknown goal'; end if;
    if p_goals->k is null or jsonb_typeof(p_goals->k) = 'null' then continue; end if;
    if jsonb_typeof(p_goals->k) <> 'number' or (p_goals->>k)::numeric <> floor((p_goals->>k)::numeric) then raise exception 'Goals are whole numbers'; end if;
    if k = 'cards' and (p_goals->>k)::numeric not between 1 and 100 then raise exception 'The flashcard level is a percentage from 1 to 100'; end if;
    if k <> 'cards' and (p_goals->>k)::numeric not between 0 and 200 then raise exception 'Choose between 0 and 200'; end if;
    clean := clean || jsonb_build_object(k, (p_goals->>k)::int);
  end loop;
  insert into target_settings(user_id, exam_id, practice) values (u, p_exam, clean)
  on conflict (user_id, exam_id) do update set practice = excluded.practice, updated_at = now();
end $$;

-- ───────────── Privileges (same pattern as before) ─────────────
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke all on all functions in schema app_private from public, anon, authenticated;
grant execute on function app_private.is_group_member(uuid), app_private.is_room_member(uuid), app_private.shares_circle(uuid) to authenticated;
