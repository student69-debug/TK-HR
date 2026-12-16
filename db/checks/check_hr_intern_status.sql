-- check hr_intern_status (16 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too)
-- Real accounts only inside the block: the hr_admin, a mentor teacher, another teacher, a teacher borrowed as the student teacher.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_mentor uuid; v_people uuid; v_stu uuid; v_semail text; v_other uuid;
  v_in uuid; v_day uuid; v_today date := private.hr_bkk_today(); v_site public.hr_intern_site; n int; v_d public.hr_intern_days; h0 int;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select id into v_other from public.profiles where role = 'teacher' and id <> v_mentor
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = profiles.id) limit 1;
  select id, email into v_stu, v_semail from public.profiles where role = 'teacher' and id not in (v_mentor, v_other)
    and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_in := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'สถานะ', 'email', v_semail, 'mentor_id', v_people,
    'start_date', v_today - 30, 'end_date', v_today + 30));
  reset role;
  insert into storage.objects (bucket_id, name, owner_id) values
    ('hr-intern', v_in || '/in-1765790000001.jpg', v_stu::text), ('hr-intern', v_in || '/out-1765790000001.jpg', v_stu::text),
    ('hr-intern', v_in || '/in-1765790000002.jpg', v_stu::text);
  insert into public.hr_intern_days (intern_id, day, in_at, in_photo, out_at, out_photo)
    values (v_in, v_today, now() - interval '5 hours', v_in || '/in-1765790000001.jpg', now() - interval '1 hour', v_in || '/out-1765790000001.jpg')
    returning id into v_day;

  -- the mentor decides
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_mark(v_in, v_today, '{"status":"late","note":"มาสาย 15 นาที"}');
  select * into v_d from public.hr_intern_days where id = v_day;
  if v_d.status = 'late' and v_d.note = 'มาสาย 15 นาที' and v_d.ok_at is not null and v_d.ok_name is not null then ok := ok + 1; r := r || E'\nPASS 1 mentor marks มาสาย with a note';
  else bad := bad + 1; r := r || E'\nFAIL 1 mark late'; end if;
  begin perform public.hr_intern_mark(v_in, v_today, '{"status":"absent"}'); bad := bad + 1; r := r || E'\nFAIL 2 absent on a day with a check-in';
  exception when others then ok := ok + 1; r := r || E'\nPASS 2 ขาด refused on a day with a check-in'; end;
  begin perform public.hr_intern_mark(v_in, v_today - 1, '{"status":"present"}'); bad := bad + 1; r := r || E'\nFAIL 3 present without a check-in';
  exception when others then ok := ok + 1; r := r || E'\nPASS 3 มา refused on a day without a check-in'; end;
  -- yesterday is the intern job's (a mentor decides only today since 16 Dec 2026): switch to the hr_admin for tests 4 and 5
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_mark(v_in, v_today - 1, '{"status":"leave","note":"ลาป่วย"}');
  select count(*) into n from public.hr_intern_days where intern_id = v_in and day = v_today - 1 and status = 'leave' and in_at is null;
  if n = 1 then ok := ok + 1; r := r || E'\nPASS 4 ลา recorded for a day without a check-in'; else bad := bad + 1; r := r || E'\nFAIL 4 leave'; end if;
  perform public.hr_intern_mark(v_in, v_today - 1, '{"status":""}');
  select count(*) into n from public.hr_intern_days where intern_id = v_in and day = v_today - 1;
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 5 taking back ลา of an empty day removes the row'; else bad := bad + 1; r := r || E'\nFAIL 5 unmark'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_mark(v_in, v_today + 1, '{"status":"leave"}'); bad := bad + 1; r := r || E'\nFAIL 6 future day';
  exception when others then
    begin perform public.hr_intern_mark(v_in, v_today - 40, '{"status":"absent"}'); bad := bad + 1; r := r || E'\nFAIL 6 day before the training period';
    exception when others then ok := ok + 1; r := r || E'\nPASS 6 future day and a day outside the period refused'; end;
  end;
  begin perform public.hr_intern_mark(v_in, v_today, '{"status":"sick"}'); bad := bad + 1; r := r || E'\nFAIL 7 unknown status';
  exception when others then ok := ok + 1; r := r || E'\nPASS 7 unknown status refused'; end;
  reset role;
  select count(*) into h0 from public.hr_history where ref = v_in::text;

  -- someone else
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_mark(v_in, v_today, '{"status":"present"}'); bad := bad + 1; r := r || E'\nFAIL 8 another teacher marked';
  exception when insufficient_privilege then
    begin perform public.hr_intern_void(v_day, 'out', ''); bad := bad + 1; r := r || E'\nFAIL 8 another teacher voided';
    exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 8 another teacher cannot mark or cancel'; end;
  end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_mark(v_in, v_today, '{"status":"present"}'); bad := bad + 1; r := r || E'\nFAIL 9 student teacher marked own day';
  exception when insufficient_privilege then ok := ok + 1; r := r || E'\nPASS 9 the student teacher cannot mark own day'; end;
  reset role;

  -- cancel only one side
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_void(v_day, 'in', 'กดผิด');
  reset role;
  select * into v_d from public.hr_intern_days where id = v_day;
  if v_d.in_at is null and v_d.in_photo is null and v_d.out_at is not null and v_d.status is null and v_d.ok_at is null
     and jsonb_array_length(v_d.voided) = 1 and v_d.voided -> 0 ->> 'photo' = v_in || '/in-1765790000001.jpg'
     and (select count(*) from public.hr_history where ref = v_in::text) = h0 + 1 then
    ok := ok + 1; r := r || E'\nPASS 10 cancel only มา: departure kept, decision cleared, kept in voided + history';
  else bad := bad + 1; r := r || E'\nFAIL 10 void in'; end if;

  -- the student teacher checks in again (a new picture); the cancelled picture cannot be reused
  select * into v_site from public.hr_intern_site where id = 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_in || '/in-1765790000001.jpg', 'lat', v_site.lat, 'lng', v_site.lng, 'acc', 5));
    bad := bad + 1; r := r || E'\nFAIL 11 cancelled picture reused';
  exception when others then ok := ok + 1; r := r || E'\nPASS 11 a cancelled picture cannot be used again'; end;
  begin
    perform public.hr_intern_check('in', jsonb_build_object('photo', v_in || '/in-1765790000002.jpg', 'lat', v_site.lat, 'lng', v_site.lng, 'acc', 5));
    if (select in_photo from public.hr_intern_days where id = v_day) = v_in || '/in-1765790000002.jpg' then ok := ok + 1; r := r || E'\nPASS 12 arrival taken again after the cancel';
    else bad := bad + 1; r := r || E'\nFAIL 12 re-check-in not stored'; end if;
  exception when others then bad := bad + 1; r := r || E'\nFAIL 12 re-check-in: ' || sqlerrm; end;
  reset role;

  -- catalog
  select count(*) into n from pg_proc p where p.oid in ('public.hr_intern_mark(uuid,date,jsonb)'::regprocedure, 'public.hr_intern_void(uuid,text,text)'::regprocedure)
    and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute');
  if n = 2 and to_regprocedure('public.hr_intern_day_ok(uuid,boolean)') is null then ok := ok + 1; r := r || E'\nPASS 13 both functions definer, search_path empty, no anon; hr_intern_day_ok gone';
  else bad := bad + 1; r := r || E'\nFAIL 13 catalog'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
