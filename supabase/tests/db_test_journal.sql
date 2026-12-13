-- ═══════ Journal + practice goals ═══════
select t.as_user(:'G');
select public.save_journal_entry(null, current_date - 2, 'Rough day', 'Could not focus on optics. Try again tomorrow.', 2) as j1 \gset
select public.save_journal_entry(null, current_date, '', 'Solved the whole mechanics set.', null) as j2 \gset
select t.assert((select count(*) from public.list_journal()) = 2, 'journal: entries are saved and listed');
select t.assert((select id from public.list_journal() limit 1) = :'j2', 'journal: newest date first');
select t.assert((select count(*) from public.list_journal(null, null, 'OPTICS')) = 1, 'journal: text search is case-insensitive');
select t.assert((select count(*) from public.list_journal(null, null, '%')) = 0, 'journal: % is not a wildcard');
select t.assert((select count(*) from public.list_journal(current_date - 1, null, null)) = 1, 'journal: date filter');
select public.save_journal_entry(:'j1', current_date - 5, 'Rough day', 'Edited text', 3);
select t.assert((select day from journal_entries where id = :'j1') = current_date - 5 and (select body from journal_entries where id = :'j1') = 'Edited text', 'journal: editing changes the date and text');
select t.fails($$select public.save_journal_entry(null, current_date, '', '   ', null)$$, 'Write something');
select t.fails($$select public.save_journal_entry(null, current_date + 9, '', 'x', null)$$, 'date');
select t.fails($$select public.save_journal_entry(null, current_date, '', 'x', 9)$$, 'Mood');
select t.fails($$select public.save_journal_entry(null, current_date, '', repeat('a', 20001), null)$$, 'Write something');
-- private to its owner
select t.as_user(:'H');
set role authenticated;
select t.assert((select count(*) from journal_entries) = 0 and (select count(*) from public.list_journal()) = 0, 'journal: another student sees nothing');
reset role;
select t.fails($$select public.delete_journal_entry('$$ || :'j2' || $$')$$, 'Entry not found');
select t.fails($$select public.save_journal_entry('$$ || :'j2' || $$', current_date, '', 'Hijack', null)$$, 'Entry not found');
select t.as_user(:'G');
set role authenticated;
select t.fails($$insert into journal_entries(user_id, day, body) values (auth.uid(), current_date, 'x')$$, 'permission denied');
reset role;
select public.delete_journal_entry(:'j2');
select t.assert((select count(*) from public.list_journal()) = 1, 'journal: delete');

-- practice goals
select public.create_exam('Physics final', 'Physics', now() + interval '30 days', null, 'private', '{}') as px \gset
select public.set_target_practice(:'px', '{"mocks":6,"papers":10,"cards":80}');
select t.assert((select practice->>'mocks' from target_settings where exam_id = :'px') = '6' and (select practice->>'cards' from target_settings where exam_id = :'px') = '80', 'goals: practice goals saved');
select public.set_target_goal(:'px', '[{"grade":"A","min":80},{"grade":"B","min":0}]', 'A');
select t.assert((select practice->>'papers' from target_settings where exam_id = :'px') = '10', 'goals: setting the grade target keeps the practice goals');
select public.set_target_practice(:'px', '{"mocks":null}');
select t.assert((select practice = '{}'::jsonb from target_settings where exam_id = :'px'), 'goals: clearing a goal removes it');
select t.fails($$select public.set_target_practice('$$ || :'px' || $$', '{"mocks":2.5}')$$, 'whole numbers');
select t.fails($$select public.set_target_practice('$$ || :'px' || $$', '{"cards":150}')$$, 'percentage');
select t.fails($$select public.set_target_practice('$$ || :'px' || $$', '{"mocks":500}')$$, 'between 0 and 200');
select t.fails($$select public.set_target_practice('$$ || :'px' || $$', '{"hax":1}')$$, 'Unknown goal');
select t.as_user(:'H');
select t.fails($$select public.set_target_practice('$$ || :'px' || $$', '{"mocks":1}')$$, 'Exam not found');
select t.as_user(:'G');
select public.delete_exam(:'px');

-- flashcard outline (chapter → topic)
select t.as_user(:'G');
select public.import_deck('Outline deck', 'Physics', '{}', '[{"id":"o1","q":"q","a":"a","topic":"Friction","chapter":"Laws of Motion"},{"id":"o2","q":"q","a":"a","topic":"Friction","chapter":"Laws of Motion"},{"id":"o3","q":"q","a":"a","topic":"Impulse","chapter":"Laws of Motion"},{"id":"o4","q":"q","a":"a","topic":"","chapter":"Gravitation"}]');
select t.assert((select sum(n) from public.flash_outline() where chapter = 'Laws of Motion') = 3 and (select count(*) from public.flash_outline() where chapter = 'Laws of Motion') = 2, 'outline: topics are grouped under their chapter');
select t.assert((select topic from public.flash_outline() where chapter = 'Gravitation') = '(general)' and (select fresh from public.flash_outline() where chapter = 'Gravitation') = 1, 'outline: untitled topics are (general), new cards counted');
select t.as_user(:'H');
select t.assert((select count(*) from public.flash_outline()) = 0, 'outline: another student sees nothing');
