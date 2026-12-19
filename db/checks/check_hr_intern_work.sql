-- check hr_intern_work (17 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too). NOTE 19 Dec 2026: section 2 (help saved without a signature, teacher notified) is superseded by hr_intern_help_signed — see check_hr_intern_help_signed.sql.
-- Run AFTER 20261217150000_hr_intern_work.sql. Actors are picked by role / link only; errors are reported as sqlstate only (a message may carry a real name). Result 17 Dec 2026: 13 PASS 0 FAIL (first run 12 + section 2 re-run after fixing the check: it read the teacher name as the student teacher, whom profiles RLS hides it from) + 2b anon cannot search.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; m int; j jsonb;
  v_adm uuid; v_mentor uuid; v_people uuid; v_tch uuid; v_third uuid; v_stu uuid; v_semail text;
  v_a uuid; v_today date := private.hr_bkk_today(); v_mon date := private.hr_bkk_today() - (extract(isodow from private.hr_bkk_today())::int - 1);
  k int; k2 int; v_tname text; h1 uuid; h2 uuid; h3 uuid; d1 uuid; d2 uuid; sg text; ph text;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id
    where p.role = 'teacher' and p.id <> v_adm and not exists (select 1 from public.hr_roles q where q.user_id = p.id)
      and not exists (select 1 from public.hr_records t where t.kind = 'team' and t.person_id = h.id) limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor)
    and not exists (select 1 from public.hr_roles q where q.user_id = pr.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = pr.id)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id into v_third from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_tch)
    and not exists (select 1 from public.hr_roles q where q.user_id = pr.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = pr.id)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_mentor, v_tch, v_third)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ช่วยงาน', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));

  -- 1 settings + department weeks (intern job only, Monday only)
  perform public.hr_intern_conf_set('{"director_name":"ผอ. ทดสอบ","director_position":"ผู้อำนวยการ"}');
  n := public.hr_intern_dept_set(v_mon, jsonb_build_array(jsonb_build_object('i', v_a, 'd', 'academic')));
  e := null; begin perform public.hr_intern_dept_set(v_mon + 1, '[]'); exception when others then e := sqlstate; end;
  reset role;
  if n = 1 and e is not null and (select dept from public.hr_intern_dept_weeks where intern_id = v_a and week = v_mon) = 'academic'
     and (select director_name from public.hr_intern_conf where id = 1) is not null then
    ok := ok + 1; r := r || E'\nPASS 1a job sets signers + department week; non-Monday refused';
  else bad := bad + 1; r := r || E'\nFAIL 1a n ' || n || ' e ' || coalesce(e, 'accepted'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_third, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_dept_set(v_mon, '[]'); exception when others then e := sqlstate; end;
  m := 0; begin perform public.hr_intern_conf_set('{}'); exception when others then m := 1; end;
  reset role;
  if e = '42501' and m = 1 then ok := ok + 1; r := r || E'\nPASS 1b an ordinary teacher cannot set weeks / signers';
  else bad := bad + 1; r := r || E'\nFAIL 1b ' || coalesce(e, 'accepted') || ' ' || m; end if;

  -- 2 the student teacher: search a teacher, file helps (the name is read first: a student teacher cannot read profiles)
  select name into v_tname from public.profiles where id = v_tch;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_teachers('a') ;
  select count(*) into m from public.hr_intern_teachers(v_tname) t where t.id = v_tch;
  e := null; begin perform public.hr_intern_help_save(jsonb_build_object('dept', 'x', 'teacher_id', v_tch, 'task', 'ช่วย', 'periods', 2)); exception when others then e := sqlstate; end;
  j := null; begin perform public.hr_intern_help_save(jsonb_build_object('dept', 'budget', 'teacher_id', v_tch, 'task', 'ช่วย', 'periods', 0)); exception when others then j := '1'; end;
  sg := null; begin perform public.hr_intern_help_save(jsonb_build_object('dept', 'budget', 'teacher_id', v_stu, 'task', 'ช่วย', 'periods', 1)); exception when others then sg := '1'; end;
  h1 := public.hr_intern_help_save(jsonb_build_object('dept', 'budget', 'teacher_id', v_tch, 'task', 'จัดเอกสาร <b>', 'periods', 2));
  h2 := public.hr_intern_help_save(jsonb_build_object('dept', 'general', 'teacher_id', v_tch, 'task', 'ยกของ', 'periods', 1));
  h3 := public.hr_intern_help_save(jsonb_build_object('dept', 'student', 'teacher_id', v_tch, 'task', 'ช่วยงานกีฬา', 'periods', 3));
  reset role;
  if m = 1 and e is not null and j is not null and sg is not null and h1 is not null
     and (select count(*) from public.hr_notices where user_id = v_tch and tag = 'hr-intern-help') >= 3 then
    ok := ok + 1; r := r || E'\nPASS 2 teacher found by name; bad dept / 0 periods / self refused; 3 saved; teacher notified';
  else bad := bad + 1; r := r || E'\nFAIL 2 found ' || m || ' dept ' || coalesce(e, 'accepted') || ' periods ' || coalesce(j::text, 'accepted') || ' self ' || coalesce(sg, 'accepted'); end if;

  -- 3 who reads a help: the named teacher and the mentor yes; an unrelated teacher no
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into n from public.hr_intern_helps where intern_id = v_a; reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into m from public.hr_intern_helps where intern_id = v_a;
  e := null; begin perform public.hr_intern_help_act(h1, 'approve', null, null); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_third, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into k from public.hr_intern_helps where intern_id = v_a; reset role;
  if n = 3 and m = 3 and k = 0 and e = '42501' then ok := ok + 1; r := r || E'\nPASS 3 teacher + mentor read, other teacher 0, mentor cannot sign';
  else bad := bad + 1; r := r || E'\nFAIL 3 teacher ' || n || ' mentor ' || m || ' other ' || k || ' sign ' || coalesce(e, 'accepted'); end if;

  -- 4 the teacher signs: upload rule, no signature refused, approve, reject needs a reason; cancel by the student teacher only
  sg := v_a || '/helpsign-1765790000001.jpg';
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if private.hr_help_sign_ok(sg) and not private.hr_help_sign_ok(v_a || '/helpsign-1.jpg') then n := 1; else n := 0; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_third, 'role', 'authenticated')::text, true);
  set local role authenticated; if private.hr_help_sign_ok(sg) then n := 0; end if; reset role;
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', sg, v_tch::text), ('hr-intern', v_a || '/helpsign-1765790000002.jpg', v_third::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_help_act(h1, 'approve', null, null); exception when others then e := sqlstate; end;
  j := null; begin perform public.hr_intern_help_act(h1, 'approve', null, v_a || '/helpsign-1765790000002.jpg'); exception when others then j := '1'; end;
  perform public.hr_intern_help_act(h1, 'approve', 'ขอบคุณ', sg);
  m := 0; begin perform public.hr_intern_help_act(h2, 'reject', '', null); exception when others then m := 1; end;
  perform public.hr_intern_help_act(h2, 'reject', 'ไม่ได้มาช่วย', null);
  ph := null; begin perform public.hr_intern_help_act(h3, 'cancel', null, null); exception when others then ph := sqlstate; end;
  reset role;
  if n = 1 and e is not null and j is not null and m = 1 and ph = '42501'
     and (select status from public.hr_intern_helps where id = h1) = 'approved' and (select sign from public.hr_intern_helps where id = h1) = sg
     and (select status from public.hr_intern_helps where id = h2) = 'rejected' then
    ok := ok + 1; r := r || E'\nPASS 4 sign upload only by the named teacher; no / someone else''s signature refused; approve; reject needs reason; teacher cannot cancel';
  else bad := bad + 1; r := r || E'\nFAIL 4 upload ' || n || ' nosign ' || coalesce(e, 'accepted') || ' other ' || coalesce(j::text, 'accepted') || ' reason ' || m || ' cancel ' || coalesce(ph, 'accepted'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_help_act(h3, 'cancel', null, null);
  e := null; begin perform public.hr_intern_help_act(h1, 'cancel', null, null); exception when others then e := sqlstate; end;
  reset role;
  if (select status from public.hr_intern_helps where id = h3) = 'cancelled' and e is not null
     and (select count(*) from public.hr_notices where user_id = v_stu and tag = 'hr-intern-help') >= 2 then
    ok := ok + 1; r := r || E'\nPASS 4b student teacher cancels a pending one, not a decided one; told the decisions';
  else bad := bad + 1; r := r || E'\nFAIL 4b ' || coalesce(e, 'accepted'); end if;

  -- 5 duty roster: job sets (a duplicate skipped), teacher refused; picture only by the intern, from the duty day; delete only without a picture
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_duty_set(jsonb_build_object('day', v_today, 'start_time', '07:00', 'end_time', '07:45', 'place', 'ประตูหน้า', 'interns', jsonb_build_array(v_a)));
  n := (public.hr_intern_duty_set(jsonb_build_object('day', v_today, 'start_time', '07:00', 'end_time', '07:45', 'place', 'ประตูหน้า', 'interns', jsonb_build_array(v_a))) ->> 'skipped')::int;
  perform public.hr_intern_duty_set(jsonb_build_object('day', v_today + 2, 'start_time', '15:30', 'end_time', '16:30', 'place', 'โรงอาหาร', 'interns', jsonb_build_array(v_a)));
  e := null; begin perform public.hr_intern_duty_set(jsonb_build_object('day', v_today, 'start_time', '08:00', 'end_time', '07:00', 'place', 'x', 'interns', jsonb_build_array(v_a))); exception when others then e := '1'; end;
  reset role;
  select id into d1 from public.hr_intern_duties where intern_id = v_a and day = v_today;
  select id into d2 from public.hr_intern_duties where intern_id = v_a and day = v_today + 2;
  perform set_config('request.jwt.claims', json_build_object('sub', v_third, 'role', 'authenticated')::text, true);
  set local role authenticated;
  m := 0; begin perform public.hr_intern_duty_set(jsonb_build_object('day', v_today, 'start_time', '09:00', 'end_time', '10:00', 'place', 'x', 'interns', jsonb_build_array(v_a))); exception when others then m := 1; end;
  reset role;
  if (j ->> 'added')::int = 1 and n = 1 and e is not null and m = 1 and d1 is not null and d2 is not null then
    ok := ok + 1; r := r || E'\nPASS 5a duty set by the job, duplicate skipped, end before start refused, teacher refused';
  else bad := bad + 1; r := r || E'\nFAIL 5a ' || coalesce(j::text, '-') || ' skipped ' || n || ' ' || coalesce(e, 'accepted') || ' ' || m; end if;
  ph := v_a || '/duty-1765790000001.jpg';
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', ph, v_stu::text), ('hr-intern', v_a || '/duty-1765790000002.jpg', v_stu::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := case when private.hr_intern_upload_ok(ph) then 1 else 0 end;
  e := null; begin perform public.hr_intern_duty_done(d2, v_a || '/duty-1765790000002.jpg'); exception when others then e := '1'; end;
  m := 0; begin perform public.hr_intern_duty_done(d1, v_a || '/duty-9.jpg'); exception when others then m := 1; end;
  perform public.hr_intern_duty_done(d1, ph);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := null; begin perform public.hr_intern_duty_delete(d1); exception when others then j := '1'; end;
  perform public.hr_intern_duty_delete(d2);
  reset role;
  if n = 1 and e is not null and m = 1 and j is not null and (select done_at from public.hr_intern_duties where id = d1) is not null
     and not exists (select 1 from public.hr_intern_duties where id = d2) then
    ok := ok + 1; r := r || E'\nPASS 5b duty-<ms>.jpg upload allowed; future duty / bad file refused; picture saved; done duty not deletable, open one deleted';
  else bad := bad + 1; r := r || E'\nFAIL 5b upload ' || n || ' future ' || coalesce(e, 'accepted') || ' bad ' || m || ' delete ' || coalesce(j::text, 'accepted'); end if;

  -- 6 feedback: only in the last 14 days, scores 1–5; read by the intern job + self, not the mentor
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_feedback_save('{"scores":{"k1":5,"k2":5,"k3":5,"k4":5,"k5":5}}'); exception when others then e := '1'; end;
  reset role;
  update public.hr_interns set end_date = v_today + 10 where id = v_a;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  m := 0; begin perform public.hr_intern_feedback_save('{"scores":{"k1":5,"k2":6,"k3":5,"k4":5,"k5":5}}'); exception when others then m := 1; end;
  perform public.hr_intern_feedback_save('{"scores":{"k1":5,"k2":4,"k3":5,"k4":3,"k5":5},"comment":"ดีมาก"}');
  select count(*) into n from public.hr_intern_feedback where intern_id = v_a;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into k from public.hr_intern_feedback where intern_id = v_a; reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated; select count(*) into k2 from public.hr_intern_feedback where intern_id = v_a; reset role;
  if e is not null and m = 1 and n = 1 and k = 0 and k2 = 1 then
    ok := ok + 1; r := r || E'\nPASS 6 feedback window, score range, intern job + self read, mentor 0';
  else bad := bad + 1; r := r || E'\nFAIL 6 window ' || coalesce(e, 'accepted') || ' range ' || m || ' self ' || n || ' mentor ' || k || ' job ' || k2; end if;

  -- 7 Friday summary runs and sends counts only (no student teacher's name in the text)
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  h3 := public.hr_intern_help_save(jsonb_build_object('dept', 'personnel', 'teacher_id', v_tch, 'task', 'ช่วย', 'periods', 1));
  reset role;
  n := private.hr_intern_digest();
  if n >= 1 and exists (select 1 from public.hr_notices where user_id = v_tch and tag = 'hr-intern-help' and body like '%1 รายการ%')
     and not exists (select 1 from public.hr_notices where tag in ('hr-intern-digest', 'hr-intern-help') and body like '%ช่วยงาน%' and at > now() - interval '1 minute'
                     and body like '%ทดสอบ%') then
    ok := ok + 1; r := r || E'\nPASS 7 digest sent ' || n || ' notices, counts only';
  else bad := bad + 1; r := r || E'\nFAIL 7 digest ' || n; end if;

  -- 8 catalog
  if (select bool_and(c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select')
        and not has_table_privilege('authenticated', c.oid, 'insert') and not has_table_privilege('authenticated', c.oid, 'update')
        and not has_table_privilege('authenticated', c.oid, 'delete')
        and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard'))
      from pg_class c where c.oid in ('public.hr_intern_conf'::regclass, 'public.hr_intern_dept_weeks'::regclass, 'public.hr_intern_helps'::regclass,
        'public.hr_intern_duties'::regclass, 'public.hr_intern_feedback'::regclass)) then
    ok := ok + 1; r := r || E'\nPASS 8a 5 tables: RLS, select only, no anon, guard';
  else bad := bad + 1; r := r || E'\nFAIL 8a tables'; end if;
  if (select bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'))
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname in ('public', 'private') and p.proname in ('hr_intern_conf_set', 'hr_intern_dept_set', 'hr_intern_teachers', 'hr_intern_help_save',
        'hr_intern_help_act', 'hr_help_sign_ok', 'hr_intern_duty_set', 'hr_intern_duty_delete', 'hr_intern_duty_done', 'hr_intern_feedback_save', 'hr_intern_digest'))
     and not has_function_privilege('authenticated', 'private.hr_intern_digest()', 'execute') then
    ok := ok + 1; r := r || E'\nPASS 8b 11 functions: definer, search_path '''', no anon; digest not callable by users';
  else bad := bad + 1; r := r || E'\nFAIL 8b functions'; end if;
  if pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure) like '%_helps%_duties%_deptweeks%_feedback%'
     and pg_get_functiondef('public.hr_restore(uuid)'::regprocedure) like '%hr_intern_helps%hr_intern_duties%hr_intern_dept_weeks%hr_intern_feedback%'
     and exists (select 1 from cron.job where jobname = 'hr-intern-digest' and active) then
    ok := ok + 1; r := r || E'\nPASS 8c delete / restore keep the new rows; Friday cron active';
  else bad := bad + 1; r := r || E'\nFAIL 8c trash / cron'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
