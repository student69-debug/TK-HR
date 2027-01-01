-- ใบอนุญาตประกอบวิชาชีพ ตรวจทาน (hr_license_review): one do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- A teacher without TK HR rights files a licence; another teacher gets hr_admin inside the test only (= the people job).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t1 uuid; v_t2 uuid; v_off uuid; v_id uuid; n int; s text;
begin
  select id into v_t1 from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_t2 from public.profiles where role = 'teacher' and id <> v_t1 and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_off from public.profiles where role = 'teacher' and id not in (v_t1, v_t2) and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_off, 'hr_admin');

  -- 1–2 teacher saves own licence → pending (รอตรวจทาน), cannot approve it
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_id := public.hr_record_save(jsonb_build_object('kind', 'license', 'title', 'ใบอนุญาตทดสอบ', 'd1', '2026-01-01',
    'd2', ((now() at time zone 'Asia/Bangkok')::date + 90)::text, 'data', jsonb_build_object('no', '123')));
  select count(*) into n from public.hr_records where id = v_id and status = 'pending' and user_id = v_t1;
  if n = 1 then ok := ok + 1; r := r || 'PASS 1 teacher saves own licence: pending' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 status' || chr(10); end if;
  begin perform public.hr_record_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 2 owner approved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 the owner cannot approve' || chr(10); end;
  reset role;

  -- 3 another teacher neither reads nor decides it
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_records where id = v_id;
  begin perform public.hr_record_action(v_id, 'approve', null); n := n + 100;
  exception when others then null; end;
  if n = 0 then ok := ok + 1; r := r || 'PASS 3 another teacher neither reads nor approves' || chr(10); else bad := bad + 1; r := r || 'FAIL 3 ' || n || chr(10); end if;
  reset role;

  -- 4–6 officer: approve without a file refused, send back needs a reason, send back with a reason
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_record_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 4 approved without a file' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 approve without a file refused' || chr(10); end;
  begin perform public.hr_record_action(v_id, 'reject', null); bad := bad + 1; r := r || 'FAIL 5 reject without reason' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 send back needs a reason' || chr(10); end;
  perform public.hr_record_action(v_id, 'reject', 'แนบไฟล์ไม่ชัด');
  select count(*) into n from public.hr_records where id = v_id and status = 'rejected';
  if n = 1 then ok := ok + 1; r := r || 'PASS 6 officer sends it back' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 reject' || chr(10); end if;
  reset role;

  -- 7 owner edits the sent-back licence → pending again, officers notified
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select updated_at::text into s from public.hr_records where id = v_id;
  perform public.hr_record_save(jsonb_build_object('id', v_id, 'kind', 'license', 'title', 'ใบอนุญาตทดสอบ', 'd1', '2026-01-01',
    'd2', ((now() at time zone 'Asia/Bangkok')::date + 90)::text, 'seen', s, 'data', jsonb_build_object('no', '124')));
  reset role;
  select count(*) into n from public.hr_records where id = v_id and status = 'pending' and data->>'no' = '124';
  select n + count(*) * 10 into n from public.hr_notices where user_id = v_off and tag = 'hr-rec-license' and title like '%แก้ไขแล้ว%';
  if n = 11 then ok := ok + 1; r := r || 'PASS 7 owner edits a sent-back licence: pending again + officer notice' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 edit rejected ' || n || chr(10); end if;

  -- 8 with a file (set directly, as the upload path is checked elsewhere) the officer approves
  update public.hr_records set files = array[v_id::text || '/test.pdf'] where id = v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_record_action(v_id, 'approve', null);
  reset role;
  select count(*) into n from public.hr_records where id = v_id and status = 'approved';
  if n = 1 then ok := ok + 1; r := r || 'PASS 8 officer approves a licence with a file' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 approve' || chr(10); end if;

  -- 9 the owner cannot edit an approved licence
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select updated_at::text into s from public.hr_records where id = v_id;
  begin perform public.hr_record_save(jsonb_build_object('id', v_id, 'kind', 'license', 'title', 'x', 'seen', s)); bad := bad + 1; r := r || 'FAIL 9 owner edited approved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 an approved licence is locked for the owner' || chr(10); end;
  -- 10 users cannot run the reminder
  begin perform private.hr_license_remind(); bad := bad + 1; r := r || 'FAIL 10 user ran the reminder' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 10 the reminder is not callable by users' || chr(10); end;
  reset role;

  -- 11 reminder: once per record + expiry date
  n := private.hr_license_remind();
  select count(*) into n from private.hr_license_reminded where record_id = v_id;
  perform private.hr_license_remind();
  select n + count(*) * 10 into n from private.hr_license_reminded where record_id = v_id;
  select n + count(*) * 100 into n from public.hr_notices where user_id = v_t1 and tag = 'hr-license-exp';
  if n = 111 then ok := ok + 1; r := r || 'PASS 11 expiry reminder sent once' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 reminder ' || n || chr(10); end if;

  -- 12 catalog: cron job, definer + search_path
  select count(*) into n from cron.job where jobname = 'hr-license-remind' and active;
  select n + count(*) * 10 into n from pg_proc where oid = 'private.hr_license_remind()'::regprocedure and prosecdef and 'search_path=""' = any(proconfig);
  if n = 11 then ok := ok + 1; r := r || 'PASS 12 cron active, reminder definer + search_path' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 catalog ' || n || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
