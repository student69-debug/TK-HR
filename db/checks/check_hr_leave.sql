-- TK HR งานการลา behaviour check: one do-block, everything rolled back (ends with ROLLED BACK on purpose).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_t1 uuid; v_t2 uuid; v_id uuid; n int; d numeric;
  v_mon date := (now() at time zone 'Asia/Bangkok')::date - (extract(isodow from (now() at time zone 'Asia/Bangkok')::date)::int - 1) + 7;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_t1 from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) limit 1;
  select id into v_t2 from public.profiles where role = 'teacher' and id <> v_t1 and id not in (select user_id from public.hr_roles) limit 1;

  -- teacher 1 files Mon–Sun next week = 5 work days
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_id := public.hr_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_mon, 'end_date', v_mon + 6, 'reason', 'ทดสอบ'));
  select days into d from public.hr_leaves where id = v_id;
  if d = 5 then ok := ok + 1; r := r || 'PASS 1 days counted in the database (Mon–Sun = 5)' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 days ' || d || chr(10); end if;
  begin perform public.hr_leave_save(jsonb_build_object('kind', 'personal', 'start_date', v_mon + 1, 'end_date', v_mon + 1)); bad := bad + 1; r := r || 'FAIL 2 overlap accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 overlapping leave refused' || chr(10); end;
  begin perform public.hr_leave_save(jsonb_build_object('kind', 'sick', 'start_date', v_mon + 14, 'end_date', v_mon + 15, 'half', 'am')); bad := bad + 1; r := r || 'FAIL 3 half on 2 days' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 half day only for one day' || chr(10); end;
  begin perform public.hr_leave_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 4 own approve' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 cannot approve own leave' || chr(10); end;

  -- teacher 2 sees nothing, cannot act
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_leaves where id = v_id;
  if n = 0 then ok := ok + 1; r := r || 'PASS 5 another teacher cannot read the leave' || chr(10); else bad := bad + 1; r := r || 'FAIL 5 reads' || chr(10); end if;
  begin perform public.hr_leave_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 6 teacher approved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 6 a teacher cannot approve' || chr(10); end;

  -- hr admin checks + approves
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_leave_action(v_id, 'check', null);
  begin perform public.hr_leave_action(v_id, 'reject', null); bad := bad + 1; r := r || 'FAIL 7 reject without reason' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 7 reject needs a reason' || chr(10); end;
  perform public.hr_leave_action(v_id, 'approve', 'ok');
  select count(*) into n from public.hr_leaves where id = v_id and status = 'approved' and approve_by = v_adm and jsonb_array_length(log) = 3;
  if n = 1 then ok := ok + 1; r := r || 'PASS 8 officer check + approver approve, logged' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 approve' || chr(10); end if;
  reset role;

  -- owner cannot cancel an approved leave
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_leave_action(v_id, 'cancel', null); bad := bad + 1; r := r || 'FAIL 9 cancelled approved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 owner cannot cancel an approved leave' || chr(10); end;
  reset role;

  -- catalog
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and (p.proname like 'hr_leave%' or p.proname = 'hr_holiday_set') and (not p.prosecdef or not ('search_path=""' = any(p.proconfig)) or has_function_privilege('anon', p.oid, 'execute'));
  if n = 0 then ok := ok + 1; r := r || 'PASS 10 leave functions: definer, search_path empty, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 functions ' || n || chr(10); end if;
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname in ('hr_leaves', 'hr_holidays')
    and (not c.relrowsecurity or has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert')
         or not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard'));
  if n = 0 then ok := ok + 1; r := r || 'PASS 11 tables: RLS on, no anon, no direct writes, readonly guard' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 tables' || chr(10); end if;
  select count(*) into n from storage.buckets where id = 'hr-leave' and not public;
  if n = 1 then ok := ok + 1; r := r || 'PASS 12 bucket hr-leave is private' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 bucket' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, chr(10) || r;
end $$;
