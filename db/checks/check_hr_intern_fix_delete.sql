-- check hr_intern_fix_delete (20 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- The password check is swapped for a stand-in ('right' = ok) inside the block only, so the success path can run without a real password.
-- Actors picked by role only; errors reported as sqlstate only.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; t text;
  v_adm uuid; v_tch uuid; v_stu uuid; v_semail text; v_a uuid; v_today date := private.hr_bkk_today();
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); p1 uuid := gen_random_uuid();
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm and not exists (select 1 from public.hr_interns i where i.user_id = pr.id)
    and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
    and not exists (select 1 from public.hr_records x join public.hr_people h on h.id = x.person_id where h.user_id = pr.id and x.kind = 'team') limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_tch)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ลบคำขอ', 'email', v_semail, 'start_date', v_today - 10, 'end_date', v_today + 10));
  reset role;
  insert into public.hr_intern_fixes (id, intern_id, day, kind, in_time, reason, files, status, by_name) values
    (c1, v_a, v_today - 2, 'in', '07:30', 'ทดสอบ', array[v_a || '/fix-1.jpg'], 'cancelled', 'ทดสอบ'),
    (c2, v_a, v_today - 3, 'in', '07:30', 'ทดสอบ', array[v_a || '/fix-2.jpg'], 'cancelled', 'ทดสอบ'),
    (p1, v_a, v_today - 4, 'in', '07:30', 'ทดสอบ', array[v_a || '/fix-3.jpg'], 'pending', 'ทดสอบ');

  -- 1 a teacher who is not the mentor / intern job is refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_fix_delete(c1, 'x'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 1 unrelated teacher refused'; else bad := bad + 1; r := r || E'\nFAIL 1 got ' || e; end if;

  -- 2 wrong password (the real check): nothing deleted
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  t := public.hr_intern_fix_delete(c1, 'not-the-password-' || gen_random_uuid());
  reset role;
  if t = 'bad_password' and exists (select 1 from public.hr_intern_fixes where id = c1) then ok := ok + 1; r := r || E'\nPASS 2 wrong password = bad_password, kept';
  else bad := bad + 1; r := r || E'\nFAIL 2 got ' || coalesce(t, 'null'); end if;

  -- stand-in password check for the rest of the block (rolled back)
  execute $f$create or replace function private.hr_check_password(p_password text, p_what text) returns text
    language sql security definer set search_path = '' as $g$ select case when p_password = 'right' then 'ok' else 'bad_password' end $g$ $f$;

  -- 3 a pending request cannot be deleted
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_fix_delete(p1, 'right'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 3 pending request refused'; else bad := bad + 1; r := r || E'\nFAIL 3 got ' || e; end if;

  -- 4 the intern job deletes a cancelled one: gone, in the bin with a label, one history line
  set local role authenticated;
  t := public.hr_intern_fix_delete(c1, 'right');
  reset role;
  if t = 'ok' and not exists (select 1 from public.hr_intern_fixes where id = c1)
     and exists (select 1 from private.hr_trash where id = c1 and kind = 'intern_fix' and row_data ->> 'first_name' like 'คำขอลงเวลาย้อนหลัง · %')
     and exists (select 1 from public.hr_history where ref = c1::text and action = 'ลบคำขอลงเวลาย้อนหลังที่ยกเลิกแล้ว') then
    ok := ok + 1; r := r || E'\nPASS 4 deleted, in the bin, history line';
  else bad := bad + 1; r := r || E'\nFAIL 4 got ' || coalesce(t, 'null'); end if;

  -- 5 bin list: the intern job sees it with its label, the unrelated teacher does not
  set local role authenticated;
  select count(*) into n from public.hr_trash_list() l where l.id = c1 and l.kind = 'intern_fix' and l.name like 'คำขอลงเวลาย้อนหลัง · %';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select n * 10 + count(*) into n from public.hr_trash_list() l where l.id = c1;
  reset role;
  if n = 10 then ok := ok + 1; r := r || E'\nPASS 5 bin list: intern job yes, teacher no'; else bad := bad + 1; r := r || E'\nFAIL 5 got ' || n; end if;

  -- 6 restore by the intern job: back as cancelled
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_restore(c1);
  reset role;
  if exists (select 1 from public.hr_intern_fixes where id = c1 and status = 'cancelled') and not exists (select 1 from private.hr_trash where id = c1) then
    ok := ok + 1; r := r || E'\nPASS 6 restored as cancelled'; else bad := bad + 1; r := r || E'\nFAIL 6'; end if;

  -- 7 the student teacher deletes an own cancelled request
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin t := public.hr_intern_fix_delete(c2, 'right'); exception when others then t := sqlstate; end;
  reset role;
  if t = 'ok' and not exists (select 1 from public.hr_intern_fixes where id = c2) then ok := ok + 1; r := r || E'\nPASS 7 student teacher deletes own cancelled';
  else bad := bad + 1; r := r || E'\nFAIL 7 got ' || coalesce(t, 'null'); end if;

  -- 8 catalog: definer, search_path '', anon cannot run it
  if (select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p where p.oid = 'public.hr_intern_fix_delete(uuid,text)'::regprocedure)
     and not has_function_privilege('anon', 'public.hr_intern_fix_delete(uuid,text)', 'execute')
     and has_function_privilege('authenticated', 'public.hr_intern_fix_delete(uuid,text)', 'execute') then
    ok := ok + 1; r := r || E'\nPASS 8 definer + search_path, no anon'; else bad := bad + 1; r := r || E'\nFAIL 8 catalog'; end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
