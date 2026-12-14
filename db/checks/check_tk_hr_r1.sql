-- TK HR round 1 security check: one do-block, everything rolled back (it ends with an error on purpose: 'ROLLED BACK …').
-- Run with execute_sql or paste into the Supabase SQL Editor. Needs: one hr_admin, one role-teacher account, one parent account.
do $$
declare
  r text := '';
  v_admin uuid; v_teacher uuid; v_teacher2 uuid; v_parent uuid; v_id uuid; v_other uuid; n int; t text; ok boolean;
begin
  select user_id into v_admin from public.hr_roles where role = 'hr_admin' limit 1;
  select id into v_teacher from public.profiles p where role = 'teacher' and not exists (select 1 from public.hr_roles x where x.user_id = p.id) order by created_at limit 1;
  select id into v_teacher2 from public.profiles p where role = 'teacher' and id <> v_teacher and not exists (select 1 from public.hr_roles x where x.user_id = p.id) order by created_at limit 1;
  select id into v_parent from public.profiles where role = 'parent' limit 1;

  -- ---- as a teacher
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hr_set_roles(v_teacher, array['hr_admin']); r := r || E'\nFAIL 1 teacher made self admin';
  exception when insufficient_privilege then r := r || E'\nPASS 1 teacher cannot set roles'; end;
  begin perform public.hr_accounts(); r := r || E'\nFAIL 2 teacher read accounts';
  exception when insufficient_privilege then r := r || E'\nPASS 2 teacher cannot list accounts'; end;
  select count(*) into n from public.hr_directory(); r := r || E'\nPASS 3 teacher reads directory (' || n || ')';
  v_id := public.hr_person_save('{"first_name":"ทดสอบ","last_name":"ระบบ","staff_type":"other","position":"ผอ.","birth_date":"1980-01-01","phone":"081-234-5678"}'::jsonb);
  select (staff_type = 'teacher_gov' and position is null and birth_date is null and phone = '0812345678' and user_id = v_teacher) into ok from public.hr_people where id = v_id;
  r := r || case when ok then E'\nPASS 4 self-create keeps officer fields out' else E'\nFAIL 4 self-create wrote officer fields' end;
  begin perform public.hr_person_save('{"first_name":"ซ้ำ"}'::jsonb); r := r || E'\nFAIL 5 second own row';
  exception when others then r := r || E'\nPASS 5 one row per account'; end;
  select count(*) into n from public.hr_people; r := r || case when n = 1 then E'\nPASS 6 teacher sees only own row' else E'\nFAIL 6 teacher sees ' || n end;
  begin perform public.hr_person_save('{"education":[{"bad":"x"}]}'::jsonb || jsonb_build_object('id', v_id)); r := r || E'\nFAIL 7 bad education saved';
  exception when others then r := r || E'\nPASS 7 bad education refused'; end;
  begin perform public.hr_seed_from_accounts(); r := r || E'\nFAIL 8 teacher seeded';
  exception when insufficient_privilege then r := r || E'\nPASS 8 teacher cannot seed'; end;
  execute 'reset role';

  -- ---- as a parent
  perform set_config('request.jwt.claims', json_build_object('sub', v_parent, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hr_directory(); r := r || E'\nFAIL 9 parent read directory';
  exception when insufficient_privilege then r := r || E'\nPASS 9 parent refused directory'; end;
  select count(*) into n from public.hr_people; r := r || case when n = 0 then E'\nPASS 10 parent sees 0 rows' else E'\nFAIL 10 parent sees ' || n end;
  execute 'reset role';

  -- ---- as the hr admin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  n := public.hr_seed_from_accounts(); r := r || case when n > 0 then E'\nPASS 11 admin seeded ' || n else E'\nFAIL 11 seeded 0' end;
  select count(*) into n from public.hr_people; r := r || E'\nPASS 12 admin reads all (' || n || ')';
  begin perform public.hr_set_roles(v_admin, array['hr_officer']); r := r || E'\nFAIL 13 removed own admin';
  exception when others then r := r || E'\nPASS 13 cannot remove own admin'; end;
  perform public.hr_set_roles(v_teacher2, array['hr_officer']);
  t := public.hr_person_delete(v_id, 'wrong-password'); r := r || case when t = 'bad_password' then E'\nPASS 14 wrong password deletes nothing' else E'\nFAIL 14 ' || t end;
  execute 'reset role';

  -- ---- the new officer
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hr_people; r := r || case when n > 1 then E'\nPASS 15 officer reads all' else E'\nFAIL 15 officer sees ' || n end;
  begin perform public.hr_set_roles(v_teacher, array['hr_officer']); r := r || E'\nFAIL 16 officer set roles';
  exception when insufficient_privilege then r := r || E'\nPASS 16 officer cannot set roles'; end;
  execute 'reset role';

  -- ---- catalog
  select bool_and(not has_function_privilege('anon', p.oid, 'execute') and p.prosecdef and 'search_path=""' = any (p.proconfig)) into ok
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'hr\_%';
  r := r || case when ok then E'\nPASS 17 hr_* functions: definer, search_path, no anon' else E'\nFAIL 17 hr_* function rights' end;
  select bool_and(c.relrowsecurity) and bool_and(not has_table_privilege('anon', c.oid, 'select'))
     and bool_and(not has_table_privilege('authenticated', c.oid, 'insert') and not has_table_privilege('authenticated', c.oid, 'update') and not has_table_privilege('authenticated', c.oid, 'delete'))
     and bool_and(exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'zz_readonly_guard')) into ok
    from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'hr\_%';
  r := r || case when ok then E'\nPASS 18 hr_* tables: RLS, no anon, no direct writes, readonly guard' else E'\nFAIL 18 hr_* tables' end;

  raise exception 'ROLLED BACK · %', r;
end $$;
