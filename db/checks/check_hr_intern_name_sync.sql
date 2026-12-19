-- check hr_intern_name_sync (19 Dec 2026): one do-block, everything rolled back by the final raise (runs in the SQL Editor too).
-- Run AFTER 20261219140000_hr_intern_name_sync.sql. Actors picked by role only; no names printed.
do $$
declare r text := ''; ok int := 0; bad int := 0; n int; m int;
  v_adm uuid; v_stu uuid; v_tch uuid; v_semail text; v_temail text; v_a uuid; v_b uuid; v_rh int; v_tname text; v_today date := private.hr_bkk_today();
begin
  select user_id into v_adm from public.hr_roles where role = 'hr_admin' limit 1;
  select id, email into v_stu, v_semail from public.profiles pr where role = 'teacher' and id <> v_adm
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id) limit 1;
  select id, email, name into v_tch, v_temail, v_tname from public.profiles pr where role = 'teacher' and id not in (v_adm, v_stu)
    and not exists (select 1 from public.hr_interns i where i.user_id = pr.id or lower(i.email) = lower(pr.email)) limit 1;
  update public.profiles set role = 'pending' where id = v_stu;
  select count(*) into v_rh from public.registry_history;

  -- 1 creating a student teacher with that e-mail links the account and gives it the TK HR name
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_a := public.hr_intern_save(jsonb_build_object('prefix', 'นาย', 'first_name', 'ทดสอบซิงก์', 'last_name', 'ชื่อแรก', 'email', v_semail, 'start_date', v_today - 5, 'end_date', v_today + 5));
  reset role;
  if (select name = 'นายทดสอบซิงก์ ชื่อแรก' and role = 'intern' from public.profiles where id = v_stu) then ok := ok + 1; r := r || E'\nPASS 1 linked account takes the TK HR name';
  else bad := bad + 1; r := r || E'\nFAIL 1 name after create / link'; end if;

  -- 2 editing the name in TK HR changes the Student Life name; no registry_history line
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_intern_save(jsonb_build_object('id', v_a, 'seen', (select updated_at from public.hr_interns where id = v_a), 'prefix', 'นางสาว', 'first_name', 'แก้แล้ว', 'last_name', 'นามสกุลใหม่',
    'email', v_semail, 'start_date', v_today - 5, 'end_date', v_today + 5, 'active', true));
  reset role;
  select count(*) into n from public.registry_history;
  if (select name = 'นางสาวแก้แล้ว นามสกุลใหม่' from public.profiles where id = v_stu) and n = v_rh then
    ok := ok + 1; r := r || E'\nPASS 2 edit in TK HR = new name in Student Life; no Student Life history line';
  else bad := bad + 1; r := r || E'\nFAIL 2 name after edit / history ' || (n - v_rh); end if;

  -- 3 a staff account is never renamed (a row pointing at a teacher's account by hand)
  insert into public.hr_interns (first_name, last_name, user_id) values ('ไม่ควร', 'เปลี่ยน', v_tch) returning id into v_b;
  update public.hr_interns set first_name = 'ยังไม่ควร' where id = v_b;
  if (select name is not distinct from v_tname from public.profiles where id = v_tch) then ok := ok + 1; r := r || E'\nPASS 3 staff account names are never touched';
  else bad := bad + 1; r := r || E'\nFAIL 3 staff name changed'; end if;

  -- 4 catalog: trigger function not callable by users
  m := case when has_function_privilege('authenticated', 'private.hr_intern_name_sync()', 'execute') or has_function_privilege('anon', 'private.hr_intern_name_sync()', 'execute') then 1 else 0 end;
  select count(*) into n from pg_trigger where tgrelid = 'public.hr_interns'::regclass and tgname = 'hr_intern_name_sync';
  if m = 0 and n = 1 then ok := ok + 1; r := r || E'\nPASS 4 trigger present, function not callable by users';
  else bad := bad + 1; r := r || E'\nFAIL 4 catalog ' || n || ' callable ' || m; end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
