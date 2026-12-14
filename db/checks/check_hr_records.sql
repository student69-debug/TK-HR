-- TK HR งานบุคคลอื่น ๆ (hr_records) behaviour check: one do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- Two teachers without TK HR rights get hr_officer / hr_approver inside the test only.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_t1 uuid; v_t2 uuid; v_off uuid; v_apr uuid; v_id uuid; v_news uuid; v_dis uuid; v_req uuid; n int; s text;
begin
  select id into v_t1 from public.profiles where role = 'teacher' and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_t2 from public.profiles where role = 'teacher' and id <> v_t1 and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_off from public.profiles where role = 'teacher' and id not in (v_t1, v_t2) and id not in (select user_id from public.hr_roles) order by id limit 1;
  select id into v_apr from public.profiles where role = 'teacher' and id not in (v_t1, v_t2, v_off) and id not in (select user_id from public.hr_roles) order by id limit 1;
  insert into public.hr_roles (user_id, role) values (v_off, 'hr_officer'), (v_apr, 'hr_approver');

  -- teacher 1 files a trip request (approval kind): pending, filed in own name even if another person is sent
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_id := public.hr_record_save(jsonb_build_object('kind', 'trip', 'title', 'ทดสอบไปราชการ', 'd1', '2027-01-10', 'd2', '2027-01-11', 'user_id', v_t2, 'data', jsonb_build_object('place', 'ทดสอบ')));
  select count(*) into n from public.hr_records where id = v_id and status = 'pending' and user_id = v_t1;
  if n = 1 then ok := ok + 1; r := r || 'PASS 1 self kind: filed pending, in own name' || chr(10); else bad := bad + 1; r := r || 'FAIL 1 trip' || chr(10); end if;
  begin perform public.hr_record_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 2 own approve' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 2 cannot approve own request' || chr(10); end;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'news', 'title', 'x')); bad := bad + 1; r := r || 'FAIL 3 teacher wrote news' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 a teacher cannot write an officer kind (news)' || chr(10); end;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'discipline', 'title', 'x')); bad := bad + 1; r := r || 'FAIL 4 teacher wrote discipline' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 a teacher cannot write discipline' || chr(10); end;
  v_req := public.hr_record_save(jsonb_build_object('kind', 'requisition', 'title', 'กระดาษ A4', 'num', 2, 'd1', '2027-01-05'));
  reset role;

  -- teacher 2 sees neither request, cannot approve
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_records where id in (v_id, v_req);
  if n = 0 then ok := ok + 1; r := r || 'PASS 5 another teacher cannot read own-kind rows' || chr(10); else bad := bad + 1; r := r || 'FAIL 5 reads ' || n || chr(10); end if;
  begin perform public.hr_record_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 6 teacher approved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 6 a teacher cannot approve' || chr(10); end;
  reset role;

  -- officer: writes news, cannot approve a trip (approver kind), approves the requisition, cannot write or read discipline
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_news := public.hr_record_save(jsonb_build_object('kind', 'news', 'title', 'ประกาศทดสอบ', 'd1', '2027-01-01', 'data', jsonb_build_object('body', 'x')));
  begin perform public.hr_record_action(v_id, 'approve', null); bad := bad + 1; r := r || 'FAIL 7 officer approved a trip' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 7 an officer cannot approve a trip (executives only)' || chr(10); end;
  perform public.hr_record_action(v_req, 'approve', null);
  select count(*) into n from public.hr_records where id = v_req and status = 'approved';
  if n = 1 then ok := ok + 1; r := r || 'PASS 8 officer approves a requisition' || chr(10); else bad := bad + 1; r := r || 'FAIL 8 requisition' || chr(10); end if;
  begin perform public.hr_record_save(jsonb_build_object('kind', 'discipline', 'title', 'x')); bad := bad + 1; r := r || 'FAIL 9 officer wrote discipline' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 9 an officer cannot write discipline' || chr(10); end;
  begin perform public.hr_record_file(v_news, v_news::text || '/nofile.pdf', false); bad := bad + 1; r := r || 'FAIL 10 file not uploaded accepted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 10 a file that was not uploaded is refused' || chr(10); end;
  reset role;

  -- approver: approves the trip, writes discipline (secret)
  perform set_config('request.jwt.claims', json_build_object('sub', v_apr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_record_action(v_id, 'reject', null); bad := bad + 1; r := r || 'FAIL 11 reject without reason' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 11 reject needs a reason' || chr(10); end;
  perform public.hr_record_action(v_id, 'approve', 'ok');
  v_dis := public.hr_record_save(jsonb_build_object('kind', 'discipline', 'title', 'เรื่องลับทดสอบ', 'user_id', v_t2, 'd1', '2027-01-02'));
  select count(*) into n from public.hr_records where id in (v_id, v_dis) and (id <> v_id or status = 'approved');
  if n = 2 then ok := ok + 1; r := r || 'PASS 12 approver approves the trip and reads / writes discipline' || chr(10); else bad := bad + 1; r := r || 'FAIL 12 approver ' || n || chr(10); end if;
  reset role;

  -- discipline is invisible to the officer, the teacher concerned and the history shows no title
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_records where id = v_dis;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select n + count(*) into n from public.hr_records where id = v_dis;
  select n + count(*) into n from public.hr_records where id = v_news;  -- everyone reads news: +1
  reset role;
  select n + count(*) into n from public.hr_history where ref = v_dis::text and detail <> 'รายการลับ';
  if n = 1 then ok := ok + 1; r := r || 'PASS 13 discipline hidden from officer and the teacher concerned, history says รายการลับ; news read by all' || chr(10); else bad := bad + 1; r := r || 'FAIL 13 n=' || n || chr(10); end if;

  -- teacher 1 cannot edit the approved trip; wrong password deletes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_record_save(jsonb_build_object('id', v_id, 'title', 'แก้')); bad := bad + 1; r := r || 'FAIL 14 edited approved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 14 an approved request cannot be edited by its owner' || chr(10); end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', v_off, 'role', 'authenticated')::text, true);
  set local role authenticated;
  s := public.hr_record_delete(v_news, 'not-the-password-xyz');
  reset role;
  select count(*) into n from public.hr_records where id = v_news;
  if s = 'bad_password' and n = 1 then ok := ok + 1; r := r || 'PASS 15 wrong password deletes nothing' || chr(10); else bad := bad + 1; r := r || 'FAIL 15 ' || s || chr(10); end if;

  -- catalog
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.proname like 'hr_record%' and (not p.prosecdef or not ('search_path=""' = any(p.proconfig)) or has_function_privilege('anon', p.oid, 'execute'));
  if n = 0 then ok := ok + 1; r := r || 'PASS 16 record functions: definer, search_path empty, no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 16 functions ' || n || chr(10); end if;
  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace where ns.nspname = 'public' and c.relname = 'hr_records'
    and c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert')
    and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard');
  if n = 1 then ok := ok + 1; r := r || 'PASS 17 table: RLS on, no anon, no direct writes, readonly guard' || chr(10); else bad := bad + 1; r := r || 'FAIL 17 table' || chr(10); end if;
  select count(*) into n from storage.buckets where id = 'hr-files' and not public;
  if n = 1 then ok := ok + 1; r := r || 'PASS 18 bucket hr-files is private' || chr(10); else bad := bad + 1; r := r || 'FAIL 18 bucket' || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
