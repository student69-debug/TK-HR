-- check hr_push_intern (17 Dec 2026): one do-block, rolled back by the final raise. Errors reported as sqlstate only.
-- Result 17 Dec 2026: 9 PASS 0 FAIL.
do $$
declare r text := ''; ok int := 0; bad int := 0; e text; v_int uuid; v_tch uuid; ep text; k text := repeat('B', 87); a text := repeat('a', 22);
  function_ok boolean;
begin
  select i.user_id into v_int from public.hr_interns i join public.profiles p on p.id = i.user_id where p.role = 'intern' and i.active is not false limit 1;
  select id into v_tch from public.profiles where role = 'teacher' limit 1;
  if v_int is null then raise exception 'no linked intern account to test with'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_int, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ep := 'https://fcm.googleapis.com/fcm/send/test-intern-hr-0001';
  e := null; begin perform public.push_subscribe(ep, k, a, 'test', 'hr'); exception when others then e := sqlstate; end;
  if e is null then ok := ok + 1; r := r || E'\nPASS 1 intern registers a device for TK HR'; else bad := bad + 1; r := r || E'\nFAIL 1 ' || e; end if;
  e := null; begin perform public.push_subscribe(ep || 'l', k, a, 'test', 'life'); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 2 intern refused for Student Life'; else bad := bad + 1; r := r || E'\nFAIL 2 ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.push_subscribe(ep || 'a', k, a, 'test', 'academic'); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 3 intern refused for THK-Academic'; else bad := bad + 1; r := r || E'\nFAIL 3 ' || coalesce(e, 'accepted'); end if;
  e := null; begin perform public.push_subscribe(ep || 'h', k, a, 'test', 'hub'); exception when others then e := sqlstate; end;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 4 intern refused for the hub'; else bad := bad + 1; r := r || E'\nFAIL 4 ' || coalesce(e, 'accepted'); end if;
  reset role;
  -- the TK HR test notification reaches the intern's device (queued)
  if exists (select 1 from public.push_subs where user_id = v_int and endpoint = ep and app = 'hr')
     and private.push_notify(array[v_int], 'x', 'y', '#/intern', 'hr-test') >= 1 then ok := ok + 1; r := r || E'\nPASS 5 hr notice queued for the intern''s device';
  else bad := bad + 1; r := r || E'\nFAIL 5 not queued'; end if;
  -- ended training = refused
  update public.hr_interns set active = false where user_id = v_int;
  perform set_config('request.jwt.claims', json_build_object('sub', v_int, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.push_subscribe(ep || 'x', k, a, 'test', 'hr'); exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 6 ended intern refused'; else bad := bad + 1; r := r || E'\nFAIL 6 ' || coalesce(e, 'accepted'); end if;
  -- staff unchanged
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.push_subscribe(ep || 't', k, a, 'test', 'hr'); exception when others then e := sqlstate; end;
  reset role;
  if e is null then ok := ok + 1; r := r || E'\nPASS 7 teacher still registers for TK HR'; else bad := bad + 1; r := r || E'\nFAIL 7 ' || e; end if;
  -- pending refused
  update public.profiles set role = 'pending' where id = v_tch;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tch, 'role', 'authenticated')::text, true);
  set local role authenticated;
  e := null; begin perform public.push_subscribe(ep || 'p', k, a, 'test', 'hr'); exception when others then e := sqlstate; end;
  reset role;
  if e = '42501' then ok := ok + 1; r := r || E'\nPASS 8 pending refused'; else bad := bad + 1; r := r || E'\nFAIL 8 ' || coalesce(e, 'accepted'); end if;
  select p.prosecdef and 'search_path=""' = any (p.proconfig) and not has_function_privilege('anon', p.oid, 'execute') into function_ok
    from pg_proc p where p.oid = 'public.push_subscribe(text,text,text,text,text)'::regprocedure;
  if function_ok then ok := ok + 1; r := r || E'\nPASS 9 push_subscribe definer, search_path '''', no anon'; else bad := bad + 1; r := r || E'\nFAIL 9 catalog'; end if;
  raise exception 'ROLLED BACK · % PASS · % FAIL%', ok, bad, r;
exception when others then
  if sqlerrm like 'ROLLED BACK%' then raise; end if;
  raise exception 'ROLLED BACK · stopped with error % after % PASS · % FAIL%', sqlstate, ok, bad, r;
end $$;
