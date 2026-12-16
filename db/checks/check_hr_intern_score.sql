-- check hr_intern_score (16 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too)
-- Run AFTER the migration 20261216210000_hr_intern_score.sql (or in the same batch, after it).
-- Real accounts only inside the block: the hr_admin, a mentor teacher, another teacher, two teachers borrowed as student teachers.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_adm_people uuid; v_mentor uuid; v_people uuid; v_other uuid;
  v_stu uuid; v_semail text; v_stu2 uuid; v_s2email text;
  v_a uuid; v_b uuid; v_c uuid; v_today date := private.hr_bkk_today(); n int; s jsonb;
  w date[] := '{}'; d date; v_sat date; v_d1 uuid; v_d2 uuid; v_e1 uuid; v_e2 uuid; v_e3 uuid; v_ids uuid[] := '{}'; v_x uuid; i int;
  fm1 text; fo text; fb text; fnone text; fa2 text; fm2 text; s4 jsonb := '{"trait":4,"know":4,"teach":4,"assess":4,"manage":4}';
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select id into v_other from public.profiles where role = 'teacher' and id <> v_mentor
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = profiles.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles where role = 'teacher' and id not in (v_mentor, v_other)
    and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  select id, email into v_stu2, v_s2email from public.profiles where role = 'teacher' and id not in (v_mentor, v_other, v_stu)
    and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  update public.profiles set role = 'pending' where id in (v_stu, v_stu2);
  select id into v_adm_people from public.hr_people where user_id = v_adm limit 1;
  if v_adm_people is null then
    insert into public.hr_people (user_id, first_name, last_name) values (v_adm, 'ทดสอบ', 'แอดมิน') returning id into v_adm_people;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'คะแนน', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 60, 'end_date', v_today + 60));
  v_b := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'พี่เลี้ยงคือแอดมิน', 'email', 'b-score-check@example.invalid',
    'mentor_id', v_adm_people, 'start_date', v_today - 100, 'end_date', v_today + 60));
  v_c := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ไม่มีวัน', 'email', v_s2email, 'mentor_id', v_people,
    'start_date', v_today - 3, 'end_date', v_today + 10));
  reset role;

  -- fixtures (table owner): past workdays that are not holidays, a Saturday, files
  for d in select g::date from generate_series((v_today - 30)::timestamp, (v_today - 1)::timestamp, interval '1 day') g order by 1 desc loop
    if extract(isodow from d) < 6 and not exists (select 1 from public.hr_holidays h where h.day = d) and coalesce(array_length(w, 1), 0) < 9 then w := w || d; end if;
    if extract(isodow from d) = 6 and v_sat is null then v_sat := d; end if;
  end loop;
  insert into public.hr_holidays (day, name, by_name) values (w[8], 'วันหยุดทดสอบ', 'check');
  insert into public.hr_intern_days (intern_id, day, in_at, out_at, status, ok_at, ok_name) values
    (v_a, w[1], now(), now(), 'present', now(), 'check'), (v_a, w[2], now(), now(), 'present', now(), 'check'),
    (v_a, w[8], now(), now(), 'present', now(), 'check'), (v_a, v_sat, now(), now(), 'present', now(), 'check');
  insert into public.hr_intern_days (intern_id, day, in_at, status, ok_at, ok_name) values
    (v_a, w[3], now(), 'present', now(), 'check'), (v_a, w[4], now(), 'late', now(), 'check');
  insert into public.hr_intern_days (intern_id, day, status, ok_at, ok_name) values
    (v_a, w[5], 'leave', now(), 'check'), (v_a, w[6], 'absent', now(), 'check');
  insert into public.hr_intern_days (intern_id, day, in_at) values (v_a, w[7], now());
  fm1 := v_a || '/eval-1765790000101.jpg'; fo := v_a || '/eval-1765790000103.jpg'; fb := v_b || '/eval-1765790000104.jpg';
  fnone := v_a || '/eval-1765790000199.jpg'; fa2 := v_a || '/eval-1765790000105.jpg'; fm2 := v_a || '/eval-1765790000106.jpg';
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', fo, v_other::text), ('hr-intern', fb, v_mentor::text),
    ('hr-intern', fa2, v_mentor::text), ('hr-intern', fm2, v_mentor::text);

  -- 1 storage: the mentor may upload an eval photo into the own mentee's folder; the student teacher, another teacher and a foreign folder are refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', fm1, v_mentor::text);
    ok := ok + 1; r := r || E'\nPASS 1 the mentor uploads an evaluation photo into the mentee folder';
  exception when others then bad := bad + 1; r := r || E'\nFAIL 1 mentor upload refused: ' || sqlerrm; end;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_b || '/eval-1765790000107.jpg', v_mentor::text);
    bad := bad + 1; r := r || E'\nFAIL 2 mentor uploaded into a folder of another mentor''s student';
  exception when others then ok := ok + 1; r := r || E'\nPASS 2 an eval photo in a folder the mentor does not mentor is refused'; end;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_a || '/eval-176579000.jpg', v_mentor::text);
    bad := bad + 1; r := r || E'\nFAIL 2b bad file name accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 2b a wrong file name is refused'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_a || '/eval-1765790000108.jpg', v_stu::text);
    bad := bad + 1; r := r || E'\nFAIL 3 the student teacher uploaded an evaluation photo';
  exception when others then ok := ok + 1; r := r || E'\nPASS 3 the student teacher cannot upload an evaluation photo (own folder either)'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_a || '/eval-1765790000109.jpg', v_other::text);
    bad := bad + 1; r := r || E'\nFAIL 4 another teacher uploaded an evaluation photo';
  exception when others then ok := ok + 1; r := r || E'\nPASS 4 another teacher cannot upload an evaluation photo'; end;
  reset role;

  -- 5 deductions: another teacher refused; student refused; mentor ok (3); bad points / reason refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_deduct(v_a, 1, 'ทดสอบ'); bad := bad + 1; r := r || E'\nFAIL 5 another teacher deducted';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 5 a teacher who is not the mentor cannot deduct'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_deduct(v_a, 1, 'ทดสอบ'); bad := bad + 1; r := r || E'\nFAIL 6 the student teacher deducted';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 6 the student teacher cannot deduct'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_deduct(v_a, 6, 'ทดสอบ'); bad := bad + 1; r := r || E'\nFAIL 7a 6 points accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 7a 6 points refused'; end;
  begin perform public.hr_intern_deduct(v_a, 0, 'ทดสอบ'); bad := bad + 1; r := r || E'\nFAIL 7b 0 points accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 7b 0 points refused'; end;
  begin perform public.hr_intern_deduct(v_a, 2, '   '); bad := bad + 1; r := r || E'\nFAIL 7c empty reason accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 7c an empty reason refused'; end;
  begin perform public.hr_intern_deduct(v_a, 2, repeat('ก', 301)); bad := bad + 1; r := r || E'\nFAIL 7d 301 characters accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 7d a reason over 300 characters refused'; end;
  begin v_d1 := public.hr_intern_deduct(v_a, 3, 'มาสาย');
    select count(*) into n from public.hr_intern_deductions where id = v_d1 and points = 3 and by_name is not null and by_user = v_mentor;
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 8 the mentor deducts 3 points (who is stored)'; else bad := bad + 1; r := r || E'\nFAIL 8 not stored'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 8 mentor deduct: ' || sqlerrm; end;
  reset role;
  -- 9 the intern job deducts 2, the mentor cannot cancel it, the job cancels, twice refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_d2 := public.hr_intern_deduct(v_a, 2, 'ทดสอบยกเลิก');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_deduct_cancel(v_d2); bad := bad + 1; r := r || E'\nFAIL 9 the mentor cancelled a deduction';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 9 only the intern job cancels a deduction (the mentor is refused)'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_deduct_cancel(v_d1); bad := bad + 1; r := r || E'\nFAIL 10 the student cancelled a deduction';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 10 the student teacher cannot cancel a deduction'; end;
  select count(*) into n from public.hr_intern_deductions where intern_id = v_a;
  if n = 2 then ok := ok + 1; r := r || E'\nPASS 11 the student teacher reads the own deductions (2, one cancelled later)'; else bad := bad + 1; r := r || E'\nFAIL 11 student reads ' || n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_deduct_cancel(v_d2);
  select count(*) into n from public.hr_intern_deductions where id = v_d2 and cancelled_at is not null and cancelled_name is not null and cancelled_by = v_adm;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 12 the job cancels a deduction (the row stays, marked)'; else bad := bad + 1; r := r || E'\nFAIL 12 cancel'; end if;
  begin perform public.hr_intern_deduct_cancel(v_d2); bad := bad + 1; r := r || E'\nFAIL 13 cancelled twice';
  exception when others then ok := ok + 1; r := r || E'\nPASS 13 a deduction cannot be cancelled twice'; end;
  begin delete from public.hr_intern_deductions where id = v_d1; bad := bad + 1; r := r || E'\nFAIL 14 direct delete of a deduction worked';
  exception when others then ok := ok + 1; r := r || E'\nPASS 14 no direct delete of a deduction (no write grant)'; end;
  begin delete from public.hr_intern_evals; bad := bad + 1; r := r || E'\nFAIL 14b direct delete of evaluations worked';
  exception when others then ok := ok + 1; r := r || E'\nPASS 14b no direct delete of an evaluation'; end;
  reset role;

  -- 15 evaluations (mentor): bad scores, bad dates, bad photos
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', '{"trait":0,"know":4,"teach":4,"assess":4,"manage":4}'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 15a item 0 accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 15a an item scored 0 refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', '{"trait":4,"know":6,"teach":4,"assess":4,"manage":4}'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 15b item 6 accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 15b an item scored 6 refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', '{"trait":4,"know":4,"teach":4,"assess":4}'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 15c missing item accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 15c a missing item refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', '{"trait":4.5,"know":4,"teach":4,"assess":4,"manage":4}'::jsonb));
    bad := bad + 1; r := r || E'\nFAIL 15d 4.5 accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 15d a fraction refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today + 1, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 15e future date accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 15e a future date refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 61, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 15f before the start accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 15f a date before the training start refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4, 'photos', jsonb_build_array(fnone)));
    bad := bad + 1; r := r || E'\nFAIL 16a a photo that was never uploaded accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 16a a photo that does not exist refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4, 'photos', jsonb_build_array(fo)));
    bad := bad + 1; r := r || E'\nFAIL 16b a photo uploaded by someone else accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 16b a photo not uploaded by the caller refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4, 'photos', jsonb_build_array(fb)));
    bad := bad + 1; r := r || E'\nFAIL 16c a photo of another student accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 16c a photo in another student''s folder refused'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4, 'photos', jsonb_build_array(fm1, fa2, fm2, fo)));
    bad := bad + 1; r := r || E'\nFAIL 16d 4 photos accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 16d more than 3 photos refused'; end;
  begin
    v_e1 := public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4, 'note', 'ดี', 'photos', jsonb_build_array(fm1)));
    select count(*) into n from public.hr_intern_evals where id = v_e1 and photos = array[fm1] and by_user = v_mentor and by_name is not null and scores = s4;
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 17 the mentor saves an evaluation with a photo he uploaded'; else bad := bad + 1; r := r || E'\nFAIL 17 stored wrong'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 17 mentor eval: ' || sqlerrm; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4, 'photos', jsonb_build_array(fm1)));
    bad := bad + 1; r := r || E'\nFAIL 18 a photo already used by another evaluation accepted';
  exception when others then ok := ok + 1; r := r || E'\nPASS 18 a photo used by another evaluation refused'; end;
  -- 19 edit by the recorder
  begin
    perform public.hr_intern_eval_save(jsonb_build_object('id', v_e1, 'intern_id', v_a, 'eval_date', v_today - 3, 'scores', s4, 'note', 'ดีมาก', 'photos', jsonb_build_array(fm1)));
    select count(*) into n from public.hr_intern_evals where id = v_e1 and note = 'ดีมาก' and eval_date = v_today - 3;
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 19 the recorder edits an active evaluation (its own photo is not "used by another")'; else bad := bad + 1; r := r || E'\nFAIL 19 edit'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 19 edit: ' || sqlerrm; end;
  -- 20 the mentor reads the photo file
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = fm1;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 20 the mentor opens the evaluation photo'; else bad := bad + 1; r := r || E'\nFAIL 20 mentor cannot open it'; end if;
  -- a second evaluation (all 1), cancelled below
  v_e2 := public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 1, 'scores', '{"trait":1,"know":1,"teach":1,"assess":1,"manage":1}'::jsonb));
  reset role;

  -- 20b the intern job edits the mentor's evaluation and keeps the mentor's photo (it is already held; owner check only for new photos)
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_intern_eval_save(jsonb_build_object('id', v_e1, 'intern_id', v_a, 'eval_date', v_today - 3, 'scores', s4, 'note', 'ดีมาก', 'photos', jsonb_build_array(fm1)));
    select count(*) into n from public.hr_intern_evals where id = v_e1 and photos = array[fm1] and by_user = v_mentor;
    if n = 1 then ok := ok + 1; r := r || E'\nPASS 20b the job edits the mentor''s evaluation and keeps the mentor''s photo (recorder stays)'; else bad := bad + 1; r := r || E'\nFAIL 20b stored wrong'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 20b job edit with the mentor''s photo: ' || sqlerrm; end;
  begin
    perform public.hr_intern_eval_save(jsonb_build_object('id', v_e1, 'intern_id', v_a, 'eval_date', v_today - 3, 'scores', s4, 'photos', jsonb_build_array(fm1, fo)));
    bad := bad + 1; r := r || E'\nFAIL 20c the job added a photo it did not upload';
  exception when others then ok := ok + 1; r := r || E'\nPASS 20c a NEW photo the job did not upload is still refused'; end;
  reset role;

  -- 21 other teacher / student / foreign student: no evaluation rights, no reading
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 21 another teacher evaluated'; exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 21 a teacher who is not the mentor cannot evaluate'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('id', v_e1, 'intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 21b another teacher edited'; exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 21b another teacher cannot edit an evaluation'; end;
  begin perform public.hr_intern_eval_cancel(v_e1); bad := bad + 1; r := r || E'\nFAIL 21c another teacher cancelled';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 21c another teacher cannot cancel an evaluation'; end;
  select count(*) into n from public.hr_intern_evals; select n + count(*) into n from public.hr_intern_deductions;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 22 another teacher reads no evaluation and no deduction'; else bad := bad + 1; r := r || E'\nFAIL 22 readable ' || n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_a, 'eval_date', v_today - 2, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 23 the student teacher evaluated'; exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 23 the student teacher cannot evaluate'; end;
  begin perform public.hr_intern_eval_cancel(v_e1); bad := bad + 1; r := r || E'\nFAIL 24 the student cancelled an evaluation';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 24 the student teacher cannot cancel an evaluation'; end;
  select count(*) into n from public.hr_intern_evals where intern_id = v_a;
  if n = 2 then ok := ok + 1; r := r || E'\nPASS 25 the student teacher reads the own evaluations'; else bad := bad + 1; r := r || E'\nFAIL 25 student reads ' || n; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = fm1;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 26 the student teacher opens the own evaluation photo (existing read policy)'; else bad := bad + 1; r := r || E'\nFAIL 26 own photo not readable'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_evals where intern_id = v_a; select n + count(*) into n from public.hr_intern_deductions where intern_id = v_a;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 27 another student teacher reads none of A''s evaluations or deductions'; else bad := bad + 1; r := r || E'\nFAIL 27 readable ' || n; end if;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name = fm1;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 28 another student teacher cannot open the evaluation photo'; else bad := bad + 1; r := r || E'\nFAIL 28 photo readable'; end if;
  reset role;

  -- 29 cancel an evaluation: the recorder; an edit of a cancelled one and a second cancel are refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_eval_cancel(v_e2);
  select count(*) into n from public.hr_intern_evals where id = v_e2 and cancelled_at is not null and cancelled_name is not null;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 29 the recorder cancels an evaluation (the row stays)'; else bad := bad + 1; r := r || E'\nFAIL 29 cancel'; end if;
  begin perform public.hr_intern_eval_cancel(v_e2); bad := bad + 1; r := r || E'\nFAIL 30 cancelled twice';
  exception when others then ok := ok + 1; r := r || E'\nPASS 30 an evaluation cannot be cancelled twice'; end;
  begin perform public.hr_intern_eval_save(jsonb_build_object('id', v_e2, 'intern_id', v_a, 'eval_date', v_today - 1, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 31 a cancelled evaluation edited'; exception when others then ok := ok + 1; r := r || E'\nPASS 31 a cancelled evaluation cannot be edited'; end;
  reset role;

  -- 32 the 6th active evaluation is refused (student B, the admin is mentor and job); cancelling one frees a place
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for i in 1..5 loop
    v_ids := v_ids || public.hr_intern_eval_save(jsonb_build_object('intern_id', v_b, 'eval_date', v_today - i, 'scores', s4));
  end loop;
  begin perform public.hr_intern_eval_save(jsonb_build_object('intern_id', v_b, 'eval_date', v_today - 7, 'scores', s4));
    bad := bad + 1; r := r || E'\nFAIL 32 a 6th active evaluation accepted'; exception when others then ok := ok + 1; r := r || E'\nPASS 32 the 6th active evaluation is refused'; end;
  perform public.hr_intern_eval_cancel(v_ids[1]);
  begin v_e3 := public.hr_intern_eval_save(jsonb_build_object('intern_id', v_b, 'eval_date', v_today - 7, 'scores', s4));
    ok := ok + 1; r := r || E'\nPASS 33 after cancelling one, a new evaluation is accepted';
  exception when others then bad := bad + 1; r := r || E'\nFAIL 33 refused after cancel: ' || sqlerrm; end;
  -- 34 the floor: 5 x 5 points on C -> deductions score 0, not negative; no decided day / no evaluation -> null parts
  select score into s from public.hr_intern_scores() where intern_id = v_c;
  if s -> 'att' ->> 'score' is null and s -> 'ev' ->> 'score' is null and (s -> 'att' ->> 'days')::int = 0 and (s -> 'ded' ->> 'score')::numeric = 20
     and (s ->> 'total')::numeric = 20 then ok := ok + 1; r := r || E'\nPASS 34 no decided day / no evaluation: att and ev are null, deductions 20, total 20.00';
  else bad := bad + 1; r := r || E'\nFAIL 34 empty score ' || s::text; end if;
  for i in 1..5 loop perform public.hr_intern_deduct(v_c, 5, 'ทดสอบพื้น ' || i); end loop;
  select score into s from public.hr_intern_scores() where intern_id = v_c;
  if (s -> 'ded' ->> 'points')::int = 25 and (s -> 'ded' ->> 'score')::numeric = 0 and (s ->> 'total')::numeric = 0 then
    ok := ok + 1; r := r || E'\nPASS 35 25 points deducted: score floors at 0 (total 0.00, no negative, no error)';
  else bad := bad + 1; r := r || E'\nFAIL 35 floor ' || s::text; end if;
  reset role;

  -- 36 the fixture score for A = 35.42 + 17 + 24.00 = 76.42
  s := private.hr_intern_score(v_a);
  if (s -> 'att' ->> 'days')::int = 6 and (s -> 'att' ->> 'present')::int = 3 and (s -> 'att' ->> 'late')::int = 1 and (s -> 'att' ->> 'absent')::int = 1
     and (s -> 'att' ->> 'leave')::int = 1 and (s -> 'att' ->> 'noout')::int = 1 and (s -> 'att' ->> 'pending')::int = 1
     and (s -> 'att' ->> 'score')::numeric = 35.42 then ok := ok + 1; r := r || E'\nPASS 36 attendance: 6 decided days (holiday row, weekend row and undecided days ignored), 1 waiting, 50 x 4.25 / 6 = 35.42';
  else bad := bad + 1; r := r || E'\nFAIL 36 attendance ' || (s -> 'att')::text; end if;
  if (s -> 'ded' ->> 'points')::int = 3 and (s -> 'ded' ->> 'score')::numeric = 17 then ok := ok + 1; r := r || E'\nPASS 37 deductions: 3 active points (the cancelled 2 excluded) -> 17';
  else bad := bad + 1; r := r || E'\nFAIL 37 deductions ' || (s -> 'ded')::text; end if;
  if (s -> 'ev' ->> 'count')::int = 1 and (s -> 'ev' ->> 'score')::numeric = 24 then ok := ok + 1; r := r || E'\nPASS 38 evaluation: 1 active (the cancelled all-1 one excluded), items all 4 -> 24.00';
  else bad := bad + 1; r := r || E'\nFAIL 38 evaluation ' || (s -> 'ev')::text; end if;
  if (s ->> 'total')::numeric = 76.42 then ok := ok + 1; r := r || E'\nPASS 39 total 76.42'; else bad := bad + 1; r := r || E'\nFAIL 39 total ' || (s ->> 'total'); end if;

  -- 40 who sees which rows of hr_intern_scores()
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores();
  if n = 1 and exists (select 1 from public.hr_intern_scores() where intern_id = v_a and (score ->> 'total')::numeric = 76.42) then
    ok := ok + 1; r := r || E'\nPASS 40 the student teacher gets only the own row (76.42)'; else bad := bad + 1; r := r || E'\nFAIL 40 student rows ' || n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores() where intern_id <> v_c;
  if n = 0 and exists (select 1 from public.hr_intern_scores() where intern_id = v_c) then ok := ok + 1; r := r || E'\nPASS 41 another student teacher sees only the own row';
  else bad := bad + 1; r := r || E'\nFAIL 41 rows of others ' || n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores();
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 42 a teacher who is neither mentor nor job gets no row'; else bad := bad + 1; r := r || E'\nFAIL 42 rows ' || n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from public.hr_intern_scores() where intern_id = v_a) and exists (select 1 from public.hr_intern_scores() where intern_id = v_c)
     and not exists (select 1 from public.hr_intern_scores() where intern_id = v_b) then ok := ok + 1; r := r || E'\nPASS 43 the mentor gets the mentees (A, C) and not another mentor''s student';
  else bad := bad + 1; r := r || E'\nFAIL 43 mentor rows'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores() where intern_id in (v_a, v_b, v_c);
  if n = 3 then ok := ok + 1; r := r || E'\nPASS 44 the intern job gets every student'; else bad := bad + 1; r := r || E'\nFAIL 44 job rows ' || n; end if;
  reset role;

  -- 45 history lines (names are only in the staff-only history, never in a push)
  select count(*) into n from public.hr_history where ref = v_a::text and action in ('หักคะแนนนักศึกษา', 'ยกเลิกการหักคะแนน', 'บันทึกการประเมินนักศึกษา', 'ยกเลิกการประเมินนักศึกษา');
  if n >= 7 then ok := ok + 1; r := r || E'\nPASS 45 history lines written for deduct, deduct cancel, evaluation save and cancel (' || n || ')';
  else bad := bad + 1; r := r || E'\nFAIL 45 history lines ' || n; end if;

  -- 46 delete an intern with deductions and evaluations (real password path), restore it
  update auth.users set encrypted_password = extensions.crypt('Chk-pass-1', extensions.gen_salt('bf')) where id = v_adm;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.hr_intern_delete(v_a, 'Chk-pass-1') = 'ok' then
    reset role;
    select count(*) into n from public.hr_intern_deductions where intern_id = v_a; select n + count(*) into n from public.hr_intern_evals where intern_id = v_a;
    if n = 0 and jsonb_array_length((select row_data -> '_deductions' from private.hr_trash where id = v_a)) = 2
       and jsonb_array_length((select row_data -> '_evals' from private.hr_trash where id = v_a)) = 2 then
      ok := ok + 1; r := r || E'\nPASS 46a deleting an intern keeps its 2 deductions and 2 evaluations in the trash row';
    else bad := bad + 1; r := r || E'\nFAIL 46a trash content (live rows ' || n || ')'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.hr_restore(v_a);
    reset role;
    s := private.hr_intern_score(v_a);
    if (select count(*) from public.hr_intern_deductions where intern_id = v_a) = 2
       and exists (select 1 from public.hr_intern_deductions where id = v_d2 and cancelled_at is not null)
       and exists (select 1 from public.hr_intern_deductions where id = v_d1 and cancelled_at is null and points = 3)
       and (select count(*) from public.hr_intern_evals where intern_id = v_a) = 2
       and exists (select 1 from public.hr_intern_evals where id = v_e2 and cancelled_at is not null)
       and exists (select 1 from public.hr_intern_evals where id = v_e1 and photos = array[fm1] and scores = s4)
       and (s ->> 'total')::numeric = 76.42 then
      ok := ok + 1; r := r || E'\nPASS 46b restore brings both back (cancel marks, photos, scores) and the score is 76.42 again';
    else bad := bad + 1; r := r || E'\nFAIL 46b after restore ' || s::text; end if;
  else reset role; bad := bad + 1; r := r || E'\nFAIL 46 delete refused'; end if;

  -- catalog
  select count(*) into n from pg_proc p where p.oid in ('public.hr_intern_deduct(uuid,integer,text)'::regprocedure,
      'public.hr_intern_deduct_cancel(uuid)'::regprocedure, 'public.hr_intern_eval_save(jsonb)'::regprocedure,
      'public.hr_intern_eval_cancel(uuid)'::regprocedure, 'public.hr_intern_scores()'::regprocedure,
      'private.hr_intern_score(uuid)'::regprocedure, 'private.hr_eval_upload_ok(text)'::regprocedure)
    and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute');
  if n = 7 then ok := ok + 1; r := r || E'\nPASS 47 seven functions: definer, search_path empty, no anon'; else bad := bad + 1; r := r || E'\nFAIL 47 catalog ' || n; end if;
  if has_function_privilege('authenticated', 'public.hr_intern_scores()'::regprocedure, 'execute')
     and has_function_privilege('authenticated', 'public.hr_intern_eval_save(jsonb)'::regprocedure, 'execute')
     and not has_function_privilege('authenticated', 'private.hr_intern_score(uuid)'::regprocedure, 'execute') then
    ok := ok + 1; r := r || E'\nPASS 48 the public RPCs are executable by authenticated, the private score function is not';
  else bad := bad + 1; r := r || E'\nFAIL 48 execute rights'; end if;
  select count(*) into n from pg_class c where c.oid in ('public.hr_intern_deductions'::regclass, 'public.hr_intern_evals'::regclass) and c.relrowsecurity
    and not has_table_privilege('anon', c.oid, 'select') and has_table_privilege('authenticated', c.oid, 'select')
    and not has_table_privilege('authenticated', c.oid, 'insert') and not has_table_privilege('authenticated', c.oid, 'update')
    and not has_table_privilege('authenticated', c.oid, 'delete')
    and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard')
    and exists (select 1 from pg_policy o where o.polrelid = c.oid and not o.polpermissive)
    and exists (select 1 from pg_policy o where o.polrelid = c.oid and o.polpermissive);
  if n = 2 then ok := ok + 1; r := r || E'\nPASS 49 both tables: RLS on, select only, readonly guard, restrictive + permissive policy'; else bad := bad + 1; r := r || E'\nFAIL 49 tables ' || n; end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'hr intern eval photo' and cmd = 'INSERT')
     and position('eval' in pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure)) = 0 then
    ok := ok + 1; r := r || E'\nPASS 50 a separate insert policy for evaluation photos; the student teacher''s own upload rule is not widened';
  else bad := bad + 1; r := r || E'\nFAIL 50 storage policy'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
