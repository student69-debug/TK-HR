-- check hr_intern_checkin_window (17 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Run AFTER 20261217130000_hr_intern_checkin_window.sql + 20261217140000_hr_intern_fix_act_out_only.sql. Result 17 Dec 2026: 23 PASS 0 FAIL. Actors are picked by role / link only; no names or e-mails are printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; m int;
  v_adm uuid; v_mentor uuid; v_people uuid; v_other uuid; v_stu uuid; v_semail text;
  v_a uuid; v_today date := private.hr_bkk_today(); v_now text := to_char(now() at time zone 'Asia/Bangkok', 'HH24:MI');
  f1 text; f2 text; f3 text; fx text; x1 uuid; x2 uuid; x3 uuid; x4 uuid; v_d public.hr_intern_days; v_x public.hr_intern_fixes; src text;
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
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ย้อนหลัง', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 100, 'end_date', v_today + 60));
  reset role;
  f1 := v_a || '/fix-1765790000001.jpg'; f2 := v_a || '/fix-1765790000002.jpg'; f3 := v_a || '/fix-1765790000003.jpg'; fx := v_a || '/fix-1765790000009.jpg';
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', f1, v_stu::text), ('hr-intern', f2, v_stu::text),
    ('hr-intern', f3, v_stu::text), ('hr-intern', fx, v_other::text), ('hr-intern', v_a || '/fix-1765790000005.jpg', v_stu::text);
  insert into public.hr_intern_days (intern_id, day, in_at, in_flag) values (v_a, v_today - 2, ((v_today - 2) + time '07:10') at time zone 'Asia/Bangkok', 'ok');
  insert into public.hr_intern_days (intern_id, day, status, ok_at, ok_name) values (v_a, v_today - 3, 'absent', now(), 'check');

  -- 1 check-in hours (depends on the clock: the expected answer is computed from the current Bangkok time)
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_check('in', '{"photo":"x"}'); exception when others then e := sqlerrm; end;
  if (v_now between '05:00' and '08:00') = (e not like '%05:00–08:00%') then ok := ok + 1; r := r || E'\nPASS 1a arrival hours rule (now ' || v_now || ')';
  else bad := bad + 1; r := r || E'\nFAIL 1a arrival at ' || v_now || ' -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_check('out', '{"photo":"x"}'); exception when others then e := sqlerrm; end;
  if (v_now between '15:20' and '19:00') = (e not like '%15:20–19:00%') then ok := ok + 1; r := r || E'\nPASS 1b departure hours rule (now ' || v_now || ')';
  else bad := bad + 1; r := r || E'\nFAIL 1b departure at ' || v_now || ' -> ' || coalesce(e, 'accepted'); end if;
  if private.hr_intern_upload_ok(f1) and not private.hr_intern_upload_ok(v_a || '/fix-1.jpg') then ok := ok + 1; r := r || E'\nPASS 1c fix-<ms>.jpg upload allowed, bad name refused';
  else bad := bad + 1; r := r || E'\nFAIL 1c upload rule'; end if;

  -- 2 bad requests refused
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 1, 'kind', 'both', 'in_time', '07:30', 'out_time', '16:00', 'reason', 'ลืม', 'files', '[]'::jsonb)); exception when others then e := sqlerrm; end;
  if e like '%อย่างน้อย 1 รูป%' then ok := ok + 1; r := r || E'\nPASS 2a no picture refused'; else bad := bad + 1; r := r || E'\nFAIL 2a -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today + 1, 'kind', 'in', 'in_time', '07:30', 'reason', 'ลืม', 'files', jsonb_build_array(f1))); exception when others then e := sqlerrm; end;
  if e like '%ถึงวันนี้%' then ok := ok + 1; r := r || E'\nPASS 2b future day refused'; else bad := bad + 1; r := r || E'\nFAIL 2b -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 8, 'kind', 'in', 'in_time', '07:30', 'reason', 'ลืม', 'files', jsonb_build_array(f1))); exception when others then e := sqlerrm; end;
  if e like '%7 วัน%' then ok := ok + 1; r := r || E'\nPASS 2c more than 7 days back refused'; else bad := bad + 1; r := r || E'\nFAIL 2c -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 1, 'kind', 'in', 'in_time', '07:30', 'reason', 'ลืม', 'files', jsonb_build_array(fx))); exception when others then e := sqlerrm; end;
  if e like '%รูปแนบไม่ถูกต้อง%' then ok := ok + 1; r := r || E'\nPASS 2d someone else''s file refused'; else bad := bad + 1; r := r || E'\nFAIL 2d -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 1, 'kind', 'out', 'out_time', '16:00', 'reason', 'ลืม', 'files', jsonb_build_array(f1))); exception when others then e := sqlerrm; end;
  if e like '%ยังไม่มีเวลามา%' then ok := ok + 1; r := r || E'\nPASS 2e departure alone without an arrival refused'; else bad := bad + 1; r := r || E'\nFAIL 2e -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 2, 'kind', 'in', 'in_time', '07:30', 'reason', 'ลืม', 'files', jsonb_build_array(f1))); exception when others then e := sqlerrm; end;
  if e like '%ลงเวลามาแล้ว%' then ok := ok + 1; r := r || E'\nPASS 2f arrival already scanned refused'; else bad := bad + 1; r := r || E'\nFAIL 2f -> ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 1, 'kind', 'both', 'in_time', '16:00', 'out_time', '07:30', 'reason', 'ลืม', 'files', jsonb_build_array(f1))); exception when others then e := sqlerrm; end;
  if e like '%หลังเวลามา%' then ok := ok + 1; r := r || E'\nPASS 2g departure before arrival refused'; else bad := bad + 1; r := r || E'\nFAIL 2g -> ' || coalesce(e, 'accepted'); end if;

  -- 3 good requests: both (yesterday), departure only (scanned day), both over an absent day; a second one on the same day refused
  x1 := public.hr_intern_fix_save(jsonb_build_object('day', v_today - 1, 'kind', 'both', 'in_time', '08:25', 'out_time', '16:05', 'reason', 'ลืมสแกน <b>', 'files', jsonb_build_array(f1)));
  x2 := public.hr_intern_fix_save(jsonb_build_object('day', v_today - 2, 'kind', 'out', 'out_time', '16:30', 'reason', 'ลืมสแกนกลับ', 'files', jsonb_build_array(f2)));
  x3 := public.hr_intern_fix_save(jsonb_build_object('day', v_today - 3, 'kind', 'both', 'in_time', '07:00', 'out_time', '16:00', 'reason', 'มาจริง', 'files', jsonb_build_array(f3)));
  e := null; begin perform public.hr_intern_fix_save(jsonb_build_object('day', v_today - 1, 'kind', 'in', 'in_time', '07:00', 'reason', 'ซ้ำ', 'files', jsonb_build_array(v_a || '/fix-1765790000005.jpg'))); exception when others then e := sqlerrm; end;
  reset role;
  select count(*) into n from public.hr_intern_fixes where intern_id = v_a and status = 'pending';
  select count(*) into m from public.hr_notices where user_id = v_mentor and tag = 'hr-intern-fix';
  if n = 3 and e like '%รออนุมัติอยู่แล้ว%' and m >= 3 then ok := ok + 1; r := r || E'\nPASS 3 three requests saved, one per day, mentor notified';
  else bad := bad + 1; r := r || E'\nFAIL 3 pending ' || n || ' second ' || coalesce(e, 'accepted') || ' notices ' || m; end if;

  -- 4 who reads: mentor sees them, an unrelated teacher sees none
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_intern_fixes where intern_id = v_a;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into m from public.hr_intern_fixes where intern_id = v_a;
  e := null; begin perform public.hr_intern_fix_act(x1, 'present', null); exception when others then e := sqlstate; end;
  reset role;
  if n = 3 and m = 0 and e = '42501' then ok := ok + 1; r := r || E'\nPASS 4 mentor reads 3, unrelated teacher reads 0 and cannot approve';
  else bad := bad + 1; r := r || E'\nFAIL 4 mentor ' || n || ' other ' || m || ' act ' || coalesce(e, 'accepted'); end if;

  -- 5 the student teacher cannot approve own; reject needs a reason
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_fix_act(x1, 'present', null); exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 5a student teacher cannot approve own'; else bad := bad + 1; r := r || E'\nFAIL 5a -> ' || coalesce(e, 'accepted'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_fix_act(x1, 'reject', ''); exception when others then e := sqlerrm; end;
  if e like '%เหตุผล%' then ok := ok + 1; r := r || E'\nPASS 5b reject without a reason refused'; else bad := bad + 1; r := r || E'\nFAIL 5b -> ' || coalesce(e, 'accepted'); end if;

  -- 6 mentor approves: late (both), present (departure only), present over an absent day
  begin
    perform public.hr_intern_fix_act(x1, 'late', 'มาช้า');
    perform public.hr_intern_fix_act(x2, 'present', null);
    perform public.hr_intern_fix_act(x3, 'present', null);
  exception when others then bad := bad + 1; r := r || E'\nFAIL 6 approve error ' || sqlstate;  -- sqlstate only: a message may carry a real name
  end;
  e := null; begin perform public.hr_intern_fix_act(x1, 'present', null); exception when others then e := sqlerrm; end;
  reset role;
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = v_today - 1;
  if v_d.status = 'late' and v_d.in_flag = 'fix' and v_d.out_flag = 'fix' and to_char(v_d.in_at at time zone 'Asia/Bangkok', 'HH24:MI') = '08:25'
     and to_char(v_d.out_at at time zone 'Asia/Bangkok', 'HH24:MI') = '16:05' and v_d.note like 'ขอลงเวลาย้อนหลัง:%' and v_d.ok_by = v_mentor then
    ok := ok + 1; r := r || E'\nPASS 6a late: both times written (Bangkok), flag fix, note, decided by the mentor';
  else bad := bad + 1; r := r || E'\nFAIL 6a ' || coalesce(v_d.status, '-') || ' ' || coalesce(v_d.in_flag, '-'); end if;
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = v_today - 2;
  if v_d.status = 'present' and v_d.in_flag = 'ok' and v_d.out_flag = 'fix' and to_char(v_d.in_at at time zone 'Asia/Bangkok', 'HH24:MI') = '07:10' then
    ok := ok + 1; r := r || E'\nPASS 6b departure only: scanned arrival kept, departure added';
  else bad := bad + 1; r := r || E'\nFAIL 6b'; end if;
  select * into v_d from public.hr_intern_days where intern_id = v_a and day = v_today - 3;
  if v_d.status = 'present' and v_d.in_at is not null then ok := ok + 1; r := r || E'\nPASS 6c an absent day becomes present';
  else bad := bad + 1; r := r || E'\nFAIL 6c ' || coalesce(v_d.status, '-'); end if;
  select * into v_x from public.hr_intern_fixes where id = x1;
  select count(*) into n from public.hr_history where ref = v_a::text and action like 'อนุมัติลงเวลาย้อนหลัง%';
  select count(*) into m from public.hr_notices h join public.hr_interns i on i.user_id = h.user_id where i.id = v_a and h.tag = 'hr-intern-fix';
  if v_x.status = 'approved' and v_x.decision = 'late' and e like '%พิจารณาแล้ว%' and n = 3 and m = 3 then
    ok := ok + 1; r := r || E'\nPASS 6d request marked, decided once only, 3 history lines, student teacher notified';
  else bad := bad + 1; r := r || E'\nFAIL 6d ' || v_x.status || ' history ' || n || ' notices ' || m; end if;
  if extract(isodow from v_today - 1) > 5 or (private.hr_intern_score(v_a) -> 'att' ->> 'late')::int >= 1 then ok := ok + 1; r := r || E'\nPASS 6e score counts the late day (or yesterday was a weekend)';
  else bad := bad + 1; r := r || E'\nFAIL 6e score'; end if;

  -- 7 cancel: the student teacher only, while pending
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_a || '/fix-1765790000004.jpg', v_stu::text);
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  x4 := public.hr_intern_fix_save(jsonb_build_object('day', v_today - 4, 'kind', 'in', 'in_time', '07:40', 'reason', 'ลืม', 'files', jsonb_build_array(v_a || '/fix-1765790000004.jpg')));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_fix_act(x4, 'cancel', null); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_fix_act(x4, 'cancel', null);
  reset role;
  if e = '42501' and (select status from public.hr_intern_fixes where id = x4) = 'cancelled' then ok := ok + 1; r := r || E'\nPASS 7 mentor cannot cancel, the student teacher can';
  else bad := bad + 1; r := r || E'\nFAIL 7 ' || coalesce(e, 'accepted'); end if;

  -- 8 catalog
  if (select relrowsecurity from pg_class where oid = 'public.hr_intern_fixes'::regclass)
     and not has_table_privilege('anon', 'public.hr_intern_fixes', 'select')
     and not has_table_privilege('authenticated', 'public.hr_intern_fixes', 'insert')
     and not has_table_privilege('authenticated', 'public.hr_intern_fixes', 'update')
     and exists (select 1 from pg_trigger where tgrelid = 'public.hr_intern_fixes'::regclass and tgname = 'zz_readonly_guard')
     and (select count(*) from pg_policy where polrelid = 'public.hr_intern_fixes'::regclass) = 2 then
    ok := ok + 1; r := r || E'\nPASS 8a table: RLS, select only, no anon, guard, 2 policies';
  else bad := bad + 1; r := r || E'\nFAIL 8a table'; end if;
  if (select bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute'))
      from pg_proc p where p.oid in ('public.hr_intern_fix_save(jsonb)'::regprocedure, 'public.hr_intern_fix_act(uuid,text,text)'::regprocedure)) then
    ok := ok + 1; r := r || E'\nPASS 8b functions: definer, search_path '''', no anon';
  else bad := bad + 1; r := r || E'\nFAIL 8b functions'; end if;
  src := pg_get_functiondef('public.hr_intern_delete(uuid,text)'::regprocedure) || pg_get_functiondef('public.hr_restore(uuid)'::regprocedure);
  if src like '%_fixes%hr_intern_fixes%' and src like '%insert into public.hr_intern_fixes%' then ok := ok + 1; r := r || E'\nPASS 8c delete / restore keep the requests';
  else bad := bad + 1; r := r || E'\nFAIL 8c trash'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
