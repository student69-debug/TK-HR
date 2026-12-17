-- check hr_notices_seen (17 Dec 2026): 3 PASS 0 FAIL (rolled back). Own notices only; student teachers refused; definer, search_path '', no anon.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; v_a uuid; v_b uuid; v_i uuid; n int;
begin
  select id into v_a from public.profiles where role = 'teacher' limit 1;
  select id into v_b from public.profiles where role = 'teacher' and id <> v_a limit 1;
  select id into v_i from public.profiles where role = 'intern' limit 1;
  insert into public.hr_notices (user_id, title, body, url, tag) values (v_a, 'a', '', '#/', 'hr-test'), (v_b, 'b', '', '#/', 'hr-test');
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := public.hr_notices_seen();
  reset role;
  if n >= 1 and not exists (select 1 from public.hr_notices where user_id = v_a and read_at is null)
     and exists (select 1 from public.hr_notices where user_id = v_b and read_at is null) then ok := ok + 1; r := r || E'\nPASS 1 own notices read, another person''s untouched';
  else bad := bad + 1; r := r || E'\nFAIL 1 n ' || n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_i, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.hr_notices_seen(); exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 2 student teacher refused (not staff)'; else bad := bad + 1; r := r || E'\nFAIL 2 ' || coalesce(e, 'accepted'); end if;
  if (select p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute') from pg_proc p where p.oid = 'public.hr_notices_seen()'::regprocedure)
    then ok := ok + 1; r := r || E'\nPASS 3 definer, search_path, no anon'; else bad := bad + 1; r := r || E'\nFAIL 3'; end if;
  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
