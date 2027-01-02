-- ตั้งค่าเมนู (hr_menu_prefs) — rolled back. Run in the SQL Editor or via execute_sql.
-- Checks: hr_admin saves valid prefs; a bad tier / non-object is refused; a non-admin is refused.
do $$
declare r text := chr(10); v_ok boolean;
  admin uuid := (select user_id from public.hr_roles where role = 'hr_admin' and user_id is not null limit 1);
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true);
  perform public.hr_menu_prefs_set('{"honor":["job","admin"],"news":["teacher","job","admin"]}'::jsonb);
  select (prefs ? 'honor') into v_ok from public.hr_menu_prefs where id = 1;
  r := r || case when v_ok then 'PASS' else 'FAIL' end || ' 1 admin saves prefs' || chr(10);

  begin perform public.hr_menu_prefs_set('{"honor":["boss"]}'::jsonb); r := r || 'FAIL 2 bad tier accepted' || chr(10);
  exception when others then r := r || 'PASS 2 bad tier refused' || chr(10); end;

  begin perform public.hr_menu_prefs_set('[]'::jsonb); r := r || 'FAIL 3 non-object accepted' || chr(10);
  exception when others then r := r || 'PASS 3 non-object refused' || chr(10); end;

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin perform public.hr_menu_prefs_set('{"honor":["admin"]}'::jsonb); r := r || 'FAIL 4 non-admin saved' || chr(10);
  exception when others then r := r || 'PASS 4 non-admin refused' || chr(10); end;

  raise exception 'ROLLED BACK %', r;
end $$;
