-- check hr_intern_temp_password (20 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- The password check is swapped for a stand-in ('right' = ok) inside the block after check 2. Actors picked by role only;
-- errors reported as sqlstate only; the made-up password is never printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; n int; t text; j jsonb; pw text; h text;
  v_adm uuid; v_tch uuid; v_stu uuid; v_semail text; v_a uuid; v_b uuid; v_today date := private.hr_bkk_today();
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_tch from public.profiles pr where role = 'teacher' and id <> v_adm and not exists (select 1 from public.hr_interns i where i.user_id = pr.id)
    and not exists (select 1 from public.hr_roles x where x.user_id = pr.id)
    and not exists (select 1 from public.hr_records x join public.hr_people p on p.id = x.person_id where p.user_id = pr.id and x.kind = 'team') limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id not in (v_adm, v_tch)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'รหัสชั่วคราว', 'email', v_semail, 'start_date', v_today - 10, 'end_date', v_today + 10));
  v_b := public.hr_intern_save(jsonb_build_object('first_name', 'ทดสอบ', 'last_name', 'ไม่มีบัญชี', 'start_date', v_today - 10, 'end_date', v_today + 10));
  reset role;
  select encrypted_password into h from auth.users where id = v_stu;

  -- 1 a teacher without the intern job is refused
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_temp_password(v_a, 'x'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 1 teacher without the job refused'; else bad := bad + 1; r := r || E'\nFAIL 1 got ' || e; end if;

  -- 2 wrong own password (the real check): password unchanged
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.hr_intern_temp_password(v_a, 'not-the-password-' || gen_random_uuid());
  reset role;
  if j ->> 'result' = 'bad_password' and not (j ? 'password') and (select encrypted_password from auth.users where id = v_stu) = h then
    ok := ok + 1; r := r || E'\nPASS 2 wrong password = bad_password, unchanged';
  else bad := bad + 1; r := r || E'\nFAIL 2 got ' || coalesce(j ->> 'result', 'null'); end if;

  execute $f$create or replace function private.hr_check_password(p_password text, p_what text) returns text
    language sql security definer set search_path = '' as $g$ select case when p_password = 'right' then 'ok' else 'bad_password' end $g$ $f$;

  -- 3 a student teacher without an account
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_temp_password(v_b, 'right'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = 'P0001' then ok := ok + 1; r := r || E'\nPASS 3 no account refused'; else bad := bad + 1; r := r || E'\nFAIL 3 got ' || e; end if;

  -- 4 the intern job sets one: THK-XXXXXX works as the password, sessions gone, mark kept, history without the password
  set local role authenticated;
  j := public.hr_intern_temp_password(v_a, 'right');
  reset role;
  pw := j ->> 'password';
  if j ->> 'result' = 'ok' and pw ~ '^THK-[A-HJ-KM-NP-Z2-9]{6}$'
     and (select encrypted_password = extensions.crypt(pw, encrypted_password) from auth.users where id = v_stu)
     and not exists (select 1 from auth.sessions where user_id = v_stu)
     and exists (select 1 from private.hr_temp_pw where user_id = v_stu and until > now() + interval '23 hours')
     and exists (select 1 from public.hr_history where ref = v_a::text and action = 'ตั้งรหัสผ่านชั่วคราวนักศึกษา' and position(pw in coalesce(detail, '')) = 0) then
    ok := ok + 1; r := r || E'\nPASS 4 temporary password set, sessions ended, history without it';
  else bad := bad + 1; r := r || E'\nFAIL 4 got ' || coalesce(j ->> 'result', 'null'); end if;

  -- 5 the student teacher sees the mark; done() does nothing while the password is still the temporary one
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  t := (public.hr_temp_pw_until() is not null)::text || '/' || public.hr_temp_pw_done()::text || '/' || (public.hr_temp_pw_until() is not null)::text;
  reset role;
  if t = 'true/false/true' then ok := ok + 1; r := r || E'\nPASS 5 mark shown, not cleared without a new password'; else bad := bad + 1; r := r || E'\nFAIL 5 got ' || t; end if;

  -- 6 after an own new password: done() clears the mark
  update auth.users set encrypted_password = extensions.crypt('own-' || gen_random_uuid(), extensions.gen_salt('bf')) where id = v_stu;
  set local role authenticated;
  t := (public.hr_temp_pw_until() is null)::text || '/' || public.hr_temp_pw_done()::text;
  reset role;
  if t = 'true/true' and not exists (select 1 from private.hr_temp_pw where user_id = v_stu) then ok := ok + 1; r := r || E'\nPASS 6 own password clears the mark';
  else bad := bad + 1; r := r || E'\nFAIL 6 got ' || t; end if;

  -- 7 never on a staff account (row pointed at a teacher by hand)
  update public.hr_interns set user_id = v_tch where id = v_b;
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_intern_temp_password(v_b, 'right'); e := 'none'; exception when others then e := sqlstate; end;
  reset role;
  if e = '22023' then ok := ok + 1; r := r || E'\nPASS 7 staff account refused'; else bad := bad + 1; r := r || E'\nFAIL 7 got ' || e; end if;

  -- 8 unused after 24 h: expire puts a random password and forgets the mark
  set local role authenticated;
  j := public.hr_intern_temp_password(v_a, 'right');
  reset role;
  pw := j ->> 'password';
  update private.hr_temp_pw set until = now() - interval '1 minute' where user_id = v_stu;
  perform private.hr_temp_pw_expire();
  if not exists (select 1 from private.hr_temp_pw where user_id = v_stu)
     and (select encrypted_password <> extensions.crypt(pw, encrypted_password) from auth.users where id = v_stu) then
    ok := ok + 1; r := r || E'\nPASS 8 expired: password no longer works, mark gone'; else bad := bad + 1; r := r || E'\nFAIL 8'; end if;

  -- 9 catalog: definer + search_path '', no anon; private table closed; cron job active
  select count(*) into n from pg_proc p where p.oid in ('public.hr_intern_temp_password(uuid,text)'::regprocedure, 'public.hr_temp_pw_until()'::regprocedure, 'public.hr_temp_pw_done()'::regprocedure)
    and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute');
  if n = 3 and not has_function_privilege('authenticated', 'private.hr_temp_pw_expire()', 'execute')
     and not has_table_privilege('authenticated', 'private.hr_temp_pw', 'select')
     and (select relrowsecurity from pg_class where oid = 'private.hr_temp_pw'::regclass)
     and exists (select 1 from cron.job where jobname = 'hr-temp-pw-expire' and active) then
    ok := ok + 1; r := r || E'\nPASS 9 catalog'; else bad := bad + 1; r := r || E'\nFAIL 9 catalog n=' || n; end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, r;
end $$;
