-- check hr_scx (1 Jan 2027): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Actors picked by role only; errors reported as sqlstate only; made-up codes 99001–99003 and made-up registry rows; dates in 2019
-- (before any real import) so the leave removal counts only see the rows made here.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; j jsonb; t text;
  v_adm uuid; v_tch uuid; pa uuid; pb uuid; v_off uuid;
  s_rows jsonb; s_codes jsonb; l1 jsonb; l2 jsonb; l3 jsonb;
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

  -- 11..20 added by hr_scx_read

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
