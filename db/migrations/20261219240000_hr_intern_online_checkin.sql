-- TK HR · online teaching day = check in from anywhere (user, 19 Dec 2026, screenshot of 28–30 Dec "โรงเรียนทำการเรียนการสอนออนไลน์":
-- "เด็กต้องลงเวลาไหม" → chose ข: still check in with the live selfie, no school-area (GPS) check that day, badge "ออนไลน์").
-- Online day = a visible hr_intern_events row of kind online covering the day, and no visible onsite row the same day
-- (the intern job can switch one day back to onsite). Still a workday (not an off day); hours 05:00–08:00 / 15:20–19:00 unchanged.

create or replace function private.hr_intern_online(d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hr_intern_events o where not o.hidden and o.kind = 'online' and d between o.start_date and o.end_date)
     and not exists (select 1 from public.hr_intern_events o where not o.hidden and o.kind = 'onsite' and d between o.start_date and o.end_date)
$$;
revoke all on function private.hr_intern_online(date) from public, anon, authenticated;

alter table public.hr_intern_days drop constraint hr_intern_days_in_flag_check;
alter table public.hr_intern_days add constraint hr_intern_days_in_flag_check check (in_flag = any (array['ok', 'check', 'nogeo', 'fix', 'online']));
alter table public.hr_intern_days drop constraint hr_intern_days_out_flag_check;
alter table public.hr_intern_days add constraint hr_intern_days_out_flag_check check (out_flag = any (array['ok', 'check', 'nogeo', 'fix', 'online']));

-- hr_intern_check: checked replace of the area part (the rest of the function is unchanged)
do $m$
declare v_def text; v_new text;
begin
  v_def := replace(pg_get_functiondef('public.hr_intern_check(text, jsonb)'::regprocedure), chr(13), '');
  v_new := replace(v_def,
    E'  select * into v_site from public.hr_intern_site where id = 1;\n  if found then',
    E'  -- online teaching day (19 Dec 2026): the selfie is still required, the school area is not checked\n'
    || E'  if private.hr_intern_online(v_today) then v_flag := ''online''; else select * into v_site from public.hr_intern_site where id = 1; end if;\n'
    || E'  if v_flag <> ''online'' and v_site.id is not null then');
  if v_new = v_def then raise exception 'hr_intern_check: area part not found'; end if;
  execute v_new;
end $m$;
