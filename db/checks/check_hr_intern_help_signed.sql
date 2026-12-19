-- check hr_intern_help_signed (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Run AFTER 20261219090000_hr_intern_help_signed.sql. Actors picked by role only; errors reported as sqlstate only.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; j text; n int; m int;
  v_adm uuid; v_tch uuid; v_stu uuid; v_semail text; v_a uuid; v_today date := private.hr_bkk_today(); h1 uuid; sg text; sg2 text; v_before int;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_tch)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ลายเซ็น', 'email', v_semail, 'start_date', v_today - 10, 'end_date', v_today + 10));
  reset role;
  sg := v_a || '/helpsign-1766100000001.jpg'; sg2 := v_a || '/helpsign-1766100000002.jpg';
  select count(*) into v_before from public.hr_notices where user_id = v_tch;

  -- 1 the student teacher may upload helpsign-* into the own folder; a teacher may not use that rule
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := case when private.hr_intern_upload_ok(sg) and not private.hr_intern_upload_ok(gen_random_uuid() || '/helpsign-1766100000001.jpg') then 1 else 0 end;
  reset role;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 1 student teacher may upload helpsign into the own folder only';
  else bad := bad + 1; r := r || E'\nFAIL 1 upload rule'; end if;

  -- 2 save without / with a file that is not theirs = refused; with own signature = approved at once, no notice to the teacher
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', sg, v_stu::text), ('hr-intern', sg2, v_tch::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_help_save(jsonb_build_object('dept', 'budget', 'teacher_id', v_tch, 'task', 'ช่วย', 'periods', 2)); exception when others then e := sqlstate; end;
  j := null; begin perform public.hr_intern_help_save(jsonb_build_object('dept', 'budget', 'teacher_id', v_tch, 'task', 'ช่วย', 'periods', 2, 'sign', sg2)); exception when others then j := sqlstate; end;
  h1 := public.hr_intern_help_save(jsonb_build_object('dept', 'budget', 'teacher_id', v_tch, 'task', 'จัดเอกสาร', 'periods', 2, 'sign', sg));
  reset role;
  if e is not null and j is not null and h1 is not null
     and (select status = 'approved' and sign = sg and decide_at is not null and abs(extract(epoch from at - now())) < 60 from public.hr_intern_helps where id = h1)
     and (select count(*) from public.hr_notices where user_id = v_tch) = v_before then
    ok := ok + 1; r := r || E'\nPASS 2 no / someone else''s signature refused; own signature = approved at save time; teacher not notified';
  else bad := bad + 1; r := r || E'\nFAIL 2 nosign ' || coalesce(e, 'accepted') || ' other ' || coalesce(j, 'accepted') || ' h1 ' || coalesce(h1::text, 'null'); end if;

  -- 3 the same signature cannot be used twice
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_help_save(jsonb_build_object('dept', 'general', 'teacher_id', v_tch, 'task', 'ยกของ', 'periods', 1, 'sign', sg)); exception when others then e := sqlstate; end;
  reset role;
  if e is not null then ok := ok + 1; r := r || E'\nPASS 3 a used signature is refused';
  else bad := bad + 1; r := r || E'\nFAIL 3 reused signature accepted'; end if;

  -- 4 catalog: definer, search_path '', no anon
  select count(*) into n from pg_proc where oid = 'public.hr_intern_help_save(jsonb)'::regprocedure and prosecdef and 'search_path=""' = any(proconfig);
  m := case when has_function_privilege('anon', 'public.hr_intern_help_save(jsonb)', 'execute') then 1 else 0 end;
  if n = 1 and m = 0 then ok := ok + 1; r := r || E'\nPASS 4 definer + search_path, anon cannot run it';
  else bad := bad + 1; r := r || E'\nFAIL 4 catalog ' || n || ' anon ' || m; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
