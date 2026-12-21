-- check hr_intern_work_delete (21 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Made-up student teacher + one duty with a picture + one approved help record; password check swapped for a stand-in after check 2.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; t text;
  v_adm uuid; v_tch uuid; v_a uuid; v_today date := private.hr_bkk_today(); d1 uuid := gen_random_uuid(); h1 uuid := gen_random_uuid();
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm and not exists (select 1 from public.hr_interns i where i.user_id = pr.id)
    and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
    and not exists (select 1 from public.hr_records x join public.hr_people p on p.id = x.person_id where p.user_id = pr.id and x.kind = 'team') limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ลบเวร', 'start_date', v_today - 10, 'end_date', v_today + 10));
  reset role;
  insert into public.hr_intern_duties (id, intern_id, day, start_time, end_time, place, photo, done_at) values (d1, v_a, v_today - 1, '07:00', '08:00', 'ทดสอบประตู', v_a || '/duty-1.jpg', now());
  insert into public.hr_intern_helps (id, intern_id, dept, teacher_id, teacher_name, task, periods, status, sign) values (h1, v_a, 'academic', v_tch, 'ทดสอบ', 'ทดสอบงาน', 1, 'approved', v_a || '/helpsign-1.jpg');

  -- 1 a teacher without the intern job is refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_work_delete('duty', d1, 'x'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 1 teacher refused'; else bad := bad + 1; r := r || E'\nFAIL 1 got ' || e; end if;

  -- 2 wrong password (the real check): kept
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  t := public.hr_intern_work_delete('duty', d1, 'not-the-password-' || gen_random_uuid());
  reset role;
  if t = 'bad_password' and exists (select 1 from public.hr_intern_duties where id = d1) then ok := ok + 1; r := r || E'\nPASS 2 wrong password, kept';
  else bad := bad + 1; r := r || E'\nFAIL 2 got ' || coalesce(t, 'null'); end if;

  execute $f$create or replace function private.hr_check_password(p_password text, p_what text) returns text
    language sql security definer set search_path = '' as $g$ select case when p_password = 'right' then 'ok' else 'bad_password' end $g$ $f$;

  -- 3 duty with a picture + help record deleted: in the bin, history lines
  set local role authenticated;
  t := public.hr_intern_work_delete('duty', d1, 'right') || '/' || public.hr_intern_work_delete('help', h1, 'right');
  reset role;
  if t = 'ok/ok' and not exists (select 1 from public.hr_intern_duties where id = d1) and not exists (select 1 from public.hr_intern_helps where id = h1)
     and (select count(*) from private.hr_trash where id in (d1, h1) and kind = 'intern_work') = 2
     and (select count(*) from public.hr_history where ref in (d1::text, h1::text) and action in ('ลบเวรนักศึกษา', 'ลบบันทึกการช่วยงานฝ่าย')) = 2 then
    ok := ok + 1; r := r || E'\nPASS 3 both deleted into the bin with history';
  else bad := bad + 1; r := r || E'\nFAIL 3 got ' || coalesce(t, 'null'); end if;

  -- 4 bin list: intern job sees both with a label, the teacher none
  set local role authenticated;
  select count(*) into n from public.hr_trash_list() l where l.id in (d1, h1) and l.kind = 'intern_work' and (l.name like 'เวร · %' or l.name like 'ช่วยงานฝ่าย · %');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select n * 10 + count(*) into n from public.hr_trash_list() l where l.id in (d1, h1);
  reset role;
  if n = 20 then ok := ok + 1; r := r || E'\nPASS 4 bin list: job yes, teacher no'; else bad := bad + 1; r := r || E'\nFAIL 4 got ' || n; end if;

  -- 5 the teacher cannot restore, the job restores both as they were
  set local role authenticated;
  begin perform public.hr_restore(d1); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_restore(d1); perform public.hr_restore(h1);
  reset role;
  if e = '42501' and exists (select 1 from public.hr_intern_duties where id = d1 and photo is not null) and exists (select 1 from public.hr_intern_helps where id = h1 and status = 'approved')
     and not exists (select 1 from private.hr_trash where id in (d1, h1)) then ok := ok + 1; r := r || E'\nPASS 5 restore: teacher refused, job restores both';
  else bad := bad + 1; r := r || E'\nFAIL 5 e=' || e; end if;

  -- 6 unknown kind refused
  set local role authenticated;
  begin perform public.hr_intern_work_delete('other', d1, 'right'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = '22023' then ok := ok + 1; r := r || E'\nPASS 6 unknown kind refused'; else bad := bad + 1; r := r || E'\nFAIL 6 got ' || e; end if;

  -- 7 catalog
  if (select p.prosecdef and 'search_path=""' = any(p.proconfig) from pg_proc p where p.oid = 'public.hr_intern_work_delete(text,uuid,text)'::regprocedure)
     and not has_function_privilege('anon', 'public.hr_intern_work_delete(text,uuid,text)', 'execute')
     and has_function_privilege('authenticated', 'public.hr_intern_work_delete(text,uuid,text)', 'execute') then
    ok := ok + 1; r := r || E'\nPASS 7 definer + search_path, no anon'; else bad := bad + 1; r := r || E'\nFAIL 7 catalog'; end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
