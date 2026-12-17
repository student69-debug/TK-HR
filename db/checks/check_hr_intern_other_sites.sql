-- check_hr_intern_other_sites: one do-block, always rolled back (ends with raise exception).
do $$
declare r text := ''; ok int := 0; bad int := 0; v_int uuid; v_t uuid; e text;
  procedure_ok boolean;
begin
  -- 1-4 catalog: the four functions list intern, stay definer + search_path '' + no anon
  for e in select unnest(array['private.acad_member_auto()', 'public.tt_teacher_set', 'public.tt_teacher_set_many', 'public.push_subscribe']) loop
    select (p.prosrc ~ '''intern''')
       and (e = 'private.acad_member_auto()' or (p.prosecdef and '' = '' and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute')))
      into procedure_ok
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname || '.' || p.proname = split_part(e, '(', 1) limit 1;
    if coalesce(procedure_ok, false) then ok := ok + 1; r := r || ' PASS ' || e;
    else bad := bad + 1; r := r || ' FAIL ' || e; end if;
  end loop;

  -- 5 an intern account cannot register a device
  select id into v_int from public.profiles where role = 'intern' limit 1;
  if v_int is null then r := r || ' SKIP 5 (no intern account)';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', v_int, 'role', 'authenticated')::text, true);
    begin
      perform public.push_subscribe('https://fcm.googleapis.com/fcm/send/abcdefghijklmnop', repeat('A', 87), repeat('B', 22), 'test', 'life');
      bad := bad + 1; r := r || ' FAIL 5 intern subscribed';
    exception when others then
      if sqlstate = '42501' then ok := ok + 1; r := r || ' PASS 5'; else bad := bad + 1; r := r || ' FAIL 5 ' || sqlerrm; end if;
    end;
    perform set_config('request.jwt.claims', '', true);
  end if;

  -- 6 a profile changed to intern whose name is on the academic waiting list does not become a member
  select id into v_t from public.profiles where role = 'teacher' and coalesce(btrim(name), '') <> ''
    and id not in (select user_id from public.acad_members) limit 1;
  if v_t is null then r := r || ' SKIP 6';
  else
    insert into private.acad_member_wait (h) select private.acad_name_hash(name) from public.profiles where id = v_t on conflict do nothing;
    update public.profiles set role = 'intern' where id = v_t;
    if exists (select 1 from public.acad_members where user_id = v_t) then bad := bad + 1; r := r || ' FAIL 6';
    else ok := ok + 1; r := r || ' PASS 6'; end if;
    -- control: the same as teacher joins
    update public.profiles set role = 'teacher', name = name where id = v_t;
    if exists (select 1 from public.acad_members where user_id = v_t) then ok := ok + 1; r := r || ' PASS 6c';
    else bad := bad + 1; r := r || ' FAIL 6c'; end if;
  end if;

  raise exception 'ROLLED BACK · % PASS · % FAIL ·%', ok, bad, r;
end $$;
