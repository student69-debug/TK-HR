-- TK HR: นำเข้าแบบ pattern + source guard (hr_scx_import_pattern / hr_scx_import_leaves). One do-block, rolled back.
-- A teacher gets hr_admin (= every job incl. 'leave') only inside the test. Test codes 99901–99903, one test day.
-- late_min (08:00 rule) is computed in the BROWSER, not here (tested in tests/run.mjs).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t uuid; v_adm uuid; x date := '2026-11-10'; n int;
begin
  select id into v_t from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_adm from public.profiles where role = 'teacher' and id <> v_t and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_adm, 'hr_admin');

  -- 1 a teacher (no job) cannot import
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_scx_import_pattern('[{"c":"99901","d":"2026-11-10","lk":"ลาป่วย"}]'::jsonb); bad := bad + 1; r := r || 'FAIL 1 teacher imported' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 1 a teacher cannot import pattern' || chr(10); end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 2 pattern import writes a scan (late) + a one-day pattern leave + codes + a per-day coverage row
  perform public.hr_scx_import_pattern('[{"c":"99901","d":"2026-11-10","lk":"ลาป่วย"},{"c":"99902","d":"2026-11-10","i":"08:45","lm":45}]'::jsonb);
  select count(*) into n from public.hr_scx_scans where code = '99902' and day = x and late_min = 45 and in_time = '08:45';
  if n = 1 then ok := ok + 1; r := r || 'PASS 2 scan saved with late_min' || chr(10); else bad := bad + 1; r := r || 'FAIL 2 scan ' || n || chr(10); end if;
  select count(*) into n from public.hr_scx_scans where code = '99901' and day = x;
  if n = 0 then ok := ok + 1; r := r || 'PASS 3 leave-only row has no scan' || chr(10); else bad := bad + 1; r := r || 'FAIL 3 leave-only scan ' || n || chr(10); end if;
  select count(*) into n from public.hr_scx_leaves where code = '99901' and d1 = x and d2 = x and source = 'pattern' and form = 'เต็มวัน' and kind = 'ลาป่วย' and unit = 'day' and amt = 1;
  if n = 1 then ok := ok + 1; r := r || 'PASS 4 one-day pattern leave saved' || chr(10); else bad := bad + 1; r := r || 'FAIL 4 pattern leave ' || n || chr(10); end if;
  select count(*) into n from public.hr_scx_codes where code in ('99901','99902') and first_day <= x and last_day >= x;
  if n = 2 then ok := ok + 1; r := r || 'PASS 5 codes window covers the day' || chr(10); else bad := bad + 1; r := r || 'FAIL 5 codes ' || n || chr(10); end if;
  select count(*) into n from public.hr_scx_imports where kind = 'scan' and d1 = x and d2 = x and note = 'pattern' and at > now() - interval '1 minute';
  if n = 1 then ok := ok + 1; r := r || 'PASS 6 one per-day coverage row (note pattern)' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 imports ' || n || chr(10); end if;
  select count(*) into n from public.hr_history where action = 'นำเข้าเวลาแบบ pattern' and at > now() - interval '1 minute';
  if n = 1 then ok := ok + 1; r := r || 'PASS 7 one hr_history line' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 history ' || n || chr(10); end if;

  -- 8 an .xlsx (source scx) leave on the same day
  perform public.hr_scx_import_leaves(x, x, '[{"c":"99903","form":"เต็มวัน","d1":"2026-11-10","d2":"2026-11-10","amt":1,"unit":"day","kind":"ลากิจส่วนตัว","proof":false}]'::jsonb);
  select count(*) into n from public.hr_scx_leaves where code = '99903' and d1 = x and source = 'scx';
  if n = 1 then ok := ok + 1; r := r || 'PASS 8 an .xlsx leave saved (source scx)' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 scx leave ' || n || chr(10); end if;

  -- 9 re-paste the day without a leave: the pattern leave goes, the scx leave survives
  perform public.hr_scx_import_pattern('[{"c":"99902","d":"2026-11-10","i":"08:00","lm":0}]'::jsonb);
  select count(*) into n from public.hr_scx_leaves where code = '99901' and d1 = x and source = 'pattern';
  if n = 0 then ok := ok + 1; r := r || 'PASS 9 re-paste without leave removes the pattern leave' || chr(10); else bad := bad + 1; r := r || 'FAIL 9 pattern leave left ' || n || chr(10); end if;
  select count(*) into n from public.hr_scx_leaves where code = '99903' and d1 = x and source = 'scx';
  if n = 1 then ok := ok + 1; r := r || 'PASS 10 pattern import does not remove .xlsx leaves' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 scx leave removed by pattern ' || n || chr(10); end if;

  -- 11 put a pattern leave back, then an .xlsx leave import that removes the scx leaf must keep the pattern leaf
  perform public.hr_scx_import_pattern('[{"c":"99901","d":"2026-11-10","lk":"ลาป่วย"}]'::jsonb);
  perform public.hr_scx_import_leaves(x, x, '[]'::jsonb);
  select count(*) into n from public.hr_scx_leaves where code = '99903' and d1 = x and source = 'scx';
  if n = 0 then ok := ok + 1; r := r || 'PASS 11 empty .xlsx import removes the scx leaf in range' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 scx leaf left ' || n || chr(10); end if;
  select count(*) into n from public.hr_scx_leaves where code = '99901' and d1 = x and source = 'pattern';
  if n = 1 then ok := ok + 1; r := r || 'PASS 12 .xlsx import does not remove pattern leaves' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 pattern leaf removed by .xlsx ' || n || chr(10); end if;

  -- 13 a bad row (no scan and no leave) is refused
  begin perform public.hr_scx_import_pattern('[{"c":"99901","d":"2026-11-10"}]'::jsonb); bad := bad + 1; r := r || 'FAIL 13 empty row accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 13 a row with neither scan nor leave refused' || chr(10); end;
  reset role;

  -- 14 catalog: source column + function definer / search_path / no anon
  select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = 'hr_scx_leaves' and column_name = 'source';
  if n = 1 then ok := ok + 1; r := r || 'PASS 14 hr_scx_leaves.source exists' || chr(10); else bad := bad + 1; r := r || 'FAIL 14 no source column' || chr(10); end if;
  select count(*) into n from pg_proc where oid = 'public.hr_scx_import_pattern(jsonb)'::regprocedure and prosecdef and 'search_path=""' = any(proconfig)
    and not has_function_privilege('anon', oid, 'execute');
  if n = 1 then ok := ok + 1; r := r || 'PASS 15 import_pattern definer, search_path, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 15 catalog' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
