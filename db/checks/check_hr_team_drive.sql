-- ที่เก็บรูปบุคลากร (hr_team_drive): hr_admin only, one do-block, rolled back.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t uuid; v_a uuid; j jsonb; n int;
begin
  select id into v_t from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_a from public.profiles where role = 'teacher' and id <> v_t and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_a, 'hr_admin');
  delete from private.hr_team_drive;

  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_team_drive_get(); bad := bad + 1; r := r || 'FAIL 1 teacher read' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 1 a teacher cannot read the settings' || chr(10); end;
  begin perform public.hr_team_drive_set('https://script.google.com/macros/s/AKfycbx1234567890abcdefghij/exec', 'abcdefghijkmnpqrstuvwxyz234567'); bad := bad + 1; r := r || 'FAIL 2 teacher set' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 a teacher cannot set them' || chr(10); end;
  begin perform 1 from private.hr_team_drive; bad := bad + 1; r := r || 'FAIL 3 table readable' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 the table is closed' || chr(10); end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_team_drive_set('https://evil.example/x/exec', 'abcdefghijkmnpqrstuvwxyz234567'); bad := bad + 1; r := r || 'FAIL 4 bad url' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 only an Apps Script /exec URL' || chr(10); end;
  perform public.hr_team_drive_set('https://script.google.com/macros/s/AKfycbx1234567890abcdefghij/exec', 'abcdefghijkmnpqrstuvwxyz234567');
  j := public.hr_team_drive_get();
  reset role;
  select count(*) into n from public.hr_history where action = 'ตั้งค่าที่เก็บรูปบุคลากร (Google Drive)' and by_user = v_a and detail is null;
  if j->>'secret' = 'abcdefghijkmnpqrstuvwxyz234567' and n = 1 then ok := ok + 1; r := r || 'PASS 5 admin saves + reads, history line without the secret' || chr(10); else bad := bad + 1; r := r || 'FAIL 5 save' || chr(10); end if;

  select count(*) into n from pg_proc where proname in ('hr_team_drive_get', 'hr_team_drive_set') and pronamespace = 'public'::regnamespace
    and prosecdef and 'search_path=""' = any(proconfig) and not has_function_privilege('anon', oid, 'execute');
  if n = 2 then ok := ok + 1; r := r || 'PASS 6 definer, search_path, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 catalog' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
