-- check hr_intern_role (16 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too)
do $$
declare r text := ''; ok int := 0; bad int := 0; v_adm uuid; v_i1 uuid; v_i2 uuid; u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  u3 uuid := gen_random_uuid(); v_role text; n int; j jsonb; c_sig int; c_hist int;
begin
  -- the test plays an HR admin
  select h.user_id into v_adm from public.hr_roles h join public.profiles p on p.id = h.user_id where h.role = 'hr_admin' limit 1;
  insert into public.hr_interns (first_name, last_name, email, updated_by_name) values ('ทดสอบ', 'หนึ่ง', 'zz-intern-1@example.test', 'check') returning id into v_i1;
  insert into public.hr_interns (first_name, last_name, email, updated_by_name) values ('ทดสอบ', 'สอง', 'zz-intern-2@example.test', 'check') returning id into v_i2;

  -- notices / history rows are stamped now() (= transaction start): count rows instead of comparing times
  select count(*) into c_sig from public.notices where tag = 'signup';
  select count(*) into c_hist from public.registry_history;
  -- 1. sign-up with a registered e-mail = intern + linked, no admin push, no Student Life history line
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u1, 'authenticated', 'authenticated', 'ZZ-Intern-1@example.test', '{"name":"ทดสอบ หนึ่ง"}', now(), now());
  select role into v_role from public.profiles where id = u1;
  if v_role = 'intern' and (select user_id from public.hr_interns where id = v_i1) = u1 then ok := ok + 1; r := r || E'\nPASS 1 registered e-mail signs up as intern + linked';
  else bad := bad + 1; r := r || E'\nFAIL 1 role ' || coalesce(v_role, 'null'); end if;
  if (select count(*) from public.notices where tag = 'signup') = c_sig and (select count(*) from public.registry_history) = c_hist then
    ok := ok + 1; r := r || E'\nPASS 2 no signup push, no Student Life history line';
  else bad := bad + 1; r := r || E'\nFAIL 2 signup push or history line written'; end if;

  -- 2. control: an unknown e-mail still lands in the pending queue with the admins' push
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u2, 'authenticated', 'authenticated', 'zz-teacher@example.test', '{"name":"ครู ทดสอบ"}', now(), now());
  select role into v_role from public.profiles where id = u2;
  if v_role = 'pending' and (select count(*) from public.notices where tag = 'signup') > c_sig then ok := ok + 1; r := r || E'\nPASS 3 unknown e-mail = pending + admins told (control)';
  else bad := bad + 1; r := r || E'\nFAIL 3 role ' || coalesce(v_role, 'null'); end if;

  -- 3. signed up first (pending), then the HR admin links it with hr_intern_save → intern, no "approved" push
  insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u3, 'authenticated', 'authenticated', 'zz-intern-3@example.test', '{"name":"ทดสอบ สาม"}', now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'สาม', 'email', 'zz-intern-3@example.test'));
  reset role;
  select role into v_role from public.profiles where id = u3;
  if v_role = 'intern' and exists (select 1 from public.hr_interns where user_id = u3)
     and not exists (select 1 from public.notices where user_id = u3 and tag = 'approved')
     -- the pending sign-up itself is still logged by Student Life (it happened before the link); the link is not
     and not exists (select 1 from public.registry_history where detail like '%zz-intern-3%' and action <> 'สมัครใช้งาน') then
    ok := ok + 1; r := r || E'\nPASS 4 hr_intern_save links a pending account → intern, no "approved" push';
  else bad := bad + 1; r := r || E'\nFAIL 4 role ' || coalesce(v_role, 'null'); end if;

  -- 4. the intern account: not staff, 0 students / profiles of others, still its own TK HR page
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not private.is_staff() and (select count(*) from public.students) = 0 and (select count(*) from public.profiles) <= 1
     and (select count(*) from public.hr_people) = 0 then ok := ok + 1; r := r || E'\nPASS 5 intern reads no students / staff (same as pending)';
  else bad := bad + 1; r := r || E'\nFAIL 5 intern sees data'; end if;
  j := public.hr_intern_me();
  if j ->> 'id' = v_i1::text then ok := ok + 1; r := r || E'\nPASS 6 hr_intern_me works for the intern account';
  else bad := bad + 1; r := r || E'\nFAIL 6 hr_intern_me'; end if;
  begin
    perform public.push_subscribe('https://fcm.googleapis.com/fcm/send/zz', 'k', 'a', 'ua', 'hr');
    bad := bad + 1; r := r || E'\nFAIL 7 intern subscribed to HR pushes';
  exception when others then ok := ok + 1; r := r || E'\nPASS 7 intern cannot subscribe to HR (staff) pushes';
  end;
  reset role;

  -- 5. staff lists: no function left that means "staff" without intern; admin push refuses an intern
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname in ('public', 'private') and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ~ 'not in \((''pending'', ''parent''|''parent'', ''pending''(?!, ''intern''))';
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 8 every "not pending / parent" staff list has intern';
  else bad := bad + 1; r := r || E'\nFAIL 8 lists without intern: ' || n; end if;
  select count(*) into n from public.profiles where role = 'pending' and id in (select user_id from public.hr_interns where user_id is not null);
  if n = 0 then ok := ok + 1; r := r || E'\nPASS 9 no linked account is still pending';
  else bad := bad + 1; r := r || E'\nFAIL 9 linked pending accounts: ' || n; end if;

  -- 6. catalog: functions kept definer / search_path / grants
  if (select prosecdef from pg_proc where oid = 'public.handle_new_user'::regproc)
     and (select prosecdef and 'search_path=""' = any (proconfig) from pg_proc where oid = 'public.hr_intern_me'::regproc)
     and not has_function_privilege('anon', 'public.hr_intern_save(jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.hr_intern_import(jsonb)', 'execute')
     and has_function_privilege('authenticated', 'public.hr_intern_me()', 'execute') then
    ok := ok + 1; r := r || E'\nPASS 10 catalog (definer, search_path, no anon)';
  else bad := bad + 1; r := r || E'\nFAIL 10 catalog'; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
end $$;
