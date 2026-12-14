-- TK HR รูปบุคลากร (hr_team_photos / hr_team_photo) behaviour check: one do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- Two teachers without TK HR rights get hr_officer / hr_admin inside the test only.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t uuid; v_off uuid; v_adm uuid; v_par uuid; v_p uuid; n int;
begin
  select id into v_t from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_off from public.profiles where role = 'teacher' and id <> v_t and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_adm from public.profiles where role = 'teacher' and id not in (v_t, v_off) and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_par from public.profiles where role = 'parent' order by id limit 1;
  select id into v_p from public.hr_people order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_off, 'hr_officer'), (v_adm, 'hr_admin');

  -- a teacher and an officer cannot set a photo
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_team_photo(v_p, 'https://example.com/a.jpg'); bad := bad + 1; r := r || 'FAIL 1 teacher set a photo' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 1 a teacher cannot set a photo' || chr(10); end;
  begin insert into public.hr_team_photos (person_id, url) values (v_p, 'https://example.com/a.jpg'); bad := bad + 1; r := r || 'FAIL 2 direct insert' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 no direct insert' || chr(10); end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_team_photo(v_p, 'https://example.com/a.jpg'); bad := bad + 1; r := r || 'FAIL 3 officer set a photo' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 an officer (not admin) cannot set a photo' || chr(10); end;
  reset role;

  -- the TK HR admin: bad links refused, a good one saved + one history line, empty = removed
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_team_photo(v_p, 'javascript:alert(1)'); bad := bad + 1; r := r || 'FAIL 4 javascript link' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 javascript: refused' || chr(10); end;
  begin perform public.hr_team_photo(v_p, 'http://example.com/a.jpg'); bad := bad + 1; r := r || 'FAIL 5 http link' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 http (not https) refused' || chr(10); end;
  begin perform public.hr_team_photo(v_p, 'https://example.com/a.jpg" onerror="x'); bad := bad + 1; r := r || 'FAIL 6 quote in link' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 6 quote in link refused' || chr(10); end;
  perform public.hr_team_photo(v_p, 'https://example.com/a.jpg');
  select count(*) into n from public.hr_team_photos where person_id = v_p and url = 'https://example.com/a.jpg' and by_user = v_adm;
  if n = 1 then ok := ok + 1; r := r || 'PASS 7 admin sets a photo' || chr(10); else bad := bad + 1; r := r || 'FAIL 7 admin set ' || n || chr(10); end if;
  reset role;
  select count(*) into n from public.hr_history where ref = v_p::text and action = 'ตั้งรูปบุคลากร' and at > now() - interval '1 minute';
  if n = 1 then ok := ok + 1; r := r || 'PASS 8 one hr_history line (no registry_history)' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 history ' || n || chr(10); end if;

  -- a teacher reads it, a parent does not
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_team_photos where person_id = v_p;
  if n = 1 then ok := ok + 1; r := r || 'PASS 9 a teacher reads the photo link' || chr(10); else bad := bad + 1; r := r || 'FAIL 9 teacher reads ' || n || chr(10); end if;
  reset role;
  if v_par is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_par, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.hr_team_photos;
    if n = 0 then ok := ok + 1; r := r || 'PASS 10 a parent / student reads nothing' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 parent reads ' || n || chr(10); end if;
    reset role;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.hr_team_photo(v_p, '');
  select count(*) into n from public.hr_team_photos where person_id = v_p;
  if n = 0 then ok := ok + 1; r := r || 'PASS 11 empty link removes the photo' || chr(10); else bad := bad + 1; r := r || 'FAIL 11 not removed' || chr(10); end if;
  reset role;

  -- catalog
  select count(*) into n from pg_proc where oid = 'public.hr_team_photo(uuid, text)'::regprocedure and prosecdef and 'search_path=""' = any(proconfig)
    and not has_function_privilege('anon', oid, 'execute');
  if n = 1 then ok := ok + 1; r := r || 'PASS 12 definer, search_path, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 catalog' || chr(10); end if;
  select count(*) into n from pg_class c where c.oid = 'public.hr_team_photos'::regclass and c.relrowsecurity
    and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert')
    and exists (select 1 from pg_trigger where tgrelid = c.oid and tgname = 'zz_readonly_guard');
  if n = 1 then ok := ok + 1; r := r || 'PASS 13 RLS on, select only, readonly guard' || chr(10); else bad := bad + 1; r := r || 'FAIL 13 table' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
