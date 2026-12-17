-- check hr_intern_timetable (17 Dec 2026): one do-block, rolled back by the final raise. Run AFTER 20261217110000_hr_intern_timetable.sql (same batch is fine).
-- Actors are picked by role / link only; no names or e-mails are read or printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; j jsonb;
  v_adm uuid; v_mentor uuid; v_people uuid; v_teacher uuid; v_stu uuid; v_semail text; v_stu2 uuid; v_s2email text;
  v_a uuid; v_c uuid; v_today date := private.hr_bkk_today(); v_y int; v_t int; v_p int; s1 uuid;
begin
  select year, term into v_y, v_t from public.tt_periods order by year desc, term desc limit 1;
  select min(period) into v_p from public.tt_periods where year = v_y and term = v_t;
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id
    where p.role = 'teacher' and p.id <> v_adm
      and not exists (select 1 from public.hr_records t where t.kind = 'team' and t.person_id = h.id)
      and not exists (select 1 from public.hr_roles q where q.user_id = p.id) limit 1;
  select id into v_teacher from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = pr.id)
    and not exists (select 1 from public.hr_roles q where q.user_id = pr.id)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_teacher)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu2, v_s2email from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_teacher, v_stu)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id in (v_stu, v_stu2);

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ตาราง', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 10, 'end_date', v_today + 60));
  v_c := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'อีกคน', 'email', v_s2email, 'mentor_id', v_people,
    'start_date', v_today - 10, 'end_date', v_today + 60));
  -- 1 the intern job adds two periods (one with class + place, one plain) and a third on the same cell replaces the first
  j := public.hr_intern_slots_save(v_a, jsonb_build_array(
    jsonb_build_object('day', 1, 'period', v_p, 'subject', 'คณิต <b>', 'grade', 1, 'room', 3, 'place', '321', 'src', 'สมชาย'),
    jsonb_build_object('day', 2, 'period', v_p, 'subject', 'วิทย์')), null);
  j := public.hr_intern_slots_save(v_a, jsonb_build_array(jsonb_build_object('day', 1, 'period', v_p, 'subject', 'คณิตใหม่', 'grade', 2, 'room', 4)), null);
  reset role;
  select count(*) into n from public.hr_intern_slots where intern_id = v_a;
  if n = 2 and exists (select 1 from public.hr_intern_slots where intern_id = v_a and day = 1 and subject = 'คณิตใหม่' and grade = 2 and place is null and year = v_y and term = v_t)
     and exists (select 1 from public.hr_history where ref = v_a::text and action = 'แก้ตารางสอนนักศึกษา') then
    ok := ok + 1; r := r || E'\nPASS 1 intern job adds periods, the same cell is replaced, history line, newest term';
  else bad := bad + 1; r := r || E'\nFAIL 1 rows ' || n; end if;

  -- 2 bad values refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_slots_save(v_a, jsonb_build_array(jsonb_build_object('day', 6, 'period', v_p, 'subject', 'x')), null); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 2a day 6 refused'; else bad := bad + 1; r := r || E'\nFAIL 2a -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_slots_save(v_a, jsonb_build_array(jsonb_build_object('day', 1, 'period', 15, 'subject', 'x')), null); exception when others then e := sqlstate; end;
  if e = 'P0001' or exists (select 1 from public.tt_periods where year = v_y and term = v_t and period = 15) then ok := ok + 1; r := r || E'\nPASS 2b period not in this term refused'; else bad := bad + 1; r := r || E'\nFAIL 2b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_slots_save(v_a, jsonb_build_array(jsonb_build_object('day', 1, 'period', v_p, 'subject', '')), null); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 2c empty subject refused'; else bad := bad + 1; r := r || E'\nFAIL 2c -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_slots_save(v_a, jsonb_build_array(jsonb_build_object('day', 1, 'period', v_p, 'subject', 'x', 'grade', 1)), null); exception when others then e := sqlstate; end;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 2d grade without room refused'; else bad := bad + 1; r := r || E'\nFAIL 2d -> ' || coalesce(e, 'accepted'); end if;
  reset role;

  -- 3 the student teacher (linked) reads own rows + hr_intern_tt, cannot save, cannot read the other intern
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_slots_save(v_c, jsonb_build_array(jsonb_build_object('day', 3, 'period', v_p, 'subject', 'อังกฤษ')), null);
  reset role;
  update public.profiles set role = 'intern' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_slots;
  j := public.hr_intern_tt(v_a);
  e := null; begin perform public.hr_intern_slots_save(v_a, jsonb_build_array(jsonb_build_object('day', 4, 'period', v_p, 'subject', 'x')), null); exception when others then e := sqlstate; end;
  reset role;
  if n = 2 and j is not null and jsonb_array_length(j -> 'slots') = 2 and jsonb_array_length(j -> 'periods') > 0 and (j ->> 'year')::int = v_y then
    ok := ok + 1; r := r || E'\nPASS 3a student teacher reads only own 2 rows and own timetable with period times';
  else bad := bad + 1; r := r || E'\nFAIL 3a rows ' || n || ' tt ' || coalesce(j::text, 'null'); end if;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 3b student teacher cannot save'; else bad := bad + 1; r := r || E'\nFAIL 3b -> ' || coalesce(e, 'accepted'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_tt(v_c);
  reset role;
  if j is null then ok := ok + 1; r := r || E'\nPASS 3c student teacher gets null for another intern'; else bad := bad + 1; r := r || E'\nFAIL 3c other intern readable'; end if;

  -- 4 the mentor reads both mentees, cannot save; an unrelated teacher reads nothing
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_slots;
  e := null; begin perform public.hr_intern_slots_save(v_a, '[]'::jsonb, array[gen_random_uuid()]); exception when others then e := sqlstate; end;
  reset role;
  if n = 3 and e = '42501' then ok := ok + 1; r := r || E'\nPASS 4a mentor reads both mentees (3 rows) and cannot save'; else bad := bad + 1; r := r || E'\nFAIL 4a rows ' || n || ' save ' || coalesce(e, 'accepted'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_slots;
  j := public.hr_intern_tt(v_a);
  reset role;
  if n = 0 and j is null then ok := ok + 1; r := r || E'\nPASS 4b unrelated teacher reads nothing'; else bad := bad + 1; r := r || E'\nFAIL 4b rows ' || n; end if;

  -- 5 remove one period; remove of another intern's id does nothing
  select id into s1 from public.hr_intern_slots where intern_id = v_c limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_slots_save(v_a, '[]'::jsonb, array[s1]);
  reset role;
  if (j ->> 'removed')::int = 0 and exists (select 1 from public.hr_intern_slots where id = s1) then ok := ok + 1; r := r || E'\nPASS 5a another intern''s period is not removed'; else bad := bad + 1; r := r || E'\nFAIL 5a'; end if;
  select id into s1 from public.hr_intern_slots where intern_id = v_a and day = 2;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_slots_save(v_a, '[]'::jsonb, array[s1]);
  reset role;
  if (j ->> 'removed')::int = 1 and not exists (select 1 from public.hr_intern_slots where id = s1) then ok := ok + 1; r := r || E'\nPASS 5b own period removed'; else bad := bad + 1; r := r || E'\nFAIL 5b'; end if;

  -- 6 delete + restore keeps the timetable
  update auth.users set encrypted_password = extensions.crypt('Chk-pass-1', extensions.gen_salt('bf')) where id = v_adm;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if public.hr_intern_delete(v_a, 'Chk-pass-1') = 'ok' then
    reset role;
    select count(*) into n from public.hr_intern_slots where intern_id = v_a;
    if n = 0 and jsonb_array_length((select row_data -> '_slots' from private.hr_trash where id = v_a)) = 1 then ok := ok + 1; r := r || E'\nPASS 6a delete keeps the period in the trash row';
    else bad := bad + 1; r := r || E'\nFAIL 6a rows ' || n; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.hr_restore(v_a);
    reset role;
    if exists (select 1 from public.hr_intern_slots where intern_id = v_a and subject = 'คณิตใหม่') then ok := ok + 1; r := r || E'\nPASS 6b restore brings the period back';
    else bad := bad + 1; r := r || E'\nFAIL 6b'; end if;
  else reset role; bad := bad + 1; r := r || E'\nFAIL 6 delete refused'; end if;

  -- 7 catalog
  select count(*) into n from pg_proc p where p.oid in ('public.hr_intern_tt(uuid)'::regprocedure, 'public.hr_intern_slots_save(uuid,jsonb,uuid[])'::regprocedure)
    and p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute');
  if n = 2 then ok := ok + 1; r := r || E'\nPASS 7a both RPCs definer, search_path '''', no anon'; else bad := bad + 1; r := r || E'\nFAIL 7a ' || n; end if;
  if (select relrowsecurity from pg_class where oid = 'public.hr_intern_slots'::regclass)
     and not has_table_privilege('authenticated', 'public.hr_intern_slots', 'insert') and not has_table_privilege('anon', 'public.hr_intern_slots', 'select')
     and exists (select 1 from pg_trigger where tgrelid = 'public.hr_intern_slots'::regclass and tgname = 'zz_readonly_guard')
     and (select count(*) from pg_policies where tablename = 'hr_intern_slots') = 2 then
    ok := ok + 1; r := r || E'\nPASS 7b table: RLS, select only, no anon, guard, 2 policies';
  else bad := bad + 1; r := r || E'\nFAIL 7b table'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
