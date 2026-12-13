-- ═══════ Flashcard chapter filter + Targets ═══════
select t.as_user(:'G');
select public.import_deck('Chap deck', 'Maths', '{}', '[{"id":"a1","q":"q","a":"a","topic":"T1","chapter":"Algebra"},{"id":"a2","q":"q","a":"a","topic":"T2","chapter":"Geometry"},{"id":"a3","q":"q","a":"a","topic":"T1","chapter":"Algebra"}]');
select t.assert((select count(*) from public.review_cards(null, null, 'Algebra')) = 2, 'targets: cards can be reviewed by chapter tag');
select t.assert((select count(*) from public.review_cards(null, 'T1', 'Geometry')) = 0, 'targets: topic and chapter filters combine');
select t.assert((select count(*) from public.review_cards()) = 3, 'targets: no filter returns everything');

select public.create_exam('Maths final', 'Maths', now() + interval '30 days', null, 'private', '{}') as tx \gset
select public.save_target_topics(:'tx', '[{"name":"Algebra","weight":60},{"name":"Geometry","weight":40}]');
select t.assert((select count(*) from target_topics where exam_id = :'tx') = 2, 'targets: topics saved');
select public.save_target_result(:'tx', null, 'Unit test 1', current_date - 3, 'school_test', '[{"topic":"Algebra","label":"Q1","scored":6,"max":8},{"topic":"geometry","scored":4,"max":10},{"topic":"Calculus","scored":1,"max":5}]') as r1 \gset
select t.assert((select count(*) from target_topics where exam_id = :'tx') = 3, 'targets: an unknown topic name creates the topic');
select t.assert((select count(*) from target_topics where exam_id = :'tx' and lower(name) = 'geometry') = 1, 'targets: topic names match regardless of case');
select t.assert((select count(*) from target_items where result_id = :'r1') = 3, 'targets: all marks saved');
select public.save_target_result(:'tx', :'r1', 'Unit test 1 (fixed)', current_date - 3, 'mock', '[{"topic":null,"scored":11,"max":23}]');
select t.assert((select count(*) from target_items where result_id = :'r1') = 1 and (select name from target_results where id = :'r1') = 'Unit test 1 (fixed)', 'targets: editing replaces the marks (whole-paper row has no topic)');
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', null, 'Bad', current_date, 'quiz', '[{"topic":"Algebra","scored":9,"max":8}]')$$, 'between 0 and the marks');
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', null, 'Bad', current_date + 9, 'quiz', '[{"scored":1,"max":2}]')$$, 'date');
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', null, 'Bad', current_date, 'cheating', '[{"scored":1,"max":2}]')$$, 'Unknown kind');
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', null, '', current_date, 'quiz', '[{"scored":1,"max":2}]')$$, 'name');
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', null, 'Bad', current_date, 'quiz', '[]')$$, 'between 1 and 100');
select t.fails($$select public.save_target_topics('$$ || :'tx' || $$', '[{"name":"A"},{"name":"a"}]')$$, 'same name');
select t.fails($$select public.save_target_topics('$$ || :'tx' || $$', '[{"name":"A","weight":150}]')$$, 'between 0 and 100');
select public.set_target_goal(:'tx', '[{"grade":"A","min":80},{"grade":"B","min":70},{"grade":"C","min":0}]', 'A');
select t.assert((select target_grade from target_settings where exam_id = :'tx') = 'A', 'targets: goal saved');
select t.fails($$select public.set_target_goal('$$ || :'tx' || $$', '[{"grade":"A","min":80},{"grade":"B","min":85}]', 'A')$$, 'highest to lowest');
select t.fails($$select public.set_target_goal('$$ || :'tx' || $$', '[{"grade":"A","min":80}]', 'Z')$$, 'not on the scale');

-- privacy: another student cannot see, edit or use these
select t.as_user(:'H');
set role authenticated; select t.assert((select count(*) from target_results) = 0 and (select count(*) from target_items) = 0 and (select count(*) from target_topics) = 0, 'targets: results are private to their owner'); reset role;
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', null, 'Sneaky', current_date, 'quiz', '[{"scored":1,"max":2}]')$$, 'Exam not found');
select t.fails($$select public.save_target_topics('$$ || :'tx' || $$', '[{"name":"x"}]')$$, 'Exam not found');
select t.fails($$select public.delete_target_result('$$ || :'r1' || $$')$$, 'Result not found');
select t.fails($$select public.save_target_result('$$ || :'tx' || $$', '$$ || :'r1' || $$', 'Hijack', current_date, 'quiz', '[{"scored":1,"max":2}]')$$, 'Exam not found');
select t.as_user(:'G');
set role authenticated;
select t.fails($$insert into target_results(user_id, exam_id, name, taken_on) values (auth.uid(), gen_random_uuid(), 'x', current_date)$$, 'permission denied');
reset role;
-- removing a topic keeps its marks (they become "not sorted")
select public.save_target_topics(:'tx', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'weight', weight)) from target_topics where exam_id = :'tx' and name <> 'Calculus'));
select t.assert((select count(*) from target_topics where exam_id = :'tx') = 2, 'targets: topics left out of the list are removed');
select public.delete_target_result(:'r1');
select t.assert((select count(*) from target_items where result_id = :'r1') = 0, 'targets: deleting a result deletes its marks');
-- deleting the exam removes everything
select public.delete_exam(:'tx');
select t.assert((select count(*) from target_topics where exam_id = :'tx') = 0 and (select count(*) from target_settings where exam_id = :'tx') = 0, 'targets: deleting the exam removes its targets');
