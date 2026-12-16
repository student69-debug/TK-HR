-- TK HR: student-teacher check-in with a live selfie + GPS (migration hr_intern_checkin). One do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- Real accounts are used only inside the block: the hr_admin, a mentor teacher, another teacher without the intern job, a pending account as the student teacher.
-- 16 Dec 2026: the day confirmation now calls hr_intern_mark (hr_intern_day_ok was dropped by migration hr_intern_status).
do $$
declare r text := ''; ok int := 0; bad int := 0;
  v_off uuid; v_mentor uuid; v_people uuid; v_other uuid; v_pend uuid; v_pemail text; v_in uuid; n int; j jsonb;
  v_today date := (now() at time zone 'Asia/Bangkok')::date; v_p1 text; v_p2 text;
begin
  select user_id into v_off from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id, h.id into v_mentor, v_people from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' limit 1;
  select p.id into v_other from public.profiles p where p.role = 'teacher' and p.id <> v_mentor
    and not exists (select 1 from public.hr_roles x where x.user_id = p.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id
                    where t.kind = 'team' and t.status <> 'cancelled' and h.user_id = p.id) limit 1;
  select id, email into v_pend, v_pemail from public.profiles where role = 'pending' and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  if v_pend is null then
    select id, email into v_pend, v_pemail from public.profiles where role = 'teacher' and id not in (v_mentor, v_other) limit 1;
    update public.profiles set role = 'pending' where id = v_pend;
  end if;

  -- 1 a teacher without the intern job cannot set the area
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_site_set(14.1, 100.6, 200); bad := bad + 1; r := r || 'FAIL 1 teacher set the area' || chr(10);
  exception when insufficient_privilege then ok := ok + 1; r := r || 'PASS 1 teacher without the intern job cannot set the area' || chr(10); end;

  -- 2 the admin sets it; bad radius refused
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_site_set(14.1, 100.6, 200);
  select count(*) into n from public.hr_intern_site where radius = 200;
  if n = 1 then ok := ok + 1; r := r || 'PASS 2 intern job sets the area' || chr(10); else bad := bad + 1; r := r || 'FAIL 2 area ' || n || chr(10); end if;
  begin perform public.hr_intern_site_set(14.1, 100.6, 10); bad := bad + 1; r := r || 'FAIL 3 radius 10 accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 radius under 50 m refused' || chr(10); end;
  v_in := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'นักศึกษา', 'email', v_pemail, 'mentor_id', v_people,
    'start_date', v_today - 3, 'end_date', v_today + 30));

  -- the student teacher
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pend, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_p1 := v_in || '/in-1765790000000.jpg'; v_p2 := v_in || '/out-1765790000001.jpg';
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_p1, v_pend::text);
  ok := ok + 1; r := r || 'PASS 4 student teacher uploads into own folder' || chr(10);
  begin insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', gen_random_uuid() || '/in-1765790000000.jpg', v_pend::text);
    bad := bad + 1; r := r || 'FAIL 5 uploaded into another folder' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 upload into another folder refused' || chr(10); end;
  begin perform public.hr_intern_check('in', jsonb_build_object('lat', 14.1, 'lng', 100.6, 'acc', 10)); bad := bad + 1; r := r || 'FAIL 6 checked in without a picture' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 6 check-in without a picture refused' || chr(10); end;
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_p1, 'lat', 14.2, 'lng', 100.6, 'acc', 20)); bad := bad + 1; r := r || 'FAIL 7 checked in 11 km away' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 7 check-in far outside the area refused' || chr(10); end;
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_p1, 'lat', 14.1, 'lng', 100.6, 'acc', 400)); bad := bad + 1; r := r || 'FAIL 8 accepted accuracy 400 m' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 8 poor GPS accuracy refused' || chr(10); end;
  begin perform public.hr_intern_check('in', jsonb_build_object('photo', v_p1)); bad := bad + 1; r := r || 'FAIL 9 checked in without GPS' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 check-in without GPS refused while an area is set' || chr(10); end;
  j := public.hr_intern_check('in', jsonb_build_object('photo', v_p1, 'lat', 14.1009, 'lng', 100.6, 'acc', 20));
  if j ->> 'in_flag' = 'ok' and (j ->> 'in_dist')::int between 90 and 110 then ok := ok + 1; r := r || 'PASS 10 inside the area: flag ok, distance ~100 m' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 10 ' || coalesce(j::text, 'null') || chr(10); end if;
  insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_p2, v_pend::text);
  begin perform public.hr_intern_check('out', jsonb_build_object('photo', v_p1, 'lat', 14.1, 'lng', 100.6, 'acc', 10)); bad := bad + 1; r := r || 'FAIL 11 check-in picture reused' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 11 a picture cannot be reused' || chr(10); end;
  j := public.hr_intern_check('out', jsonb_build_object('photo', v_p2, 'lat', 14.1022, 'lng', 100.6, 'acc', 80));
  if j ->> 'out_flag' = 'check' then ok := ok + 1; r := r || 'PASS 12 just outside but within the GPS error: flag check' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 12 ' || coalesce(j::text, 'null') || chr(10); end if;
  select count(*) into n from public.hr_intern_site;
  if n = 0 then ok := ok + 1; r := r || 'PASS 13 student teacher (not staff) cannot read the area row' || chr(10); else bad := bad + 1; r := r || 'FAIL 13 reads area' || chr(10); end if;

  -- the mentor sees the pictures; another teacher does not
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mentor, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern' and name like v_in || '/%';
  if n = 2 then ok := ok + 1; r := r || 'PASS 14 mentor reads both pictures' || chr(10); else bad := bad + 1; r := r || 'FAIL 14 mentor reads ' || n || chr(10); end if;
  perform public.hr_intern_mark(v_in, (select day from public.hr_intern_days where intern_id = v_in), '{"status":"present"}'); -- was hr_intern_day_ok (dropped 16 Dec 2026)
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'hr-intern';
  if n = 0 then ok := ok + 1; r := r || 'PASS 15 another teacher reads no pictures' || chr(10); else bad := bad + 1; r := r || 'FAIL 15 other reads ' || n || chr(10); end if;
  begin perform public.hr_intern_mark(v_in, (select day from public.hr_intern_days where intern_id = v_in), '{"status":""}'); bad := bad + 1; r := r || 'FAIL 16 another teacher confirmed' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 16 another teacher cannot confirm a day' || chr(10); end;

  -- 17 removing the area
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_site_set(null, null, null);
  select count(*) into n from public.hr_intern_site;
  if n = 0 then ok := ok + 1; r := r || 'PASS 17 the intern job removes the area' || chr(10); else bad := bad + 1; r := r || 'FAIL 17 area left' || chr(10); end if;
  reset role;

  -- catalog
  if to_regprocedure('public.hr_intern_check(text)') is null then ok := ok + 1; r := r || 'PASS 18 the old check-in without a picture is gone' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 18 old hr_intern_check(text) still exists' || chr(10); end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname like 'hr_intern%' and (not p.prosecdef or not ('search_path=""' = any(p.proconfig)) or has_function_privilege('anon', p.oid, 'execute'));
  if n = 0 then ok := ok + 1; r := r || 'PASS 19 hr_intern* functions: definer, search_path empty, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 19 functions ' || n || chr(10); end if;
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = 'hr_intern_site'
    and c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert')
    and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard');
  if n = 1 then ok := ok + 1; r := r || 'PASS 20 hr_intern_site: RLS on, no anon, no direct writes, readonly guard' || chr(10); else bad := bad + 1; r := r || 'FAIL 20 site table' || chr(10); end if;
  select count(*) into n from storage.buckets where id = 'hr-intern' and not public and file_size_limit = 2097152 and allowed_mime_types = array['image/jpeg'];
  if n = 1 then ok := ok + 1; r := r || 'PASS 21 bucket hr-intern private, JPEG only, 2 MB' || chr(10); else bad := bad + 1; r := r || 'FAIL 21 bucket' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, chr(10) || r;
end $$;
