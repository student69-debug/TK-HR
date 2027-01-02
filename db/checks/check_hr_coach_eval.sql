-- โปรแกรมคิดคะแนนพัฒนาอย่างเข้ม (hr_coach_evals): one do-block, rolled back. A test coaching record for a real teacher row; the recruit job = hr_admin inside the test.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t uuid; v_o uuid; v_off uuid; v_p uuid; v_rn uuid; v_ro uuid; v_e uuid; n int; j jsonb; lv jsonb := '{}'::jsonb; k text; i int;
  all_new jsonb := '["p1a","p1b","p1c","p2a","p2b","p2c","p3a","p3b","p4","p5","p6","p7","s1","s2","s3","k1","k2","k3","k4","k5","k6","k7","k8","k9","k10","k11"]';
begin
  select p.id into v_t from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) order by p.id limit 1;
  select id into v_p from public.hr_people where user_id = v_t;
  select id into v_o from public.profiles where role = 'teacher' and id <> v_t and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_off from public.profiles where role = 'teacher' and id not in (v_t, v_o) and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_off, 'hr_admin');
  insert into public.hr_records (kind, person_id, user_id, title, status, data) values ('coaching', v_p, v_t, 'ทดสอบ', 'open', '{"crit":"new"}') returning id into v_rn;
  insert into public.hr_records (kind, person_id, user_id, title, status, data) values ('coaching', v_p, v_t, 'ทดสอบ', 'open', '{"crit":"old"}') returning id into v_ro;

  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- 1 new criteria round 1: 9 of 15 + 7 of 11 = pass
  v_e := public.hr_coach_eval_save(jsonb_build_object('record_id', v_rn, 'round', 1, 'member', 1, 'member_name', 'กรรมการทดสอบ', 'eval_date', '2026-12-01',
    'items', '["p1a","p1b","p1c","p2a","p2b","p2c","p3a","p3b","p4","k1","k2","k3","k4","k5","k6","k7"]'::jsonb));
  select result into j from public.hr_coach_evals where id = v_e;
  if (j ->> 'pass')::boolean and (j -> 'pro' ->> 'n')::int = 9 and (j -> 'per' ->> 'n')::int = 7 then ok := ok + 1; r := r || 'PASS 1 round 1 new criteria 9 + 7 = pass' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 1 ' || j::text || chr(10); end if;
  -- 2 one tick fewer = not pass (same member updates the row)
  perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_rn, 'round', 1, 'member', 1, 'member_name', 'กรรมการทดสอบ', 'eval_date', '2026-12-01',
    'items', '["p1a","p1b","p1c","p2a","p2b","p2c","p3a","p3b","k1","k2","k3","k4","k5","k6","k7"]'::jsonb));
  select count(*) into n from public.hr_coach_evals where record_id = v_rn and not (result ->> 'pass')::boolean and (result -> 'pro' ->> 'pass') = 'false';
  if n = 1 then ok := ok + 1; r := r || 'PASS 2 8 of 15 = ด้านวิชาชีพ not pass, saved again as one row' || chr(10); else bad := bad + 1; r := r || 'FAIL 2 ' || n || chr(10); end if;
  -- 3 a social item is not allowed in round 1
  begin perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_rn, 'round', 1, 'member', 2, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', '["c1"]'::jsonb));
    bad := bad + 1; r := r || 'FAIL 3 round 1 took a round-3 item' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 an item outside the round is refused' || chr(10); end;
  -- 4 round 3 needs social 3 of 3 + personal 11 of 16
  perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_rn, 'round', 3, 'member', 1, 'member_name', 'x', 'eval_date', '2026-12-01',
    'items', all_new || '["c1","c2"]'::jsonb));
  select result into j from public.hr_coach_evals where record_id = v_rn and round = 3;
  if not (j ->> 'pass')::boolean and (j -> 'soc' ->> 'n')::int = 2 and (j -> 'per' ->> 'n')::int = 11 and (j -> 'pro' ->> 'pass')::boolean then ok := ok + 1; r := r || 'PASS 4 round 3: social 2 of 3 = not pass' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 4 ' || j::text || chr(10); end if;
  -- 5 old criteria: all level 3 = A 30 / B 45 = pass in round 3 (≥ 28 / 42)
  foreach k in array array['a1:6','a2:6','a3:11','a4:5','a5:7','a6:5','b1:6','b2:3','b3:2','b4:2','b5:1','b6:1'] loop
    for i in 1 .. split_part(k, ':', 2)::int loop lv := lv || jsonb_build_object(split_part(k, ':', 1) || '.' || i, 3); end loop;
  end loop;
  perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_ro, 'round', 3, 'member', 1, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', lv));
  select result into j from public.hr_coach_evals where record_id = v_ro;
  if (j ->> 'a')::numeric = 30 and (j ->> 'b')::numeric = 45 and (j ->> 'pass')::boolean then ok := ok + 1; r := r || 'PASS 5 old criteria all level 3 = 30 + 45, pass' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 5 ' || j::text || chr(10); end if;
  -- 6 level 1 without a reason is refused, with a reason saved
  begin perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_ro, 'round', 3, 'member', 2, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', lv || '{"a1.1":1}'));
    bad := bad + 1; r := r || 'FAIL 6 level 1 without reason' || chr(10);
  exception when others then
    perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_ro, 'round', 3, 'member', 2, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', lv || '{"a1.1":1}', 'reasons', '{"a1.1":"เหตุผล"}'::jsonb));
    ok := ok + 1; r := r || 'PASS 6 level 1 needs a reason' || chr(10); end;
  -- 7 a missing sub-item / level 5 refused
  begin perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_ro, 'round', 3, 'member', 3, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', lv - 'b6.1'));
    bad := bad + 1; r := r || 'FAIL 7 missing item' || chr(10);
  exception when others then
    begin perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_ro, 'round', 3, 'member', 3, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', lv || '{"b6.1":5}'));
      bad := bad + 1; r := r || 'FAIL 7 level 5' || chr(10);
    exception when others then ok := ok + 1; r := r || 'PASS 7 a missing sub-item or level 5 is refused' || chr(10); end; end;
  -- 8 future date refused
  begin perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_rn, 'round', 2, 'member', 1, 'member_name', 'x', 'eval_date', '2999-01-01', 'items', '[]'::jsonb));
    bad := bad + 1; r := r || 'FAIL 8 future date' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 8 a future date is refused' || chr(10); end;
  reset role;

  -- 9 the criteria cannot be switched once results exist
  begin update public.hr_records set data = '{"crit":"old"}' where id = v_rn; bad := bad + 1; r := r || 'FAIL 9 crit switched' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 the criteria are locked once a result exists' || chr(10); end;

  -- 10 a teacher without the job cannot save; the assistant teacher reads own rows; another teacher reads none
  perform set_config('request.jwt.claims', json_build_object('sub', v_o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_coach_evals where record_id in (v_rn, v_ro);
  begin perform public.hr_coach_eval_save(jsonb_build_object('record_id', v_rn, 'round', 2, 'member', 1, 'member_name', 'x', 'eval_date', '2026-12-01', 'items', '[]'::jsonb));
    n := n + 100;
  exception when others then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select n + 1000 * count(*) into n from public.hr_coach_evals where record_id in (v_rn, v_ro);
  reset role;
  if n = 4000 then ok := ok + 1; r := r || 'PASS 10 another teacher reads 0 and cannot save; the assistant teacher reads own 4' || chr(10);
  else bad := bad + 1; r := r || 'FAIL 10 ' || n || chr(10); end if;

  -- 11 delete by the job; history lines written
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_coach_eval_delete(v_e);
  reset role;
  select count(*) into n from public.hr_coach_evals where id = v_e;
  select n + 10 * least(count(*), 1) into n from public.hr_history where ref = v_rn::text and action = 'ลบผลประเมินพัฒนาอย่างเข้ม';
  if n = 10 then ok := ok + 1; r := r || 'PASS 11 delete by the job + history line' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 ' || n || chr(10); end if;

  -- 12 catalog: RLS on, guard, definer + search_path '', no anon
  select count(*) into n from pg_class c where c.oid = 'public.hr_coach_evals'::regclass and c.relrowsecurity
    and exists (select 1 from pg_trigger where tgrelid = c.oid and tgname = 'zz_readonly_guard')
    and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert');
  select n + count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('hr_coach_eval_save', 'hr_coach_eval_delete')
    and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute');
  if n = 3 then ok := ok + 1; r := r || 'PASS 12 catalog' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 ' || n || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', (select count(*) from regexp_matches(r, 'PASS \d', 'g')), (select count(*) from regexp_matches(r, 'FAIL \d', 'g')), chr(10) || r;
end $$;
