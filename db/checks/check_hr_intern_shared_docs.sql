-- check hr_intern_shared_docs (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Run AFTER 20261219220000_hr_intern_shared_docs.sql. Actors picked by role only; errors reported as sqlstate only.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; j text; n int; m int; k int;
  v_adm uuid; v_mt uuid; v_mtp uuid; v_tch uuid; v_stu uuid; v_semail text; v_a uuid; v_b uuid; v_c uuid; v_today date := private.hr_bkk_today();
  f1 text := 'shared/doc-1766100000001.pdf'; f2 text := 'shared/doc-1766100000002.pdf'; f3 text := 'shared/doc-1766100000003.jpg'; f4 text := 'shared/doc-1766100000004.pdf';
  s1 uuid; s2 uuid; s3 uuid; u1 text := 'มหาวิทยาลัยทดสอบ ก'; u2 text := 'มหาวิทยาลัยทดสอบ ข';
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select pr.id, hp.id into v_mt, v_mtp from public.profiles pr join public.hr_people hp on hp.user_id = pr.id
    where pr.role = 'teacher' and pr.id <> v_adm and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
      and not exists (select 1 from public.hr_interns i where i.mentor_id = hp.id)
      and not exists (select 1 from public.hr_records t where t.kind = 'team' and t.person_id = hp.id and t.status <> 'cancelled') limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mt) and not exists (select 1 from public.hr_interns i where i.user_id = pr.id)
    and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
    and not exists (select 1 from public.hr_people hp join public.hr_interns i on i.mentor_id = hp.id where hp.user_id = pr.id)
    and not exists (select 1 from public.hr_people hp join public.hr_records t on t.person_id = hp.id where hp.user_id = pr.id and t.kind = 'team' and t.status <> 'cancelled') limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mt, v_tch)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'แชร์ก', 'email', v_semail, 'university', u1, 'mentor_id', v_mtp, 'start_date', v_today - 10, 'end_date', v_today + 10));
  v_b := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'แชร์ข', 'university', u2, 'start_date', v_today - 10, 'end_date', v_today + 10));
  v_c := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'แชร์ค', 'university', u1, 'start_date', v_today - 10, 'end_date', v_today + 10));
  reset role;

  -- 1 upload rule: only the intern job, only shared/doc-<ms>.pdf|jpg
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := case when private.hr_shared_upload_ok(f1) and not private.hr_shared_upload_ok('shared/doc-1.exe') and not private.hr_shared_upload_ok('shared/x.pdf') then 1 else 0 end;
  reset role;
  m := 0;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated; m := m + case when private.hr_shared_upload_ok(f1) then 1 else 0 end; reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated; m := m + case when private.hr_shared_upload_ok(f1) then 1 else 0 end; reset role;
  if n = 1 and m = 0 then ok := ok + 1; r := r || E'\nPASS 1 only the intern job uploads shared/doc-*';
  else bad := bad + 1; r := r || E'\nFAIL 1 upload job ' || n || ' others ' || m; end if;

  -- 2 save: teacher refused; bad input refused; three shares (pick B · university ก · everyone) + history
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', f1, v_adm::text), ('hr-intern', f2, v_tch::text), ('hr-intern', f3, v_adm::text), ('hr-intern', f4, v_adm::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'x', 'audience', 'all', 'file', f1)); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := '';
  begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'x', 'audience', 'all', 'file', f2)); j := j || 'other-owner '; exception when others then null; end;
  begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'x', 'audience', 'uni', 'unis', '[]'::jsonb, 'file', f1)); j := j || 'no-uni '; exception when others then null; end;
  begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'x', 'audience', 'pick', 'ids', jsonb_build_array(gen_random_uuid()), 'file', f1)); j := j || 'no-pick '; exception when others then null; end;
  begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'x', 'audience', 'some', 'file', f1)); j := j || 'audience '; exception when others then null; end;
  begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'xxx', 'title', 'x', 'audience', 'all', 'file', f1)); j := j || 'kind '; exception when others then null; end;
  s1 := public.hr_intern_shared_save(jsonb_build_object('kind', 'order', 'title', 'คำสั่ง', 'audience', 'pick', 'ids', jsonb_build_array(v_b), 'file', f1));
  s2 := public.hr_intern_shared_save(jsonb_build_object('kind', 'plan', 'title', 'ปฏิทิน', 'audience', 'uni', 'unis', jsonb_build_array(u1), 'file', f3));
  s3 := public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'คู่มือ', 'audience', 'all', 'file', f4));
  begin perform public.hr_intern_shared_save(jsonb_build_object('kind', 'other', 'title', 'ซ้ำ', 'audience', 'all', 'file', f4)); j := j || 'reuse '; exception when others then null; end;
  reset role;
  if e = '42501' and j = '' and s1 is not null and s2 is not null and s3 is not null
     and (select count(*) from public.hr_history where action = 'เพิ่มเอกสารรวม' and ref in (s1::text, s2::text, s3::text)) = 3 then
    ok := ok + 1; r := r || E'\nPASS 2 teacher refused; someone else''s file / empty university / unknown people / bad audience / bad kind / reused file refused; 3 shares + history';
  else bad := bad + 1; r := r || E'\nFAIL 2 teacher ' || coalesce(e, 'accepted') || ' accepted: ' || j; end if;

  -- 3 the student teacher (university ก, not picked) reads the university share + everyone, not the pick share
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_shared_docs where id in (s1, s2, s3);
  select count(*) into k from public.hr_intern_shared_docs where id = s1;
  reset role;
  if n = 2 and k = 0 then ok := ok + 1; r := r || E'\nPASS 3 the student teacher reads the shares that reach them only';
  else bad := bad + 1; r := r || E'\nFAIL 3 student ' || n || ' pick ' || k; end if;

  -- 4 the mentor of that student teacher reads the same two; an unrelated teacher none; the job all three
  perform set_config('request.jwt.claims', json_build_object('sub', v_mt, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into n from public.hr_intern_shared_docs where id in (s1, s2, s3); reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into m from public.hr_intern_shared_docs where id in (s1, s2, s3); reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into k from public.hr_intern_shared_docs where id in (s1, s2, s3); reset role;
  if n = 2 and m = 0 and k = 3 then ok := ok + 1; r := r || E'\nPASS 4 mentor reads what reaches the mentee; unrelated teacher none; intern job all';
  else bad := bad + 1; r := r || E'\nFAIL 4 mentor ' || n || ' teacher ' || m || ' job ' || k; end if;

  -- 5 files: the student teacher opens the two files that reach them; an unrelated teacher none
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name in (f1, f3, f4); reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into m from storage.objects where bucket_id = 'hr-intern' and name in (f1, f3, f4); reset role;
  if n = 2 and m = 0 then ok := ok + 1; r := r || E'\nPASS 5 storage read follows the shares';
  else bad := bad + 1; r := r || E'\nFAIL 5 files student ' || n || ' teacher ' || m; end if;

  -- 6 edit who sees: pick A + B → the student teacher now reads it; the student teacher cannot edit
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_shared_save(jsonb_build_object('id', s1, 'kind', 'order', 'title', 'คำสั่ง', 'audience', 'all')); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_shared_save(jsonb_build_object('id', s1, 'kind', 'order', 'title', 'คำสั่งแต่งตั้ง', 'audience', 'pick', 'ids', jsonb_build_array(v_a, v_b)));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into n from public.hr_intern_shared_docs where id = s1; reset role;
  if e = '42501' and n = 1 and (select file from public.hr_intern_shared_docs where id = s1) = f1
     and exists (select 1 from public.hr_history where action = 'แก้เอกสารรวม' and ref = s1::text) then
    ok := ok + 1; r := r || E'\nPASS 6 changing who sees works (file kept, history); the student teacher cannot edit';
  else bad := bad + 1; r := r || E'\nFAIL 6 edit student ' || coalesce(e, 'accepted') || ' reads ' || n; end if;

  -- 7 remove: hidden for the student teacher (row + file), history; the student teacher cannot remove; twice refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated; j := null; begin perform public.hr_intern_shared_remove(s3); exception when others then j := sqlstate; end; reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_shared_remove(s3);
  e := null; begin perform public.hr_intern_shared_remove(s3); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_shared_docs where id = s3;
  select count(*) into m from storage.objects where bucket_id = 'hr-intern' and name = f4;
  reset role;
  if j = '42501' and e is not null and n = 0 and m = 0 and exists (select 1 from public.hr_history where action = 'ลบเอกสารรวม' and ref = s3::text) then
    ok := ok + 1; r := r || E'\nPASS 7 remove hides row + file, history; the student teacher cannot remove; twice refused';
  else bad := bad + 1; r := r || E'\nFAIL 7 remove student ' || coalesce(j, 'accepted') || ' again ' || coalesce(e, 'accepted') || ' rows ' || n || ' files ' || m; end if;

  -- 8 no direct writes
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin insert into public.hr_intern_shared_docs (kind, title, file, audience) values ('other', 'x', 'shared/doc-1766100000009.pdf', 'all'); exception when others then e := sqlstate; end;
  reset role;
  if e is not null then ok := ok + 1; r := r || E'\nPASS 8 no direct insert';
  else bad := bad + 1; r := r || E'\nFAIL 8 direct insert accepted'; end if;

  -- 9 catalog: definer + search_path '', no anon, RLS, guard, select only
  select count(*) into n from pg_proc where oid in ('public.hr_intern_shared_save(jsonb)'::regprocedure, 'public.hr_intern_shared_remove(uuid)'::regprocedure,
    'private.hr_shared_reach(text,text[],uuid[])'::regprocedure, 'private.hr_shared_upload_ok(text)'::regprocedure, 'private.hr_shared_file_ok(text)'::regprocedure)
    and prosecdef and 'search_path=""' = any(proconfig);
  m := case when has_function_privilege('anon', 'public.hr_intern_shared_save(jsonb)', 'execute') or has_function_privilege('anon', 'public.hr_intern_shared_remove(uuid)', 'execute')
    or has_function_privilege('anon', 'private.hr_shared_reach(text,text[],uuid[])', 'execute') then 1 else 0 end;
  if n = 5 and m = 0 and (select relrowsecurity from pg_class where oid = 'public.hr_intern_shared_docs'::regclass)
     and exists (select 1 from pg_trigger where tgrelid = 'public.hr_intern_shared_docs'::regclass and tgname = 'zz_readonly_guard')
     and not has_table_privilege('authenticated', 'public.hr_intern_shared_docs', 'insert') and not has_table_privilege('anon', 'public.hr_intern_shared_docs', 'select') then
    ok := ok + 1; r := r || E'\nPASS 9 definer + search_path, no anon, RLS on, guard, select only';
  else bad := bad + 1; r := r || E'\nFAIL 9 catalog ' || n || ' anon ' || m; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
