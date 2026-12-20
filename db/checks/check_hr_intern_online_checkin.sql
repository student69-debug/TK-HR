-- check: online teaching day check-in (migration hr_intern_online_checkin). One do-block, rolled back by the final raise.
do $c$
declare r text := ''; ok boolean; v_ev uuid;  -- result 19 Dec 2026: 5 PASS 0 FAIL
begin
  -- 1. an online event makes the day online; a day without one is not
  insert into public.hr_intern_events (title, start_date, end_date, kind, by_name) values ('ทดสอบออนไลน์', '2030-03-04', '2030-03-06', 'online', 'check') returning id into v_ev;
  ok := private.hr_intern_online('2030-03-05') and not private.hr_intern_online('2030-03-07');
  r := r || format(E'\n1 online day from the event: %s', case when ok then 'PASS' else 'FAIL' end);
  -- 2. an onsite event the same day switches it back
  insert into public.hr_intern_events (title, start_date, end_date, kind, by_name) values ('ทดสอบออนไซต์', '2030-03-05', '2030-03-05', 'onsite', 'check');
  ok := not private.hr_intern_online('2030-03-05') and private.hr_intern_online('2030-03-04');
  r := r || format(E'\n2 onsite the same day wins: %s', case when ok then 'PASS' else 'FAIL' end);
  -- 3. hidden events are ignored (a hidden row needs an academic source, so this checks the text; acad_events is never written here)
  ok := (select count(*) = 2 from regexp_matches((select prosrc from pg_proc where oid = 'private.hr_intern_online(date)'::regprocedure), 'not o\.hidden', 'g'));
  r := r || format(E'\n3 hidden events ignored (text): %s', case when ok then 'PASS' else 'FAIL' end);
  -- 4. the day rows accept the new flag
  ok := exists (select 1 from pg_constraint where conname = 'hr_intern_days_in_flag_check' and pg_get_constraintdef(oid) like '%online%')
    and exists (select 1 from pg_constraint where conname = 'hr_intern_days_out_flag_check' and pg_get_constraintdef(oid) like '%online%');
  r := r || format(E'\n4 flag online allowed: %s', case when ok then 'PASS' else 'FAIL' end);
  -- 5. hr_intern_check patched, still definer + search_path '', no anon; the helper not callable by users
  ok := exists (select 1 from pg_proc where oid = 'public.hr_intern_check(text,jsonb)'::regprocedure and prosecdef and 'search_path=""' = any(proconfig)
                 and prosrc like '%private.hr_intern_online(v_today)%' and prosrc like '%v_flag <> ''online'' and v_site.id is not null%')
    and not has_function_privilege('anon', 'public.hr_intern_check(text,jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'private.hr_intern_online(date)', 'execute');
  r := r || format(E'\n5 catalog: %s', case when ok then 'PASS' else 'FAIL' end);
  raise exception 'ROLLED BACK%', r;
end $c$;
