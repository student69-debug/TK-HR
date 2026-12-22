-- check hr_intern_duty_window (22 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Duties are made relative to the current Bangkok time, so the block refuses to run within 2 h of midnight (Bangkok). Result 22 Dec 2026: 6 PASS 0 FAIL (run live after the migration).
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; v_u uuid; v_i uuid;
  v_today date := private.hr_bkk_today(); v_now time := (now() at time zone 'Asia/Bangkok')::time;
  d_now uuid; d_soon uuid; d_past uuid; d_yest uuid; d_tom uuid; p text; n int := 0;
begin
  if v_now < time '02:05' or v_now > time '21:55' then raise exception 'run between 02:05 and 21:55 Bangkok time'; end if;
  select i.id, i.user_id into v_i, v_u from public.hr_interns i where i.user_id is not null and i.active is not false limit 1;
  if v_i is null then raise exception 'no linked student teacher'; end if;
  insert into public.hr_intern_duties (intern_id, day, start_time, end_time, place) values
    (v_i, v_today, v_now - interval '30 min', v_now + interval '30 min', 'ทดสอบ ตอนนี้') returning id into d_now;
  insert into public.hr_intern_duties (intern_id, day, start_time, end_time, place) values
    (v_i, v_today, v_now + interval '60 min', v_now + interval '120 min', 'ทดสอบ ยังไม่ถึง') returning id into d_soon;
  insert into public.hr_intern_duties (intern_id, day, start_time, end_time, place) values
    (v_i, v_today, v_now - interval '120 min', v_now - interval '61 min', 'ทดสอบ เลยแล้ว') returning id into d_past;
  insert into public.hr_intern_duties (intern_id, day, start_time, end_time, place) values
    (v_i, v_today - 1, v_now - interval '30 min', v_now + interval '30 min', 'ทดสอบ เมื่อวาน') returning id into d_yest;
  insert into public.hr_intern_duties (intern_id, day, start_time, end_time, place) values
    (v_i, v_today + 1, v_now - interval '30 min', v_now + interval '30 min', 'ทดสอบ พรุ่งนี้') returning id into d_tom;
  for k in 1..6 loop
    insert into storage.objects (bucket_id, name, owner_id) values ('hr-intern', v_i || '/duty-176579000000' || k || '.jpg', v_u::text);
  end loop;

  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 1 a duty that has not started yet: refused
  e := null; begin perform public.hr_intern_duty_done(d_soon, v_i || '/duty-1765790000001.jpg'); exception when others then e := sqlerrm; end;
  if e like 'ยังไม่ถึงเวลาเวร%' then ok := ok + 1; r := r || E'\nPASS 1 before the start time = refused'; else bad := bad + 1; r := r || E'\nFAIL 1 ' || coalesce(e, 'saved'); end if;
  -- 2 a duty that ended an hour ago today: refused
  e := null; begin perform public.hr_intern_duty_done(d_past, v_i || '/duty-1765790000002.jpg'); exception when others then e := sqlerrm; end;
  if e like 'หมดเวลาแนบรูป%' then ok := ok + 1; r := r || E'\nPASS 2 after the end time = refused'; else bad := bad + 1; r := r || E'\nFAIL 2 ' || coalesce(e, 'saved'); end if;
  -- 3 yesterday at the same hour (allowed before: 3 days to attach): refused
  e := null; begin perform public.hr_intern_duty_done(d_yest, v_i || '/duty-1765790000003.jpg'); exception when others then e := sqlerrm; end;
  if e like 'หมดเวลาแนบรูป%' then ok := ok + 1; r := r || E'\nPASS 3 yesterday = refused'; else bad := bad + 1; r := r || E'\nFAIL 3 ' || coalesce(e, 'saved'); end if;
  -- 4 tomorrow at the same hour: refused
  e := null; begin perform public.hr_intern_duty_done(d_tom, v_i || '/duty-1765790000004.jpg'); exception when others then e := sqlerrm; end;
  if e like 'ยังไม่ถึงเวลาเวร%' then ok := ok + 1; r := r || E'\nPASS 4 tomorrow = refused'; else bad := bad + 1; r := r || E'\nFAIL 4 ' || coalesce(e, 'saved'); end if;
  -- 5 inside the time: saved, and the picture can be changed while still inside
  e := null; begin perform public.hr_intern_duty_done(d_now, v_i || '/duty-1765790000005.jpg');
    perform public.hr_intern_duty_done(d_now, v_i || '/duty-1765790000006.jpg'); exception when others then e := sqlerrm; end;
  select photo into p from public.hr_intern_duties where id = d_now;
  if e is null and p = v_i || '/duty-1765790000006.jpg' then ok := ok + 1; r := r || E'\nPASS 5 inside the time = saved + changed';
  else bad := bad + 1; r := r || E'\nFAIL 5 ' || coalesce(e, coalesce(p, 'no photo')); end if;
  select count(*) into n from public.hr_intern_duties where id in (d_soon, d_past, d_yest, d_tom) and photo is not null;
  reset role;

  -- 6 catalog: definer, search_path '', no anon
  if exists (select 1 from pg_proc p where p.oid = 'public.hr_intern_duty_done(uuid,text)'::regprocedure and p.prosecdef and 'search_path=""' = any(p.proconfig))
     and not has_function_privilege('anon', 'public.hr_intern_duty_done(uuid,text)', 'execute') and n = 0 then
    ok := ok + 1; r := r || E'\nPASS 6 definer, search_path, no anon; refused duties have no picture';
  else bad := bad + 1; r := r || E'\nFAIL 6 catalog / refused duties changed'; end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
