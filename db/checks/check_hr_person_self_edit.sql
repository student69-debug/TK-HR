-- ข้อมูลของฉัน: the owner edits every work field; the people job confirms (hr_person_self_edit). One do-block, rolled back.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t uuid; v_pid uuid; v_other uuid; v_off uuid; s text; n int; v_at timestamptz;
begin
  select h.user_id, h.id into v_t, v_pid from public.hr_people h join public.profiles p on p.id = h.user_id
   where p.role = 'teacher' and h.user_id not in (select user_id from public.hr_roles) order by h.id limit 1;
  select h.id into v_other from public.hr_people h where h.id <> v_pid and h.user_id is distinct from v_t order by h.id limit 1;
  select id into v_off from public.profiles where role = 'teacher' and id <> v_t and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_off, 'hr_admin');

  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select updated_at::text into s from public.hr_people where id = v_pid;
  perform public.hr_person_save(jsonb_build_object('id', v_pid, 'seen', s, 'prefix', 'นาย', 'first_name', 'ทดสอบ', 'last_name', 'แก้เอง',
    'staff_type', 'contract_teacher', 'position', 'ครู', 'academic_rank', 'ครูชำนาญการ', 'dept', 'คณิตศาสตร์', 'duty', 'งานทดสอบ',
    'start_date', '2020-05-16', 'birth_date', '1990-01-02', 'note', 'ไม่ควรเปลี่ยน', 'active', false, 'user_id', null));
  reset role;
  select count(*) into n from public.hr_people where id = v_pid and first_name = 'ทดสอบ' and last_name = 'แก้เอง' and prefix = 'นาย'
    and staff_type = 'contract_teacher' and academic_rank = 'ครูชำนาญการ' and dept = 'คณิตศาสตร์' and duty = 'งานทดสอบ'
    and start_date = '2020-05-16' and birth_date = '1990-01-02';
  if n = 1 then ok := ok + 1; r := r || 'PASS 1 owner edits names, type, position, rank, dept, duty, dates' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 self edit' || chr(10); end if;
  select count(*) into n from public.hr_people where id = v_pid and active and user_id = v_t and note is distinct from 'ไม่ควรเปลี่ยน';
  if n = 1 then ok := ok + 1; r := r || 'PASS 2 owner cannot change link / active / officer note' || chr(10); else bad := bad + 1; r := r || 'FAIL 2 locked fields' || chr(10); end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_person_save(jsonb_build_object('id', v_pid, 'first_name', '')); bad := bad + 1; r := r || 'FAIL 3 empty name saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 first name still required' || chr(10); end;
  begin perform public.hr_person_save(jsonb_build_object('id', v_other, 'first_name', 'x')); bad := bad + 1; r := r || 'FAIL 4 edited another person' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 cannot edit another person' || chr(10); end;
  begin perform public.hr_person_confirm(v_pid); bad := bad + 1; r := r || 'FAIL 5 teacher confirmed' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 a teacher cannot confirm' || chr(10); end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select updated_at::text into s from public.hr_people where id = v_pid;
  v_at := public.hr_person_confirm(v_pid);
  reset role;
  select count(*) into n from public.hr_people where id = v_pid and checked_at = v_at and checked_by is not null and updated_at::text = s;
  select n + count(*) * 10 into n from public.hr_history where ref = v_pid::text and action = 'ยืนยันข้อมูลบุคลากร';
  if n = 11 then ok := ok + 1; r := r || 'PASS 6 people job confirms (date + name + history), edit stamp untouched' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 confirm ' || n || chr(10); end if;

  select count(*) into n from pg_proc where oid = 'public.hr_person_confirm(uuid)'::regprocedure and prosecdef and 'search_path=""' = any(proconfig)
    and not has_function_privilege('anon', oid, 'execute');
  if n = 1 then ok := ok + 1; r := r || 'PASS 7 confirm = definer, search_path, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 catalog' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
