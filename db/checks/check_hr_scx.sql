-- check hr_scx (1 Jan 2027): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Actors picked by role only; errors reported as sqlstate only; made-up codes 99001–99003 and made-up registry rows; dates in 2019
-- (before any real import) so the leave removal counts only see the rows made here. Checks 11–22 = hr_scx_read (per-day results, totals),
-- 23–30 = hr_scx_read_fix (blank window, inactive people, TK HR total, two half days, hourly, unlinked window, p_code null, on_time),
-- 31–36 = hr_scx_open_day (a day imported the same day stays open, hourly leave with no scan = none, summary counts, catalog).
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; j jsonb; t text;
  v_adm uuid; v_tch uuid; pa uuid; pb uuid; v_off uuid;
  s_rows jsonb; s_codes jsonb; l1 jsonb; l2 jsonb; l3 jsonb;
  p11 uuid; p12 uuid; p13 uuid; v_t date; v_real boolean; dj jsonb; ej jsonb; tj jsonb; sj jsonb; m int;
  p21 uuid; p23 uuid; dk jsonb; sk jsonb; su jsonb;
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id)
    and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
    and not exists (select 1 from public.hr_records x join public.hr_people h on h.id = x.person_id where h.user_id = pr.id and x.kind = 'team') limit 1;
  insert into public.hr_people (first_name, last_name) values ('ทดสอบ', 'สแกนหนึ่ง') returning id into pa;
  insert into public.hr_people (first_name, last_name) values ('ทดสอบ', 'สแกนสอง') returning id into pb;

  s_rows := jsonb_build_array(
    jsonb_build_object('c', '99001', 'd', '2019-11-04', 'i', '07:40', 'lm', null, 'o', '15:30', 'di', 'ประตู 1', 'do', 'ประตู 1'),
    jsonb_build_object('c', '99001', 'd', '2019-11-05', 'i', '08:12', 'lm', 12, 'o', null, 'di', 'ประตู 1', 'do', ''),
    jsonb_build_object('c', '99002', 'd', '2019-11-04', 'i', '07:50', 'lm', null, 'o', '15:40', 'di', '', 'do', ''),
    jsonb_build_object('c', '99002', 'd', '2019-11-05', 'i', null, 'lm', null, 'o', '15:25', 'di', '', 'do', ''),
    jsonb_build_object('c', '99003', 'd', '2019-11-04', 'i', '07:30', 'lm', null, 'o', '16:00', 'di', '', 'do', ''));
  s_codes := jsonb_build_array(
    jsonb_build_object('c', '99001', 'n', 'ทดสอบ หนึ่ง', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-04', 'l', '2019-11-05'),
    jsonb_build_object('c', '99002', 'n', 'ทดสอบ สอง', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-04', 'l', '2019-11-05'),
    jsonb_build_object('c', '99003', 'n', 'ทดสอบ สาม', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-04', 'l', '2019-11-05'));
  l1 := jsonb_build_object('c', '99001', 'form', 'เต็มวัน', 'd1', '2019-10-19', 'd2', '2019-11-15', 'amt', 20, 'unit', 'day', 'kind', 'ลาป่วย',
    'proof', true, 'filed', '2019-10-18', 'appr', '2019-10-18', 'by', 'ผู้อนุมัติ ทดสอบ');
  l2 := jsonb_build_object('c', '99002', 'form', 'เต็มวัน', 'd1', '2019-11-30', 'd2', '2020-02-27', 'amt', 90, 'unit', 'day', 'kind', 'ลาคลอด',
    'proof', true, 'filed', '2019-11-20', 'appr', '2019-11-21', 'by', 'ผู้อนุมัติ ทดสอบ');
  l3 := jsonb_build_object('c', '99003', 'form', 'ชั่วโมง', 'd1', '2019-09-10', 'd2', '2019-09-10', 'amt', 2.33, 'unit', 'hour', 'kind', 'ลากิจ',
    'proof', false, 'filed', '2019-09-09', 'appr', '2019-09-09', 'by', 'ผู้อนุมัติ ทดสอบ');

  -- 1 a teacher without the leave job is refused by every write RPC
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := 0;
  begin perform public.hr_scx_import_scans('2019-11-04', '2019-11-05', s_rows, s_codes); exception when others then if sqlstate = '42501' then n := n + 1; end if; end;
  begin perform public.hr_scx_import_leaves('2019-11-01', '2019-11-30', jsonb_build_array(l1)); exception when others then if sqlstate = '42501' then n := n + 1; end if; end;
  begin perform public.hr_scx_link(jsonb_build_array(jsonb_build_object('person', pa, 'code', '99001'))); exception when others then if sqlstate = '42501' then n := n + 1; end if; end;
  begin perform public.hr_scx_exempt(pa, true); exception when others then if sqlstate = '42501' then n := n + 1; end if; end;
  begin perform public.hr_scx_offday_save(jsonb_build_object('d1', '2019-12-20', 'd2', '2019-12-31', 'kind', 'break')); exception when others then if sqlstate = '42501' then n := n + 1; end if; end;
  begin perform public.hr_scx_offday_delete(gen_random_uuid()); exception when others then if sqlstate = '42501' then n := n + 1; end if; end;
  reset role;
  if n = 6 then ok := ok + 1; r := r || E'\nPASS 1 teacher refused by all 6 write RPCs'; else bad := bad + 1; r := r || E'\nFAIL 1 refused ' || n || ' of 6'; end if;

  -- 2 the leave-job actor imports 2 days x 3 codes: 5 scan rows (blank day absent), codes first / last set
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin j := public.hr_scx_import_scans('2019-11-04', '2019-11-05', s_rows, s_codes); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  select count(*) into n from public.hr_scx_scans where code in ('99001', '99002', '99003');
  if e = 'none' and n = 5 and (j ->> 'rows')::int = 5 and (j ->> 'people')::int = 3
     and (select count(*) from public.hr_scx_codes where code in ('99001', '99002', '99003') and first_day = '2019-11-04' and last_day = '2019-11-05') = 3
     and (select late_min from public.hr_scx_scans where code = '99001' and day = '2019-11-05') = 12 then
    ok := ok + 1; r := r || E'\nPASS 2 import: 5 scan rows, 3 codes with first / last day';
  else bad := bad + 1; r := r || E'\nFAIL 2 err ' || e || ' rows ' || n; end if;

  -- 3 the same import again: still 5 rows, 2 import rows (same days replaced)
  set local role authenticated;
  begin j := public.hr_scx_import_scans('2019-11-04', '2019-11-05', s_rows, s_codes); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  select count(*) into n from public.hr_scx_scans where code in ('99001', '99002', '99003');
  if e = 'none' and n = 5 and (select count(*) from public.hr_scx_imports where kind = 'scan' and d1 = '2019-11-04' and d2 = '2019-11-05') = 2 then
    ok := ok + 1; r := r || E'\nPASS 3 same import again: 5 rows, 2 import rows';
  else bad := bad + 1; r := r || E'\nFAIL 3 err ' || e || ' rows ' || n; end if;

  -- 4 a leave 19 Oct–15 Nov in a Nov batch, then in a 1–20 Nov batch again: 1 row
  set local role authenticated;
  begin
    perform public.hr_scx_import_leaves('2019-11-01', '2019-11-30', jsonb_build_array(l1));
    j := public.hr_scx_import_leaves('2019-11-01', '2019-11-20', jsonb_build_array(l1)); e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  select count(*) into n from public.hr_scx_leaves where code = '99001';
  if e = 'none' and n = 1 and (j ->> 'kept')::int = 1 and (j ->> 'added')::int = 0 and (j ->> 'removed')::int = 0 then
    ok := ok + 1; r := r || E'\nPASS 4 leave in two batches = 1 row (kept 1)';
  else bad := bad + 1; r := r || E'\nFAIL 4 err ' || e || ' rows ' || n; end if;

  -- 5 a leave 30 Nov–27 Feb imported in Nov: a Dec batch without it keeps it (start and end outside Dec); a Nov batch without it removes it
  set local role authenticated;
  begin
    perform public.hr_scx_import_leaves('2019-11-01', '2019-11-30', jsonb_build_array(l1, l2));
    j := public.hr_scx_import_leaves('2019-12-01', '2019-12-31', '[]'::jsonb);
    t := (j ->> 'removed') || '/' || (select count(*) from public.hr_scx_leaves where code = '99002');
    j := public.hr_scx_import_leaves('2019-11-01', '2019-11-30', jsonb_build_array(l1)); e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  if e = 'none' and t = '0/1' and (j ->> 'removed')::int = 1
     and not exists (select 1 from public.hr_scx_leaves where code = '99002') and exists (select 1 from public.hr_scx_leaves where code = '99001') then
    ok := ok + 1; r := r || E'\nPASS 5 Dec batch keeps the long leave (removed 0), Nov batch removes it (removed 1)';
  else bad := bad + 1; r := r || E'\nFAIL 5 err ' || e || ' dec ' || coalesce(t, 'null'); end if;

  -- 6 two identical hourly leaves filed the same day: 2 rows, and the same batch again stays 2
  set local role authenticated;
  begin
    perform public.hr_scx_import_leaves('2019-09-01', '2019-09-30', jsonb_build_array(l3, l3));
    j := public.hr_scx_import_leaves('2019-09-01', '2019-09-30', jsonb_build_array(l3, l3)); e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  select count(*) into n from public.hr_scx_leaves where code = '99003';
  if e = 'none' and n = 2 and (j ->> 'kept')::int = 2 and (j ->> 'removed')::int = 0
     and (select amt from public.hr_scx_leaves where code = '99003' limit 1) = 2.33 then
    ok := ok + 1; r := r || E'\nPASS 6 two identical hourly leaves = 2 rows, re-import stays 2';
  else bad := bad + 1; r := r || E'\nFAIL 6 err ' || e || ' rows ' || n; end if;

  -- 7 link a code to one person, then the same code to another person: 23505
  set local role authenticated;
  begin n := public.hr_scx_link(jsonb_build_array(jsonb_build_object('person', pa, 'code', '99001'))); e := 'none'; exception when others then e := sqlstate; end;
  begin perform public.hr_scx_link(jsonb_build_array(jsonb_build_object('person', pb, 'code', '99001'))); t := 'none'; exception when others then t := sqlstate; end;
  reset role;
  if e = 'none' and n = 1 and t = '23505' and (select scx_code from public.hr_people where id = pa) = '99001'
     and (select scx_code from public.hr_people where id = pb) is null then
    ok := ok + 1; r := r || E'\nPASS 7 link once ok, same code to another person = 23505';
  else bad := bad + 1; r := r || E'\nFAIL 7 first ' || e || ' second ' || coalesce(t, 'null'); end if;

  -- 8 unlink with null
  set local role authenticated;
  begin n := public.hr_scx_link(jsonb_build_array(jsonb_build_object('person', pa, 'code', null))); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = 'none' and n = 1 and (select scx_code from public.hr_people where id = pa) is null
     and (select count(*) from public.hr_history where ref = pa::text and menu = 'งานการลา') = 2 then
    ok := ok + 1; r := r || E'\nPASS 8 unlink with null, one history line per change';
  else bad := bad + 1; r := r || E'\nFAIL 8 err ' || e; end if;

  -- 9 exempt toggles (history per change); off day saved, span over 200 days refused, deleted
  set local role authenticated;
  begin
    perform public.hr_scx_exempt(pb, true);
    t := (select scan_exempt::text from public.hr_people where id = pb);
    perform public.hr_scx_exempt(pb, false);
    v_off := public.hr_scx_offday_save(jsonb_build_object('d1', '2019-12-20', 'd2', '2020-01-05', 'kind', 'break', 'note', 'ปิดภาคเรียน ทดสอบ'));
    e := 'none';
  exception when others then e := sqlstate; end;
  begin perform public.hr_scx_offday_save(jsonb_build_object('d1', '2019-01-01', 'd2', '2019-12-31', 'kind', 'break')); j := '"none"'; exception when others then j := to_jsonb(sqlstate); end;
  n := (select count(*) from public.hr_scx_offdays where id = v_off);
  begin perform public.hr_scx_offday_delete(v_off); exception when others then e := e || '/del ' || sqlstate; end;
  reset role;
  if e = 'none' and t = 'true' and (select scan_exempt from public.hr_people where id = pb) = false
     and (select count(*) from public.hr_history where ref = pb::text and menu = 'งานการลา') = 2
     and j #>> '{}' = '22023' and n = 1 and not exists (select 1 from public.hr_scx_offdays where id = v_off) then
    ok := ok + 1; r := r || E'\nPASS 9 exempt on / off, off day saved / 200+ days refused / deleted';
  else bad := bad + 1; r := r || E'\nFAIL 9 err ' || e || ' long ' || (j #>> '{}'); end if;

  -- 10 catalog: every new function definer + search_path '' + no anon + authenticated may run it; RLS + guard on every new table,
  -- no write grants; hr_restore patched
  select count(*) into n from pg_proc p where p.oid in (
      'public.hr_scx_import_scans(date,date,jsonb,jsonb)'::regprocedure, 'public.hr_scx_import_leaves(date,date,jsonb)'::regprocedure,
      'public.hr_scx_link(jsonb)'::regprocedure, 'public.hr_scx_exempt(uuid,boolean)'::regprocedure,
      'public.hr_scx_offday_save(jsonb)'::regprocedure, 'public.hr_scx_offday_delete(uuid)'::regprocedure)
    and p.prosecdef and 'search_path=""' = any(p.proconfig)
    and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute');
  if n = 6
     and (select count(*) from pg_class c where c.oid in ('public.hr_scx_codes'::regclass, 'public.hr_scx_scans'::regclass, 'public.hr_scx_leaves'::regclass,
            'public.hr_scx_imports'::regclass, 'public.hr_scx_offdays'::regclass)
          and c.relrowsecurity
          and exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'zz_readonly_guard')
          and not has_table_privilege('authenticated', c.oid, 'insert') and not has_table_privilege('authenticated', c.oid, 'update')
          and not has_table_privilege('authenticated', c.oid, 'delete') and not has_table_privilege('anon', c.oid, 'select')) = 5
     and (select prosrc like '%v_row.scx_code := null%' from pg_proc where oid = 'public.hr_restore(uuid)'::regprocedure) then
    ok := ok + 1; r := r || E'\nPASS 10 catalog: definer, search_path, no anon, RLS + guard, select only, hr_restore patched';
  else bad := bad + 1; r := r || E'\nFAIL 10 catalog (functions ok ' || n || ' of 6)'; end if;

  -- 11..22 reading (hr_scx_read). Made-up codes 99011–99015 (and 99100–99399 for the timing line), made-up registry rows; scans
  -- 11–22 Nov 2019 and 26–27 Nov 2019 (25 Nov = gap, no import), online day 19 Nov, break day 20 Nov; "today" = private.hr_bkk_today()
  -- (when today is a weekend, a holiday or a break / event day, the last working day before it is used through the grid's p_today,
  -- because such a day is never a counted day). No delete here, so the check runs without a confirmation prompt.
  v_t := private.hr_bkk_today();
  while extract(isodow from v_t) > 5 or exists (select 1 from public.hr_holidays where day = v_t)
    or exists (select 1 from public.hr_scx_offdays o where o.kind in ('break', 'event') and v_t between o.d1 and o.d2) loop
    v_t := v_t - 1;
  end loop;
  v_real := v_t = private.hr_bkk_today();
  insert into public.hr_scx_offdays (d1, d2, kind, note) values ('2019-11-19', '2019-11-19', 'online', 'ทดสอบ'), ('2019-11-20', '2019-11-20', 'break', 'ทดสอบ');
  insert into public.hr_people (first_name, last_name) values ('ทดสอบ', 'สแกนสาม') returning id into p11;
  insert into public.hr_people (first_name, last_name) values ('ทดสอบ', 'สแกนสี่') returning id into p12;
  select id into p13 from public.hr_people where user_id = v_tch;
  if p13 is null then insert into public.hr_people (first_name, last_name, user_id) values ('ทดสอบ', 'สแกนห้า', v_tch) returning id into p13; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_scx_import_scans('2019-11-11', '2019-11-22', jsonb_build_array(
      jsonb_build_object('c', '99011', 'd', '2019-11-11', 'i', '07:40', 'lm', null, 'o', '15:30'),
      jsonb_build_object('c', '99011', 'd', '2019-11-12', 'i', '08:12', 'lm', 12, 'o', '15:30'),
      jsonb_build_object('c', '99011', 'd', '2019-11-13', 'i', '07:45', 'lm', null, 'o', null),
      jsonb_build_object('c', '99011', 'd', '2019-11-15', 'i', '07:50', 'lm', null, 'o', '15:30'),
      jsonb_build_object('c', '99011', 'd', '2019-11-16', 'i', '08:00', 'lm', null, 'o', '12:00'),
      jsonb_build_object('c', '99011', 'd', '2019-11-18', 'i', '08:20', 'lm', 20, 'o', '15:30'),
      jsonb_build_object('c', '99013', 'd', '2019-11-11', 'i', '07:40', 'lm', null, 'o', '15:30')),
      jsonb_build_array(
        jsonb_build_object('c', '99011', 'n', 'ทดสอบ สาม', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-11', 'l', '2019-11-22'),
        jsonb_build_object('c', '99012', 'n', 'ทดสอบ สี่', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-11', 'l', '2019-11-22'),
        jsonb_build_object('c', '99013', 'n', 'ทดสอบ ห้า', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-11', 'l', '2019-11-22')));
    perform public.hr_scx_import_scans('2019-11-26', '2019-11-27', jsonb_build_array(
      jsonb_build_object('c', '99011', 'd', '2019-11-26', 'i', '07:40', 'lm', null, 'o', '15:30'),
      jsonb_build_object('c', '99011', 'd', '2019-11-27', 'i', '07:41', 'lm', null, 'o', '15:30')),
      jsonb_build_array(jsonb_build_object('c', '99011', 'n', 'ทดสอบ สาม', 'dp', 'แผนก ทดสอบ', 'f', '2019-11-26', 'l', '2019-11-27')));
    perform public.hr_scx_import_leaves('2019-11-11', '2019-11-30', jsonb_build_array(
      jsonb_build_object('c', '99011', 'form', 'เต็มวัน', 'd1', '2019-11-15', 'd2', '2019-11-15', 'amt', 1, 'unit', 'day', 'kind', 'ลากิจ', 'filed', '2019-11-14'),
      jsonb_build_object('c', '99011', 'form', 'ครึ่งวันเช้า', 'd1', '2019-11-18', 'd2', '2019-11-18', 'amt', 0.5, 'unit', 'day', 'kind', 'ลากิจ', 'filed', '2019-11-15'),
      jsonb_build_object('c', '99013', 'form', 'เต็มวัน', 'd1', '2019-11-15', 'd2', '2019-11-18', 'amt', 4, 'unit', 'day', 'kind', 'ลาป่วย', 'filed', '2019-11-14')));
    perform public.hr_scx_link(jsonb_build_array(jsonb_build_object('person', p11, 'code', '99011'), jsonb_build_object('person', p12, 'code', '99012'),
      jsonb_build_object('person', p13, 'code', '99013')));
    perform public.hr_scx_exempt(p12, true);
    perform public.hr_scx_import_scans(v_t, v_t, jsonb_build_array(jsonb_build_object('c', '99014', 'd', to_char(v_t, 'YYYY-MM-DD'), 'i', '07:50', 'lm', null, 'o', null)),
      jsonb_build_array(jsonb_build_object('c', '99014', 'f', to_char(v_t, 'YYYY-MM-DD'), 'l', to_char(v_t, 'YYYY-MM-DD')),
        jsonb_build_object('c', '99015', 'f', to_char(v_t, 'YYYY-MM-DD'), 'l', to_char(v_t, 'YYYY-MM-DD'))));
    select jsonb_object_agg(x ->> 'day', x::jsonb) into dj from public.hr_scx_days('2019-11-11', '2019-11-27', '99011') x;
    select jsonb_object_agg(x ->> 'day', x::jsonb) into ej from public.hr_scx_days('2019-11-11', '2019-11-11', '99012') x;
    if v_real then
      select jsonb_object_agg(s.x ->> 'code', s.x::jsonb) into tj
        from (select * from public.hr_scx_days(v_t, v_t, '99014') union all select * from public.hr_scx_days(v_t, v_t, '99015')) s(x);
    end if;
    select p into sj from jsonb_array_elements(public.hr_scx_summary('2019-11-11', '2019-11-27') -> 'people') p where p ->> 'code' = '99011';
    e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  if not v_real then
    select jsonb_object_agg(g.code, to_jsonb(g)) into tj from private.hr_scx_grid(v_t, v_t, array['99014', '99015'], v_t) g;
  end if;

  -- 11 on-time scan → came
  if e = 'none' and dj -> '2019-11-11' ->> 'st' = 'came' and (dj -> '2019-11-11' ->> 'counted')::boolean
     and dj -> '2019-11-11' ->> 'in_time' = '07:40' and jsonb_array_length(dj -> '2019-11-11' -> 'flags') = 0 then
    ok := ok + 1; r := r || E'\nPASS 11 on-time scan = came';
  else bad := bad + 1; r := r || E'\nFAIL 11 err ' || e || ' st ' || coalesce(dj -> '2019-11-11' ->> 'st', 'null'); end if;

  -- 12 late 12 → late, late_min 12
  if dj -> '2019-11-12' ->> 'st' = 'late' and (dj -> '2019-11-12' ->> 'late_min')::int = 12 then
    ok := ok + 1; r := r || E'\nPASS 12 late 12 = late, late_min 12';
  else bad := bad + 1; r := r || E'\nFAIL 12 st ' || coalesce(dj -> '2019-11-12' ->> 'st', 'null'); end if;

  -- 13 scan-in only on a past day → came + no_out
  if dj -> '2019-11-13' ->> 'st' = 'came' and dj -> '2019-11-13' -> 'flags' ? 'no_out' and not (dj -> '2019-11-13' -> 'flags' ? 'out_wait') then
    ok := ok + 1; r := r || E'\nPASS 13 past day scan-in only = came + no_out';
  else bad := bad + 1; r := r || E'\nFAIL 13 ' || coalesce((dj -> '2019-11-13')::text, 'null'); end if;

  -- 14 today scan-in only → came + out_wait, never no_out
  if tj -> '99014' ->> 'st' = 'came' and tj -> '99014' -> 'flags' ? 'out_wait' and not (tj -> '99014' -> 'flags' ? 'no_out') then
    ok := ok + 1; r := r || E'\nPASS 14 today scan-in only = out_wait, not no_out' || case when v_real then '' else ' (weekend: grid with p_today)' end;
  else bad := bad + 1; r := r || E'\nFAIL 14 ' || coalesce((tj -> '99014')::text, 'null'); end if;

  -- 15 today nothing → wait
  if tj -> '99015' ->> 'st' = 'wait' and jsonb_array_length(tj -> '99015' -> 'flags') = 0 then
    ok := ok + 1; r := r || E'\nPASS 15 today no scan = wait';
  else bad := bad + 1; r := r || E'\nFAIL 15 st ' || coalesce(tj -> '99015' ->> 'st', 'null'); end if;

  -- 16 full-day leave + scan → leave + scan_on_leave
  if dj -> '2019-11-15' ->> 'st' = 'leave' and dj -> '2019-11-15' ->> 'lv_kind' = 'ลากิจ' and dj -> '2019-11-15' -> 'flags' ? 'scan_on_leave' then
    ok := ok + 1; r := r || E'\nPASS 16 full-day leave with a scan = leave + scan_on_leave';
  else bad := bad + 1; r := r || E'\nFAIL 16 st ' || coalesce(dj -> '2019-11-15' ->> 'st', 'null'); end if;

  -- 17 "ครึ่งวันเช้า" with late 20 → half_am, not late
  if dj -> '2019-11-18' ->> 'st' = 'came' and dj -> '2019-11-18' -> 'flags' ? 'half_am' and dj -> '2019-11-18' ->> 'lv_form' = 'ครึ่งวันเช้า' then
    ok := ok + 1; r := r || E'\nPASS 17 morning half-day leave excuses late (came + half_am)';
  else bad := bad + 1; r := r || E'\nFAIL 17 st ' || coalesce(dj -> '2019-11-18' ->> 'st', 'null'); end if;

  -- 18 exempt person → exempt; online offday → online; break day → not returned; Saturday scan → off (not counted)
  if ej -> '2019-11-11' ->> 'st' = 'exempt' and dj -> '2019-11-19' ->> 'st' = 'online' and not (dj ? '2019-11-20')
     and dj -> '2019-11-16' ->> 'st' = 'off' and not (dj -> '2019-11-16' ->> 'counted')::boolean then
    ok := ok + 1; r := r || E'\nPASS 18 exempt, online day, break day not returned, weekend scan = off';
  else bad := bad + 1; r := r || E'\nFAIL 18 exempt ' || coalesce(ej -> '2019-11-11' ->> 'st', 'null') || ' online ' || coalesce(dj -> '2019-11-19' ->> 'st', 'null'); end if;

  -- 19 gap day (no import covers 25 Nov) → not returned; summary 99011: 11 counted, came 6, late 1 / 12 min, no_out 1, none 3,
  -- online 1, ลากิจ 1.5 (full 1 + morning half 0.5)
  if not (dj ? '2019-11-25') and (sj ->> 'counted')::int = 11 and (sj ->> 'came')::int = 6 and (sj ->> 'late')::int = 1
     and (sj ->> 'late_min')::int = 12 and (sj ->> 'no_out')::int = 1 and (sj ->> 'none')::int = 3 and (sj ->> 'online')::int = 1
     and (sj -> 'leave' ->> 'ลากิจ')::numeric = 1.5 and (sj ->> 'linked')::boolean then
    ok := ok + 1; r := r || E'\nPASS 19 gap day not counted; summary totals right';
  else bad := bad + 1; r := r || E'\nFAIL 19 gap ' || (dj ? '2019-11-25') || ' summary ' || coalesce((sj - 'name' - 'dept' - 'person_id')::text, 'null'); end if;

  -- 20 a teacher asking for another code gets their own rows only (days, leaves); summary = 1 row, own code; a leave Fri–Mon = 2 days
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    select count(*), count(*) filter (where x ->> 'code' = '99013') into n, m from public.hr_scx_days('2019-11-11', '2019-11-27', '99011') x;
    select count(*) filter (where x ->> 'kind' = 'ลาป่วย') || '/' || count(*) into t from public.hr_scx_leaves_of('99011', '2019-11-01', '2019-11-30') x;
    j := public.hr_scx_summary('2019-11-11', '2019-11-27');
    e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  if e = 'none' and n > 0 and n = m and t = '1/1' and jsonb_array_length(j -> 'people') = 1 and j -> 'people' -> 0 ->> 'code' = '99013'
     and (j -> 'people' -> 0 -> 'leave' ->> 'ลาป่วย')::numeric = 2 then
    ok := ok + 1; r := r || E'\nPASS 20 teacher reads own code only; summary 1 row; Fri–Mon leave = 2 working days';
  else bad := bad + 1; r := r || E'\nFAIL 20 err ' || e || ' rows ' || n || '/' || m || ' leaves ' || coalesce(t, 'null'); end if;

  -- 21 a second scan import covering only 27 Nov replaces that day and leaves 26 Nov untouched
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_scx_import_scans('2019-11-27', '2019-11-27', jsonb_build_array(
      jsonb_build_object('c', '99011', 'd', '2019-11-27', 'i', '07:55', 'lm', null, 'o', '15:30')),
      jsonb_build_array(jsonb_build_object('c', '99011', 'f', '2019-11-27', 'l', '2019-11-27')));
    e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  if e = 'none' and (select in_time from public.hr_scx_scans where code = '99011' and day = '2019-11-26') = '07:40'
     and (select in_time from public.hr_scx_scans where code = '99011' and day = '2019-11-27') = '07:55'
     and (select count(*) from public.hr_scx_scans where code = '99011' and day between '2019-11-26' and '2019-11-27') = 2 then
    ok := ok + 1; r := r || E'\nPASS 21 one-day re-import replaces that day only';
  else bad := bad + 1; r := r || E'\nFAIL 21 err ' || e; end if;

  -- 22 a scan row outside p_d1..p_d2 → 22023; a late value that is not a whole number 0–600 → 22023
  set local role authenticated;
  n := 0;
  begin perform public.hr_scx_import_scans('2019-11-26', '2019-11-27', jsonb_build_array(
      jsonb_build_object('c', '99011', 'd', '2019-11-28', 'i', '07:40', 'lm', null, 'o', '15:30')), '[]'::jsonb);
  exception when others then if sqlstate = '22023' then n := n + 1; end if; end;
  begin perform public.hr_scx_import_scans('2019-11-26', '2019-11-27', jsonb_build_array(
      jsonb_build_object('c', '99011', 'd', '2019-11-26', 'i', '07:40', 'lm', 12.5, 'o', '15:30')), '[]'::jsonb);
  exception when others then if sqlstate = '22023' then n := n + 1; end if; end;
  begin perform public.hr_scx_import_scans('2019-11-26', '2019-11-27', jsonb_build_array(
      jsonb_build_object('c', '99011', 'd', '2019-11-26', 'i', '07:40', 'lm', 601, 'o', '15:30')), '[]'::jsonb);
  exception when others then if sqlstate = '22023' then n := n + 1; end if; end;
  reset role;
  if n = 3 and (select in_time from public.hr_scx_scans where code = '99011' and day = '2019-11-26') = '07:40' then
    ok := ok + 1; r := r || E'\nPASS 22 row outside the range / bad late value = 22023, nothing changed';
  else bad := bad + 1; r := r || E'\nFAIL 22 refused ' || n || ' of 3'; end if;

  -- 23..30 review round 1 (hr_scx_read_fix). Made-up codes 99021–99025, scans 2–6 Dec 2019 (Mon–Fri), a made-up TK HR leave
  -- (user = the test teacher, person = a made-up registry row). 99022 is listed with a blank first / last day; 99025 is unlinked with a
  -- window of 3–4 Dec and is listed again blank in a later import.
  insert into public.hr_people (first_name, last_name, scx_code, active) values ('ทดสอบ', 'สแกนหก', '99021', false) returning id into p21;
  insert into public.hr_people (first_name, last_name, scx_code) values ('ทดสอบ', 'สแกนเจ็ด', '99023') returning id into p23;
  insert into public.hr_people (first_name, last_name, scx_code) values ('ทดสอบ', 'สแกนแปด', '99024');
  insert into public.hr_leaves (user_id, person_id, kind, start_date, end_date, half, days, fy, status)
    values (v_tch, p23, 'sick', '2019-12-03', '2019-12-03', null, 1, 2020, 'approved'),
           (v_tch, p23, 'personal', '2019-12-04', '2019-12-04', 'am', 0.5, 2020, 'approved');
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_scx_import_scans('2019-12-02', '2019-12-06', jsonb_build_array(
      jsonb_build_object('c', '99021', 'd', '2019-12-02', 'i', '07:40', 'lm', null, 'o', '15:30'),
      jsonb_build_object('c', '99023', 'd', '2019-12-03', 'i', '07:40', 'lm', null, 'o', '15:30'),
      jsonb_build_object('c', '99024', 'd', '2019-12-02', 'i', '07:40', 'lm', null, 'o', null),
      jsonb_build_object('c', '99024', 'd', '2019-12-03', 'i', '07:45', 'lm', null, 'o', '15:30')),
      jsonb_build_array(
        jsonb_build_object('c', '99021', 'f', '2019-12-02', 'l', '2019-12-06'),
        jsonb_build_object('c', '99022', 'f', '', 'l', ''),
        jsonb_build_object('c', '99023', 'f', '2019-12-02', 'l', '2019-12-06'),
        jsonb_build_object('c', '99024', 'f', '2019-12-02', 'l', '2019-12-06'),
        jsonb_build_object('c', '99025', 'f', '2019-12-03', 'l', '2019-12-04')));
    perform public.hr_scx_import_scans('2019-12-09', '2019-12-13', '[]'::jsonb,
      jsonb_build_array(jsonb_build_object('c', '99025', 'f', '', 'l', '')));
    perform public.hr_scx_import_leaves('2019-12-01', '2019-12-31', jsonb_build_array(
      jsonb_build_object('c', '99024', 'form', 'ครึ่งวันบ่าย', 'd1', '2019-12-02', 'd2', '2019-12-02', 'amt', 0.5, 'unit', 'day', 'kind', 'ลากิจ', 'filed', '2019-12-01'),
      jsonb_build_object('c', '99024', 'form', 'ชั่วโมง', 'd1', '2019-12-03', 'd2', '2019-12-03', 'amt', 2.5, 'unit', 'hour', 'kind', 'ลากิจ', 'filed', '2019-12-02'),
      jsonb_build_object('c', '99024', 'form', 'ครึ่งวันเช้า', 'd1', '2019-12-05', 'd2', '2019-12-05', 'amt', 0.5, 'unit', 'day', 'kind', 'ลากิจ', 'filed', '2019-12-04'),
      jsonb_build_object('c', '99024', 'form', 'ครึ่งวันบ่าย', 'd1', '2019-12-05', 'd2', '2019-12-05', 'amt', 0.5, 'unit', 'day', 'kind', 'ลาป่วย', 'filed', '2019-12-04')));
    select jsonb_object_agg(x ->> 'code' || ' ' || (x ->> 'day'), x::jsonb) into dk from (
      select * from public.hr_scx_days('2019-12-02', '2019-12-13', '99021') union all select * from public.hr_scx_days('2019-12-02', '2019-12-13', '99022')
      union all select * from public.hr_scx_days('2019-12-02', '2019-12-13', '99023') union all select * from public.hr_scx_days('2019-12-02', '2019-12-13', '99024')
      union all select * from public.hr_scx_days('2019-12-02', '2019-12-13', '99025')) s(x);
    select coalesce(jsonb_object_agg(p ->> 'code', p - 'name' - 'dept' - 'person_id'), '{}'::jsonb) into sk
      from jsonb_array_elements(public.hr_scx_summary('2019-12-02', '2019-12-13') -> 'people') p where p ->> 'code' between '99021' and '99025';
    select count(*) into m from public.hr_scx_days('2019-11-11', '2019-12-13', null);
    select p into su from jsonb_array_elements(public.hr_scx_summary('2019-11-11', '2019-11-27') -> 'people') p where p ->> 'code' = '99011';
    e := 'none';
  exception when others then e := sqlstate; end;
  reset role;

  -- 23 a code listed with a blank first / last day gets no window and no counted day; a blank in a later import keeps a stored window
  if e = 'none' and (select first_day is null and last_day is null from public.hr_scx_codes where code = '99022')
     and not exists (select 1 from jsonb_object_keys(dk) k where k like '99022 %') and (sk -> '99022' ->> 'counted')::int = 0
     and (select first_day = '2019-12-03' and last_day = '2019-12-04' from public.hr_scx_codes where code = '99025') then
    ok := ok + 1; r := r || E'\nPASS 23 blank first / last day = no window, no counted day; a later blank keeps the stored window';
  else bad := bad + 1; r := r || E'\nFAIL 23 err ' || e || ' 99022 ' || coalesce((sk -> '99022' ->> 'counted'), 'null'); end if;

  -- 24 an inactive person's past scan day is still counted (came), and counts in the summary
  if dk -> '99021 2019-12-02' ->> 'st' = 'came' and (dk -> '99021 2019-12-02' ->> 'counted')::boolean
     and (sk -> '99021' ->> 'came')::int = 1 and (sk -> '99021' ->> 'counted')::int = 5 then
    ok := ok + 1; r := r || E'\nPASS 24 inactive person: past scan day counted (came), summary counted 5 / came 1';
  else bad := bad + 1; r := r || E'\nFAIL 24 ' || coalesce((dk -> '99021 2019-12-02')::text, 'null'); end if;

  -- 25 an approved TK HR leave on a day with a scan → came, tkhr 0 for that day; a TK HR morning half with no scan → tkhr + half_am,
  -- tkhr total 0.5
  if dk -> '99023 2019-12-03' ->> 'st' = 'came' and dk -> '99023 2019-12-04' ->> 'st' = 'tkhr' and dk -> '99023 2019-12-04' -> 'flags' ? 'half_am'
     and (sk -> '99023' ->> 'tkhr')::numeric = 0.5 and (sk -> '99023' ->> 'came')::int = 1 then
    ok := ok + 1; r := r || E'\nPASS 25 TK HR leave + scan = came, not counted as tkhr; TK HR half day = tkhr 0.5';
  else bad := bad + 1; r := r || E'\nFAIL 25 tkhr ' || coalesce(sk -> '99023' ->> 'tkhr', 'null') || ' st ' || coalesce(dk -> '99023 2019-12-03' ->> 'st', 'null'); end if;

  -- 26 a morning half (ลากิจ) + an afternoon half (ลาป่วย) on one day → leave, half_am + half_pm; leave total 1 for that day
  if dk -> '99024 2019-12-05' ->> 'st' = 'leave' and dk -> '99024 2019-12-05' -> 'flags' ? 'half_am' and dk -> '99024 2019-12-05' -> 'flags' ? 'half_pm'
     and (sk -> '99024' -> 'leave' ->> 'ลาป่วย')::numeric = 0.5 and (sk -> '99024' -> 'leave' ->> 'ลากิจ')::numeric = 1 then
    ok := ok + 1; r := r || E'\nPASS 26 morning + afternoon half on one day = leave, both flags, 1 day (ลากิจ 0.5 of it + afternoon 0.5 of 2 Dec)';
  else bad := bad + 1; r := r || E'\nFAIL 26 ' || coalesce((dk -> '99024 2019-12-05')::text, 'null') || ' leave ' || coalesce((sk -> '99024' -> 'leave')::text, 'null'); end if;

  -- 27 an afternoon half with a scan-in only → came + half_pm, no no_out
  if dk -> '99024 2019-12-02' ->> 'st' = 'came' and dk -> '99024 2019-12-02' -> 'flags' ? 'half_pm'
     and not (dk -> '99024 2019-12-02' -> 'flags' ? 'no_out') and (sk -> '99024' ->> 'no_out')::int = 0 then
    ok := ok + 1; r := r || E'\nPASS 27 afternoon half excuses the missing scan-out (came + half_pm, no no_out)';
  else bad := bad + 1; r := r || E'\nFAIL 27 ' || coalesce((dk -> '99024 2019-12-02')::text, 'null'); end if;

  -- 28 an hourly leave → flag hours, leave_hours 2.5, not in the leave days
  if dk -> '99024 2019-12-03' ->> 'st' = 'came' and dk -> '99024 2019-12-03' -> 'flags' ? 'hours'
     and (sk -> '99024' ->> 'leave_hours')::numeric = 2.5 then
    ok := ok + 1; r := r || E'\nPASS 28 hourly leave = flag hours, leave_hours 2.5';
  else bad := bad + 1; r := r || E'\nFAIL 28 hours ' || coalesce(sk -> '99024' ->> 'leave_hours', 'null'); end if;

  -- 29 an unlinked code counts only inside its own window (3–4 Dec): 2 counted days, status none, linked false
  if (select count(*) from jsonb_object_keys(dk) k where k like '99025 %') = 2 and dk -> '99025 2019-12-03' ->> 'st' = 'none'
     and dk -> '99025 2019-12-04' ->> 'st' = 'none' and (sk -> '99025' ->> 'counted')::int = 2 and not (sk -> '99025' ->> 'linked')::boolean then
    ok := ok + 1; r := r || E'\nPASS 29 unlinked code: counted only in its window (2 days, none), linked false';
  else bad := bad + 1; r := r || E'\nFAIL 29 counted ' || coalesce(sk -> '99025' ->> 'counted', 'null'); end if;

  -- 30 a reader calling hr_scx_days with p_code null gets no rows; on_time = came − late (99011 earlier: came 6, late 1 → on_time 5,
  -- tkhr 0)
  if m = 0 and (su ->> 'came')::int = 6 and (su ->> 'late')::int = 1 and (su ->> 'on_time')::int = 5 and (su ->> 'tkhr')::numeric = 0 then
    ok := ok + 1; r := r || E'\nPASS 30 reader + p_code null = no rows; on_time = came − late (5)';
  else bad := bad + 1; r := r || E'\nFAIL 30 rows ' || m; end if;

  -- 31..36 fix wave (hr_scx_open_day). A day whose newest covering scan import was made on that same Bangkok date is still open
  -- (flag partial: wait / out_wait, never none / no_out) until a later import covers it; an hourly leave on a day with no scan = none
  -- + hours (not half). Made-up codes 99031–99033, Mon 16 and Tue 17 Dec 2019; the imports' time is set by hand (as the owner).
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_scx_import_scans('2019-12-16', '2019-12-16', jsonb_build_array(
      jsonb_build_object('c', '99031', 'd', '2019-12-16', 'i', '07:40', 'lm', null, 'o', null)),
      jsonb_build_array(jsonb_build_object('c', '99031', 'f', '2019-12-16', 'l', '2019-12-16'),
        jsonb_build_object('c', '99032', 'f', '2019-12-16', 'l', '2019-12-16'), jsonb_build_object('c', '99033', 'f', '2019-12-16', 'l', '2019-12-16')));
    perform public.hr_scx_import_scans('2019-12-17', '2019-12-17', jsonb_build_array(
      jsonb_build_object('c', '99031', 'd', '2019-12-17', 'i', '07:40', 'lm', null, 'o', '15:30')),
      jsonb_build_array(jsonb_build_object('c', '99031', 'f', '2019-12-17', 'l', '2019-12-17'),
        jsonb_build_object('c', '99032', 'f', '2019-12-17', 'l', '2019-12-17'), jsonb_build_object('c', '99033', 'f', '2019-12-17', 'l', '2019-12-17')));
    perform public.hr_scx_import_leaves('2019-12-17', '2019-12-17', jsonb_build_array(
      jsonb_build_object('c', '99033', 'form', 'ชั่วโมง', 'd1', '2019-12-17', 'd2', '2019-12-17', 'amt', 2, 'unit', 'hour', 'kind', 'ลากิจ', 'filed', '2019-12-16')));
    e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  update public.hr_scx_imports set at = '2019-12-16 10:00+07' where kind = 'scan' and d1 = '2019-12-16' and d2 = '2019-12-16';
  update public.hr_scx_imports set at = '2019-12-18 09:00+07' where kind = 'scan' and d1 = '2019-12-17' and d2 = '2019-12-17';
  set local role authenticated;
  begin
    select jsonb_object_agg(x ->> 'code' || ' ' || (x ->> 'day'), x::jsonb) into dk from (
      select * from public.hr_scx_days('2019-12-16', '2019-12-17', '99031') union all select * from public.hr_scx_days('2019-12-16', '2019-12-17', '99032')
      union all select * from public.hr_scx_days('2019-12-16', '2019-12-17', '99033')) s(x);
    select coalesce(jsonb_object_agg(p ->> 'code', p - 'name' - 'dept' - 'person_id'), '{}'::jsonb) into sk
      from jsonb_array_elements(public.hr_scx_summary('2019-12-16', '2019-12-17') -> 'people') p where p ->> 'code' between '99031' and '99033';
  exception when others then e := sqlstate; end;
  reset role;

  -- 31 scan-in only on a day imported the same day → came + out_wait + partial, not no_out
  if e = 'none' and dk -> '99031 2019-12-16' ->> 'st' = 'came' and dk -> '99031 2019-12-16' -> 'flags' ? 'out_wait'
     and dk -> '99031 2019-12-16' -> 'flags' ? 'partial' and not (dk -> '99031 2019-12-16' -> 'flags' ? 'no_out') then
    ok := ok + 1; r := r || E'\nPASS 31 day imported the same day: scan-in only = came + out_wait + partial, not no_out';
  else bad := bad + 1; r := r || E'\nFAIL 31 err ' || e || ' ' || coalesce((dk -> '99031 2019-12-16')::text, 'null'); end if;

  -- 32 no scan on that day → wait + partial, not none; the next day (imported a day later) → none, no partial
  if dk -> '99032 2019-12-16' ->> 'st' = 'wait' and dk -> '99032 2019-12-16' -> 'flags' ? 'partial'
     and dk -> '99032 2019-12-17' ->> 'st' = 'none' and not (dk -> '99032 2019-12-17' -> 'flags' ? 'partial') then
    ok := ok + 1; r := r || E'\nPASS 32 no scan on the open day = wait + partial; a day imported later = none';
  else bad := bad + 1; r := r || E'\nFAIL 32 ' || coalesce(dk -> '99032 2019-12-16' ->> 'st', 'null') || ' / ' || coalesce(dk -> '99032 2019-12-17' ->> 'st', 'null'); end if;

  -- 33 an hourly leave on a day with no scan → none + hours (not half)
  if dk -> '99033 2019-12-17' ->> 'st' = 'none' and dk -> '99033 2019-12-17' -> 'flags' ? 'hours' then
    ok := ok + 1; r := r || E'\nPASS 33 hourly leave + no scan = none + hours (not half)';
  else bad := bad + 1; r := r || E'\nFAIL 33 ' || coalesce((dk -> '99033 2019-12-17')::text, 'null'); end if;

  -- 34 summary: the open day counts in wait / open, never in none / no_out; the hourly no-scan day counts in none
  if (sk -> '99031' ->> 'counted')::int = 2 and (sk -> '99031' ->> 'came')::int = 2 and (sk -> '99031' ->> 'no_out')::int = 0
     and (sk -> '99031' ->> 'open')::int = 1 and (sk -> '99032' ->> 'wait')::int = 1 and (sk -> '99032' ->> 'none')::int = 1
     and (sk -> '99032' ->> 'open')::int = 1 and (sk -> '99033' ->> 'none')::int = 1 and (sk -> '99033' ->> 'half')::int = 0
     and (sk -> '99033' ->> 'wait')::int = 1 and (sk -> '99031' ->> 'exempt_days')::int = 0 then
    ok := ok + 1; r := r || E'\nPASS 34 summary: open day in wait / open, not in none / no_out; hourly no-scan day in none';
  else bad := bad + 1; r := r || E'\nFAIL 34 ' || coalesce(sk::text, 'null'); end if;

  -- 35 importing the open day again later closes it: came + no_out, none (no partial)
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.hr_scx_import_scans('2019-12-16', '2019-12-16', jsonb_build_array(
      jsonb_build_object('c', '99031', 'd', '2019-12-16', 'i', '07:40', 'lm', null, 'o', null)),
      jsonb_build_array(jsonb_build_object('c', '99031', 'f', '2019-12-16', 'l', '2019-12-16'), jsonb_build_object('c', '99032', 'f', '2019-12-16', 'l', '2019-12-16')));
    select jsonb_object_agg(x ->> 'code', x::jsonb) into dk from (
      select * from public.hr_scx_days('2019-12-16', '2019-12-16', '99031') union all select * from public.hr_scx_days('2019-12-16', '2019-12-16', '99032')) s(x);
    e := 'none';
  exception when others then e := sqlstate; end;
  reset role;
  if e = 'none' and dk -> '99031' ->> 'st' = 'came' and dk -> '99031' -> 'flags' ? 'no_out' and not (dk -> '99031' -> 'flags' ? 'partial')
     and dk -> '99032' ->> 'st' = 'none' and not (dk -> '99032' -> 'flags' ? 'partial') then
    ok := ok + 1; r := r || E'\nPASS 35 a later import closes the day: came + no_out, none';
  else bad := bad + 1; r := r || E'\nFAIL 35 err ' || e || ' ' || coalesce(dk::text, 'null'); end if;

  -- 36 catalog: the grid is not callable by users; the summary is definer, search_path '', no anon
  if not has_function_privilege('authenticated', 'private.hr_scx_grid(date,date,text[],date)', 'execute')
     and not has_function_privilege('anon', 'public.hr_scx_summary(date,date)', 'execute')
     and (select prosecdef and 'search_path=""' = any (proconfig) from pg_proc where oid = 'public.hr_scx_summary(date,date)'::regprocedure) then
    ok := ok + 1; r := r || E'\nPASS 36 catalog: grid private, summary definer + search_path, no anon';
  else bad := bad + 1; r := r || E'\nFAIL 36 catalog'; end if;

  -- timing (information, not a check): 300 made-up codes × 23 weekdays of Oct 2019 + 60 leaves, summary of 31 days and of a fiscal year
  insert into public.hr_scx_codes (code, name, dept, first_day, last_day)
    select (99100 + i)::text, 'ทดสอบ', 'แผนก ทดสอบ', '2019-10-01', '2019-10-31' from generate_series(0, 299) i;
  insert into public.hr_scx_scans (code, day, in_time, late_min, out_time)
    select (99100 + i)::text, d::date, case when i % 7 = 0 then '08:10'::time else '07:45'::time end, case when i % 7 = 0 then 10 end,
           case when i % 11 = 0 then null else '15:30'::time end
    from generate_series(0, 299) i, generate_series('2019-10-01'::date, '2019-10-31'::date, interval '1 day') d
    where extract(isodow from d) <= 5;
  insert into public.hr_scx_imports (kind, d1, d2, rows, people) values ('scan', '2019-10-01', '2019-10-31', 6900, 300);
  insert into public.hr_scx_leaves (key, code, form, d1, d2, amt, unit, kind)
    select md5('timing' || i), (99100 + i * 5)::text, case when i % 3 = 0 then 'ครึ่งวันบ่าย' else 'เต็มวัน' end,
           '2019-10-07'::date + i % 20, '2019-10-07'::date + i % 20 + (i % 3), 1, 'day', 'ลาป่วย'
    from generate_series(0, 59) i;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute 'explain (analyze, format json) select public.hr_scx_summary(''2019-10-01'', ''2019-10-31'')' into j;
  t := round((j -> 0 ->> 'Execution Time')::numeric)::text;
  execute 'explain (analyze, format json) select public.hr_scx_summary(''2019-10-01'', ''2020-09-30'')' into j;
  t := t || ' ms (31 days) · ' || round((j -> 0 ->> 'Execution Time')::numeric)::text || ' ms (fiscal year)';
  execute 'explain (analyze, format json) select public.hr_scx_days(''2019-10-01'', ''2020-09-30'', ''99100'')' into j;
  t := t || ' · days one person fiscal year ' || round((j -> 0 ->> 'Execution Time')::numeric)::text || ' ms';
  reset role;
  r := r || E'\nINFO timing hr_scx_summary ' || (select count(*) from public.hr_scx_codes) || ' codes: ' || t;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
