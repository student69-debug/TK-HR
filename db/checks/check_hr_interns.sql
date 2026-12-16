-- TK HR round 5 (ฝึกประสบการณ์วิชาชีพ) behaviour check: one do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- Uses real accounts only inside the block: a teacher (mentor), another teacher, a pending account (as the student teacher), an hr officer.
do $$
declare r text := ''; ok int := 0; bad int := 0;
  v_off uuid; v_mentor uuid; v_other uuid; v_pend uuid; v_pemail text; v_people uuid; v_in uuid; n int; j jsonb; v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select user_id into v_off from public.hr_roles where role in ('hr_admin', 'hr_officer') limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select id into v_other from public.profiles where role = 'teacher' and id <> v_mentor limit 1;
  select id, email into v_pend, v_pemail from public.profiles where role = 'pending' and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  if v_pend is null then
    -- no pending account: borrow another teacher inside the block (rolled back)
    select id, email into v_pend, v_pemail from public.profiles where role = 'teacher' and id not in (v_mentor, v_other) limit 1;
    update public.profiles set role = 'pending' where id = v_pend;
  end if;

  -- officer registers a student teacher with that e-mail, mentor = v_people
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_in := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'นักศึกษา', 'email', v_pemail, 'mentor_id', v_people, 'year', 2569, 'term', 2,
    'start_date', v_today - 3, 'end_date', v_today + 30));
  select count(*) into n from public.hr_interns where id = v_in and user_id = v_pend;
  if n = 1 then ok := ok + 1; r := r || 'PASS 1 officer save links the pending account by e-mail' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 link' || chr(10); end if;

  -- the student teacher
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pend, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_me();
  if j ->> 'id' = v_in::text and not (j ? 'note') then ok := ok + 1; r := r || 'PASS 2 hr_intern_me returns own row without the note' || chr(10); else bad := bad + 1; r := r || 'FAIL 2 intern_me' || chr(10); end if;
  -- since migration hr_intern_checkin a check-in needs the student teacher's own picture (no area set inside this block = flag nogeo)
  reset role; delete from public.hr_intern_site where id = 1; set local role authenticated;
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_in || '/in-1765790000000.jpg', v_pend::text);
  perform public.hr_intern_check('in', jsonb_build_object('photo', v_in || '/in-1765790000000.jpg'));
  perform public.hr_intern_log_save(jsonb_build_object('week_start', v_today - (extract(isodow from v_today)::int - 1), 'taught', 'สอนทดสอบ'));
  select count(*) into n from public.hr_interns;
  if n = 1 then ok := ok + 1; r := r || 'PASS 3 student teacher reads only own intern row' || chr(10); else bad := bad + 1; r := r || 'FAIL 3 reads ' || n || chr(10); end if;
  select (select count(*) from public.hr_people) + (select count(*) from public.students) + (select count(*) from public.hr_history) + (select count(*) from public.hr_roles) into n;
  if n = 0 then ok := ok + 1; r := r || 'PASS 4 student teacher reads 0 rows of staff / students / history' || chr(10); else bad := bad + 1; r := r || 'FAIL 4 reads ' || n || chr(10); end if;
  begin perform public.hr_intern_save(jsonb_build_object('first_name', 'x')); bad := bad + 1; r := r || 'FAIL 5 student teacher could save' || chr(10);
  exception when insufficient_privilege then ok := ok + 1; r := r || 'PASS 5 student teacher cannot register interns' || chr(10); end;
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_in || '/in-1765790000009.jpg', v_pend::text);
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_in || '/in-1765790000009.jpg')); bad := bad + 1; r := r || 'FAIL 6 checked in twice' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 6 one check-in a day' || chr(10); end;

  -- the mentor sees and reviews; another teacher sees nothing
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_logs where intern_id = v_in;
  if n = 1 then ok := ok + 1; r := r || 'PASS 7 mentor reads the log' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 mentor reads ' || n || chr(10); end if;
  perform public.hr_intern_review((select id from public.hr_intern_logs where intern_id = v_in), 'ดี');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select (select count(*) from public.hr_interns where id = v_in) + (select count(*) from public.hr_intern_days where intern_id = v_in) + (select count(*) from public.hr_intern_logs where intern_id = v_in) into n;
  if n = 0 then ok := ok + 1; r := r || 'PASS 8 another teacher reads nothing of it' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 other reads ' || n || chr(10); end if;
  begin perform public.hr_intern_review((select id from public.hr_intern_logs limit 1), 'x'); bad := bad + 1; r := r || 'FAIL 9 other teacher reviewed' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 another teacher cannot review' || chr(10); end;

  -- the reviewed log is locked for the student teacher
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pend, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_log_save(jsonb_build_object('week_start', v_today - (extract(isodow from v_today)::int - 1), 'taught', 'แก้')); bad := bad + 1; r := r || 'FAIL 10 edited a reviewed log' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 10 reviewed log cannot be edited' || chr(10); end;
  reset role;

  -- catalog: definer, search_path '', no anon
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname like 'hr_intern%' and (not p.prosecdef or not ('search_path=""' = any(p.proconfig)) or has_function_privilege('anon', p.oid, 'execute'));
  if n = 0 then ok := ok + 1; r := r || 'PASS 11 hr_intern* functions: definer, search_path empty, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 functions ' || n || chr(10); end if;
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname like 'hr_intern%' and c.relkind = 'r'
    and (not c.relrowsecurity or has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'insert')
         or not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard'));
  if n = 0 then ok := ok + 1; r := r || 'PASS 12 tables: RLS on, no anon, no direct writes, readonly guard' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 tables ' || n || chr(10); end if;
  select count(*) into n from public.registry_history where at > now() - interval '1 minute' and action ilike '%นักศึกษา%';
  if n = 0 then ok := ok + 1; r := r || 'PASS 13 nothing written to Student Life history' || chr(10); else bad := bad + 1; r := r || 'FAIL 13 registry_history ' || n || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, chr(10) || r;
end $$;
