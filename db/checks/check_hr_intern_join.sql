-- check hr_intern_join (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Run AFTER 20261219160000_hr_intern_join.sql. Sign-ups are simulated by inserting into auth.users (handle_new_user fires), all rolled back.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; m int; j jsonb; k jsonb;
  v_adm uuid; v_tch uuid; v_u1 uuid := gen_random_uuid(); v_u2 uuid := gen_random_uuid(); v_u3 uuid := gen_random_uuid(); v_rh int; v_i uuid;
  v_meta jsonb; v_today date := private.hr_bkk_today();
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
    and not exists (select 1 from public.hr_records t join public.hr_people h on h.id = t.person_id where t.kind = 'team' and h.user_id = pr.id) limit 1;

  -- 1 the intern job creates a code; a teacher cannot
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_code_save(jsonb_build_object('label', 'รุ่นทดสอบ', 'expires', v_today + 30, 'max_uses', 1, 'year', 2569, 'term', 2));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_code_save(jsonb_build_object('label', 'x', 'expires', v_today + 3, 'max_uses', 5)); exception when others then e := sqlstate; end;
  select count(*) into n from public.hr_intern_codes;
  reset role;
  if (j ->> 'code') ~ '^[A-Z2-9]{8}$' and e = '42501' and n = 0 then ok := ok + 1; r := r || E'\nPASS 1 the intern job creates an 8-letter code; a teacher cannot create or read codes';
  else bad := bad + 1; r := r || E'\nFAIL 1 code ' || coalesce(j ->> 'code', 'null') || ' teacher ' || coalesce(e, 'accepted') || ' reads ' || n; end if;

  -- 2 signed-out check: valid / invalid, no personal data
  set local role anon;
  k := public.hr_intern_join_check(lower(j ->> 'code'));
  e := (public.hr_intern_join_check('ZZZZZZZZ')) ->> 'reason';
  reset role;
  if (k ->> 'ok')::boolean and k ->> 'label' = 'รุ่นทดสอบ' and e = 'invalid' and not (k ? 'used') then
    ok := ok + 1; r := r || E'\nPASS 2 signed-out check: valid code (lower case typed) = ok + round label only; wrong code = invalid';
  else bad := bad + 1; r := r || E'\nFAIL 2 check ' || k::text || ' wrong ' || coalesce(e, 'null'); end if;

  -- 3 sign-up with the code = role intern, linked, waiting, fields kept, code used, no Student Life history line
  select count(*) into v_rh from public.registry_history;
  v_meta := jsonb_build_object('hr_join', j ->> 'code', 'name', 'นายทดสอบ สมัครเอง', 'prefix', 'นาย', 'first_name', 'ทดสอบ', 'last_name', 'สมัครเอง',
    'nick', 'เอ', 'phone', '0812345678', 'university', 'มหาวิทยาลัยทดสอบ', 'major', 'คณิตศาสตร์', 'supervisor', 'อ.ทดสอบ');
  insert into auth.users (id, email, raw_user_meta_data) values (v_u1, 'joincheck1-' || substr(v_u1::text, 1, 8) || '@example.com', v_meta);
  select id into v_i from public.hr_interns where user_id = v_u1;
  if (select role = 'intern' from public.profiles where id = v_u1) and v_i is not null
     and (select join_pending is not null and phone = '0812345678' and university = 'มหาวิทยาลัยทดสอบ' and year = 2569 and term = 2 from public.hr_interns where id = v_i)
     and (select used = 1 from public.hr_intern_codes where code = j ->> 'code')
     and (select count(*) from public.registry_history) = v_rh then
    ok := ok + 1; r := r || E'\nPASS 3 sign-up with the code = role intern + linked + waiting, typed fields and round year / term kept, code used once, no Student Life history';
  else bad := bad + 1; r := r || E'\nFAIL 3 sign-up'; end if;

  -- 4 the code is full now: check says full, a second sign-up fails; a wrong code fails too; a sign-up without a code is untouched (pending)
  set local role anon; e := (public.hr_intern_join_check(j ->> 'code')) ->> 'reason'; reset role;
  k := null;
  begin insert into auth.users (id, email, raw_user_meta_data) values (v_u2, 'joincheck2-' || substr(v_u2::text, 1, 8) || '@example.com', v_meta); k := '{"x":1}'; exception when others then null; end;
  begin insert into auth.users (id, email, raw_user_meta_data) values (v_u2, 'joincheck2-' || substr(v_u2::text, 1, 8) || '@example.com', v_meta || '{"hr_join":"ABCDEFGH"}'); k := '{"y":1}'; exception when others then null; end;
  insert into auth.users (id, email, raw_user_meta_data) values (v_u3, 'joincheck3-' || substr(v_u3::text, 1, 8) || '@example.com', '{"name":"x"}');
  if e = 'full' and k is null and (select role = 'pending' from public.profiles where id = v_u3) then
    ok := ok + 1; r := r || E'\nPASS 4 full code refused (check + sign-up), wrong code refused, normal sign-up unchanged';
  else bad := bad + 1; r := r || E'\nFAIL 4 ' || coalesce(e, 'null') || ' ' || coalesce(k::text, 'refused'); end if;

  -- 5 confirm: a teacher cannot, the intern job can; check-in refuses while waiting (patched line present)
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_intern_confirm(v_i); exception when others then e := sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_confirm(v_i);
  reset role;
  if e = '42501' and (select join_pending is null from public.hr_interns where id = v_i)
     and position('join_pending is not null' in pg_get_functiondef('public.hr_intern_check(text,jsonb)'::regprocedure)) > 0 then
    ok := ok + 1; r := r || E'\nPASS 5 teacher cannot confirm; the intern job confirms; check-in refuses while waiting';
  else bad := bad + 1; r := r || E'\nFAIL 5 confirm ' || coalesce(e, 'accepted'); end if;

  -- 6 catalog: check = definer + search_path, anon may run it (approved); join helper not callable by anyone; codes table RLS + guard + select only
  select count(*) into n from pg_proc where oid in ('public.hr_intern_join_check(text)'::regprocedure, 'public.hr_intern_code_save(jsonb)'::regprocedure,
    'public.hr_intern_confirm(uuid)'::regprocedure, 'private.hr_intern_join(text,jsonb)'::regprocedure) and prosecdef and 'search_path=""' = any(proconfig);
  m := (case when has_function_privilege('anon', 'public.hr_intern_join_check(text)', 'execute') then 0 else 1 end)
     + (case when has_function_privilege('anon', 'public.hr_intern_code_save(jsonb)', 'execute') or has_function_privilege('anon', 'public.hr_intern_confirm(uuid)', 'execute') then 1 else 0 end)
     + (case when has_function_privilege('authenticated', 'private.hr_intern_join(text,jsonb)', 'execute') or has_function_privilege('anon', 'private.hr_intern_join(text,jsonb)', 'execute') then 1 else 0 end);
  if n = 4 and m = 0 and (select relrowsecurity from pg_class where oid = 'public.hr_intern_codes'::regclass)
     and exists (select 1 from pg_trigger where tgrelid = 'public.hr_intern_codes'::regclass and tgname = 'zz_readonly_guard')
     and not has_table_privilege('authenticated', 'public.hr_intern_codes', 'insert') and not has_table_privilege('anon', 'public.hr_intern_codes', 'select') then
    ok := ok + 1; r := r || E'\nPASS 6 catalog: definer + search_path, only the check is open to signed-out visitors, codes table closed';
  else bad := bad + 1; r := r || E'\nFAIL 6 catalog ' || n || ' rights ' || m; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
