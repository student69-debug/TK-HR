-- TK HR สิทธิ์ตามงาน (migration hr_job_rights) behaviour check: one do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- Three teachers with a registry row and no TK HR role: A is assigned to งานการลา, C to ประกาศ, B to nothing (assignments inserted inside the test only).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_a uuid; v_b uuid; v_c uuid; v_adm uuid; pa uuid; pc uuid; pb uuid; n int; m int; j text[];
begin
  select p.id, h.id into v_a, pa from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) order by p.id limit 1;
  select p.id, h.id into v_b, pb from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) and p.id <> v_a order by p.id limit 1;
  select p.id, h.id into v_c, pc from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) and p.id not in (v_a, v_b) order by p.id limit 1;
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  insert into public.hr_records (kind, person_id, title, status, data, by_name) values
    ('team', pa, 'เจ้าหน้าที่', 'open', '{"job":"leave","role":"staff"}', 'test'), ('team', pc, 'เจ้าหน้าที่', 'open', '{"job":"news","role":"staff"}', 'test');

  -- A: งานการลา
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_my_jobs();
  if j = array['leave'] then ok := ok + 1; r := r || 'PASS 1 hr_my_jobs = {leave}' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 jobs ' || coalesce(j::text, 'null') || chr(10); end if;
  begin perform public.hr_holiday_set('2099-01-02', 'ทดสอบ'); ok := ok + 1; r := r || 'PASS 2 leave job sets a holiday' || chr(10);
  exception when others then bad := bad + 1; r := r || 'FAIL 2 holiday ' || sqlerrm || chr(10); end;
  select count(*) into n from public.hr_leaves;
  reset role; select count(*) into m from public.hr_leaves;
  if n = m then ok := ok + 1; r := r || 'PASS 3 leave job reads every leave (' || n || ')' || chr(10); else bad := bad + 1; r := r || 'FAIL 3 reads ' || n || ' of ' || m || chr(10); end if;
  set local role authenticated;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'news', 'title', 'x')); bad := bad + 1; r := r || 'FAIL 4 leave job wrote news' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 leave job cannot write news' || chr(10); end;
  begin perform public.hr_person_save(jsonb_build_object('id', pb, 'first_name', 'x')); bad := bad + 1; r := r || 'FAIL 5 leave job edited a person' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 leave job cannot edit another person' || chr(10); end;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'team', 'title', 'หัวหน้างาน', 'person_id', pa, 'data', jsonb_build_object('job', 'news', 'role', 'head')));
    bad := bad + 1; r := r || 'FAIL 6 assigned self to a job' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 6 only the admin assigns people (no self-granting)' || chr(10); end;
  select count(*) into n from public.hr_history;
  if n = 0 then ok := ok + 1; r := r || 'PASS 7 hr_history admin only' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 reads history ' || n || chr(10); end if;
  select count(*) into n from public.hr_people where user_id is distinct from v_a;
  if n = 0 then ok := ok + 1; r := r || 'PASS 8 leave job does not read the registry' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 registry ' || n || chr(10); end if;
  reset role;

  -- B: no job
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_holiday_set('2099-01-03', 'x'); bad := bad + 1; r := r || 'FAIL 9 teacher set a holiday' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 a teacher without a job cannot set a holiday' || chr(10); end;
  select count(*) into n from public.hr_leaves where user_id <> v_b;
  if n = 0 then ok := ok + 1; r := r || 'PASS 10 a teacher reads only own leaves' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 ' || n || chr(10); end if;
  if public.hr_my_jobs() = '{}'::text[] then ok := ok + 1; r := r || 'PASS 11 no jobs' || chr(10); else bad := bad + 1; r := r || 'FAIL 11' || chr(10); end if;
  reset role;

  -- C: ประกาศ
  perform set_config('request.jwt.claims', json_build_object('sub', v_c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'news', 'title', 'ประกาศทดสอบ', 'data', jsonb_build_object('body', 'x'))); ok := ok + 1; r := r || 'PASS 12 news job writes news' || chr(10);
  exception when others then bad := bad + 1; r := r || 'FAIL 12 ' || sqlerrm || chr(10); end;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'docs', 'title', 'x')); bad := bad + 1; r := r || 'FAIL 13 news job wrote docs' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 13 news job cannot write docs' || chr(10); end;
  reset role;

  -- admin
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if cardinality(public.hr_my_jobs()) = 20 then ok := ok + 1; r := r || 'PASS 14 admin has all 20 jobs' || chr(10); else bad := bad + 1; r := r || 'FAIL 14' || chr(10); end if;
  begin perform public.hr_set_roles(v_b, array['hr_officer']); bad := bad + 1; r := r || 'FAIL 15 hr_officer still accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 15 hr_officer is no longer a role' || chr(10); end;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'team', 'title', 'x', 'person_id', pb, 'data', jsonb_build_object('job', 'nope', 'role', 'staff')));
    bad := bad + 1; r := r || 'FAIL 16 unknown job saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 16 unknown job refused' || chr(10); end;
  reset role;

  -- catalog: no function still calls hr_officer(); new helpers definer + search_path, no anon
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname in ('public', 'private') and p.prosrc like '%hr_officer()%' and p.proname <> 'hr_officer';
  if n = 0 then ok := ok + 1; r := r || 'PASS 17 no caller of hr_officer() left' || chr(10); else bad := bad + 1; r := r || 'FAIL 17 callers ' || n || chr(10); end if;
  select count(*) into n from pg_proc where oid in ('private.hr_jobs()'::regprocedure, 'private.hr_job(text)'::regprocedure, 'public.hr_my_jobs()'::regprocedure,
      'private.hr_job_users(text)'::regprocedure) and prosecdef and 'search_path=""' = any(proconfig) and not has_function_privilege('anon', oid, 'execute');
  if n = 4 then ok := ok + 1; r := r || 'PASS 18 helpers definer, search_path, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 18 ' || n || chr(10); end if;
  if not has_function_privilege('authenticated', 'private.hr_job_users(text)', 'execute') then ok := ok + 1; r := r || 'PASS 19 hr_job_users not callable by users' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 19' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
