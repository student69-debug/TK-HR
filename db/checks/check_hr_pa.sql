-- งานส่งเสริม PA (hr_pa): one do-block, rolled back. Two real teacher rows changed inside the test; the PA job = hr_admin inside the test.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t uuid; v_h uuid; v_off uuid; v_p1 uuid; v_p2 uuid; v_r uuid; n int;
begin
  select p.id into v_t from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) order by p.id limit 1;
  select p.id into v_h from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id <> v_t and p.id not in (select user_id from public.hr_roles) order by p.id limit 1;
  select id into v_off from public.profiles where role = 'teacher' and id <> v_t and id <> v_h and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_off, 'hr_admin');
  update public.hr_people set staff_type = 'teacher_gov', position = 'ครู', academic_rank = null, active = true where user_id = v_t returning id into v_p1;
  update public.hr_people set staff_type = 'teacher_gov', position = 'ครูผู้ช่วย', academic_rank = null, active = true where user_id = v_h returning id into v_p2;
  delete from public.hr_pa where person_id in (v_p1, v_p2);

  -- 1–3 คศ.1 saves own row; cannot set the override / note; another person id is ignored
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_pa_save(jsonb_build_object('person_id', v_p2, 'rank_date', '2024-01-15', 'plan', true, 'waiting', 'announce', 'cond', 'english', 'topic', 'หัวข้อทดสอบ', 'due_override', '2030-01-01', 'note', 'x'));
  select count(*) into n from public.hr_pa where person_id = v_p1 and rank_date = '2024-01-15' and plan and waiting = 'announce' and cond = 'english' and due_override is null and note is null;
  select n + count(*) * 10 into n from public.hr_pa where person_id = v_p2;
  if n = 1 then ok := ok + 1; r := r || 'PASS 1 own row saved, override / note / other person ignored' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 ' || n || chr(10); end if;
  begin perform public.hr_pa_save(jsonb_build_object('rank_date', '2999-01-01')); bad := bad + 1; r := r || 'FAIL 2 future date' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 a future rank date is refused' || chr(10); end;
  begin perform public.hr_pa_save(jsonb_build_object('waiting', 'x')); bad := bad + 1; r := r || 'FAIL 3 bad value' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 an unknown status is refused' || chr(10); end;
  begin perform public.hr_pa_round_save(jsonb_build_object('day', '2027-02-01', 'title', 'x')); bad := bad + 1; r := r || 'FAIL 4 teacher made a round' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 a teacher cannot make a round' || chr(10); end;
  reset role;

  -- 5 ครูผู้ช่วย cannot fill
  perform set_config('request.jwt.claims', json_build_object('sub', v_h, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_pa_save(jsonb_build_object('topic', 'x')); bad := bad + 1; r := r || 'FAIL 5 assistant filled' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 ครูผู้ช่วย cannot fill yet' || chr(10); end;
  select count(*) into n from public.hr_pa where person_id = v_p1;
  if n = 0 then ok := ok + 1; r := r || 'PASS 6 another teacher cannot read the row' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 read' || chr(10); end if;
  reset role;

  -- 7–9 the PA job: override, a round with order + notice, delete
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_pa_save(jsonb_build_object('person_id', v_p1, 'rank_date', '2024-01-15', 'plan', true, 'waiting', 'announce', 'cond', 'english', 'topic', 'หัวข้อทดสอบ', 'due_override', '2027-06-30', 'note', 'ตรวจแล้ว'));
  select count(*) into n from public.hr_pa where person_id = v_p1 and due_override = '2027-06-30' and note = 'ตรวจแล้ว';
  if n = 1 then ok := ok + 1; r := r || 'PASS 7 the job sets the due date override and the note' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 override' || chr(10); end if;
  v_r := public.hr_pa_round_save(jsonb_build_object('day', '2027-02-01', 'at_time', '13:30', 'title', 'รอบทดสอบ', 'people', jsonb_build_array(v_p2, v_p1, v_p2)));
  reset role;
  select count(*) into n from public.hr_pa_rounds where id = v_r and people = array[v_p2, v_p1];
  select n + count(*) * 10 into n from public.hr_notices where user_id = v_t and tag = 'hr-pa';
  if n = 11 then ok := ok + 1; r := r || 'PASS 8 round keeps the order (duplicates once) and tells the people' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 round ' || n || chr(10); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_pa_rounds where id = v_r;
  reset role;
  if n = 1 then ok := ok + 1; r := r || 'PASS 9 staff read the rounds' || chr(10); else bad := bad + 1; r := r || 'FAIL 9 rounds read' || chr(10); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_pa_round_delete(v_r);
  reset role;
  select count(*) into n from public.hr_pa_rounds where id = v_r;
  if n = 0 then ok := ok + 1; r := r || 'PASS 10 the job deletes a round' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 delete' || chr(10); end if;

  select count(*) into n from pg_proc where proname in ('hr_pa_save', 'hr_pa_round_save', 'hr_pa_round_delete') and pronamespace = 'public'::regnamespace
    and prosecdef and 'search_path=""' = any(proconfig) and not has_function_privilege('anon', oid, 'execute');
  select n + count(*) * 10 into n from pg_class where relname in ('hr_pa', 'hr_pa_rounds') and relnamespace = 'public'::regnamespace and relrowsecurity;
  select n + count(*) * 100 into n from pg_trigger where tgname = 'zz_readonly_guard' and tgrelid in ('public.hr_pa'::regclass, 'public.hr_pa_rounds'::regclass);
  if n = 223 then ok := ok + 1; r := r || 'PASS 11 catalog: definer + search_path + no anon, RLS, guards' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 catalog ' || n || chr(10); end if;
  select count(*) into n from unnest(private.hr_all_jobs()) j where j = 'pa';
  if n = 1 then ok := ok + 1; r := r || 'PASS 12 pa is a job (team cards / rights)' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 job' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
