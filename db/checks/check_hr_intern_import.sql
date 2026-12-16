-- TK HR: hr_intern_import behaviour check (migration hr_intern_import). One do-block, everything rolled back (ends with ROLLED BACK on purpose).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_off uuid; v_other uuid; v_pend uuid; v_pemail text; v_mp public.hr_people; v_mname text;
  j jsonb; n int; v_old uuid; v_upd timestamptz;
begin
  select user_id into v_off from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id into v_other from public.profiles p where p.role = 'teacher'
    and not exists (select 1 from public.hr_roles x where x.user_id = p.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id
                    where t.kind = 'team' and t.status <> 'cancelled' and h.user_id = p.id) limit 1;
  select id, email into v_pend, v_pemail from public.profiles where role = 'pending' and not exists (select 1 from public.hr_interns i where i.user_id = profiles.id) limit 1;
  select h.* into v_mp from public.hr_people h where h.active and (select count(*) from public.hr_people x where x.active and x.first_name = h.first_name and x.last_name = h.last_name) = 1 limit 1;
  v_mname := v_mp.first_name || ' ' || v_mp.last_name;
  -- an intern already registered (to test "already in the system" and that it is never changed)
  insert into public.hr_interns (first_name, last_name, email) values ('มีอยู่แล้ว', 'ทดสอบนำเข้า', 'already.there@example.invalid') returning id, updated_at into v_old, v_upd;

  -- 1 a teacher without the intern job is refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_import('[{"first_name":"x"}]'); bad := bad + 1; r := r || 'FAIL 1 teacher imported' || chr(10);
  exception when insufficient_privilege then ok := ok + 1; r := r || 'PASS 1 teacher without the intern job cannot import' || chr(10); end;

  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- 2 empty / too many
  begin perform public.hr_intern_import('[]'); bad := bad + 1; r := r || 'FAIL 2 empty batch accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 empty batch refused' || chr(10); end;
  begin perform public.hr_intern_import((select jsonb_agg(jsonb_build_object('first_name', 'ก' || g)) from generate_series(1, 201) g)); bad := bad + 1; r := r || 'FAIL 3 201 rows accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 more than 200 rows refused' || chr(10); end;

  -- 4 a mixed batch
  j := public.hr_intern_import(jsonb_build_array(
    jsonb_build_object('row', 1, 'prefix', 'นางสาว', 'first_name', 'นำเข้าหนึ่ง', 'last_name', 'ทดสอบ', 'email', coalesce(v_pemail, 'one@example.invalid'), 'phone', '081-234-5678',
      'year', '2569', 'term', '2', 'start_date', '2026-11-03', 'end_date', '2027-02-26', 'mentor', v_mname, 'university', 'ม.ตัวอย่าง'),
    jsonb_build_object('row', 2, 'first_name', 'นำเข้าสอง', 'last_name', 'ทดสอบ', 'mentor', 'ไม่มีชื่อนี้ ในทะเบียน'),
    jsonb_build_object('row', 3, 'first_name', 'อีเมลผิด', 'email', 'abc'),
    jsonb_build_object('row', 4, 'first_name', 'เบอร์ผิด', 'phone', '12345'),
    jsonb_build_object('row', 5, 'first_name', ''),
    jsonb_build_object('row', 6, 'first_name', 'วันผิด', 'start_date', '2027-02-01', 'end_date', '2026-11-01'),
    jsonb_build_object('row', 7, 'first_name', 'นำเข้าสอง', 'last_name', 'ทดสอบ'),
    jsonb_build_object('row', 8, 'first_name', 'มีอยู่แล้ว', 'last_name', 'ทดสอบนำเข้า'),
    jsonb_build_object('row', 9, 'first_name', 'วันอ่านไม่ได้', 'start_date', '31/02/2569')));
  if (j ->> 'added')::int = 2 and jsonb_array_length(j -> 'skipped') = 7 then ok := ok + 1; r := r || 'PASS 4 mixed batch: 2 added, 7 skipped' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 4 ' || j::text || chr(10); end if;
  if (select string_agg(x ->> 'row', ',' order by (x ->> 'row')::int) from jsonb_array_elements(j -> 'skipped') x) = '3,4,5,6,7,8,9' then ok := ok + 1; r := r || 'PASS 5 the right rows were skipped (bad e-mail, phone, no name, dates, duplicate in batch, already registered, unreadable date)' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 5 skipped ' || (j -> 'skipped')::text || chr(10); end if;
  select count(*) into n from public.hr_interns where first_name = 'นำเข้าหนึ่ง' and mentor_id = v_mp.id and phone = '0812345678' and start_date = '2026-11-03' and term = 2;
  if n = 1 then ok := ok + 1; r := r || 'PASS 6 mentor found by name, phone cleaned, dates and term saved' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 row 1 ' || n || chr(10); end if;
  if (j ->> 'no_mentor')::int = 1 and exists (select 1 from public.hr_interns where first_name = 'นำเข้าสอง' and mentor_id is null) then ok := ok + 1; r := r || 'PASS 7 unknown mentor left empty and counted' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 7 no_mentor ' || (j ->> 'no_mentor') || chr(10); end if;
  if v_pend is null or exists (select 1 from public.hr_interns where first_name = 'นำเข้าหนึ่ง' and user_id = v_pend) then ok := ok + 1; r := r || 'PASS 8 pending account linked by e-mail' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 8 not linked' || chr(10); end if;
  if (select updated_at from public.hr_interns where id = v_old) = v_upd then ok := ok + 1; r := r || 'PASS 9 the intern already registered was not changed' || chr(10); else bad := bad + 1; r := r || 'FAIL 9 existing changed' || chr(10); end if;
  reset role;
  select count(*) into n from public.hr_history where action = 'นำเข้านักศึกษา' and at > now() - interval '1 minute';
  if n = 1 then ok := ok + 1; r := r || 'PASS 10 one history line for the batch' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 history ' || n || chr(10); end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'hr_intern_import'
    and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute');
  if n = 1 then ok := ok + 1; r := r || 'PASS 11 definer, search_path empty, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 catalog' || chr(10); end if;
  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, chr(10) || r;
end $$;
