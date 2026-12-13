-- Luma — flashcard chapter filter, and the Targets suite (test results sorted by topic → weak points + forecast grades, tied to an exam).
-- Same pattern as the rest of the app: clients can only SELECT their own rows (RLS); every write is a validated SECURITY DEFINER function.

-- ───────────── Flashcards: review by chapter tag ─────────────
drop function if exists public.review_cards(uuid, text);
create function public.review_cards(p_deck uuid default null, p_topic text default null, p_chapter text default null)
returns table(id uuid, deck_id uuid, card_id text, q text, a text, topic text, chapter text, image_q text, image_a text, "interval" int, reps int, ease numeric, last_review date)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare u uuid := app_private.uid(); today date := (now() at time zone (select timezone from profiles where id = u))::date;
begin
  return query
  (select c.id, c.deck_id, c.card_id, c.q, c.a, c.topic, c.chapter, c.image_q, c.image_a, c.interval, c.reps, c.ease, c.last_review from cards c
    where c.user_id = u and c.last_review is not null and c.last_review + c.interval <= today and (p_deck is null or c.deck_id = p_deck)
      and (p_topic is null or coalesce(nullif(c.topic, ''), '(general)') = p_topic) and (p_chapter is null or c.chapter = p_chapter)
    order by c.last_review + c.interval limit 3000)
  union all
  (select c.id, c.deck_id, c.card_id, c.q, c.a, c.topic, c.chapter, c.image_q, c.image_a, c.interval, c.reps, c.ease, c.last_review from cards c
    where c.user_id = u and c.last_review is null and (p_deck is null or c.deck_id = p_deck)
      and (p_topic is null or coalesce(nullif(c.topic, ''), '(general)') = p_topic) and (p_chapter is null or c.chapter = p_chapter)
    order by c.deck_id, c.card_id limit 500);
end $$;

