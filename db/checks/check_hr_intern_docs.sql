-- check hr_intern_docs (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Run AFTER 20261219120000_hr_intern_docs.sql. Actors picked by role only; errors reported as sqlstate only.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; j text; n int; m int;
  v_adm uuid; v_tch uuid; v_stu uuid; v_oth uuid; v_semail text; v_a uuid; v_b uuid; v_today date := private.hr_bkk_today();
  f1 text; f2 text; f3 text; d1 uuid; v_tr uuid;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm and not exists (select 1 from public.hr_interns i where i.user_id = pr.id)
    and not exists (select 1 from public.hr_roles x where x.user_id = pr.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_tch)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'เอกสาร', 'email', v_semail, 'start_date', v_today - 10, 'end_date', v_today + 10));
  v_b := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'อีกคน', 'start_date', v_today - 10, 'end_date', v_today + 10));
  reset role;
  f1 := v_a || '/doc-1766100000001.pdf'; f2 := v_a || '/doc-1766100000002.jpg'; f3 := v_b || '/doc-1766100000003.pdf';

  -- 1 upload rule: the intern job may, a teacher / the student teacher may not
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := case when private.hr_doc_upload_ok(f1) and not private.hr_doc_upload_ok(v_a || '/doc-1.exe') and not private.hr_doc_upload_ok(gen_random_uuid() || '/doc-1766100000001.pdf') then 1 else 0 end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  m := case when private.hr_doc_upload_ok(f1) then 1 else 0 end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  m := m + case when private.hr_doc_upload_ok(f1) then 1 else 0 end;
  reset role;
  if n = 1 and m = 0 then ok := ok + 1; r := r || E'\nPASS 1 only the intern job uploads doc-* (pdf / jpg) into an existing student teacher''s folder';
  else bad := bad + 1; r := r || E'\nFAIL 1 upload rule job ' || n || ' others ' || m; end if;

  -- 2 add: own upload only, file must match the student teacher, kind / title checked; teacher refused
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', f1, v_adm::text), ('hr-intern', f2, v_tch::text), ('hr-intern', f3, v_adm::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_doc_add(v_a, 'refer', 'ส่งตัว', f1); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := '';
  begin perform public.hr_intern_doc_add(v_a, 'refer', 'ส่งตัว', f2); j := j || 'other-owner '; exception when others then null; end;
  begin perform public.hr_intern_doc_add(v_a, 'refer', 'ส่งตัว', f3); j := j || 'wrong-folder '; exception when others then null; end;
  begin perform public.hr_intern_doc_add(v_a, 'xxx', 'ส่งตัว', f1); j := j || 'kind '; exception when others then null; end;
  begin perform public.hr_intern_doc_add(v_a, 'refer', '   ', f1); j := j || 'title '; exception when others then null; end;
  d1 := public.hr_intern_doc_add(v_a, 'refer', 'หนังสือส่งตัว', f1);
  begin perform public.hr_intern_doc_add(v_a, 'other', 'ซ้ำ', f1); j := j || 'reuse '; exception when others then null; end;
  reset role;
  if e = '42501' and j = '' and d1 is not null
     and exists (select 1 from public.hr_history where action = 'เพิ่มเอกสารนักศึกษา' and ref = v_a::text) then
    ok := ok + 1; r := r || E'\nPASS 2 teacher refused; someone else''s file / wrong folder / bad kind / empty title / reused file refused; added + history line';
  else bad := bad + 1; r := r || E'\nFAIL 2 teacher ' || coalesce(e, 'accepted') || ' accepted: ' || j; end if;

  -- 3 who reads: the student teacher sees own docs; an unrelated teacher sees none; the job sees them
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_docs where intern_id = v_a;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into m from public.hr_intern_docs;
  reset role;
  if n = 1 and m = 0 then ok := ok + 1; r := r || E'\nPASS 3 the student teacher reads own documents; an unrelated teacher reads none';
  else bad := bad + 1; r := r || E'\nFAIL 3 student ' || n || ' teacher ' || m; end if;

  -- 4 no direct writes; the student teacher cannot add or remove
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin insert into public.hr_intern_docs (intern_id, kind, title, file) values (v_a, 'other', 'x', f2); exception when others then e := sqlstate; end;
  j := null; begin perform public.hr_intern_doc_remove(d1); exception when others then j := sqlstate; end;
  reset role;
  if e is not null and j = '42501' then ok := ok + 1; r := r || E'\nPASS 4 no direct insert; the student teacher cannot remove';
  else bad := bad + 1; r := r || E'\nFAIL 4 insert ' || coalesce(e, 'accepted') || ' remove ' || coalesce(j, 'accepted'); end if;

  -- 5 remove = hidden + history; twice = refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_doc_remove(d1);
  e := null; begin perform public.hr_intern_doc_remove(d1); exception when others then e := sqlstate; end;
  reset role;
  if e is not null and (select removed_at is not null from public.hr_intern_docs where id = d1)
     and exists (select 1 from public.hr_history where action = 'ลบเอกสารนักศึกษา' and ref = v_a::text) then
    ok := ok + 1; r := r || E'\nPASS 5 remove hides the row + history; removing again refused';
  else bad := bad + 1; r := r || E'\nFAIL 5 remove'; end if;

  -- 6 delete + restore the student teacher keeps the documents
  update public.hr_intern_docs set removed_at = null where id = d1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  if position('_docs' in pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure)) > 0
     and position('insert into public.hr_intern_docs select' in pg_get_functiondef('public.hr_restore(uuid)'::regprocedure)) > 0 then
    ok := ok + 1; r := r || E'\nPASS 6 delete / restore of a student teacher carry the documents';
  else bad := bad + 1; r := r || E'\nFAIL 6 bin patch'; end if;

  -- 7 catalog: definer, search_path '', no anon; RLS + guard
  select count(*) into n from pg_proc where oid in ('public.hr_intern_doc_add(uuid,text,text,text)'::regprocedure, 'public.hr_intern_doc_remove(uuid)'::regprocedure)
    and prosecdef and 'search_path=""' = any(proconfig);
  m := case when has_function_privilege('anon', 'public.hr_intern_doc_add(uuid,text,text,text)', 'execute') or has_function_privilege('anon', 'public.hr_intern_doc_remove(uuid)', 'execute') then 1 else 0 end;
  if n = 2 and m = 0 and (select relrowsecurity from pg_class where oid = 'public.hr_intern_docs'::regclass)
     and exists (select 1 from pg_trigger where tgrelid = 'public.hr_intern_docs'::regclass and tgname = 'zz_readonly_guard')
     and not has_table_privilege('authenticated', 'public.hr_intern_docs', 'insert') and not has_table_privilege('anon', 'public.hr_intern_docs', 'select') then
    ok := ok + 1; r := r || E'\nPASS 7 definer + search_path, no anon, RLS on, guard, select only';
  else bad := bad + 1; r := r || E'\nFAIL 7 catalog ' || n || ' anon ' || m; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
