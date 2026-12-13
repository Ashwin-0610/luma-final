-- 0016: the student's flashcards as a chapter → topic outline with counts (for sorting and filtering by chapter).
create function public.flash_outline(p_deck uuid default null)
returns table(chapter text, topic text, n int, fresh int, due int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare u uuid := app_private.uid(); today date := (now() at time zone (select timezone from profiles where id = u))::date;
begin
  return query
    select c.chapter, coalesce(nullif(c.topic, ''), '(general)'), count(*)::int, (count(*) filter (where c.last_review is null))::int,
           (count(*) filter (where c.last_review is not null and c.last_review + c.interval <= today))::int
      from cards c where c.user_id = u and (p_deck is null or c.deck_id = p_deck) group by 1, 2;
end $$;

-- ───────────── Privileges (same pattern as before) ─────────────
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke all on all functions in schema app_private from public, anon, authenticated;
grant execute on function app_private.is_group_member(uuid), app_private.is_room_member(uuid), app_private.shares_circle(uuid) to authenticated;