-- ───────────── Targets ─────────────
-- Settings per exam: the grade boundaries the student's school uses, and the grade they are aiming for.
create table public.target_settings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  scale jsonb not null default '[]' check (jsonb_typeof(scale) = 'array' and jsonb_array_length(scale) <= 15),
  target_grade text check (target_grade is null or char_length(target_grade) between 1 and 8),
  updated_at timestamptz not null default now(),
  primary key (user_id, exam_id)
);
-- The exam's topics (the categories test marks get sorted into). weight = share of the exam in %, or null = "all topics count equally".
create table public.target_topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  weight numeric(5, 2) check (weight is null or (weight > 0 and weight <= 100)),
  created_at timestamptz not null default now()
);
create unique index target_topics_name_idx on public.target_topics (user_id, exam_id, lower(name));
create table public.target_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  taken_on date not null,
  kind text not null default 'school_test' check (kind in ('school_test', 'mock', 'past_paper', 'quiz', 'homework', 'other')),
  created_at timestamptz not null default now()
);
create index target_results_idx on public.target_results (user_id, exam_id, taken_on);
create table public.target_items (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references public.target_results(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid references public.target_topics(id) on delete set null,   -- null = whole paper / not sorted yet
  label text not null default '' check (char_length(label) <= 80),
  scored numeric(8, 2) not null check (scored >= 0),
  max numeric(8, 2) not null check (max > 0 and max <= 1000),
  check (scored <= max)
);
create index target_items_result_idx on public.target_items (result_id);
alter table public.target_settings enable row level security; alter table public.target_topics enable row level security;
alter table public.target_results enable row level security; alter table public.target_items enable row level security;
create policy target_settings_own on public.target_settings for select to authenticated using (user_id = auth.uid());
create policy target_topics_own on public.target_topics for select to authenticated using (user_id = auth.uid());
create policy target_results_own on public.target_results for select to authenticated using (user_id = auth.uid());
create policy target_items_own on public.target_items for select to authenticated using (user_id = auth.uid());

create function app_private.target_exam(p_exam uuid) returns uuid language plpgsql stable security definer set search_path = public as $$
declare u uuid := app_private.uid();
begin if not app_private.can_view_exam(p_exam, u) then raise exception 'Exam not found'; end if; return u; end $$;

-- Grade boundaries and the target grade.
create function public.set_target_goal(p_exam uuid, p_scale jsonb, p_grade text) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := app_private.target_exam(p_exam); prev numeric := 101; e jsonb;
begin
  if jsonb_typeof(p_scale) <> 'array' or jsonb_array_length(p_scale) > 15 then raise exception 'A grade scale has at most 15 grades'; end if;
  for e in select * from jsonb_array_elements(p_scale) loop
    if jsonb_typeof(e->'grade') <> 'string' or char_length(e->>'grade') not between 1 and 8 or jsonb_typeof(e->'min') <> 'number' or (e->>'min')::numeric not between 0 and 100 then raise exception 'Each grade needs a short name and a minimum percentage between 0 and 100'; end if;
    if (e->>'min')::numeric >= prev then raise exception 'List grades from highest to lowest, each with a lower percentage'; end if; prev := (e->>'min')::numeric;
  end loop;
  if p_grade is not null and jsonb_array_length(p_scale) > 0 and not exists (select 1 from jsonb_array_elements(p_scale) x where x->>'grade' = p_grade) then raise exception 'The target grade is not on the scale'; end if;
  insert into target_settings(user_id, exam_id, scale, target_grade) values (u, p_exam, p_scale, nullif(btrim(p_grade), ''))
  on conflict (user_id, exam_id) do update set scale = excluded.scale, target_grade = excluded.target_grade, updated_at = now();
end $$;

-- Replace the exam's topic list. Entries with an id are renamed/re-weighted; entries without one are new; topics left out are removed (their marks become "not sorted").
create function public.save_target_topics(p_exam uuid, p_topics jsonb) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := app_private.target_exam(p_exam); e jsonb; keep uuid[] := '{}'; tid uuid; nm text; w numeric;
begin
  if jsonb_typeof(p_topics) <> 'array' or jsonb_array_length(p_topics) > 60 then raise exception 'An exam can have at most 60 topics'; end if;
  if (select count(distinct lower(btrim(coalesce(x->>'name', '')))) from jsonb_array_elements(p_topics) x) <> jsonb_array_length(p_topics) then raise exception 'Two topics have the same name'; end if;
  for e in select * from jsonb_array_elements(p_topics) loop
    nm := btrim(coalesce(e->>'name', '')); if nm = '' or char_length(nm) > 60 then raise exception 'Topic names must be 1 to 60 characters'; end if;
    w := case when e->'weight' is null or jsonb_typeof(e->'weight') = 'null' then null else (e->>'weight')::numeric end;
    if w is not null and (w <= 0 or w > 100) then raise exception 'A topic''s share of the exam must be between 0 and 100'; end if;
    tid := nullif(e->>'id', '')::uuid;
    if tid is not null then
      update target_topics set name = nm, weight = w where id = tid and user_id = u and exam_id = p_exam; if not found then raise exception 'Topic not found'; end if;
    else
      insert into target_topics(user_id, exam_id, name, weight) values (u, p_exam, nm, w)
      on conflict (user_id, exam_id, (lower(name))) do update set weight = excluded.weight returning id into tid;
    end if;
    keep := keep || tid;
  end loop;
  delete from target_topics where user_id = u and exam_id = p_exam and not (id = any(keep));
exception when unique_violation then raise exception 'Two topics have the same name';
end $$;

-- Create or replace one result. Items name their topic as text; unknown names become new topics automatically. A null/empty topic = whole paper.
create function public.save_target_result(p_exam uuid, p_id uuid, p_name text, p_date date, p_kind text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid := app_private.target_exam(p_exam); rid uuid; e jsonb; nm text; tid uuid; today date := (now() at time zone (select timezone from profiles where id = u))::date;
begin
  if nullif(btrim(p_name), '') is null or char_length(btrim(p_name)) > 80 then raise exception 'Give the test a name (up to 80 characters)'; end if;
  if p_date is null or p_date > today + 1 or p_date < today - 1100 then raise exception 'Choose the date the test was taken'; end if;
  if p_kind not in ('school_test', 'mock', 'past_paper', 'quiz', 'homework', 'other') then raise exception 'Unknown kind of test'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Add between 1 and 100 marks'; end if;
  if p_id is null then
    if (select count(*) from target_results where user_id = u and exam_id = p_exam) >= 300 then raise exception 'You can keep at most 300 results per exam'; end if;
    insert into target_results(user_id, exam_id, name, taken_on, kind) values (u, p_exam, btrim(p_name), p_date, p_kind) returning id into rid;
  else
    update target_results set name = btrim(p_name), taken_on = p_date, kind = p_kind where id = p_id and user_id = u and exam_id = p_exam returning id into rid;
    if rid is null then raise exception 'Result not found'; end if; delete from target_items where result_id = rid;
  end if;
  for e in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(e->'scored') <> 'number' or jsonb_typeof(e->'max') <> 'number' then raise exception 'Every row needs marks scored and marks available'; end if;
    if (e->>'max')::numeric <= 0 or (e->>'max')::numeric > 1000 or (e->>'scored')::numeric < 0 or (e->>'scored')::numeric > (e->>'max')::numeric then raise exception 'Marks scored must be between 0 and the marks available'; end if;
    nm := btrim(coalesce(e->>'topic', '')); tid := null;
    if nm <> '' then
      if char_length(nm) > 60 then raise exception 'Topic names must be 1 to 60 characters'; end if;
      select id into tid from target_topics where user_id = u and exam_id = p_exam and lower(name) = lower(nm);
      if tid is null then
        if (select count(*) from target_topics where user_id = u and exam_id = p_exam) >= 60 then raise exception 'An exam can have at most 60 topics'; end if;
        insert into target_topics(user_id, exam_id, name) values (u, p_exam, nm) returning id into tid;
      end if;
    end if;
    insert into target_items(result_id, user_id, topic_id, label, scored, max) values (rid, u, tid, left(btrim(coalesce(e->>'label', '')), 80), (e->>'scored')::numeric, (e->>'max')::numeric);
  end loop;
  return rid;
end $$;

create function public.delete_target_result(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from target_results where id = p_id and user_id = app_private.uid(); if not found then raise exception 'Result not found'; end if; end $$;

-- ───────────── Privileges (same pattern as 0003/0008/0012/0013) ─────────────
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke all on all functions in schema app_private from public, anon, authenticated;
grant execute on function app_private.is_group_member(uuid), app_private.is_room_member(uuid), app_private.shares_circle(uuid) to authenticated;
