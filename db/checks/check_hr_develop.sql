-- TK HR งานพัฒนาข้าราชการครูและบุคลากรทางการศึกษา (migration hr_develop) behaviour check: one do-block, everything rolled back (ends with ROLLED BACK on purpose).
-- 15 Dec 2026 (migration hr_feedback_topic_only): feedback = wanted training topics only; checks 14–15 follow.
-- A = teacher assigned to job 'develop' (assignment inserted inside the test only), B = teacher without a job, P = a parent account.
do $$
declare r text := ''; ok int := 0; bad int := 0; v_a uuid; v_b uuid; v_p uuid; pa uuid; v_t uuid; v_n uuid; v_f uuid; n int; s text; v_seen timestamptz;
begin
  select p.id, h.id into v_a, pa from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) order by p.id limit 1;
  select p.id into v_b from public.profiles p join public.hr_people h on h.user_id = p.id where p.role = 'teacher' and p.id not in (select user_id from public.hr_roles) and p.id <> v_a order by p.id limit 1;
  select id into v_p from public.profiles where role = 'parent' limit 1;
  insert into public.hr_records (kind, person_id, title, status, data, by_name) values ('team', pa, 'เจ้าหน้าที่', 'open', '{"job":"develop","role":"staff"}', 'test');

  -- A: develop job
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    v_t := public.hr_dev_save('training', jsonb_build_object('name', 'อบรมทดสอบ', 'format', 'online', 'deadline', '2099-01-01T23:59:59+07:00', 'register_url', 'https://example.com/r',
      'doc_urls', jsonb_build_array(jsonb_build_object('title', 'ก', 'url', 'https://example.com/a.pdf')), 'date_time_groups', jsonb_build_array(jsonb_build_object('date', '2098-12-30', 'timeStart', '09:00', 'timeEnd', '12:00')), 'tags', jsonb_build_array('AI', ' ')));
    ok := ok + 1; r := r || 'PASS 1 develop job saves a training' || chr(10);
  exception when others then bad := bad + 1; r := r || 'FAIL 1 ' || sqlerrm || chr(10); end;
  select array_length(tags, 1) into n from public.hr_trainings where id = v_t;
  if n = 1 then ok := ok + 1; r := r || 'PASS 2 blank tags dropped' || chr(10); else bad := bad + 1; r := r || 'FAIL 2 tags ' || coalesce(n, -1) || chr(10); end if;
  begin perform public.hr_dev_save('training', jsonb_build_object('name', 'x', 'register_url', 'javascript:alert(1)')); bad := bad + 1; r := r || 'FAIL 3 javascript: link saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 3 javascript: link refused' || chr(10); end;
  begin perform public.hr_dev_save('training', jsonb_build_object('name', 'x', 'doc_urls', jsonb_build_array(jsonb_build_object('title', 'x', 'url', 'http://example.com/a')))); bad := bad + 1; r := r || 'FAIL 4 http doc saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 4 http document link refused' || chr(10); end;
  begin perform public.hr_dev_save('training', jsonb_build_object('name', 'x', 'date_time_groups', jsonb_build_array(jsonb_build_object('date', 'พรุ่งนี้')))); bad := bad + 1; r := r || 'FAIL 5 bad date saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 5 bad training date refused' || chr(10); end;
  v_n := public.hr_dev_save('news', jsonb_build_object('title', 'ข่าวทดสอบ', 'content', 'x'));
  select updated_at into v_seen from public.hr_news where id = v_n;
  begin perform public.hr_dev_save('news', jsonb_build_object('id', v_n, 'title', 'แก้', 'seen', '2000-01-01T00:00:00Z')); bad := bad + 1; r := r || 'FAIL 6 stale edit saved' || chr(10);
  exception when others then if sqlstate = '40001' then ok := ok + 1; r := r || 'PASS 6 stale edit refused (40001)' || chr(10); else bad := bad + 1; r := r || 'FAIL 6 ' || sqlerrm || chr(10); end if; end;
  begin perform public.hr_dev_save('news', jsonb_build_object('id', v_n, 'title', 'แก้แล้ว', 'seen', v_seen)); perform public.hr_dev_pin('news', v_n, true);
    ok := ok + 1; r := r || 'PASS 7 edit with the right version + pin' || chr(10);
  exception when others then bad := bad + 1; r := r || 'FAIL 7 ' || sqlerrm || chr(10); end;
  begin perform public.hr_setting_set('secret_key', 'x'); bad := bad + 1; r := r || 'FAIL 8 unknown setting saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 8 unknown setting refused' || chr(10); end;
  begin perform public.hr_setting_set('dev_report_url', 'https://example.com/report'); ok := ok + 1; r := r || 'PASS 9 develop job sets the report link' || chr(10);
  exception when others then bad := bad + 1; r := r || 'FAIL 9 ' || sqlerrm || chr(10); end;
  s := public.hr_dev_delete('news', v_n, 'wrong-password-' || gen_random_uuid());
  select count(*) into n from public.hr_news where id = v_n;
  if s <> 'ok' and n = 1 then ok := ok + 1; r := r || 'PASS 10 wrong password deletes nothing (' || s || ')' || chr(10); else bad := bad + 1; r := r || 'FAIL 10 ' || s || ' ' || n || chr(10); end if;
  reset role;

  -- B: no job
  perform set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.hr_dev_save('document', jsonb_build_object('title', 'x', 'url', 'https://example.com/x')); bad := bad + 1; r := r || 'FAIL 11 teacher saved a document' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 11 a teacher without the job cannot save' || chr(10); end;
  begin perform public.hr_setting_set('dev_report_url', null); bad := bad + 1; r := r || 'FAIL 12 teacher changed the setting' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 12 a teacher cannot change the report link' || chr(10); end;
  select count(*) into n from public.hr_trainings where id = v_t;
  if n = 1 then ok := ok + 1; r := r || 'PASS 13 every staff member reads trainings' || chr(10); else bad := bad + 1; r := r || 'FAIL 13' || chr(10); end if;
  begin
    v_f := public.hr_feedback_send(jsonb_build_object('type', 'topic', 'topic_title', 'AI ในห้องเรียน', 'message', 'อยากเรียน', 'user_name', 'ชื่อปลอม'));
    select count(*) into n from public.hr_feedback where id = v_f and user_name is distinct from 'ชื่อปลอม' and user_id = v_b;
    if n = 1 then ok := ok + 1; r := r || 'PASS 14 feedback sent; the name comes from the account' || chr(10); else bad := bad + 1; r := r || 'FAIL 14 name' || chr(10); end if;
  exception when others then bad := bad + 1; r := r || 'FAIL 14 ' || sqlerrm || chr(10); end;
  begin perform public.hr_feedback_send(jsonb_build_object('type', 'web', 'rating', 5, 'message', 'x')); bad := bad + 1; r := r || 'FAIL 15 website rating saved' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 15 website rating refused (topics only)' || chr(10); end;
  select count(*) into n from public.hr_feedback where user_id is distinct from v_b;
  if n = 0 then ok := ok + 1; r := r || 'PASS 16 a teacher reads only own feedback' || chr(10); else bad := bad + 1; r := r || 'FAIL 16 reads ' || n || chr(10); end if;
  begin perform public.hr_dev_delete('feedback', v_f, 'x'); bad := bad + 1; r := r || 'FAIL 17 teacher deleted' || chr(10);
  exception when others then ok := ok + 1; r := r || 'PASS 17 a teacher cannot delete' || chr(10); end;
  reset role;

  -- A reads B's feedback; restore from the bin (row moved there by the owner of the database, as hr_dev_delete does)
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.hr_feedback where id = v_f;
  if n = 1 then ok := ok + 1; r := r || 'PASS 18 develop job reads feedback' || chr(10); else bad := bad + 1; r := r || 'FAIL 18' || chr(10); end if;
  reset role;
  insert into private.hr_trash (id, kind, row_data, deleted_by, deleted_by_name)
    select id, 'dev', to_jsonb(x) || jsonb_build_object('_table', 'hr_news', 'kind', 'develop', 'prefix', '', 'first_name', x.title, 'last_name', ''), v_a, 'test' from public.hr_news x where id = v_n;
  delete from public.hr_news where id = v_n;
  set local role authenticated;
  select count(*) into n from public.hr_trash_list() where id = v_n;
  if n = 1 then ok := ok + 1; r := r || 'PASS 19 develop job sees its item in the bin' || chr(10); else bad := bad + 1; r := r || 'FAIL 19' || chr(10); end if;
  begin perform public.hr_restore(v_n); ok := ok + 1; r := r || 'PASS 20 develop job restores' || chr(10);
  exception when others then bad := bad + 1; r := r || 'FAIL 20 ' || sqlerrm || chr(10); end;
  reset role;
  select count(*) into n from public.hr_news where id = v_n and title = 'แก้แล้ว' and is_pinned;
  if n = 1 then ok := ok + 1; r := r || 'PASS 21 restored row is the same' || chr(10); else bad := bad + 1; r := r || 'FAIL 21' || chr(10); end if;

  -- parent
  if v_p is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_p, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.hr_trainings;
    reset role;
    if n = 0 then ok := ok + 1; r := r || 'PASS 22 a parent account reads nothing' || chr(10); else bad := bad + 1; r := r || 'FAIL 22 parent reads ' || n || chr(10); end if;
  end if;

  -- catalog
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname in ('hr_dev_save', 'hr_dev_pin', 'hr_dev_delete', 'hr_feedback_send', 'hr_setting_set')
      and p.prosecdef and 'search_path=""' = any(p.proconfig) and not has_function_privilege('anon', p.oid, 'execute');
  if n = 5 then ok := ok + 1; r := r || 'PASS 23 five RPCs: definer, search_path '''', no anon' || chr(10); else bad := bad + 1; r := r || 'FAIL 23 ' || n || chr(10); end if;
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relname in ('hr_trainings', 'hr_news', 'hr_documents', 'hr_feedback', 'hr_settings') and c.relrowsecurity
      and not has_table_privilege('anon', c.oid, 'select') and not has_table_privilege('authenticated', c.oid, 'insert')
      and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'zz_readonly_guard');
  if n = 5 then ok := ok + 1; r := r || 'PASS 24 five tables: RLS, no anon, no direct writes, readonly guard' || chr(10); else bad := bad + 1; r := r || 'FAIL 24 ' || n || chr(10); end if;

  raise exception 'ROLLED BACK · % PASS % FAIL%', ok, bad, chr(10) || r;
end $$;
