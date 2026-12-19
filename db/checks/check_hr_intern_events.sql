-- check hr_intern_events (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Academic event → the student teacher sees it; the intern job edits it for the students only (academic row unchanged), hides another,
-- adds an own holiday (counts as a day off), deletes the edit (academic shows again); teachers / students cannot write. No names printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; j jsonb; n int;
  v_adm uuid; v_teacher uuid; v_stu uuid; v_semail text; v_a uuid; v_today date := private.hr_bkk_today();
  a1 uuid; a2 uuid; o1 uuid; o2 uuid; o3 uuid;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id into v_teacher from public.profiles p where p.role = 'teacher' and p.id <> v_adm
    and not exists (select 1 from public.hr_roles q where q.user_id = p.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = p.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_teacher)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  insert into public.acad_events (title, start_date, end_date, kind) values ('สอนออนไลน์ทดสอบ', v_today + 9, v_today + 9, 'other') returning id into a1;
  insert into public.acad_events (title, start_date, end_date, kind) values ('ประชุมทดสอบ', v_today + 10, v_today + 10, 'meeting') returning id into a2;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ปฏิทิน', 'email', v_semail, 'start_date', v_today - 10, 'end_date', v_today + 60));
  reset role;

  -- 1 the student teacher sees the academic event
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_me();
  j := public.hr_intern_calendar(v_today, v_today + 30);
  if exists (select 1 from jsonb_array_elements(j) x where x ->> 'id' = a1::text and x ->> 'title' = 'สอนออนไลน์ทดสอบ' and x ->> 'origin' = 'acad' and not x ? 'acad_title')
  then r := r || E'\nPASS 1 student sees the academic event (no editor fields)'; ok := ok + 1; else r := r || E'\nFAIL 1'; bad := bad + 1; end if;
  -- 2 the student teacher cannot write
  begin perform public.hr_intern_event_save(jsonb_build_object('title', 'x', 'start_date', v_today)); r := r || E'\nFAIL 2 student saved'; bad := bad + 1;
  exception when others then get stacked diagnostics e = returned_sqlstate; if e = '42501' then r := r || E'\nPASS 2 student cannot save'; ok := ok + 1; else r := r || E'\nFAIL 2 ' || e; bad := bad + 1; end if; end;
  reset role;
  -- 3 a teacher without the intern job cannot write
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_event_save(jsonb_build_object('title', 'x', 'start_date', v_today)); r := r || E'\nFAIL 3 teacher saved'; bad := bad + 1;
  exception when others then get stacked diagnostics e = returned_sqlstate; if e = '42501' then r := r || E'\nPASS 3 teacher cannot save'; ok := ok + 1; else r := r || E'\nFAIL 3 ' || e; bad := bad + 1; end if; end;
  reset role;

  -- the intern job (hr_admin): edit a1 for the students, hide a2, add an own holiday
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  o1 := public.hr_intern_event_save(jsonb_build_object('src', a1, 'title', 'สอนออนไซต์ทดสอบ', 'kind', 'onsite', 'start_date', v_today + 9));
  o2 := public.hr_intern_event_save(jsonb_build_object('src', a2, 'hidden', true));
  o3 := public.hr_intern_event_save(jsonb_build_object('title', 'หยุดทดสอบ', 'kind', 'holiday', 'start_date', v_today + 12, 'end_date', v_today + 13));
  -- 4 the editor sees the hidden row and the academic original
  j := public.hr_intern_calendar(v_today, v_today + 30);
  if exists (select 1 from jsonb_array_elements(j) x where x ->> 'id' = o2::text and (x ->> 'hidden')::boolean and x ->> 'acad_title' = 'ประชุมทดสอบ')
     and exists (select 1 from jsonb_array_elements(j) x where x ->> 'id' = o1::text and x ->> 'origin' = 'edit' and x ->> 'acad_title' = 'สอนออนไลน์ทดสอบ')
  then r := r || E'\nPASS 4 editor sees hidden + original'; ok := ok + 1; else r := r || E'\nFAIL 4'; bad := bad + 1; end if;
  -- 5 saving the same academic event again updates the one layer row
  if public.hr_intern_event_save(jsonb_build_object('src', a1, 'title', 'สอนออนไซต์ทดสอบ', 'kind', 'onsite', 'start_date', v_today + 9)) = o1
  then r := r || E'\nPASS 5 one layer row per academic event'; ok := ok + 1; else r := r || E'\nFAIL 5'; bad := bad + 1; end if;
  reset role;
  -- 6 the academic row itself is unchanged
  if (select title from public.acad_events where id = a1) = 'สอนออนไลน์ทดสอบ' then r := r || E'\nPASS 6 academic row unchanged'; ok := ok + 1; else r := r || E'\nFAIL 6'; bad := bad + 1; end if;

  -- 7 the student teacher sees the edit, not the hidden one, and the holiday; 8 the holiday is a day off; 9 no direct table read
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_calendar(v_today, v_today + 30);
  if exists (select 1 from jsonb_array_elements(j) x where x ->> 'title' = 'สอนออนไซต์ทดสอบ')
     and not exists (select 1 from jsonb_array_elements(j) x where x ->> 'title' in ('สอนออนไลน์ทดสอบ', 'ประชุมทดสอบ'))
     and exists (select 1 from jsonb_array_elements(j) x where x ->> 'title' = 'หยุดทดสอบ')
  then r := r || E'\nPASS 7 student sees the edited calendar'; ok := ok + 1; else r := r || E'\nFAIL 7'; bad := bad + 1; end if;
  select count(*) into n from public.hr_intern_holidays(v_today, v_today + 30) h where h.name = 'หยุดทดสอบ';
  if n = 2 then r := r || E'\nPASS 8 the 2-day holiday is in the student''s holidays'; ok := ok + 1; else r := r || E'\nFAIL 8 holidays ' || n; bad := bad + 1; end if;
  select count(*) into n from public.hr_intern_events;
  if n = 0 then r := r || E'\nPASS 9 student cannot read the table'; ok := ok + 1; else r := r || E'\nFAIL 9 reads ' || n; bad := bad + 1; end if;
  reset role;
  if private.hr_intern_offday(v_today + 12) and not private.hr_intern_offday(v_today + 9) then r := r || E'\nPASS 10 offday follows the holiday'; ok := ok + 1; else r := r || E'\nFAIL 10'; bad := bad + 1; end if;

  -- 11 deleting the edit brings the academic event back for the student teacher
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_event_delete(o1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_calendar(v_today, v_today + 30);
  reset role;
  if exists (select 1 from jsonb_array_elements(j) x where x ->> 'title' = 'สอนออนไลน์ทดสอบ' and x ->> 'origin' = 'acad') then r := r || E'\nPASS 11 delete = academic again'; ok := ok + 1; else r := r || E'\nFAIL 11'; bad := bad + 1; end if;
  -- 12 catalog: score / leave use the day-off helper; functions definer, search_path, no anon
  if position('hr_intern_offday' in pg_get_functiondef('private.hr_intern_score(uuid)'::regprocedure)) > 0
     and position('hr_intern_offday' in pg_get_functiondef('public.hr_intern_leave_act(uuid, text, text)'::regprocedure)) > 0
     and (select bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'))
          from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('hr_intern_calendar', 'hr_intern_event_save', 'hr_intern_event_delete'))
     and not has_function_privilege('authenticated', 'private.hr_intern_cal(date, date)', 'execute')
  then r := r || E'\nPASS 12 catalog'; ok := ok + 1; else r := r || E'\nFAIL 12 catalog'; bad := bad + 1; end if;
  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
