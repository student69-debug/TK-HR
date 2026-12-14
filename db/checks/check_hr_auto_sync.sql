-- TK HR automatic registry sync check (migration hr_auto_sync): one do-block, rolled back (ends with 'ROLLED BACK …').
-- 14 Dec 2026: 6 PASS 0 FAIL, 246 rows after the first fill.
do $$
declare r text := ''; n int; v_new uuid; v_del uuid;
begin
  select count(*) into n from public.hr_people; r := r || E'\nrows now ' || n;
  select count(*) into n from public.profiles p where role in ('teacher','inspector','grade_head','counselor','admin','executive')
    and not exists (select 1 from public.hr_people h where h.user_id = p.id)
    and not exists (select 1 from private.hr_synced s where s.user_id = p.id);
  r := r || case when n = 0 then E'\nPASS every approved staff account has a row (or was removed on purpose)' else E'\nFAIL missing ' || n end;
  r := r || case when exists (select 1 from cron.job where jobname = 'hr-sync-accounts' and active) then E'\nPASS cron hr-sync-accounts active' else E'\nFAIL cron' end;
  select id into v_new from public.profiles where role = 'pending' limit 1;
  if v_new is null then
    select h.user_id into v_new from public.hr_people h where h.user_id is not null limit 1;
    delete from public.hr_people where user_id = v_new; delete from private.hr_synced where user_id = v_new;
  else
    update public.profiles set role = 'teacher' where id = v_new;
  end if;
  n := private.hr_sync_accounts('test');
  r := r || case when n = 1 and exists (select 1 from public.hr_people where user_id = v_new) then E'\nPASS newly approved account added' else E'\nFAIL new account (' || n || ')' end;
  select h.user_id into v_del from public.hr_people h where h.user_id is not null and h.user_id <> v_new limit 1;
  delete from public.hr_people where user_id = v_del;
  n := private.hr_sync_accounts('test');
  r := r || case when n = 0 and not exists (select 1 from public.hr_people where user_id = v_del) then E'\nPASS deleted person not added back' else E'\nFAIL re-added' end;
  r := r || case when not has_function_privilege('authenticated', 'private.hr_sync_accounts(text)', 'execute') and not has_function_privilege('anon', 'private.hr_sync_accounts(text)', 'execute') then E'\nPASS sync not callable by users' else E'\nFAIL sync rights' end;
  select count(*) into n from public.registry_history where at > now() - interval '10 minutes' and (action ilike '%บุคลากร%' or detail ilike '%TK HR%');
  r := r || case when n = 0 then E'\nPASS nothing written to registry_history' else E'\nFAIL registry_history ' || n end;
  raise exception 'ROLLED BACK · %', r;
end $$;
