-- check hr_intern_upload_cap (16 Dec 2026): one do-block, rolled back by the final raise. Run AFTER 20261216220000_hr_intern_upload_cap.sql (same batch is fine).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_mentor uuid; v_people uuid; v_other uuid; v_stu uuid; v_semail text; v_stu2 uuid; v_s2email text;
  v_a uuid; v_c uuid; v_today date := private.hr_bkk_today(); n int; b boolean; v_src text;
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
  update public.profiles set role = 'parent' where id = v_other;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'อัปโหลด', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  v_c := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'อีกคน', 'email', v_s2email, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  reset role;

  -- 20 files by ANOTHER owner (the mentor's pictures) in the student's folder: still allowed to upload
  insert into storage.objects (bucket_id, name, owner_id) select 'hr-intern', v_a || '/eval-17657900' || lpad(g::text, 5, '0') || '.jpg', v_mentor::text from generate_series(1, 20) g;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_intern_upload_ok(v_a || '/in-1765790009999.jpg');
  reset role;
  if b then ok := ok + 1; r := r || E'\nPASS 1 20 files by another owner do not block a check-in picture';
  else bad := bad + 1; r := r || E'\nFAIL 1 other owners\' files counted'; end if;

  -- 20 of their OWN files: refused; 19: allowed
  insert into storage.objects (bucket_id, name, owner_id) select 'hr-intern', v_a || '/in-17657910' || lpad(g::text, 5, '0') || '.jpg', v_stu::text from generate_series(1, 19) g;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_intern_upload_ok(v_a || '/in-1765790009998.jpg');
  reset role;
  if b then ok := ok + 1; r := r || E'\nPASS 2 19 own files: still allowed'; else bad := bad + 1; r := r || E'\nFAIL 2 refused at 19'; end if;
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_a || '/in-1765792000000.jpg', v_stu::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  b := private.hr_intern_upload_ok(v_a || '/in-1765790009997.jpg');
  reset role;
  if not b then ok := ok + 1; r := r || E'\nPASS 3 20 own files in 24 h: refused'; else bad := bad + 1; r := r || E'\nFAIL 3 own cap not enforced'; end if;

  -- scores guard
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores();
  b := exists (select 1 from public.hr_intern_scores() s where s.intern_id = v_a);
  reset role;
  if n = 1 and b then ok := ok + 1; r := r || E'\nPASS 4 a student teacher gets only their own score row';
  else bad := bad + 1; r := r || E'\nFAIL 4 student rows = ' || n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores();
  reset role;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 5 a parent-role account gets 0 score rows'; else bad := bad + 1; r := r || E'\nFAIL 5 parent rows = ' || n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_scores();
  reset role;
  if n >= 2 then ok := ok + 1; r := r || E'\nPASS 6 the HR admin still gets every row'; else bad := bad + 1; r := r || E'\nFAIL 6 admin rows = ' || n; end if;

  -- catalog
  if (select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig)) from pg_proc p
      where p.oid in ('public.hr_intern_scores()'::regprocedure, 'private.hr_intern_upload_ok(text)'::regprocedure))
     and not has_function_privilege('anon', 'public.hr_intern_scores()', 'execute')
     and not has_function_privilege('anon', 'private.hr_intern_upload_ok(text)', 'execute') then
    ok := ok + 1; r := r || E'\nPASS 7 both functions definer, search_path empty, no anon';
  else bad := bad + 1; r := r || E'\nFAIL 7 catalog'; end if;
  v_src := pg_get_functiondef('public.hr_intern_scores()'::regprocedure);
  if v_src like '%hr_my_intern%' and pg_get_functiondef('private.hr_intern_upload_ok(text)'::regprocedure) like '%owner_id%' then
    ok := ok + 1; r := r || E'\nPASS 8 both patches present';
  else bad := bad + 1; r := r || E'\nFAIL 8 patches missing'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
