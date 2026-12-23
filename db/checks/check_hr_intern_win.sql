-- Check-in hours per student teacher (migration hr_intern_win, 23 Dec 2026). One block; ends with ROLLED BACK on purpose (SQL Editor too).
do $chk$
declare r text := ''; ok int := 0; bad int := 0; v_admin uuid; v_teacher uuid; v_i public.hr_interns; e text; v_now text; n int;
begin
  select user_id into v_admin from public.hr_roles where role = 'hr_admin' limit 1;
  select p.id into v_teacher from public.profiles p where p.role = 'teacher' and not exists (select 1 from public.hr_roles x where x.user_id = p.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and t.status <> 'cancelled' and h.user_id = p.id) limit 1;
  select * into v_i from public.hr_interns where user_id is not null and active limit 1;
  update public.hr_interns set start_date = private.hr_bkk_today() - 5, end_date = private.hr_bkk_today() + 5, join_pending = null where id = v_i.id;
  v_now := to_char(now() at time zone 'Asia/Bangkok', 'HH24:MI');

  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.hr_intern_win_set(array[v_i.id], '{"in_from":"06:00"}'); r := r || E'\nFAIL 1 teacher set'; bad := bad + 1; exception when others then r := r || E'\nPASS 1 teacher without the intern job refused'; ok := ok + 1; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.hr_intern_win_set(array[v_i.id], '{"in_from":"04:00"}'); r := r || E'\nFAIL 2 04:00'; bad := bad + 1; exception when others then r := r || E'\nPASS 2 time before 05:00 refused'; ok := ok + 1; end;
  begin perform public.hr_intern_win_set(array[v_i.id], '{"in_from":"08:00","in_to":"07:00"}'); r := r || E'\nFAIL 3 from>to'; bad := bad + 1; exception when others then r := r || E'\nPASS 3 start after end refused'; ok := ok + 1; end;
  begin perform public.hr_intern_win_set(array[v_i.id], '{"in_from":"7:5"}'); r := r || E'\nFAIL 4 bad format'; bad := bad + 1; exception when others then r := r || E'\nPASS 4 bad format refused'; ok := ok + 1; end;
  -- a window that excludes now (05:00–05:01, or 20:58–20:59 when it is that early)
  n := public.hr_intern_win_set(array[v_i.id], case when v_now between '05:00' and '05:02' then '{"in_from":"20:58","in_to":"20:59","out_from":"21:00","out_to":"21:00"}'::jsonb else '{"in_from":"05:00","in_to":"05:01","out_from":"05:02","out_to":"05:03"}'::jsonb end);
  reset role;
  if n = 1 and (select win ? 'in_from' from public.hr_interns where id = v_i.id) and exists (select 1 from public.hr_history where action = 'กำหนดเวลาลงเวลา' and at > now() - interval '1 minute')
    then r := r || E'\nPASS 5 saved + history'; ok := ok + 1; else r := r || E'\nFAIL 5 saved'; bad := bad + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_i.user_id, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.hr_intern_check('in', '{}'); r := r || E'\nFAIL 6 outside window accepted'; bad := bad + 1;
  exception when others then get stacked diagnostics e = message_text; if e like '%ได้เฉพาะ%' then r := r || E'\nPASS 6 outside the own window refused'; ok := ok + 1; else r := r || E'\nFAIL 6 ' || left(e, 60); bad := bad + 1; end if; end;
  reset role;
  update public.hr_interns set win = jsonb_build_object('in_from', '05:00', 'in_to', '21:00', 'out_from', '05:00', 'out_to', '21:00') where id = v_i.id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_i.user_id, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.hr_intern_check('in', '{}'); r := r || E'\nPASS 7 inside the own window passes the hour check';  ok := ok + 1;
  exception when others then get stacked diagnostics e = message_text; if e not like '%ได้เฉพาะ%' then r := r || E'\nPASS 7 inside the own window passes the hour check (stops later: photo / place)'; ok := ok + 1; else r := r || E'\nFAIL 7 inside refused'; bad := bad + 1; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.hr_intern_win_set(array[v_i.id], '{}');
  reset role;
  if (select win is null from public.hr_interns where id = v_i.id) then r := r || E'\nPASS 8 empty = school default'; ok := ok + 1; else r := r || E'\nFAIL 8 default'; bad := bad + 1; end if;
  if (select bool_and(p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p
       where p.oid in ('public.hr_intern_win_set(uuid[],jsonb)'::regprocedure, 'public.hr_intern_check(text,jsonb)'::regprocedure))
    then r := r || E'\nPASS 9 catalog: definer, search_path, no anon'; ok := ok + 1; else r := r || E'\nFAIL 9 catalog'; bad := bad + 1; end if;
  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $chk$;
