-- check hr_intern_fix_in_out (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Back-dated requests = arrival OR departure, 2 per day when both were forgotten; departure approved alone writes only its time;
-- only the intern job / hr_admin read every student teacher (an hr_approver without the job does not), mentors read their own.
-- Actors are picked by role / link only; errors are reported by sqlstate, no names or e-mails are printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; m int;
  v_adm uuid; v_mentor uuid; v_people uuid; v_other uuid; v_stu uuid; v_semail text;
  v_a uuid; v_today date := private.hr_bkk_today(); f1 text; f2 text; f3 text; f4 text; x1 uuid; x2 uuid; v_d public.hr_intern_days;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id
    where p.role = 'teacher' and p.id <> v_adm and not exists (select 1 from public.hr_roles q where q.user_id = p.id)
      and not exists (select 1 from public.hr_records t where t.kind = 'team' and t.person_id = h.id) limit 1;
  select id into v_other from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor)
    and not exists (select 1 from public.hr_roles q where q.user_id = pr.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = pr.id)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_other)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'มากลับ', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  reset role;
  f1 := v_a || '/fix-1765790000011.jpg'; f2 := v_a || '/fix-1765790000012.jpg'; f3 := v_a || '/fix-1765790000013.jpg'; f4 := v_a || '/fix-1765790000014.jpg';
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', f1, v_stu::text), ('hr-intern', f2, v_stu::text), ('hr-intern', f3, v_stu::text), ('hr-intern', f4, v_stu::text);

  -- the student teacher
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_me();
  -- 1 'both' is no longer accepted
  begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 5, 'kind', 'both', 'in_time', '07:30', 'out_time', '16:00', 'reason', 'ลืม', 'files', jsonb_build_array(f1)));
    r := r || E'\nFAIL 1 both accepted'; bad := bad + 1;
  exception when others then r := r || E'\nPASS 1 both refused'; ok := ok + 1; end;
  -- 2 departure without any arrival refused
  begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 5, 'kind', 'out', 'out_time', '16:00', 'reason', 'ลืม', 'files', jsonb_build_array(f1)));
    r := r || E'\nFAIL 2 out without arrival accepted'; bad := bad + 1;
  exception when others then r := r || E'\nPASS 2 out without arrival refused'; ok := ok + 1; end;
  -- 3 arrival, then 4 departure of the same day = two waiting requests
  begin x1 := public.hr_intern_fix_save(jsonb_build_object('day', v_today - 5, 'kind', 'in', 'in_time', '07:30', 'reason', 'ลืมมา', 'files', jsonb_build_array(f1)));
    r := r || E'\nPASS 3 arrival request'; ok := ok + 1;
  exception when others then get stacked diagnostics e = returned_sqlstate; r := r || E'\nFAIL 3 ' || e; bad := bad + 1; end;
  begin x2 := public.hr_intern_fix_save(jsonb_build_object('day', v_today - 5, 'kind', 'out', 'out_time', '16:00', 'reason', 'ลืมกลับ', 'files', jsonb_build_array(f2)));
    r := r || E'\nPASS 4 departure request beside a waiting arrival'; ok := ok + 1;
  exception when others then get stacked diagnostics e = returned_sqlstate; r := r || E'\nFAIL 4 ' || e; bad := bad + 1; end;
  -- 5 a second arrival request of that day refused
  begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 5, 'kind', 'in', 'in_time', '07:40', 'reason', 'ซ้ำ', 'files', jsonb_build_array(f3)));
    r := r || E'\nFAIL 5 second arrival accepted'; bad := bad + 1;
  exception when others then r := r || E'\nPASS 5 second arrival refused'; ok := ok + 1; end;
  -- 6 departure before the waiting arrival refused (another day)
  perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 4, 'kind', 'in', 'in_time', '08:00', 'reason', 'ลืมมา', 'files', jsonb_build_array(f3)));
  begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 4, 'kind', 'out', 'out_time', '07:30', 'reason', 'ผิด', 'files', jsonb_build_array(f4)));
    r := r || E'\nFAIL 6 departure before arrival accepted'; bad := bad + 1;
  exception when others then r := r || E'\nPASS 6 departure before arrival refused'; ok := ok + 1; end;
  reset role;

  -- the mentor: approves the departure first (only its time), then the arrival (time + มา)
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_fix_act(x2, 'late', null);
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = v_today - 5;
  if v_d.out_at is not null and v_d.in_at is null and v_d.status is null and v_d.out_flag = 'fix' then r := r || E'\nPASS 7 departure approved alone = time only'; ok := ok + 1;
  else r := r || E'\nFAIL 7 departure row'; bad := bad + 1; end if;
  perform public.hr_intern_fix_act(x1, 'present', null);
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = v_today - 5;
  if v_d.in_at is not null and v_d.out_at is not null and v_d.status = 'present' and v_d.ok_at is not null then r := r || E'\nPASS 8 arrival approved → มา with both times'; ok := ok + 1;
  else r := r || E'\nFAIL 8 arrival row'; bad := bad + 1; end if;
  -- 9 the mentor reads only own student teachers
  select count(*) into n from public.hr_interns;
  reset role;
  select count(*) into m from public.hr_interns i join public.hr_people p on p.id = i.mentor_id where p.user_id = v_mentor;
  if n = m then r := r || E'\nPASS 9 mentor reads own only (' || n || ')'; ok := ok + 1; else r := r || E'\nFAIL 9 mentor reads ' || n || ' of ' || m; bad := bad + 1; end if;

  -- 10 an hr_approver without the intern job reads none; 11 the admin reads all
  insert into public.hr_roles (user_id, role) values (v_other, 'hr_approver');
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_interns;
  select count(*) + n into n from public.hr_intern_days;
  reset role;
  if n = 0 then r := r || E'\nPASS 10 approver without the intern job reads nothing'; ok := ok + 1; else r := r || E'\nFAIL 10 approver reads ' || n; bad := bad + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_interns;
  reset role;
  select count(*) into m from public.hr_interns;
  if n = m then r := r || E'\nPASS 11 admin reads all'; ok := ok + 1; else r := r || E'\nFAIL 11 admin reads ' || n || ' of ' || m; bad := bad + 1; end if;
  -- 12 catalog
  if (select bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'))
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('hr_intern_fix_save', 'hr_intern_fix_act'))
  then r := r || E'\nPASS 12 definer, search_path, no anon'; ok := ok + 1; else r := r || E'\nFAIL 12 catalog'; bad := bad + 1; end if;
  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
