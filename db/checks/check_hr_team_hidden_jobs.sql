-- Check hr_team_hidden_jobs (one block, rolled back). Reports sqlstate / counts only.
do $$
declare
  r text := '';
  v_admin uuid; v_teacher uuid; v_pid uuid; v_id uuid; n int;
begin
  select user_id into v_admin from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id into v_teacher from public.profiles p
   where p.role = 'teacher' and p.id <> v_admin
     and not exists (select 1 from public.hr_roles x where x.user_id = p.id) limit 1;
  select id into v_pid from public.hr_people where user_id is distinct from v_teacher and user_id is distinct from v_admin and active limit 1;
  insert into public.hr_records (kind, person_id, title, data, status, by_user, by_name)
  values ('team', v_pid, 'ทดสอบ', jsonb_build_object('job','evaluate','role','staff'), 'open', v_admin, 'check')
  returning id into v_id;
  insert into public.hr_records (kind, person_id, title, data, status, by_user, by_name)
  values ('team', v_pid, 'ทดสอบ', jsonb_build_object('job','leave','role','staff'), 'open', v_admin, 'check');

  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_records where id = v_id;
  r := r || case when n = 0 then 'PASS' else 'FAIL' end || ' 1 teacher cannot see a hidden-job team row' || E'\n';
  select count(*) into n from public.hr_records where kind = 'team' and person_id = v_pid and data->>'job' = 'leave' and by_name = 'check';
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' 2 teacher still sees other team rows' || E'\n';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_records where id = v_id;
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' 3 hr_admin sees the hidden-job row' || E'\n';
  reset role;

  select count(*) into n from pg_policies where tablename = 'hr_records' and policyname = 'hidden jobs: hr team' and permissive = 'RESTRICTIVE';
  r := r || case when n = 1 then 'PASS' else 'FAIL' end || ' 4 restrictive policy present' || E'\n';
  raise exception 'ROLLED BACK %', r;
end $$;
